// The Settings dialog, one source for both pages (Paul, 17 Oct 2026, feedback item 9a: Quick Mode's Settings had drifted from the editor's — it still
// offered "Interline Print View", removed from the editor's). The editor's and Quick Mode's <dialog id="settingsDialog"> are both filled from
// SETTINGS_DIALOG_HTML here (mountSettingsDialog), so the sections, options, labels, help text and order cannot differ. Settings that only mean
// something where there is an editor or a document are marked data-scope="editor" and left out of Quick Mode: reading voice and speed (Quick Mode
// no longer reads aloud), the Title field and the explanation bar (Quick Mode has neither), Book details and the document's Braille formatting
// options (they belong to a document being edited), and the live tactile-display connection. Transcriber-only settings carry .fmt-transcriber
// (hidden by the page's own rule unless Transcriber tools is on), on both pages alike. One Emboss (Paul, 4 Nov 2026, EMBOSS-TASKS section P): there is no
// beta lock any more. F12-7a (Paul, 10 Dec 2026; docs/f12-settings-layout.md): Settings has three tabs, in this order, the same with Transcriber tools on or off: Braille
// (everyone: language with the rules, contractions, equations code, device, paper, interpoint, acronyms), User Interface, and Advanced (Transcriber tools only: the
// template picker and its buttons, Book, and the template's own settings and the document's options in their groups, with one "Find an option" box over the whole tab).
// Templates (task X1; Paul, 1 Nov 2026): web/templates.mjs holds the store and the rules; bindTemplateUi below is the one set of controls for both pages.
// What is personal (interface language, appearance, speech) stays on its own tab.
// settings.mjs stays the single store. The editor wires these controls in editor.mjs; Quick Mode wires them with bindSettingsDialog below, which
// is the same behaviour for the controls the two pages share (tests/settings_panes.test.mjs checks every control is wired in both).
import { applyTheme, loadSettings, saveSettings, setGraphics, graphicsOn, MODE_GEOMETRY, MADE_FOR_PAGE, PAGE_SIZE_PRESETS, fillPageSizeSelect, relaxedEnabled, hardwareEnabled } from '/web/settings.mjs';
import { cleanAcronyms } from '/format/acronyms.mjs';   // X8
import { embosserForMadeFor, graphicsModels, paperModels, getDevice, deviceHasGraphics } from '/format/devices.mjs';   // R1/R2: the one device list
import { CODES } from '/Translate/braille-codes.mjs';
import { languageOfCode, brailleLanguageName } from '/web/braille-table.mjs';   // a code's true language and its name (13 Nov 2026)
// R34: the spooler (which judges the embosser connection choices) is loaded only where a test switches the hardware on; the connection controls are never shown otherwise.
let connectionSupport = null;
const spoolerReady = hardwareEnabled() ? import('/format/spooler.mjs').then((m) => { connectionSupport = m.connectionSupport; }).catch(() => {}) : null;
import { t, getOrderedLocales, getLocale, setLocale } from '/web/i18n.mjs';
import { loadStore, writeStore, allTemplates, activeTemplate, differences, templateLabel, displayName, saveAs, saveOver, rename, remove, select, settingsPatch, exportTemplate, exportFileName, importTemplate, BUILTIN_TEMPLATES, DOCUMENT_TEMPLATE_ID } from '/web/templates.mjs';
import { ALL_CONTROLS, DOC_OPTION_GROUPS, DOC_OPTION_PLACE } from '/format/field-registry.mjs';

