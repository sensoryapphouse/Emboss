// The live-connection half of the tactile display driver (R34, Paul's review of 11 Nov 2026): Web Bluetooth, WebHID and WebSerial connect / disconnect /
// auto-reconnect, the GATT set-up for the DotPad and Monarch, the hardware input handler and the hardware write.
//
// Writing to embossers and live displays is put aside in this version (P-HW, Paul 4 Nov 2026), so no page loads this file unless a test (or a developer)
// switches the hardware on (hardwareEnabled, web/settings.mjs): the editor and Quick Mode import it dynamically then. The Monarch and DotPad EMULATORS
// need none of it - the frames, paging and viewport stay in tactile-display.mjs.
//
// Importing this file installs the methods below on TactileDisplayManager (so the singleton the editor already holds, and any `new TactileDisplayManager()`,
// gain them), and re-exports the singleton for callers that import only this file.
import { TactileDisplayManager, tactileDisplay, encodeHumanWareFrame, encodeDotPadDualZonePackets, encodeHidBrailleReport } from './tactile-display.mjs';

class TactileDisplayConnection {
  handleHardwareInput(dataView) {
    if (!dataView || dataView.byteLength === 0) return;
    const bytes = new Uint8Array(dataView.buffer || dataView);

    // Check for DotPad Panning Key notification (starts with AA 55 00 09 00 03 12 00)
    if (bytes.length >= 10 && bytes[0] === 0xaa && bytes[1] === 0x55 && bytes[6] === 0x03 && bytes[7] === 0x12) {
      const panningCode = bytes[9] & 0x0f;
      if (panningCode === 4) {
        this.prevPage();
      } else if (panningCode === 2) {
        this.nextPage();
      }
      this.notify('input', { raw: dataView, code: panningCode, type: 'dotpad-panning' });
      return;
    }

    const code = (typeof dataView.getUint8 === 'function') ? dataView.getUint8(0) : bytes[0];
    if (code === 0x01 || code === 0x20) {
      this.nextPage();
    } else if (code === 0x02 || code === 0x21) {
      this.prevPage();
    }
    this.notify('input', { raw: dataView, code });
  }

  /**
   * Attempts a silent background auto-reconnection to any previously paired Bluetooth device.
   * Does NOT trigger user-facing picker modals.
   * @param {'monarch'|'dotpad'} [target='dotpad']
   * @returns {Promise<{ success: boolean, name?: string, error?: string }>}
   */
  async autoReconnect(target = 'dotpad') {
    if (this.connection) return { success: true, ...this.getConnectionInfo() };
    if (typeof navigator === 'undefined' || !navigator.bluetooth || !navigator.bluetooth.getDevices) {
      return { success: false, error: 'WebBluetooth getDevices not supported' };
    }
    try {
      const known = await navigator.bluetooth.getDevices();
      if (!known || known.length === 0) {
        return { success: false, error: 'No previously paired devices found' };
      }

      // Prioritize devices with names matching known tactile displays
      const sorted = [...known].sort((a, b) => {
        const na = (a.name || '').toLowerCase();
        const nb = (b.name || '').toLowerCase();
        const scoreA = (na.includes('dot') ? 10 : 0) + (na.includes('ipad') ? 5 : 0) + (na.includes('blues') ? 5 : 0);
        const scoreB = (nb.includes('dot') ? 10 : 0) + (nb.includes('ipad') ? 5 : 0) + (nb.includes('blues') ? 5 : 0);
        return scoreB - scoreA;
      });

      for (const dev of sorted) {
        try {
          const res = await this._setupGattConnection(dev, target);
          if (res && res.success) {
            console.log('TactileDisplay: Silently auto-reconnected to known device:', res.name);
            return res;
          }
        } catch (e) {
          console.warn('TactileDisplay: Auto-reconnect failed for device:', dev.name, e);
        }
      }
    } catch (err) {
      console.warn('TactileDisplay: Error during autoReconnect:', err);
    }
    return { success: false, error: 'Could not auto-reconnect to any known Bluetooth device' };
  }

