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
  assert.deepEqual([...html.matchAll(/id="(tab-[\w]+)" class="settings-panel/g)].map((m) => m[1]), ['tab-rules', 'tab-hardware', 'tab-display', 'tab-document']);
  assert.ok(!controls.includes('set-simpleMode') && controls.includes('set-showExplanationBar'));
  const order = ['set-language', 'set-mathCode', 'set-mode', 'set-paragraphStyle', 'set-quoteStyle', 'set-listStyle', 'set-tableFormat'];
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

// ---- Templates (X1; Paul, 1 Nov 2026, decision 1: the first view is the template picker plus the personal settings) ----
test('the first tab is the Template tab: the picker, its buttons, a name form in the page, and the braille settings in a closed "Template settings" disclosure', async () => {
  const { JSDOM } = await import('jsdom');
  const doc = new JSDOM(`<body>${html}</body>`).window.document;
  const rules = doc.getElementById('tab-rules');
  for (const id of ['tplSelect', 'tplState', 'tplStatus', 'tplRevert', 'tplSave', 'tplSaveAs', 'tplRename', 'tplDelete', 'tplExport', 'tplImport', 'tplImportFile', 'tplAsk', 'tplAskName', 'tplAskError', 'tplAskOk', 'tplAskCancel']) assert.ok(rules.querySelector('#' + id), id);
  assert.ok(doc.querySelector('label[for="tplSelect"]'), 'the picker has a label');
  assert.equal(doc.getElementById('tplStatus').getAttribute('role'), 'status', 'messages are in a live region');
  assert.ok(doc.getElementById('tplAsk').hidden, 'the name form starts closed');
  const details = doc.getElementById('tplSettings');
  assert.equal(details.tagName, 'DETAILS');
  assert.equal(details.hasAttribute('open'), false, 'closed by default');
  assert.equal(details.firstElementChild.tagName, 'SUMMARY');
  // everything that shapes the braille is inside it; nothing of it is left on the other tabs
  // Paul, 4 Nov 2026: one Emboss (EMBOSS-TASKS section P): "Made for" (P-J), the embosser model (P-K) and interpoint / single-sided (P-L) are template settings now.
  // R3 (Paul, 11 Nov 2026, D-R2): Paper (the page size list, Cells, Lines) and Made for are two of the four everyday questions: on the first screen of the pane, outside the disclosure and not marked transcriber-only.
  for (const id of ['set-language', 'set-mathCode', 'set-mode', 'set-embosserDuplex', 'set-paragraphStyle', 'set-quoteStyle', 'set-listStyle', 'set-tableFormat', 'set-volumePages']) {
    assert.ok(details.querySelector('#' + id), `${id} is in Template settings`);
  }
  // R4, fable-review-11nov.md (Paul, 11 Nov 2026: stage 2): the document's own options moved out of Template settings to the "This document" tab (the template still carries their values)
  assert.ok(!details.querySelector('#docOptionsGroup'), 'the document options are not in Template settings any more');
  assert.ok(doc.getElementById('tab-document').querySelector('#docOptionsGroup, #docFilter, #docFilterCount, #docFilterNone'), 'they are in This document, with the filter box');
  // Paul, 4 Dec 2026: Braille device / language / Use contractions: the everyday questions are language, contractions, device, paper (Cells/Lines show with Custom size); set-madeFor and set-embosser are hidden data controls.
  for (const id of ['set-brailleLanguage', 'set-useContractions', 'set-device', 'set-pageSize', 'set-cells', 'set-lines']) {
    assert.ok(doc.getElementById(id) && !details.querySelector('#' + id) && !doc.getElementById(id).closest('.fmt-transcriber'), `${id} is an everyday question: on the first screen, outside Template settings`);
  }
  for (const id of ['set-brailleLanguage', 'set-useContractions']) assert.ok(doc.getElementById(id).closest('.fmt-everyday'), `${id} is hidden when Transcriber tools are on (the Template pane shows instead)`);
  assert.equal(doc.getElementById('set-mode').disabled, true, 'the standard is shown once with tools on: read-only in Template settings, set by the template');
  for (const id of ['tplSelect', 'tplSaveAs', 'tplExport', 'tplImport', 'tplSettings', 'tplIntro']) assert.ok(doc.getElementById(id).closest('.fmt-transcriber'), `${id} is a transcriber-tools control (no "Template" for everyday use)`);
  for (const id of ['set-uiLanguage', 'set-asciiBraille', 'set-simpleMode', 'set-voice', 'set-connectionType', 'set-transcriberTools']) assert.ok(!details.querySelector('#' + id), `${id} is personal: not in the template`);
  // Paul, 4 Nov 2026: one Emboss: the Transcriber tools switch is in the personal pane and the document tab shows only while it is on (it was .beta-hide); List Format and Table Layout show for everyone
  // R4, fable-review-11nov.md (Paul, 11 Nov 2026: stage 2): the tabs are renamed This document (was Advanced Production, now first) and Emboss on this computer (was User Interface)
  assert.equal(doc.querySelector('.tab-btn[data-tab="tab-document"]').classList.contains('fmt-transcriber'), true, 'the This document tab shows only while Transcriber tools is on');
  assert.deepEqual([...doc.querySelectorAll('.settings-nav .tab-btn')].map((b) => b.getAttribute('data-tab')), ['tab-document', 'tab-rules', 'tab-hardware', 'tab-display'], 'the three places in order: This document, Template, Emboss on this computer');
  assert.ok(doc.getElementById('tab-display').querySelector('#set-transcriberTools'), 'the switch is in Emboss on this computer');
  assert.ok(!doc.getElementById('tab-document').querySelector('#set-transcriberTools'));
  assert.equal(doc.querySelector('.beta-hide'), null, 'no beta-hidden settings are left');
  assert.ok(!doc.getElementById('set-listStyle').closest('.field').classList.contains('fmt-transcriber') && !doc.getElementById('set-tableFormat').closest('.field').classList.contains('fmt-transcriber'));
  // Paul, 4 Dec 2026: Braille device / language / Use contractions: the embosser model and "Made for" are the one Braille device list (#set-device, for everyone, straight after Use contractions);
  // the old selects are kept hidden as data. (Replaces the 4 Nov and 11 Nov checks that the model list followed the Made for question, and Made for followed Paper.)
  const madeFor = doc.getElementById('set-madeFor');
  assert.ok(!details.contains(madeFor) && !details.contains(doc.getElementById('set-embosser')), 'the hidden data controls are not in Template settings');
  assert.equal(doc.getElementById('embosserField'), null, 'no separate embosser model question');
  assert.ok(!doc.getElementById('duplexField').classList.contains('fmt-transcriber'), 'interpoint is for everyone');
  assert.equal(doc.getElementById('useContractionsField').nextElementSibling.id, 'contractionsField', 'the contractions field is followed by the (hidden) contractions chooser');
  assert.equal(doc.getElementById('tab-hardware').querySelector('#set-embosser, #set-embosserDuplex, #set-tactileRip'), null, 'the hardware tab no longer holds them (and the RIP setting is gone)');
  // Paul, 4 Dec 2026: Braille device / language / Use contractions: one Braille device list replaces the Made for and Embosser model questions; the two old selects stay as hidden data controls.
  assert.equal(doc.getElementById('set-rules'), null, 'no Braille rules list: the rules are chosen in Braille language');
  assert.equal(doc.getElementById('set-contractions'), null, 'no Contractions list: Use contractions is a tick box');
  assert.equal(doc.getElementById('set-contractionsNote'), null, 'the one-code note is appended to the language help line');
  const dev = doc.getElementById('set-device');
  assert.ok(dev && !details.contains(dev) && dev.closest('.field') && !dev.closest('.field').classList.contains('fmt-transcriber'), 'the Braille device list is for everyone, outside Template settings');
  assert.deepEqual([...dev.querySelectorAll('optgroup')].map((g) => g.getAttribute('label')), ['Embossers, text only', 'Embossers, text and graphics', 'Swell paper and braille displays']);
  assert.equal(doc.querySelector('label[for="set-device"]').textContent.trim(), 'Braille device');
  for (const id of ['set-madeFor', 'set-embosser']) assert.ok(doc.getElementById(id).closest('[hidden]'), `${id} is a hidden data control now`);
  assert.ok(!doc.getElementById('tab-document').querySelector('#set-cells, #set-pageSize, #set-volumePages'));   // R4: #docOptionsGroup is here now, see above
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
  assert.ok(typeof get('settings.tab_template') === 'string');
  assert.match(read('web/sw.js'), /'\/web\/templates\.mjs'/, 'the service worker precaches it');
  assert.match(read('scripts/build-dist.mjs'), /\['web\/templates\.mjs', 'templates\.mjs'\]/, 'the build copies it');
});