export const SETTINGS_DIALOG_HTML = `
    <form method="dialog" class="dialog-body">
      <div class="dialog-head"><h2 data-i18n="settings.title">Settings</h2><button formnovalidate value="close" aria-label="Close" data-i18n-aria="common.close"><svg class="icon" aria-hidden="true" focusable="false"><use href="#icon-xmark"/></svg></button></div>
      <div class="settings-layout">
        <nav class="settings-nav" role="tablist" aria-label="Settings Categories" data-i18n-aria="app.dialog.settings_nav_aria">
          <button type="button" class="tab-btn active" data-tab="tab-rules" role="tab" aria-selected="true"><svg aria-hidden="true" focusable="false" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-0.125em"><path d="M4 19V5C4 3.89543 4.89543 3 6 3H19.4C19.7314 3 20 3.26863 20 3.6V16.7143" stroke="currentColor" stroke-linecap="round"/><path d="M6 17L20 17" stroke="currentColor" stroke-linecap="round"/><path d="M6 21L20 21" stroke="currentColor" stroke-linecap="round"/><path d="M6 21C4.89543 21 4 20.1046 4 19C4 17.8954 4.89543 17 6 17" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 7L15 7" stroke="currentColor" stroke-linecap="round"/></svg> <span data-i18n="settings.tab_braille">Braille</span></button>
          <button type="button" class="tab-btn" data-tab="tab-display" role="tab" aria-selected="false"><svg aria-hidden="true" focusable="false" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-0.125em"><path d="M2 21L17 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 21L22 21" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/><path d="M2 16.4V3.6C2 3.26863 2.26863 3 2.6 3H21.4C21.7314 3 22 3.26863 22 3.6V16.4C22 16.7314 21.7314 17 21.4 17H2.6C2.26863 17 2 16.7314 2 16.4Z" stroke="currentColor" stroke-width="1.5"/></svg> <span data-i18n="settings.tab_computer">User Interface</span></button>
          <button type="button" class="tab-btn fmt-transcriber" data-tab="tab-advanced" role="tab" aria-selected="false"><svg aria-hidden="true" focusable="false" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-0.125em"><path d="M6.75469 17.2828L5.32612 7.28284C5.154 6.07798 6.08892 5 7.30602 5H10.694C11.9111 5 12.846 6.07797 12.6739 7.28284L11.2453 17.2828C11.1046 18.2681 10.2607 19 9.26541 19H8.73459C7.73929 19 6.89545 18.2681 6.75469 17.2828Z" stroke="currentColor" stroke-width="1.5"/><path d="M2 12L6 12M22 12L12 12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg> <span data-i18n="settings.tab_advanced">Advanced</span></button>
          <button type="button" class="tab-btn hardware-expert-only" data-tab="tab-hardware" role="tab" aria-selected="false" style="display:none;"><svg aria-hidden="true" focusable="false" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-0.125em"><path d="M17 13.01L17.01 12.9989" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 17H17M6 10V3.6C6 3.26863 6.26863 3 6.6 3H17.4C17.7314 3 18 3.26863 18 3.6V10M21 20.4V14C21 11.7909 19.2091 10 17 10H7C4.79086 10 3 11.7909 3 14V20.4C3 20.7314 3.26863 21 3.6 21H20.4C20.7314 21 21 20.7314 21 20.4Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg> <span data-i18n="settings.tab_embosser">Embosser &amp; Hardware</span></button>
        </nav>
        <div class="settings-panels">
          <div id="tab-rules" class="settings-panel active" role="tabpanel">
            <!-- F12-7a (Paul, 10 Dec 2026; docs/f12-settings-layout.md): the Braille tab is ONE form for everyone, with Transcriber tools on or off: Braille language (English UK /
                 English USA carry the braille rules), Use contractions and Choose contractions, Braille code for equations, Braille device, Paper with Cells and Lines, Interpoint or
                 single-sided beside Paper, and the acronym list. The language and contractions questions act through the Braille code control (#set-language) and the template
                 machinery (bindTemplateUi); the standard is #set-mode. Both controls are kept, hidden, as the values both pages read and save (the Braille code list and the
                 read-only "Braille rules" line are no longer shown). The template picker and its buttons are on the Advanced tab. No intro paragraph and no grey help lines (F12-4):
                 each explanation is the control's tooltip, and is in Help. -->
            <h3 data-i18n="settings.tab_braille">Braille</h3>
            <!-- Paul, 4 Dec 2026: the questions are Braille language (English UK / English USA carry the braille rules), a "Use contractions" tick box (hidden for a language with one
                 braille code), the one Braille device list (it replaces "Made for" and "Embosser model"), and the paper; Cells and Lines show without Transcriber tools only for
                 "Custom size". The stored settings are unchanged: the language drives the Braille code control (#set-language) and the built-in template of the rules, the tick box
                 the code's other level, and the device list the two hidden controls it replaced (#set-madeFor, #set-embosser), which both pages still read and save. -->
            <div class="field"><label for="set-brailleLanguage" data-i18n="settings.braille_language_label">Braille language</label>
              <select id="set-brailleLanguage" aria-describedby="set-brailleLanguageHelp"></select>
              <small id="set-brailleLanguageHelp" class="fmt-help" hidden></small></div>
            <div class="field field-check" id="useContractionsField"><label class="check-label" for="set-useContractions"><input type="checkbox" id="set-useContractions" /> <span data-i18n="settings.use_contractions">Use contractions</span></label></div>
            <div class="field rp-field" id="contractionsField" hidden>
              <!-- Relaxed braille (A91; Paul, 2 Nov 2026: part of the template): one line and a button; the contractions are chosen in a dialog (web/contractions-ui.mjs).
                     Shown with a UEB contracted braille code (no ?relaxed= switch since Paul, 19 Nov 2026). -->
              <div class="rp-line"><span id="contractionsLine">Contractions: All</span> <button type="button" id="contractionsBtn" class="rp-btn" aria-haspopup="dialog" aria-labelledby="contractionsBtn contractionsLine">Choose…</button></div>
            </div>
            <div class="field"><label for="set-mathCode" data-i18n="settings.math_code_label">Braille code for equations</label>
              <select id="set-mathCode">
                <option value="auto" data-i18n="settings.math_auto">Follow the braille rules (Nemeth for BANA, UEB for UKAAF)</option>
                <option value="ueb" data-i18n="settings.math_ueb">UEB Math (Unified English Braille - UK / AU / NZ / US)</option>
                <option value="nemeth" data-i18n="settings.math_nemeth">Nemeth Code (US STEM Standard)</option>
              </select></div>
            <div class="field" id="deviceField"><label for="set-device" data-i18n="settings.device_label">Braille device</label>
                <select id="set-device" aria-describedby="set-deviceNoGraphics" data-i18n-title="settings.device_help" title="The embosser or display this braille is for. It decides which graphics can be made; it never changes the text.">
                  <optgroup label="Embossers, text only" data-i18n-label="settings.device_group_text">
                    <option value="generic" data-i18n="app.settings.embosser_generic">Any braille embosser (text only)</option>
                    <option value="braillo" data-i18n="app.settings.embosser_braillo">Braillo 300 / 600</option>
                    <option value="custom" data-i18n="app.settings.embosser_custom">Simple one-page braille printer</option>
                  </optgroup>
                  <optgroup label="Embossers, text and graphics" data-i18n-label="settings.device_group_graphics">
                    <option value="aph" data-i18n="app.settings.embosser_aph">APH PageBlaster / PixBlaster</option>
                    <option value="viewplus" data-i18n="app.settings.embosser_viewplus">ViewPlus Columbia / Premier</option>
                    <option value="index" data-i18n="app.settings.embosser_index">Index Basic-D / Everest-D V5</option>
                    <option value="romeo" data-i18n="app.settings.embosser_romeo">Romeo 60 / Enabling Juliet 120</option>
                  </optgroup>
                  <optgroup label="Swell paper and braille displays" data-i18n-label="settings.device_group_other">
                    <option value="swell" data-i18n="settings.device_swell">Any embosser, with the graphics on swell paper</option>
                    <option value="monarch" data-i18n="settings.made_for_monarch">APH Monarch (32 × 10)</option>
                    <option value="dotpad" data-i18n="settings.made_for_dotpad">DotPad (20 × 10)</option>
                  </optgroup>
                </select>
                <small id="set-deviceNoGraphics" class="fmt-help device-no-graphics" data-i18n="settings.device_no_graphics" hidden>This device cannot make graphics, so a graphic becomes a note in the braille. For graphics, choose an embosser that embosses graphics, swell paper, a Monarch or a DotPad.</small></div>
            <!-- The controls the new lists replaced, kept hidden as the values both pages read and save: the Braille code list (#set-language: every code, as before), the read-only
                 Braille rules (#set-mode: set by the template or the language choice), and the two the device list replaced (#set-madeFor, #set-embosser; Paul, 4 Dec 2026). -->
            <div hidden>
              <select id="set-language" tabindex="-1" aria-hidden="true">
                  <option value="ueb_g2">English UEB (Grade 2 - Contracted)</option>
                  <option value="ueb_g1">English UEB (Grade 1 - Uncontracted)</option>
                  <option value="welsh_g2">Welsh (Grade 2 - Contracted)</option>
                  <option value="welsh_g1">Welsh (Grade 1 - Uncontracted)</option>
                  <option value="spanish_g1">Spanish (Grade 1)</option>
                  <option value="spanish_g2">Spanish (Grade 2)</option>
                  <option value="french_g1">French (Grade 1)</option>
                  <option value="french_g2">French (Grade 2)</option>
                  <option value="german_g1">German (Grade 1)</option>
                  <option value="german_g2">German (Grade 2)</option>
                  <option value="italian_g1">Italian (Grade 1)</option>
                  <option value="italian_g2">Italian (Grade 2)</option>
                  <option value="gaelic_g1">Gaelic (Grade 1)</option>
                  <option value="gaelic_g2">Gaelic (Grade 2)</option>
                </select>
              <select id="set-mode" disabled tabindex="-1" aria-hidden="true">
                <option value="ukaaf" data-i18n="settings.standard_ukaaf">UKAAF (UK and international)</option>
                <option value="bana" data-i18n="settings.standard_bana">BANA (USA and Canada)</option>
              </select>
              <select id="set-madeFor" tabindex="-1" aria-hidden="true">
                <option value="paper"></option><option value="paper-graphics"></option><option value="paper-swell"></option>
                <option value="monarch"></option><option value="dotpad"></option>
              </select>
              <select id="set-embosser" tabindex="-1" aria-hidden="true">
                <option value="generic"></option><option value="aph"></option><option value="viewplus"></option><option value="braillo"></option>
                <option value="index"></option><option value="romeo"></option><option value="custom"></option>
              </select>
            </div>
            <!-- Paper, and Interpoint or single-sided beside it, for everyone (Paul, 10 Dec 2026, Q1); a Monarch or DotPad fixes the page and has no interpoint (syncMadeForControls) -->
            <div class="field-row" id="paperRow">
              <div class="field" id="pageSizeField">
              <label for="set-pageSize" data-i18n="settings.paper_label">Paper</label>
              <select id="set-pageSize">
                  <option value="" data-i18n="settings.page_size_custom">Custom size</option>
                  <option value="us-38x25" data-i18n="settings.page_size_us_38x25">US braille paper 11 × 11½ in (38 × 25)</option>
                  <option value="us-40x25" data-i18n="settings.page_size_us_40x25">US braille paper 11 × 11½ in (40 × 25)</option>
                  <option value="uk-38x27" data-i18n="settings.page_size_uk_38x27">UK 12in paper (38 × 27)</option>
                  <option value="uk-40x27" data-i18n="settings.page_size_uk_40x27">UK 12in paper (40 × 27)</option>
                  <option value="uk-28x27" data-i18n="settings.page_size_uk_28x27">UK A4 (28 × 27)</option>
                  <option value="uk-30x27" data-i18n="settings.page_size_uk_30x27">UK A4 (30 × 27)</option>
                </select>
            </div>
              <div class="field" id="duplexField"><label for="set-embosserDuplex" data-i18n="settings.duplex_label">Interpoint or single-sided</label>
                <select id="set-embosserDuplex">
                  <option value="double" data-i18n="settings.duplex_double">Interpoint (both sides of the paper)</option>
                  <option value="single" data-i18n="settings.duplex_single">Single-sided</option>
                </select></div>
            </div>
            <p class="fmt-help" id="pageSizeFixed" hidden></p>
            <div class="field-row" id="cellsLinesRow" style="margin-bottom:12px;">
              <div class="field"><label for="set-cells" data-i18n="settings.geometry_cells">Cells per line</label><input id="set-cells" type="number" min="10" max="60" value="38" /></div>
              <div class="field"><label for="set-lines" data-i18n="settings.geometry_lines">Lines per page</label><input id="set-lines" type="number" min="10" max="45" value="25" /></div>
            </div>
            <!-- X8 (Paul, 5 Dec 2026): the acronym list, kept on this computer (not in a template or a document); on the Braille tab with the other braille choices (Paul, 9 Dec 2026).
                 Each acronym, as it is written, is brailled uncontracted wherever it stands as a word, in every document, with UEB contracted braille. -->
            <div class="field" id="acronymsField" style="margin-top:14px; padding-top:10px; border-top:1px solid var(--line);">
              <label for="set-acronyms" data-i18n="app.settings.acronyms_label">Acronyms brailled uncontracted</label>
              <textarea id="set-acronyms" rows="3" spellcheck="false" autocapitalize="off" autocomplete="off" data-i18n-title="app.settings.acronyms_help" title="One per line, written as in the text (capitals count), for example NASA or WHO. Each is brailled without contractions wherever it stands as a word, in every document on this computer. UEB contracted braille only." style="width:100%; box-sizing:border-box; font:inherit; resize:vertical;"></textarea>
            </div>
          </div>

          <div id="tab-hardware" class="settings-panel" role="tabpanel">
            <h3 data-i18n="settings.tab_embosser">Embosser Hardware &amp; Connection</h3>
            <div class="field"><label for="set-connectionType" data-i18n="settings.connection_type_label">Connection Mode</label>
              <select id="set-connectionType">
                <option value="serial" data-i18n="settings.conn_serial">USB Serial / Direct Cable (WebSerial)</option>
                <option value="hid" data-i18n="settings.conn_hid">USB HID / Driverless (Universal WebHID)</option>
                <option value="ble" data-i18n="settings.conn_ble">Wireless Bluetooth Low Energy (Web Bluetooth)</option>
                <option value="network" data-i18n="settings.conn_network">Network / Wi-Fi (REST / WebSocket / IP)</option>
              </select>
              <small id="connectionUnavailableHint" role="status" style="display:none; color:var(--muted); font-size:.78rem; margin-top:4px;"></small></div>
            <!-- One Emboss (Paul, 4 Nov 2026, section P): the embosser model and interpoint / single-sided moved to Template settings. This tab (connection, baud rate,
                 the live display) belongs to writing to devices, which is put aside: it is never shown (hardwareEnabled, settings.mjs). -->
            <div id="networkSettingsGroup" style="display:none; background:var(--btn-bg); border:1px solid var(--line); border-radius:6px; padding:10px 12px; margin-bottom:12px;">
              <h4 style="margin:0 0 8px 0; font-size:.9rem; color:var(--ink);" data-i18n="app.settings.network_heading">Network Embosser (REST / Port 9100 / IP)</h4>
              <div class="field-row">
                <div class="field"><label for="set-networkHost" data-i18n="settings.network_host_label">IP Address or Hostname</label><input id="set-networkHost" type="text" placeholder="192.168.1.150" value="192.168.1.150" /></div>
                <div class="field" style="max-width:110px;"><label for="set-networkPort" data-i18n="settings.network_port_label">Port</label><input id="set-networkPort" type="number" min="1" max="65535" value="9100" /></div>
              </div>
              <small style="color:var(--muted); font-size:.78rem; display:block; margin-top:4px;" data-i18n="app.settings.network_hint">Supports modern HTTP REST /api/print endpoints or raw TCP port 9100.</small>
            </div>
            <div id="bleSettingsGroup" style="display:none; background:var(--btn-bg); border:1px solid var(--line); border-radius:6px; padding:10px 12px; margin-bottom:12px;">
              <h4 style="margin:0 0 8px 0; font-size:.9rem; color:var(--ink);" data-i18n="app.settings.ble_heading">Wireless Bluetooth Low Energy (BLE)</h4>
              <small style="color:var(--muted); font-size:.78rem; display:block;" data-i18n="app.settings.ble_hint">Direct wireless pairing with custom GATT 0xFEB0, DotPad, or Nordic UART embossers without cables or OS drivers.</small>
            </div>
            <div id="hidSettingsGroup" style="display:none; background:var(--btn-bg); border:1px solid var(--line); border-radius:6px; padding:10px 12px; margin-bottom:12px;">
              <h4 style="margin:0 0 8px 0; font-size:.9rem; color:var(--ink);" data-i18n="app.settings.hid_heading">Driverless Universal USB (WebHID)</h4>
              <small style="color:var(--muted); font-size:.78rem; display:block;" data-i18n="app.settings.hid_hint">Connect directly to custom microcontroller embossers (ESP32-S3, RP2040/RP2350, STM32, Arduino) bypassing OS printer-driver lockouts.</small>
            </div>
            <div id="serialBaudGroup" class="field" style="display:none;"><label for="set-baudRate" data-i18n="settings.baud_rate_label">Hardware Serial Baud Rate</label>
              <select id="set-baudRate">
                <option value="9600" data-i18n="app.settings.baud_standard">9600 bps (Standard)</option>
                <option value="19200">19200 bps</option>
                <option value="38400">38400 bps</option>
                <option value="115200" data-i18n="app.settings.baud_high">115200 bps (High Speed)</option>
              </select></div>
            <div class="field" data-scope="editor" style="margin-top:16px;border-top:1px solid var(--line);padding-top:12px;">
              <div class="field-label" style="font-weight:600;font-size:0.88rem;color:var(--ink);" data-i18n="app.settings.tactile_heading">Tactile Display Live Stream (APH Monarch / DotPad / HID)</div>
              <div style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap;">
                <button type="button" id="btnConnectTactile" class="tb-btn" style="padding:7px 14px;background:var(--pill-bg);color:var(--ink);border:1px solid var(--line);border-radius:7px;font-weight:600;cursor:pointer;" data-i18n="app.settings.tactile_connect_ble">Connect Bluetooth (DotPad BLE)</button>
                <button type="button" id="btnConnectHid" class="tb-btn" style="padding:7px 14px;background:var(--pill-bg);border:1px solid var(--line);color:var(--ink);border-radius:7px;font-weight:600;cursor:pointer;" data-i18n="app.settings.tactile_connect_hid">Connect USB / HID (Monarch)</button>
                <button type="button" id="btnDisconnectTactile" class="tb-btn" style="padding:7px 14px;background:var(--pill-bg);border:1px solid var(--line);color:var(--ink);border-radius:7px;font-weight:600;cursor:pointer;display:none;" data-i18n="app.settings.tactile_disconnect">Disconnect Display</button>
                <button type="button" id="btnSimulateTactile" class="tb-btn" style="padding:7px 14px;background:var(--pill-bg);border:1px solid var(--line);color:var(--ink);border-radius:7px;font-weight:600;cursor:pointer;" data-i18n="app.settings.tactile_sim_monarch">Test Simulated Monarch (32×10)</button>
                <button type="button" id="btnSimulateDotPad" class="tb-btn" style="padding:7px 14px;background:var(--pill-bg);border:1px solid var(--line);color:var(--ink);border-radius:7px;font-weight:600;cursor:pointer;" data-i18n="app.settings.tactile_sim_dotpad">Test Simulated DotPad (20×10 + 20)</button>
                <span id="tactileConnStatus" style="font-size:0.84rem;color:var(--muted);font-weight:500;" data-i18n="app.settings.tactile_none">No display connected</span>
              </div>
              <small style="display:block;margin-top:6px;color:var(--muted);font-size:.78rem;" data-i18n="app.settings.tactile_hint">Streams the live braille viewport and tactile graphics directly over WebBluetooth (DotPad BLE UART) or WebHID (Monarch/USB) without external drivers.</small>
            </div>
          </div>

          <div id="tab-display" class="settings-panel" role="tabpanel">
            <h3 data-i18n="settings.tab_computer">User Interface</h3>
            <div class="field" style="margin-bottom:14px;">
              <label for="set-theme" data-i18n="settings.theme_label">Appearance</label>
              <select id="set-theme">
                <option value="system" data-i18n="settings.theme_system">Follow the system</option>
                <option value="light" data-i18n="settings.theme_light">Light</option>
                <option value="dark" data-i18n="settings.theme_dark">Dark</option>
              </select>
            </div>
            <div class="field" style="margin-bottom:14px;">
              <label for="set-uiLanguage" data-i18n="settings.language_label">Interface Language</label>
              <select id="set-uiLanguage" data-i18n-title="settings.language_help" title="Select the language used for buttons, menus, dialogs, and screen reader announcements.">
                <option value="en">English (English)</option>
                <option value="es">Español (Spanish)</option>
                <option value="fr">Français (French)</option>
                <option value="de">Deutsch (German)</option>
                <option value="pt">Português (Portuguese)</option>
                <option value="it">Italiano (Italian)</option>
                <option value="nl">Nederlands (Dutch)</option>
                <option value="ar">العربية (Arabic)</option>
                <option value="he">עברית (Hebrew)</option>
              </select>
            </div>
            <div class="field field-check">
              <label class="check-label" for="set-asciiBraille" data-i18n-title="settings.tip_ascii" title="Useful for checking a BRF file.">
                <input type="checkbox" id="set-asciiBraille" />
                <span><strong data-i18n="toolbar.toggle_brf">Show braille as BRF letters instead of dots</strong></span>
              </label>
            </div>
            <div class="field field-check" data-scope="editor">
              <label class="check-label" for="set-showTitleField" data-i18n-title="settings.tip_title_field" title="The document's title, which Emboss puts at the top of the braille.">
                <input type="checkbox" id="set-showTitleField" />
                <span><strong data-i18n="app.settings.show_title_field">Show the Title field above the text</strong></span>
              </label>
            </div>
            <div class="field field-check" data-scope="editor">
              <label class="check-label" for="set-showExplanationBar" data-i18n-title="settings.tip_explanation_bar" title="The strip under the text and braille that explains the braille for the word you are on.">
                <input type="checkbox" id="set-showExplanationBar" />
                <span><strong data-i18n="app.settings.show_explanation_bar">Show the explanation bar</strong></span>
              </label>
            </div>
            <div class="field-row" data-scope="editor" style="margin-top:14px; padding-top:10px; border-top:1px solid var(--line);">
              <div class="field"><label for="set-voice" data-i18n="settings.voice_label">Reading Voice</label><select id="set-voice"></select></div>
              <div class="field"><label for="set-rate"><span data-i18n="settings.speed_label">Reading Speed</span> <span id="rateVal" class="rate-val"></span></label>
                <input id="set-rate" type="range" min="0.5" max="2" step="0.1" value="1" /></div>
            </div>
            <!-- One Emboss (Paul, 4 Nov 2026, section P item 2): the Transcriber tools switch is here, for everyone, off at first. With it on, the Advanced tab and the transcriber controls show.
                 It shows and hides tools only; it never changes the braille. -->
            <div class="field field-check" style="margin-top:14px; padding-top:10px; border-top:1px solid var(--line);">
              <label class="check-label" for="set-transcriberTools" data-i18n-title="app.settings.transcriber_tools_help" title="Adds the tools for formal braille books: title and notes pages, special symbols, volumes and advanced formatting.">
                <input type="checkbox" id="set-transcriberTools" />
                <span><strong data-i18n="app.settings.transcriber_tools">Show transcriber tools</strong></span>
              </label>
            </div>
            <!-- The graphics switch (Paul, 11 Nov 2026, D-R1 / R20; F12-13, Paul, 10 Dec 2026: only with Transcriber tools on): tactile graphics in every form under one tick box, off at first,
                 directly under the Show transcriber tools switch; Ctrl/Cmd+Shift+\ toggles it, also only with the tools on. -->
            <div class="field field-check fmt-transcriber">
              <label class="check-label" for="set-graphics" data-i18n-title="app.settings.graphics_help" title="Pictures for touch: the tactile graphics library, drawing and graphs of equations. Ctrl/Cmd+Shift+\\ turns them on and off.">
                <input type="checkbox" id="set-graphics" />
                <span><strong data-i18n="app.settings.graphics_label">Tactile graphics</strong></span>
              </label>
            </div>
            <!-- X7 (Paul, 5 Dec 2026): the name proofreader comments are signed with; the editor only, a Transcriber tool -->
            <div class="field fmt-transcriber" id="commentAuthorField" data-scope="editor" style="margin-top:14px; padding-top:10px; border-top:1px solid var(--line);">
              <label for="set-commentAuthor" data-i18n="app.settings.comment_author_label">Your name for comments</label>
              <input type="text" id="set-commentAuthor" maxlength="100" autocomplete="name" data-i18n-title="app.settings.comment_author_help" title="Comments you add are signed with this name. Left empty, they are signed &quot;Proofreader&quot;. Kept on this computer." style="width:100%; box-sizing:border-box;" />
            </div>
          </div>

          <div id="tab-advanced" class="settings-panel fmt-transcriber" role="tabpanel">
            <!-- F12-7a (Paul, 10 Dec 2026; docs/f12-settings-layout.md): Advanced is for Transcriber tools only. One "Find an option" box filters the whole tab (bindDocumentPane, below). The groups
                 are Template, Book, Pages and volumes, Headings and contents, Text and punctuation, Lists and tables, Symbols and end markers. The template's own settings (paragraph style,
                 quotation marks, volume split, list format, table layout) are written here in their groups; the document options (the doc* controls, built by the editor from
                 format/field-registry.mjs, saved with the document) are put into the same groups by bindDocumentPane and carry a small "This document" tag. In Quick Mode there is no document:
                 only the template's own settings and the covers show. An .adv-item is one thing the filter shows or hides. -->
            <h3 data-i18n="settings.tab_advanced">Advanced</h3>
            <div class="field doc-filter">
              <label for="docFilter" data-i18n="settings.doc_filter_label">Find an option</label>
              <input id="docFilter" type="search" autocomplete="off" aria-describedby="docFilterCount" data-i18n-placeholder="settings.doc_filter_placeholder" placeholder="Type a word, for example bullets" />
              <p id="docFilterCount" class="fmt-help" role="status" aria-live="polite"></p>
            </div>
            <p id="docFilterNone" class="fmt-help doc-filter-none" data-i18n="settings.doc_filter_none" hidden>No options match. Clear the box to see them all.</p>
            <div class="doc-group" role="group" data-doc-group="template" aria-labelledby="docGroup-template">
              <h4 id="docGroup-template" data-i18n="settings.group_template">Template</h4>
              <div class="adv-item">
                <div class="field"><label for="tplSelect" data-i18n="templates.label">Template</label>
                  <select id="tplSelect" aria-describedby="tplState"></select></div>
                <p id="tplState" class="tpl-state"></p>
                <div class="tpl-actions" role="group" aria-label="Template actions" data-i18n-aria="templates.actions_aria">
                  <button type="button" id="tplRevert" class="pill-btn" data-i18n="templates.revert">Undo changes</button>
                  <button type="button" id="tplSave" class="pill-btn" data-i18n="templates.save">Save</button>
                  <button type="button" id="tplSaveAs" class="pill-btn" data-i18n="templates.save_as">Save as…</button>
                  <button type="button" id="tplRename" class="pill-btn" data-i18n="templates.rename">Rename…</button>
                  <button type="button" id="tplDelete" class="pill-btn danger" data-i18n="templates.delete">Delete…</button>
                  <button type="button" id="tplExport" class="pill-btn" data-i18n="templates.export">Export…</button>
                  <button type="button" id="tplImport" class="pill-btn" data-i18n="templates.import">Import…</button>
                </div>
                <input type="file" id="tplImportFile" accept=".json,application/json" hidden tabindex="-1" aria-hidden="true" />
                <div id="tplAsk" class="tpl-ask" role="group" aria-labelledby="tplAskLabel" hidden>
                  <label id="tplAskLabel" for="tplAskName"></label>
                  <input type="text" id="tplAskName" maxlength="60" autocomplete="off" aria-describedby="tplAskError" />
                  <p id="tplAskError" class="tpl-error" role="alert"></p>
                  <div class="tpl-ask-buttons">
                    <button type="button" id="tplAskOk" class="pill-btn" data-i18n="templates.ok">OK</button>
                    <button type="button" id="tplAskCancel" class="pill-btn" data-i18n="templates.cancel">Cancel</button>
                  </div>
                </div>
                <p id="tplStatus" class="tpl-status" role="status" aria-live="polite"></p>
              </div>
            </div>
            <div class="doc-group" role="group" data-doc-group="book" aria-labelledby="docGroup-book">
              <h4 id="docGroup-book" data-i18n="settings.book_heading">Book</h4>
              <div class="field adv-item">
                <label class="check-label" for="set-includeCovers" data-i18n-title="settings.tip_covers" title="Embossed title covers when splitting books.">
                  <input type="checkbox" id="set-includeCovers" />
                  <span><strong data-i18n="settings.include_covers">Tactile Volume Covers</strong></span>
                </label>
              </div>
              <div class="field adv-item" data-scope="editor">
                <button type="button" id="btnTitlepageDetails" data-i18n="app.titlepage_details.menu_item" data-i18n-title="app.titlepage_details.menu_item_title" title="The book's title, authors, publisher, ISBN, transcriber and other Title Page facts (K29)">Book details…</button>
              </div>
            </div>
            <div class="doc-group" role="group" data-doc-group="pages" aria-labelledby="docGroup-pages">
              <h4 id="docGroup-pages" data-i18n="app.braille_fmt.doc_group_pages">Pages and volumes</h4>
              <div class="field adv-item"><label for="set-volumePages" data-i18n="settings.volume_pages_label">Volume Split Interval (0 = single volume)</label>
                <input id="set-volumePages" type="number" min="0" max="500" value="0" /></div>
            </div>
            <div class="doc-group" role="group" data-doc-group="contents" aria-labelledby="docGroup-contents">
              <h4 id="docGroup-contents" data-i18n="app.braille_fmt.doc_group_headings">Headings and contents</h4>
            </div>
            <div class="doc-group" role="group" data-doc-group="text" aria-labelledby="docGroup-text">
              <h4 id="docGroup-text" data-i18n="app.braille_fmt.doc_group_text">Text and punctuation</h4>
              <div class="field adv-item"><label for="set-paragraphStyle" data-i18n="settings.paragraph_style_label">Paragraph Style</label>
                <select id="set-paragraphStyle"><option value="indented" data-i18n="settings.paragraph_indented">Indented (3-1, standard)</option><option value="block" data-i18n="settings.paragraph_block">Block (1-1, blank lines)</option><option value="indented-spaced" data-i18n="settings.paragraph_indented_spaced">Indented, blank line before each paragraph (UKAAF)</option></select></div>
              <div class="field adv-item"><label for="set-quoteStyle" data-i18n="settings.quote_style_label">Quotation Marks</label>
                <select id="set-quoteStyle"><option value="faithful" data-i18n="settings.quote_faithful">Faithful</option><option value="exchange" data-i18n="settings.quote_exchange">Exchange</option></select></div>
            </div>
            <div class="doc-group" role="group" data-doc-group="lists" aria-labelledby="docGroup-lists">
              <h4 id="docGroup-lists" data-i18n="app.braille_fmt.doc_group_listtables">Lists and tables</h4>
              <div class="field adv-item"><label for="set-listStyle" data-i18n="settings.list_style_label">List Format</label>
                <select id="set-listStyle"><option value="spaced" data-i18n="app.settings.list_spaced">Blank-line list (1-3)</option><option value="compact" data-i18n="app.settings.list_compact">Compact list (5-1)</option></select></div>
              <div class="field adv-item"><label for="set-tableFormat" data-i18n="settings.table_format_label">Table Layout</label>
                <select id="set-tableFormat" data-i18n-title="settings.table_format_help" title="Auto: Listed if wide, Columnar if small. Vertical Division: sections side by side. Facing Pages: read across a left and right page. Interchanged Columns and Rows: transposed to fit. Stairstep: four columns or fewer. Linear: one line per row.">
                  <option value="auto" data-i18n="settings.table_auto">Auto</option>
                  <option value="listed" data-i18n="settings.table_listed">Listed Table Format (UKAAF §8 / BANA §11)</option>
                  <option value="columnar" data-i18n="settings.table_columnar">Columnar Table Format</option>
                  <option value="vertical" data-i18n="settings.table_vertical">Vertical Division (BANA §11.14)</option>
                  <option value="facing" data-i18n="settings.table_facing">Facing Pages (BANA §11.13)</option>
                  <option value="interchange" data-i18n="settings.table_interchange">Interchanged Columns and Rows (BANA §11.15)</option>
                  <option value="stairstep" data-i18n="settings.table_stairstep">Stairstep (BANA §11.18)</option>
                  <option value="linear" data-i18n="settings.table_linear">Linear (BANA §11.17)</option>
                </select></div>
            </div>
            <div class="doc-group" role="group" data-doc-group="symbols" aria-labelledby="docGroup-symbols">
              <h4 id="docGroup-symbols" data-i18n="app.braille_fmt.doc_group_symbols">Symbols and end markers</h4>
            </div>
            <fieldset id="docOptionsGroup" class="doc-options" data-scope="editor">
              <legend class="sr-only" data-i18n="app.braille_fmt.doc_title">Braille formatting options</legend>
              <!-- The option controls are built by editor.mjs from Emboss/format/field-registry.mjs (doc options), then put into the groups above by bindDocumentPane (DOC_OPTION_GROUPS / DOC_OPTION_PLACE). -->
            </fieldset>
          </div>
        </div>
      </div>
      <div class="dialog-foot"><button formnovalidate value="close" class="pill-btn" data-i18n="common.done">Done</button></div>
    </form>
  `;

