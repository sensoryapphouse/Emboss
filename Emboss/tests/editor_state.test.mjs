// R33 step 5 (docs/editor-split-plan.md section 8; Paul, 14 Nov 2026: "do it"): the editor's shared state lives in ONE small module,
// web/editor/editor-state.mjs, as exported `let`s with setters. Every other file reads them as live imports and can never assign them,
// so the split of editor.mjs can go on without passing the same variables to every module.
//
// This test reads the sources. It fails if:
//   (a) editor-state.mjs imports from editor.mjs or from any other file under web/editor/ (it must stay the bottom of the tree);
//   (b) editor-state.mjs touches the page (document. / window.) - it only holds values;
//   (c) any other file under web/editor/ declares one of the shared names at its top level (two homes for one variable);
//   (d) editor.mjs still assigns one of them directly (in a module that imports it, that is a TypeError at run time);
//   (e) a shared name has no setter, or editor.mjs does not import it.
// The list of names grows with steps 5b and 5c.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(HERE, '..', 'web', 'editor');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const SHARED = {                         // name -> its setter
  settings: 'setSettings',
  transcriberTools: 'setTranscriberTools',
  // 5b: what the last render made. One setter for the five render() sets together, one for the page starts it works out after.
  lastBrf: 'setRenderOutput',
  lastModel: 'setRenderOutput',
  lastFormatOpts: 'setRenderOutput',
  lastTrace: 'setRenderOutput',
  lastWarnings: 'setRenderOutput',
  lastPageLineStarts: 'setPageLineStarts',
  // 5c: the open document's facts, and saved-or-not.
  loadedDocInfo: 'replaceLoadedDocInfo',     // editor.mjs has its own setLoadedDocInfo(model)
  contentChangedSinceClean: 'setContentChangedSinceClean',
  docInfoChangedSinceClean: 'setDocInfoChangedSinceClean',
  lastSavedStateSignature: 'setLastSavedStateSignature',
  lastSavedEditorState: 'setLastSavedEditorState',
  cardEditPending: 'setCardEditPending',
};
const STATE = 'editor-state.mjs';

test('editor-state.mjs exists, exports each shared name as a let, and a setter for it', () => {
  const src = read(STATE);
  for (const [name, setter] of Object.entries(SHARED)) {
    assert.match(src, new RegExp(`^export let ${name}\\b`, 'm'), `export let ${name}`);
    assert.match(src, new RegExp(`^export function ${setter}\\(`, 'm'), `export function ${setter}`);
  }
});

test('editor-state.mjs is the bottom of the tree: it imports nothing from web/editor/ and never touches the page', () => {
  const src = read(STATE);
  const imports = [...src.matchAll(/^import[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1]);
  assert.ok(imports.length > 0, 'it imports loadSettings');
  for (const from of imports) assert.ok(!/\/web\/editor\/|^\.\//.test(from), `must not import ${from}`);
  const code = src.replace(/\/\/.*$/gm, '');
  assert.ok(!/\bdocument\.|\bwindow\./.test(code), 'no document. or window. in editor-state.mjs');
});

test('no other file under web/editor/ declares a shared name at its top level', () => {
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.mjs') && x !== STATE)) {
    const src = read(f);
    for (const name of Object.keys(SHARED)) {
      assert.ok(!new RegExp(`^(?:export\\s+)?(?:let|var|const)\\s+${name}\\b`, 'm').test(src), `${f} declares ${name} at its top level`);
    }
  }
});

test('editor.mjs imports the shared names and assigns none of them', () => {
  const src = read('editor.mjs');
  const imp = /^import\s*\{([^}]*)\}\s*from\s*'\/web\/editor\/editor-state\.mjs'/m.exec(src);
  assert.ok(imp, 'editor.mjs imports from /web/editor/editor-state.mjs');
  const names = imp[1].split(',').map((s) => s.trim());
  // R33 step 15 (D-R7): render() moved to render.mjs, which now holds the only calls of setRenderOutput and setPageLineStarts; editor.mjs no longer imports
  // those two setters (it only reads the values), render.mjs imports them and, like editor.mjs, assigns none of the shared names.
  const MOVED_SETTERS = ['setRenderOutput', 'setPageLineStarts'];
  const renderSrc = read('render.mjs');
  const renderImp = /^import\s*\{([^}]*)\}\s*from\s*'\/web\/editor\/editor-state\.mjs'/m.exec(renderSrc);
  assert.ok(renderImp, 'render.mjs imports from /web/editor/editor-state.mjs');
  const renderNames = renderImp[1].split(',').map((s) => s.trim());
  for (const [name, setter] of Object.entries(SHARED)) {
    assert.ok(names.includes(name), `imports ${name}`);
    if (MOVED_SETTERS.includes(setter)) assert.ok(renderNames.includes(setter), `render.mjs imports ${setter}`);
    else assert.ok(names.includes(setter), `imports ${setter}`);
    for (const [file, text] of [['editor.mjs', src], ['render.mjs', renderSrc]]) {
      const assigns = [...text.matchAll(new RegExp(`(?<![\\w$.])${name}\\s*(?:=(?!=)|\\+=|-=|\\|\\|=|\\?\\?=|&&=)`, 'g'))].map((m) => text.slice(0, m.index).split('\n').length);
      assert.deepEqual(assigns, [], `${file} assigns ${name} at line(s) ${assigns.join(', ')}`);
    }
  }
});