  /**
   * Establishes GATT connection and discovers UART/HID characteristics for a BluetoothDevice.
   * @private
   */
  async _setupGattConnection(device, target = 'dotpad') {
    if (!device || !device.gatt) {
      return { success: false, error: 'Invalid Bluetooth device' };
    }

    this._explicitDisconnect = false;
    const server = await device.gatt.connect();
    let writeChar = null;
    let notifyChar = null;
    let matchedDotPad = false;

    const targetServices = [
      {
        serviceUuid: '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Official DotPad Microchip ISSC UART
        writeUuid: '49535343-1e4d-4bd9-ba61-23c647249616',
        notifyUuid: '49535343-1e4d-4bd9-ba61-23c647249616'
      },
      {
        serviceUuid: '0000fef5-0000-1000-8000-00805f9b34fb', // Dot Inc. GATT Service
        writeUuid: null,
        notifyUuid: null
      },
      {
        serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service
        writeUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
        notifyUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e'
      },
      {
        serviceUuid: 'd0611e78-bbb4-4591-a5f8-487910ae4366', // BlueS iOS Bridge
        writeUuid: null,
        notifyUuid: null
      },
      {
        serviceUuid: '9fa480e0-4967-4542-9390-d343dc5d04ae', // BlueS Peripheral Service
        writeUuid: null,
        notifyUuid: null
      }
    ];

    for (const item of targetServices) {
      try {
        const svc = await server.getPrimaryService(item.serviceUuid);
        if (svc) {
          matchedDotPad = true;
          if (item.writeUuid) {
            try { writeChar = await svc.getCharacteristic(item.writeUuid); } catch (_) {}
          }
          if (item.notifyUuid) {
            try { notifyChar = await svc.getCharacteristic(item.notifyUuid); } catch (_) {}
          }
          if (!writeChar || !notifyChar) {
            const chars = await svc.getCharacteristics();
            for (const c of chars) {
              if (!writeChar && (c.properties.write || c.properties.writeWithoutResponse)) {
                writeChar = c;
              }
              if (!notifyChar && (c.properties.notify || c.properties.indicate)) {
                notifyChar = c;
              }
            }
          }
          if (writeChar) break;
        }
      } catch (e) {
        // Service not present on this peripheral, try next candidate
      }
    }

    if (notifyChar) {
      try {
        await notifyChar.startNotifications();
        notifyChar.addEventListener('characteristicvaluechanged', (ev) => {
          const val = ev.target?.value;
          this.handleHardwareInput(val);
        });
      } catch (ne) {
        console.warn('Could not start notifications on tactile display:', ne);
      }
    }

    const isDot = matchedDotPad || target === 'dotpad' || (device.name || '').toLowerCase().includes('dot') || (device.name || '').toLowerCase().includes('ipad') || (device.name || '').toLowerCase().includes('iphone');
    this.setDeviceProfile(isDot ? 'dotpad' : 'monarch');
    const displayName = (isDot && (device.name || '').toLowerCase().includes('ipad'))
      ? `${device.name} (DotPad 320)`
      : (device.name || (isDot ? 'DotPad 320' : 'Tactile Display'));
    this.connection = {
      type: 'bluetooth',
      name: displayName,
      device,
      characteristic: writeChar,
      notifyCharacteristic: notifyChar
    };

    const handleDisconnect = async () => {
      if (this._explicitDisconnect) return;
      console.log('Bluetooth GATT disconnected, attempting auto-reconnection...');
      this.notify('disconnect', null);
      for (let attempt = 1; attempt <= 6; attempt++) {
        try {
          await new Promise(r => setTimeout(r, 1000 * attempt));
          if (this._explicitDisconnect) return;
          if (device && device.gatt && !device.gatt.connected) {
            await device.gatt.connect();
            console.log('Auto-reconnected to Bluetooth device successfully');
            this.notify('connect', this.getConnectionInfo());
            await this.renderCurrentViewport();
            return;
          }
        } catch (e) {
          console.warn(`Reconnection attempt ${attempt} failed:`, e);
        }
      }
    };
    device.addEventListener('gattserverdisconnected', handleDisconnect);

    this.notify('connect', this.getConnectionInfo());
    await this.renderCurrentViewport();
    return { success: true, ...this.getConnectionInfo() };
  }

