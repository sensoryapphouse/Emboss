// R9 (fable-review-11nov): the saved settings no longer hold keys for features that are not in this version.
//
//   Dropped for everyone (nothing in Emboss reads them): includeSpineLabels, codeIndicators.
//   Hardware-only (read only by the put-aside embosser / display code, P-HW, Paul 4 Nov 2026): connectionType, networkHost, networkPort, baudRate,
//   expertHardware. They are kept - and validated - only where a test switches the hardware on (window.EMBOSS_HARDWARE, hardwareEnabled);
//   otherwise they are dropped on load and never written back.
//   Real settings (embosserDuplex, includeCovers, volumePages, ... ) are untouched, and no template key is lost.
//
// Run: node --test Emboss/tests/settings_storage_cleanup.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
const S = await import('../web/settings.mjs');
const T = await import('../web/templates.mjs');

const HARDWARE_ONLY = ['connectionType', 'networkHost', 'networkPort', 'baudRate', 'expertHardware'];
const DEAD = ['includeSpineLabels', 'codeIndicators'];
// What an older build saved: every key it knew.
const OLD = {
  simpleMode: false, mode: 'bana', grade: 'g1', cells: 36, lines: 24, quoteStyle: 'exchange', listStyle: 'spaced', toc: true,
  sixKeyOn: true, sixKeyInput: false, brailleCellW: 22, statusScale: 1.4, asciiBraille: true, volumePages: 12, ttsRate: 1.5,
  connectionType: 'network', networkHost: 'embosser.test', networkPort: 9101, baudRate: 115200,
  madeFor: 'paper-graphics', embosser: 'viewplus', embosserDuplex: 'single', interline: true, language: 'ueb', mathCode: 'nemeth',
  brailleCode: 'en-ueb-g1', recentCodes: ['en-ueb-g1', 'en-ueb-g2'], tableFormat: 'stairstep', codeIndicators: false, paragraphStyle: 'block',
  includeCovers: true, includeSpineLabels: true, uiLanguage: 'en', expertHardware: true, transcriberTools: true, showTitleField: true,
  showExplanationBar: false, graphics: true, contractions: null,
};
const REAL = ['simpleMode', 'mode', 'grade', 'cells', 'lines', 'quoteStyle', 'listStyle', 'toc', 'sixKeyOn', 'sixKeyInput', 'brailleCellW', 'statusScale', 'asciiBraille',
  'volumePages', 'ttsRate', 'madeFor', 'embosser', 'embosserDuplex', 'interline', 'language', 'mathCode', 'brailleCode', 'recentCodes', 'tableFormat', 'paragraphStyle',
  'includeCovers', 'uiLanguage', 'transcriberTools', 'showTitleField', 'showExplanationBar', 'graphics', 'contractions'];
const hardware = (on) => { if (on) globalThis.window = { EMBOSS_HARDWARE: true }; else delete globalThis.window; };

test('an old saved object loads cleanly: every real setting kept, the dropped keys gone (hardware off)', () => {
  hardware(false);
  const s = S.sanitizeSettings(OLD);
  for (const k of [...HARDWARE_ONLY, ...DEAD]) assert.ok(!(k in s), `${k} must be dropped`);
  for (const k of REAL) assert.deepEqual(s[k], OLD[k], `${k} must be kept as saved`);
});

test('DEFAULTS no longer hold the dropped keys', () => {
  for (const k of [...HARDWARE_ONLY, ...DEAD]) assert.ok(!(k in S.DEFAULTS), `DEFAULTS.${k}`);
});

test('loading then saving writes none of the dropped keys back (hardware off)', () => {
  hardware(false);
  store.set(S.SETTINGS_KEY, JSON.stringify(OLD));
  const loaded = S.loadSettings();
  for (const k of [...HARDWARE_ONLY, ...DEAD]) assert.ok(!(k in loaded), `loaded.${k}`);
  S.saveSettings({ cells: 34 });
  const written = JSON.parse(store.get(S.SETTINGS_KEY));
  for (const k of [...HARDWARE_ONLY, ...DEAD]) assert.ok(!(k in written), `written.${k}`);
  assert.equal(written.cells, 34);
  assert.equal(written.embosserDuplex, 'single');
  assert.equal(written.includeCovers, true);
  // a settings dialog that still sends the connection fields (hidden controls) writes nothing either
  S.saveSettings({ connectionType: 'hid', networkHost: 'x', networkPort: 1, baudRate: 9600, expertHardware: true, includeSpineLabels: true });
  const again = JSON.parse(store.get(S.SETTINGS_KEY));
  for (const k of [...HARDWARE_ONLY, ...DEAD]) assert.ok(!(k in again), `again.${k}`);
});

test('a first run saves none of them', () => {
  hardware(false);
  store.clear();
  S.loadSettings();
  const first = JSON.parse(store.get(S.SETTINGS_KEY));
  for (const k of [...HARDWARE_ONLY, ...DEAD]) assert.ok(!(k in first), k);
});

test('where a test switches the hardware on, the hardware-only keys are kept and validated; the dead ones are still dropped', () => {
  hardware(true);
  try {
    const s = S.sanitizeSettings(OLD);
    assert.equal(s.connectionType, 'network');
    assert.equal(s.networkHost, 'embosser.test');
    assert.equal(s.networkPort, 9101);
    assert.equal(s.baudRate, 115200);
    assert.equal(s.expertHardware, true);
    for (const k of DEAD) assert.ok(!(k in s), k);
    assert.equal(S.sanitizeSettings({ connectionType: 'bad', baudRate: 7, networkPort: 99999 }).connectionType, 'serial');
    assert.equal(S.sanitizeSettings({ baudRate: 7 }).baudRate, 9600);
    assert.equal(S.sanitizeSettings({ networkPort: 99999 }).networkPort, 65535);
    const d = S.sanitizeSettings({});
    assert.deepEqual([d.connectionType, d.networkHost, d.networkPort, d.baudRate, d.expertHardware], ['serial', '192.168.1.150', 9100, 9600, false]);
    store.clear();
    S.saveSettings({ connectionType: 'ble' });
    assert.equal(JSON.parse(store.get(S.SETTINGS_KEY)).connectionType, 'ble');
  } finally { hardware(false); }
});

test('templates: no template key is a dropped one, so no saved template loses a setting', () => {
  for (const k of [...HARDWARE_ONLY, ...DEAD]) assert.ok(!T.TEMPLATE_SETTING_KEYS.includes(k), `template key ${k}`);
  for (const k of ['embosserDuplex', 'volumePages', 'madeFor', 'embosser']) assert.ok(T.TEMPLATE_SETTING_KEYS.includes(k), `template key ${k} stays`);
});
