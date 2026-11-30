// R34 (fable-review-11nov): hardware code that ships but cannot run. Writing to embossers and live displays is put aside in this version (P-HW, Paul
// 4 Nov 2026), so with the hardware off (the normal page) nothing of it may load or be wired up at start-up:
//
//   * the embosser spooler (format/spooler.mjs) and the display connection module (format/tactile-display-connect.mjs) are not even requested,
//     on Quick Mode or in the editor;
//   * no hardware listener is set up: nothing is added to navigator.serial (hotplug detection), navigator.bluetooth.getDevices (auto-reconnect) is
//     never asked, and the Emboss / Send to embosser buttons do nothing (no device chooser opens);
//   * the Monarch and DotPad emulators still draw (they need only the pure part, format/tactile-display.mjs).
// With the hardware switched on the way tests do it (window.EMBOSS_HARDWARE = true before the page loads, settings.mjs hardwareEnabled), both modules are
// loaded, the hotplug listener is set up, the auto-reconnect runs, the Emboss button asks the browser for a serial port and the simulated displays connect.
//
// Usage: node Emboss/scripts/serve.mjs 8167 &   then   node Emboss/tests/test-hardware-not-loaded.mjs [port]
// Chrome (default) is the gate; EMBOSS_ENGINE=webkit|firefox also works (the device mocks are page scripts).
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) || process.env.PORT || 8137);
const BASE = `http://localhost:${PORT}`;
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail !== '' ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const EDITOR = '/web/editor/index.html';
const QUICK = '/web/index.html';
const SPOOLER = /\/format\/spooler\.mjs/;
const CONNECT = /\/format\/tactile-display-connect\.mjs/;
const PURE = /\/format\/tactile-display\.mjs/;
const browser = await launchBrowser({ args: ['--no-sandbox'] });