// Controls that only the editor has (data-scope="editor"), by id: Quick Mode leaves these out, and a test pins the list.
export const EDITOR_ONLY_IDS = ['set-voice', 'set-rate', 'set-showTitleField', 'set-showExplanationBar', 'btnTitlepageDetails', 'docOptionsGroup', 'btnConnectTactile', 'btnConnectHid', 'btnDisconnectTactile', 'btnSimulateTactile', 'btnSimulateDotPad', 'set-commentAuthor'];   // set-commentAuthor: X7; the filter box (#docFilter) is on both pages since F12-7a (10 Dec 2026)

export function mountSettingsDialog(dialog, { page = 'editor' } = {}) {
  if (!dialog) return null;
  dialog.innerHTML = SETTINGS_DIALOG_HTML;
  if (page !== 'editor') for (const e of dialog.querySelectorAll('[data-scope="editor"]')) e.remove();
  wireDeviceControl(dialog);
  return dialog;
}

// The Braille device list (Paul, 4 Dec 2026) is one answer for the two stored values it replaced: "made for" and the embosser model. A paper model is its own
// device (with embossed graphics when the model can emboss them); swell paper, the Monarch and the DotPad keep the embosser model already stored.
// What the list shows for the stored pair is what the pair does: text-only paper shows its model only when that model is text-only, else "Any braille embosser"
// (the model is then unused: a graphic is a note in the braille).
export function deviceOf(madeFor, embosser) {
  if (madeFor === 'monarch' || madeFor === 'dotpad') return madeFor;
  if (madeFor === 'paper-swell') return 'swell';
  const model = paperModels().includes(embosser) ? embosser : 'generic';
  if (madeFor === 'paper-graphics') return graphicsModels().includes(model) ? model : 'viewplus';
  return graphicsModels().includes(model) ? 'generic' : model;
}
export function madeForOfDevice(device, embosser) {
  if (device === 'monarch' || device === 'dotpad') return { madeFor: device, embosser };
  if (device === 'swell') return { madeFor: 'paper-swell', embosser };
  const model = paperModels().includes(device) ? device : 'generic';
  return { madeFor: graphicsModels().includes(model) ? 'paper-graphics' : 'paper', embosser: model };
}
// Choosing a device sets the two hidden controls and hands the change to the page's own "made for" handler (it fixes a display's page and saves).
export function wireDeviceControl(root) {
  const q = (id) => root.querySelector('#' + id);
  const dev = q('set-device');
  dev?.addEventListener('change', () => {
    const mf = q('set-madeFor'), emb = q('set-embosser');
    if (!mf || !emb) return;
    const { madeFor, embosser } = madeForOfDevice(dev.value, emb.value);
    emb.value = embosser;
    mf.value = madeFor;
    mf.dispatchEvent(new Event('change', { bubbles: true }));
  });
  // Paper: "Custom size" chosen on purpose is remembered (fillPageSizeSelect keeps it), and shows Cells and Lines at once
  const paper = q('set-pageSize');
  paper?.addEventListener('change', () => {
    paper.dataset.custom = paper.value === '' ? '1' : '';
    q('cellsLinesRow')?.classList.toggle('ev-collapsed', paper.value !== '');
  });
}