// R33 step 6 (docs/editor-split-plan.md section 10; plan item 7; Paul, 28 Nov 2026): Read aloud and Proofread braille aloud live in
// web/editor/read-aloud.mjs, made by a factory that editor.mjs calls where the code used to be. They are ONE module because they
// share the Reader, caretPos, moveCaretToKey and each other (startReading stops a proofread; startProofread stops the reader).
// It reads the shared state through editor-state.mjs and never imports editor.mjs.
test('Read aloud and Proofread braille aloud are in read-aloud.mjs, not editor.mjs', () => {
  const mod = read('read-aloud.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createReadAloud\(/m, 'the factory');
  for (const fn of ['startReading', 'caretPos', 'moveCaretToKey', 'startEqOverlay', 'markSpokenBraille', 'proofBuild', 'proofRowTokens', 'stopProofread', 'startProofread']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `read-aloud.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*(?:async )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(ed, /import \{ createReadAloud \} from '\/web\/editor\/read-aloud\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createReadAloud\(\{/, 'editor.mjs creates it');
  assert.match(ed, /window\.__proofreadActive = /, 'the test hook stays in editor.mjs');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
  assert.ok(/from '\/web\/editor\/editor-state\.mjs'/.test(mod), 'it reads the shared state from editor-state.mjs');
});

// R33 step 7 (docs/editor-split-plan.md section 11; plan item 11; Paul, 28 Nov 2026): six-key (Perkins) braille input lives in
// web/editor/sixkey-input.mjs, made by a factory that editor.mjs calls where the code used to be (so its keydown/keyup/focusout/click
// listeners and its update listener register in the same order). SixKeyNode stays in editor.mjs (the nodes move last) and is passed in.
// The module never imports editor.mjs; `sixkeyBox` stays a `let` in editor.mjs (the explanation bar reads it) and is set from the factory's result.
test('Six-key input is in sixkey-input.mjs, not editor.mjs', () => {
  const mod = read('sixkey-input.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createSixKeyInput\(/m, 'the factory');
  for (const fn of ['\\$sixkeyInsert', '\\$sixkeyRunAtCaret', '\\$selectedPrint', 'skInsert', 'putPrintBack', 'skKeydown', 'skKeyup', 'toggleSixKey', 'applySixKeyInput', 'sixkeyReadsAs']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `sixkey-input.mjs defines ${fn.replace(/\\/g, '')}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn.replace(/\\/g, '')}`);
  }
  assert.ok(!/const SK_DOT\b|let sixKeyOn\b|let skChord\b/.test(ed), 'the chord state is not in editor.mjs');
  assert.match(ed, /import \{ createSixKeyInput \} from '\/web\/editor\/sixkey-input\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createSixKeyInput\(\{/, 'editor.mjs creates it');
  // R33 step 22 (D-R7): SixKeyNode moved with the other node classes, so the check reads editor-nodes.mjs (the node is still imported by editor.mjs).
  assert.match(read('editor-nodes.mjs'), /class SixKeyNode extends TextNode/, 'the node is in editor-nodes.mjs');
  assert.match(ed, /\bSixKeyNode\b/, 'editor.mjs still registers the node');
  assert.match(ed, /let sixkeyBox = null/, 'sixkeyBox stays readable by the explanation bar');
  assert.match(ed, /window\.__sixkeyBox = /, 'the test hook stays in editor.mjs');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
  assert.ok(/from '\/web\/editor\/editor-state\.mjs'/.test(mod), 'it reaches the shared state through editor-state.mjs');
});

// R33 step 8 (docs/editor-split-plan.md section 12; plan item 11; Paul, 28 Nov 2026): the saved-or-not ("dirty") tracking lives in
// web/editor/dirty-tracking.mjs, made by a factory that editor.mjs calls where the code used to be (so its update listener registers
// at the same point). The picture-description drafts (pendingAltDrafts / pendingCardCommits) travel with it and are handed back to editor.mjs
// (the picture card and buildModel's imageBlock use them). The window.* hooks stay in editor.mjs; the exported names are still exported from it.
// The module reads the saved-or-not state through editor-state.mjs and never imports editor.mjs.
test('Dirty tracking is in dirty-tracking.mjs, not editor.mjs', () => {
  const mod = read('dirty-tracking.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createDirtyTracking\(/m, 'the factory');
  for (const fn of ['getEditorStateSignature', 'isDocumentEmpty', 'commitPendingCardDrafts', 'refreshCardEditPending', 'markDocumentClean', 'markDocumentUnsaved', 'isDocumentDirty']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `dirty-tracking.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*(?:export )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(mod, /^export function hashString\(/m, 'hashString is in the module');
  assert.ok(!/^\s*(?:export )?function hashString\(/m.test(ed), 'editor.mjs no longer defines hashString');
  assert.ok(!/const pendingAltDrafts\b|const pendingCardCommits\b/.test(ed.replace(/const \{[^}]*\} = dirty/, '')), 'the picture-description drafts are not made in editor.mjs');
  assert.match(mod, /const pendingAltDrafts = new Map\(\)/, 'the drafts are made in the module');
  assert.match(mod, /setContentChangedSinceClean\(true\)/, 'the update listener is in the module');
  assert.match(ed, /import \{ createDirtyTracking, hashString \} from '\/web\/editor\/dirty-tracking\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createDirtyTracking\(\{/, 'editor.mjs creates it');
  assert.match(ed, /window\.getEditorStateSignature = getEditorStateSignature/, 'the test hooks stay in editor.mjs');
  assert.match(ed, /window\.markDocumentClean = markDocumentClean/, 'the test hooks stay in editor.mjs');
  assert.match(ed, /window\.isDocumentDirty = isDocumentDirty/, 'the test hooks stay in editor.mjs');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
  assert.ok(/from '\/web\/editor\/editor-state\.mjs'/.test(mod), 'it reaches the shared state through editor-state.mjs');
});

// R33 step 9 (docs/editor-split-plan.md section 13; Paul's decision D-R7, 28 Nov 2026): the round-trip proofreading badge ("words to check") and
// the transcription warnings badge, list and export notice live in web/editor/proof-warnings.mjs, made by a factory that editor.mjs calls where
// the code used to be. ONE module: they share the badge look, the same "go to the block" helpers, and are updated by the same render().
// The window.* hooks stay in editor.mjs; the proof badge's click handler (which needs the render and highlight helpers) stays too and uses the
// returned proofIssuesNow. The module reads lastWarnings through editor-state.mjs and never imports editor.mjs.
test('The proofread badge and the warnings are in proof-warnings.mjs, not editor.mjs', () => {
  const mod = read('proof-warnings.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createProofWarnings\(/m, 'the factory');
  for (const fn of ['setProofBadge', 'proofIssuesNow', 'clearProofHighlights', 'runProofread', 'processChunk', 'warningKindLabel', 'warningMessageFor', 'jumpToWarningBlock', 'renderWarningsPanel', 'openWarningsPanel', 'closeWarningsPanel', 'updateWarningsUI', 'maybeShowExportWarningNotice']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `proof-warnings.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(mod, /const shownWarnings = /, 'shownWarnings is in the module');
  assert.ok(!/const shownWarnings\b|const WARN_KIND_LABEL_KEY\b|let proofreadTimer\b|let lastProofIssues\b|let exportWarnDismissTimer\b/.test(ed), 'the badge state is not declared in editor.mjs');
  assert.match(ed, /import \{ createProofWarnings \} from '\/web\/editor\/proof-warnings\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createProofWarnings\(\{/, 'editor.mjs creates it');
  assert.match(ed, /window\.proofreadBusy = /, 'the test hook stays in editor.mjs');
  assert.match(ed, /window\.updateWarningsUI = updateWarningsUI/, 'the test hook stays in editor.mjs');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
  assert.ok(/from '\/web\/editor\/editor-state\.mjs'/.test(mod), 'it reads lastWarnings from editor-state.mjs');
});

// R33 step 10 (docs/editor-split-plan.md section 14; Paul's decision D-R7, 28 Nov 2026): the block-level print <-> braille linking
// (tagPrintBlocks, linkByBlock, linkCursor, clearLink) and the synchronized scrolling of the two panes live in web/editor/block-linking.mjs, made
// by a factory that editor.mjs calls where the code used to be. The word/cell-level linking stays in editor.mjs. The window.* hooks stay too.
// The module reads lastModel and lastTrace through editor-state.mjs and never imports editor.mjs.
test('Block linking and synchronized scrolling are in block-linking.mjs, not editor.mjs', () => {
  const mod = read('block-linking.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createBlockLinking\(/m, 'the factory');
  for (const fn of ['setData', 'tagPrintBlocks', 'clearLink', 'isElementVisibleIn', 'linkByBlock', 'linkCursor', 'cancelScrollSync', 'editorTopBlock', 'brailleTopBlock', 'syncBrailleToEditor', 'syncEditorToBraille', 'onPaneScroll']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `block-linking.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*(export )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.ok(!/^let (lastKeys|lastLinkedBlock|syncSrc|scrollRaf|programmaticScrollUntil|userIsInteracting|tagTouched)\b/m.test(ed), 'the linking state is not declared in editor.mjs');
  // R33 step 13 (D-R7) moved the word/cell-level linking out of editor.mjs to word-linking.mjs (tested below); step 10's block-linking.mjs still only calls clearWordLink.
  assert.match(ed, /clearWordLink: \(\.\.\.a\) => clearWordLink\(\.\.\.a\)/, 'block linking is handed clearWordLink (through a wrapper: the word linking is created after it)');
  assert.match(ed, /import \{ createBlockLinking \} from '\/web\/editor\/block-linking\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createBlockLinking\(\{/, 'editor.mjs creates it');
  assert.match(ed, /window\.syncCaretWithBraille = syncCaretWithBraille/, 'the test hooks stay in editor.mjs');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
  assert.ok(/from '\/web\/editor\/editor-state\.mjs'/.test(mod), 'it reads lastModel and lastTrace from editor-state.mjs');
});

// R33 step 11 (docs/editor-split-plan.md section 15; Paul's decision D-R7, 28 Nov 2026): the slash menu's popover machinery (opening and closing,
// filtering, keyboard navigation, positioning, ARIA, running a command) lives in web/editor/slash-menu.mjs, made by a factory that editor.mjs calls where
// initSlashMenu used to be. The command TABLE (SLASH_COMMANDS and the two lists it is built from) stays in editor.mjs, because its closures call
// insert functions that still live there; it is passed in as `commands`. initSlashMenu() is still called from editor.mjs's start-up, so its
// update listener and keydown handler register in the same order as before. The module never imports editor.mjs.
test('The slash menu popover is in slash-menu.mjs, the command table stays in editor.mjs', () => {
  const mod = read('slash-menu.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createSlashMenu\(/m, 'the factory');
  for (const fn of ['initSlashMenu', 'hideSlashMenu', 'showSlashMenu', 'renderSlashList', 'updateSlashQuery', 'positionSlashMenu', 'removeSlashQueryText', 'slashText', 'executeCommand']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `slash-menu.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(mod, /const slashCommandVisible = /, 'the visibility test is in the module');
  assert.ok(!/const slashCommandVisible\b/.test(ed), 'editor.mjs no longer defines slashCommandVisible');
  assert.match(ed, /const SLASH_COMMANDS = \[/, 'the command table stays in editor.mjs');
  assert.match(ed, /import \{ createSlashMenu \} from '\/web\/editor\/slash-menu\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createSlashMenu\(\{/, 'editor.mjs creates it');
  assert.match(ed, /^\s*initSlashMenu\(\);/m, 'editor.mjs still starts it up where it did');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
});

// R33 step 12 (docs/editor-split-plan.md section 16; Paul's decision D-R7, 28 Nov 2026): the Settings dialog's wiring (the four connection choices,
// applySettingsToUI, applying a document's template, the document's "Braille formatting options") lives in web/editor/settings-ui.mjs, and the
// Book details dialog (Title Page facts) in web/editor/book-details.mjs. Each is made by a factory that editor.mjs calls where the code stood, so every
// listener registers in the same order. The graphics switch (applyGraphicsSwitch, graphicWrapLabel, updateGraphicsSupportUI), wireControls and start-up stay in editor.mjs.
test('Settings wiring is in settings-ui.mjs and the Book details dialog in book-details.mjs', () => {
  const ed = read('editor.mjs');
  const su = read('settings-ui.mjs');
  const bd = read('book-details.mjs');
  assert.match(su, /^export function createSettingsUi\(/m, 'the settings factory');
  assert.match(bd, /^export function createBookDetails\(/m, 'the book details factory');
  for (const [mod, name, fns] of [[su, 'settings-ui.mjs', ['syncConnectionControls', 'applySettingsToUI', 'applyOpenedTemplate', 'applyDocOptionsToUI', 'saveDocOptionFromUI']],
    [bd, 'book-details.mjs', ['tpCurrentModel', 'tpMode', 'tpUpdateReproductionWarning', 'applyTitlepageDetailsToUI', 'saveTitlepageDetailsFromUI', 'openTitlepageDetailsDialog', 'closeTitlepageDetailsDialog']]]) {
    for (const fn of fns) {
      assert.match(mod, new RegExp(`function ${fn}\\(`), `${name} defines ${fn}`);
      assert.ok(!new RegExp(`^\\s*(async )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
    }
  }
  assert.match(su, /const DOC_OPT_CONTROLS = /, 'DOC_OPT_CONTROLS is in the module');
  assert.match(bd, /const TP_TEXT_KEYS = /, 'TP_TEXT_KEYS is in the module');
  assert.match(bd, /const tpLines = /, 'tpLines is in the module');
  assert.ok(!/const (DOC_OPT_CONTROLS|TP_TEXT_KEYS|TP_ENUM_KEYS|TP_LIST_KEYS)\b/.test(ed), 'the field lists are not declared in editor.mjs');
  assert.match(ed, /function applyGraphicsSwitch\(/, 'the graphics switch stays in editor.mjs');
  assert.match(ed, /function wireControls\(/, 'wireControls stays in editor.mjs');
  assert.match(ed, /import \{ createSettingsUi \} from '\/web\/editor\/settings-ui\.mjs'/, 'editor.mjs imports the settings factory');
  assert.match(ed, /import \{ createBookDetails \} from '\/web\/editor\/book-details\.mjs'/, 'editor.mjs imports the book details factory');
  assert.match(ed, /createSettingsUi\(\{/, 'editor.mjs creates it');
  assert.match(ed, /createBookDetails\(\{/, 'editor.mjs creates it');
  for (const [mod, name] of [[su, 'settings-ui.mjs'], [bd, 'book-details.mjs']]) {
    assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), `${name} never imports editor.mjs`);
    assert.ok(/from '\/web\/editor\/editor-state\.mjs'/.test(mod), `${name} reads the shared state from editor-state.mjs`);
  }
});

// R33 step 13 (docs/editor-split-plan.md section 17; Paul's decision D-R7, 28 Nov 2026): the word / cell-level print <-> braille linking lives in
// web/editor/word-linking.mjs, made by a factory that editor.mjs calls where the code stood (so its pane listeners, the dialog guard for the CSS
// Custom Highlights and the explanation bar's typing listeners register in the same order). It holds the highlight helpers, the per-unit flat text
// (cellText), the print <-> model offset alignment, clearWordLink / highlightWord, the explanation bar's rule explanation and typing hold, the
// bar's size grab, the click handlers of both panes and the caret's sync with the braille. The window.* hooks that name them stay in
// editor.mjs where they were set (window.syncCaretWithBraille, __printLinkCheck, ...); `let sixkeyBox` stays there too. The module never imports editor.mjs.
test('Word / cell-level linking is in word-linking.mjs, not editor.mjs', () => {
  const mod = read('word-linking.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createWordLinking\(/m, 'the factory');
  for (const fn of ['setHl', 'delHl', 'buildCellText', 'printUnitEl', 'resolveBlockUnit', 'handleTableCellEvent', 'wordRangeAt', 'alignPrint', 'charRangeInEl',
    'showIdleStatus', 'clearWordLink', 'highlightWord', 'alignWord', 'showRuleInfo', 'showRuleInfoNow', 'applyStatusScale', 'domOffsetOfNode', 'caretOffsetInEl',
    'describeGeneratedRow', 'handleMathFieldSelect', 'syncCaretWithBraille', 'describeCaretWord', 'leaveMathHighlight']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `word-linking.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*(export )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(mod, /const COMMON_CONTRACTIONS = \{/, 'the contractions table is in the module');
  assert.ok(!/^let (cellText|activeWordHighlight|activeCaretLine|activeCaretCol|lastCaretWordKey|typingAt|typingTimer|pendingRuleWord|hlDialogs)\b/m.test(ed), 'the linking state is not declared in editor.mjs');
  assert.ok(!/^const (HL_API|hlHeld|HL_NAMES|SEG_COLOURS|COMMON_CONTRACTIONS)\b/m.test(ed), 'the highlight helpers and the tables are not declared in editor.mjs');
  assert.match(ed, /^let sixkeyBox = null/m, 'sixkeyBox stays in editor.mjs (the bar reads it through getSixkeyBox)');
  assert.match(ed, /import \{ createWordLinking \} from '\/web\/editor\/word-linking\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createWordLinking\(\{/, 'editor.mjs creates it');
  assert.match(ed, /window\.syncCaretWithBraille = syncCaretWithBraille/, 'the test hook stays in editor.mjs');
  assert.match(ed, /window\.__printLinkCheck = /, 'the test hook stays in editor.mjs');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
  assert.ok(/from '\/web\/editor\/editor-state\.mjs'/.test(mod), 'it reads settings, lastModel, lastTrace ... from editor-state.mjs');
});

// R33 step 14 (docs/editor-split-plan.md section 18; Paul's decision D-R7, 28 Nov 2026): the Lexical document -> Emboss block model conversion lives in
// web/editor/build-model.mjs. The parts that need nothing from editor.mjs (the style marks of a run, convertLatexCached, glossaryItem, markNoteParts,
// mergeListItemBlocks, the control-character clean-up) are top-level exports; nodeToRuns, paraBlock, imageBlock, nodeToBlocks and buildModel are inside
// createBuildModel(), which editor.mjs calls where the code stood and which is handed the node-class tests (`$isMathNode` ...) because the node classes
// stay in editor.mjs until they move last. The Title field's code (docTitleField, setLoadedDocInfo, flushPendingDocTitle) stays in editor.mjs.
test('The Lexical -> block model conversion is in build-model.mjs, not editor.mjs', () => {
  const mod = read('build-model.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createBuildModel\(/m, 'the factory');
  for (const fn of ['convertLatexCached', 'nodeToRuns', 'paraBlock', 'svgToDataUri', 'glossaryItem', 'imageBlock', 'nodeToBlocks', 'markNoteParts',
    'mergeListItemBlocks', 'withoutControlChars', 'dropControlChars', 'buildModel']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `build-model.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*(export )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.ok(!/^const (latexToMathMlCache|IGNORE_FONT_STYLE|HYPERLINK_STYLE|TF_SCRIPT|SCRIPT_STYLE|TYPED_BRAILLE_TEXT_RE|GLOSSARY_SEP|CONTROL_CHARS_RE)\b/m.test(ed), 'the run marks and tables are not declared in editor.mjs');
  for (const name of ['convertLatexCached', 'IGNORE_FONT_STYLE', 'HYPERLINK_STYLE', 'transcriberTfStyle', 'langStyle', 'TF_SCRIPT', 'SCRIPT_STYLE', 'hasScript', 'TYPED_BRAILLE_TEXT_RE', 'mergeListItemBlocks']) {
    assert.match(mod, new RegExp(`^export (function|const) ${name}\\b`, 'm'), `build-model.mjs exports ${name} (editor.mjs still uses it)`);
  }
  assert.match(ed, /^function flushPendingDocTitle\(/m, 'the Title field stays in editor.mjs (buildModel is handed flushPendingDocTitle)');
  assert.match(ed, /^function setLoadedDocInfo\(/m, 'setLoadedDocInfo stays in editor.mjs');
  assert.match(ed, /import \{[^}]*createBuildModel[^}]*\} from '\/web\/editor\/build-model\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createBuildModel\(\{/, 'editor.mjs creates it');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
  assert.ok(/from '\/web\/editor\/editor-state\.mjs'/.test(mod), 'it reads settings and loadedDocInfo from editor-state.mjs');
});

// R33 step 15 (docs/editor-split-plan.md section 19; Paul's decision D-R7, 28 Nov 2026): the live braille render lives in web/editor/render.mjs: render() and
// scheduleRender() with their 200 ms timer and generation guard, the formatting helpers (currentFormatOpts, formatForRender), the braille code in force
// (activateTable, activeTable), the output-currency checks (currentOutput, waitForCurrentOutput, settingsState) and the braille caches. editor.mjs creates it
// with createRender() where the code stood; the registerUpdateListener that calls scheduleRender stays in editor.mjs, so listener order is unchanged.
test('The live braille render is in render.mjs, not editor.mjs', () => {
  const mod = read('render.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createRender\(/m, 'the factory');
  for (const fn of ['render', 'currentFormatOpts', 'formatForRender', 'activateTable', 'currentOutput', 'waitForCurrentOutput', 'refuseOutput', 'renderSettled',
    'getEffectiveCellW', 'relaxedProfileNow', 'clearTranslationCache']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `render.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*(async )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(mod, /const scheduleRender = /, 'render.mjs defines scheduleRender');
  assert.ok(!/^let (timer|activeTable|renderGen|renderActive|outputGen|engineLoading|renderFailure|renderedSettingsState|isManualZoom|brailleCellW)\b/m.test(ed), 'the render state is not declared in editor.mjs');
  assert.match(ed, /import \{ createRender \} from '\/web\/editor\/render\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createRender\(\{/, 'editor.mjs creates it');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
  assert.ok(/from '\/web\/editor\/editor-state\.mjs'/.test(mod), 'it reads and sets the render output through editor-state.mjs');
  assert.match(ed, /^editor\.registerUpdateListener\(\(\{ editorState, dirtyElements, dirtyLeaves \}\) => \{\n  refreshToolbar\(\);/m, 'the update listener that schedules a render stays in editor.mjs');
});

// R33 step 16 (docs/editor-split-plan.md section 20; Paul's decision D-R7, 28 Nov 2026): importing a document lives in web/editor/import-file.mjs: importFile()
// with its loading overlay and the importing flag, modelToLexical(), appendBlock() and fillFromBlock() (the model's blocks rebuilt as Lexical nodes), and the
// script-run, emphasis and list-bullet helpers. editor.mjs creates it with createImportFile() where the code stood; the drag/drop and file-chooser listeners
// stay in editor.mjs, so their registration order is unchanged.
test('Importing a document is in import-file.mjs, not editor.mjs', () => {
  const mod = read('import-file.mjs');
  const ed = read('editor.mjs');
  assert.match(mod, /^export function createImportFile\(/m, 'the factory');
  for (const fn of ['importFile', 'modelToLexical', 'appendBlock', 'fillFromBlock', 'setLoadingProgress', 'showLoading', 'hideLoading', '\\$appendScriptAware', 'applyEmphasis',
    'safeMathmlToLatex', 'stripLeadingListBullet']) {
    assert.match(mod, new RegExp(`function ${fn}\\(`), `import-file.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*(async )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(mod, /^export function getBlockBanaStyle\(/m, 'import-file.mjs defines getBlockBanaStyle');
  assert.match(mod, /^export function scriptMarked\(/m, 'import-file.mjs defines scriptMarked');
  assert.ok(!/^(export )?function (getBlockBanaStyle|scriptMarked)\(/m.test(ed), 'editor.mjs no longer defines getBlockBanaStyle or scriptMarked');
  assert.match(ed, /export \{ getBlockBanaStyle \}/, 'editor.mjs still exports getBlockBanaStyle');
  assert.ok(!/^let (importing|noteGroupSeq)\b/m.test(ed), 'the import state is not declared in editor.mjs');
  assert.match(ed, /import \{ createImportFile, scriptMarked, getBlockBanaStyle \} from '\/web\/editor\/import-file\.mjs'/, 'editor.mjs imports the factory');
  assert.match(ed, /createImportFile\(\{/, 'editor.mjs creates it');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(mod), 'it never imports editor.mjs');
  assert.match(ed, /^window\.importFile = importFile;/m, 'the window.importFile hook stays in editor.mjs');
  assert.match(ed, /^window\.modelToLexical = modelToLexical;/m, 'the window.modelToLexical hook stays in editor.mjs');
  // The listeners stay, in this order: dragover, dragleave, drop, then the file chooser.
  const at = ["window.addEventListener('dragover'", "window.addEventListener('dragleave'", "window.addEventListener('drop'", "loadFileInput.addEventListener('change'"].map((s) => ed.indexOf(s));
  assert.ok(at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1])), 'the drop and file-chooser listeners stay in editor.mjs, in order');
});

// R33 step 17 (docs/editor-split-plan.md section 21; Paul's decision D-R7, 28 Nov 2026): the Transcriber tools code (audienceVisible, the style list and
// Title field visibility, applyTranscriberTools) lives in web/editor/transcriber-tools.mjs; the per-block "Braille formatting..." dialog (the controls built from
// the field registry, bfResolveTarget, the codecs and BF_SPECIAL, applyBrailleFmt, the dialog's wiring) in web/editor/braille-fmt-dialog.mjs; the one-line text
// dialog askText (R8) in web/editor/ask-text.mjs, because the graphic card uses it too. editor.mjs creates the three where the code stood, in the same
// order, so the control-building and dialog-wiring IIFEs still run at the same point in start-up; the window.openBrailleFmtDialog hook stays in editor.mjs.
test('Transcriber tools, the Braille formatting dialog and askText are in their own modules, not editor.mjs', () => {
  const tools = read('transcriber-tools.mjs');
  const dlg = read('braille-fmt-dialog.mjs');
  const ask = read('ask-text.mjs');
  const ed = read('editor.mjs');
  assert.match(tools, /^export function createTranscriberTools\(/m, 'the Transcriber tools factory');
  assert.match(dlg, /^export function createBrailleFmtDialog\(/m, 'the Braille formatting factory');
  assert.match(ask, /^export function createAskText\(/m, 'the askText factory');
  for (const fn of ['syncStyleOptionVisibility', 'titleFieldShown', 'applyTitleFieldVisibility', 'applyTranscriberTools']) {
    assert.match(tools, new RegExp(`function ${fn}\\(`), `transcriber-tools.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(tools, /const audienceVisible = /, 'transcriber-tools.mjs defines audienceVisible');
  for (const fn of ['buildFmtControl', 'buildFmtGroupControls', 'bfResolveTarget', 'bfReadControl', 'openBrailleFmtDialog', 'closeBrailleFmtDialog', 'applyGroupNumbering', 'applyBrailleFmt']) {
    assert.match(dlg, new RegExp(`function ${fn}\\(`), `braille-fmt-dialog.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(dlg, /const BF_SPECIAL = /, 'braille-fmt-dialog.mjs holds BF_SPECIAL');
  assert.match(dlg, /function initBrailleFmtDialog\(/, 'and the dialog wiring');
  assert.match(ask, /function askText\(/, 'ask-text.mjs defines askText');
  assert.ok(!/^\s*function askText\(/m.test(ed), 'editor.mjs no longer defines askText');
  assert.ok(!/^let bfState\b/m.test(ed) && !/^const BF_SPECIAL\b/m.test(ed), 'the dialog state is not declared in editor.mjs');
  assert.match(ed, /import \{ createTranscriberTools \} from '\/web\/editor\/transcriber-tools\.mjs'/, 'editor.mjs imports the Transcriber tools factory');
  assert.match(ed, /import \{ createBrailleFmtDialog \} from '\/web\/editor\/braille-fmt-dialog\.mjs'/, 'editor.mjs imports the Braille formatting factory');
  assert.match(ed, /import \{ createAskText \} from '\/web\/editor\/ask-text\.mjs'/, 'editor.mjs imports the askText factory');
  assert.match(ed, /createTranscriberTools\(\{/, 'editor.mjs creates it');
  assert.match(ed, /createBrailleFmtDialog\(\{/, 'editor.mjs creates it');
  assert.match(ed, /createAskText\(\{/, 'editor.mjs creates it');
  for (const [name, src] of [['transcriber-tools.mjs', tools], ['braille-fmt-dialog.mjs', dlg], ['ask-text.mjs', ask]]) {
    assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(src), `${name} never imports editor.mjs`);
  }
  assert.ok(/import \{ settings, transcriberTools \} from '\/web\/editor\/editor-state\.mjs'/.test(tools), 'transcriber-tools.mjs reads settings and transcriberTools from editor-state.mjs');
  assert.ok(!/\btranscriberTools\b/.test(dlg.replace(/transcriberToolsOn/g, '')) || /from '\/web\/editor\/editor-state\.mjs'/.test(dlg), 'the dialog asks transcriberToolsOn(), or imports the state it reads');
  assert.match(ed, /^window\.openBrailleFmtDialog = openBrailleFmtDialog;/m, 'the window.openBrailleFmtDialog hook stays in editor.mjs');
  // The factories are created in this order: askText, tn-suggest, Transcriber tools, then the dialog (whose control-building IIFE calls applyTranscriberTools at once).
  const at = ['createAskText({', 'createTnSuggest({', 'createTranscriberTools({', 'createBrailleFmtDialog({'].map((s) => ed.indexOf(s));
  assert.ok(at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1])), 'created in order: askText, tn-suggest, Transcriber tools, Braille formatting dialog');
});

// R33 step 18 (docs/editor-split-plan.md section 22; Paul's decision D-R7, 28 Nov 2026): the Insert dropdown, the Insert > Graphic submenu (R30), the Layout menu (R6)
// and the document-wide "close every dropdown" code (closeAllDropdownMenus, the outside click and Escape listeners) live in web/editor/insert-layout-menus.mjs.
// editor.mjs creates it where the code stood, so every listener keeps its registration order; the Insert actions themselves (btnMath, btnTable, ...) stay in editor.mjs.
test('the Insert and Layout menus are in their own module, not editor.mjs', () => {
  const menus = read('insert-layout-menus.mjs');
  const ed = read('editor.mjs');
  assert.match(menus, /^export function createInsertLayoutMenus\(/m, 'the menus factory');
  for (const fn of ['closeInsertMenu', 'closeGraphicSubmenu', 'openGraphicSubmenu', 'toggleInsertMenu', 'closeAllDropdownMenus']) {   // F12-12 (Paul, 10 Dec 2026): the Layout menu (closeLayoutMenu, openLayoutMenu) is gone
    assert.match(menus, new RegExp(`function ${fn}\\(`), `insert-layout-menus.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.ok(!/^const (insertMenuBtn|insertDropdown|layoutMenuBtn|layoutDropdown)\b/m.test(ed), 'the menu elements are not looked up in editor.mjs');
  assert.match(ed, /import \{ createInsertLayoutMenus \} from '\/web\/editor\/insert-layout-menus\.mjs'/, 'editor.mjs imports the menus factory');
  assert.match(ed, /createInsertLayoutMenus\(\{/, 'editor.mjs creates it');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(menus), 'insert-layout-menus.mjs never imports editor.mjs');
  // The Insert actions stay in editor.mjs, after the factory call.
  assert.ok(ed.indexOf("$id('btnMath')?.addEventListener") > ed.indexOf('createInsertLayoutMenus({'), 'the Insert actions follow the menus');
});

// R33 step 19 (docs/editor-split-plan.md section 23; Paul's decision D-R7, 28 Nov 2026): the emphasis toolbar (Bold, Italic, Underline, Strikethrough, the script
// typeform) is in web/editor/emphasis-toolbar.mjs, and the list-item commands (Indent, Outdent, Continue Item) in web/editor/list-item-commands.mjs. editor.mjs creates
// each where the code stood, so every listener keeps its registration order; the exported indentCurrentItem, outdentCurrentItem and continueListItem stay exported from editor.mjs.
test('the emphasis toolbar and the list-item commands are in their own modules, not editor.mjs', () => {
  const emph = read('emphasis-toolbar.mjs');
  const items = read('list-item-commands.mjs');
  const ed = read('editor.mjs');
  assert.match(emph, /^export function createEmphasisToolbar\(/m, 'the emphasis factory');
  assert.match(items, /^export function createListItemCommands\(/m, 'the list-item factory');
  for (const fn of ['fmtBtn', '\\$scriptSelectionTextNodes', '\\$setScriptStyle', 'toggleScriptFormat']) {
    assert.match(emph, new RegExp(`function ${fn}\\(`), `emphasis-toolbar.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  for (const fn of ['indentCurrentItem', 'outdentCurrentItem', 'caretListItem', 'continueListItem', 'continueListItemAvailable']) {
    assert.match(items, new RegExp(`function ${fn}\\(`), `list-item-commands.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*(export )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.ok(!/^const liIsEmpty\b/m.test(ed), 'liIsEmpty is not in editor.mjs');
  assert.match(ed, /import \{ createEmphasisToolbar \} from '\/web\/editor\/emphasis-toolbar\.mjs'/, 'editor.mjs imports the emphasis factory');
  assert.match(ed, /import \{ createListItemCommands \} from '\/web\/editor\/list-item-commands\.mjs'/, 'editor.mjs imports the list-item factory');
  assert.match(ed, /createEmphasisToolbar\(\{/, 'editor.mjs creates the emphasis toolbar');
  assert.match(ed, /createListItemCommands\(\{/, 'editor.mjs creates the list-item commands');
  for (const [name, src] of [['emphasis-toolbar.mjs', emph], ['list-item-commands.mjs', items]]) {
    assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(src), `${name} never imports editor.mjs`);
  }
  // The three exported commands are still exported from editor.mjs, and the window hooks stay (wrapped: they are set before the factory is called).
  assert.match(ed, /^export \{[^}]*\bindentCurrentItem\b[^}]*\boutdentCurrentItem\b[^}]*\bcontinueListItem\b[^}]*\};/m, 'indent, outdent and continue are still exported');
  assert.match(ed, /^\s*window\.indentCurrentItem = /m, 'the indent window hook stays');
  assert.match(ed, /^\s*window\.outdentCurrentItem = /m, 'the outdent window hook stays');
  // Created in order, at the old lines: emphasis, then the list items; both after the table-cell widget (isTableCellEl) and before the maths mousedown keeper.
  // R33 step 21 (D-R7): isTableCellEl now comes from the table widget's factory (web/editor/table-widget.mjs), so the marker is its call, not 'const isTableCellEl'; the check (the table-cell helpers exist before the emphasis toolbar is created) is the same.
  const at = ['createTableWidget({', 'createEmphasisToolbar({', 'createListItemCommands({', "['btnBold', 'btnItalic', 'btnUnderline', 'btnStrike', 'btnOutdent'"].map((s) => ed.indexOf(s));
  assert.ok(at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1])), 'created in order: emphasis toolbar, list-item commands, then the mousedown keeper');
});

// R33 step 20 (docs/editor-split-plan.md section 24; Paul's decision D-R7, 28 Nov 2026): the paragraph-style menu (#btnStyleMenu / #styleDropdown: its rows, icons, keyboard)
// is in web/editor/style-menu.mjs, and the block-style toolbar (applyBlockStyle, the Blocked-paragraph and Directions buttons) in web/editor/block-style-toolbar.mjs. The style
// registry (BLOCK_STYLES, STYLE_GROUPS, the dropdown's options) stays in editor.mjs: its slash actions call the insert functions that live there.
// The style menu is created BEFORE buildBlockStyleSelect() runs (that call reaches updateStyleMenuUI, which was a hoisted declaration); the block-style toolbar where its code stood.
test('the style menu and the block-style toolbar are in their own modules, not editor.mjs', () => {
  const menu = read('style-menu.mjs');
  const bar = read('block-style-toolbar.mjs');
  const ed = read('editor.mjs');
  assert.match(menu, /^export function createStyleMenu\(/m, 'the style-menu factory');
  assert.match(bar, /^export function createBlockStyleToolbar\(/m, 'the block-style toolbar factory');
  for (const fn of ['styleMenuBtn', 'styleMenuList', 'styleRowLabel', 'styleIconNode', 'updateStyleMenuUI', 'buildStyleMenuRows', 'splitStyleCode', 'closeStyleMenu', 'openStyleMenu', 'chooseStyle']) {
    assert.match(menu, new RegExp(`function ${fn}\\(`), `style-menu.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  for (const fn of ['applyBlockStyle', 'nearestParagraphNode', 'isBodyParagraph', 'selectedBodyParagraphs', 'toggleBlockedParagraph', 'toggleDirectionsParagraph']) {
    assert.match(bar, new RegExp(`function ${fn}\\(`), `block-style-toolbar.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(ed, /import \{ createStyleMenu \} from '\/web\/editor\/style-menu\.mjs'/, 'editor.mjs imports the style-menu factory');
  assert.match(ed, /import \{ createBlockStyleToolbar \} from '\/web\/editor\/block-style-toolbar\.mjs'/, 'editor.mjs imports the block-style factory');
  for (const [name, src] of [['style-menu.mjs', menu], ['block-style-toolbar.mjs', bar]]) {
    assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(src), `${name} never imports editor.mjs`);
  }
  // The registry stays: the menu's data is handed in.
  assert.match(ed, /^const BLOCK_STYLES = \[/m, 'BLOCK_STYLES stays in editor.mjs');
  assert.match(ed, /^const STYLE_GROUPS = \[/m, 'STYLE_GROUPS stays in editor.mjs');
  // Hoisting: the menu exists before the first updateStyleMenuUI() call (inside buildBlockStyleSelect -> refreshBlockStyleLabels), so the factory call comes first.
  const at = ['createStyleMenu({', '\nbuildBlockStyleSelect();', 'createInsertLayoutMenus({'].map((s) => ed.indexOf(s));
  assert.ok(at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1])), 'created in order: style menu, buildBlockStyleSelect(), then the Insert/Layout menus');
  // The block-style toolbar: created where its code stood (after the table node helper and the insert functions it calls are declared), before the Braille formatting dialog.
  assert.ok(ed.indexOf('createBlockStyleToolbar({') > ed.indexOf('const $isTableNode'), 'block-style toolbar follows the table node helper');
  assert.ok(ed.indexOf('createBlockStyleToolbar({') < ed.indexOf('createBrailleFmtDialog({'), 'block-style toolbar comes before the Braille formatting dialog');
});

// R33 step 21 (docs/editor-split-plan.md section 25; Paul's decision D-R7, 28/29 Nov 2026): what the decorator listener mounts for a graphic (the graphic card), a picture
// (the picture card's description box, type word and Delete) and a table (the table widget with its cells) is in web/editor/graphic-card.mjs, picture-card.mjs and
// table-widget.mjs. The listener itself (editor.registerDecoratorListener) stays in editor.mjs, at its old line, and calls into them; its equation branch (R16a/R16b) stays.
// The table-cell widget (makeTableCell, applyCellFormat, ...) moved with the table widget, which also owns `lastActiveTableCellInput` (read through its getter).
test('the graphic card, the picture card and the table widget are in their own modules, not editor.mjs', () => {
  const g = read('graphic-card.mjs');
  const p = read('picture-card.mjs');
  const tw = read('table-widget.mjs');
  const ed = read('editor.mjs');
  assert.match(g, /^export function createGraphicCard\(/m, 'the graphic-card factory');
  assert.match(p, /^export function createPictureCard\(/m, 'the picture-card factory');
  assert.match(tw, /^export function createTableWidget\(/m, 'the table-widget factory');
  for (const [name, src, fns] of [
    ['graphic-card.mjs', g, ['mountGraphicCard']],
    ['picture-card.mjs', p, ['mountPictureCard']],
    ['table-widget.mjs', tw, ['mountTableWidget', 'makeTableCell', 'focusTableCellAt', 'tableCellArrow', 'focusAdjacentTableCell', 'placeCaretAtEnd', 'applyCellFormat', 'applyCellScriptFormat']],
  ]) {
    for (const fn of fns) {
      assert.match(src, new RegExp(`function ${fn}\\(`), `${name} defines ${fn}`);
      assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
    }
    assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(src), `${name} never imports editor.mjs`);
  }
  assert.ok(!/^let lastActiveTableCellInput\b/m.test(ed), 'editor.mjs no longer owns lastActiveTableCellInput');
  assert.match(tw, /^\s*let lastActiveTableCellInput\b/m, 'table-widget.mjs owns lastActiveTableCellInput');
  assert.match(ed, /import \{ createGraphicCard \} from '\/web\/editor\/graphic-card\.mjs'/, 'editor.mjs imports the graphic-card factory');
  assert.match(ed, /import \{ createPictureCard \} from '\/web\/editor\/picture-card\.mjs'/, 'editor.mjs imports the picture-card factory');
  assert.match(ed, /import \{ createTableWidget \} from '\/web\/editor\/table-widget\.mjs'/, 'editor.mjs imports the table-widget factory');
  // The listener stays in editor.mjs, after the three factories are created (they are consts, not hoisted), and the toolbars read the table module's getter.
  const reg = ed.indexOf('editor.registerDecoratorListener(');
  assert.ok(reg > 0, 'the decorator listener stays in editor.mjs');
  for (const call of ['createGraphicCard({', 'createPictureCard({', 'createTableWidget({']) {
    const i = ed.indexOf(call);
    assert.ok(i > 0 && i < reg, `${call} is created before the decorator listener is registered`);
  }
  assert.ok(!/getLastActiveTableCellInput: \(\) => lastActiveTableCellInput/.test(ed), 'the toolbars are handed the table widget\'s own getter');
  // The equation branch (R16a/R16b) is not part of this step: still in the listener.
  assert.match(ed, /MathLive math-field decorator/, 'the equation branch stays in the listener');
});

// R33 step 22 (docs/editor-split-plan.md section 26; Paul's decision D-R7, 29 Nov 2026): the 19 Lexical node classes (with their $createX / $isX helpers) are in
// web/editor/editor-nodes.mjs, the prototype patches on Lexical's own nodes (the BANA style metadata, the fmt helpers cleanFmt / installFmt, the list-marker plan) in
// web/editor/editor-node-patches.mjs, and the one-line label helper tOr in web/editor/labels.mjs. editor.mjs imports them and still passes the same node list to createEditor.
test('the node classes, the prototype patches and tOr are in their own modules, not editor.mjs', () => {
  const nodes = read('editor-nodes.mjs');
  const patches = read('editor-node-patches.mjs');
  const labels = read('labels.mjs');
  const ed = read('editor.mjs');
  const CLASSES = ['NoteRefNode', 'ImgNoteNode', 'BrlNode', 'LineNumberNode', 'LinkNode', 'CiteNode', 'SixKeyNode', 'MathNode', 'BreakNode', 'PrintPageNode', 'GraphicNode', 'ImageNode', 'TableNode', 'SidebarNode', 'TnPageNode', 'SymPageNode', 'TpFieldNode', 'TpSegmentNode', 'TitlePageNode'];
  assert.equal(CLASSES.length, 19);
  for (const c of CLASSES) {
    assert.match(nodes, new RegExp(`^export class ${c} extends`, 'm'), `editor-nodes.mjs defines and exports ${c}`);
    assert.ok(!new RegExp(`^class ${c} extends`, 'm').test(ed), `editor.mjs no longer defines ${c}`);
  }
  assert.match(labels, /^export const tOr = /m, 'labels.mjs exports tOr');
  assert.ok(!/^const tOr = /m.test(ed), 'editor.mjs no longer defines tOr');
  assert.match(patches, /\bcleanFmt\b/, 'the patches module has cleanFmt');
  assert.match(patches, /function installFmt\(/, 'the patches module defines installFmt');
  assert.ok(!/function installFmt\(|const cleanFmt = /.test(ed), 'editor.mjs no longer defines the fmt helpers');
  // F12-11 step 2 (Paul, 10 Dec 2026): the block metadata is NodeState, and getBanaStyle / setBanaStyle are made by meta(ParagraphNode, 'BanaStyle') (editor-node-patches.mjs), no longer assigned one by one.
  assert.match(patches, /meta\(ParagraphNode, 'BanaStyle'\)/, 'the BANA style patches are in the patches module');
  assert.ok(!/ParagraphNode\.prototype\.getBanaStyle = |meta\(ParagraphNode, 'BanaStyle'\)/.test(ed), 'editor.mjs no longer patches ParagraphNode.getBanaStyle');
  // Nothing imports editor.mjs; the tree is labels / patches -> nodes -> editor.mjs, no cycle.
  for (const [name, src] of [['editor-nodes.mjs', nodes], ['editor-node-patches.mjs', patches], ['labels.mjs', labels]]) {
    assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(src), `${name} never imports editor.mjs`);
  }
  assert.ok(!/^import .*editor-nodes\.mjs/m.test(patches), 'the patches module does not import the nodes module (no cycle)');
  assert.ok(!/^import .*editor-node/m.test(labels), 'labels.mjs imports neither');
  // editor.mjs imports the patches before the nodes (so the patches are applied first, as before) and both before createEditor, whose node list is unchanged.
  const iPatch = ed.indexOf("/web/editor/editor-node-patches.mjs'");
  const iNodes = ed.indexOf("/web/editor/editor-nodes.mjs'");
  const iCreate = ed.indexOf('createEditor({');
  assert.ok(iPatch > 0 && iNodes > iPatch && iCreate > iNodes, 'imports: patches, then nodes, then createEditor');
  assert.match(ed, /nodes: \[HeadingNode, QuoteNode, ListNode, ListItemNode, MathNode, NoteRefNode, LineNumberNode, ImgNoteNode, BrlNode, LinkNode, CiteNode, SixKeyNode, BreakNode, GraphicNode, ImageNode, TableNode, PrintPageNode, SidebarNode, TnPageNode, SymPageNode, TitlePageNode, TpSegmentNode, TpFieldNode\]/, 'the node list given to createEditor is unchanged');
  // The fmt helpers are put on the per-node classes (as before createEditor) by the nodes module, at import time.
  assert.match(nodes, /\[PrintPageNode, TableNode, SidebarNode, ImageNode, GraphicNode\]\.forEach\(installFmt\)/, 'the box, page and table nodes get the fmt helpers');
  assert.match(patches, /\[ParagraphNode, HeadingNode, ListNode, ListItemNode\]\.forEach\(installFmt\)/, 'the paragraph, heading and list nodes get the fmt helpers');
});

// R33 step 23 (docs/editor-split-plan.md section 27; Paul's decision D-R7, 29 Nov 2026): the equation fields - R16a's chunked building, R16b/R16c's pictures, the pending-field
// registry and the MathLive field builder (Plot button, maths-keyboard button, move-out, Escape) - are in web/editor/math-fields.mjs, made by createMathFields({...}).
// editor.mjs keeps the decorator listener and calls startMathBatch / makeMathBuilder / registerPendingMath from its equation branch.
test('the equation fields (R16a/R16b/R16c) and the MathLive field builder are in math-fields.mjs, not editor.mjs', () => {
  const m = read('math-fields.mjs');
  const ed = read('editor.mjs');
  assert.match(m, /^export function createMathFields\(/m, 'the math-fields factory');
  for (const fn of ['mathFieldIn', 'mathTargetFor', 'buildMathIn', 'buildMathEl', 'registerPendingMath', 'pumpMath', 'queueMathPump', 'caretMathBlocks', 'buildMathNearCaret',
    'scheduleMathRevert', 'revertFarMath', 'revertMathToPicture', 'mathPicMarkup', 'mathSpokenName', 'startMathBatch', 'makeMathBuilder']) {
    assert.match(m, new RegExp(`^  function ${fn}\\(`, 'm'), `math-fields.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  for (const v of ['MATH_DEFER_MIN', 'MATH_CHUNK', 'MATH_CHUNK_MS', 'pendingMath', 'visibleMath', 'wokenMath', 'mathMlCache']) {
    assert.ok(new RegExp(`^  const ${v} = `, 'm').test(m), `math-fields.mjs owns ${v}`);
    assert.ok(!new RegExp(`^(const|let) ${v}\\b`, 'm').test(ed), `editor.mjs no longer owns ${v}`);
  }
  assert.match(m, /^  let autoMathPics = false;/m, 'math-fields.mjs owns autoMathPics');
  assert.ok(!/autoMathPics/.test(ed), 'editor.mjs never touches autoMathPics (startMathBatch does)');
  assert.match(m, /^  const mathPics = \(\) =>/m, 'math-fields.mjs owns the picture switch');
  assert.ok(!/\bmathPics\b/.test(ed), 'editor.mjs no longer reads mathPics');
  assert.match(m, /document\.addEventListener\('selectionchange'/, 'the selectionchange driver moved with the region');
  assert.ok(!/buildMathNearCaret|scheduleMathRevert/.test(ed), 'editor.mjs does not call the caret-near build or the revert');
  assert.match(m, /btnKb\.className = 'math-kb-btn'/, 'the keyboard button is built there');
  assert.match(m, /addEventListener\('move-out'/, 'move-out is handled there');
  assert.ok(!/createElement\('math-field'\)|'move-out'/.test(ed), 'editor.mjs builds no math-field and handles no move-out');
  assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(m), 'math-fields.mjs never imports editor.mjs');
  assert.ok(!/^import .*math-fields/m.test(read('editor-nodes.mjs')), 'the nodes module does not import math-fields (no cycle)');
  assert.match(ed, /import \{ createMathFields \} from '\/web\/editor\/math-fields\.mjs'/, 'editor.mjs imports the factory');
  // created before the decorator listener (consts are not hoisted); the listener stays in editor.mjs, and the lookups are destructured from the factory
  const reg = ed.indexOf('editor.registerDecoratorListener(');
  const mk = ed.indexOf('createMathFields({');
  assert.ok(reg > 0 && mk > 0 && mk < reg, 'createMathFields is called before the decorator listener is registered');
  assert.match(ed, /const \{ mathFieldIn, mathTargetFor, buildMathIn, startMathBatch, registerPendingMath, makeMathBuilder \} = createMathFields\(/, 'editor.mjs destructures what it still calls');
  assert.match(ed, /MathLive math-field decorator/, 'the equation branch stays in the listener');
  assert.match(ed, /const deferMath = startMathBatch\(decorators\);/, 'the listener asks for the batch');
  assert.match(ed, /registerPendingMath\(el, el\.__mathMake\(val\), val, deferMath\)/, 'the listener registers the builder');
});

// R33 step 24 (docs/editor-split-plan.md section 28; Paul's decision D-R7, 30 Nov 2026): the last small leftovers of editor.mjs. (1) The graphic code around the card
// (translateDiagramText, graphicsTarget, graphPlotOptions, plotAndInsertGraph, libraryGraphicPanel, insertGraphicDiagram, the drawing tool's host, openLibraryCopy,
// openTactileDrawing, graphicWrapLabel, refreshLibraryCardsIfTargetChanged, and the SVG sanitiser) joins the card in graphic-card.mjs, so pendingGraphicFocus has one owner
// and the card is no longer handed a getter and a setter for it. (2) The print-page card is in print-page-card.mjs. (3) The ListItemNode.prototype patches are in
// editor-node-patches.mjs.
test('the graphic tools are in graphic-card.mjs with the card, the print-page card and the list-item patches are in their own modules, not editor.mjs', () => {
  const g = read('graphic-card.mjs');
  const pp = read('print-page-card.mjs');
  const patches = read('editor-node-patches.mjs');
  const ed = read('editor.mjs');
  for (const fn of ['translateDiagramText', 'graphicsTarget', 'graphPlotOptions', 'plotAndInsertGraph', 'libraryGraphicPanel', 'insertGraphicDiagram', 'openLibraryCopy', 'openTactileDrawing', 'refreshLibraryCardsIfTargetChanged']) {
    assert.match(g, new RegExp(`^  (async )?function ${fn}\\(`, 'm'), `graphic-card.mjs defines ${fn}`);
    assert.ok(!new RegExp(`^\\s*(async )?function ${fn}\\(`, 'm').test(ed), `editor.mjs no longer defines ${fn}`);
  }
  assert.match(g, /^function sanitizeSvgMarkup\(/m, 'graphic-card.mjs holds the SVG sanitiser');
  assert.ok(!/function sanitizeSvgMarkup|function svgScopeCss|SVG_CSS_PROPS/.test(ed), 'editor.mjs no longer holds the SVG sanitiser');
  assert.match(g, /^  const graphicWrapLabel = /m, 'graphic-card.mjs defines graphicWrapLabel');
  assert.ok(!/^const graphicWrapLabel\b/m.test(ed), 'editor.mjs no longer defines graphicWrapLabel');
  assert.match(g, /^  let pendingGraphicFocus = null;/m, 'graphic-card.mjs owns pendingGraphicFocus');
  assert.ok(!/pendingGraphicFocus/.test(ed.replace(/\/\/.*$/gm, '')), 'editor.mjs never touches pendingGraphicFocus (no getter or setter)');
  assert.ok(!/getPendingGraphicFocus|setPendingGraphicFocus/.test(g.replace(/\/\/.*$/gm, '')), 'the card is not handed a getter or setter');
  assert.match(g, /^  const tactileDrawHost = \{/m, 'the drawing tool\'s host moved too');
  assert.ok(!/tactileDrawHost/.test(ed), 'editor.mjs no longer has the drawing tool\'s host');
  // the window hooks and the drawing tool's entries stay in editor.mjs, at their old lines
  for (const hook of ['window.insertGraphicDiagram = insertGraphicDiagram;', 'window.openLibraryCopy = openLibraryCopy;', 'window.openTactileDrawing = openTactileDrawing;', 'window.plotAndInsertGraph = plotAndInsertGraph;']) {
    assert.ok(ed.includes(hook), `editor.mjs keeps ${hook}`);
  }
  assert.match(ed, /installTactileDrawEntries\(\(\) => openTactileDrawing\(\)\)/, 'the drawing tool entries are still installed from editor.mjs');
  // the print-page card
  assert.match(pp, /^export function createPrintPageCard\(/m, 'the print-page card factory');
  assert.match(pp, /function mountPrintPageCard\(/, 'print-page-card.mjs defines mountPrintPageCard');
  assert.match(pp, /className = 'page-badge'/, 'the page badge is built there');
  assert.ok(!/className = 'page-badge'|'page-num-input'|'page-del-btn'|'page-fmt-btn'/.test(ed), 'editor.mjs builds no page badge, page-number input or page buttons');
  assert.match(ed, /import \{ createPrintPageCard \} from '\/web\/editor\/print-page-card\.mjs'/, 'editor.mjs imports the print-page card factory');
  const reg = ed.indexOf('editor.registerDecoratorListener(');
  for (const call of ['createGraphicCard({', 'createPrintPageCard({']) {
    const i = ed.indexOf(call);
    assert.ok(i > 0 && i < reg, `${call} is created before the decorator listener is registered`);
  }
  assert.match(ed, /mountPrintPageCard\(key, val, el\)/, 'the listener calls the print-page card');
  // the ListItemNode.prototype patches
  assert.match(patches, /^const origItemInsertNewAfter = ListItemNode\.prototype\.insertNewAfter;/m, 'the Enter-in-a-list-item patch is in the patches module');
  assert.match(patches, /^function keepGroupFmtOnRemove\(/m, 'keepGroupFmtOnRemove is in the patches module');
  assert.match(patches, /for \(const method of \['remove', 'replace'\]\)/, 'the remove/replace wrappers are in the patches module');
  assert.ok(!/ListItemNode\.prototype|keepGroupFmtOnRemove/.test(ed.replace(/\/\/.*$/gm, '')), 'editor.mjs patches nothing on ListItemNode.prototype');
  for (const [name, src] of [['graphic-card.mjs', g], ['print-page-card.mjs', pp], ['editor-node-patches.mjs', patches]]) {
    assert.ok(!/from '\/web\/editor\/editor\.mjs'|from '\.\/editor\.mjs'/.test(src), `${name} never imports editor.mjs`);
  }
  // the heading above the slash command table says what the code under it is now
  assert.ok(!/Slash command popover menu for keyboard & screen reader accessibility/.test(ed), 'the old heading of the moved popover is gone');
});