  /**
   * Connects to an APH Monarch, DotPad, or compatible tactile display.
   * @param {Object} [opts]
   * @param {'auto'|'bluetooth'|'hid'|'serial'|'simulated'|'dotpad-simulated'} [opts.transport='auto']
   * @param {'monarch'|'dotpad'} [opts.target='monarch']
   * @returns {Promise<{ success: boolean, type: string, name: string }>}
   */
  async connect({ transport = 'auto', target = 'monarch' } = {}) {
    if (this.connection) {
      await this.disconnect();
    }

    this.setDeviceProfile(target);

    // 1. Simulated connections
    if (transport === 'simulated' || transport === 'dotpad-simulated') {
      const isDot = transport === 'dotpad-simulated' || target === 'dotpad';
      this.setDeviceProfile(isDot ? 'dotpad' : 'monarch');
      this.connection = {
        type: 'simulated',
        name: isDot ? 'DotPad 320 (Simulated 30×10 + 20 Braille)' : 'APH Monarch (Simulated 32×10 Display)',
        device: null
      };
      this.notify('connect', this.getConnectionInfo());
      this.renderCurrentViewport();
      return { success: true, ...this.getConnectionInfo() };
    }

    // 2. WebBluetooth (DotPad ISSC Microchip Transparent UART, Nordic BLE & Broad Scan)
    if (transport === 'auto' || transport === 'bluetooth') {
      if (typeof navigator !== 'undefined' && navigator.bluetooth) {
        try {
          // First, attempt to reuse existing granted devices without prompting if getDevices is available
          if (navigator.bluetooth.getDevices) {
            try {
              const known = await navigator.bluetooth.getDevices();
              if (known && known.length > 0) {
                for (const kDev of known) {
                  try {
                    const res = await this._setupGattConnection(kDev, target);
                    if (res && res.success) {
                      return res;
                    }
                  } catch (_) {}
                }
              }
            } catch (_) {}
          }

          // If no known device connected, prompt user for pairing. A12 (23 Sep): this used to be
          // acceptAllDevices:true, which puts every nearby Bluetooth device (not just braille
          // hardware) in the picker. Scope it the same way spoolViaWebBluetooth (spooler.mjs)
          // already does: match on the advertised service or a known device name, never "any".
          const device = await navigator.bluetooth.requestDevice({
            filters: [
              { services: ['49535343-fe7d-4ae5-8fa9-9fafd205e455'] }, // Official DotPad Microchip ISSC BLE UART
              { services: ['0000fef5-0000-1000-8000-00805f9b34fb'] }, // Dot Inc. GATT Service
              { services: ['6e400001-b5a3-f393-e0a9-e50e24dcca9e'] }, // Nordic UART Service
              { services: ['d0611e78-bbb4-4591-a5f8-487910ae4366'] }, // BlueS iOS Service
              { services: ['9fa480e0-4967-4542-9390-d343dc5d04ae'] }, // BlueS Peripheral Service
              { namePrefix: 'DotPad' },
              { namePrefix: 'Monarch' }
            ],
            optionalServices: [
              '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Official DotPad Microchip ISSC BLE UART
              '0000fef5-0000-1000-8000-00805f9b34fb', // Dot Inc. GATT Service
              '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service
              'd0611e78-bbb4-4591-a5f8-487910ae4366', // BlueS iOS Service
              '9fa480e0-4967-4542-9390-d343dc5d04ae'  // BlueS Peripheral Service
            ]
          });

          if (device) {
            return await this._setupGattConnection(device, target);
          }
        } catch (err) {
          console.warn('WebBluetooth request dismissed or failed:', err);
          if (transport === 'bluetooth' || err.name === 'NotFoundError' || err.name === 'NotAllowedError' || err.name === 'SecurityError') {
            return { success: false, error: err.message || 'Bluetooth connection cancelled.' };
          }
        }
      }
    }

    // 3. WebHID (Monarch / DotPad USB / USB-IF Braille displays)
    if ((transport === 'auto' || transport === 'hid') && typeof navigator !== 'undefined' && navigator.hid) {
      try {
        const devices = await navigator.hid.requestDevice({
          filters: [
            { usagePage: 0x41 },   // USB HID "Braille Display" usage page (USB-IF HUTRR78, usb.org) — matches by declared device class, not vendor
            { vendorId: 0x32ac },   // Dot Inc.
            { vendorId: 0x0bd7 },   // HumanWare / ViewPlus
            { vendorId: 0x11a9 },   // Index
            { vendorId: 0x1868 }
          ]
        }).catch(() => []);
        if (devices && devices.length > 0) {
          const device = devices[0];
          if (!device.opened) await device.open();
          const isDot = (device.vendorId === 0x32ac) || (device.productName || '').toLowerCase().includes('dot');
          this.setDeviceProfile(isDot ? 'dotpad' : 'monarch');
          this.connection = {
            type: 'hid',
            name: device.productName || (isDot ? 'DotPad 320' : 'APH Monarch Braille Display'),
            device
          };
          this.notify('connect', this.getConnectionInfo());
          this.renderCurrentViewport();
          return { success: true, ...this.getConnectionInfo() };
        }
      } catch (err) {
        console.warn('WebHID request dismissed or failed:', err);
      }
    }

    // 4. WebSerial (Monarch / DotPad FTDI USB UART)
    if ((transport === 'auto' || transport === 'serial') && typeof navigator !== 'undefined' && navigator.serial) {
      try {
        // A12 (23 Sep): this used to fall back to an unfiltered requestPort() whenever the
        // vendor-id-filtered request found nothing (or the user cancelled), which reopens the
        // browser's port chooser with every serial device on the system. That defeats the
        // vendor-id filter above, so on failure we now just report no device found instead.
        const port = await navigator.serial.requestPort({
          filters: [
            { usbVendorId: 0x0403, usbProductId: 0x6010 }, // DotPad FTDI FT2232
            { usbVendorId: 0x0403, usbProductId: 0x6015 }  // DotPad FTDI FT-X
          ]
        }).catch(() => null);
        if (port) {
          await port.open({ baudRate: 115200 });
          this.connection = {
            type: 'serial',
            name: target === 'dotpad' ? 'DotPad (WebSerial USB)' : 'APH Monarch (WebSerial USB/Bluetooth)',
            port
          };
          this.notify('connect', this.getConnectionInfo());
          this.renderCurrentViewport();
          return { success: true, ...this.getConnectionInfo() };
        }
      } catch (err) {
        console.warn('WebSerial request dismissed or failed:', err);
      }
    }

    return { success: false, error: 'No device selected or hardware API unavailable.' };
  }

