// Paul, 17 Oct 2026, feedback item 9a: Quick Mode's Settings had drifted from the editor's (it still offered "Interline Print View", removed from the editor's).
// Both pages now make <dialog id="settingsDialog"> from ONE source, web/settings-panes.mjs; the editor wires its controls in editor.mjs and Quick Mode wires the
// shared ones with bindSettingsDialog. These checks, which need no browser, hold that so it cannot drift again: neither page carries a copy of the markup, every
// control is wired by the editor and (unless it is an editor-only control, listed in one place) by Quick Mode's binder, and every label has its words in en.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const PANES = read('web/settings-panes.mjs');
const EDITOR = read('web/editor/index.html');
const QUICK = read('web/index.html');
const EDITOR_JS = read('web/editor/editor.mjs') + read('web/editor/reading-voice.mjs');   // R33 step 2: the reading voice and speed controls (#set-voice, #set-rate) are wired in reading-voice.mjs, created by the editor
const APP_JS = read('web/app.mjs');
const EN = JSON.parse(read('web/locales/en.json'));
const html = PANES.slice(PANES.indexOf('SETTINGS_DIALOG_HTML = `') + 'SETTINGS_DIALOG_HTML = `'.length, PANES.indexOf('`;\n\n// Controls that only the editor has'));
const ids = [...html.matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]);
const controls = ids.filter((i) => /^set-/.test(i));
const editorOnly = new Set([...PANES.match(/EDITOR_ONLY_IDS = \[([^\]]*)\]/)[1].matchAll(/'([\w-]+)'/g)].map((m) => m[1]));