// A page with device APIs that only count what is done to them. hw: set window.EMBOSS_HARDWARE before the page loads.
const open = async (settings, { hw = false } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block', locale: 'en-US' });
  await ctx.addInitScript(({ s, hw }) => {
    if (hw) window.EMBOSS_HARDWARE = true;
    try { if (!sessionStorage.getItem('hnl')) { sessionStorage.setItem('hnl', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); } } catch {}
    const c = window.__dev = { serialListeners: [], serialRequests: 0, bleGetDevices: 0, bleRequests: 0, hidRequests: 0 };
    const def = (k, v) => { try { Object.defineProperty(Navigator.prototype, k, { get: () => v, configurable: true }); } catch {} try { Object.defineProperty(navigator, k, { get: () => v, configurable: true }); } catch {} };
    const cancelled = () => { const e = new Error('No device selected.'); e.name = 'NotFoundError'; return e; };
    def('serial', { addEventListener: (t) => c.serialListeners.push(t), removeEventListener() {}, getPorts: async () => [], requestPort: async () => { c.serialRequests++; throw cancelled(); } });
    def('hid', { addEventListener() {}, removeEventListener() {}, getDevices: async () => [], requestDevice: async () => { c.hidRequests++; throw cancelled(); } });
    def('bluetooth', { addEventListener() {}, removeEventListener() {}, getDevices: async () => { c.bleGetDevices++; return []; }, requestDevice: async () => { c.bleRequests++; throw cancelled(); } });
  }, { s: settings, hw });
  const page = await ctx.newPage();
  const errors = [];
  const urls = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => urls.push(r.url()));
  page.on('dialog', (d) => d.accept());
  return { ctx, page, errors, urls };
};
const goEditor = async (page) => {
  await page.goto(BASE + EDITOR, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.exportCurrentDocumentXml === 'function', null, { timeout: 30000 });
  await page.waitForTimeout(1500);
};
const goQuick = async (page) => {
  await page.goto(BASE + QUICK, { waitUntil: 'load' });
  await page.waitForFunction(() => !!document.getElementById('downloadBtn'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
};
const dev = (page) => page.evaluate(() => ({ ...window.__dev }));
const any = (urls, re) => urls.some((u) => re.test(u));
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 38, lines: 25, expertHardware: true, connectionType: 'serial' };

try {
  // ---------- hardware off ----------
  {
    const { ctx, page, errors, urls } = await open(BASE_SET);
    await goEditor(page);
    ok('off, editor: the spooler is not requested', !any(urls, SPOOLER), urls.filter((u) => SPOOLER.test(u)));
    ok('off, editor: the display connection module is not requested', !any(urls, CONNECT), urls.filter((u) => CONNECT.test(u)));
    ok('off, editor: the pure display module (the emulators) is requested', any(urls, PURE));
    const d = await dev(page);
    ok('off, editor: no hotplug listener on navigator.serial', d.serialListeners.length === 0, d.serialListeners);
    ok('off, editor: no Bluetooth auto-reconnect (getDevices never asked)', d.bleGetDevices === 0, d.bleGetDevices);
    await page.evaluate(() => { for (const id of ['embossBtn', 'spoolBtn', 'btnConnectTactile', 'btnConnectHid']) document.getElementById(id)?.click(); });
    await page.waitForTimeout(500);
    const d2 = await dev(page);
    ok('off, editor: the Emboss and connect buttons open no device chooser', d2.serialRequests === 0 && d2.hidRequests === 0 && d2.bleRequests === 0, d2);
    ok('off, editor: no page errors', errors.length === 0, errors);
    await ctx.close();
  }
  for (const [device, canvasId, subId] of [['monarch', 'monarchPanelCanvas', 'monarchPanelSubtitle'], ['dotpad', 'dotpadPanelCanvas', 'dotpadPanelSubtitle']]) {
    const { ctx, page, errors, urls } = await open({ ...BASE_SET, madeFor: device, cells: device === 'monarch' ? 32 : 20, lines: 10 });
    await goEditor(page);
    await page.evaluate(async () => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Hello emulator world.' }] }); await window.render(); });
    await page.waitForTimeout(1200);
    await page.click(device === 'monarch' ? '#tabViewMonarch' : '#tabViewDotPad');   // the emulator tab shows beside the braille for a device template
    await page.waitForTimeout(800);
    const st = await page.evaluate(({ c, s }) => {
      const cv = document.getElementById(c);
      let colours = 0;
      if (cv && cv.width && cv.height) {
        const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        const seen = new Set();
        for (let i = 0; i < px.length && seen.size < 4; i += 4) seen.add(`${px[i]},${px[i + 1]},${px[i + 2]},${px[i + 3]}`);
        colours = seen.size;
      }
      return { colours, subtitle: (document.getElementById(s)?.textContent || '').trim(), hasDisplay: typeof tactileDisplay !== 'undefined' };
    }, { c: canvasId, s: subId });
    ok(`off, ${device}: the emulator draws (canvas has dots, subtitle says which page)`, st.colours >= 2 && st.subtitle.length > 0, st);
    ok(`off, ${device}: ... and still without the spooler or the connection module`, !any(urls, SPOOLER) && !any(urls, CONNECT));
    ok(`off, ${device}: no page errors`, errors.length === 0, errors);
    await ctx.close();
  }
  {
    const { ctx, page, errors, urls } = await open({ ...BASE_SET, simpleMode: true });
    await goQuick(page);
    ok('off, Quick Mode: neither module is requested', !any(urls, SPOOLER) && !any(urls, CONNECT), urls.filter((u) => SPOOLER.test(u) || CONNECT.test(u)));
    const d = await dev(page);
    ok('off, Quick Mode: no hotplug listener on navigator.serial', d.serialListeners.length === 0, d.serialListeners);
    await page.evaluate(() => document.getElementById('downloadEmbossItem')?.click());
    await page.waitForTimeout(400);
    ok('off, Quick Mode: Send to embosser opens no device chooser', (await dev(page)).serialRequests === 0);
    ok('off, Quick Mode: no page errors', errors.length === 0, errors);
    await ctx.close();
  }

  // ---------- hardware on (the way tests switch it on) ----------
  {
    const { ctx, page, errors, urls } = await open(BASE_SET, { hw: true });
    await goEditor(page);
    ok('on, editor: the spooler and the connection module are loaded', any(urls, SPOOLER) && any(urls, CONNECT));
    const d = await dev(page);
    ok('on, editor: hotplug detection listens on navigator.serial', d.serialListeners.includes('connect') && d.serialListeners.includes('disconnect'), d.serialListeners);
    ok('on, editor: the Bluetooth auto-reconnect ran', d.bleGetDevices >= 1, d.bleGetDevices);
    await page.evaluate(async () => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Hello hardware.' }] }); await window.render(); });
    await page.waitForTimeout(800);
    await page.evaluate(() => document.getElementById('embossBtn').click());
    await page.waitForTimeout(800);
    ok('on, editor: the Emboss button asks the browser for a serial port', (await dev(page)).serialRequests === 1, await dev(page));
    await page.evaluate(() => document.getElementById('btnSimulateTactile').click());
    await page.waitForTimeout(800);
    const sim = await page.evaluate(() => ({ connected: tactileDisplay.isConnected(), name: tactileDisplay.getConnectionInfo().name, badge: getComputedStyle(document.getElementById('tactileDisplayBadge')).display }));
    ok('on, editor: the simulated Monarch connects (through the connection module)', sim.connected && /Simulated/.test(sim.name) && sim.badge !== 'none', sim);
    await page.evaluate(() => document.getElementById('btnDisconnectTactile').click());
    await page.waitForTimeout(400);
    ok('on, editor: ... and disconnects', await page.evaluate(() => !tactileDisplay.isConnected()));
    ok('on, editor: no page errors', errors.length === 0, errors);
    await ctx.close();
  }
  {
    const { ctx, page, errors, urls } = await open({ ...BASE_SET, simpleMode: true }, { hw: true });
    await goQuick(page);
    ok('on, Quick Mode: the spooler is loaded and the hotplug listener is set up', any(urls, SPOOLER) && (await dev(page)).serialListeners.includes('connect'));
    ok('on, Quick Mode: no page errors', errors.length === 0, errors);
    await ctx.close();
  }
} catch (e) {
  failures.push({ name: 'suite crashed', detail: String(e && e.stack || e) });
  console.error(e);
}
await browser.close();
console.log(`\n=== Hardware not loaded [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) { for (const f of failures) console.error('  - ' + f.name); process.exit(1); }