  async disconnect() {
    if (!this.connection) return;
    try {
      if (this.connection.type === 'bluetooth' && this.connection.device?.gatt?.connected) {
        this.connection.device.gatt.disconnect();
      } else if (this.connection.type === 'hid' && this.connection.device?.opened) {
        await this.connection.device.close();
      } else if (this.connection.type === 'serial' && this.connection.port) {
        await this.connection.port.close();
      }
    } catch (e) {
      console.warn('Error during disconnect:', e);
    }
    this.connection = null;
    this.notify('disconnect', null);
  }

  /**
   * Performs the actual hardware write (Bluetooth/Serial/HID) for one viewport/activeFrame.
   * Unbounded by design — callers race this against `pushTimeoutMs`.
   * @private
   */
  async _writeToHardware(viewport, activeFrame) {
    const isDot = this.deviceProfile.id === 'dotpad';

    if (isDot) {
      // Dual-zone DotPad payload: 300 bytes graphics + 20 bytes text
      const activeGraphic = activeFrame.graphicMatrix || viewport.lines;
      const activeBrailleLine = activeFrame.brailleLine;
      const dotpadPackets = encodeDotPadDualZonePackets(activeGraphic, activeBrailleLine);

      if (this.connection.type === 'bluetooth' && this.connection.characteristic) {
        const char = this.connection.characteristic;
        for (const packet of dotpadPackets) {
          try {
            if (char.writeValue) {
              await char.writeValue(packet);
            } else if (char.writeValueWithResponse) {
              await char.writeValueWithResponse(packet);
            } else if (char.writeValueWithoutResponse) {
              await char.writeValueWithoutResponse(packet);
            }
          } catch (wErr) {
            try {
              if (char.writeValueWithResponse) await char.writeValueWithResponse(packet);
              else if (char.writeValueWithoutResponse) await char.writeValueWithoutResponse(packet);
            } catch (retryErr) {
              console.warn('Bluetooth line write error:', retryErr);
            }
          }
          // Pacing delay between line writes for BLE buffer stability
          await new Promise(r => setTimeout(r, 20));
        }
      } else if (this.connection.type === 'serial' && this.connection.port?.writable) {
        const writer = this.connection.port.writable.getWriter();
        try {
          for (const packet of dotpadPackets) {
            await writer.write(packet);
          }
        } finally {
          writer.releaseLock();
        }
      }
    } else {
      // Standard Monarch / HumanWare / USB-IF HID payload
      if (this.connection.type === 'hid' && this.connection.device?.opened) {
        for (let i = 0; i < viewport.lines.length; i++) {
          const report = encodeHidBrailleReport(i + 1, viewport.lines[i]);
          await this.connection.device.sendReport(i + 1, report.subarray(1));
        }
      } else if (this.connection.type === 'serial' && this.connection.port?.writable) {
        const packet = encodeHumanWareFrame(viewport.lines);
        const writer = this.connection.port.writable.getWriter();
        try {
          await writer.write(packet);
        } finally {
          writer.releaseLock();
        }
      }
    }
  }
}

for (const name of Object.getOwnPropertyNames(TactileDisplayConnection.prototype)) {
  if (name === 'constructor') continue;
  Object.defineProperty(TactileDisplayManager.prototype, name, Object.getOwnPropertyDescriptor(TactileDisplayConnection.prototype, name));
}

export { TactileDisplayManager, tactileDisplay };