test('both pages have an empty Settings dialog and make it from the one source', () => {
  for (const [name, page] of [['editor/index.html', EDITOR], ['index.html', QUICK]]) {
    assert.match(page, /<dialog id="settingsDialog" class="dialog"><\/dialog>/, `${name}: an empty dialog, filled by settings-panes.mjs`);
    assert.ok(!/id="set-(?:language|mode|cells|lines|pageSize|uiLanguage)"/.test(page), `${name} carries no copy of the Settings controls`);
    assert.ok(!/id="(?:language|mode|cells|lines|pageSize|quoteStyle|listStyle|tableFormat|embosser|interline|simpleMode)"/.test(page.replace(/<script[\s\S]*?<\/script>/g, '')), `${name}: none of Quick Mode's old control ids`);
  }
  assert.match(EDITOR_JS, /mountSettingsDialog\(document\.getElementById\('settingsDialog'\), \{ page: 'editor' \}\)/);
  assert.match(APP_JS, /mountSettingsDialog\(document\.getElementById\('settingsDialog'\), \{ page: 'quick' \}\)/);
  assert.match(APP_JS, /bindSettingsDialog\(el\.settingsDialog/);
});

test('Interline Print View is gone from Quick Mode (it was removed from the editor\'s Settings)', () => {
  assert.ok(!/interline/i.test(html), 'not in the shared markup');
  assert.ok(!/interline/i.test(QUICK.replace(/<script[\s\S]*?<\/script>/g, '')), 'not in Quick Mode\'s page');
  assert.ok(!/el\.interline|\$\('interline'\)/.test(APP_JS));
});

test('the markup keeps the editor\'s sections, in the editor\'s order, and adds "Show the explanation bar" (no "Start in Quick Mode": Paul, 4 Dec 2026, Emboss opens where last used)', () => {
  // F12-7a (Paul, 10 Dec 2026): the panes are Braille (tab-rules), the hidden hardware tab, User Interface and Advanced (was "This document", tab-document)
  assert.deepEqual([...html.matchAll(/id="(tab-[\w]+)" class="settings-panel/g)].map((m) => m[1]), ['tab-rules', 'tab-hardware', 'tab-display', 'tab-advanced']);
  assert.ok(!controls.includes('set-simpleMode') && controls.includes('set-showExplanationBar'));
  // F12-7a: the Braille code list and the Braille rules line are hidden data controls now, written after the visible Braille form; the equations code is on the Braille tab
  const order = ['set-mathCode', 'set-language', 'set-mode', 'set-paragraphStyle', 'set-quoteStyle', 'set-listStyle', 'set-tableFormat'];
  const at = order.map((id) => ids.indexOf(id));
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'Rules & Translation Standards in the editor\'s order');
});

test('every control is wired by the editor, and by Quick Mode\'s binder unless it is an editor-only control', async () => {
  // R3 (Paul, 11 Nov 2026, D-R2): "Braille rules" and "Contractions" exist only as everyday questions; settings-panes.mjs (bindTemplateUi, shared by both pages) wires them, through the template and the Braille code controls.
  // R3b (Paul, 13 Nov 2026): "Braille language" is the same kind of everyday question (wired in bindTemplateUi through the Braille code control); set-contractionsNote is a line of text beside Contractions, like a Help line.
  // Paul, 4 Dec 2026: Braille device / language / Use contractions: #set-rules and #set-contractions are gone (the rules are chosen in Braille language; Use contractions is #set-useContractions).
  const sharedOnly = new Set(['set-brailleLanguage', 'set-useContractions']);
  assert.ok([...sharedOnly].every((id) => new RegExp(`\\$\\('${id}'\\)`).test(PANES)), 'bindTemplateUi wires the everyday questions');
  const unwiredEditor = controls.filter((id) => !sharedOnly.has(id) && !new RegExp(`['"]${id}['"]`).test(EDITOR_JS));
  // (Paul, 4 Dec 2026: Braille device / language / Use contractions: set-deviceNoGraphics is a help line under the device list, like set-...Help)
  // (set-...Help are the small help lines under a control, not controls)
  assert.deepEqual(unwiredEditor.filter((id) => !/^set-\w+(Help|Note|NoGraphics)$/.test(id)), [], 'the editor wires them all');
  const unwiredQuick = controls.filter((id) => !editorOnly.has(id) && !new RegExp(`['"]${id}['"]`).test(PANES) );
  assert.deepEqual(unwiredQuick.filter((id) => !/^set-\w+(Help|Note|NoGraphics)$/.test(id)), [], 'bindSettingsDialog wires every shared control');
  // the editor-only ones are exactly those inside an element marked data-scope="editor" in the markup (its controls, buttons and fieldset)
  const { JSDOM } = await import('jsdom');
  const doc = new JSDOM(`<body>${html}</body>`).window.document;
  const inside = new Set();
  for (const holder of doc.querySelectorAll('[data-scope="editor"]')) {
    if (holder.id) inside.add(holder.id);
    for (const e of holder.querySelectorAll('[id]')) inside.add(e.id);
  }
  const named = [...editorOnly];
  assert.deepEqual([...inside].filter((i) => /^(set-|btn|docOptions|docFilter)/.test(i)).sort(), named.sort(), 'EDITOR_ONLY_IDS is exactly the marked controls');
});

test('every label, hint and option text in the shared markup has its words in en.json (other languages fall back to them)', () => {
  const get = (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), EN);
  const keys = [...html.matchAll(/data-i18n(?:-title|-aria)?="([\w.]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 60, `${keys.length} keys`);
  const missing = [...new Set(keys)].filter((k) => typeof get(k) !== 'string');
  assert.deepEqual(missing, []);
});

test('settings.mjs stays the single store: the new setting has its default and is sanitised there', () => {
  const S = read('web/settings.mjs');
  assert.match(S, /showExplanationBar: true,/);
  assert.match(S, /clean\.showExplanationBar = clean\.showExplanationBar !== false;/);
  assert.match(S, /simpleMode: true,/);
});

// ---- Templates (X1; Paul, 1 Nov 2026, decision 1) ----
// F12-7a (Paul, 10 Dec 2026): the template picker and its buttons moved from the first tab to the Advanced tab's "Template" group; the Braille tab is one form for everyone
// (language with the rules, contractions, equations code, device, paper, interpoint, acronyms); the closed "Template settings" disclosure is gone; the Braille code list
// and the read-only Braille rules line stay as hidden data controls. This replaces R3/R4's "the first tab is the Template tab ... in a closed disclosure" checks.
test('Advanced holds the template picker, its buttons, the name form, Book and the template\'s own settings in groups; Braille is one form for everyone', async () => {
  const { JSDOM } = await import('jsdom');
  const doc = new JSDOM(`<body>${html}</body>`).window.document;
  const adv = doc.getElementById('tab-advanced');
  const rules = doc.getElementById('tab-rules');
  for (const id of ['tplSelect', 'tplState', 'tplStatus', 'tplRevert', 'tplSave', 'tplSaveAs', 'tplRename', 'tplDelete', 'tplExport', 'tplImport', 'tplImportFile', 'tplAsk', 'tplAskName', 'tplAskError', 'tplAskOk', 'tplAskCancel']) assert.ok(adv.querySelector('#' + id), `${id} is in Advanced`);
  assert.ok(doc.querySelector('label[for="tplSelect"]'), 'the picker has a label');
  assert.equal(doc.getElementById('tplStatus').getAttribute('role'), 'status', 'messages are in a live region');
  assert.ok(doc.getElementById('tplAsk').hidden, 'the name form starts closed');
  assert.equal(doc.getElementById('tplSettings'), null, 'no closed "Template settings" disclosure any more');
  assert.equal(doc.getElementById('tplIntro'), null, 'no intro paragraph under the template heading (F12-4)');
  assert.equal(doc.getElementById('evIntro'), null, 'no intro paragraph under the Braille heading (F12-4)');
  // the groups, in order, and what each holds (the document options are added to them by bindDocumentPane; docs/f12-settings-layout.md)
  assert.deepEqual([...adv.querySelectorAll('[data-doc-group]')].map((g) => g.dataset.docGroup), ['template', 'book', 'pages', 'contents', 'text', 'lists', 'symbols']);
  const inGroup = (id) => doc.getElementById(id)?.closest('[data-doc-group]')?.dataset.docGroup;
  assert.deepEqual(Object.fromEntries(['tplSelect', 'set-includeCovers', 'btnTitlepageDetails', 'set-volumePages', 'set-paragraphStyle', 'set-quoteStyle', 'set-listStyle', 'set-tableFormat'].map((id) => [id, inGroup(id)])),
    { tplSelect: 'template', 'set-includeCovers': 'book', btnTitlepageDetails: 'book', 'set-volumePages': 'pages', 'set-paragraphStyle': 'text', 'set-quoteStyle': 'text', 'set-listStyle': 'lists', 'set-tableFormat': 'lists' });
  assert.ok(adv.querySelector('#docOptionsGroup') && adv.querySelector('#docFilter') && adv.querySelector('#docFilterCount') && adv.querySelector('#docFilterNone'), 'the document options and the filter box are in Advanced');
  // the filter is above the groups
  assert.ok(adv.querySelector('#docFilter').compareDocumentPosition(adv.querySelector('[data-doc-group]')) & 4, 'the filter box comes first');
  // the Braille tab: one form for everyone, nothing marked transcriber-only or everyday-only
  for (const id of ['set-brailleLanguage', 'set-useContractions', 'contractionsField', 'set-mathCode', 'set-device', 'set-pageSize', 'set-cells', 'set-lines', 'set-embosserDuplex', 'set-acronyms']) {
    const e = doc.getElementById(id);
    assert.ok(e && rules.contains(e), `${id} is on the Braille tab`);
    assert.ok(!e.closest('.fmt-transcriber') && !e.closest('.fmt-everyday'), `${id} is for everyone, with the tools on or off`);
  }
  // the order of the form (F12-7a, docs/f12-settings-layout.md): language, contractions, equations code, device, paper with interpoint beside it, cells and lines, acronyms
  const at = (id) => [...rules.querySelectorAll('[id]')].findIndex((e) => e.id === id);
  const form = ['set-brailleLanguage', 'set-useContractions', 'contractionsField', 'set-mathCode', 'set-device', 'set-pageSize', 'set-embosserDuplex', 'set-cells', 'set-lines', 'set-acronyms'].map(at);
  assert.deepEqual([...form].sort((a, b) => a - b), form, 'the Braille form is in the agreed order');
  assert.equal(doc.getElementById('set-pageSize').closest('.field-row'), doc.getElementById('set-embosserDuplex').closest('.field-row'), 'Interpoint or single-sided stands beside Paper');
  // the hidden data controls other code reads (the Braille code list and rules; the two the device list replaced)
  for (const id of ['set-language', 'set-mode', 'set-madeFor', 'set-embosser']) assert.ok(doc.getElementById(id).closest('[hidden]') && rules.contains(doc.getElementById(id)), `${id} is a hidden data control now`);
  assert.equal(doc.getElementById('set-mode').disabled, true, 'the rules are set by the template or the language choice, never by hand');
  assert.equal(doc.getElementById('set-brailleLanguageHelp').hidden, true, 'the note under the language list is empty until a short situational note is needed');
  // no grey help lines under the settings (F12-4: each is a tooltip now)
  assert.equal(doc.getElementById('set-deviceHelp'), null);
  assert.equal(doc.getElementById('set-acronymsHelp'), null);
  assert.equal(doc.getElementById('set-modeHelp'), null);
  for (const id of ['set-device', 'set-acronyms', 'set-uiLanguage', 'set-asciiBraille', 'set-transcriberTools', 'set-graphics']) assert.ok((doc.getElementById(id).getAttribute('title') || doc.getElementById(id).closest('label')?.getAttribute('title') || doc.querySelector(`label[for="${id}"]`)?.getAttribute('title')), `${id} has its explanation as a tooltip`);
  // the Advanced tab and the graphics tick box only show with Transcriber tools on (F12-13: graphics are a Transcriber tool)
  assert.equal(doc.querySelector('.tab-btn[data-tab="tab-advanced"]').classList.contains('fmt-transcriber'), true, 'the Advanced tab shows only while Transcriber tools is on');
  assert.deepEqual([...doc.querySelectorAll('.settings-nav .tab-btn')].map((b) => b.getAttribute('data-tab')), ['tab-rules', 'tab-display', 'tab-advanced', 'tab-hardware'], 'the three tabs in order: Braille, User Interface, Advanced (the hardware tab is never shown)');
  assert.ok(doc.getElementById('set-graphics').closest('.fmt-transcriber'), 'the Tactile graphics tick box is a transcriber-tools control');
  const ui = [...doc.getElementById('tab-display').querySelectorAll('#set-transcriberTools, #set-graphics')].map((e) => e.id);
  assert.deepEqual(ui, ['set-transcriberTools', 'set-graphics'], 'Tactile graphics is directly under Show transcriber tools');
  assert.ok(doc.getElementById('tab-display').querySelector('#set-transcriberTools'), 'the switch is in User Interface');
  assert.ok(!adv.querySelector('#set-transcriberTools'));
  for (const id of ['set-uiLanguage', 'set-asciiBraille', 'set-simpleMode', 'set-voice', 'set-connectionType', 'set-transcriberTools']) assert.ok(!adv.querySelector('#' + id), `${id} is personal: not in the template`);
  assert.equal(doc.querySelector('.beta-hide'), null, 'no beta-hidden settings are left');
  assert.ok(!doc.getElementById('duplexField').closest('.fmt-transcriber'), 'interpoint is for everyone');
  assert.equal(doc.getElementById('useContractionsField').nextElementSibling.id, 'contractionsField', 'the contractions field is followed by the (hidden) contractions chooser');
  assert.equal(doc.getElementById('tab-hardware').querySelector('#set-embosser, #set-embosserDuplex, #set-tactileRip'), null, 'the hardware tab no longer holds them (and the RIP setting is gone)');
  assert.equal(doc.getElementById('embosserField'), null, 'no separate embosser model question');
  assert.equal(doc.getElementById('set-rules'), null, 'no Braille rules list: the rules are chosen in Braille language');
  assert.equal(doc.getElementById('set-contractions'), null, 'no Contractions list: Use contractions is a tick box');
  const dev = doc.getElementById('set-device');
  assert.ok(dev && dev.closest('.field') && !dev.closest('.field').classList.contains('fmt-transcriber'), 'the Braille device list is for everyone');
  assert.deepEqual([...dev.querySelectorAll('optgroup')].map((g) => g.getAttribute('label')), ['Embossers, text only', 'Embossers, text and graphics', 'Swell paper and braille displays']);
  assert.equal(doc.querySelector('label[for="set-device"]').textContent.trim(), 'Braille device');
});

test('every English word the template code asks for is in en.json, and the new module is in the offline build', () => {
  const get = (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), EN);
  const used = new Set();
  for (const m of PANES.matchAll(/\btx\('([\w]+)'/g)) used.add(`templates.${m[1]}`);
  for (const m of PANES.matchAll(/\[\s*'([a-z_]+)',\s*'[^']*'\s*\]/g)) used.add(`templates.${m[1]}`);   // problemWords / importWords
  for (const m of EDITOR_JS.matchAll(/tOr\('(templates\.[\w]+)'/g)) used.add(m[1]);
  for (const k of ['changed', 'modified', 'from_document']) used.add(`templates.${k}`);
  for (const k of ['mode', 'brailleCode', 'mathCode', 'cells', 'lines', 'quoteStyle', 'listStyle', 'paragraphStyle', 'tableFormat', 'volumePages', 'toc']) used.add(`templates.field_${k}`);
  assert.ok(used.size > 30, `${used.size} keys`);
  assert.deepEqual([...used].filter((k) => typeof get(k) !== 'string'), []);
  assert.ok(typeof get('settings.tab_advanced') === 'string' && typeof get('settings.group_template') === 'string' && typeof get('settings.this_document_tag') === 'string');   // F12-7a
  assert.match(read('web/sw.js'), /'\/web\/templates\.mjs'/, 'the service worker precaches it');
  assert.match(read('scripts/build-dist.mjs'), /\['web\/templates\.mjs', 'templates\.mjs'\]/, 'the build copies it');
});