// The device and the controls it governs, for both pages (after every change). A Monarch or DotPad fixes the page: the Paper list is replaced by a line saying
// so, and Cells and Lines are shown, unchangeable, only with Transcriber tools. Without them, Cells and Lines show only for "Custom size" (Paul, 4 Dec 2026).
// Interpoint is for embossers only. `root` is the dialog (Quick Mode) or the document (editor).
export function syncMadeForControls(root, madeFor) {
  const q = (id) => root.querySelector('#' + id);
  const device = madeFor === 'monarch' || madeFor === 'dotpad';
  const dev = q('set-device');
  const value = deviceOf(madeFor, q('set-embosser')?.value);
  if (dev && dev.value !== value) dev.value = value;
  for (const id of ['set-pageSize', 'set-cells', 'set-lines']) { const e = q(id); if (e) e.disabled = device; }
  { const e = q('pageSizeField'); if (e) e.hidden = device; }
  { const e = q('duplexField'); if (e) e.style.display = device ? 'none' : ''; }
  const note = q('pageSizeFixed');
  if (note) {
    note.hidden = !device;
    const page = device ? MADE_FOR_PAGE[madeFor] : null;
    note.textContent = page ? tOr('settings.page_fixed_device', '{device} sets the page: {cells} cells by {lines} lines.', { device: getDevice(madeFor)?.plain || madeFor, cells: page.cells, lines: page.lines }) : '';
  }
  const row = q('cellsLinesRow');
  if (row && !row.contains(root.ownerDocument?.activeElement || root.activeElement)) row.classList.toggle('ev-collapsed', device || (q('set-pageSize')?.value ?? '') !== '');
  const hint = q('set-deviceNoGraphics');
  if (hint) hint.hidden = deviceHasGraphics(value);   // and shown only with the graphics switch on (CSS: body.graphics-on)
}
// Choosing "Made for" puts the page size in the fields (the same way a page size preset does): the device's own, or - back on Paper - the standard's usual page.
// Between the paper answers (text only / embossed graphics / swell) the page the user chose stays (R2); `previous` is the answer being left.
export function applyMadeForSize(root, madeFor, mode, previous) {
  if (!MADE_FOR_PAGE[madeFor] && !MADE_FOR_PAGE[previous] && previous !== undefined) return;
  const g = MADE_FOR_PAGE[madeFor] || MODE_GEOMETRY[mode] || MODE_GEOMETRY.ukaaf;
  const cells = root.querySelector('#set-cells'), lines = root.querySelector('#set-lines');
  if (cells) cells.value = g.cells;
  if (lines) lines.value = g.lines;
}

// Appearance (Paul, 18 Nov 2026): the choice is saved and applied at once. One wiring for both pages - the editor calls it too.
export function wireThemeControl(sel) {
  if (!sel) return;
  sel.value = loadSettings().theme;
  sel.addEventListener('change', () => { const { theme } = saveSettings({ theme: sel.value }); applyTheme(theme); });
}

// The tabs: one panel shows at a time.
export function wireSettingsTabs(dialog) {
  dialog.querySelectorAll('.settings-nav .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tabId = btn.getAttribute('data-tab');
      dialog.querySelectorAll('.tab-btn').forEach((b) => { const on = b === btn; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
      dialog.querySelectorAll('.settings-panel').forEach((p) => p.classList.toggle('active', p.id === tabId));
    });
  });
}

// ---- Advanced (F12-7a; Paul, 10 Dec 2026; was R4's "This document", 11 Nov 2026) ----
// One filter box over the whole Advanced tab. What it shows and hides are the items: each template setting written in the tab (.adv-item: the template block, the covers, Book
// details, the volume split, paragraph style, quotation marks, list format, table layout) and each document option (the doc* controls editor.mjs builds into #docOptionsGroup from
// format/field-registry.mjs, saved with the document). The document options are put into their groups (DOC_OPTION_PLACE) among the template's own settings, each with a small
// "This document" tag, and are shown only when they apply to the document's standard (the one in force, #set-mode). The filter narrows what is left by the words in an item's text
// or tooltip (every word must be there, any case); the count under it is a polite live region and says "No options match" when nothing is left. A group with nothing left is hidden.
// Items that do not show are only hidden: they stay in the page with their values, so a document's saved choices are never lost by looking at the other standard. Both pages
// call it (Quick Mode has no document options: only the template's own settings, and it still filters them). Returns { apply }, or null if already organised or there is no such tab.
export function bindDocumentPane(dialog) {
  const panel = dialog?.querySelector('#tab-advanced'), filter = dialog?.querySelector('#docFilter');
  if (!panel || !filter || panel.dataset.organised) return null;
  panel.dataset.organised = '1';
  const sections = {};
  for (const sec of panel.querySelectorAll('[data-doc-group]')) sections[sec.dataset.docGroup] = sec;
  const box = panel.querySelector('#docOptionsGroup');
  const wraps = box ? [...box.querySelectorAll(':scope > [data-field]')] : [];
  for (const w of wraps) {
    const id = w.querySelector('input, select, textarea')?.id;
    const place = DOC_OPTION_PLACE[id] || { group: DOC_OPTION_GROUPS[DOC_OPTION_GROUPS.length - 1].id };   // an option with no place yet still shows, under the last group
    (sections[place.group] || sections[DOC_OPTION_GROUPS[DOC_OPTION_GROUPS.length - 1].id]).append(w);
    if (place.standard) w.dataset.standard = place.standard;
    w.classList.add('adv-item');
    // the small tag: this one is saved with the document, not with the template. A sibling of the label (a label's own words are replaced when the page is translated).
    const tag = document.createElement('span');
    tag.className = 'doc-tag'; tag.dataset.i18n = 'settings.this_document_tag'; tag.textContent = 'This document';
    const label = w.querySelector('label');
    if (label) label.after(tag); else w.append(tag);
  }
  const items = [...panel.querySelectorAll('.adv-item')];
  const count = dialog.querySelector('#docFilterCount'), none = dialog.querySelector('#docFilterNone');
  const hay = (w) => [w.textContent, ...[w, ...w.querySelectorAll('[title]')].map((e) => e.getAttribute('title') || '')].join(' ').toLowerCase();
  const apply = () => {
    const std = dialog.querySelector('#set-mode')?.value === 'bana' ? 'bana' : 'ukaaf';
    const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    for (const w of items) {
      const text = words.length ? hay(w) : '';
      const show = (!w.dataset.standard || w.dataset.standard === std) && words.every((x) => text.includes(x));
      w.hidden = !show;
      if (show) n++;
    }
    for (const sec of Object.values(sections)) sec.hidden = !sec.querySelector('.adv-item:not([hidden])');
    if (none) none.hidden = n > 0;
    if (count) count.textContent = n === 0 ? tOr('settings.doc_filter_none', 'No options match. Clear the box to see them all.')
      : !words.length ? tOr('settings.filter_count_all', '{n} options', { n })
      : n === 1 ? tOr('settings.doc_filter_count_one', '1 option shown') : tOr('settings.doc_filter_count_n', '{n} options shown', { n });
  };
  filter.addEventListener('input', apply);
  window.addEventListener('i18n:localechange', apply);   // the count line is worded again when the interface language is loaded or changed
  // The standard can change while the dialog is shut (a template, the Braille language, a document that records its own): look again whenever Settings opens or this tab is chosen.
  dialog.querySelector('.tab-btn[data-tab="tab-advanced"]')?.addEventListener('click', apply);
  new MutationObserver(apply).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  dialog.addEventListener('change', apply);
  apply();
  return { apply };
}

const tOr = (key, fallback, params = {}) => { const v = t(key, params); return v && v !== key ? v : String(fallback).replace(/\{(\w+)\}/g, (_, k) => params[k] ?? ''); };
const uiText = (key, params = {}, fallback = '') => tOr(key, fallback, params);
const displayNames = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames([globalThis.navigator?.language || 'en'], { type: 'language' }) : null;
function languageLabel(c) {   // the language by its true name (web/braille-table.mjs: a code's `lang` is a file-name prefix, not always the language)
  // "English — grade 2 (contracted)", as Translate writes it (was "English (grade 2 (contracted))": tester feedback of 14 Nov 2026, item 2)
  return `${brailleLanguageName(languageOfCode(c), displayNames)}${c.grade ? ' — ' + c.grade : ''}`;
}

// ---- Templates: the picker and its buttons (both pages) ----
// `host` is the page: getCurrent() -> { settings, doc } (doc: the open document's Braille formatting options, or undefined where there is none, Quick Mode);
// apply(template) -> the page puts the template's values in force (saves them, fills the controls, brailles again); say(message) -> the page's status line.
// Messages are also written to the dialog's own live region (#tplStatus), the one a screen reader still reads while the dialog is open.
const FIELD_WORDS = { mode: 'layout standard', brailleCode: 'braille code', mathCode: 'braille code for equations', cells: 'cells per line', lines: 'lines per page', quoteStyle: 'quotation marks', listStyle: 'list format', paragraphStyle: 'paragraph style', tableFormat: 'table layout', volumePages: 'volume size', toc: 'contents page', madeFor: 'made for', embosser: 'embosser model', embosserDuplex: 'interpoint or single-sided', contractions: 'contractions' };
const tx = (key, fallback, params = {}) => tOr(`templates.${key}`, fallback, params);
const docOptionLabel = (key) => { const c = ALL_CONTROLS.find((x) => x.field === key && x.group === 'doc'); return c ? tOr(c.labelKey, c.label) : key; };
const problemWords = {
  empty: ['name_empty', 'Type a name for the template.'],
  long: ['name_long', 'Use a shorter name (60 characters at most).'],
  builtin: ['name_builtin', 'BANA and UKAAF are built in. Use a name of your own.'],
  duplicate: ['name_duplicate', 'A template with that name already exists. Use another name.'],
};
const importWords = {
  'not-json': ['import_not_json', 'That file is not a template file. It could not be read.'],
  'not-template': ['import_not_template', 'That file is not an Emboss template.'],
  newer: ['import_newer', 'That template was made by a newer version of Emboss. Update Emboss to use it.'],
  'too-big': ['import_too_big', 'That file is too big to be a template.'],
};
export function bindTemplateUi(dialog, host) {
  const $ = (id) => dialog.querySelector('#' + id);
  const sel = $('tplSelect');
  if (!sel) return null;
  const el = { state: $('tplState'), status: $('tplStatus'), ask: $('tplAsk'), askLabel: $('tplAskLabel'), askName: $('tplAskName'), askError: $('tplAskError'), askOk: $('tplAskOk'), askCancel: $('tplAskCancel'), file: $('tplImportFile') };
  const btn = { revert: $('tplRevert'), save: $('tplSave'), saveAs: $('tplSaveAs'), rename: $('tplRename'), del: $('tplDelete'), exp: $('tplExport'), imp: $('tplImport') };
  let asking = null;   // { kind: 'saveas' | 'rename' | 'delete', opener }
  // `relaxed`: the contractions a template holds count toward "(modified)" (relaxed braille is always on since Paul, 19 Nov 2026).
  const cur = () => { const c = host.getCurrent(); return { settings: c.settings, doc: c.doc, producer: c.producer, relaxed: relaxedEnabled() }; };
  const store = () => loadStore(cur().settings);
  const say = (message) => { if (el.status) el.status.textContent = message; try { host.say?.(message); } catch { /* the page's own status line is a courtesy */ } };
  // The built-ins are shown as "UKAAF (UK and international)" / "BANA (USA and Canada)" (R3, Paul, 11 Nov 2026, D-R2); a document still records "UKAAF" / "BANA".
  const builtinNames = () => Object.fromEntries(BUILTIN_TEMPLATES.map((b) => [b.id, tx(`builtin_${b.id}`, b.label)]));
  const nameOf = (tpl) => displayName(tpl, builtinNames());
  const words = () => ({ modified: tx('modified', 'modified'), fromDocument: tx('from_document', 'from document'), names: builtinNames() });
  // ---- the everyday questions (R3; Paul, 11 Nov 2026, D-R2): Braille rules and Contractions, the two that are not controls of their own already ----
  // Braille rules IS choosing the built-in template of that standard (its page, lists, tables, interpoint and equation code - everything that follows the rules),
  // then the person's other answers put back: braille code (so contractions and language), made for and the embosser model, the contents-page switch, the volume
  // size, and the contractions ticks. The result is the built-in template, "(modified)" if those answers differ from it - which is the true state, and what
  // Settings shows when Transcriber tools are turned on.
  const langPick = $('set-brailleLanguage'), contrBox = $('set-useContractions'), contrField = $('useContractionsField');
  // Paul, 4 Dec 2026: English is listed twice, UK and USA, and that choice is the braille rules (there is no Braille rules question any more);
  // every other language uses the UK and international rules. The list's value: 'en-ukaaf' | 'en-bana' | a language tag.
  const langValue = (lang, mode) => (lang === 'en' ? (mode === 'bana' ? 'en-bana' : 'en-ukaaf') : lang);
  const isContracted = (c) => !!c && (/\bcontracted/i.test(c.grade) || /grade [2-9]/i.test(c.grade));
  // The code that is the other answer to Contractions in the same language and family (en-ueb-g2 <-> en-ueb-g1), or null when there is none.
  const otherGrade = (code) => {
    if (!code) return null;
    const family = code.id.replace(/-?g\d+$/, '');
    const cands = CODES.filter((x) => languageOfCode(x) === languageOfCode(code) && x.id !== code.id && isContracted(x) !== isContracted(code));
    return cands.find((x) => x.id.startsWith(family)) || cands[0] || null;
  };
  // ---- Braille language (R3b; Paul, 13 Nov 2026): one entry per language of the braille codes (Translate/braille-codes.mjs, the list the Transcriber tools' Braille code
  // control shows), English first, then the others by their own name in the interface language (Intl.DisplayNames, as that control names them). It picks the code of that
  // language with the Contractions answer in force and puts it through the Braille code control (#set-language), like Contractions does, so each page's own handler saves
  // it and brailles again: the same settings and the same braille as choosing the code there. English is UEB (the rules question decides the rest, as before).
  let listedFor = null, namesNow = null;
  const languageName = (lang, names) => brailleLanguageName(lang, names);
  function fillLanguages() {
    if (!langPick) return;
    const ui = loadSettings().uiLanguage || getLocale() || globalThis.navigator?.language || 'en';
    if (listedFor === ui && langPick.options.length) return;
    listedFor = ui;
    let names = null;
    try { if (typeof Intl !== 'undefined' && Intl.DisplayNames) names = new Intl.DisplayNames([ui], { type: 'language' }); } catch { /* English names */ }
    namesNow = names;
    const langs = [...new Set(CODES.map((c) => languageOfCode(c)))];
    // Names only (13 Nov 2026): 109 of the 112 entries ended "(needs internet first time)". The note is now one line under the list, for the chosen language (syncEveryday).
    const label = (lang) => languageName(lang, names);
    const rest = langs.filter((l) => l !== 'en').map((l) => ({ l, n: languageName(l, names), text: label(l) })).sort((a, b) => a.n.localeCompare(b.n));
    const keep = langPick.value;
    langPick.replaceChildren(new Option(tOr('settings.language_en_ukaaf', 'English (UK and international)'), 'en-ukaaf'), new Option(tOr('settings.language_en_bana', 'English (USA and Canada)'), 'en-bana'),
      ...rest.map((x) => new Option(x.text, x.l)));
    if (keep && langPick.querySelector(`option[value="${keep}"]`)) langPick.value = keep;
  }
  // The code to use for a language: English is UEB; otherwise the language's code with the wanted level, or its only one.
  const pickCode = (lang, wantContracted) => {
    const all = CODES.filter((c) => languageOfCode(c) === lang);
    const ueb = lang === 'en' ? all.filter((c) => c.id.startsWith('en-ueb')) : [];
    const pool = ueb.length ? ueb : all;
    return pool.find((c) => isContracted(c) === wantContracted) || pool[0] || null;
  };
  let wantContracted = true;   // the Contractions answer, kept while the language has only one level
  // What liblouis's own table metadata (#+contraction:) says about a language that has one braille code only (Paul, 13 Nov 2026: "look at liblouis for clarity").
  // Only these 16 say; for the other one-code languages it states nothing and the note stays general (parked). Greek's table is fully contracted, so its disabled
  // Contractions answer shows Contracted, not Uncontracted as the code list's empty grade suggested.
  const LIBLOUIS_CONTRACTION = {
    el: 'full', hbo: 'partial', bel: 'no', fi: 'no', 'grc-international-en': 'no', 'he-IL': 'no', 'ja-kantenji': 'no', kk: 'no', 'ny-mw': 'no',
    'ovd-6g0': 'no', sah: 'no', 'smi-6g0': 'no', syc: 'no', tt: 'no', uga: 'no', yi: 'no',
  };
  function syncEveryday(settings) {
    const code = CODES.find((c) => c.id === settings.brailleCode) || null;
    const lang = code ? languageOfCode(code) : 'en';   // an old setting with no braille code is the English default
    const only = !!code && !otherGrade(code);           // a braille code with only one level: nothing to choose
    const kind = only ? LIBLOUIS_CONTRACTION[code.id] : undefined;
    if (langPick) {
      fillLanguages();
      langPick.value = langValue(lang, settings.mode);
      const help = $('set-brailleLanguageHelp');
      if (help) {
        const fetched = lang !== 'en' && !CODES.some((c) => languageOfCode(c) === lang && c.shipped !== false);
        const language = languageName(lang, namesNow);
        // F12-4 (Paul, 10 Dec 2026): what the language is ("Both English choices are Unified English Braille...", "{language} uses its own braille code.") is the list's tooltip, not a line;
        // the lines that stay are the short situational notes: fetched from the internet the first time, and one braille code only.
        const tip = lang === 'en' ? tOr('settings.braille_language_help_en', 'Both English choices are Unified English Braille. UK or USA decides the page, the lists, the tables and the maths braille.')
          : tOr('settings.braille_language_other', '{language} uses its own braille code.', { language });
        langPick.title = tip;
        const first = fetched ? tOr('settings.braille_language_fetched', '{language} braille is fetched from the internet the first time you choose it. After that it works offline.', { language }) : '';
        // the Contractions tick box is hidden for a language with one code; this line says what that code is instead
        const second = !only ? ''
          : kind === 'full' ? tOr('settings.contractions_only_full', '{language} has one braille code only, and it is contracted.', { language })
          : kind === 'partial' ? tOr('settings.contractions_only_partial', '{language} has one braille code only, and it is partly contracted.', { language })
          : kind === 'no' ? tOr('settings.contractions_only_none', '{language} has one braille code only, and it is uncontracted.', { language })
          : tOr('settings.contractions_only', '{language} has one braille code only, so there is no choice of contractions.', { language });
        help.textContent = [first, second].filter(Boolean).join(' ');
        help.hidden = !help.textContent;
      }
    }
    if (contrBox) {
      contrBox.checked = code ? isContracted(code) : settings.grade !== 'g1';
      if (contrField) contrField.hidden = only;
      if (!only) wantContracted = contrBox.checked;
    }
  }
  // Put a braille code through the Braille code control (#set-language) so each page's own handler saves it and brailles again. False when it cannot.
  function putCode(target) {
    const langSel = $('set-language');
    if (!target || !langSel) return false;
    if (![...langSel.options].some((o) => o.value === target.id)) langSel.appendChild(new Option(target.id, target.id));
    langSel.value = target.id;
    langSel.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  async function chooseRules(mode, quiet = false) {
    closeAsk(false);
    const c = cur(), keep = c.settings;
    const builtin = BUILTIN_TEMPLATES.find((b) => b.id === mode) || BUILTIN_TEMPLATES[1];
    const tpl = {
      ...builtin,
      settings: { ...builtin.settings, brailleCode: keep.brailleCode, madeFor: keep.madeFor, embosser: keep.embosser, toc: keep.toc, volumePages: keep.volumePages },
      doc: c.doc !== undefined ? c.doc : builtin.doc,   // the open document's own options stay (the editor)
      contractions: keep.contractions,
    };
    writeStore(select(store(), builtin.id).store);
    await host.apply(tpl);
    refresh();
    if (!quiet) say(tx('rules_set', 'Braille rules: {name}.', { name: tOr(`settings.rules_${mode}`, mode === 'bana' ? 'USA and Canada' : 'UK and international') }));
  }
  // Use contractions: the other level of the braille code in force, put through the Braille code control so each page's own handler saves it and brailles again.
  contrBox?.addEventListener('change', () => {
    const code = CODES.find((x) => x.id === cur().settings.brailleCode) || null;
    const want = contrBox.checked;
    const target = code && isContracted(code) === want ? code : otherGrade(code);
    if (!putCode(target)) { refresh(); return; }
    refresh();
    say(tx('contractions_set', 'Contractions: {name}.', { name: tOr(`settings.contractions_${want ? 'contracted' : 'uncontracted'}`, want ? 'Contracted' : 'Uncontracted') }));
  });
  // Braille language: the language's code (through the Braille code control), then - if the rules change with it - the built-in template of those rules.
  langPick?.addEventListener('change', async () => {
    const v = langPick.value;
    const lang = v.startsWith('en-') ? 'en' : v;
    const mode = v === 'en-bana' ? 'bana' : 'ukaaf';
    const code = CODES.find((x) => x.id === cur().settings.brailleCode) || null;
    const target = code && languageOfCode(code) === lang ? code : pickCode(lang, wantContracted);
    if (target !== code) putCode(target);
    if ((cur().settings.mode === 'bana' ? 'bana' : 'ukaaf') !== mode) await chooseRules(mode, true);
    refresh();
    say(tx('language_set', 'Braille language: {name}.', { name: langPick.selectedOptions[0]?.textContent || languageName(lang, namesNow) }));
  });
  const diffWord = (k) => (k.startsWith('doc.') ? docOptionLabel(k.slice(4)) : tx(`field_${k}`, FIELD_WORDS[k] || k));

  function refresh() {
    const st = store(), c = cur(), a = activeTemplate(st), w = words();
    const diff = differences(st, c), modified = diff.length > 0;
    const own = !a.builtin && a.id !== DOCUMENT_TEMPLATE_ID;
    syncEveryday(c.settings);
    const rankOf = (x) => (x.builtin ? 0 : x.id === DOCUMENT_TEMPLATE_ID ? 2 : 1);
    const ordered = [...allTemplates(st)].sort((x, y) => (rankOf(x) - rankOf(y)) || (rankOf(x) === 1 ? String(x.name).localeCompare(String(y.name)) : 0));
    sel.replaceChildren(...ordered.map((tpl) => {
      const o = document.createElement('option');
      o.value = tpl.id;
      o.textContent = tpl.id === st.active ? templateLabel(st, c, w) : (tpl.id === DOCUMENT_TEMPLATE_ID ? `${tpl.name} (${w.fromDocument})` : nameOf(tpl));
      return o;
    }));
    sel.value = st.active;
    if (el.state) {
      el.state.textContent = modified ? tx('changed', 'Changed from this template: {list}.', { list: diff.map(diffWord).join(', ') })
        : (a.builtin ? tx('state_builtin', 'A built-in template. It cannot be changed; Save as… keeps your own version.') : (a.id === DOCUMENT_TEMPLATE_ID ? tx('state_document', 'The settings this document was saved with. Save as… keeps them as a template of your own.') : ''));
    }
    btn.revert.hidden = !modified;
    btn.save.hidden = !own; btn.save.disabled = !modified;
    btn.rename.hidden = !own; btn.del.hidden = !own;
    // the Contractions line and the label (web/contractions-ui.mjs) follow the template and its ticks
    try { document.dispatchEvent(new CustomEvent('emboss:templates-refreshed')); } catch { /* an old browser: the line then follows at the next change of braille code */ }
    return { st, a, modified };
  }
  // After an action a button may have gone (Undo changes, Delete): the keyboard goes to the picker rather than to the page behind the dialog.
  const keepFocus = (preferred) => {
    const ae = document.activeElement;
    if (!ae || ae === document.body || ae === dialog || !dialog.contains(ae) || ae.hidden || ae.closest('[hidden]')) (preferred && !preferred.hidden ? preferred : sel).focus();
  };

  async function pick(id) {
    closeAsk(false);
    const r = select(store(), id);
    if (r.error) { refresh(); return; }
    writeStore(r.store);
    await host.apply(r.template);
    const { a } = refresh();
    say(tx('applied', 'Template \u201c{name}\u201d is on.', { name: nameOf(a) }));
  }
  sel.addEventListener('change', () => { pick(sel.value); });

  btn.revert.addEventListener('click', async () => {
    const a = activeTemplate(store());
    await host.apply(a);
    refresh(); say(tx('reverted', 'Settings put back to the template \u201c{name}\u201d.', { name: nameOf(a) })); keepFocus(sel);
  });
  btn.save.addEventListener('click', () => {
    const st = store(), a = activeTemplate(st);
    const r = saveOver(st, a.id, cur());
    if (r.error) return;
    writeStore(r.store); refresh(); say(tx('saved', 'Saved the template \u201c{name}\u201d.', { name: r.template.name })); keepFocus(sel);
  });

  // The name box: a small form in the page (not a browser prompt), used by Save as, Rename and Delete.
  function openAsk(kind, opener) {
    const a = activeTemplate(store());
    asking = { kind, opener };
    el.askLabel.textContent = kind === 'delete' ? tx('ask_delete', 'Delete the template \u201c{name}\u201d? This cannot be undone.', { name: a.name })
      : kind === 'rename' ? tx('ask_rename', 'New name for the template \u201c{name}\u201d', { name: a.name }) : tx('ask_save_as', 'Name for the new template');
    el.askName.hidden = kind === 'delete';
    el.askName.value = kind === 'rename' ? a.name : '';
    el.askError.textContent = '';
    el.askOk.textContent = kind === 'delete' ? tx('delete_ok', 'Delete') : tx('ok', 'OK');
    el.askCancel.textContent = tx('cancel', 'Cancel');
    el.ask.hidden = false;
    (kind === 'delete' ? el.askCancel : el.askName).focus();
    try { el.ask.scrollIntoView({ block: 'nearest' }); } catch { /* old browser */ }
  }
  const backTo = (opener) => { (opener && !opener.hidden && opener.isConnected ? opener : sel).focus(); };
  function closeAsk(restore) {
    if (!asking) return;
    const { opener } = asking;
    asking = null;
    el.ask.hidden = true;
    el.askError.textContent = '';
    if (restore) backTo(opener);
  }
  btn.saveAs.addEventListener('click', () => openAsk('saveas', btn.saveAs));
  btn.rename.addEventListener('click', () => openAsk('rename', btn.rename));
  btn.del.addEventListener('click', () => openAsk('delete', btn.del));
  el.askCancel.addEventListener('click', () => closeAsk(true));
  async function confirmAsk() {
    if (!asking) return;
    const { kind, opener } = asking;
    const st = store(), a = activeTemplate(st);
    if (kind === 'delete') {
      const r = remove(st, a.id);
      if (r.error) { closeAsk(true); return; }
      writeStore(r.store);
      closeAsk(false);
      const back = activeTemplate(r.store);
      await host.apply(back);   // "returns to the built-in of its standard" (the plan): its values are put in force
      refresh(); say(tx('deleted', 'Deleted the template \u201c{name}\u201d. Back to {back}.', { name: a.name, back: nameOf(back) })); sel.focus();
      return;
    }
    const r = kind === 'rename' ? rename(st, a.id, el.askName.value) : saveAs(st, el.askName.value, cur());
    if (r.error) {
      const [key, fb] = problemWords[r.error] || problemWords.empty;
      el.askError.textContent = tx(key, fb);
      el.askName.focus();
      return;
    }
    writeStore(r.store);
    closeAsk(false);
    refresh();
    say(kind === 'rename' ? tx('renamed', 'Renamed to \u201c{name}\u201d.', { name: r.template.name }) : tx('saved_as', 'Saved as the new template \u201c{name}\u201d.', { name: r.template.name }));
    backTo(opener);
  }
  el.askOk.addEventListener('click', confirmAsk);
  el.ask.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAsk(true); }
    else if (e.key === 'Enter' && e.target === el.askName) { e.preventDefault(); confirmAsk(); }
  });
  // Escape also asks the dialog to close: with the name box open, that closes the box only.
  dialog.addEventListener('cancel', (e) => { if (asking) { e.preventDefault(); closeAsk(true); } });
  dialog.addEventListener('close', () => closeAsk(false));

  btn.exp.addEventListener('click', () => {
    const st = store(), c = cur(), a = activeTemplate(st), modified = differences(st, c).length > 0;
    // The file holds the template as it stands on screen, changes included; a built-in changed is offered under its name with "(modified)".
    const t = modified ? { name: a.builtin ? `${a.name} (${tx('modified', 'modified')})` : a.name, settings: c.settings, doc: c.doc !== undefined ? c.doc : a.doc, producer: a.producer, contractions: c.relaxed ? c.settings.contractions : a.contractions } : a;
    const file = exportTemplate(t);
    const name = exportFileName(t.name);
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = name;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(tx('exported', 'Saved the template \u201c{name}\u201d to the file {file}.', { name: file.name, file: name }));
    keepFocus(btn.exp);
  });
  btn.imp.addEventListener('click', () => el.file.click());
  el.file.addEventListener('change', async () => {
    const f = el.file.files && el.file.files[0];
    el.file.value = '';
    if (!f) return;
    const fail = (code) => { const [key, fb] = importWords[code] || importWords['not-template']; say(tx(key, fb)); keepFocus(btn.imp); };
    if (f.size > 400000) { fail('too-big'); return; }
    let text;
    try { text = await f.text(); } catch { fail('not-json'); return; }
    const r = importTemplate(store(), text);
    if (r.error) { fail(r.error); return; }
    writeStore(r.store);
    await host.apply(r.template);
    refresh();
    say(r.renamed ? tx('imported_renamed', 'Added the template \u201c{name}\u201d. A template with the name in the file was already here.', { name: r.template.name }) : tx('imported', 'Added the template \u201c{name}\u201d and put it in force.', { name: r.template.name }));
    keepFocus(btn.imp);
  });

  // Any change made inside Settings can make the template "modified" (or not); the controls have applied their change before this runs.
  // (Braille rules and Contractions do their own refresh once their change has been applied.)
  const onEdit = (e) => { if (e.target.closest('#tplAsk, #tplSelect, #tplImportFile, #set-brailleLanguage, #set-useContractions')) return; refresh(); };
  dialog.addEventListener('change', onEdit);
  dialog.addEventListener('input', onEdit);
  refresh();
  return { refresh };
}

// The wiring of the shared controls, for the page that has no editor of its own (Quick Mode). `onChange({ locale, transcriber, code })` runs after
// a change has been saved: the page re-brailles, or re-words itself.
// X8 (Paul, 5 Dec 2026): the acronym list's box, the same on both pages. `save(list)` gets the cleaned list a moment after typing stops (the box is left
// as typed) and when the box is left (the box then shows the cleaned list); nothing is saved when the list has not changed.
export function bindAcronymsBox(box, save) {
  if (!box) return;
  let timer = 0, last = JSON.stringify(cleanAcronyms(loadSettings().acronyms));
  const commit = (tidy) => {
    clearTimeout(timer);
    const list = cleanAcronyms(box.value);
    if (tidy) box.value = list.join('\n');
    const key = JSON.stringify(list);
    if (key === last) return;
    last = key;
    save(list);
  };
  box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => commit(false), 700); });
  box.addEventListener('change', () => commit(true));
}
export function bindSettingsDialog(dialog, { onChange = () => {}, say = null } = {}) {
  const $ = (id) => dialog.querySelector('#' + id);
  let codesExpanded = false;
  wireSettingsTabs(dialog);
  wireThemeControl($('set-theme'));

  function populateUiLanguage() {
    const sel = $('set-uiLanguage'); if (!sel) return;
    const current = loadSettings().uiLanguage || getLocale() || 'en';
    sel.innerHTML = '';
    for (const loc of getOrderedLocales(current)) { const o = document.createElement('option'); o.value = loc.code; o.textContent = `${loc.nativeName} (${loc.name})`; sel.appendChild(o); }
    sel.value = current;
  }
  function populateLanguage() {
    const sel = $('set-language'); if (!sel) return;
    const s = loadSettings();
    const inUse = s.brailleCode || `${s.language}_${s.grade}`;
    const recent = Array.isArray(s.recentCodes) && s.recentCodes.length ? [...s.recentCodes] : [inUse];
    if (inUse && !recent.includes(inUse)) recent.unshift(inUse);
    const top = recent.slice(0, 5);
    const sysLang = ((s.uiLanguage || globalThis.navigator?.language || 'en').split('-')[0] || 'en').toLowerCase();
    // 0-4: the codes used lately, pinned at the top; 10: the system language; 20: everything else (the "more languages" list)
    const rank = (c) => { const i = top.indexOf(c.id); if (i !== -1) return i; if (languageOfCode(c) === sysLang) return 10; return 20; };
    const near = CODES.filter((c) => rank(c) < 20);
    const base = codesExpanded || !near.length ? CODES : near;
    const shown = base.slice().sort((a, b) => (rank(a) - rank(b)) || languageLabel(a).localeCompare(languageLabel(b)));
    const rest = CODES.length - shown.length;
    sel.innerHTML = '';
    for (const c of shown) { const label = languageLabel(c); sel.appendChild(new Option(c.shipped !== false ? label : tOr('app.codes.needs_internet', '{label} (needs internet first time)', { label }), c.id)); }
    if (!codesExpanded && rest > 0) sel.appendChild(new Option(tOr('app.codes.more', '… more languages ({count})', { count: rest }), '__more__'));
    if (inUse && CODES.some((c) => c.id === inUse)) sel.value = inUse; else if (sel.options.length) sel.value = sel.options[0].value;
  }
  // The four embosser connections: one the browser cannot use is shown but disabled, with the reason beside it.
  function syncConnection(type) {
    if (!connectionSupport) return;   // hardware off (R34), or the spooler has not arrived yet (it calls this again)
    type = ['serial', 'hid', 'ble', 'network'].includes(type) ? type : 'serial';
    const sel = $('set-connectionType');
    if (sel) {
      for (const opt of sel.options) {
        const prev = opt.dataset.unavailSuffix;
        if (prev && opt.textContent.endsWith(prev)) opt.textContent = opt.textContent.slice(0, -prev.length);
        delete opt.dataset.unavailSuffix;
        const sup = connectionSupport(opt.value, { text: uiText });
        opt.disabled = !sup.ok;
        if (!sup.ok) { const suffix = ` (${sup.short})`; opt.textContent += suffix; opt.dataset.unavailSuffix = suffix; }
      }
      if (sel.value !== type) sel.value = type;
    }
    const show = (id, on) => { const e = $(id); if (e) e.style.display = on ? 'block' : 'none'; };
    show('networkSettingsGroup', type === 'network'); show('serialBaudGroup', type === 'serial'); show('hidSettingsGroup', type === 'hid'); show('bleSettingsGroup', type === 'ble');
    const hint = $('connectionUnavailableHint');
    if (hint) {
      const sup = connectionSupport(type, { text: uiText });
      hint.textContent = sup.ok ? '' : tOr('ui.connection_unavailable', 'This connection is not available in this browser, so Emboss cannot send to the embosser. Use Chrome or Edge, or choose another connection.');
      hint.style.display = sup.ok ? 'none' : 'block';
    }
  }
  const syncPageSize = () => fillPageSizeSelect($('set-pageSize'), $('set-mode')?.value || loadSettings().mode, $('set-cells')?.value ?? '', $('set-lines')?.value ?? '', t);

  // settings -> controls (at start, after a language change, after an embosser is detected)
  function apply() {
    const s = loadSettings();
    const val = (id, v) => { const e = $(id); if (e) e.value = v; };
    const chk = (id, v) => { const e = $(id); if (e) e.checked = !!v; };
    populateUiLanguage(); populateLanguage();
    val('set-mathCode', s.mathCode || 'auto'); val('set-mode', s.mode || 'ukaaf');
    val('set-paragraphStyle', s.paragraphStyle || 'indented'); val('set-quoteStyle', s.quoteStyle || 'faithful'); val('set-listStyle', s.listStyle || 'compact'); val('set-tableFormat', s.tableFormat || 'auto');
    val('set-madeFor', s.madeFor || 'paper'); val('set-embosser', paperModels().includes(s.embosser) ? s.embosser : 'generic'); val('set-embosserDuplex', s.embosserDuplex || 'double'); val('set-baudRate', String(s.baudRate || 9600));
    val('set-networkHost', s.networkHost || '192.168.1.150'); val('set-networkPort', s.networkPort || 9100);
    val('set-cells', s.cells); val('set-lines', s.lines); syncPageSize(); syncMadeForControls(dialog, s.madeFor);
    val('set-volumePages', s.volumePages || 0);
    chk('set-includeCovers', s.includeCovers); chk('set-asciiBraille', s.asciiBraille);
    chk('set-graphics', s.graphics === true);   // the stored choice: with the tools off it is kept but not shown or in force (F12-13)
    if ($('set-acronyms') && document.activeElement !== $('set-acronyms')) $('set-acronyms').value = (s.acronyms || []).join('\n');   // X8
    chk('set-transcriberTools', s.transcriberTools === true);
    syncConnection(s.connectionType);
  }

  // controls -> settings
  function save() {
    const langVal = $('set-language')?.value || 'en-ueb-g2';
    if (langVal === '__more__') { codesExpanded = true; populateLanguage(); return; }
    const code = CODES.find((c) => c.id === langVal);
    const lang = code ? code.lang : (langVal.split('_')[0] || 'ueb');
    const gr = code ? (code.grade.includes('2') ? 'g2' : 'g1') : (langVal.split('_')[1] || 'g2');
    const cur = loadSettings();
    const recent = [langVal, ...(Array.isArray(cur.recentCodes) ? cur.recentCodes : []).filter((id) => id !== langVal)].slice(0, 5);
    const s = saveSettings({
      brailleCode: langVal, recentCodes: recent, language: lang, grade: gr,
      mathCode: $('set-mathCode')?.value || 'auto', mode: $('set-mode')?.value || 'ukaaf',
      connectionType: $('set-connectionType')?.value || 'serial', networkHost: $('set-networkHost')?.value || '192.168.1.150', networkPort: Number($('set-networkPort')?.value) || 9100,
      madeFor: $('set-madeFor')?.value || 'paper', embosser: embosserForMadeFor($('set-madeFor')?.value || 'paper', $('set-embosser')?.value, cur.embosser), embosserDuplex: $('set-embosserDuplex')?.value || 'double', baudRate: Number($('set-baudRate')?.value) || 9600,
      tableFormat: $('set-tableFormat')?.value || 'auto', cells: $('set-cells')?.value, lines: $('set-lines')?.value,
      quoteStyle: $('set-quoteStyle')?.value, listStyle: $('set-listStyle')?.value, paragraphStyle: $('set-paragraphStyle')?.value || 'indented',
      volumePages: $('set-volumePages')?.value, includeCovers: $('set-includeCovers')?.checked === true, asciiBraille: $('set-asciiBraille')?.checked === true,
    });
    // the clamped values the store kept, back into the fields
    if ($('set-cells')) $('set-cells').value = s.cells;
    if ($('set-lines')) $('set-lines').value = s.lines;
    if ($('set-volumePages')) $('set-volumePages').value = s.volumePages;
    syncPageSize(); syncMadeForControls(dialog, s.madeFor);
    onChange({ code: code || null });
  }

  spoolerReady?.then(() => syncConnection(loadSettings().connectionType));   // R34: the spooler has arrived, so the four choices can be judged
  // each of these registered before the general listener below, so the new size is what save() keeps
  // (Paul, 4 Nov 2026, P-K: the embosser model no longer sets the page size; a standard sets its usual page only on Paper, a Monarch / DotPad keeps its own)
  $('set-mode')?.addEventListener('change', () => {
    const g = MODE_GEOMETRY[$('set-mode').value];
    if (g && !MADE_FOR_PAGE[$('set-madeFor')?.value || 'paper']) { $('set-cells').value = g.cells; $('set-lines').value = g.lines; }
  });
  $('set-madeFor')?.addEventListener('change', () => { applyMadeForSize(dialog, $('set-madeFor').value, $('set-mode')?.value, loadSettings().madeFor); save(); });
  $('set-connectionType')?.addEventListener('change', () => { syncConnection($('set-connectionType').value); save(); });
  $('set-pageSize')?.addEventListener('change', () => {
    const preset = PAGE_SIZE_PRESETS.find((p) => p.id === $('set-pageSize').value);
    if (preset) { $('set-cells').value = preset.cells; $('set-lines').value = preset.lines; }
    save();
  });
  ['set-cells', 'set-lines'].forEach((id) => $(id)?.addEventListener('input', syncPageSize));   // typing a size shows its preset, or "Custom size"
  // set-madeFor, set-connectionType and set-pageSize call save() themselves above
  ['set-networkHost', 'set-networkPort', 'set-baudRate', 'set-embosser', 'set-embosserDuplex', 'set-language', 'set-mathCode', 'set-mode', 'set-tableFormat', 'set-cells', 'set-lines', 'set-quoteStyle', 'set-listStyle', 'set-paragraphStyle', 'set-volumePages', 'set-includeCovers', 'set-asciiBraille'].forEach((id) => {
    $(id)?.addEventListener('change', save);
    if (['set-cells', 'set-lines', 'set-volumePages', 'set-networkHost', 'set-networkPort'].includes(id)) {
      // live while typing, but only for a complete number in range (a half-typed "3" on the way to 32 must not jump to 10)
      $(id)?.addEventListener('input', (e) => {
        const el = e.target;
        if (el.type === 'number') {
          const v = Number(el.value);
          const min = el.min === '' ? -Infinity : Number(el.min), max = el.max === '' ? Infinity : Number(el.max);
          if (el.value === '' || !Number.isInteger(v) || v < min || v > max) return;
        }
        save();
      });
    }
  });
  $('set-transcriberTools')?.addEventListener('change', () => {
    const on = $('set-transcriberTools').checked;
    saveSettings({ transcriberTools: on });
    document.body.classList.toggle('transcriber-tools', on);
    // The Advanced tab goes with the switch; if it was the open one, Settings goes back to User Interface (where the switch is).
    if (!on) { const tab = dialog.querySelector('.tab-btn[data-tab="tab-advanced"]'); if (tab && tab.classList.contains('active')) dialog.querySelector('.tab-btn[data-tab="tab-display"]')?.click(); }
    // F12-13 (Paul, 10 Dec 2026): graphics are in force only with the tools on, so the page's graphics class follows this switch too (the stored graphics choice is kept).
    document.body.classList.toggle('graphics-on', graphicsOn(loadSettings()));
    onChange({ transcriber: true });
  });
  // The graphics switch (R20): saved at once, the page follows (the class the CSS hides things by), and the page is told so it can close dialogs.
  $('set-graphics')?.addEventListener('change', () => {
    const on = $('set-graphics').checked;
    setGraphics(on);
    onChange({ graphics: true, on });
  });
  // X8: the acronym list. Saved a moment after typing stops, and again (tidied: one per line, no repeats) when the box is left; the braille follows.
  bindAcronymsBox($('set-acronyms'), (list) => { saveSettings({ acronyms: list }); onChange({ acronyms: true }); });
  $('set-uiLanguage')?.addEventListener('change', async (e) => {
    saveSettings({ uiLanguage: e.target.value });
    await setLocale(e.target.value);
    populateUiLanguage(); populateLanguage();
    onChange({ locale: true });
  });
  // Templates (X1): Quick Mode has the settings part only (no document, so no document part). Applying a template saves its values - like any change in
  // the controls above, so the braille code is also pushed to the front of the recent codes - fills the controls, and brailles again.
  const templates = bindTemplateUi(dialog, {
    getCurrent: () => ({ settings: loadSettings() }),
    say,
    apply: async (template) => {
      const cur = loadSettings();
      const patch = settingsPatch(template, cur);
      const code = CODES.find((c) => c.id === patch.brailleCode) || null;
      patch.recentCodes = [patch.brailleCode, ...(Array.isArray(cur.recentCodes) ? cur.recentCodes : []).filter((id) => id !== patch.brailleCode)].slice(0, 5);
      saveSettings(patch);
      apply();
      onChange({ code });
    },
  });
  apply();
  templates?.refresh();
  bindDocumentPane(dialog);   // F12-7a: the filter box over Advanced (Quick Mode has no document options, so it filters the template's own settings)
  return { apply, populateLanguage, populateUiLanguage, syncPageSize, syncConnection, templates };
}
