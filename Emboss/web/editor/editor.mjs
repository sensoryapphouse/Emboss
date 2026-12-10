// Emboss editor: Lexical (vanilla core) → Emboss block model → live braille.
// Reuses the gold-validated engine (/format + /engine). Adds inline MathLive
// equations, a "* * *" document break, a Table-of-Contents toggle, real UEB
// typeform emphasis, a braille-cell preview, and ARIA-toolbar a11y.
// First, so it records any error from the moment the page starts (A89 step 2, Report a problem).
import { openProblemDialog, recordProblem, problemCount, problemLog } from '/web/problem-report.mjs';
import { initContractionsUI, refreshContractionsLine } from '/web/contractions-ui.mjs';   // relaxed braille (A91; Paul, 2 Nov 2026: part of the template): the Contractions line in Settings; no ?relaxed= switch since Paul, 19 Nov 2026
import {
  createEditor, $getRoot, $getSelection, $isRangeSelection,
  ParagraphNode, $createParagraphNode, $createTextNode, FORMAT_TEXT_COMMAND,
  DecoratorNode, ElementNode, $insertNodes, $getNodeByKey, $insertNodeToNearestRoot,
  registerRichText, HeadingNode, QuoteNode, $createHeadingNode, $isHeadingNode,
  ListNode, ListItemNode, INSERT_UNORDERED_LIST_COMMAND, INSERT_ORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND, registerList, $isListNode, $createListNode, $createListItemNode,
  $setBlocksType, TextNode, KEY_BACKSPACE_COMMAND, KEY_DELETE_COMMAND, COMMAND_PRIORITY_HIGH,
  $setSelection, $createNodeSelection, $isNodeSelection,
  PASTE_COMMAND, $insertDataTransferForRichText, $createLineBreakNode,
} from './vendor-lexical.mjs';

const $isElementNode = (n) => typeof n?.getChildren === 'function';
const $isQuoteNode = (n) => n instanceof QuoteNode;
import { formatDocument, formatVolumes, tableLayout, suggestTranscriberNotes, titlePageFieldsFrom } from '/format/document.mjs';
import { formatStyleInspectorBadge, STYLE_DEFINITIONS, getStyleMargins } from '/format/styles.mjs';
import { exportToNimasXml, synthesizeOrderedMarker } from '/input/nimas-export.mjs';
import { docOptionFields, TRANSCRIBER_STYLES, EVERYDAY_STYLES, titlePageTemplateSegments, refreshTitlePageValues, titlePageStructureSig, TP_FIELD_LABELS, tpInsertableFields, tpFieldCurrentValue } from '/format/field-registry.mjs';
import { titlePagePrintHtml } from '/format/titlepage-print.mjs';   // K29 Stage 1d: "Print title page…" — see that module's own header comment
import { buildNimasPackage } from '/input/nimas-package.mjs';
import { checkPackagePaths } from '/input/nimas-package.mjs';   // (a separate line: tests/nimas_package_export.test.mjs matches the line above)
import { cellToMarkup, cellSegments } from '/format/cell-markup.mjs';
import { makeZip } from '/web/zip.mjs';
import { exportToDocxBlob } from '/web/docx-export.mjs';
import { exportToText, exportToMarkdown, exportToHtml, bytesToBase64 } from '/web/export-formats.mjs';   // S5d: the alternative saves (txt, md, html), one traversal of the model
import { buildSpokenItems, speechAvailable } from '/web/tts.mjs';   // (Reader, sliceItemsFrom: read-aloud.mjs, R33 step 6)
import * as louis from '/engine/louis-browser.mjs';
import { proofread } from '/web/proofread.mjs';   // roundTrip, blockEntries, segmentsBraille and issueWordSkipped went with the proofread badge (R33 step 9)
import { parseFile } from '/input/parse.mjs';
import { BRF64 } from '/engine/brf-ascii.mjs';
import { createGraphDialog } from '/web/editor/graph-dialog.mjs';   // R33 step 1: the Graph dialog (web/editor/graph-dialog.mjs)
import { createPrintPages } from '/web/editor/print-pages.mjs';   // R33 step 1: Print title page / Print graphic pages (web/editor/print-pages.mjs)
import { createBoxRemove } from '/web/editor/box-remove.mjs';   // R33 step 3: Remove box (K9) and the auto-remove of an emptied box (web/editor/box-remove.mjs)
import { createTnSuggest } from '/web/editor/tn-suggest.mjs';   // R33 step 1: the Suggested notes dialog (web/editor/tn-suggest.mjs)
import { createReadingVoice } from '/web/editor/reading-voice.mjs';   // R33 step 2: reading voice and speed (web/editor/reading-voice.mjs)
import { createToolbarFit } from '/web/editor/toolbar-fit.mjs';   // R33 step 2: ARIA toolbar and responsive toolbar fit (web/editor/toolbar-fit.mjs)
import { createBrailleTabs } from '/web/editor/braille-tabs.mjs';   // R33 step 4: the Braille View / Monarch / DotPad tabs and emulator previews (web/editor/braille-tabs.mjs)
import { createTocPreview } from '/web/editor/toc-preview.mjs';   // R33 step 2: the Table of Contents preview (web/editor/toc-preview.mjs)
import { createNotices } from '/web/editor/notices.mjs';   // R33 step 2: parse-warning banner and symbols notice (web/editor/notices.mjs)
import * as maths from '/engine/maths.mjs';
import { mathCatSpeech } from '/web/editor/math-speech.mjs';   // F12-5: equation speech through MathCAT
import { loadSettings, saveSettings, MODE_GEOMETRY, MADE_FOR_PAGE, EMBOSSER_PRESETS, PAGE_SIZE_PRESETS, fillPageSizeSelect, graphicsOn, setGraphics, isGraphicsKey, isPhoneScreen, PHONE_EDITOR_ANYWAY_KEY, markStayInQuick, hardwareEnabled, keepNumbersInRange, relaxedProfileKey } from '/web/settings.mjs';
keepNumbersInRange(document.getElementById('settingsDialog'));   // Settings only: dialogs that check their own numbers say why (Braille formatting)
import { languageOfCode, brailleLanguageName } from '/web/braille-table.mjs';
// R34 (Paul's review of 11 Nov 2026): writing to embossers and live displays is put aside (P-HW), so the embosser spooler (format/spooler.mjs) and the display
// connection module (format/tactile-display-connect.mjs) are not part of start-up. They are imported - once, at start - only where a test switches the hardware
// on (hardwareEnabled); `spooler` is then the spooler module (null otherwise) and `onHardware(fn)` runs fn when both are loaded (never, with the hardware off).
// The Monarch / DotPad EMULATORS need only format/tactile-display.mjs (imported below), never these.
let spooler = null;
const hardwareReady = hardwareEnabled()
  ? Promise.all([import('/format/spooler.mjs'), import('/format/tactile-display-connect.mjs')]).then(([sp]) => { spooler = sp; })
  : null;
const onHardware = (fn) => { if (hardwareReady) hardwareReady.then(fn).catch((e) => console.warn('Hardware modules failed to load:', e)); };
import { createGraphicBlock } from '/format/tactile-svg.mjs';
import { plotTactileFunction, isPlottableEquation } from '/format/math-plotter.mjs';
import { exportToPef } from '/format/pef.mjs';
import { exportToEbraille, ebrailleWarningText } from '/format/ebraille.mjs';
import { tactileDisplay, charToDotMask } from '/format/tactile-display.mjs';
import { graphicsGrid } from '/format/devices.mjs';
import { openTactileSymbolBrowser } from '/web/tactile-browser.mjs';
import { CODES } from '/Translate/braille-codes.mjs';
import { readHandoff, confirmHandoff, setHandoffDoc, newHandoffId, handoffHash, brailleKey, brailleFlags } from '/web/handoff-db.mjs';
import { tOr } from '/web/editor/labels.mjs';   // R33 step 22: tOr (a translated label or its English fallback) moved to web/editor/labels.mjs
import { initI18n, t, setLocale, getLocale, getLocaleInfo, getSupportedLocales, getOrderedLocales, translateDOM, registerLocale } from '/web/i18n.mjs';
import { watchOfflineReady } from '/web/offline-ready.mjs';
import { getBuildInfo } from '/web/build-info.mjs';
import { iconSvg, iconEl } from '/web/icons.mjs';   // Iconoir line icons; also adds the page's icon symbols (feedback 30 Sep, item 18)
import { mountSettingsDialog, wireThemeControl, bindTemplateUi, syncMadeForControls, applyMadeForSize, deviceOf, bindAcronymsBox } from '/web/settings-panes.mjs';
import { graphicsTargetOf, graphicsModels, embosserForMadeFor, getDevice, targetFlags } from '/format/devices.mjs';   // R1/R2: the one list of output devices and the one graphics target
import { templateForSave, settingsPatch, docPatch, producerPatch, cleanProducer } from '/web/templates.mjs';
import { initAutosave, checkForRecovery, clearSnapshot as clearAutosaveSnapshot, forceAutosaveTick, noteChange as noteAutosaveChange } from '/web/editor/autosave.mjs';
// R33 step 5a: the shared state (live bindings; assigned only through the setters). The LAST import on purpose: every other module is
// evaluated before it reads the stored settings, as when the settings were read on this file's old line 119.
import { settings, setSettings, transcriberTools, setTranscriberTools,
  lastBrf, lastModel, lastFormatOpts, lastTrace, lastWarnings, lastPageLineStarts,
  loadedDocInfo, replaceLoadedDocInfo, contentChangedSinceClean, setContentChangedSinceClean, docInfoChangedSinceClean, setDocInfoChangedSinceClean,
  lastSavedStateSignature, setLastSavedStateSignature, lastSavedEditorState, setLastSavedEditorState, cardEditPending, setCardEditPending } from '/web/editor/editor-state.mjs';
// R33 step 6: Read aloud and Proofread braille aloud (web/editor/read-aloud.mjs). After the state import so the state is first read at the same point in start-up as before.
import { createReadAloud } from '/web/editor/read-aloud.mjs';
// R33 step 7: six-key (Perkins) braille input (web/editor/sixkey-input.mjs). Right after the read-aloud import, in the same position as before in start-up.
import { createSixKeyInput } from '/web/editor/sixkey-input.mjs';
// R33 step 8: document dirty tracking (web/editor/dirty-tracking.mjs). After the state import, as its state is read from there.
import { createBuildModel, convertLatexCached, SCRIPT_STYLE, hasScript, mergeListItemBlocks } from '/web/editor/build-model.mjs';   // R33 step 14: the Lexical document -> block model conversion (web/editor/build-model.mjs)
import { createImportFile, scriptMarked, getBlockBanaStyle } from '/web/editor/import-file.mjs';
import { createGoToPage } from '/web/editor/go-to-page.mjs';
import { createComments } from '/web/editor/comments.mjs';   // X7: proofreader comments (Paul, 5 Dec 2026)
import { createFindReplace } from '/web/editor/find-replace.mjs';   // X3: Ctrl/Cmd+F, find and replace, by style too   // X4: Ctrl/Cmd+G, go to a braille page, a print page or a volume   // R33 step 16: importing a document - importFile(), modelToLexical() (web/editor/import-file.mjs)
import { createAskText } from '/web/editor/ask-text.mjs';   // R33 step 17: the one-line text dialog askText (web/editor/ask-text.mjs)
import { createTranscriberTools } from '/web/editor/transcriber-tools.mjs';   // R33 step 17: the Transcriber tools code (web/editor/transcriber-tools.mjs)
import { createBrailleFmtDialog } from '/web/editor/braille-fmt-dialog.mjs';   // R33 step 17: the per-block "Braille formatting…" dialog (web/editor/braille-fmt-dialog.mjs)
import { createInsertLayoutMenus } from '/web/editor/insert-layout-menus.mjs';   // R33 step 18: the Insert dropdown, its Graphic submenu, the Layout menu and "close every dropdown" (web/editor/insert-layout-menus.mjs)
import { createEmphasisToolbar } from '/web/editor/emphasis-toolbar.mjs';   // R33 step 19: the emphasis toolbar - Bold, Italic, Underline, Strikethrough, the script typeform (web/editor/emphasis-toolbar.mjs)
import { createListItemCommands } from '/web/editor/list-item-commands.mjs';   // R33 step 19: Indent, Outdent and Continue Item (web/editor/list-item-commands.mjs)
import { createStyleMenu } from '/web/editor/style-menu.mjs';   // R33 step 20: the paragraph-style menu - #btnStyleMenu and #styleDropdown (web/editor/style-menu.mjs)
import { createBlockStyleToolbar } from '/web/editor/block-style-toolbar.mjs';   // R33 step 20: applyBlockStyle and the Blocked-paragraph and Directions buttons (web/editor/block-style-toolbar.mjs)
import { createGraphicCard } from '/web/editor/graphic-card.mjs';   // R33 step 21: the graphic card (web/editor/graphic-card.mjs)
import { createMathFields } from '/web/editor/math-fields.mjs';   // R33 step 23: the equation fields and the MathLive field builder (web/editor/math-fields.mjs)
import { createPictureCard } from '/web/editor/picture-card.mjs';   // R33 step 21: the picture card (web/editor/picture-card.mjs)
import { createPrintPageCard } from '/web/editor/print-page-card.mjs';   // R33 step 24: the print-page card (web/editor/print-page-card.mjs)
import { $isTextNode, $isListItemNode, $isLineBreakNode, FMT_HEADING_KEYS, FMT_CODE_KEYS, FMT_LIST_KEYS, FMT_ITEM_KEYS, FMT_PARA_KEYS, FMT_NOTE_KEYS, FMT_PAGENUM_KEYS, FMT_TABLE_KEYS, FMT_PBB_KEYS, fmtOf, NO_MARKER, LIST_DEFAULT_GLYPHS, LIST_ENUMS, defaultEnumForLevel, listGroups, planListMarkers, isItemContLi, listItemsForPlan, fmtToBlock, fmtFromBlock, $createBanaParagraphNode } from '/web/editor/editor-node-patches.mjs';   // R33 step 22: the prototype patches on Lexical's own nodes, the fmt helpers and the list-marker plan (web/editor/editor-node-patches.mjs); imported before the nodes, so applied first
import { NoteRefNode, ImgNoteNode, BrlNode, LineNumberNode, LinkNode, CiteNode, SixKeyNode, MathNode, BreakNode, PrintPageNode, GraphicNode, ImageNode, TableNode, SidebarNode, TnPageNode, SymPageNode, TpFieldNode, TpSegmentNode, TitlePageNode,
  $createNoteRefNode, $isNoteRefNode, $createImgNoteNode, $isImgNoteNode, $createBrlNode, $isBrlNode, $createLineNumberNode, $isLineNumberNode, $createLinkNode, $isLinkNode, $createCiteNode, $isCiteNode, $createSixKeyNode, $isSixKeyNode,
  UNEDITABLE_MATH_LATEX, $createMathNode, $isMathNode, $createBreakNode, $isBreakNode, $createPrintPageNode, $isPrintPageNode, $createGraphicNode, $isGraphicNode, $createImageNode, $isImageNode, $createTableNode, $isTableNode,
  $createSidebarNode, $isSidebarNode, $createTnPageNode, $isTnPageNode, $createSymPageNode, $isSymPageNode, $symNodeEntries, $fillSymPage, symDerivedEntries, TP_FIELD_EMPTY, $createTpFieldNode, $isTpFieldNode, $isTpSegmentNode,
  $createTitlePageNode, $isTitlePageNode, $fillTitlePage, $titlePageSegments } from '/web/editor/editor-nodes.mjs';   // R33 step 22: the 19 node classes and their $createX / $isX helpers (web/editor/editor-nodes.mjs); createEditor's node list is unchanged
import { createTableWidget } from '/web/editor/table-widget.mjs';   // R33 step 21: the table widget and the table-cell widget (web/editor/table-widget.mjs)
export { getBlockBanaStyle };   // exported from here as before (it moved to import-file.mjs)
import { createRender } from '/web/editor/render.mjs';   // R33 step 15: the live braille render - render(), scheduleRender(), the braille code in force, the output-currency checks (web/editor/render.mjs)
import { createWordLinking } from '/web/editor/word-linking.mjs';   // R33 step 13: word / cell-level print <-> braille linking, the explanation bar's rule explanation and typing hold, the caret sync (web/editor/word-linking.mjs)
import { createBlockLinking } from '/web/editor/block-linking.mjs';   // R33 step 10: block-level print <-> braille linking and synchronized scrolling (web/editor/block-linking.mjs)
import { createDirtyTracking, hashString } from '/web/editor/dirty-tracking.mjs';
import { createSlashMenu } from '/web/editor/slash-menu.mjs';   // R33 step 11: the slash menu's popover machinery (web/editor/slash-menu.mjs); the command table stays here
// R33 step 12: the Settings dialog's wiring and the Book details dialog (web/editor/settings-ui.mjs, web/editor/book-details.mjs).
import { createSettingsUi } from '/web/editor/settings-ui.mjs';
import { createBookDetails } from '/web/editor/book-details.mjs';
// R33 step 9: the proofread badge and the transcription warnings (web/editor/proof-warnings.mjs).
import { createProofWarnings } from '/web/editor/proof-warnings.mjs';

// The Settings dialog is made from the one source Quick Mode uses too (web/settings-panes.mjs; feedback 17 Oct 2026, item 9a), before anything below looks for its controls.
mountSettingsDialog(document.getElementById('settingsDialog'), { page: 'editor' });
wireThemeControl(document.getElementById('set-theme'));   // Appearance (Paul, 18 Nov 2026)

if (typeof window !== 'undefined') {
  window.parseFile = parseFile;
  window.exportToNimasXml = exportToNimasXml;
  window.exportCurrentDocumentXml = () => {
    let currentDocModel = null;
    editor.getEditorState().read(() => { currentDocModel = mergeListItemBlocks(buildModel()); });
    const doc = currentDocModel || lastModel || { title: 'Document', blocks: [] };
    return exportToNimasXml(doc, { title: doc.title || 'Document', mode: settings.mode, template: templateRecord() });   // UK-9: an auto title page's saved wording follows the current format mode
  };
  window.importFile = (...a) => importFile(...a);   // (import-file.mjs, created later in the file: R33 step 16; the real function is set again where it is created)
  window.showRuleInfo = (...a) => showRuleInfo(...a);   // (word-linking.mjs, created later in the file: R33 step 13)
  window.indentCurrentItem = (...a) => indentCurrentItem(...a);   // (list-item-commands.mjs, created later in the file: R33 step 19)
  window.outdentCurrentItem = (...a) => outdentCurrentItem(...a);
  // Test hooks (Emboss/tests/test-autosave.mjs): force an immediate autosave write instead of
  // waiting for the real 30s interval, and check/clear the stored snapshot directly.
  window.__forceAutosaveTick = forceAutosaveTick;
  window.__clearAutosaveSnapshot = clearAutosaveSnapshot;
}

// R33 step 5a (14 Nov 2026): `settings` and `transcriberTools` live in web/editor/editor-state.mjs (which also adopts the old reader profiles
// before the settings are first read). They are imported above as live bindings: read them as before, change them with setSettings() / setTranscriberTools().
// X1 (Templates; Paul, 1 Nov 2026, decision 3): a saved document records the template it was made under (its name and the settings in force) in its head;
// reopening it applies them (applyOpenedTemplate, below). Never lets a failure here stop a save.
const templateRecord = () => { try { return templateForSave(settings); } catch (e) { console.warn('the template could not be recorded:', e); return null; } };
// "Transcriber tools" (settings.transcriberTools, off by default): see applyTranscriberTools. Declared here, before any
// code that may ask for it (toolbar-button updates run from editor update listeners).
// One Emboss (Paul, 4 Nov 2026, EMBOSS-TASKS section P): no beta lock. Everyone starts with Transcriber tools off and turns them on in Settings > User Interface
// (a ?tools=1 link turns them on too; settings.mjs).
// (`transcriberTools` itself is declared in editor-state.mjs.)
function transcriberToolsOn() { return transcriberTools; }
// The caret's last known place in the editor. Declared up here (not with the other caret state further down) because the
// Transcriber tools setup runs at load and asks the remove-box check where the caret is (it read this variable before
// its `let` ran — a temporal-dead-zone ReferenceError, caught and logged).
let lastActiveEditorSelection = null;
const $id = (id) => document.getElementById(id);

// R33 step 4: created here, before any code that does `typeof drawMonarchEmulator` (render, linking), so those checks never meet a dead zone.
// Every dependency is a getter or a hoisted function declaration, so none is read before it exists.
const { drawMonarchEmulator, drawDotPadEmulator, switchBrailleTab, updateBrailleTabsVisibility: updateBrailleTabsVisibilityImpl, getCurrentBrailleTab, toggleDotpadInvert } = createBrailleTabs({
  getSettings: () => settings, getLastTrace: () => lastTrace, getActiveWordHighlight: () => getActiveWordHighlight(),   // (word-linking.mjs, created later: R33 step 13)
  getActiveCaretLine: () => getActiveCaretLine(), getActiveCaretCol: () => getActiveCaretCol(), getLastLinkedBlock: () => getLastLinkedBlock(),
  markProgrammaticScroll: () => markProgrammaticScroll(),   // (block-linking.mjs, created later: R33 step 10)
  cancelScrollSync: () => cancelScrollSync(), syncBrailleToEditor: () => syncBrailleToEditor(), hardwareEnabled, t,
});
export const updateBrailleTabsVisibility = updateBrailleTabsVisibilityImpl;
// Scroll one pane to an element WITHOUT scrolling the page round it (feedback 17 Oct 2026, item 6). element.scrollIntoView() also scrolls every
// scrollable ancestor — <main> is overflow:hidden but can still be scrolled by a script — so a click on a Table of Contents link (block:'center')
// pushed the whole interface up and left a band of white under the explanation bar. This moves `container` only.
function scrollWithin(container, el, { block = 'center', behavior = 'auto' } = {}) {
  if (!container || !el) return;
  const c = container.getBoundingClientRect(), r = el.getBoundingClientRect();
  let delta = 0;
  if (block === 'center') delta = (r.top + r.height / 2) - (c.top + c.height / 2);
  else if (r.top < c.top) delta = r.top - c.top;
  else if (r.bottom > c.bottom) delta = r.bottom - c.bottom;
  if (Math.abs(delta) < 1) return;
  const top = Math.max(0, container.scrollTop + delta);
  if (behavior === 'smooth' && typeof container.scrollTo === 'function') container.scrollTo({ top, behavior }); else container.scrollTop = top;
}
// Nothing but the two panes scrolls: if anything else is moved (an equation scrolling itself into view, a browser scrolling the caret), put it back.
for (const holder of [document.querySelector('main'), document.body, document.documentElement]) {
  if (holder) holder.addEventListener('scroll', () => { if (holder.scrollTop || holder.scrollLeft) { holder.scrollTop = 0; holder.scrollLeft = 0; } }, { passive: true });
}

// ---- One style registry for the style dropdown AND the slash menu (G1) ----
// Every block style the editor can apply is listed here once. The dropdown (#blockStyle,
// built by buildBlockStyleSelect) and the slash menu (SLASH_COMMANDS, below) are both made
// from this list, so they always offer the same styles. `slash` is the slash id (what the
// user types after "/"), `slashKey` the i18n key stem if it differs, `slashAction` an
// override for styles whose slash command inserts rather than converts. full/short/mini
// are the dropdown label at wide / compact / ultra-compact toolbar widths.
//
// "Computer code" (import fix list #40, 1 Oct 2026) is a paragraph style like Blockquote: the paragraph keeps its spaces and
// line breaks (a line break is a line of the code), paraBlock() turns it into a `{ type: 'code', text }` block (the formatter's
// grade-1 passage, BANA 19 / UEB technical 17) and the save writes <p class="bana-code"> with <br/>. See paraBlock, appendBlock and the Enter rule (ParagraphNode.insertNewAfter).
const BLOCK_STYLES = [
  { value: 'p', slash: 'p', icon: 'i:text', title: 'Paragraph (Body)',
    keywords: ['p', 'para', 'paragraph', 'body', 'text', 'standard'],
    full: () => tOr('styles.body', 'Body Text'), short: () => tOr('app.styles.short_text', 'Text'), mini: () => '' },
  { value: 'h1', slash: 'h1', icon: 'H1', title: 'Heading 1',
    keywords: ['h1', 'heading 1', 'title', 'centered', 'major'],
    full: () => tOr('styles.h1', 'H1 Heading'), short: () => 'H1', mini: () => 'H1' },
  { value: 'h2', slash: 'h2', icon: 'H2', title: 'Heading 2',
    keywords: ['h2', 'heading 2', 'section', 'subheading'],
    full: () => tOr('styles.h2', 'H2 Subheading'), short: () => 'H2', mini: () => 'H2' },
  { value: 'h3', slash: 'h3', icon: 'H3', title: 'Heading 3',
    keywords: ['h3', 'heading 3', 'sub', 'subsection', 'minor'],
    full: () => tOr('styles.h3', 'H3 Sub-subheading'), short: () => 'H3', mini: () => 'H3' },
  { value: 'bullet', slash: 'ul', icon: 'i:list', title: 'Bulleted List',
    keywords: ['ul', 'bullet', 'bullets', 'list', 'unordered'],
    full: () => tOr('styles.bullet_list', 'Bullet List'), short: () => tOr('app.styles.short_list', 'List'), mini: () => '' },
  { value: 'number', slash: 'ol', icon: '1.', title: 'Numbered List',
    keywords: ['ol', 'number', 'numbered', 'list', 'ordered'],
    full: () => `1. ${tOr('styles.number_list', 'Numbered List')}`, short: () => `1. ${tOr('app.styles.short_list', 'List')}`, mini: () => '1.' },
  { value: 'plain', slash: 'plain', icon: 'i:align-left', title: 'Plain List',
    keywords: ['plain', 'pl', 'list', 'unmarked', 'simple', 'no bullets'],
    full: () => tOr('app.style_names.plain', 'Plain List'), short: () => tOr('app.styles.short_plain', 'Plain'), mini: () => tOr('app.styles.mini_plain', 'Pl') },
  { value: 'index', slash: 'index', icon: 'i:page-search', title: 'Index Entry',
    keywords: ['index', 'entry', 'subentry', 'alphabetic', 'reference', 'skill', 'skills'],
    full: () => `${tOr('app.styles.index', 'Index Entry')}`, short: () => tOr('app.styles.short_index', 'Index'), mini: () => tOr('app.styles.mini_index', 'Idx') },
  { value: 'toc', slash: 'toc', icon: 'i:list', title: 'TOC Entry',
    keywords: ['toc', 'table of contents', 'contents', 'dot leaders', 'leader'],
    full: () => `${tOr('styles.toc_entry', 'TOC Entry')}`, short: () => tOr('app.styles.short_toc', 'TOC'), mini: () => tOr('app.styles.short_toc', 'TOC') },
  { value: 'dialogue', slash: 'dialogue', icon: 'i:chat-lines', title: 'Play Dialogue',
    keywords: ['dialogue', 'play', 'drama', 'speaker', 'character', 'line', 'script', 'speech'],
    full: () => `${tOr('styles.dialogue', 'Play Dialogue')}`, short: () => tOr('app.styles.short_play', 'Play'), mini: () => tOr('app.styles.short_play', 'Play') },
  { value: 'stage', slash: 'stage', icon: 'i:movie', title: 'Stage Direction',
    keywords: ['stage', 'direction', 'play', 'drama', 'setting', 'action', 'parenthetical'],
    full: () => `${tOr('styles.stage', 'Stage Direction')}`, short: () => tOr('app.styles.short_stage', 'Stage'), mini: () => tOr('app.styles.short_stage', 'Stage') },
  { value: 'poem', slash: 'poem', icon: 'i:journal-page', title: 'Poetry / Verse',
    keywords: ['poem', 'poetry', 'verse', 'stanza', 'rhyme', 'lines', 'lyric'],
    full: () => `${tOr('styles.poem', 'Poetry / Verse')}`, short: () => tOr('app.styles.short_poem', 'Poem'), mini: () => tOr('app.styles.short_poem', 'Poem') },
  { value: 'exercise', slash: 'exercise', icon: 'i:help-circle', title: 'Exercise Question',
    keywords: ['exercise', 'question', 'problem', 'homework', 'task', 'exam', 'quiz', 'subquestion'],
    full: () => `${tOr('styles.exercise', 'Exercise Question')}`, short: () => tOr('app.styles.short_exercise', 'Exercise'), mini: () => tOr('app.styles.mini_exercise', 'Ex') },
  // A caption and an attribution are two different DTBook elements (<caption>, <byline>).
  // There is only ONE attribution style — no separate "Byline" style (G1, 16 Sep).
  { value: 'caption', slash: 'caption', slashKey: 'figcaption', icon: 'i:chat-bubble-empty', title: 'Caption',
    keywords: ['caption', 'photo', 'figure', 'image', 'label'],
    full: () => `${tOr('app.styles.caption', 'Caption')}`, short: () => tOr('app.styles.short_caption', 'Caption'), mini: () => tOr('app.styles.mini_caption', 'Cap') },
  { value: 'attribution', slash: 'attribution', icon: 'i:edit-pencil', title: 'Attribution',
    keywords: ['attribution', 'byline', 'author', 'source', 'credit'],
    full: () => `${tOr('app.styles.attribution', 'Attribution')}`, short: () => tOr('app.styles.short_attribution', 'Attrib'), mini: () => tOr('app.styles.mini_attribution', 'Attr') },
  { value: 'footnote', slash: 'footnote', icon: 'i:notes', title: 'Footnote',
    keywords: ['footnote', 'note', 'reference', 'citation', 'annotation', 'fn'],
    full: () => `${tOr('styles.footnote', 'Footnote')}`, short: () => tOr('app.styles.short_footnote', 'Footnote'), mini: () => tOr('app.styles.mini_footnote', 'Fn') },
  { value: 'note', slash: 'note', icon: 'i:info-circle', title: "Transcriber's Note",
    keywords: ['note', 'transcriber', 'transcriber note', 'tn', 'prodnote', 'comment', 'remark'],
    full: () => `${tOr('styles.note', "Transcriber's Note")}`, short: () => tOr('app.styles.short_note', 'Note'), mini: () => tOr('app.styles.mini_note', 'TN') },
  { value: 'sidebar', slash: 'sidebar', icon: 'i:box-iso', title: 'Sidebar Box',
    keywords: ['sidebar', 'box', 'callout', 'panel', 'aside'], slashAction: () => insertSidebar(),
    full: () => `${tOr('app.styles.sidebar', 'Sidebar Box')}`, short: () => tOr('app.styles.short_sidebar', 'Sidebar'), mini: () => tOr('app.styles.mini_sidebar', 'Box') },
  { value: 'titlepage', slash: 'titlepage', icon: 'i:open-book', title: 'Title Page',
    keywords: ['title', 'titlepage', 'title page', 'cover', 'front matter'], slashAction: () => insertTitlePage(),
    full: () => `${tOr('app.styles.titlepage', 'Title Page')}`, short: () => tOr('app.styles.short_titlepage', 'Title Page'), mini: () => tOr('app.styles.mini_titlepage', 'TP') },
  { value: 'tnpage', slash: 'tnpage', icon: 'i:multiple-pages-empty', title: "Transcriber's Notes Page",
    keywords: ['transcriber', 'notes', 'tn', 'tnpage', 'page', 'front matter', 'notes page'], slashAction: () => insertTnPage(),
    full: () => `${tOr('app.styles.tnpage', "Transcriber's Notes Page")}`, short: () => tOr('app.styles.short_tnpage', 'TN Page'), mini: () => tOr('app.styles.mini_tnpage', 'TNP') },
  // UK-8 (28 Sep): "UKAAF has no Special Symbols page... the style/slash/insert UI doesn't offer it in
  // UKAAF mode" — `when` keeps it out of the dropdown/slash menu while settings.mode isn't 'bana' (a
  // UKAAF document that already has one still shows/keeps it: the "current block's own style" exception
  // in syncStyleOptionVisibility, and the page itself is untouched either way).
  { value: 'sympage', slash: 'sympage', icon: 'i:hashtag', title: 'Special Symbols Page',
    keywords: ['special', 'symbols', 'symbol', 'sympage', 'page', 'front matter', 'dot locator', 'bullets'], slashAction: () => insertSymPage(), when: () => settings.mode === 'bana',
    full: () => `${tOr('app.styles.sympage', 'Special Symbols Page')}`, short: () => tOr('app.styles.short_sympage', 'Symbols Page'), mini: () => tOr('app.styles.mini_sympage', 'SSP') },
  { value: 'table-spatial', slash: 'table', icon: 'i:table', title: 'Spatial Braille Table',
    keywords: ['table', 'grid', 'column', 'row', 'spatial', 'data'], slashAction: () => insertTable(3, 3, 'spatial'),
    full: () => `${tOr('app.styles.table_spatial', 'Table (Spatial)')}`, short: () => tOr('app.styles.short_table', 'Table'), mini: () => tOr('app.styles.mini_table', 'Tbl') },
  { value: 'table-listed', slash: 'listedtable', icon: 'i:table-rows', title: 'Listed Table',
    keywords: ['listedtable', 'table', 'listed', 'linear'], slashAction: () => insertTable(3, 3, 'listed'),
    full: () => `${tOr('app.styles.table_listed', 'Table (Listed)')}`, short: () => tOr('app.styles.short_table_listed', 'Tbl-List'), mini: () => tOr('app.styles.mini_table_listed', 'List') },
  // Paul, 4 Dec 2026 (WL6 decision 3): "Displayed Text" - the transcribers' term (BANA 9, displayed material), and the old "(3-1)" was wrong
  // (it brailles 3-3 in BANA, 7-5 in UKAAF); "quote" and "blockquote" still find it.
  { value: 'quote', slash: 'quote', icon: 'i:quote', title: 'Displayed Text',
    keywords: ['quote', 'blockquote', 'quotation', 'displayed', 'display', 'citation', 'excerpt', 'indent'],
    full: () => tOr('styles.quote', 'Displayed Text'), short: () => tOr('app.styles.short_quote', 'Quote'), mini: () => tOr('app.styles.mini_quote', 'Quote') },
  // A print structure (like Blockquote), not a transcriber judgement: in the same audience group as Blockquote (not an everyday
  // style, so offered with Transcriber tools on; a code block that is already in the document always shows its style).
  { value: 'code', slash: 'code', icon: 'i:code', title: 'Computer Code',
    keywords: ['code', 'computer', 'program', 'source', 'listing', 'preformatted', 'pre', 'monospace', 'script'],
    full: () => tOr('styles.code', 'Computer Code'), short: () => tOr('app.styles.short_code', 'Code'), mini: () => tOr('app.styles.mini_code', 'Code') },
];

// Audience of each style (format/field-registry.mjs EVERYDAY_STYLES, Paul 26 Sep): only the everyday styles are for
// everyone; the rest, the transcriber pages included, are hidden from the dropdown and the slash menu while
// "Transcriber tools" is off (the current block's own style excepted — syncStyleOptionVisibility).
for (const d of BLOCK_STYLES) d.audience = EVERYDAY_STYLES.includes(d.value) ? 'everyone' : 'transcriber';
// R5 (fable-review-11nov.md; Paul, 11 Nov 2026: stage 1): the paragraph-style menu of everyday mode no longer lists "Table (Spatial)": Insert > Table does the same, and
// "spatial" is a transcriber's word. The style stays in the menu with Transcriber tools, in the slash menu (/table) for everyone, and a table already in the document
// keeps its own style listed (syncStyleOptionVisibility). So the style MENU has its own audience; the slash command keeps `audience`.
for (const d of BLOCK_STYLES) d.menuAudience = d.value === 'table-spatial' ? 'transcriber' : d.audience;
// F12-10 (Paul, 10 Dec 2026): block styles that cannot be made by typing are not in the paragraph-style menu: TOC Entry (the contents are made from the headings), Footnote,
// Title Page, Transcriber's Notes Page, Special Symbols Page (automatic), Spatial and Listed Table (Insert > Table). Footnote, Title page and Transcriber's notes page are Insert
// items now. A block that already has one of these styles (imported, or made by a slash command) keeps it: the menu lists the current block's own style (syncStyleOptionVisibility),
// the style badge names it, and it can be changed away. The slash menu still offers them (it is built from BLOCK_STYLES, not from the menu).
const NOT_IN_STYLE_MENU = ['toc', 'footnote', 'titlepage', 'tnpage', 'sympage', 'table-spatial', 'table-listed'];
for (const d of BLOCK_STYLES) d.notInMenu = NOT_IN_STYLE_MENU.includes(d.value);

// R6 (fable-review-11nov.md; Paul, 11 Nov 2026: stage 2): with Transcriber tools on, the paragraph-style menu is grouped under eight headings, in this order.
// Every style belongs to one group; the group's name comes from en.json (app.style_groups.*), and a group with no style listed just now is left out.
const STYLE_GROUPS = [
  { id: 'text', name: () => tOr('app.style_groups.text', 'Text'), values: ['p', 'quote', 'caption', 'attribution', 'exercise'] },
  { id: 'headings', name: () => tOr('app.style_groups.headings', 'Headings'), values: ['h1', 'h2', 'h3'] },
  { id: 'lists', name: () => tOr('app.style_groups.lists', 'Lists'), values: ['bullet', 'number', 'plain', 'index', 'toc'] },
  { id: 'drama', name: () => tOr('app.style_groups.drama', 'Drama and verse'), values: ['dialogue', 'stage', 'poem'] },
  { id: 'notes', name: () => tOr('app.style_groups.notes', 'Notes'), values: ['footnote', 'note', 'sidebar'] },
  { id: 'pages', name: () => tOr('app.style_groups.pages', 'Pages'), values: ['titlepage', 'tnpage', 'sympage'] },
  { id: 'tables', name: () => tOr('app.style_groups.tables', 'Tables'), values: ['table-spatial', 'table-listed'] },
  { id: 'code', name: () => tOr('app.style_groups.code', 'Code'), values: ['code'] },
];

// (Re)write the dropdown's option labels for a toolbar width mode: 'full' | 'short' | 'mini'.
// data-full/short/mini carry all three so a screen-reader announcement can use the full one.
let styleLabelMode = 'full';
function refreshBlockStyleLabels(mode = 'full') {
  styleLabelMode = mode;
  const sel = document.getElementById('blockStyle');
  if (!sel) return;
  const byValue = new Map(BLOCK_STYLES.map((d) => [d.value, d]));
  for (const opt of allBlockStyleOptions) {
    const def = byValue.get(opt.value);
    if (!def) continue;
    opt.dataset.full = def.full();
    opt.dataset.short = def.short();
    opt.dataset.mini = def.mini();
    opt.textContent = (def[mode] || def.full)();
  }
  updateStyleMenuUI();
}
// Every style's <option>, in BLOCK_STYLES order, whether or not it is in the dropdown just now: the styles hidden while
// Transcriber tools is off are taken out of the select, not marked hidden, because Safari's dropdown still lists a
// hidden option (Paul, 30 Sep) — see syncStyleOptionVisibility.
const allBlockStyleOptions = [];
// Build the dropdown's options from BLOCK_STYLES (index.html only holds an empty select).
function buildBlockStyleSelect() {
  const sel = document.getElementById('blockStyle');
  if (!sel) return;
  sel.textContent = '';
  allBlockStyleOptions.length = 0;
  for (const def of BLOCK_STYLES) {
    const opt = document.createElement('option');
    opt.value = def.value;
    allBlockStyleOptions.push(opt);
    sel.appendChild(opt);
  }
  refreshBlockStyleLabels('full');
}
// The style menu (#btnStyleMenu / #styleDropdown) is in web/editor/style-menu.mjs (R33 step 20). It is created HERE, before the first updateStyleMenuUI() call (buildBlockStyleSelect ->
// refreshBlockStyleLabels), because the old functions were hoisted declarations and a factory's const is not. `closeAllDropdownMenus` and `editor` are made later in the file: wrappers.
const { updateStyleMenuUI, closeStyleMenu } = createStyleMenu({ BLOCK_STYLES, STYLE_GROUPS, tOr, transcriberToolsOn, closeAllDropdownMenus: () => closeAllDropdownMenus(), getEditor: () => editor,
  getLayoutState: () => layoutState(), toggleLayout: (a) => toggleLayout(a) });   // F12-12: Blocked paragraph / Directions rows (made later in the file: wrappers)
buildBlockStyleSelect();
// The options are built when the module loads, before the interface language has been loaded (initI18n runs later, and a language chosen in
// Settings changes it again): write the labels again each time the language is set, so the style button and its list are never left in English.
window.addEventListener('i18n:localechange', () => refreshBlockStyleLabels(styleLabelMode));

// ---- The style menu: the Insert menu's look, an icon per style (F9 item C1) ----
// Moved to web/editor/style-menu.mjs (R33 step 20, docs/editor-split-plan.md section 24; Paul's decision D-R7, 28 Nov 2026) and created above, before buildBlockStyleSelect() (which reaches
// updateStyleMenuUI). The call below is the first one that used to follow the menu's listeners.
updateStyleMenuUI();
const brailleEl = $id('braille');
const editorEl = $id('editor');
let currentStatusText = '';
function updateDocStatsVisibility() {
  const ds = $id('docStats');
  if (!ds) return;
  if (!currentStatusText) {
    ds.textContent = '';
    ds.style.display = 'none';
    return;
  }
  ds.textContent = currentStatusText;
  ds.style.display = 'inline-block';
}
const setStatus = (m) => {
  currentStatusText = m || '';
  const el = $id('status');
  if (el) el.textContent = currentStatusText;
  updateDocStatsVisibility();
};

function getPrintPageForBlock(blockIdx) {
  if (lastModel?.blocks && typeof blockIdx === 'number' && blockIdx >= 0) {
    for (let i = Math.min(blockIdx, lastModel.blocks.length - 1); i >= 0; i--) {
      const b = lastModel.blocks[i];
      if (b && b.type === 'pagenum' && b.page != null) {
        return String(b.page).trim();
      }
    }
  }
  const blockEl = editorEl?.querySelector(`[data-block-idx="${blockIdx}"]`);
  if (blockEl) {
    let curr = blockEl;
    while (curr) {
      if (curr.classList?.contains('doc-print-page') || curr.querySelector?.('.doc-print-page')) {
        const pageEl = curr.classList?.contains('doc-print-page') ? curr : curr.querySelector('.doc-print-page');
        const pInput = pageEl?.querySelector('input.print-page-input');
        if (pInput && pInput.value) return pInput.value.trim();
        if (pageEl?.dataset?.page) return pageEl.dataset.page.trim();
      }
      curr = curr.previousElementSibling;
    }
  }
  return null;
}

function updateCaretLocation(blockIdx = null, rowIdx = null, colIdx = null) {
  const bIdx = typeof blockIdx === 'number' && blockIdx >= 0 ? blockIdx : (lastKnownEditorBlockIndex ?? 0);
  const printPage = getPrintPageForBlock(bIdx);
  
  const lpp = Number(settings.lines) || Number(settings.linesPerPage) || 25;
  let rIdx = typeof rowIdx === 'number' && rowIdx >= 0 ? rowIdx : (getActiveCaretLine() >= 0 ? getActiveCaretLine() : -1);
  if (rIdx < 0 && lastTrace?.rows && typeof bIdx === 'number') {
    rIdx = lastTrace.rows.indexOf(bIdx);
  }
  
  // Braille page and line come from the formatted pages themselves (running heads, page
  // number lines, contents pages and suppressed blank lines make row ÷ lines-per-page drift).
  let bPage = 1, bLine = 1;
  const starts = lastPageLineStarts;
  if (rIdx >= 0 && Array.isArray(starts) && starts.length) {
    let p = 0;
    while (p + 1 < starts.length && starts[p + 1] <= rIdx) p++;
    bPage = p + 1;
    bLine = rIdx - starts[p] + 1;
  } else if (rIdx >= 0) {
    bPage = Math.floor(rIdx / lpp) + 1;
    bLine = (rIdx % lpp) + 1;
  }
  const bCell = typeof colIdx === 'number' && colIdx >= 0 ? colIdx + 1 : (getActiveCaretCol() >= 0 ? getActiveCaretCol() + 1 : 1);
  
  const locStr = printPage
    ? `(P:${printPage} · B${bPage}: L${bLine}, C${bCell})`
    : `(B${bPage}: L${bLine}, C${bCell})`;
    
  setStatus(locStr);
}
// Live-region announcer. The region is cleared, then set ~30 ms later so that repeating
// the same text is still spoken. Rapid calls (slash-menu filtering announces on every
// keystroke) coalesce: while one message is pending, a newer one *replaces* it — latest
// wins — so the final message is always the one announced, never an arbitrary earlier one.
const announce = (() => {
  let pending = null;      // message waiting for the clear→set gap
  let timerId = 0;
  return (msg) => {
    const a = $id('announce'); if (!a) return;
    pending = msg;
    if (timerId) return;                     // a flush is already scheduled; it will pick up `pending`
    a.textContent = '';
    timerId = setTimeout(() => {
      timerId = 0;
      const m = pending; pending = null;
      if (m != null) a.textContent = m;
    }, 30);
  };
})();
const TF = louis.TYPEFORM;   // single source of truth (italic=1, underline=2, bold=4)

// BANA / UKAAF style metadata prototype extensions on core Lexical nodes, the fmt helpers and the list-marker plan: web/editor/editor-node-patches.mjs (R33 step 22)
// Print view: put each list item's marker on its <li> as data-marker (CSS draws it). Only DOM attributes; the model is untouched.
function refreshListMarkers(editorState, dirtyElements, tags) {
  try {
    editorState.read(() => {
      const lists = new Map();
      const add = (n) => { if ($isListNode(n)) lists.set(n.getKey(), n); };
      if (!dirtyElements || (tags && tags.has('historic'))) { for (const n of editorState._nodeMap.values()) add(n); }
      else for (const k of dirtyElements.keys()) { const n = $getNodeByKey(k); if ($isListItemNode(n)) add(n.getParent()); else add(n); }
      for (const list of lists.values()) {
        const type = typeof list.getListType === 'function' ? list.getListType() : null;
        const kind = (typeof list.getListKind === 'function' ? list.getListKind() : null) || (typeof list.getBanaStyle === 'function' ? list.getBanaStyle() : null);
        const eligible = (type === 'number' || type === 'bullet') && !['toc', 'index', 'plain', 'glossary'].includes(kind);
        const items = listItemsForPlan(list);
        const plan = eligible ? planListMarkers(items, type, (fmtOf(list) || {}).symbols) : null;
        items.forEach((it, i) => {
          const el = editor.getElementByKey(it.node.getKey());
          if (!el) return;
          const txt = plan && !it.node.getChildren().some($isListNode) ? plan[i].text : '';
          if (txt) { if (el.dataset.marker !== txt) el.dataset.marker = txt; }
          // An item planned with no marker (its printed label, e.g. "1.1", is part of its text): an EMPTY data-marker, so
          // the CSS still hides the browser's own a./i. marker (30 Sep: "a. 1.1 alphalegal11" in an ODT legal list).
          else if (plan && plan[i].kind === 'none') { if (el.dataset.marker !== '') el.dataset.marker = ''; }
          else if (el.dataset.marker != null) delete el.dataset.marker;
        });
      }
    });
  } catch (err) { console.warn('refreshListMarkers', err); }
}

// ---- custom nodes: the 19 node classes and their $createX / $isX helpers are in web/editor/editor-nodes.mjs (R33 step 22; Paul's decision D-R7, 29 Nov 2026) ----


// ---- editor ----
// Every error Lexical reports while applying a change (it then discards that change) is counted — so a paste that failed can
// be retried as plain text (below) — and goes into Report a problem's log (A89 step 3).
let lexicalErrorCount = 0;
const editor = createEditor({
  namespace: 'emboss',
  nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, MathNode, NoteRefNode, LineNumberNode, ImgNoteNode, BrlNode, LinkNode, CiteNode, SixKeyNode, BreakNode, GraphicNode, ImageNode, TableNode, PrintPageNode, SidebarNode, TnPageNode, SymPageNode, TitlePageNode, TpSegmentNode, TpFieldNode],
  onError: (e) => { lexicalErrorCount++; recordProblem('editor', `Lexical: ${e?.message || e}`, { stack: e?.stack || '' }); console.warn('Lexical non-fatal state warning:', e); },
  theme: { heading: { h1: 'ed-h1', h2: 'ed-h2', h3: 'ed-h3' }, list: { ul: 'ed-ul', ol: 'ed-ol' }, paragraph: 'ed-p',
    text: { bold: 'ed-b', italic: 'ed-i', underline: 'ed-u', strikethrough: 'ed-s', underlineStrikethrough: 'ed-u ed-s', code: 'ed-g1' } },   // code: WL3's grade 1 mark
});
editor.setRootElement($id('editor'));
window.editor = editor;
// Test hooks (tests/test-decorator-delete.mjs): make a node selection the way the arrow keys do.
window.__createNodeSelectionForTest = $createNodeSelection;
window.__setSelectionForTest = $setSelection;
registerRichText(editor);
registerList(editor);

// ---- Never let Backspace/Delete pull content across a box/tnpage/sympage boundary (Paul, 26 Sep
// bug report: "If you delete all the text in a sidebar then the sidebar is not removed and in
// fact it seems to be impossible to delete it.") Testing traced the "impossible to delete" symptom
// to this: triple-clicking a box's only paragraph to select "all its text" — an ordinary way to
// clear it — is a well-known contenteditable quirk where the browser's own selection actually
// extends to the very START of the NEXT paragraph, not just to the end of the box's own text.
// Lexical's default Backspace/Delete has no notion that an aside/page element is a boundary, so it
// deleted the box's text AND merged the following paragraph's content bodily INSIDE the box —
// the box then looked "empty" in the print pane but was never actually empty (it had adopted its
// neighbour's text), so no further Backspace ever removed it. The fix clamps such a selection to
// stay on whichever side its OWN start point is on before the deletion runs, so a container can
// never adopt a sibling's content, and a sibling can never be pulled into a container, as a side
// effect of a delete. Registered above registerRichText's own (COMMAND_PRIORITY_EDITOR) handler so
// it gets first refusal; returns false for every ordinary (non-boundary-crossing) selection, which
// is the overwhelming majority of Backspace/Delete presses, leaving those to Lexical as before.
// K29 Stage 1c rework: TitlePageNode joins the container guard/auto-remove — an emptied Title Page
// card is removable the same way an emptied Transcriber's Notes page is (containerRemovedMessageKey,
// below, gives it its own announcement).
function $isEmbossContainerNode(n) { return $isSidebarNode(n) || $isTnPageNode(n) || $isSymPageNode(n) || $isTitlePageNode(n); }
function $nearestEmbossContainer(node) {
  for (let n = node; n; n = n.getParent ? n.getParent() : null) if ($isEmbossContainerNode(n)) return n;
  return null;
}
// Mutates `selection` in place, clamping it to stop at the boundary; returns true if it changed
// anything (a boundary was actually crossed), false for an ordinary same-side selection.
function $clampSelectionToContainerBoundary(selection) {
  if (!$isRangeSelection(selection) || selection.isCollapsed()) return false;
  const backward = selection.isBackward();
  const startPoint = backward ? selection.focus : selection.anchor;   // earlier of the two in document order
  const endPoint = backward ? selection.anchor : selection.focus;
  const startContainer = $nearestEmbossContainer(startPoint.getNode());
  const endContainer = $nearestEmbossContainer(endPoint.getNode());
  if (startContainer === endContainer) return false;   // both outside every container, or both in the SAME one
  if (startContainer) {
    // Starts inside a container and reaches past its end (outside it, or into a different one):
    // clamp the far point back to the container's own last text position.
    let last = startContainer.getLastDescendant();
    if (!last) return false;
    if (typeof last.getTextContentSize === 'function') endPoint.set(last.getKey(), last.getTextContentSize(), 'text');
    else endPoint.set(startContainer.getKey(), startContainer.getChildrenSize(), 'element');
  } else if (endContainer) {
    // Starts outside and reaches INTO a container: clamp the far point back to just before the
    // container begins, so nothing inside it is touched (and the container cannot be dragged out).
    const parent = endContainer.getParent();
    if (!parent) return false;
    endPoint.set(parent.getKey(), endContainer.getIndexWithinParent(), 'element');
  }
  return true;
}

// ---- A69: never let a single Backspace/Delete silently delete a table/picture/diagram/equation.
// TableNode/ImageNode/GraphicNode/MathNode are Lexical DecoratorNodes; a collapsed caret sitting
// right next to one of them and Backspace/Delete goes through LexicalSelection.ts's
// $deleteCharacter, whose decorator branch calls `caret.origin.remove()` directly for the
// overwhelmingly common case (the "select first" safety Lexical does have only kicks in via a
// narrower path this direct single-boundary adjacency never takes) -- so a whole table's cells, a
// picture, a tactile diagram or an equation could vanish on one keystroke with no undo prompt and
// no announcement. Fixed the same way many editors handle an embedded object: the first
// Backspace/Delete at the boundary turns the caret into a NodeSelection on the decorator (Lexical's
// own "selected object" pattern, same mechanism the click handling elsewhere in this file already
// uses) instead of deleting anything, and announces what happened. The SECOND Backspace/Delete
// needs no new code at all: registerRichText's own DELETE_CHARACTER_COMMAND handler already calls
// `selection.deleteNodes()` whenever the current selection is a NodeSelection -- this fix only had
// to stop the FIRST press reaching that point by accident.
// A print-page marker is protected too: losing one silently renumbers every later print page in the braille.
function $isProtectedDecoratorNode(n) { return $isTableNode(n) || $isImageNode(n) || $isGraphicNode(n) || $isMathNode(n) || $isPrintPageNode(n); }
// A block-level equation (appendBlock's top-level 'math' case, below) is wrapped in its own
// single-child paragraph, so the boundary sibling found is that paragraph, not the MathNode
// itself -- unwrap one level. An inline equation within running text, or a table/image/graphic
// (never paragraph-wrapped), resolve directly.
function $resolveProtectedDecorator(sib, forward) {
  if ($isProtectedDecoratorNode(sib)) return sib;
  if ($isElementNode(sib) && sib.getChildrenSize() === 1) {
    const only = forward ? sib.getFirstChild() : sib.getLastChild();
    if ($isProtectedDecoratorNode(only)) return only;
  }
  return null;
}
// The node immediately adjacent to a COLLAPSED caret sitting at the very edge of its own text (or
// of an empty element), walking up out of every ancestor for which the caret's own node is the
// first/last child -- mirrors Lexical's own decorator-adjacency walk. Returns null unless the
// caret is a genuine boundary caret (an ordinary mid-text caret never matches).
function $boundarySibling(caret, forward) {
  if (!caret) return null;
  const point = caret;
  const origin = caret.node;
  if (!origin) return null;
  if ($isElementNode(origin)) {
    if ((forward ? origin.getChildrenSize() : 0) !== point.offset) return null;
  } else {
    const size = typeof origin.getTextContentSize === 'function' ? origin.getTextContentSize() : (origin.getTextContent ? origin.getTextContent().length : 0);
    if ((forward ? size : 0) !== point.offset) return null;
  }
  let cur = origin;
  while (cur) {
    const parent = typeof cur.getParent === 'function' ? cur.getParent() : null;
    if (!parent) return null;
    const sib = forward ? cur.getNextSibling() : cur.getPreviousSibling();
    if (sib) return sib;
    cur = parent;
    if (typeof cur.getType === 'function' && cur.getType() === 'root') return null;
  }
  return null;
}
function protectedDecoratorArmedMessageKey(node) {
  if ($isTableNode(node)) return 'app.editor.table_selected_for_delete';
  if ($isImageNode(node)) return 'app.editor.image_selected_for_delete';
  if ($isGraphicNode(node)) return 'app.editor.graphic_selected_for_delete';
  if ($isPrintPageNode(node)) return 'app.editor.printpage_selected_for_delete';
  return 'app.editor.equation_selected_for_delete';   // $isMathNode -- the only remaining case
}
// Returns true (handled) when the boundary in the given direction is a protected decorator AND
// the selection is not already a NodeSelection on it (that second-press case is
// $deleteArmedProtectedDecorator, below).
// The key of the decorator the first press armed. A delete needs this exact arming: a table,
// picture or page number that became selected some other way (arrow keys, a click) is armed and
// announced by the first press too, never deleted by it. Cleared as soon as the selection moves.
let armedDecoratorKey = null;
// Where the caret was when the first press armed the item ({ key, offset, forward }), or null when it was armed from
// a node selection made some other way. A second press from that same caret deletes the item; any other move or edit
// cancels the arm. (Seen in Chrome, 28 Sep: a screen-reader user, who always waits for the announcement, could not
// delete the item when the second press depended on a node selection that Chrome had already dropped.)
let armedFrom = null;
function setArmedOutline(key) {
  document.querySelectorAll('.emboss-armed').forEach((el) => el.classList.remove('emboss-armed'));
  if (key != null) { const el = editor.getElementByKey(key); if (el) el.classList.add('emboss-armed'); }
}
function clearArm() { armedDecoratorKey = null; armedFrom = null; setArmedOutline(null); }
window.__armStateForTest = () => ({ key: armedDecoratorKey, from: armedFrom });
// Feedback 30 Sep item 9 (Paul, 1 Oct): a click on a picture, a tactile graphic or a table's bar selects it (a node selection,
// outlined), so Delete and Backspace work for a mouse user as they do from the keyboard — the first press says what is selected,
// the second removes it (the arming above). A click on a control, a table cell or a text box inside the card is left alone.
editorEl.addEventListener('click', (e) => {
  const el = e.target instanceof Element ? e.target : null;
  if (!el || el.closest('button, input, select, textarea, a, label, math-field, td, th, [contenteditable="true"]:not(#editor)')) return;
  const keyProp = `__lexicalKey_${editor.getKey()}`;
  let dom = el, key = null;
  while (dom && dom !== editorEl) { if (dom[keyProp] != null) { key = dom[keyProp]; break; } dom = dom.parentElement; }
  if (key == null) return;
  let picked = null;
  editor.update(() => {
    const n = $getNodeByKey(key);
    // Any card in the document — a picture, a graphic, a table (outside its cells), a ⁂ break, a print page marker … — not only
    // pictures, graphics and a table's bar (A89, found by random-action testing: a click on a break or a print page selected
    // nothing and, in WebKit, left the caret inside the card).
    // …and wherever it sits: a picture inside a box was not selected, and left the caret inside the card (A89, the nightly run).
    if (!n || !(n instanceof DecoratorNode) || n.isInline() || !n.getParent()) return;
    const ns = $createNodeSelection();
    ns.add(n.getKey());
    $setSelection(ns);
    picked = n;
  });
  if (!picked) return;
  clearArm();
  if (document.activeElement !== editorEl) editorEl.focus({ preventScroll: true });
  // WebKit keeps its own text caret where the click put it, inside the card, beside the node selection: take it out.
  const ds = window.getSelection();
  const cardEl = editor.getElementByKey(picked.getKey());
  if (ds && ds.rangeCount && cardEl && cardEl.contains(ds.anchorNode)) ds.removeAllRanges();
});
// The keys stay with the text (A89, found by random-action testing): a button on a card's bar re-rendered under the pointer, or a
// menu item that closes its menu (Braille › Download BRF), left the keyboard focus on the page itself, so the keys did nothing
// until the text was clicked again. After a click or a key, if the focus has fallen to the page while the caret (or a selected
// card) is still in the text and no dialog is open, the focus goes back to the text. And Backspace with the focus on the page
// never takes the browser "Back" (Playwright's WebKit did, leaving the editor).
// Where the keyboard last was: in the text (or something inside it — an equation, a card's control), or elsewhere.
let keysLastInText = false;
document.addEventListener('focusin', (e) => { keysLastInText = editorEl.contains(e.target); });
function rescueEditorFocus() {
  if (document.activeElement && document.activeElement !== document.body) return;
  if (document.querySelector('dialog[open]')) return;
  // nor while a menu or a list is open: it takes the focus a moment after it opens (Ctrl/⌘+Shift+F's Insert-field menu)
  if ([...document.querySelectorAll('[role="menu"], [role="listbox"], .menu-dropdown, .slash-menu')].some((m) => !m.hidden && m.getClientRects().length > 0)) return;
  const ds = window.getSelection();
  const caretInText = ds && ds.rangeCount > 0 && editorEl.contains(ds.anchorNode);
  let cardSelected = false;
  editor.getEditorState().read(() => { cardSelected = $isNodeSelection($getSelection()); });
  // …or, with no caret to go by (an equation's own caret is not the page's), when the keyboard was last in the text
  if (caretInText || cardSelected || keysLastInText) {
    editorEl.focus({ preventScroll: true });
    // A click on the page itself (the explanation bar, a blank area) took the page's caret away: the focus coming back put it at the start
    // of the document, where the next key acted (18 Oct 2026). It goes back where it was instead.
    if (!caretInText && !cardSelected && lastActiveEditorSelection) {
      const last = lastActiveEditorSelection;
      editor.update(() => {
        const a = $getNodeByKey(last.anchorKey), f = $getNodeByKey(last.focusKey);
        if (!a || !f) return;
        const sel = $getSelection();
        if (!$isRangeSelection(sel)) { if ($isTextNode(a)) a.select(last.anchorOffset, a === f ? last.focusOffset : last.anchorOffset); return; }
        sel.anchor.set(last.anchorKey, last.anchorOffset, $isTextNode(a) ? 'text' : 'element');
        sel.focus.set(last.focusKey, last.focusOffset, $isTextNode(f) ? 'text' : 'element');
      });
    }
  }
}
// at once and again a moment later: a card's bar is re-rendered, and a download started, after the click itself
const rescueSoon = () => { setTimeout(rescueEditorFocus, 0); setTimeout(rescueEditorFocus, 450); };
document.addEventListener('click', rescueSoon);
document.addEventListener('keyup', rescueSoon);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Backspace' && (!document.activeElement || document.activeElement === document.body)) e.preventDefault();
});
// A navigation key while a card is node-selected (Up/Down, Home/End, Page Up/Down, with or without Cmd/Ctrl) first puts the caret
// just after the card, then does its usual job — a selected picture otherwise swallowed Cmd+Down (end of document) and the typing
// after it. Left/Right are Lexical's own (they step off the card). Delete/Backspace are the arming above.
// Up/Down (no modifier) from a selected card go to the block below (above) it — into its text, or selecting it when it is a
// card too (a ⁂ break followed by a print page, item 19) — and Lexical does nothing more with the key.
editorEl.addEventListener('keydown', (e) => {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) return;
  const plainUpDown = (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey;
  let handled = false;
  editor.update(() => {
    const sel = $getSelection();
    if (!$isNodeSelection(sel)) return;
    const n = sel.getNodes()[0];
    if (!n) return;
    if (plainUpDown && n.getParent() && n.getParent().is($getRoot())) {
      const down = e.key === 'ArrowDown';
      const sib = down ? n.getNextSibling() : n.getPreviousSibling();
      if (sib && sib instanceof DecoratorNode) { const ns = $createNodeSelection(); ns.add(sib.getKey()); $setSelection(ns); handled = true; return; }
      if (sib && typeof sib.selectStart === 'function') { if (down) sib.selectStart(); else sib.selectEnd(); handled = true; return; }
    }
    if (typeof n.selectNext === 'function') n.selectNext(0, 0);
  }, { discrete: true });
  if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
// Up/Down in a paragraph that holds an equation (feedback 30 Sep, item 19). In WebKit (Safari) the caret could not leave a line
// with a MathLive <math-field> on it, to the next line or the next paragraph; in Chrome, with a ⁂ break and a print page after
// such a paragraph, it jumped to the end of the book. In such a paragraph Emboss moves the caret itself: to the next (previous)
// line at the same distance across, and off its last (first) line into the next (previous) paragraph, or onto a ⁂ break / print
// page as a node selection (as a click does), from which the next Down goes on below it (the handler above). In paragraphs
// without an equation the browser moves the caret as before.
function caretClientRect(range) {
  // Measured from the character after the caret (before it, at the end): a caret where a line wraps belongs to the line it is
  // shown on, while the collapsed range's own rectangle sits at the end of the line above, in Chrome.
  const c = range.startContainer, o = range.startOffset;
  if (c.nodeType === 3) {
    const x = document.createRange();
    if (o < c.length && c.data[o] !== '\n') {
      x.setStart(c, o); x.setEnd(c, o + 1);
      const xr = x.getClientRects()[0];
      if (xr && xr.height) return { left: xr.left, top: xr.top, bottom: xr.bottom };
    }
    if (o > 0) {
      x.setStart(c, o - 1); x.setEnd(c, o);
      const rs = x.getClientRects(); const xr = rs[rs.length - 1];
      if (xr && xr.height) return { left: xr.right, top: xr.top, bottom: xr.bottom };
    }
  }
  const r = range.getClientRects()[0];
  if (r && r.height) return r;
  const el = c.nodeType === 1 ? c : c.parentElement;
  return el ? el.getBoundingClientRect() : null;
}
// a caret position at (x, y) inside `box`, not inside an equation or a card
function caretPointIn(box, x, y) {
  let pos = null;
  if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) pos = { node: p.offsetNode, offset: p.offset }; }
  else if (document.caretRangeFromPoint) { const p = document.caretRangeFromPoint(x, y); if (p) pos = { node: p.startContainer, offset: p.startOffset }; }
  if (!pos || !box.contains(pos.node)) return null;
  const el = pos.node.nodeType === 1 ? pos.node : pos.node.parentElement;
  return el?.closest('math-field, .math-embed, [contenteditable="false"]') ? null : pos;
}
// The boxes of a block's lines: its text, and each equation as one box. Not Range.getClientRects of the whole block — Firefox
// includes every glyph inside an equation, and a raised one (∞ over a ∑) looked like a line above the caret (found by
// random-action testing: Up stuck after an equation in Firefox).
function lineRects(box) {
  const out = [];
  const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.parentElement?.closest('math-field, .math-embed') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const r = document.createRange();
  for (let t = w.nextNode(); t; t = w.nextNode()) { r.selectNodeContents(t); out.push(...r.getClientRects()); }
  for (const m of box.querySelectorAll('.math-embed')) out.push(m.getBoundingClientRect());
  return out.filter((x) => x.height > 0 && x.width > 0);
}
function placeCaret(pos) {
  const sel = window.getSelection();
  const r = document.createRange(); r.setStart(pos.node, pos.offset); r.collapse(true);
  sel.removeAllRanges(); sel.addRange(r);
}
// Moves the caret one line down (up) from where it is, when that is Emboss's job (see above); false when the browser should.
// With `extend` (Shift+Down / Shift+Up) the selection's moving end goes one line instead: the browser's own Shift+Down past an
// equation took the selection to the end of the book in Chrome, and could not get past it in WebKit (A89, random-action testing).
function moveCaretVertically(down, extend = false) {
  const sel = window.getSelection();
  if (!sel.rangeCount || (!extend && !sel.isCollapsed) || !editorEl.contains(sel.focusNode)) return false;
  const put = (node, offset) => { if (extend) sel.extend(node, offset); else placeCaret({ node, offset }); };
  const at = sel.focusNode.nodeType === 1 ? sel.focusNode : sel.focusNode.parentElement;
  // Inside the equation's own field the key is MathLive's. A caret Lexical puts beside an equation can sit on the equation's
  // wrapper (.math-embed); that is the paragraph's caret, not the equation's (A89: Up stuck there after an equation-only paragraph).
  if (at?.closest('math-field')) return false;
  const li = at?.closest('li');
  const unit = li && editorEl.contains(li) ? li : at?.closest('#editor > *');
  if (!unit) return false;
  const step = (el) => (down ? el.nextElementSibling : el.previousElementSibling);
  const nextBlock = (u) => { let t = step(u); if (!t && u.tagName === 'LI') { const top = u.closest('#editor > *'); t = top && step(top); } return t; };
  // A paragraph with an equation, or the line next to one: off a plain paragraph's last (first) line into a paragraph with an
  // equation, Chrome skipped a paragraph that is only an equation (A89, random-action testing).
  buildMathIn(unit); buildMathIn(nextBlock(unit));   // R16a: the paragraph and the next one have their fields before the line is measured
  const ownMath = !!unit.querySelector('math-field');
  // …or a card (a print page, a ⁂ break, a table, a picture) next: the browsers skipped past a run of cards (Chrome, Firefox),
  // left the caret between them, or did not move at all (WebKit) — found by random-action testing (A89). The card is selected,
  // as a click does, and the next key goes on from it (the handler above).
  const next = nextBlock(unit);
  const nextIsCard = !!next && (next.getAttribute('data-lexical-decorator') === 'true' || next.getAttribute('contenteditable') === 'false');
  if (!ownMath && !nextIsCard && !next?.querySelector?.('math-field')) return false;
  // positions are found by point, which needs the paragraph on screen
  const ub0 = unit.getBoundingClientRect();
  if (ub0.top < 0 || ub0.bottom > window.innerHeight) unit.scrollIntoView({ block: 'nearest' });
  const range = document.createRange(); range.setStart(sel.focusNode, sel.focusOffset); range.collapse(true);
  const embed = at?.closest('.math-embed');
  const caret = embed ? embed.getBoundingClientRect() : caretClientRect(range);
  if (!caret) return false;
  // the next (previous) line of this paragraph, if there is one
  const rects = lineRects(unit);
  const beyond = rects.filter((r) => (down ? r.top >= caret.bottom - 1 : r.bottom <= caret.top + 1));
  if (!ownMath && beyond.length) return false;   // inside a plain paragraph the browser moves the caret, as before
  if (beyond.length) {
    const edge = down ? Math.min(...beyond.map((r) => r.top)) : Math.max(...beyond.map((r) => r.bottom));
    const line = beyond.filter((r) => (down ? r.top < edge + 4 : r.bottom > edge - 4));
    const textLine = line.reduce((a, r) => (!a || r.height < a.height ? r : a), null);
    const y = (textLine.top + textLine.bottom) / 2;
    const ub = unit.getBoundingClientRect();
    const pos = caretPointIn(unit, caret.left, y) || caretPointIn(unit, ub.left + 2, y) || caretPointIn(unit, ub.right - 2, y);
    if (pos) { put(pos.node, pos.offset); return true; }
  }
  // off the paragraph: the next (previous) block
  const target = nextBlock(unit);
  if (!target) return true;
  const keyProp = `__lexicalKey_${editor.getKey()}`;
  target.scrollIntoView({ block: 'nearest' });
  if (target.getAttribute('data-lexical-decorator') === 'true' || target.getAttribute('contenteditable') === 'false') {
    if (extend) { sel.extend(editorEl, [...editorEl.children].indexOf(target) + (down ? 1 : 0)); return true; }   // the whole card
    const key = target[keyProp];
    if (key != null) editor.update(() => { const n = $getNodeByKey(key); if (!n) return; const ns = $createNodeSelection(); ns.add(n.getKey()); $setSelection(ns); }, { discrete: true });
    return true;
  }
  const tr = target.getBoundingClientRect();
  const tRects = lineRects(target);
  const first = tRects.length ? (down ? tRects.reduce((a, r) => (r.top < a.top ? r : a)) : tRects.reduce((a, r) => (r.bottom > a.bottom ? r : a))) : tr;
  const y = (first.top + first.bottom) / 2;
  const x = Math.min(Math.max(caret.left, tr.left + 1), tr.right - 2);
  const pos = caretPointIn(target, x, y) || caretPointIn(target, tr.left + 2, y);
  if (pos) { put(pos.node, pos.offset); return true; }
  if (extend) { put(target, down ? 0 : target.childNodes.length); return true; }
  let key = null; for (let d = target; d && d !== editorEl && key == null; d = d.firstElementChild) key = d[keyProp] ?? null;
  editor.update(() => { const n = key != null ? $getNodeByKey(key) : null; if (n && typeof n.selectStart === 'function') { if (down) n.selectStart(); else n.selectEnd(); } }, { discrete: true });
  return true;
}
editorEl.addEventListener('keydown', (e) => {
  if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
  if (e.target !== editorEl) return;   // a math-field or a card's own control has the key
  if (moveCaretVertically(e.key === 'ArrowDown', e.shiftKey)) {
    e.preventDefault();
    e.stopImmediatePropagation();   // Lexical's own arrow handling would move on again from where this puts the caret
  }
}, true);
// Pasting (A89 step 3, found by random-action testing in Chrome and WebKit): Lexical's own rich-text paste threw "Expected node
// to have a parent" pasting formatted text at the very start of a heading, and the pasted words were lost. Emboss now runs the
// paste itself — exactly what Lexical's rich-text paste does — and if Lexical reports an error (it discards the failed change),
// pastes the clipboard's plain text at the caret instead: the words always arrive, only their formatting can be lost. With no caret
// in the text at all, the paste goes to the end of the document (as Word and Google Docs do when nothing was clicked). Pastes into
// a table cell, an equation or a description box are theirs, and a paste of files only (no text) is left to Lexical, as before.
editor.registerCommand(PASTE_COMMAND, (event) => {
  const dt = event && event.clipboardData;
  if (!dt) return false;
  const tgt = event.target && event.target.nodeType === 1 ? event.target : event.target?.parentElement;
  if (tgt && tgt !== editorEl && (tgt.closest('input, textarea, math-field') || (tgt.closest('[contenteditable="true"]') && tgt.closest('[contenteditable="true"]') !== editorEl))) return false;
  const text = dt.getData('text/plain') || '';
  if (!text && !dt.getData('text/html') && dt.files && dt.files.length) return false;
  event.preventDefault();
  // A command runs inside Lexical's own update, where a failure surfaces only after this returns; so the clipboard is copied now
  // and the paste done as an update of its own straight after, where a failure can be seen and the document put back.
  const data = {};
  for (const type of ['application/x-lexical-editor', 'text/html', 'text/plain', 'text/uri-list']) { try { const v = dt.getData(type); if (v) data[type] = v; } catch { /* not offered */ } }
  const copy = { types: Object.keys(data), files: [], getData: (type) => data[type] || '' };
  setTimeout(() => {
    const before = lexicalErrorCount;
    const logged = problemCount();   // Lexical can catch an insert's failure itself, log it with console.error and carry on half-done
    const saved = editor.getEditorState();
    let threw = null;
    try {
      editor.update(() => {
        let sel = $getSelection();
        if (!sel) {
          const root = $getRoot();
          const last = root.getLastChild();
          if (last && last instanceof ElementNode && !last.isInline()) last.selectEnd();
          else { const p = $createParagraphNode(); root.append(p); p.select(); }
          sel = $getSelection();
        }
        // At the very start of a paragraph or heading that has text, Lexical's own insert of pasted paragraphs fails ("Expected
        // node to have a parent": it splits the block in two and loses the empty first half). Paste into a new empty paragraph just
        // before the block instead — what a word processor does — and drop it again if the paste left it empty.
        let spare = null;
        if ($isRangeSelection(sel) && sel.isCollapsed() && sel.anchor.offset === 0) {
          const top = sel.anchor.getNode().getTopLevelElement();
          const first = top && top.getFirstDescendant ? top.getFirstDescendant() : null;
          const atStart = top && top instanceof ElementNode && top.getTextContentSize() > 0 && (first === sel.anchor.getNode() || top.is(sel.anchor.getNode()));
          if (atStart) { spare = $createParagraphNode(); top.insertBefore(spare); spare.select(); sel = $getSelection(); }
        }
        $insertDataTransferForRichText(copy, sel, editor);
        if (spare && spare.isAttached() && spare.getTextContentSize() === 0 && spare.getChildrenSize() === 0) spare.remove();
      }, { discrete: true, tag: 'paste' });
    } catch (e) { threw = e; }
    const newProblems = problemCount() - logged;
    const lexicalLogged = newProblems > 0 && problemLog().slice(-newProblems).some((p) => /Lexical/.test(p.message));
    if (threw || lexicalErrorCount !== before || lexicalLogged) {
      recordProblem('paste', `The formatted paste failed (${threw?.message || 'Lexical error'}); pasted as plain text instead`, { stack: threw?.stack || '' });
      editor.setEditorState(saved);
      if (text) editor.update(() => { const sel = $getSelection(); if ($isRangeSelection(sel)) sel.insertRawText(text); }, { discrete: true, tag: 'paste' });
    }
  }, 0);
  return true;
}, COMMAND_PRIORITY_HIGH);
// A letter typed inside a formatted run joins it — its typeform (italic, bold …) and its marks (ignore-font, hyperlink …) — in
// every browser, as in Word (Paul, 2 Oct, A89: "inside"). Lexical types with the selection's own format and style, which Chrome
// (and WebKit for a typeform run) left empty for a caret moved into the middle of a run, so the letter split it: "mar" + "y" +
// "ked", the y plain — and the braille differed by browser. Just before text goes in, a collapsed caret strictly inside a text
// run takes that run's format and style. At a run's edge Lexical's own rule (the run before the caret) is unchanged.
editorEl.addEventListener('beforeinput', (e) => {
  if (e.isComposing || (e.inputType !== 'insertText' && e.inputType !== 'insertReplacementText')) return;
  editor.update(() => {
    const sel = $getSelection();
    if (!$isRangeSelection(sel) || !sel.isCollapsed() || sel.anchor.type !== 'text') return;
    const n = sel.anchor.getNode();
    const off = sel.anchor.offset;
    if (!(n instanceof TextNode) || off <= 0 || off >= n.getTextContentSize()) return;
    if (sel.format !== n.getFormat()) sel.format = n.getFormat();
    if (sel.style !== n.getStyle()) sel.style = n.getStyle();
  }, { discrete: true });
}, true);
// The node-selected card is outlined (class emboss-selected), and the outline goes when the selection moves.
editor.registerUpdateListener(({ editorState }) => {
  const keys = editorState.read(() => { const sel = $getSelection(); return $isNodeSelection(sel) ? sel.getNodes().map((n) => n.getKey()) : []; });
  document.querySelectorAll('#editor .emboss-selected').forEach((x) => { if (!keys.includes(x[`__lexicalKey_${editor.getKey()}`])) x.classList.remove('emboss-selected'); });
  for (const k of keys) { const x = editor.getElementByKey(k); if (x) x.classList.add('emboss-selected'); }
});
function $armProtectedDecorator(target, from = null) {
  // Armed from a caret: the caret stays where it is (the outline and the announcement say what is armed). Switching
  // to a node selection here made real Chrome lose the caret on the next click, so the next key acted at the start
  // of the document (28 Sep). An item that is already node-selected (arrow keys, a click on it) stays selected.
  if (!from) {
    const nodeSelection = $createNodeSelection();
    nodeSelection.add(target.getKey());
    $setSelection(nodeSelection);
  }
  armedDecoratorKey = target.getKey();
  armedFrom = from;
  queueMicrotask(() => setArmedOutline(armedDecoratorKey));   // after the DOM is reconciled
  announce(t(protectedDecoratorArmedMessageKey(target)));
}
const caretOf = (sel) => ($isRangeSelection(sel) && sel.isCollapsed() ? { key: sel.anchor.key, offset: sel.anchor.offset, node: sel.anchor.getNode() } : null);
const sameCaret = (c) => !!(c && armedFrom && c.key === armedFrom.key && c.offset === armedFrom.offset);
const atArmedCaret = (sel) => sameCaret(caretOf(sel));
// The caret as the page shows it. Lexical takes its caret from the browser's selectionchange event, which can arrive
// after a quick next key (Home then Backspace a few milliseconds apart, seen in Chrome 28 Sep), so a Backspace or Delete
// reads it from the page itself. Null when the page's selection is not a collapsed caret in this editor's text.
function $domCaret() {
  const ds = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null;
  if (!ds || !ds.rangeCount || !ds.isCollapsed || !ds.anchorNode) return null;
  const dom = ds.anchorNode;
  const el = dom.nodeType === 3 ? dom.parentNode : dom;
  const key = el ? el[`__lexicalKey_${editor.getKey()}`] : null;
  const node = key != null ? $getNodeByKey(key) : null;
  if (!node) return null;
  if (dom.nodeType === 3) return node instanceof TextNode && ds.anchorOffset <= node.getTextContentSize() ? { key, offset: ds.anchorOffset, node } : null;
  return $isElementNode(node) && ds.anchorOffset <= node.getChildrenSize() ? { key, offset: ds.anchorOffset, node } : null;
}
function $armProtectedDecoratorOnBoundary(selection, caret, forward) {
  if ($isNodeSelection(selection)) return false;   // a selected decorator: handled below
  const sib = $boundarySibling(caret, forward);
  if (!sib) return false;
  const target = $resolveProtectedDecorator(sib, forward);
  if (!target) return false;
  $armProtectedDecorator(target, { key: caret.key, offset: caret.offset, forward });
  return true;
}
// The second Backspace/Delete, now that a protected decorator is NodeSelection'd. Lexical's own
// registerRichText DELETE_CHARACTER_COMMAND handler already does `selection.deleteNodes()` for a
// NodeSelection, which would be enough on its own -- but a block-level equation lives alone inside
// its OWN wrapping paragraph (appendBlock's top-level 'math' case builds `p.append($createMathNode(...))`
// then appends `p`), so deleting just the MathNode leaves that now-empty paragraph behind as a
// stray blank line. Handled here instead, at the same COMMAND_PRIORITY_HIGH as the arming step
// above, so the whole two-press gesture is one clean codepath: remove the wrapper too when the
// decorator was its only content, and land the caret on whichever neighbour is left.
function $removeProtectedDecorator(node) {
  clearArm();
  const parent = node.getParent();
  const wrapperIsMathOnly = $isMathNode(node) && parent instanceof ParagraphNode && parent.getChildrenSize() === 1;
  const target = wrapperIsMathOnly ? parent : node;
  const prev = target.getPreviousSibling();
  const next = target.getNextSibling();
  target.remove();
  if (prev && typeof prev.selectEnd === 'function') prev.selectEnd();
  else if (next && typeof next.selectStart === 'function') next.selectStart();
}
// Paul, 4 Nov 2026: a card's own Delete button (picture, graphic, table, print page) used plain node.remove(): the caret stayed wherever
// it was (often the unseen start of the document, or nowhere), so Lexical scrolled that caret into view — the document jumped to the
// top — and the button, which had the focus, was gone, leaving the keys on the page. The buttons now use $removeProtectedDecorator
// (the caret goes to the end of the block before the card, or the start of the one after) and the keyboard goes back to the text.
function keepKeysInText() {
  if (editorEl.contains(document.activeElement) && document.activeElement !== document.body) return;
  editorEl.focus({ preventScroll: true });
}
function $deleteArmedProtectedDecorator(selection, caret, forward) {
  // The caret is still where the first press armed the item: this press is the second one.
  if (sameCaret(caret) && armedFrom.forward === forward) {
    const node = $getNodeByKey(armedDecoratorKey);
    if (node && $isProtectedDecoratorNode(node)) { $removeProtectedDecorator(node); return true; }
    clearArm();
    return false;
  }
  if (!$isNodeSelection(selection)) return false;
  const nodes = selection.getNodes();
  if (nodes.length !== 1 || !$isProtectedDecoratorNode(nodes[0])) return false;
  const node = nodes[0];
  if (node.getKey() !== armedDecoratorKey) { $armProtectedDecorator(node); return true; }   // selected, but not armed by a first press
  $removeProtectedDecorator(node);
  return true;
}
for (const CMD of [KEY_BACKSPACE_COMMAND, KEY_DELETE_COMMAND]) {
  editor.registerCommand(CMD, (event) => {
    const sel = $getSelection();
    const forward = CMD === KEY_DELETE_COMMAND;
    // Lexical takes its caret from the browser's selectionchange event, which can arrive after a quick next key or
    // click (seen in Chrome, 28 Sep): bring it to where the page shows the caret first, so neither this handler nor
    // Lexical's own delete acts at the old spot.
    const pageCaret = $isRangeSelection(sel) ? $domCaret() : null;
    if (pageCaret && (!sel.isCollapsed() || sel.anchor.key !== pageCaret.key || sel.anchor.offset !== pageCaret.offset)) {
      const type = pageCaret.node instanceof TextNode ? 'text' : 'element';
      sel.anchor.set(pageCaret.key, pageCaret.offset, type);
      sel.focus.set(pageCaret.key, pageCaret.offset, type);
    }
    if ($clampSelectionToContainerBoundary(sel)) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();   // stop the browser's own native contenteditable deletion too, not just Lexical's
      sel.removeText();
      return true;   // handled: stop registerRichText's own default from ALSO running
    }
    const caret = caretOf(sel);
    if ($deleteArmedProtectedDecorator(sel, caret, forward)) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      return true;   // handled: the second press removes the armed decorator (or a first press arms one selected another way)
    }
    if ($armProtectedDecoratorOnBoundary(sel, caret, forward)) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      return true;   // handled: the first press only selects the decorator, never deletes it
    }
    return false;   // neither case applies: let the normal handler run
  }, COMMAND_PRIORITY_HIGH);
}

// The arm lasts while the item is still selected, or while the caret is back where it armed (see armedFrom); any
// other move, a change to the document, or the item's removal cancels it.
editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves }) => {
  if (armedDecoratorKey == null) return;
  editorState.read(() => {
    const sel = $getSelection();
    const stillSelected = $isNodeSelection(sel) && sel.has(armedDecoratorKey);
    const contentChanged = dirtyLeaves.size > 0 || [...dirtyElements.keys()].some((k) => k !== 'root');
    if (!$getNodeByKey(armedDecoratorKey) || (!stillSelected && !atArmedCaret(sel)) || (contentChanged && !stillSelected)) clearArm();
  });
});

const { unboxAvailable, unboxAtCaret, updateUnboxBtn, initAutoRemove, initUnbox } = createBoxRemove({
  editor, DecoratorNode, $getRoot, $getSelection, $isRangeSelection, $getNodeByKey, $isSidebarNode, $isTnPageNode, $isSymPageNode, $isTitlePageNode, $isEmbossContainerNode,
  getLastActiveEditorSelection: () => lastActiveEditorSelection, refreshToolbar: (...a) => refreshToolbar(...a), announce: (...a) => announce(...a), t,
});
// ---- Auto-remove an emptied box/tnpage/sympage: see box-remove.mjs (R33 step 3).
initAutoRemove();

editor.registerUpdateListener(({ editorState, dirtyElements, tags }) => refreshListMarkers(editorState, dirtyElements, tags));

// Special Symbols page (SymPageNode): (1) the transcriber editing an entry of an automatic page turns
// `auto` off (the children no longer match what the last sync wrote), so the entries are saved
// explicitly from then on; (2) syncSymPages, called by render() with the fresh model, rewrites an
// untouched automatic page from the document's symbols and marks an edited page whose list has
// symbols it lacks (data-stale; the CSS shows the note). Both use 'history-merge' so undo stays one step.
editor.registerUpdateListener(({ editorState }) => {
  const flip = [];
  editorState.read(() => {
    for (const c of $getRoot().getChildren()) {
      if ($isSymPageNode(c) && c.getAuto() && JSON.stringify($symNodeEntries(c)) !== c.getSig()) flip.push(c.getKey());
    }
  });
  if (!flip.length) return;
  editor.update(() => {
    for (const k of flip) { const n = $getNodeByKey(k); if ($isSymPageNode(n)) n.setAuto(false); }
  }, { tag: 'history-merge' });
});
function syncSymPages(model) {
  const targets = (model.blocks || []).filter((b) => b && b.type === 'sympage' && b._key);
  if (!targets.length) return;
  const derived = symDerivedEntries(model.blocks);
  const dsig = JSON.stringify(derived);
  const need = [];
  editor.getEditorState().read(() => {
    for (const b of targets) {
      const n = $getNodeByKey(b._key);
      if (!$isSymPageNode(n)) continue;
      const cur = JSON.stringify($symNodeEntries(n));
      const el = editor.getElementByKey(b._key);
      if (n.getAuto()) { if (cur === n.getSig() && cur !== dsig) need.push(b._key); }
      else if (el) {
        const have = new Set($symNodeEntries(n).map((e) => e.braille));
        const stale = derived.some((d) => d.braille && !have.has(d.braille));
        const next = stale ? '1' : '';
        if ((el.dataset.stale || '') !== next) { el.dataset.stale = next; el.dataset.staleNote = tOr('app.editor.sympage_stale_note', 'Symbols changed since you edited this page.'); }
      }
    }
  });
  if (!need.length) return;
  editor.update(() => {
    for (const k of need) {
      const n = $getNodeByKey(k);
      if (!$isSymPageNode(n)) continue;
      $fillSymPage(n, derived);
      n.setSig(JSON.stringify($symNodeEntries(n)));
    }
  }, { tag: 'history-merge' });
}
// Turn an edited Special Symbols page back into an automatic one (the 'regenerate' action). One undo step:
// the update below and the render's own history-merge refill (syncSymPages) share one history entry.
function regenerateSymPage(key) {
  let done = false;
  editor.update(() => {
    const n = key ? $getNodeByKey(key) : $getRoot().getChildren().find($isSymPageNode);
    if (!$isSymPageNode(n)) return;
    $fillSymPage(n, []);
    n.setSig('[]');
    n.setAuto(true);
    done = true;
  }, { discrete: true });
  scheduleRender();
  if (done) announce(t('app.editor.sympage_regenerated'));
  return done;
}
// The toolbar button: shown when the document has a Special Symbols page, enabled only when the page the cursor is
// in (else the first one) is explicit. It lives in the toolbar, outside the editable root, so Lexical never sees it.
function symRegenTarget(state) {
  return state.read(() => {
    const pages = $getRoot().getChildren().filter($isSymPageNode);
    if (!pages.length) return { any: false, key: null, explicit: false };
    let page = null;
    const sel = $getSelection();
    if ($isRangeSelection(sel)) { for (let n = sel.anchor.getNode(); n; n = n.getParent()) if ($isSymPageNode(n)) { page = n; break; } }
    page = page || pages.find((p) => !p.getAuto()) || pages[0];
    return { any: true, key: page.getKey(), explicit: !page.getAuto() };
  });
}
function updateSymRegenBtn() {
  const btn = $id('btnSymRegen');
  if (!btn) return;
  const r = symRegenTarget(editor.getEditorState());
  btn.hidden = !r.any || !transcriberToolsOn();   // a transcriber tool: hidden while Transcriber tools is off (the page itself stays)
  btn.disabled = !r.explicit;
}
editor.registerUpdateListener(() => updateSymRegenBtn());
$id('btnSymRegen')?.addEventListener('click', () => { const r = symRegenTarget(editor.getEditorState()); if (r.explicit) regenerateSymPage(r.key); });
window.regenerateSymPage = regenerateSymPage;

// Title Page (TitlePageNode): the transcriber typing on the page (adding/deleting/retyping a line —
// anything that changes the STRUCTURAL signature, field values excluded, TP-6) turns `auto` off, same
// trigger/shape as SymPageNode's own listener just above. syncTitlePages (called by render(), below)
// keeps an auto page's fields live and (only while still auto) refilled from the document; an edited
// page instead gets its existing chips' VALUES refreshed in place, never its structure — see that
// function's own comment.
editor.registerUpdateListener(({ editorState }) => {
  const flip = [];
  editorState.read(() => {
    for (const c of $getRoot().getChildren()) {
      if ($isTitlePageNode(c) && c.getAuto() && titlePageStructureSig($titlePageSegments(c)) !== c.getSig()) flip.push(c.getKey());
    }
  });
  if (!flip.length) return;
  editor.update(() => {
    for (const k of flip) { const n = $getNodeByKey(k); if ($isTitlePageNode(n)) n.setAuto(false); }
  }, { tag: 'history-merge' });
});
function syncTitlePages(model) {
  const targets = (model.blocks || []).filter((b) => b && b.type === 'titlepage' && b._key);
  if (!targets.length) return;
  const fields = titlePageFieldsFrom(tpCurrentModel());
  // Filtered to lines-that-actually-exist, matching $fillTitlePage's OWN rule ("no lines" segments,
  // e.g. an empty Publisher and copyright, are never appended to the node) — comparing against the
  // unfiltered array here would never match the rendered content and refill in an endless loop.
  const freshSegments = titlePageTemplateSegments(fields, undefined, tpMode()).filter((s) => s && Array.isArray(s.lines) && s.lines.length);
  const freshFullJson = JSON.stringify(freshSegments);
  const freshSig = titlePageStructureSig(freshSegments);
  const need = [];          // auto pages whose live field values moved on: full refill
  const fieldUpdates = [];  // edited pages: [{ key: TpFieldNode key, value }] — values only, never structure
  editor.getEditorState().read(() => {
    for (const b of targets) {
      const n = $getNodeByKey(b._key);
      if (!$isTitlePageNode(n)) continue;
      if (n.getAuto()) {
        // Still auto (the flip-listener above would have turned it off on any real edit): a full
        // refill here can only be catching up with the document's own fields, never discarding
        // anything the transcriber typed — same reasoning as syncSymPages' own refill.
        if (JSON.stringify($titlePageSegments(n)) !== freshFullJson) need.push(b._key);
        continue;
      }
      // Edited page (TP-6 "fields stay live" on an edited page too, exactly as format/document.mjs's
      // traceTitlePage now does for the braille — field-registry.mjs's refreshTitlePageValues is the
      // ONE function both use): each chip's own field name AND index (K29 Stage 1c rework) says which
      // value it wants, so this is correct even if a list field (authors/isbn) has grown or shrunk
      // since the page was last saved — no more "only if the whole chip sequence still lines up".
      const current = $titlePageSegments(n);
      const refreshed = refreshTitlePageValues(current, fields, fields);
      const currentChips = [], refreshedValues = [];
      current.forEach((seg, si) => seg.lines.forEach((l, li) => l.parts.forEach((part, pi) => { if ('fld' in part) { currentChips.push({ si, li, pi }); refreshedValues.push(refreshed[si].lines[li].parts[pi].value); } })));
      // Map each logical (segment,line,part) position back to its live TpFieldNode, in the SAME
      // document order $titlePageSegments walked them in.
      const nodeChips = [];
      for (const seg of n.getChildren()) { if (!$isTpSegmentNode(seg)) continue; for (const p of seg.getChildren()) { if (!(p instanceof ParagraphNode)) continue; for (const ch of p.getChildren()) if ($isTpFieldNode(ch)) nodeChips.push(ch); } }
      nodeChips.forEach((ch, i) => { if (i < refreshedValues.length && ch.getFieldValue() !== refreshedValues[i]) fieldUpdates.push({ key: ch.getKey(), value: refreshedValues[i] }); });
    }
  });
  if (need.length) {
    editor.update(() => {
      for (const k of need) {
        const n = $getNodeByKey(k);
        if (!$isTitlePageNode(n)) continue;
        $fillTitlePage(n, freshSegments);
        n.setSig(freshSig);
      }
    }, { tag: 'history-merge' });
  }
  if (fieldUpdates.length) {
    editor.update(() => {
      for (const { key, value } of fieldUpdates) {
        const n = $getNodeByKey(key);
        if ($isTpFieldNode(n)) n.setTextContent(value || TP_FIELD_EMPTY);
      }
    }, { tag: 'history-merge' });
  }
}
// Turn an edited Title Page back into an automatic one (the 'Regenerate' action) — one undo step,
// same pattern as regenerateSymPage.
function regenerateTitlePage(key) {
  let done = false;
  editor.update(() => {
    const n = key ? $getNodeByKey(key) : $getRoot().getChildren().find($isTitlePageNode);
    if (!$isTitlePageNode(n)) return;
    const segments = titlePageTemplateSegments(titlePageFieldsFrom(tpCurrentModel()), undefined, tpMode());
    $fillTitlePage(n, segments);
    n.setSig(titlePageStructureSig(segments));
    n.setAuto(true);
    done = true;
  }, { discrete: true });
  scheduleRender();
  if (done) announce(t('app.editor.titlepage_regenerated'));
  return done;
}
function titlePageRegenTarget(state) {
  return state.read(() => {
    const pages = $getRoot().getChildren().filter($isTitlePageNode);
    if (!pages.length) return { any: false, key: null, explicit: false };
    let page = null;
    const sel = $getSelection();
    if ($isRangeSelection(sel)) { for (let n = sel.anchor.getNode(); n; n = n.getParent()) if ($isTitlePageNode(n)) { page = n; break; } }
    page = page || pages.find((p) => !p.getAuto()) || pages[0];
    return { any: true, key: page.getKey(), explicit: !page.getAuto() };
  });
}
function updateTitlePageRegenBtn() {
  const btn = $id('btnTitlepageRegen');
  if (!btn) return;
  const r = titlePageRegenTarget(editor.getEditorState());
  btn.hidden = !r.any || !transcriberToolsOn();
  btn.disabled = !r.explicit;
}
editor.registerUpdateListener(() => updateTitlePageRegenBtn());
$id('btnTitlepageRegen')?.addEventListener('click', () => { const r = titlePageRegenTarget(editor.getEditorState()); if (r.explicit) regenerateTitlePage(r.key); });
window.regenerateTitlePage = regenerateTitlePage;

// ---- K29 Stage 1d: "Insert field" (design §4) — a field chip put at the CURSOR inside a title page
// line (a ParagraphNode that is a direct child of a TpSegmentNode), reached from the card's own toolbar
// button, the slash menu, or Ctrl/⌘+Shift+F. Inserting a chip changes the page's STRUCTURE, so the same
// update listener that already watches for a typed edit (above) turns `auto` off for it, exactly as
// typing a new line would (TP-6) — no separate handling needed here.
// $titlePageLineTarget(): read-only, must run inside an editor.read()/update() callback — returns true
// when the (collapsed) selection is inside such a line, false otherwise (no line, or a range selection).
function $titlePageLineTarget() {
  const sel = $getSelection();
  if (!$isRangeSelection(sel) || !sel.isCollapsed()) return false;
  let node = sel.anchor.getNode();
  let para = node instanceof ParagraphNode ? node : null;
  if (!para) { for (let n = node; n; n = (typeof n.getParent === 'function' ? n.getParent() : null)) { if (n instanceof ParagraphNode) { para = n; break; } } }
  if (!para) return false;
  return $isTpSegmentNode(para.getParent());
}
function titlePageInsertFieldTarget(state) { return { available: state.read(() => $titlePageLineTarget()) }; }
// Puts a field chip (its CURRENT value, field-registry.mjs's tpFieldCurrentValue — the same rule
// titlePageTemplateSegments itself uses) at the cursor. List fields (authors/isbn) default to their
// first entry (see tpFieldCurrentValue's own comment). Returns false (and announces where to put the
// caret) when there is nowhere to insert.
function insertTitlePageField(fld, idx) {
  let inserted = null;
  editor.update(() => {
    if (!$titlePageLineTarget()) return;
    const sel = $getSelection();
    if (!$isRangeSelection(sel) || !sel.isCollapsed()) return;
    const fields = titlePageFieldsFrom(tpCurrentModel());
    const value = tpFieldCurrentValue(fields, undefined, fld, idx);
    sel.insertNodes([$createTpFieldNode(value, fld, idx ?? null)]);
    inserted = { field: fld, value };
  }, { discrete: true });
  if (inserted) {
    const label = TP_FIELD_LABELS[inserted.field] || inserted.field;
    // design §4: "A screen reader announces a chip as, for example, 'Print pages, field, i-x and 1-44'" —
    // the same announcement an inserted chip gets here, so insertion is confirmed the same way reading one is.
    announce(t('app.titlepage_card.field_inserted', { label, value: inserted.value || '' }) || `Inserted ${label} field: ${inserted.value || ''}.`);
    scheduleRender();
  } else {
    announce(t('app.editor.titlepage_insertfield_none') || 'Place the caret in a Title Page line first.');
  }
  return !!inserted;
}
function updateTpInsertFieldBtn() {
  const btn = $id('btnTpInsertField');
  if (!btn) return;
  const show = transcriberToolsOn() && titlePageInsertFieldTarget(editor.getEditorState()).available;
  btn.hidden = !show;
  if (!show) closeTpInsertFieldMenu();
}
editor.registerUpdateListener(() => updateTpInsertFieldBtn());
function renderTpInsertFieldMenu() {
  const menu = $id('tpInsertFieldMenu');
  if (!menu) return;
  menu.innerHTML = '';
  for (const fld of tpInsertableFields(tpMode())) {
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.className = 'menu-dropdown-item';
    item.textContent = TP_FIELD_LABELS[fld] || fld;
    item.addEventListener('click', () => { closeTpInsertFieldMenu(); insertTitlePageField(fld); });
    menu.appendChild(item);
  }
}
function openTpInsertFieldMenu() {
  const menu = $id('tpInsertFieldMenu'), btn = $id('btnTpInsertField');
  if (!menu || !btn || btn.hidden) return;
  closeAllDropdownMenus();
  renderTpInsertFieldMenu();
  menu.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  const first = menu.querySelector('.menu-dropdown-item');
  first?.focus({ preventScroll: true });
  // Opened from Ctrl/⌘+Shift+F, Lexical is still handling that key: its update then restores the caret, which takes the focus
  // back to the text and leaves the open menu out of the keyboard's reach (A89, found running the suites in real Chrome). After
  // that update, the focus goes back to the menu's first item if the menu is still open and the text took it.
  const unregister = editor.registerUpdateListener(() => {
    unregister();
    setTimeout(() => { if (!menu.hidden && document.activeElement === editorEl) first?.focus({ preventScroll: true }); }, 0);
  });
  setTimeout(() => unregister(), 1000);
}
function closeTpInsertFieldMenu() {
  const menu = $id('tpInsertFieldMenu'), btn = $id('btnTpInsertField');
  if (menu && !menu.hidden) { menu.hidden = true; btn?.setAttribute('aria-expanded', 'false'); }
}
function toggleTpInsertFieldMenu() {
  const menu = $id('tpInsertFieldMenu');
  if (menu && !menu.hidden) closeTpInsertFieldMenu(); else openTpInsertFieldMenu();
}
window.insertTitlePageField = insertTitlePageField;   // Playwright test hook (test-titlepage-editor.mjs)

// ---- K29 Stage 1d: "Print title page…" and R23 stage 1: "Print graphic pages…" (swell paper, ViewPlus/APH, Index) ----
// Moved to web/editor/print-pages.mjs (R33 step 1; the code is unchanged, including its two update listeners, registered here in the same order, and the
// window.openPrintTitlePage / window.openPrintSwellPages test hooks). See that file's header for what it is handed.
const { tpFullDocForPrint, updateSwellPagesMenuItem, openPrintTitlePage, openPrintSwellPages, openPrintBrailleDialog } = createPrintPages({
  editor, $getRoot, $isTitlePageNode, $isGraphicNode, buildModel: (...a) => buildModel(...a), mergeListItemBlocks, waitForCurrentOutput: (...a) => waitForCurrentOutput(...a), refuseOutput: (...a) => refuseOutput(...a),   // (buildModel: build-model.mjs, created later in the file: R33 step 14)
  getSettings: () => settings, getLastModel: () => lastModel, getLastTrace: () => lastTrace, t, tOr, announce,
});

// R33 step 24: the ListItemNode.prototype patches (Enter in a list item, keepGroupFmtOnRemove and the remove / replace wrappers) are in web/editor/editor-node-patches.mjs (docs/editor-split-plan.md section 28).
// A89 (random-action testing, seed 614743370): a document that begins with a box, then select all + type, left the typed
// text loose inside the box -- Lexical keeps the first block's container and puts the text straight into it -- and every
// other part of the editor (the braille, the save) expects text to sit inside a paragraph. Loose text, line breaks and
// inline equations directly under the document or a box are gathered into a paragraph as soon as they appear.
function $wrapLooseInlines(container) {
  if (!container.isAttached()) return;
  let para = null;
  for (const child of container.getChildren()) {
    const loose = !(child instanceof ElementNode || child instanceof DecoratorNode) || child.isInline();
    if (!loose) { para = null; continue; }
    if (!para) { para = $createParagraphNode(); child.insertBefore(para); }
    para.append(child);
  }
}
for (const C of [SidebarNode, TnPageNode, SymPageNode, TpSegmentNode]) editor.registerNodeTransform(C, $wrapLooseInlines);
// The Title Page begins the book (BANA 2.2.1), and a save writes one Title Page, first (nimas-export.mjs), so in the editor too
// there is one, and it is the first block: whatever is put above it (pasted, typed or moved there) ends up just after it, and a
// second one (a paste or a load can bring one) is dropped. It was brailled where it stood, twice when there were two, and the
// reopened document's braille differed (A89, random-action testing; tests/test-titlepage-first.mjs). Checked on the document
// itself, which changes whenever a top-level block is added, moved or removed (a change further down does not touch the page).
const RootNodeClass = editor.getEditorState().read(() => $getRoot().constructor);
editor.registerNodeTransform(RootNodeClass, (root) => {
  const tps = root.getChildren().filter($isTitlePageNode);
  if (!tps.length) return;
  for (const extra of tps.slice(1)) extra.remove();
  const first = root.getFirstChild();
  if (first && !first.is(tps[0])) first.insertBefore(tps[0]);
});
// X9 / W16: a six-key run whose text has all been deleted goes (Lexical only drops an empty plain TextNode), and one pasted or typed into
// with nothing of braille left in it is no longer a run of hand-brailled cells: it becomes ordinary text, so the mark and the box never
// sit on print.
editor.registerNodeTransform(SixKeyNode, (n) => {
  const txt = n.getTextContent();
  if (!txt) { n.remove(); return; }
  if (!/[\u2800-\u28ff]/.test(txt)) n.replace($createTextNode(txt).setFormat(n.getFormat()).setStyle(n.getStyle()));
});
// A pasted native (Lexical) list nests real ListNodes inside a ListItemNode. The editor's model is flat (one ListNode, items
// tagged with __level), so a pasted nested list is flattened on arrival: order kept, level = nesting depth, and a group whose
// type differs from the list's own (bullets under numbers, numbers under bullets) gets literal item markers so it still
// shows and saves as what it was. Plain-text paste ('- ', '1.' prefixes) never makes nested nodes and is not touched.
editor.registerNodeTransform(ListNode, (list) => {
  if (!list.isAttached() || typeof list.getListType !== 'function') return;
  const host = list.getListType();
  if (host !== 'number' && host !== 'bullet') return;
  for (const li of list.getChildren().filter($isListItemNode)) {
    const nestedLists = li.getChildren().filter($isListNode);
    if (!nestedLists.length) continue;
    let cursor = li;
    const flat = [];
    const walk = (nl, level) => {
      const type = nl.getListType();
      let n = 0;
      for (const it of nl.getChildren()) {
        if (!$isListItemNode(it)) continue;
        const inner = it.getChildren().filter($isListNode);
        const hasOwn = it.getChildren().some((c) => !$isListNode(c));
        if (hasOwn) {
          it.setLevel(level);
          if (type !== host) it.setMarker(type === 'bullet' ? '•' : synthesizeOrderedMarker(n + 1, defaultEnumForLevel(level)));
          n++;
          flat.push(it);
        }
        for (const sub of inner) walk(sub, level + 1);
      }
    };
    for (const nl of nestedLists) walk(nl, (li.getLevel() || 0) + 1);
    for (const it of flat) { cursor.insertAfter(it); cursor = it; }
    for (const nl of nestedLists) if (nl.isAttached()) nl.remove();
    if (!li.getChildren().length) li.remove();
  }
});
// Print markers that are plain 1-2-3 / a-b-c / i-ii-iii runs agreeing with the group's enum/start are computed, not kept: then
// Enter, delete, Tab and undo renumber. Groups with literal print markers (3. 5. 6., a) b) …) keep them. Same text on save, so
// an unedited document saves as before. Also: only the first item of a group carries enum/start.
editor.registerNodeTransform(ListNode, (list) => {
  if (!list.isAttached() || typeof list.getListType !== 'function' || list.getListType() !== 'number') return;
  const kind = (typeof list.getListKind === 'function' ? list.getListKind() : null) || (typeof list.getBanaStyle === 'function' ? list.getBanaStyle() : null);
  if (['toc', 'index', 'plain', 'glossary'].includes(kind)) return;
  const its = listItemsForPlan(list);
  const { gi, pos } = listGroups(its);
  its.forEach((it, i) => {
    if (gi[i] !== i && it.fmt && (it.fmt.enum != null || it.fmt.start != null)) it.node.setFmt({ ...it.fmt, enum: null, start: null });
  });
  const groups = new Map();
  its.forEach((it, i) => { if (!groups.has(gi[i])) groups.set(gi[i], []); groups.get(gi[i]).push(i); });
  for (const [g, idxs] of groups) {
    const gf = its[g].fmt || {};
    const lvl = Math.max(0, Math.min(9, its[g].level | 0));
    const en = LIST_ENUMS.includes(gf.enum) ? gf.enum : defaultEnumForLevel(lvl);
    const st = Math.max(1, Math.floor(Number(gf.start)) || 1);
    if (!idxs.some((i) => its[i].kept)) continue;
    const agrees = idxs.every((i) => {
      const k = its[i].kept;
      if (!k) return true;
      if (k === NO_MARKER) return false;
      const n = st + pos[i];
      return k === ((!LIST_ENUMS.includes(gf.enum) && lvl >= 4) ? `(${n})` : synthesizeOrderedMarker(n, en));
    });
    if (agrees) for (const i of idxs) if (its[i].kept) its[i].node.setMarker(null);
  }
});

// ---- Document Dirty Tracking & Save State ----
// Moved to web/editor/dirty-tracking.mjs (R33 step 8, docs/editor-split-plan.md section 12). Created here, where the code was, so its update
// listener registers at the same point as before. The picture card (below) sets and clears the picture-description drafts, and buildModel's
// imageBlock() reads them. The names that were exported from this file still are; the window.* hooks stay assigned here.
const dirtyTracking = createDirtyTracking({ editor, $isTextNode, $isLineBreakNode, $isImageNode });
export const {
  getEditorStateSignature, markDocumentClean, markDocumentUnsaved, isDocumentDirty,
} = dirtyTracking;
export { hashString };
const { isDocumentEmpty, pendingAltDrafts, pendingCardCommits, commitPendingCardDrafts, refreshCardEditPending } = dirtyTracking;

if (typeof window !== 'undefined') {
  window.getEditorStateSignature = getEditorStateSignature;
  window.markDocumentClean = markDocumentClean;
  window.isDocumentDirty = isDocumentDirty;
}

// G15: the too-wide warning badge in a table's toolbar — shown when the table's format is
// 'auto' or 'spatial' but the formatter actually falls back to a listed (BANA) / paragraph
// (UKAAF) table. tableLayout (format/document.mjs) is formatTable's own width computation,
// so this can never disagree with what the table actually braillies as; called with the
// editor's current width/mode settings (currentFormatOpts, defined below — hoisted),
// matching what render() itself uses.
function updateTableWarningBadge(bar, headers, rows, format) {
  if (!bar) return;
  const fmt = format || 'spatial';
  let badge = bar.querySelector('.table-warn-badge');
  if (fmt === 'listed' || fmt === 'vertical' || fmt === 'facing' || fmt === 'stairstep' || fmt === 'linear') { if (badge) badge.remove(); return; }   // an explicit listed/vertical table isn't "too wide" — that's what was asked for
  const o = currentFormatOpts();
  const layout = tableLayout({ headers: headers || [], rows: rows || [], format: fmt }, o);
  if (layout === 'columnar' || layout === 'vertical' || layout === 'facing' || layout === 'interchange' || layout === 'stairstep' || layout === 'linear') { if (badge) badge.remove(); return; }   // BANA 11.15: an 'interchange' table that does not fit even interchanged is laid out as auto — so it can still warn   // T4: vertical division (BANA §11.14) and K15 facing pages (§11.13) are legitimate auto layouts, not the "too wide" warning
  const bana = o.mode === 'bana';
  const msg = t(bana ? 'app.table.too_wide_listed' : 'app.table.too_wide_paragraph');
  const desc = t(bana ? 'app.table.too_wide_listed_title' : 'app.table.too_wide_paragraph_title');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'table-warn-badge';
    bar.appendChild(badge);
  }
  badge.textContent = msg;
  badge.title = desc;
  badge.setAttribute('aria-label', `${msg}. ${desc}`);
}
// Every TableNode in the document, wherever nested (a sidebar's own table included), for
// refreshing warning badges when settings change width/mode without touching the Lexical
// tree (so the table decorator itself never re-fires) — called from render().
function forEachTableNode(cb) {
  editor.getEditorState().read(() => {
    const walk = (nodes) => {
      for (const n of nodes) {
        if ($isTableNode(n)) cb(n);
        else if (typeof n.getChildren === 'function') walk(n.getChildren());
      }
    };
    walk($getRoot().getChildren());
  });
}
// The maths keyboard (MathLive's virtual keyboard) takes the bottom third of the window and pads the page to make room.
// Found 30 Sep: with the braille-rules band showing an equation's several rows of rules, the text and braille panes
// were squeezed to a few lines (on a small window, to nothing). While the keyboard is open the band keeps to one row
// (it scrolls) and the equation being edited is kept in view.
let mathKeyboardWatched = false;
// Every equation's keyboard button says whether the keyboard is open (aria-expanded), whoever opened or closed it.
function syncMathKeyboardButtons() {
  const open = !!(window.mathVirtualKeyboard && window.mathVirtualKeyboard.visible);
  for (const b of document.querySelectorAll('.math-kb-btn')) b.setAttribute('aria-expanded', String(open));
}
function watchMathKeyboard() {
  if (mathKeyboardWatched) return;
  mathKeyboardWatched = true;
  // Opening or closing the keyboard makes MathLive pad <body> (its style attribute) at once, with
  // mathVirtualKeyboard.visible already updated; its own events proved unreliable when the field's keyboard button
  // opens it, and its .is-visible class waits for an animation frame.
  //
  // F9 item M (Paul 9 Oct 2026): the keyboard stayed open, with no way to close it, once every equation had been deleted (it belongs to the
  // page, not to a field, and MathLive's own close key lives in the field's toolbar). Now (1) a Close button sits above the keyboard
  // whenever it is open, and (2) the keyboard closes by itself as soon as no equation is left in the document.
  let closeBtn = null;
  const kb = () => window.mathVirtualKeyboard;
  const placeClose = () => {
    if (!closeBtn) return;
    const h = Math.round(kb()?.boundingRect?.height || 0);
    closeBtn.style.bottom = `${h + 8}px`;
  };
  const ensureClose = () => {
    if (closeBtn) return closeBtn;
    closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'mathKbClose';
    closeBtn.className = 'math-kb-close';
    closeBtn.hidden = true;
    const label = tOr('ui.math_keyboard_close', 'Close maths keyboard');
    closeBtn.append(iconEl('xmark', 'icon icon-inline'), ` ${label}`);
    closeBtn.setAttribute('aria-label', label);
    closeBtn.addEventListener('click', () => { try { kb()?.hide(); } catch { /* not up yet */ } sync(); editor.focus(); });
    document.body.appendChild(closeBtn);
    window.addEventListener('i18n:localechange', () => { const l = tOr('ui.math_keyboard_close', 'Close maths keyboard'); closeBtn.replaceChildren(iconEl('xmark', 'icon icon-inline'), ` ${l}`); closeBtn.setAttribute('aria-label', l); });
    return closeBtn;
  };
  const sync = () => {
    let open = !!(kb() && kb().visible);
    if (open && !document.querySelector('math-field, .math-pending, .math-pic')) { try { kb().hide(); open = !!kb().visible; } catch { /* ignore */ } }   // no equation left: nothing for it to type into
    const shown = open && !!document.querySelector('math-field, .math-pending, .math-pic');
    ensureClose().hidden = !shown;
    if (shown) placeClose();
    syncMathKeyboardButtons();
    if (document.body.classList.contains('math-keyboard-open') === open) return;
    document.body.classList.toggle('math-keyboard-open', open);
    if (!open) return;
    const active = document.activeElement;
    const mf = active && active.tagName === 'MATH-FIELD' ? active : document.querySelector('math-field:focus-within');
    setTimeout(() => mf?.scrollIntoView({ block: 'nearest' }), 0);
  };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['style'], childList: true });
  // An equation removed from the document (the text is edited, not the body): looked at only while the keyboard is open.
  const doc = $id('editor');
  if (doc) {
    let queued = false;
    new MutationObserver(() => {
      if (queued || !(kb() && kb().visible)) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; sync(); });
    }).observe(doc, { childList: true, subtree: true });
  }
  try { kb()?.addEventListener?.('geometrychange', () => { placeClose(); }); } catch { /* older MathLive */ }
}

function refreshAllTableBadges() {
  forEachTableNode((n) => {
    const el = editor.getElementByKey(n.getKey());
    const bar = el && el.querySelector('.table-context-bar');
    if (bar) updateTableWarningBadge(bar, n.getHeaders(), n.getRows(), n.getFormat());
  });
}

// ---- R33 step 23: the equation fields (R16a chunked building, R16b/R16c pictures) and the MathLive field builder are in web/editor/math-fields.mjs (docs/editor-split-plan.md section 27; Paul's decision D-R7, 29 Nov 2026) ----
// Created here, before the decorator listener below (it is a const, not hoisted). handleMathFieldSelect, leaveMathHighlight, syncCaretWithBraille, getEqCtrl and openGraphDialog are consts made later in the file,
// so they are handed in as wrappers (only events and timers call them, long after start-up); moveCaretVertically, watchMathKeyboard and syncMathKeyboardButtons are hoisted declarations.
const { mathFieldIn, mathTargetFor, buildMathIn, startMathBatch, registerPendingMath, makeMathBuilder } = createMathFields({ editor, editorEl,
  handleMathFieldSelect: (...a) => handleMathFieldSelect(...a), leaveMathHighlight: (...a) => leaveMathHighlight(...a), syncCaretWithBraille: (...a) => syncCaretWithBraille(...a),
  getEqCtrl: (...a) => getEqCtrl(...a), openGraphDialog: (...a) => openGraphDialog(...a), moveCaretVertically, watchMathKeyboard, syncMathKeyboardButtons });

// ---- R33 step 21: the graphic card, the picture card and the table widget (with the table-cell widget) are in their own modules (docs/editor-split-plan.md section 25; Paul's decision D-R7, 29 Nov 2026) ----
// Created here, before the decorator listener below (they are consts, not hoisted). Where a dependency is made later in the file (askText, getActiveTable, getLastKeys, linkByBlock, resolveCellImgSrc,
// openBrailleFmtDialog, handleTableCellEvent) it is handed in as a wrapper; each is only called from an event or when a card is mounted, long after start-up. `lastActiveTableCellInput` is now the table widget's:
// the toolbars read it through its getter.
// R33 step 24 (section 28): the graphic code that used to stay here (translateDiagramText, graphicsTarget, graphPlotOptions, plotAndInsertGraph, libraryGraphicPanel, insertGraphicDiagram, openLibraryCopy, openTactileDrawing,
// graphicWrapLabel, refreshLibraryCardsIfTargetChanged, the SVG sanitiser and pendingGraphicFocus) is in graphic-card.mjs with the card; the factory returns what the rest of this file calls. It is created before createRender
// (which is handed refreshLibraryCardsIfTargetChanged) and before the Graph dialog, the slash command table and applyGraphicsSwitch use the rest.
const { mountGraphicCard, refreshLibraryCardsIfTargetChanged, graphicWrapLabel, graphicsTarget, graphPlotOptions, plotAndInsertGraph, insertGraphicDiagram, openLibraryCopy, openTactileDrawing } = createGraphicCard({ editor, announce, tOr, askText: (...a) => askText(...a),
  ding, getActiveTable: (...a) => getActiveTable(...a), $isGraphicNode, $removeProtectedDecorator, keepKeysInText,
  getLastKeys: (...a) => getLastKeys(...a), linkByBlock: (...a) => linkByBlock(...a) });
const { mountPictureCard } = createPictureCard({ editor, announce, tOr, askText: (...a) => askText(...a), $isImageNode, $removeProtectedDecorator, keepKeysInText,
  pendingAltDrafts, pendingCardCommits, refreshCardEditPending });
const { mountTableWidget, isTableCellEl, applyCellFormat, applyCellScriptFormat, getLastActiveTableCellInput } = createTableWidget({ editor, editorEl, $isTableNode, $removeProtectedDecorator, keepKeysInText,
  updateTableWarningBadge, caretClientRect, lineRects, resolveCellImgSrc: (...a) => resolveCellImgSrc(...a), openBrailleFmtDialog: (...a) => openBrailleFmtDialog(...a),
  handleTableCellEvent: (...a) => handleTableCellEvent(...a), tableToList: (...a) => tableToList(...a) });
// R33 step 24: the print-page card. clearTranslationCache and scheduleRender (createRender), bfKindIsTranscriberOnly and openBrailleFmtDialog (createBrailleFmtDialog) are made later in the file: wrappers.
const { mountPrintPageCard } = createPrintPageCard({ editor, announce, $removeProtectedDecorator, keepKeysInText,
  clearTranslationCache: (...a) => clearTranslationCache(...a), scheduleRender: (...a) => scheduleRender(...a),
  bfKindIsTranscriberOnly: (...a) => bfKindIsTranscriberOnly(...a), openBrailleFmtDialog: (...a) => openBrailleFmtDialog(...a) });

// mount a MathLive <math-field> or Graphic preview into each node's DOM
editor.registerDecoratorListener((decorators) => {
  const deferMath = startMathBatch(decorators);   // R33 step 23: the R16c batch counting (how many equations are new, the picture switch) is in math-fields.mjs
  for (const key of Object.keys(decorators)) {
    const val = decorators[key];
    if (val == null) continue;                 // break node
    const el = editor.getElementByKey(key);
    if (!el) continue;

    // Graphic diagram decorator: the graphic card, web/editor/graphic-card.mjs (R33 step 21)
    if (typeof val === 'object' && val.svg) { mountGraphicCard(key, val, el); continue; }

    // Image (print image) decorator: the picture card (the description box, the type word, Delete), web/editor/picture-card.mjs (R33 step 21). The card's own DOM is built once in ImageNode.createDOM.
    if (typeof val === 'object' && val.type === 'image') { mountPictureCard(key, val, el); continue; }

    // MathLive math-field decorator
    if (typeof val === 'string') {
      if (el.querySelector('math-field')) continue;
      el.__mathMake = makeMathBuilder(el, key); el.__mathKey = key;   // R33 step 23: the MathLive field builder is in math-fields.mjs
      registerPendingMath(el, el.__mathMake(val), val, deferMath);
    }

    // Table decorator (the table widget: web/editor/table-widget.mjs, R33 step 21)
    if (typeof val === 'object' && val.type === 'table') mountTableWidget(key, val, el);

    // Print Page decorator: the page badge, web/editor/print-page-card.mjs (R33 step 24)
    if (typeof val === 'object' && val?.type === 'print-page') mountPrintPageCard(key, val, el);
  }
});

// ---- toolbar: block style ----
// Moved to web/editor/block-style-toolbar.mjs (R33 step 20, docs/editor-split-plan.md section 24; Paul's decision D-R7, 28 Nov 2026): applyBlockStyle and the #blockStyle change handler,
// the Blocked-paragraph (F-39) and Directions buttons. The factory is called where the code stood, so the listeners are registered in the old order.
const { applyBlockStyle, nearestParagraphNode, selectedBodyParagraphs, layoutState, toggleLayout } = createBlockStyleToolbar({ editor, announce, editorEl, fmtOf, refreshToolbar, $isTableNode, $createBanaParagraphNode, insertSidebar, insertTitlePage, insertTnPage, insertSymPage, insertTable, updateStyleMenuUI,
  closeAllDropdownMenus: () => closeAllDropdownMenus(), scheduleRender: (...a) => scheduleRender(...a), clearTranslationCache: (...a) => clearTranslationCache(...a),
  getLastActiveTableCellInput, getLastActiveEditorSelection: () => lastActiveEditorSelection });

// ---- "Braille formatting…" dialog: the optional formatter fields (fmt) of the focused block ----
// Moved to web/editor/braille-fmt-dialog.mjs (R33 step 17, docs/editor-split-plan.md section 21; Paul's decision D-R7, 28 Nov 2026): the dialog's fields, the controls built from
// the field registry, bfResolveTarget, BF_SPECIAL, applyBrailleFmt and the dialog's wiring. The Transcriber tools code is in web/editor/transcriber-tools.mjs and askText in
// web/editor/ask-text.mjs. Each is created below, in the order the code stood in; the window.openBrailleFmtDialog hook stays here, after the calls.

// R33 step 17: the one-line text dialog (R8; web/editor/ask-text.mjs). It was a hoisted function; it is made here, before the code that can call it runs (the graphic card's label
// and picture-type buttons call it from click handlers, long after start-up).
const askText = createAskText({ tOr });

// R33 step 1: the "Suggested notes…" dialog (web/editor/tn-suggest.mjs). Created HERE, before the Transcriber tools code below first runs, because
// applyTranscriberTools() asks it to show or hide its button at start-up (as the hoisted updateTnSuggestBtn() it replaces did). Each dependency that is a
// `const` further down (scheduleRender, announce is above) is passed as a function, so nothing is looked up before it exists; the dialog's wiring runs at
// `tnSuggest.init()`, where the code used to sit.
const tnSuggest = createTnSuggest({
  editor, $getRoot, $getSelection, $isRangeSelection, $getNodeByKey, $isTnPageNode, ParagraphNode, $createParagraphNode, $createTextNode, suggestTranscriberNotes,
  buildModel: () => buildModel(), currentFormatOpts: () => currentFormatOpts(), scheduleRender: () => scheduleRender(), transcriberToolsOn: () => transcriberToolsOn(), announce: (...a) => announce(...a), t,
});
const { updateTnSuggestBtn, openTnSuggestDialog } = tnSuggest;

// R33 step 17: the "Transcriber tools" code (web/editor/transcriber-tools.mjs): audienceVisible, syncStyleOptionVisibility, titleFieldShown, applyTitleFieldVisibility,
// applyTranscriberTools. Created here (where the code stood), after tnSuggest above (applyTranscriberTools asks it to show or hide its button). The functions were hoisted
// declarations (audienceVisible a const); every use earlier in the file is inside a function that cannot run during module evaluation.
const { audienceVisible, syncStyleOptionVisibility, titleFieldShown, applyTitleFieldVisibility, applyTranscriberTools } = createTranscriberTools({
  BLOCK_STYLES, allBlockStyleOptions, updateStyleMenuUI, updateTnSuggestBtn, updateSymRegenBtn, updateUnboxBtn, refreshToolbar,
});
// R33 step 17: the "Braille formatting…" dialog (web/editor/braille-fmt-dialog.mjs). Its control-building and dialog-wiring IIFEs run while this call runs, at the same
// point in start-up as before (the first one calls applyTranscriberTools, made just above). clearTranslationCache and scheduleRender are made later (createRender), so they
// are wrappers; lastActiveEditorSelection is a let that the caret code assigns, so it is a getter.
const { bfKindIsTranscriberOnly, bfHasTarget, openBrailleFmtDialog } = createBrailleFmtDialog({
  editor, announce, tOr, transcriberToolsOn, audienceVisible, applyTranscriberTools, refreshToolbar,
  clearTranslationCache: (...a) => clearTranslationCache(...a), scheduleRender: (...a) => scheduleRender(...a), getLastActiveEditorSelection: () => lastActiveEditorSelection,
  $isTableNode, $isPrintPageNode, $isSidebarNode, $isListItemNode, fmtOf,
  frontMatterRead, frontMatterWrite, isUkaaf: () => settings.mode === 'ukaaf',   // F12-12: the dialog's Print front matter tick
  LIST_ENUMS, LIST_DEFAULT_GLYPHS, NO_MARKER, defaultEnumForLevel, listGroups, listItemsForPlan, planListMarkers,
});
window.openBrailleFmtDialog = openBrailleFmtDialog;

let savedLexicalBlockKey = null;
let lastKnownEditorBlockIndex = null;

function saveCurrentLexicalBlock() {
  try {
    editor.getEditorState().read(() => {
      const sel = $getSelection();
      if ($isRangeSelection(sel) && sel.anchor.key !== 'root') {
        lastActiveEditorSelection = {
          anchorKey: sel.anchor.key,
          anchorOffset: sel.anchor.offset,
          focusKey: sel.focus.key,
          focusOffset: sel.focus.offset,
        };
        const target = sel.anchor.getNode();
        const top = target.getTopLevelElement();
        if (top) {
          savedLexicalBlockKey = top.getKey();
        }
      }
    });
  } catch (_) {}
}

function updateEditorBlockIndex() {
  saveCurrentLexicalBlock();
  try {
    const domSel = window.getSelection();
    if (domSel && domSel.anchorNode && editorEl.contains(domSel.anchorNode)) {
      const targetChild = domSel.anchorNode.nodeType === 1
        ? domSel.anchorNode.closest('#editor > *')
        : domSel.anchorNode.parentElement?.closest('#editor > *');
      if (targetChild) {
        const idx = Array.from(editorEl.children).indexOf(targetChild);
        if (idx >= 0) {
          lastKnownEditorBlockIndex = idx;
        }
      }
    }
  } catch (_) {}
}

editorEl.addEventListener('pointerdown', updateEditorBlockIndex, { passive: true });
editorEl.addEventListener('pointerup', () => {
  updateEditorBlockIndex();
  syncCaretWithBraille();
  refreshToolbar();
}, { passive: true });
editorEl.addEventListener('keyup', (e) => {
  updateEditorBlockIndex();
  syncCaretWithBraille();
  refreshToolbar();
}, { passive: true });
editorEl.addEventListener('click', () => {
  updateEditorBlockIndex();
  refreshToolbar();
}, { passive: true });
document.addEventListener('selectionchange', () => {
  updateEditorBlockIndex();
  syncCaretWithBraille();
  refreshToolbar();
}, { passive: true });

function insertMathEquation(latex = '', label = t('app.editor.equation_inserted')) {
  let key = null;
  editor.update(() => {
    const node = $createMathNode(latex);
    const p = $createParagraphNode();
    p.append(node);

    let inserted = false;
    const rootChildren = $getRoot().getChildren();

    if (lastKnownEditorBlockIndex != null && lastKnownEditorBlockIndex >= 0 && lastKnownEditorBlockIndex < rootChildren.length) {
      const targetNode = rootChildren[lastKnownEditorBlockIndex];
      if (targetNode && targetNode.isAttached()) {
        targetNode.insertAfter(p);
        inserted = true;
      }
    }

    if (!inserted && savedLexicalBlockKey) {
      try {
        const top = $getNodeByKey(savedLexicalBlockKey);
        if (top && top.isAttached()) {
          top.insertAfter(p);
          inserted = true;
        }
      } catch (_) {}
    }

    if (!inserted) {
      const sel = $getSelection();
      if ($isRangeSelection(sel) && sel.anchor.key !== 'root') {
        const target = sel.anchor.getNode();
        const top = target.getTopLevelElement();
        if (top && top.isAttached()) {
          top.insertAfter(p);
          inserted = true;
        } else {
          $insertNodes([node]);
          inserted = true;
        }
      }
    }

    if (!inserted) {
      $getRoot().append(p);
    }

    key = node.getKey();
    savedLexicalBlockKey = null;
  });
  announce(label);
  setTimeout(() => {
    const el = key && editor.getElementByKey(key);
    const mf = mathFieldIn(el?.querySelector?.('.math-embed')) || el?.querySelector('math-field');   // R16a: a placeholder is built first
    if (mf) {
      mf.focus({ preventScroll: true });
    }
  }, 80);
}

// R33 step 18: the Insert dropdown, its Graphic submenu, the Layout menu and "close every dropdown" (web/editor/insert-layout-menus.mjs). Created here, where the code stood, so
// its listeners are registered at the same point and in the same order as before. closeAllDropdownMenus was a hoisted declaration; every use above this line is inside a function
// that cannot run during module evaluation (the style menu's open, the Title page Insert field menu's open, the blockStyle mousedown/focus handler).
const { closeAllDropdownMenus } = createInsertLayoutMenus({ refreshToolbar, closeStyleMenu, closeTpInsertFieldMenu, toggleTpInsertFieldMenu });

$id('btnMath')?.addEventListener('click', () => insertMathEquation('', t('app.editor.equation_inserted')));
$id('btnFormula')?.addEventListener('click', () => openFormulaDialog());
$id('btnTable')?.addEventListener('click', () => insertTable(3, 3));
$id('btnBreak')?.addEventListener('click', () => {
  editor.update(() => {
    const sel = $getSelection();
    if ($isRangeSelection(sel)) $insertNodeToNearestRoot($createBreakNode());
    else $getRoot().append($createBreakNode());
  });
  announce(t('app.editor.break_inserted'));
});

// F12-10/F12-12 (Paul, 10 Dec 2026): Insert > Box is gone (the style menu's Box boxes the selected blocks); Insert has Footnote, Title page and Transcriber's notes page instead.
$id('btnInsertFootnote')?.addEventListener('click', () => insertFootnote());
$id('btnInsertTitlePage')?.addEventListener('click', () => insertTitlePage());
$id('btnInsertTnPage')?.addEventListener('click', () => insertTnPage());

// The print page that follows `raw`: a trailing number is incremented keeping any prefix
// and zero padding ("R64" → "R65", "A-9" → "A-10"); roman numerals stay roman in the same
// case ("xiv" → "xv"); a single letter advances ("a" → "b"). Anything else gets "".
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function romanToInt(s) {
  const t = s.toLowerCase();
  let i = 0, n = 0;
  for (const [v, r] of ROMAN) while (t.startsWith(r, i)) { n += v; i += r.length; }
  return i === t.length && n > 0 ? n : 0;
}
function intToRoman(n) {
  let out = '';
  for (const [v, r] of ROMAN) while (n >= v) { out += r; n -= v; }
  return out;
}
export function nextPrintPage(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const num = s.match(/^(.*?)(\d+)$/);
  if (num) {
    const next = String(parseInt(num[2], 10) + 1);
    return num[1] + (num[2].startsWith('0') ? next.padStart(num[2].length, '0') : next);
  }
  if (/^[ivxlcdm]+$/i.test(s)) {
    const n = romanToInt(s);
    if (n) {
      const r = intToRoman(n + 1);
      return s === s.toUpperCase() ? r.toUpperCase() : r;
    }
  }
  if (/^[a-y]$/i.test(s)) return String.fromCharCode(s.charCodeAt(0) + 1);
  return '';
}

function insertPrintPage(pageVal) {
  let p = pageVal;
  if (!p) {
    // Number from the print page *before the insertion point* (not the last one in the
    // document): inserting after page 95 in a long book gives 96, not the book's last page + 1.
    editor.getEditorState().read(() => {
      const sel = $getSelection();
      let stopAt = null;
      if ($isRangeSelection(sel)) {
        const anchor = sel.anchor.getNode();
        stopAt = anchor ? (anchor.getTopLevelElement ? anchor.getTopLevelElement() : null) || anchor : null;
      }
      let previous = null;
      for (const node of $getRoot().getChildren()) {
        if ($isPrintPageNode(node)) previous = node.getPage();
        if (stopAt && node.is(stopAt)) break;
      }
      p = previous != null ? nextPrintPage(previous) : '1';
    });
  }
  if (!p) p = '1';
  editor.update(() => {
    const sel = $getSelection();
    const node = $createPrintPageNode(p);
    if ($isRangeSelection(sel)) $insertNodeToNearestRoot(node);
    else $getRoot().append(node);
  });
  announce(t('app.printpage.inserted', { page: p }));
}
window.insertPrintPage = insertPrintPage;
$id('btnInsertPrintPage')?.addEventListener('click', () => insertPrintPage());
$id('tocToggle')?.addEventListener('change', (e) => {
  setSettings(saveSettings({ toc: e.target.checked }));
  clearTranslationCache();
  announce(t(e.target.checked ? 'app.editor.toc_on' : 'app.editor.toc_off'));
  render();
});

// The table-cell widget (lastActiveTableCellInput, isTableCellEl, makeTableCell, the cell arrows, applyCellFormat, applyCellScriptFormat) moved to web/editor/table-widget.mjs
// (R33 step 21, docs/editor-split-plan.md section 25; Paul's decision D-R7, 29 Nov 2026). It is created just before the decorator listener (above), which mounts the table.

// ---- toolbar: emphasis ----
// R33 step 19: Bold, Italic, Underline, Strikethrough, the table-cell selection keeping and the script typeform (web/editor/emphasis-toolbar.mjs). Created here, where the code stood,
// so its button listeners keep their registration order. `lastActiveTableCellInput` and `lastActiveEditorSelection` are `let`s that editor.mjs assigns, so they are read through getters.
createEmphasisToolbar({
  editor, announce, refreshToolbar, isTableCellEl, applyCellFormat, applyCellScriptFormat, $isTextNode,
  getLastActiveTableCellInput, getLastActiveEditorSelection: () => lastActiveEditorSelection,
  // WL4: the print meaning of the transcriber's typeforms 3-5 is a document option (ttfNMeaning, Settings > This document)
  askText: (...a) => askText(...a),
  typeformMeaning: {
    get: (n) => String((loadedDocInfo.options || {})[`ttf${n}Meaning`] || '').trim(),
    set: (n, text) => {
      replaceLoadedDocInfo({ ...loadedDocInfo, options: { ...(loadedDocInfo.options || {}), [`ttf${n}Meaning`]: text } });
      setContentChangedSinceClean(true); clearTranslationCache(); scheduleRender();
      const el = document.getElementById(`docTtf${n}Meaning`); if (el) el.value = text;
    },
  },
});

// R33 step 19: Indent, Outdent and Continue Item (web/editor/list-item-commands.mjs); the #btnIndent / #btnOutdent click listeners are registered when it is created, here, where they were.
// editor.mjs still exports the three commands (the window hooks near the top call them through wrappers: they are set before this line runs).
const { indentCurrentItem, outdentCurrentItem, continueListItem, continueListItemAvailable } = createListItemCommands({ editor, announce, refreshToolbar, fmtOf, $isListItemNode });
export { indentCurrentItem, outdentCurrentItem, continueListItem };

// X4: Go to page (web/editor/go-to-page.mjs); window hooks for the tests and the Help menu.
const goToPage = createGoToPage({ editor, $getNodeByKey, askText: (...a) => askText(...a), announce, t, editorEl, brailleEl,
  getTrace: () => lastTrace, getPageStarts: () => lastPageLineStarts, getModel: () => lastModel, getVolumePages: () => settings.volumePages });
window.goToPage = (q) => goToPage.goToPage(q);
window.openGoToPage = () => goToPage.openGoTo();
window.__pageStartsForTest = () => lastPageLineStarts;
// X3: Find and replace (web/editor/find-replace.mjs). The style names are the style menu's own (BLOCK_STYLES; not the menu's options of the moment,
// which follow the cursor's place); "Only in" lists only the styles the document uses.
const findReplace = createFindReplace({ editor, $getRoot, $getNodeByKey, $isTextNode, $isElementNode, announce, t, editorEl, getModel: () => lastModel,
  getStyles: () => BLOCK_STYLES.map((d) => ({ value: d.value, label: d.full ? d.full() : d.title })),
  applyBlockStyle: (v) => applyBlockStyle(v), RESTYLABLE: new Set(['p', 'h1', 'h2', 'h3', 'quote', 'code', 'caption', 'attribution', 'note']) });
window.openFindReplace = () => findReplace.openFind();
// WL7 / A10 (Paul, 4 Dec 2026): Layout > Print front matter - the blocks the selection touches (or the caret's block) are marked as print front
// matter (fmt.frontMatter -> block.frontMatter): BANA numbers their pages p1, p2 ... after the contents (format/document.mjs). Paragraphs,
// headings and lists; chosen again, it comes off.
function frontMatterBlocks() {
  const sel = $getSelection();
  if (!$isRangeSelection(sel)) return [];
  const tops = new Map();
  for (const n of [sel.anchor.getNode(), sel.focus.getNode(), ...sel.getNodes()]) {
    const top = n && typeof n.getTopLevelElement === 'function' ? n.getTopLevelElement() : null;
    if (top && typeof top.setFmt === 'function' && (top instanceof ParagraphNode || top instanceof HeadingNode || top instanceof ListNode)) tops.set(top.getKey(), top);
  }
  return [...tops.values()];
}
// F12-12 (Paul, 10 Dec 2026): Print front matter is a tick inside the Braille formatting dialog (not offered when the standard is UKAAF: B004 section 7 has no p-pages).
// frontMatterRead() is whether every selected block is front matter; frontMatterWrite(on) sets it on all of them (called inside the dialog's one editor.update).
function frontMatterRead() {
  let on = false;
  editor.getEditorState().read(() => { const bs = frontMatterBlocks(); on = bs.length > 0 && bs.every((b) => (fmtOf(b) || {}).frontMatter); });
  return on;
}
function frontMatterWrite(on) { for (const b of frontMatterBlocks()) b.setFmt({ ...(fmtOf(b) || {}), frontMatter: on || null }); }

// ---- toolbar: maths / break / TOC / sidebar / table / lists ----
// Keep the editor's selection alive when a toolbar BUTTON is pressed (mousedown)
['btnBold', 'btnItalic', 'btnUnderline', 'btnStrike', 'btnOutdent', 'btnIndent', 'btnMath', 'btnFormula', 'btnTable', 'btnGraphicMenu', 'btnGraphic', 'btnGraph', 'btnInsertFootnote', 'btnInsertTitlePage', 'btnInsertTnPage', 'btnBreak', 'btnInsertPrintPage', 'btnGrade1', 'btnComment'].forEach((id) =>
  $id(id)?.addEventListener('mousedown', (e) => e.preventDefault()));

// ---- Lexical document → Emboss block model ----
// Moved to web/editor/build-model.mjs (R33 step 14, docs/editor-split-plan.md section 18); the code is unchanged. What needs nothing from this file
// (convertLatexCached, the run marks, mergeListItemBlocks ...) is imported above; buildModel, with nodeToRuns, paraBlock, imageBlock and nodeToBlocks, is made
// here, where it stood, and handed the node-class tests (the node classes stay here until they move last) and the paragraph-format helpers.
// The Title field's own code (docTitleField, setLoadedDocInfo, flushPendingDocTitle) stays below. Earlier factories that were handed `buildModel` (it was a
// hoisted function declaration) are handed a wrapper, as this `const` is made after them.
let commentsApi = null;   // X7: web/editor/comments.mjs, made below once word-linking exists (buildModel, the loader and the render reach it through this)
const { buildModel } = createBuildModel({
  $isMathNode, $isLineNumberNode, $isNoteRefNode, $isBrlNode, $isImgNoteNode, $isLinkNode, $isCiteNode, $isLineBreakNode, $isSixKeyNode, $isBreakNode,
  $isPrintPageNode, $isTnPageNode, $isSymPageNode, $isTitlePageNode, $isSidebarNode, $isTableNode, $isImageNode, $isGraphicNode,
  $symNodeEntries, $titlePageSegments, UNEDITABLE_MATH_LATEX, NO_MARKER, scriptMarked, flushPendingDocTitle,
  fmtOf, fmtToBlock, FMT_PARA_KEYS, FMT_CODE_KEYS, FMT_PAGENUM_KEYS, FMT_PBB_KEYS, FMT_TABLE_KEYS, FMT_HEADING_KEYS, FMT_ITEM_KEYS, FMT_LIST_KEYS,
  listItemsForPlan, listGroups, planListMarkers, isItemContLi, pendingAltDrafts,
  getComments: () => (commentsApi ? commentsApi.getComments() : []),
});

// The loaded document's own title and metadata (A17): the save (<doctitle>, dc:Title …) and
// the braille title / running head use them; only a document with none (typed from scratch)
// falls back to its first heading. Replaced on every load; kept across Clear (undoable).
// A NIMAS package (A3) also carries its images as model.resources; those get object URLs
// here so ImageNode can show them (the node itself keeps the package-relative src, so saving
// still writes that path — packaging the bytes back out is A4).
// The document options (field-registry.mjs entries saved as a <meta>, nimas-export.mjs's BANA_DOC_OPTIONS) ride here
// too: kept on the model buildModel returns, so the save writes them and formatDocument (doc.<name>) uses them.
// A plain on/off option is kept as `true` when set; one whose VALUE matters (text, or an explicit false that turns a
// default-on rule off) is kept as loaded.
const DOC_OPTION_KEYS = docOptionFields().filter((f) => f.type === 'bool' && !f.save.some((sv) => sv.off)).map((f) => f.key);
const DOC_OPTION_VALUE_KEYS = docOptionFields().filter((f) => !DOC_OPTION_KEYS.includes(f.key)).map((f) => f.key);
// loadedDocInfo ({ title, metadata, resources, resourceUrls, options }) lives in /web/editor/editor-state.mjs (R33 step 5c);
// replace it with replaceLoadedDocInfo (setLoadedDocInfo(model), below, builds it from a loaded model).
// A loaded file's title (and its document information) is kept apart from the text: it is page 1, line 1 of the braille, and is not
// in the text pane. A user's report (1 Oct 2026, "the uneditable braille lingers from previous stuff"): after Clear, or after deleting
// all the text, the old document's title stayed on line 1 of the new text's braille. Emptying the document starts a new one: the old
// title and document information go (Clear does this too — see btnClear).
function forgetLoadedTitle() {
  if (loadedDocInfo.title == null && loadedDocInfo.metadata == null) return;
  replaceLoadedDocInfo({ ...loadedDocInfo, title: null, metadata: null, titleTyped: false });
}
editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves }) => {
  // A title the user typed into the Title field (feedback item 10) is theirs, and in sight: emptying the text keeps it.
  if (getImporting() || loadedDocInfo.titleTyped || (loadedDocInfo.title == null && loadedDocInfo.metadata == null)) return;
  if (!dirtyElements.size && !dirtyLeaves.size) return;
  const empty = editorState.read(() => $getRoot().getChildren().every((c) => typeof c.getChildren === 'function'
    && c.getTextContent().trim() === '' && c.getChildren().every((k) => $isTextNode(k) || $isLineBreakNode(k))));
  if (empty) forgetLoadedTitle();
});
// Feedback 30 Sep item 10 (Paul, 1 Oct): the document's title in a field above the text. It is page 1's braille title and the
// running heads, and lives outside the text (loadedDocInfo.title, as Book details sets it). The field follows every render while
// it is not being typed in; with no title of its own it says the first heading is used (buildModel's fallback).
const docTitleField = $id('docTitleInput');
// What the Title field does differs by standard (Paul, 2 Oct): in BANA the title is brailled at the top of the first page; in
// UKAAF it is the running head, which starts on braille page 2 — so the label says so, and after a title is typed into a document
// of one page the status explains why the braille has not changed.
let titleHintPending = false;
// F12-4 (Paul, 10 Dec 2026): the label is just "Title"; what the title does for this standard is the field's tooltip (the old long label's words,
// still under the keys doc_title_label and doc_title_label_ukaaf, so every language keeps its translation) and is in Help.
function syncDocTitleLabel() {
  const label = docTitleField && document.querySelector(`label[for="${docTitleField.id}"]`);
  if (!label) return;
  const text = tOr('app.editor.doc_title_short', 'Title');
  if (label.textContent !== text) label.textContent = text;
  const tipKey = settings?.mode === 'ukaaf' ? 'app.editor.doc_title_label_ukaaf' : 'app.editor.doc_title_label';
  const tip = settings?.mode === 'ukaaf' ? tOr(tipKey, 'Title (the running head at the top of each braille page, from page 2)') : tOr(tipKey, 'Title (shown at the top of the braille)');
  for (const el of [label, docTitleField]) {
    if (el.getAttribute('data-i18n-title') !== tipKey) el.setAttribute('data-i18n-title', tipKey);
    if (el.title !== tip) el.title = tip;
  }
}
function syncDocTitleField(model) {
  if (!docTitleField) return;
  syncDocTitleLabel();
  if (document.activeElement !== docTitleField) docTitleField.value = loadedDocInfo.title || '';
  docTitleField.placeholder = loadedDocInfo.title ? '' : (model && model.title
    ? tOr('app.editor.doc_title_placeholder_heading', 'No title of its own: the first heading is used, “{title}”').replace('{title}', model.title)
    : tOr('app.editor.doc_title_placeholder_none', 'Untitled document'));
}
function applyDocTitleField() {
  const v = docTitleField.value.replace(/\s+/g, ' ').trim();
  if (v === (loadedDocInfo.title || '')) return;
  replaceLoadedDocInfo({ ...loadedDocInfo, title: v || null, titleTyped: !!v });
  titleHintPending = !!v;
  setContentChangedSinceClean(true);
  setDocInfoChangedSinceClean(true);
  noteAutosaveChange();   // the title and book details are part of the backup too (A89 step 3)
  clearTranslationCache();
  scheduleRender();
}
// M1 (random-action testing, 14 Nov 2026): the field applies a typed title 500 ms after the last key, so a save, a backup or the
// hand-over to Quick Mode inside that half second missed it. buildModel (which all of them read) now applies a pending title first.
var docTitleTimer = null;   // (var: buildModel may be reached before this line has run)
function flushPendingDocTitle() {
  if (docTitleTimer === null) return;
  clearTimeout(docTitleTimer);
  docTitleTimer = null;
  if (docTitleField) applyDocTitleField();
}
if (docTitleField) {
  docTitleField.addEventListener('input', () => { clearTimeout(docTitleTimer); docTitleTimer = setTimeout(() => { docTitleTimer = null; applyDocTitleField(); }, 500); });
  docTitleField.addEventListener('change', () => { clearTimeout(docTitleTimer); docTitleTimer = null; applyDocTitleField(); });
  docTitleField.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); docTitleField.blur(); } });
}
// K35: a table cell's own picture (an imgnote segment, format/cell-dom.mjs) shows a thumbnail
// the same way ImageNode.createDOM resolves a graphic block's src above: the package's own
// object URL when it is one of this document's resources, else the src itself when it is
// already displayable (a data:/http(s):/blob: URL) — null (no thumbnail, chip + text only)
// for a package-relative path this document has no resource for.
const resolveCellImgSrc = (src) => loadedDocInfo.resourceUrls.get(src) || (/^(data:image\/|https?:|blob:)/i.test(src || '') ? src : null);
function setLoadedDocInfo(model) {
  const title = model && model.title != null ? String(model.title).trim() : '';
  for (const url of loadedDocInfo.resourceUrls.values()) URL.revokeObjectURL(url);
  const resources = Array.isArray(model && model.resources) ? model.resources : [];
  const resourceUrls = new Map();
  for (const r of resources) {
    if (!r || !r.path || !r.bytes) continue;
    resourceUrls.set(r.path, URL.createObjectURL(new Blob([r.bytes], { type: r.mime || 'application/octet-stream' })));
  }
  replaceLoadedDocInfo({
    title: title || null,
    metadata: model && model.metadata && typeof model.metadata === 'object' ? model.metadata : null,
    resources, resourceUrls,
    options: {
      ...Object.fromEntries(DOC_OPTION_KEYS.filter((k) => model && model[k]).map((k) => [k, true])),
      ...Object.fromEntries(DOC_OPTION_VALUE_KEYS.filter((k) => model && model[k] !== undefined && model[k] !== null).map((k) => [k, model[k]])),
    },
  });
}

// Save/Ctrl+S writes a NIMAS package (A4) — not a bare .xml — once the loaded document either
// carries package resources (images/PDF) or was itself imported from a package (A3), so a
// package round-trips without the user having to remember to pick "NIMAS package" by hand.
function saveFormat() {
  return (loadedDocInfo.resources.length || loadedDocInfo.metadata?.package) ? 'package' : 'xml';
}

// S5d (S2-Q1, Paul 15 Oct 2026): every save reads the LIVE document, as the NIMAS save does - the document as it is in the editor this
// instant, after the picture descriptions still being typed are put into it - never lastModel, which is the model of the last render
// and can be one edit behind. (The txt, md, html, docx and json writers used lastModel.)
function liveDocumentModel() {
  commitPendingCardDrafts();
  let doc = null;
  editor.getEditorState().read(() => { doc = mergeListItemBlocks(buildModel()); });
  return doc || lastModel || { title: null, blocks: [] };
}

// ---- toolbar state ----
function refreshToolbar(explicitTarget) {
  editor.getEditorState().read(() => {
    const sel = $getSelection();
    let block = 'p', b = false, i = false, u = false, strike = false, script = false, g1 = false, sup = false, sub = false;   // sup, sub: F12-9, the more-formatting menu's Superscript and Subscript   // g1: WL3, the grade 1 mark (Lexical's 'code' format)

    // 1. Unconditionally sync bold / italic / underline / strikethrough / script from Lexical selection
    if ($isRangeSelection(sel)) {
      b = sel.hasFormat('bold');
      i = sel.hasFormat('italic');
      u = sel.hasFormat('underline');
      strike = sel.hasFormat('strikethrough');
      g1 = sel.hasFormat('code');
      sup = sel.hasFormat('superscript');
      sub = sel.hasFormat('subscript');
      // K5: no Lexical format bit for script, so — like the DOM fallback below — this checks
      // every selected text node's own style (sel.getNodes() covers a collapsed selection's
      // one node too, matching hasFormat's own all-or-nothing semantics for the other three).
      { const tns = sel.getNodes().filter($isTextNode); script = tns.length > 0 && tns.every((n) => hasScript(n)); }
      if (sel.isCollapsed()) {
        const anchorNode = sel.anchor.getNode();
        if (anchorNode && $isTextNode(anchorNode)) {
          b = anchorNode.hasFormat('bold');
          i = anchorNode.hasFormat('italic');
          u = anchorNode.hasFormat('underline');
          strike = anchorNode.hasFormat('strikethrough');
          g1 = anchorNode.hasFormat('code');
          sup = anchorNode.hasFormat('superscript');
          sub = anchorNode.hasFormat('subscript');
          script = hasScript(anchorNode);
        }
      }
    } else if (lastActiveEditorSelection?.anchorKey) {
      const node = $getNodeByKey(lastActiveEditorSelection.anchorKey);
      if (node && $isTextNode(node)) {
        b = node.hasFormat('bold');
        i = node.hasFormat('italic');
        u = node.hasFormat('underline');
        strike = node.hasFormat('strikethrough');
        g1 = node.hasFormat('code');
        sup = node.hasFormat('superscript');
        sub = node.hasFormat('subscript');
        script = hasScript(node);
      }
    } else {
      const domSel = window.getSelection();
      const activeDomNode = (explicitTarget && editorEl.contains(explicitTarget))
        ? explicitTarget
        : ((domSel && domSel.anchorNode && editorEl.contains(domSel.anchorNode))
          ? (domSel.anchorNode.nodeType === 1 ? domSel.anchorNode : domSel.anchorNode.parentElement)
          : ((document.activeElement && editorEl.contains(document.activeElement))
            ? document.activeElement
            : null));

      // DOM fallback for bold/italic/underline/strikethrough/script ONLY when no Lexical selection available
      if (activeDomNode) {
        if (activeDomNode.closest('b, strong, .ed-b') || activeDomNode.style?.fontWeight === 'bold') b = true;
        if (activeDomNode.closest('i, em, .ed-i') || activeDomNode.style?.fontStyle === 'italic') i = true;
        if (activeDomNode.closest('u, ins, .ed-u') || activeDomNode.style?.textDecoration?.includes('underline')) u = true;
        if (activeDomNode.closest('s, strike, del, .ed-s') || activeDomNode.style?.textDecoration?.includes('line-through')) strike = true;
        if (activeDomNode.closest('[style*="--bana-script"]')) script = true;
        if (activeDomNode.closest('.ed-g1')) g1 = true;
        if (activeDomNode.closest('sup')) sup = true;
        if (activeDomNode.closest('sub')) sub = true;
      }
    }

    const domSel = window.getSelection();
    const activeDomNode = (explicitTarget && editorEl.contains(explicitTarget))
      ? explicitTarget
      : ((domSel && domSel.anchorNode && editorEl.contains(domSel.anchorNode))
        ? (domSel.anchorNode.nodeType === 1 ? domSel.anchorNode : domSel.anchorNode.parentElement)
        : ((document.activeElement && editorEl.contains(document.activeElement))
          ? document.activeElement
          : null));

    // 2. Resolve block style: Innermost-first from Lexical AST if range selection available
    let detectedBlock = null;
    if ($isRangeSelection(sel)) {
      let node = sel.anchor.getNode();
      let hasContainer = false;
      while (node && node !== $getRoot()) {
        if ($isTableNode(node)) {
          detectedBlock = (typeof node.getFormat === 'function' && node.getFormat() === 'listed') ? 'table-listed' : 'table-spatial';
          break;
        }
        if ($isHeadingNode(node)) {
          detectedBlock = node.getTag().toLowerCase();
          break;
        }
        if ($isListNode(node)) {
          const lKind = (typeof node.getListKind === 'function' ? node.getListKind() : null) || (typeof node.getBanaStyle === 'function' ? node.getBanaStyle() : null);
          detectedBlock = lKind || node.getListType() || 'bullet';
          break;
        }
        if ($isQuoteNode(node)) {
          detectedBlock = 'quote';
          break;
        }
        if ($isBreakNode(node)) {
          detectedBlock = 'break';
          break;
        }
        if ($isPrintPageNode(node)) {
          detectedBlock = 'print-page';
          break;
        }
        if (typeof node.getBanaStyle === 'function') {
          const bs = node.getBanaStyle();
          if (bs && bs !== 'body' && bs !== 'sidebar') {
            detectedBlock = bs;
            break;
          }
        }
        if ($isSidebarNode(node)) {
          hasContainer = true;
        }
        node = node.getParent ? node.getParent() : null;
      }
      if (!detectedBlock && hasContainer) {
        detectedBlock = 'sidebar';
      }
    } else if (lastActiveEditorSelection?.anchorKey) {
      let node = $getNodeByKey(lastActiveEditorSelection.anchorKey);
      let hasContainer = false;
      while (node && node !== $getRoot()) {
        if ($isTableNode(node)) {
          detectedBlock = (typeof node.getFormat === 'function' && node.getFormat() === 'listed') ? 'table-listed' : 'table-spatial';
          break;
        }
        if ($isHeadingNode(node)) {
          detectedBlock = node.getTag().toLowerCase();
          break;
        }
        if ($isListNode(node)) {
          const lKind = (typeof node.getListKind === 'function' ? node.getListKind() : null) || (typeof node.getBanaStyle === 'function' ? node.getBanaStyle() : null);
          const rawType = (typeof node.getListType === 'function' ? node.getListType() : null);
          detectedBlock = lKind || rawType || 'bullet';   // a plain list reports as 'plain', not 'index'
          break;
        }
        if ($isQuoteNode(node)) {
          detectedBlock = 'quote';
          break;
        }
        if ($isBreakNode(node)) {
          detectedBlock = 'break';
          break;
        }
        if ($isPrintPageNode(node)) {
          detectedBlock = 'print-page';
          break;
        }
        if (typeof node.getBanaStyle === 'function') {
          const bs = node.getBanaStyle();
          if (bs && bs !== 'body' && bs !== 'sidebar') {
            detectedBlock = bs;
            break;
          }
        }
        if ($isSidebarNode(node)) {
          hasContainer = true;
        }
        node = node.getParent ? node.getParent() : null;
      }
      if (!detectedBlock && hasContainer) {
        detectedBlock = 'sidebar';
      }
    }

    // 3. If not detected from Lexical AST (e.g. focused on custom widget input), resolve from DOM innermost first
    if (!detectedBlock && activeDomNode && editorEl.contains(activeDomNode) && activeDomNode !== editorEl) {
      const tableEl = activeDomNode.closest('.doc-table-block, .emboss-table-card, .editor-table-widget, table') || (activeDomNode.classList.contains('table-cell-input') ? activeDomNode : null);
      if (tableEl) {
        const be = activeDomNode.closest('[data-block-idx]');
        const bi = be ? Number(be.dataset.blockIdx) : NaN;
        const bModel = !Number.isNaN(bi) ? lastModel?.blocks?.[bi] : null;
        const format = bModel?.format || bModel?.style || 'spatial';
        detectedBlock = (format === 'listed' || format === 'table-listed') ? 'table-listed' : 'table-spatial';
      } else {
        // Check innermost styled element first (excluding sidebar container)
        const banaEl = activeDomNode.closest('[data-bana-style]:not(aside):not(.emboss-sidebar-card):not(.emboss-box-card)');
        if (banaEl) {
          const bs = banaEl.dataset.banaStyle;
          detectedBlock = bs;
        } else {
          const hEl = activeDomNode.closest('h1, h2, h3, h4, h5, h6');
          if (hEl) {
            detectedBlock = hEl.tagName.toLowerCase();
          } else {
            const listEl = activeDomNode.closest('ul, ol');
            if (listEl) {
              const lk = listEl.dataset.listKind || listEl.dataset.banaStyle;
              const rawType = listEl.dataset.listType;
              detectedBlock = lk || (rawType === 'plain' ? 'plain' : (listEl.tagName === 'OL' ? 'number' : 'bullet'));
            } else if (activeDomNode.closest('blockquote')) {
              detectedBlock = 'quote';
            } else if (activeDomNode.closest('.doc-break')) {
              detectedBlock = 'break';
            } else if (activeDomNode.closest('.doc-print-page')) {
              detectedBlock = 'print-page';
            } else {
              // If no inner style, check if inside sidebar container
              const sidebarEl = activeDomNode.closest('aside, .emboss-sidebar-card, .emboss-box-card, [data-bana-style="sidebar"]');
              if (sidebarEl) {
                detectedBlock = 'sidebar';
              }
            }
          }
        }
      }
    }

    block = detectedBlock || 'p';

    if ($id('blockStyle')) syncStyleOptionVisibility(allBlockStyleOptions.some((o) => o.value === block) ? block : 'p');
    const si = $id('styleInspector');
    if (si) {
      // only when its words change: it is a polite live region, and rewriting it with the same words may make a screen reader say it again
      // at every key press (tester feedback of 14 Nov 2026, item 3)
      const badge = formatStyleInspectorBadge(block, settings.profile || settings.mode || 'bana', uiText);
      if (si.textContent !== badge) si.textContent = badge;
    }
    $id('btnBold')?.setAttribute('aria-pressed', String(b));
    $id('btnItalic')?.setAttribute('aria-pressed', String(i));
    // F12-9: Underline, Strikethrough, Script, Superscript and Subscript are items of the more-formatting menu now (role menuitemcheckbox: the tick is aria-checked)
    $id('btnUnderline')?.setAttribute('aria-checked', String(u));
    $id('btnStrike')?.setAttribute('aria-checked', String(strike));
    $id('btnScript')?.setAttribute('aria-checked', String(script));
    $id('btnSuperscript')?.setAttribute('aria-checked', String(sup));
    $id('btnSubscript')?.setAttribute('aria-checked', String(sub));
    $id('btnGrade1')?.setAttribute('aria-pressed', String(g1));

    // F12-12: Blocked paragraph and Directions are rows of the style menu now; it reads their state when it opens (layoutState).
    document.body.classList.toggle('std-ukaaf', settings.mode === 'ukaaf');   // the front-matter "p" mark is BANA only (CSS)

    // Check if caret/selection is inside a list item to update Indent/Outdent buttons
    let activeLi = null;
    if ($isRangeSelection(sel)) {
      let n = sel.anchor.getNode();
      while (n && n !== $getRoot()) {
        if ($isListItemNode(n)) { activeLi = n; break; }
        n = n.getParent ? n.getParent() : null;
      }
    } else if (lastActiveEditorSelection?.anchorKey) {
      let n = $getNodeByKey(lastActiveEditorSelection.anchorKey);
      while (n && n !== $getRoot()) {
        if ($isListItemNode(n)) { activeLi = n; break; }
        n = n.getParent ? n.getParent() : null;
      }
    } else if (activeDomNode && editorEl.contains(activeDomNode)) {
      const liEl = activeDomNode.closest('li');
      if (liEl) {
        const lvl = parseInt(liEl.dataset.level || '0', 10) || 0;
        activeLi = { getLevel: () => lvl };
      }
    }
    const curLevel = activeLi ? (activeLi.getLevel() || 0) : 0;
    const btnIndent = $id('btnIndent');
    const btnOutdent = $id('btnOutdent');
    if (btnIndent) btnIndent.disabled = !activeLi || (curLevel >= 4);
    if (btnOutdent) btnOutdent.disabled = !activeLi || (curLevel <= 0);
  });
  // Layout is greyed out where the dialog has nothing to offer this user (Paul, 24 Sep). Not re-judged while focus is
  // in the toolbar itself (the table check reads the focused cell, and pressing the button must not disable it).
  const btnFmt = $id('btnBrailleFmt');
  if (btnFmt && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('.toolbar'))) {
    btnFmt.disabled = !bfHasTarget();
  }
}

// Feedback 30 Sep, item 6 (Paul, 1 Oct): the Settings dialog's "Page size preset" list shows the size in use (or "Custom size"),
// the current standard's sizes first (settings.mjs fillPageSizeSelect).
function syncPageSizeSelect() {
  fillPageSizeSelect($id('set-pageSize'), $id('set-mode')?.value || settings.mode, $id('set-cells')?.value ?? settings.cells, $id('set-lines')?.value ?? settings.lines, t);
}

// ---- live braille render (honours the shared settings) ----
const { render, scheduleRender, renderPending, renderSettled, currentOutput, waitForCurrentOutput, refuseOutput, settingsState, currentFormatOpts, activateTable, clearTranslationCache, relaxedProfileNow, getEffectiveCellW, proofreadCache, getActiveTable, getBrailleCellW, setBrailleCellW, getIsManualZoom, setIsManualZoom, setEngineLoading, getRenderFailure, getRenderedSettingsState, renderTimerPending, renderSoon, clearRenderTimer } = createRender({
  editor, brailleEl, $id, setStatus, tOr, announce, commitPendingCardDrafts, buildModel, getCurrentBrailleTab, drawMonarchEmulator, drawDotPadEmulator,
  titleFieldShown, refreshLibraryCardsIfTargetChanged, syncDocTitleField, syncSymPages, syncTitlePages, refreshAllTableBadges, annotateRows, updateCaretLocation,
  getCurrentStatusText: () => currentStatusText, getTitleHintPending: () => titleHintPending, setTitleHintPending: (v) => { titleHintPending = v; }, getReader: () => reader, getReadingBlock: (...a) => getReadingBlock(...a),
  // created later in the file (block-linking, word-linking, proof-warnings, notices): looked up when a render runs, as before
  setLastKeys: (...a) => setLastKeys(...a), linkCursor: (...a) => linkCursor(...a), tagPrintBlocks: (...a) => tagPrintBlocks(...a), getCellText: (...a) => getCellText(...a),
  buildCellText: (...a) => { buildCellText(...a); commentsApi?.afterRender(a[0]); }, syncCaretWithBraille: (...a) => syncCaretWithBraille(...a), updateWarningsUI: (...a) => updateWarningsUI(...a),
  runProofread: (...a) => runProofread(...a), updateSymbolNotice: (...a) => updateSymbolNotice(...a),
});
editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves }) => {
  refreshToolbar();
  linkCursor();
  try {
    editorState.read(() => {
      const sel = $getSelection();
      if ($isRangeSelection(sel) && sel.anchor.key !== 'root') {
        lastActiveEditorSelection = {
          anchorKey: sel.anchor.key,
          anchorOffset: sel.anchor.offset,
          focusKey: sel.focus.key,
          focusOffset: sel.focus.offset,
        };
      }
    });
  } catch (_) {}
  // Only re-render when the CONTENT changed. A selection-only update (clicking to
  // place the caret) must NOT re-render — that rebuilds the braille DOM and would
  // wipe a just-made word/cell link highlight (it flashed then vanished before).
  if (dirtyElements.size > 0 || dirtyLeaves.size > 0) {
    clearWordLink();
    scheduleRender();
  }
});

// ---- print ↔ braille linking and synchronized scrolling: web/editor/block-linking.mjs (R33 step 10) ----
// Created here, where the code stood, so the six pane listeners register in the same order. The word/cell-level linking below stays in this file.
const { tagPrintBlocks, linkCursor, linkByBlock, isElementVisibleIn, cancelScrollSync, syncBrailleToEditor, getLastKeys, setLastKeys, getLastLinkedBlock, setLastLinkedBlock, markProgrammaticScroll, quietUserInteraction } = createBlockLinking({
  editor, editorEl, brailleEl, clearWordLink: (...a) => clearWordLink(...a), getCurrentBrailleTab, drawMonarchEmulator, drawDotPadEmulator, getReader: () => reader,   // clearWordLink: word-linking.mjs, created just below (R33 step 13)
});
export { cancelScrollSync };

// ---- audio feedback (self-voicing oscillator chime) ----
let dingCtx = null;
function ding() {
  try {
    dingCtx = dingCtx || new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    if (dingCtx.state === 'suspended') dingCtx.resume();
    const t = dingCtx.currentTime;
    const gain = dingCtx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.04, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);
    gain.connect(dingCtx.destination);
    const osc = dingCtx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.setValueAtTime(1174, t + 0.08);
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + 0.22);
  } catch { /* audio is optional */ }
}

// ---- word / cell-level linking (down to the cell), the explanation bar's rule explanation and the caret sync: web/editor/word-linking.mjs (R33 step 13) ----
// Created here, where the code stood: the dialog guard, the explanation bar's typing and size-grab listeners, the two ResizeObservers and the pane click handlers register in the same order as before.
let sixkeyBox = null;   // X9 / W16: the six-key run box (set up beside the six-key input, below); while it owns the explanation bar a word's explanation waits
const { HL_API, setHl, delHl, buildCellText, getCellText, printUnitEl, handleTableCellEvent, wordRangeAt, alignPrint, domToModel, charRangeInEl, domOffsetOfNode,
  applyExplanationBarVisibility, typingHold, noteTyping, showIdleStatus, clearWordLink, highlightWord, showRuleInfo, handleMathFieldSelect, leaveMathHighlight,
  syncCaretWithBraille, describeCaretWord, getActiveWordHighlight, getActiveCaretLine, getActiveCaretCol } = createWordLinking({
  editor, editorEl, brailleEl, tOr, announce,
  escapeHtml: (s) => escapeHtml(s), mathSpeech: (...a) => mathSpeech(...a), updatePrintToc: (...a) => updatePrintToc(...a),   // consts made below
  refreshToolbar, updateCaretLocation, updateDocStatsVisibility, scrollWithin, mathFieldIn, mathTargetFor, relaxedProfileNow, isTableCellEl,
  getActiveTable, getBrailleCellW, getIsManualZoom, getCurrentStatusText: () => currentStatusText, getSixkeyBox: () => sixkeyBox,
  getCurrentBrailleTab, drawMonarchEmulator, drawDotPadEmulator,
  linkByBlock, isElementVisibleIn, cancelScrollSync, markProgrammaticScroll, quietUserInteraction, setLastLinkedBlock, getLastKeys,
});
// ---- X7 (Paul, 5 Dec 2026): proofreader comments: web/editor/comments.mjs ----
commentsApi = createComments({
  editor, $getRoot, $getSelection, $isRangeSelection, $isTextNode, $getNodeByKey, announce, setStatus, tOr, editorEl, brailleEl,
  getModel: () => lastModel, getTrace: () => lastTrace, getPageStarts: () => lastPageLineStarts, transcriberToolsOn,
  getAuthor: () => settings.commentAuthor || '', getDocTitle: () => (lastModel && lastModel.title) || loadedDocInfo.title || '',
  onStoreChanged: () => { setContentChangedSinceClean(true); setDocInfoChangedSinceClean(true); noteAutosaveChange(); scheduleRender(); },
  saveBlob: (blob, name) => { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); },
  getActiveWordHighlight, printUnitEl, charRangeInEl, getCellText,
});
window.__comments = commentsApi;   // tests
// ---- Table of Contents print preview in editor (Expandable / Collapsible): web/editor/toc-preview.mjs (R33 step 2) ----
const { updatePrintToc } = createTocPreview({ editor, editorEl, $getNodeByKey, getLastModel: () => lastModel, getLastKeys, scrollWithin, linkByBlock, t, escapeHtml: (s) => escapeHtml(s) });
window.syncCaretWithBraille = syncCaretWithBraille;

// F9 item K (tests): for every (block, unit) with a flat text, do the print offsets and the model's agree? Direction A: for every word of the
// flat text (wordRangeAt), the print Range charRangeInEl gives covers exactly that word. Direction B: for characters of the print text
// (every `stride`-th), the offset domOffsetOfNode gives is the same character in the flat text. `limit` units at most, every
// `unitStride`-th unit. Returns counts and the first mismatches.
window.__printLinkCheck = ({ unitStride = 1, stride = 7, limit = Infinity, maxReport = 40 } = {}) => {
  const norm = (x) => String(x).replace(/\s+/g, ' ');
  const cellText = getCellText();
  const res = { units: 0, skipped: 0, words: 0, charsChecked: 0, badWords: 0, badChars: 0, mismatches: [] };
  const keys = Object.keys(cellText);
  for (let k = 0; k < keys.length && res.units < limit; k += unitStride) {
    const key = keys[k]; const text = cellText[key];
    if (text == null || !String(text).trim()) continue;
    const [bi, ui] = key.split(':').map(Number);
    const el = printUnitEl(bi, ui);
    if (!el || (el.getAttribute && el.getAttribute('data-block-idx') != null && lastModel?.blocks?.[bi]?.type && !['para', 'paragraph', 'heading', 'list', 'quote', 'title'].includes(lastModel.blocks[bi].type))) { res.skipped++; continue; }
    res.units++;
    // direction A
    let pos = 0;
    while (pos < text.length) {
      if (/\s/.test(text[pos])) { pos++; continue; }
      const [ws, we] = wordRangeAt(text, pos);
      if (we <= pos) { pos++; continue; }
      res.words++;
      const r = charRangeInEl(el, ws, we, text);
      const got = r ? norm(r.toString()) : null, want = norm(text.slice(ws, we));
      if (got === null) { const al = alignPrint(el, text); let allHidden = !!al; for (let q = ws; al && q < we; q++) if (al.m2d[q] >= 0) allHidden = false; if (allHidden) { res.hiddenWords = (res.hiddenWords || 0) + 1; pos = we; continue; } }   // a word print does not show (a hidden bullet): nothing to highlight, not an error
      if (got !== want) { res.badWords++; if (res.mismatches.length < maxReport) res.mismatches.push({ key, kind: 'word', want, got, ws, we, type: lastModel?.blocks?.[bi]?.type, dom: norm(el.textContent).slice(0, 70), model: String(text).slice(0, 70) }); }
      pos = we;
    }
    // direction B
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (n.parentElement?.closest('.math-embed, math-field, .cell-math-chip')) continue;
      const v = n.nodeValue;
      for (let i = 0; i < v.length; i += stride) {
        if (/\s/.test(v[i])) continue;
        res.charsChecked++;
        const m = domToModel(el, domOffsetOfNode(el, n, i), text);
        if (text[m] !== v[i]) { res.badChars++; if (res.mismatches.length < maxReport) res.mismatches.push({ key, kind: 'char', dom: v[i], model: text[m], off: m, ctx: v.slice(Math.max(0, i - 8), i + 8) }); }
      }
    }
  }
  return res;
};

// ---- transparency: hovering a braille line shows the text it came from ----
function blockDisplayText(b) {
  if (!b) return '';
  if (b.type === 'heading' || b.type === 'title') return (b.text || '').replace(/\n/g, ' ');
  if (b.type === 'indicator') return b.kind === 'asterism' ? '⁂ ⁂ ⁂' : '* * *';
  if (b.type === 'list') return (b.items || []).map((it) => it.text).join(' • ');
  if (b.type === 'para') {
    if (b.segments) return b.segments.map((s) => (s.type === 'math' ? '⟨maths⟩' : (s.text || ''))).join('');
    return b.text || '';
  }
  return '';
}
function annotateRows(model) {
  brailleEl.querySelectorAll('.brl-row[data-block]').forEach((row) => {
    const t = blockDisplayText(model.blocks[Number(row.dataset.block)]);
    if (t) row.title = t;
  });
}

// ---- round-trip proofread badge and transcription warnings ----
// Moved to web/editor/proof-warnings.mjs (R33 step 9, docs/editor-split-plan.md section 13). Created here, where the code was. The proof badge's
// click handler (in the start-up block below) stays in editor.mjs and uses proofIssuesNow; the warnings' handlers are registered by wireWarnings().
const { runProofread, updateWarningsUI, maybeShowExportWarningNotice, proofIssuesNow, isProofBusy, wireWarnings } = createProofWarnings({
  editorEl, printUnitEl, charRangeInEl, HL_API, setHl, delHl, scrollWithin, proofreadCache, announce, tOr,
});
window.proofreadBusy = () => isProofBusy();      // tests read it
if (typeof window !== 'undefined') { window.updateWarningsUI = updateWarningsUI; window.lastWarnings = lastWarnings; }

const escapeHtml = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// A list is numbered when the model says so or any item carries a marker
// (buildModel puts numbering in item.marker; b.ordered is never set there).
function isOrderedList(b) {
  return !!(b && (b.ordered || (b.items || []).some((it) => it && it.marker)));
}

// The SVG sanitiser (sanitizeSvgMarkup and its CSS scoping helpers; S1 audit #23) is in web/editor/graphic-card.mjs (R33 step 24).

// ---- six-key (Perkins) braille input, the print it replaced, and the run box: web/editor/sixkey-input.mjs (R33 step 7) ----
// Created here, where the code was: its keydown/keyup (capture), focusout, button click, the box's update listener and the Ctrl/Cmd+Alt+P key
// register in the same order as before. `sixkeyBox` (declared by the explanation bar, above) is read there; `toggleSixKey` and `applySixKeyInput`
// are called at start-up (below). SixKeyNode stays in this file until the nodes move.
const sixkeyInput = createSixKeyInput({
  editor, editorEl, $createSixKeyNode, $isSixKeyNode, $isMathNode, $createMathNode, $isTextNode, $isElementNode, $createLineBreakNode, $isLineBreakNode,
  getActiveTable, noteTyping, typingHold, showIdleStatus, announce, tOr,
});
const { toggleSixKey, applySixKeyInput } = sixkeyInput;
sixkeyBox = sixkeyInput.sixkeyBox;
window.__sixkeyBox = sixkeyBox;   // tests

// ---- read aloud (TTS) with karaoke highlight ----
// speakMath: plain spoken text (fallback). mathSpeech: SumIt's engine →
// { spokenText, atomMap, wrappedLatex } so the reader can light up each equation term.
const speakMath = (latex) => { try { return globalThis.MathLive?.convertLatexToSpeakableText?.(latex) || 'equation'; } catch { return 'equation'; } };
// F12-5 (Paul, 10 Dec 2026): the words are MathCAT's (the engine that brailles the equation), in the language of the voice that is speaking - `language`, else the reading voice
// chosen in Settings, else the interface language - English where MathCAT has no speech rules for it. SumIt's engine (with its term-by-term highlight map) and MathLive's English
// words are the fallback for an equation MathCAT cannot speak or before it has loaded. MathCAT speech has no atom map, so the equation is marked as a whole while it is read.
const mathSpeech = (latex, language) => {
  const said = mathCatSpeech(latex, language || pickVoice(settings.ttsVoice)?.lang || undefined);
  if (said) return { spokenText: said, atomMap: [], wrappedLatex: '' };
  try { if (globalThis.generateMathSpeech) { const r = globalThis.generateMathSpeech(latex); if (r && r.spokenText) return r; } } catch (e) { console.warn('generateMathSpeech:', e); }
  return { spokenText: speakMath(latex), atomMap: [], wrappedLatex: '' };
};
// ---- the rest of read aloud and Proofread braille aloud: web/editor/read-aloud.mjs (R33 step 6) ----
// Created here, where the code was: its listeners (Read button, double-click a braille line, typing stops a read; Proofread button, Escape, clicks, typing)
// register in the same order as before. `reader` and `readingBlock` are read by render() and the scroll-sync, `updateReadButtons` at start-up.
const { reader, getReadingBlock, getEqCtrl, updateReadButtons, onReadClick, isProofreading } = createReadAloud({
  editor, editorEl, brailleEl, buildModel, mathSpeech, getLastKeys, getCellText,
  getActiveWordHighlight, getActiveTable, getCurrentStatusText: () => currentStatusText,
  printUnitEl, buildMathIn, charRangeInEl, setHl, delHl, scrollWithin, isElementVisibleIn, highlightWord, clearWordLink, linkByBlock,
  syncCaretWithBraille, renderPending, renderSettled, setStatus, announce, tOr, pickVoice: (...a) => pickVoice(...a),
});
window.__proofreadActive = () => isProofreading();   // tests

// ---- reading voice + speed (persisted): web/editor/reading-voice.mjs (R33 step 2) ----
const { pickVoice, wireReadingControls } = createReadingVoice({ getSettings: () => settings, updateSettings: (patch) => { setSettings(saveSettings(patch)); }, reader, t, speechAvailable });

// highlight the Maths button (accent blue) while the caret is inside a math-field
// — the "maths mode on" indicator. Document-level so it catches focus into any
// equation regardless of when it was mounted (math-field uses a shadow DOM).
document.addEventListener('focusin', (e) => {
  const inMath = !!(e.target && e.target.closest && e.target.closest('math-field'));
  $id('btnMath').setAttribute('data-in-math', String(inMath));   // cleanup batch item 5: a visual state only; a menu item (role=menuitem) may not carry aria-pressed
});

// ---- keyboard shortcuts (every action is also reachable via Tab + arrow keys) ----
// ⌘/Ctrl+B/I/U handled by Lexical rich-text. These add the custom actions; each
// button also carries aria-keyshortcuts and the set is listed in Help.
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (document.querySelector('dialog[open]')) return;              // don't fire while a dialog is up
  const k = (e.key || '').toLowerCase();
  const go = (id) => { e.preventDefault(); $id(id)?.click(); };
  if (!e.shiftKey && k === 'e') return go('btnMath');              // insert equation
  if (e.shiftKey && k === 'k') return go('btnSixKey');             // six-key braille input
  if (e.shiftKey && (e.code === 'Space' || k === ' ')) return go('btnRead');   // read aloud / stop
  if (e.shiftKey && (k === '=' || k === '+')) return go('brlLarger');          // braille bigger
  if (e.shiftKey && (k === '-' || k === '_')) return go('brlSmaller');         // braille smaller
  if (e.shiftKey && k === 'd') { e.preventDefault(); describeCaretWord(); }    // describe braille at the caret
  if (e.shiftKey && k === 'l' && !e.altKey && transcriberToolsOn()) return go('btnProofread');   // proofread the braille aloud, or stop (a transcriber tool)
});

// ---- ARIA toolbar and responsive toolbar fit: web/editor/toolbar-fit.mjs (R33 step 2) ----
const { initToolbar } = createToolbarFit({ refreshBlockStyleLabels });

// ---- What the slash commands, the Insert menu and the style menu call (the popover itself is web/editor/slash-menu.mjs, R33 step 11; the command table SLASH_COMMANDS is further down) ----
// setBlockStyle, setSetting and insertTextAtCaret, the formula list and its dialog, openGraphicDialog (the tactile graphics library), the Graph dialog, and the insert functions for the sidebar box, the title, transcriber-note and symbols pages and tables.
function setBlockStyle(val) {
  const norm = (val === 'ul') ? 'bullet' : (val === 'ol') ? 'number' : (val || 'p');
  if ($id('blockStyle')) syncStyleOptionVisibility(norm);
  applyBlockStyle(norm);
}

function setSetting(id, val) {
  const el = $id(id);
  if (el) {
    el.value = val;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function insertTextAtCaret(text) {
  if (typeof text !== 'string') return;
  try {
    editor.update(() => {
      const sel = $getSelection();
      if ($isRangeSelection(sel)) {
        sel.insertText(text);
      } else {
        const root = $getRoot();
        const p = $createParagraphNode();
        p.append($createTextNode(text));
        root.append(p);
      }
    });
  } catch (e) {
    console.warn('insertTextAtCaret recovery:', e);
  }
  editor.focus();
}

const FORMULA_TEMPLATES = [
  {
    id: 'frac',
    title: 'Fraction',
    desc: 'Numerator over denominator',
    speech: 'Fraction template: numerator over denominator. Use Tab to move between fields.',
    latex: '\\frac{\\placeholder{a}}{\\placeholder{b}}',
    keywords: ['frac', 'fraction', 'division', 'ratio', 'over'],
    icon: '½'
  },
  {
    id: 'sqrt',
    title: 'Square Root',
    desc: 'Radical of expression',
    speech: 'Square root of placeholder. Use Tab to edit.',
    latex: '\\sqrt{\\placeholder{x}}',
    keywords: ['sqrt', 'square root', 'root', 'radical'],
    icon: '√'
  },
  {
    id: 'nroot',
    title: 'n-th Root',
    desc: 'Root with custom index',
    speech: 'n-th root: index n of placeholder.',
    latex: '\\sqrt[\\placeholder{n}]{\\placeholder{x}}',
    keywords: ['nroot', 'root', 'radical', 'cube root'],
    icon: '∛'
  },
  {
    id: 'quad',
    title: 'Quadratic Formula',
    desc: 'x = (-b ± √(b² - 4ac)) / 2a',
    speech: 'Quadratic Formula: x equals fraction, negative b plus or minus square root of b squared minus 4 a c, all over 2 a.',
    latex: 'x = \\frac{-\\placeholder{b} \\pm \\sqrt{\\placeholder{b}^2 - 4\\placeholder{a}\\placeholder{c}}}{2\\placeholder{a}}',
    keywords: ['quad', 'quadratic', 'algebra', 'roots', 'polynomial'],
    icon: 'x='
  },
  {
    id: 'matrix2',
    title: '2×2 Matrix',
    desc: 'Two by two bracketed matrix',
    speech: 'Two by two Matrix: row 1, a, b; row 2, c, d.',
    latex: '\\begin{pmatrix} \\placeholder{a} & \\placeholder{b} \\\\ \\placeholder{c} & \\placeholder{d} \\end{pmatrix}',
    keywords: ['matrix', 'matrix2', 'linear algebra', 'array', 'grid'],
    icon: '⊞'
  },
  {
    id: 'matrix3',
    title: '3×3 Matrix',
    desc: 'Three by three bracketed matrix',
    speech: 'Three by three Matrix: 3 rows and 3 columns.',
    latex: '\\begin{pmatrix} \\placeholder{a} & \\placeholder{b} & \\placeholder{c} \\\\ \\placeholder{d} & \\placeholder{e} & \\placeholder{f} \\\\ \\placeholder{g} & \\placeholder{h} & \\placeholder{i} \\end{pmatrix}',
    keywords: ['matrix3', 'matrix', '3x3', 'linear algebra', 'array'],
    icon: '▦'
  },
  {
    id: 'vector',
    title: 'Column Vector',
    desc: 'Two-element vertical column vector',
    speech: 'Column Vector: vertical vector with elements x and y.',
    latex: '\\begin{pmatrix} \\placeholder{x} \\\\ \\placeholder{y} \\end{pmatrix}',
    keywords: ['vector', 'column', 'matrix', 'linear algebra'],
    icon: 'v⃗'
  },
  {
    id: 'determ',
    title: 'Determinant',
    desc: '2×2 matrix determinant',
    speech: 'Determinant of 2 by 2 matrix: vertical bars a, b; c, d.',
    latex: '\\begin{vmatrix} \\placeholder{a} & \\placeholder{b} \\\\ \\placeholder{c} & \\placeholder{d} \\end{vmatrix}',
    keywords: ['determ', 'determinant', 'matrix', 'modulus'],
    icon: '|A|'
  },
  {
    id: 'table_func',
    title: 'Function Value Table (Maths)',
    desc: 'Two-column x vs f(x) vertical data table',
    speech: 'Function value table: header x and f of x, followed by data rows.',
    latex: '\\begin{array}{c|c} \\placeholder{x} & \\placeholder{f(x)} \\\\ \\hline \\placeholder{0} & \\placeholder{1} \\\\ \\placeholder{1} & \\placeholder{2} \\end{array}',
    keywords: ['table', 'function table', 'data table', 'values', 'array'],
    icon: '⊞'
  },
  {
    id: 'table_grid',
    title: 'Document Data Table (Print & Braille)',
    desc: 'Standard markdown data table formatted for UKAAF/BANA',
    speech: 'Document data table: 3 columns with header and rows.',
    isText: true,
    text: '\n| Item | Quantity | Price |\n| --- | --- | --- |\n| Widget A | 10 | $5.00 |\n| Widget B | 25 | $12.50 |\n',
    keywords: ['table', 'data table', 'grid', 'ukaaf table', 'bana table'],
    icon: 'i:table'
  },
  {
    id: 'integral',
    title: 'Definite Integral',
    desc: 'Integral from a to b of f(x) dx',
    speech: 'Definite integral: integral from a to b of f of x d x.',
    latex: '\\int_{\\placeholder{a}}^{\\placeholder{b}} \\placeholder{f(x)}\\, d\\placeholder{x}',
    keywords: ['int', 'integral', 'definite', 'calculus', 'area'],
    icon: '∫'
  },
  {
    id: 'deriv',
    title: 'Derivative',
    desc: 'df/dx differential',
    speech: 'Derivative: d f over d x.',
    latex: '\\frac{d\\placeholder{f}}{d\\placeholder{x}}',
    keywords: ['deriv', 'derivative', 'calculus', 'differential', 'rate'],
    icon: 'd/dx'
  },
  {
    id: 'partial',
    title: 'Partial Derivative',
    desc: '∂f/∂x partial differential',
    speech: 'Partial derivative: partial f over partial x.',
    latex: '\\frac{\\partial \\placeholder{f}}{\\partial \\placeholder{x}}',
    keywords: ['partial', 'derivative', 'calculus', 'gradient'],
    icon: '∂/∂x'
  },
  {
    id: 'limit',
    title: 'Limit',
    desc: 'Limit as x approaches c',
    speech: 'Limit: limit as x approaches c of f of x.',
    latex: '\\lim_{\\placeholder{x} \\to \\placeholder{\\infty}} \\placeholder{f(x)}',
    keywords: ['limit', 'lim', 'calculus', 'asymptotic'],
    icon: 'lim'
  },
  {
    id: 'sum',
    title: 'Summation (Sigma)',
    desc: 'Sum from i=1 to n of x_i',
    speech: 'Summation: sum from i equals 1 to n of x sub i.',
    latex: '\\sum_{\\placeholder{i}=1}^{\\placeholder{n}} \\placeholder{x_i}',
    keywords: ['sum', 'summation', 'sigma', 'series'],
    icon: '∑'
  },
  {
    id: 'pythag',
    title: 'Pythagorean Theorem',
    desc: 'a² + b² = c²',
    speech: 'Pythagorean Theorem: a squared plus b squared equals c squared.',
    latex: '\\placeholder{a}^2 + \\placeholder{b}^2 = \\placeholder{c}^2',
    keywords: ['pythag', 'pythagoras', 'triangle', 'geometry', 'hypotenuse'],
    icon: '⊿'
  },
  {
    id: 'slope',
    title: 'Linear Equation (Slope)',
    desc: 'y = mx + c',
    speech: 'Linear Equation: y equals m x plus c.',
    latex: '\\placeholder{y} = \\placeholder{m}\\placeholder{x} + \\placeholder{c}',
    keywords: ['slope', 'linear', 'line', 'intercept', 'algebra'],
    icon: 'y=mx'
  },
  {
    id: 'circle_area',
    title: 'Circle Area',
    desc: 'A = π r²',
    speech: 'Area of a circle: A equals pi r squared.',
    latex: 'A = \\pi \\placeholder{r}^2',
    keywords: ['circle', 'area', 'pi', 'radius', 'geometry'],
    icon: '◯'
  },
  {
    id: 'emc2',
    title: 'Mass-Energy Equivalence',
    desc: 'E = mc²',
    speech: 'Mass-Energy Equivalence: E equals m c squared.',
    latex: 'E = \\placeholder{m} c^2',
    keywords: ['emc2', 'einstein', 'energy', 'physics', 'mass'],
    icon: 'E=mc²'
  },
  {
    id: 'chem_reaction',
    title: 'Chemical Reaction Arrow',
    desc: 'Reactants → Products',
    speech: 'Chemical Reaction: Reactants yields Products.',
    latex: '\\placeholder{\\text{A}} + \\placeholder{\\text{B}} \\rightarrow \\placeholder{\\text{C}}',
    keywords: ['chem', 'chemistry', 'reaction', 'arrow', 'reactants'],
    icon: '→'
  }
];

function getFormulaSpeech(item) {
  if (!item) return '';
  if (item.speech) return item.speech;
  if (item.latex) {                                   // F12-5: MathCAT's speech first (mathSpeech falls back to SumIt's, then MathLive's)
    try {
      const res = mathSpeech(item.latex);
      if (res && res.spokenText && res.spokenText !== 'equation') return res.spokenText;
    } catch (_) {}
  }
  if (item.notes) return item.notes;
  return item.name || '';
}

function openFormulaDialog() {
  const dlg = $id('formulaDialog');
  if (!dlg) return;
  if (typeof window.renderFormulaList !== 'function') {
    initFormulaDialog();
  }
  
  updateEditorBlockIndex();

  if (!dlg.open) dlg.showModal();
  const searchInput = $id('formulaSearch');
  if (searchInput) {
    searchInput.value = '';
    searchInput.focus();
  }
  if (typeof window.renderFormulaList === 'function') {
    window.renderFormulaList('');
  }
  const total = (window.FORMULAS || []).length;
  announce(t('app.formulas.opened', { count: total }));
}

function initFormulaDialog() {
  const dlg = $id('formulaDialog');
  const listEl = $id('formulaList');
  const catsEl = $id('formulaCats');
  const statusEl = $id('formulaStatus');
  const searchInput = $id('formulaSearch');
  const closeBtn = $id('formulaClose');
  if (!dlg || !listEl) return;

  let activeCat = null; // null = "All"
  let filtered = [];

  function renderCategories() {
    if (!catsEl) return;
    catsEl.innerHTML = '';
    const cats = window.FORMULA_CATEGORIES || [
      { id: "algebra",     label: "Algebra" },
      { id: "trig",        label: "Trigonometry" },
      { id: "calculus",    label: "Calculus" },
      { id: "linalg",      label: "Linear Algebra" },
      { id: "geometry",    label: "Geometry" },
      { id: "stats",       label: "Statistics" },
      { id: "discrete",    label: "Discrete & Number" },
      { id: "mechanics",   label: "Mechanics" },
      { id: "em",          label: "Electromagnetism" },
      { id: "thermo",      label: "Thermodynamics" },
      { id: "quantum",     label: "Quantum" },
      { id: "relativity",  label: "Relativity" },
      { id: "optics",      label: "Optics & Waves" },
      { id: "chemistry",   label: "Chemistry" },
      { id: "engineering", label: "Engineering" },
      { id: "constants",   label: "Constants" }
    ];

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'formula-cat-btn' + (activeCat === null ? ' active' : '');
    allBtn.textContent = t('common.all') || 'All';
    allBtn.setAttribute('aria-pressed', String(activeCat === null));
    allBtn.setAttribute('aria-label', t('ui.formulas_all_categories'));
    allBtn.addEventListener('click', () => {
      activeCat = null;
      renderCategories();
      renderList(searchInput ? searchInput.value : '');
    });
    catsEl.appendChild(allBtn);

    for (const c of cats) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isActive = activeCat === c.id;
      btn.className = 'formula-cat-btn' + (isActive ? ' active' : '');
      const catLabel = t(`formulas.cat_${c.id}`) || c.label;
      btn.textContent = catLabel;
      btn.setAttribute('aria-pressed', String(isActive));
      btn.setAttribute('aria-label', t('app.formulas.category_aria', { category: catLabel }));
      btn.addEventListener('click', () => {
        activeCat = c.id;
        renderCategories();
        renderList(searchInput ? searchInput.value : '');
      });
      catsEl.appendChild(btn);
    }
  }

  function matches(f, q) {
    if (!q) return true;
    const hay = `${f.name || ''} ${f.id || ''} ${f.keywords || ''} ${f.notes || ''} ${f.latex || ''} ${f.category || ''}`.toLowerCase();
    return q.split(/\s+/).every(t => hay.includes(t));
  }

  let searchDebounceTimer = null;

  const formulaTemmlCache = new Map();
  const formulaSpeechCache = new Map();
  const BATCH_SIZE = 30;
  let renderedCount = 0;

  function createFormulaElement(item, idx, totalSize) {
    const el = document.createElement('div');
    el.className = 'formula-item';
    el.role = 'option';
    el.id = `formula-opt-${item.id || idx}`;
    el.tabIndex = idx === 0 ? 0 : -1;
    el.setAttribute('aria-selected', String(idx === 0));
    el.setAttribute('aria-posinset', String(idx + 1));
    el.setAttribute('aria-setsize', String(totalSize));

    const catObj = (window.FORMULA_CATEGORIES || []).find(c => c.id === item.category);
    const catLabel = catObj ? tOr(`formulas.cat_${catObj.id}`, catObj.label) : (item.category || '');

    // Cached Speech
    let speechText = item.speech || item.notes || item.name || '';
    if (item.speech) {
      speechText = item.speech;
    } else if (formulaSpeechCache.has(item.latex)) {
      speechText = formulaSpeechCache.get(item.latex);
    } else if (item.latex) {                          // F12-5: MathCAT's speech first (mathSpeech falls back to SumIt's, then MathLive's)
      try {
        const res = mathSpeech(item.latex);
        if (res?.spokenText && res.spokenText !== 'equation') {
          speechText = res.spokenText;
          formulaSpeechCache.set(item.latex, speechText);
        }
      } catch (_) {}
    }

    el.setAttribute('aria-label', `${item.name}, ${catLabel}. ${speechText}`);
    if (item.notes) el.setAttribute('aria-description', item.notes);

    const meta = document.createElement('div');
    meta.className = 'formula-meta';

    const title = document.createElement('div');
    title.className = 'formula-title';
    title.innerHTML = `<span>${escapeHtml(item.name)}</span> <span class="formula-cat-badge">${escapeHtml(catLabel)}</span>`;
    meta.appendChild(title);

    if (item.notes) {
      const desc = document.createElement('div');
      desc.className = 'formula-desc';
      desc.textContent = item.notes;
      meta.appendChild(desc);
    }

    const preview = document.createElement('div');
    preview.className = 'formula-preview';
    preview.setAttribute('aria-hidden', 'true');

    // Cached Temml Layout
    if (item.latex) {
      if (formulaTemmlCache.has(item.latex)) {
        preview.innerHTML = formulaTemmlCache.get(item.latex);
      } else if (typeof window.temml?.renderToString === 'function') {
        try {
          const rendered = window.temml.renderToString(item.latex, { displayMode: false, throwOnError: false });
          formulaTemmlCache.set(item.latex, rendered);
          preview.innerHTML = rendered;
        } catch {
          preview.textContent = item.latex || '';
        }
      } else {
        preview.textContent = item.latex || '';
      }
    }

    el.appendChild(meta);
    el.appendChild(preview);
    el.addEventListener('click', () => applyFormula(item));
    return el;
  }

  function appendNextBatch() {
    if (renderedCount >= filtered.length) return;
    const batch = filtered.slice(renderedCount, renderedCount + BATCH_SIZE);
    const fragment = document.createDocumentFragment();
    const totalSize = filtered.length;
    batch.forEach((item, offset) => {
      const idx = renderedCount + offset;
      fragment.appendChild(createFormulaElement(item, idx, totalSize));
    });
    listEl.appendChild(fragment);
    renderedCount += batch.length;
  }

  listEl.addEventListener('scroll', () => {
    if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 160) {
      appendNextBatch();
    }
  }, { passive: true });

  function renderList(query = '') {
    const q = (query || '').trim().toLowerCase();
    const all = window.FORMULAS || [];
    filtered = all.filter(f =>
      (!activeCat || f.category === activeCat) &&
      matches(f, q)
    );

    listEl.innerHTML = '';
    renderedCount = 0;
    const count = filtered.length;
    const countMsg = count === 0
      ? t('ui.formulas_none')
      : t(count === 1 ? 'ui.formulas_available_one' : 'ui.formulas_available_many', { count });

    if (statusEl) {
      statusEl.textContent = countMsg;
    }

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.style.padding = '14px';
      empty.style.color = 'var(--muted)';
      empty.style.fontStyle = 'italic';
      empty.textContent = t('app.formulas.none');
      listEl.appendChild(empty);
      return;
    }

    appendNextBatch();
  }

  window.renderFormulaList = (q) => {
    renderCategories();
    renderList(q);
  };

  function applyFormula(item) {
    if (!item) return;
    dlg.close();
    if (item.latex) {
      insertMathEquation(item.latex, `Inserted ${item.name}.`);
    }
  }

  searchInput?.addEventListener('input', (e) => {
    renderList(e.target.value);
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      const count = filtered.length;
      announce(count === 1 ? t('app.formulas.matching_one') : t('app.formulas.matching', { count }));
    }, 450);
  });

  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const firstItem = listEl.querySelector('.formula-item');
      if (firstItem) {
        firstItem.focus();
        if (filtered[0]) {
          const speech = getFormulaSpeech(filtered[0]);
          announce(t('app.formulas.option', { name: filtered[0].name, speech, n: 1, total: filtered.length }));
        }
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered.length > 0) applyFormula(filtered[0]);
    }
  });

  listEl.addEventListener('keydown', (e) => {
    const items = [...listEl.querySelectorAll('.formula-item')];
    const cur = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = (cur + 1) % items.length;
      items[next]?.focus();
      items.forEach((it, i) => {
        it.setAttribute('aria-selected', String(i === next));
        it.tabIndex = i === next ? 0 : -1;
      });
      const curItem = filtered[next];
      if (curItem) {
        const speech = getFormulaSpeech(curItem);
        announce(t('app.formulas.option', { name: curItem.name, speech, n: next + 1, total: items.length }));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = (cur - 1 + items.length) % items.length;
      items[prev]?.focus();
      items.forEach((it, i) => {
        it.setAttribute('aria-selected', String(i === prev));
        it.tabIndex = i === prev ? 0 : -1;
      });
      const curItem = filtered[prev];
      if (curItem) {
        const speech = getFormulaSpeech(curItem);
        announce(t('app.formulas.option', { name: curItem.name, speech, n: prev + 1, total: items.length }));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (cur >= 0 && filtered[cur]) applyFormula(filtered[cur]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      dlg.close();
      editor.focus();
    }
  });

  const doneBtn = $id('formulaDone');

  closeBtn?.addEventListener('click', () => {
    dlg.close();
    editor.focus();
  });

  doneBtn?.addEventListener('click', () => {
    dlg.close();
    editor.focus();
  });
}
initFormulaDialog();

function openGraphicDialog() {
  if (!graphicsOn(settings)) return;   // the graphics switch is off (R20): the library cannot be opened
  // R2 (Paul, 11 Nov 2026, D-R3): the library has no device list of its own; it shows the document's "Made for" answer in plain words and a "Change…" link to Settings.
  const target = graphicsTargetOf(settings);
  // Paul, 4 Dec 2026: the device in the words of Settings' Braille device list
  const deviceId = deviceOf(settings.madeFor, settings.embosser);
  const deviceWords = document.querySelector(`#set-device option[value="${deviceId}"]`)?.textContent || getDevice(deviceId)?.plain || deviceId;
  // R27 (Paul, 14 Nov 2026): the library hands over the SVG for the document as it must stay (the drawing unchanged inside, the pins of each
  // display's frames, the teaching keys: format/tactile-library.mjs). `raw` keeps it out of the texture and label conversion, which is for
  // print pictures: a library graphic's shading and dots are its maker's.
  openTactileSymbolBrowser((item, svgContent) => {
    insertGraphicDiagram(svgContent, { title: item.name, alt: item.name, raw: true }).then(() => editor.focus());   // the keyboard goes back to the document
  }, {
    target,   // 'monarch' | 'dotpad' | 'swell' | a graphics model | null (text only: the picture becomes a note)
    label: deviceWords,
    onChange: () => {   // "Change…": close the library and open Settings at the Braille device
      $id('settingsBtn')?.click();
      $id('settingsDialog')?.querySelector('.tab-btn[data-tab="tab-rules"]')?.click();
      $id('set-device')?.focus();
    },
  });
}


// R33 step 24: the graphic tools (translateDiagramText, graphicsTarget, graphPlotOptions, plotAndInsertGraph, libraryGraphicPanel, insertGraphicDiagram, the drawing tool's host, openLibraryCopy,
// openTactileDrawing) are in web/editor/graphic-card.mjs with the card (docs/editor-split-plan.md section 28; Paul's decision D-R7, 30 Nov 2026); createGraphicCard returned them above. The window hooks stay here.
window.insertGraphicDiagram = insertGraphicDiagram;
window.openLibraryCopy = openLibraryCopy;
window.openTactileDrawing = openTactileDrawing;
import('/web/tactile-draw/index.mjs').then((m) => m.installTactileDrawEntries(() => openTactileDrawing())).catch(() => { /* offline before it was cached: the entries just do not appear */ });
window.plotAndInsertGraph = plotAndInsertGraph;

// ---- R26 (fable-review-11nov.md): the Graph dialog (#graphDialog) ----
// Moved to web/editor/graph-dialog.mjs (R33 step 1; the code is unchanged). Opened from Insert > Graph of an equation, the /plot command and an equation's Plot button.
const { openGraphDialog } = createGraphDialog({ t, tOr, announce, graphicsOn, getSettings: () => settings, targetFlags, graphicsTarget, graphPlotOptions, plotAndInsertGraph, plotTactileFunction, isPlottableEquation });
window.openGraphDialog = openGraphDialog;

// WL1 (Willow, via Greg, 4 Dec 2026): with blocks selected, Box puts THOSE blocks in a box (the reverse of Remove box)
// instead of inserting a new empty one. The blocks are the children, between the selection's two ends, of the nearest
// place a box may sit (the document or a box: boxes nest, A26). A selection that only reaches the very start of a
// later block (a triple-click) does not take that block; words selected inside one paragraph box that paragraph (it
// used to be split round a new empty box). The Title Page, Transcriber's Notes page and Special Symbols page cannot go
// in a box: then nothing changes and Emboss says why. Returns null when the selection is collapsed (the old behaviour:
// a new box), else { blocks } or { refused: true }.
function $blocksForBox() {
  const sel = $getSelection();
  if (!$isRangeSelection(sel) || sel.isCollapsed()) return null;
  const holders = (n) => {   // [node, parent] pairs up to the root, keeping only parents a box may sit in
    const out = [];
    for (let c = n; c && c.getParent(); c = c.getParent()) { const p = c.getParent(); if (p === $getRoot() || $isSidebarNode(p)) out.push([c, p]); }
    return out;
  };
  const [first, last] = sel.isBackward() ? [sel.focus, sel.anchor] : [sel.anchor, sel.focus];
  const a = holders(first.getNode()), b = holders(last.getNode());
  let pair = null;
  for (const [ca, pa] of a) { const m = b.find(([, pb]) => pb === pa); if (m) { pair = [ca, m[0], pa]; break; } }
  if (!pair) return null;
  let [startBlock, endBlock, parent] = pair;
  const atStartOf = (pt, block) => pt.offset === 0 && (pt.key === block.getKey() || block.getFirstDescendant()?.getKey() === pt.key);
  if (startBlock !== endBlock && atStartOf(last, endBlock)) endBlock = endBlock.getPreviousSibling();
  const kids = parent.getChildren();
  const i = kids.indexOf(startBlock), j = kids.indexOf(endBlock);
  if (i < 0 || j < i) return null;
  const blocks = kids.slice(i, j + 1);
  if (blocks.some((n) => $isTnPageNode(n) || $isSymPageNode(n) || $isTitlePageNode(n))) return { refused: true };
  return { blocks };
}

function insertSidebar(title = 'Sidebar Title', { removeList = false } = {}) {
  let wrapped = 0, refused = false, wrapKey = null;
  editor.update(() => {
    const r = $blocksForBox();
    if (!r) return;
    if (r.refused) { refused = true; return; }
    const firstBlock = r.blocks[0];
    const box = $createSidebarNode($isHeadingNode(firstBlock) ? firstBlock.getTextContent() : '');
    firstBlock.insertBefore(box);
    box.append(...r.blocks);
    wrapped = r.blocks.length;
    wrapKey = box.getKey();
  });
  if (refused) { announce(t('app.editor.sidebar_wrap_refused')); return; }
  if (wrapped) {
    announce(t('app.editor.sidebar_wrapped').replace('{count}', String(wrapped)));
    refreshToolbar(editor.getElementByKey(wrapKey || ''));
    return;
  }
  if (removeList) editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
  let createdKey = null;
  editor.update(() => {
    const node = $createSidebarNode(title);
    const h = $createHeadingNode('h2');
    h.append($createTextNode(title));
    const p = $createParagraphNode();
    p.append($createTextNode(t('app.editor.sidebar_placeholder')));
    node.append(h, p);

    // WL1 (4 Dec 2026): never split the caret's paragraph. The new box goes after it (before it with the caret at its
    // start; in its place when it is empty), beside it in the document or the box that holds it.
    const sel = $getSelection();
    let block = null;
    if ($isRangeSelection(sel)) {
      for (let c = sel.anchor.getNode(); c && c.getParent(); c = c.getParent()) { const p = c.getParent(); if (p === $getRoot() || $isSidebarNode(p)) { block = c; break; } }
    }
    if (!block) $getRoot().append(node);
    else if ($isTitlePageNode(block) || $isTnPageNode(block) || $isSymPageNode(block)) block.insertAfter(node);
    else if (!(block instanceof DecoratorNode) && block.getTextContent().trim() === '' && !(block.getChildren?.() || []).some((n) => n instanceof DecoratorNode)) block.replace(node);
    else if (sel.anchor.offset === 0 && (sel.anchor.key === block.getKey() || block.getFirstDescendant()?.getKey() === sel.anchor.key)) block.insertBefore(node);
    else block.insertAfter(node);
    createdKey = node.getKey();
    h.select(0, title.length);
  });
  announce(t('app.editor.sidebar_inserted'));
  const domEl = editor.getElementByKey(createdKey || '');
  refreshToolbar(domEl);
}
window.insertSidebar = insertSidebar;

// WL2 (Willow, via Greg, 4 Dec 2026): a table that is really a list — a NIMAS file's one-column "table", say — becomes an
// unmarked list (a style the user can then change), one item per row, in one undo step. Nothing is lost: the table's
// title, caption and heading row become paragraphs above the list; the cells of a row with several columns are joined
// with "; " in one item; each cell keeps its emphasis, maths and pictures (its own segments, built the way a loaded
// document builds a list). Empty rows are left out. The caret goes to the first item.
function tableToList(key) {
  let made = 0, firstKey = null;
  editor.update(() => {
    const n = $getNodeByKey(key);
    if (!$isTableNode(n)) return;
    const join = (cells) => {
      const segs = [];
      for (const c of cells) {
        const cs = cellSegments(c).filter((g) => g && (g.type !== 'text' || String(g.text || '').trim() !== ''));
        if (!cs.length) continue;
        if (segs.length) segs.push({ type: 'text', text: '; ' });
        segs.push(...cs);
      }
      return segs.length ? { text: segs.map((g) => (g.type === 'text' ? g.text : '')).join(''), segments: segs } : null;
    };
    const blocks = [];
    const title = n.getTitle && n.getTitle();
    const titleSegs = typeof title === 'string' ? join([title]) : (title ? join([title]) : null);
    if (titleSegs) blocks.push({ type: 'para', ...titleSegs });
    const cap = n.getCaption && n.getCaption();
    const capSegs = cap ? join([cap]) : null;
    if (capSegs) blocks.push({ type: 'para', ...capSegs });
    const head = join(n.getHeaders() || []);
    if (head) blocks.push({ type: 'para', ...head });
    const items = (n.getRows() || []).map((r) => join(r || [])).filter(Boolean);
    if (items.length) blocks.push({ type: 'list', kind: 'plain', items });
    const holder = $createParagraphNode();   // a scratch parent: appendBlock adds the new nodes to it, then they take the table's place
    for (const b of blocks) appendBlock(holder, b);
    const kids = holder.getChildren();
    let at = n;
    for (const k of kids) { at.insertAfter(k); at = k; }
    n.remove();
    made = items.length;
    const list = kids.find((k) => $isListNode(k));
    const first = list ? list.getFirstChild() : kids[0];
    if (first) { first.selectStart(); firstKey = first.getKey(); }
  }, { onUpdate: keepKeysInText });
  if (!made) return;
  announce(t('app.table.to_list_done').replace('{count}', String(made)));
  refreshToolbar(firstKey ? editor.getElementByKey(firstKey) : null);
}
window.tableToList = tableToList;

window.unboxAtCaret = unboxAtCaret;
initUnbox();

// Insert the Title Page (design §4: the style menu / slash command insert it at the START of the
// book, unlike tnpage/sympage which insert near the cursor — BANA 2.2.1's page order puts it first,
// and design §3.4 allows at most one). The Book details dialog opens by itself right after (design §4).
function insertTitlePage() {
  let key = null;
  editor.update(() => {
    const existing = $getRoot().getChildren().find($isTitlePageNode);
    if (existing) { key = existing.getKey(); return; }
    const segments = titlePageTemplateSegments(titlePageFieldsFrom(tpCurrentModel()), undefined, tpMode());
    const node = $createTitlePageNode(true, titlePageStructureSig(segments));
    $fillTitlePage(node, segments);
    const root = $getRoot();
    const first = root.getFirstChild();
    if (first) first.insertBefore(node); else root.append(node);
    key = node.getKey();
  }, { onUpdate: () => { openTitlepageDetailsDialog(); } });
  if (key) announce(t('app.editor.titlepage_inserted'));
}
window.insertTitlePage = insertTitlePage;

// Insert an empty Transcriber's Notes page (one empty entry to type in) and put the caret in it.
function insertTnPage() {
  let key = null;
  editor.update(() => {
    const node = $createTnPageNode('');
    const p = $createParagraphNode();
    node.append(p);
    const sel = $getSelection();
    if ($isRangeSelection(sel)) $insertNodeToNearestRoot(node);
    else $getRoot().append(node);
    p.select();
    key = node.getKey();
  }, { onUpdate: () => { if (key) openTnSuggestDialog(key, true, true); } });   // offer the detected notes, only when there are some (nothing is added without an explicit Add)
  announce(t('app.editor.tnpage_inserted'));
}
window.insertTnPage = insertTnPage;

// F12-10 (Paul, 10 Dec 2026): Insert > Footnote. A note mark (the next number) goes at the caret, a new footnote paragraph with the same note id goes after the block that holds the
// caret, and the caret moves into it, ready for the note's text. The formatter repeats the reference mark at the head of the note (BANA 16.5.1) and the save writes <noteref>
// and <note>. Refused (with an announcement) when the caret is not in text, or is in a note or one of the transcriber pages.
function insertFootnote() {
  let result = 'refused';
  editor.update(() => {
    const sel = $getSelection();
    if (!$isRangeSelection(sel)) return;
    let block = null;
    for (let c = sel.anchor.getNode(); c && c.getParent(); c = c.getParent()) { const p = c.getParent(); if (p === $getRoot() || $isSidebarNode(p)) { block = c; break; } }
    if (!block || $isTitlePageNode(block) || $isTnPageNode(block) || $isSymPageNode(block) || $isTableNode(block) || block instanceof DecoratorNode) return;
    if (block instanceof ParagraphNode && ['footnote', 'note'].includes(block.getBanaStyle())) return;
    let maxMark = 0; const ids = new Set();
    const walk = (n) => {
      if ($isNoteRefNode(n)) { const m = /^\d+$/.test(n.getTextContent().trim()) ? Number(n.getTextContent().trim()) : 0; if (m > maxMark) maxMark = m; if (n.getIdref()) ids.add(n.getIdref()); return; }
      if (n instanceof ParagraphNode && n.getNote()) ids.add(n.getNote().id);
      if (typeof n.getChildren === 'function') for (const c of n.getChildren()) walk(c);
    };
    walk($getRoot());
    const mark = String(maxMark + 1);
    let id = `fn${mark}`; for (let k = 2; ids.has(id); k++) id = `fn${mark}-${k}`;
    sel.insertNodes([$createNoteRefNode(mark, id)]);
    const note = $createParagraphNode();
    note.setBanaStyle('footnote').setNote({ id, kind: null });
    block.insertAfter(note);   // after the whole paragraph, heading or list that holds the caret (never inside a list)
    note.select();
    result = 'ok';
  });
  if (result !== 'ok') { announce(t('app.editor.footnote_refused')); return; }
  editor.focus();
  announce(t('app.editor.footnote_inserted'));
  refreshToolbar();
}
window.insertFootnote = insertFootnote;

// ---- "Suggested notes…" dialog for the Transcriber's Notes page (plan §9 row 5, Paul 23 Sep 2026) ----
// Moved to web/editor/tn-suggest.mjs (R33 step 1; the code is unchanged). The instance is created earlier, before applyTranscriberTools() first runs (see
// `tnSuggest` above that section); only its start-up wiring (click handlers, Tab trap, close handler, update listener, window.openTnSuggestDialog) is here,
// where it always ran.
tnSuggest.init();

// Insert an automatic Special Symbols page (its entries fill in from the document's symbols).
function insertSymPage() {
  editor.update(() => {
    const node = $createSymPageNode('', true);
    const p = $createParagraphNode();
    node.append(p);
    const sel = $getSelection();
    if ($isRangeSelection(sel)) $insertNodeToNearestRoot(node);
    else $getRoot().append(node);
    p.select();
  });
  announce(t('app.editor.sympage_inserted'));
}
window.insertSymPage = insertSymPage;

function insertTable(numRows = 3, numCols = 3, format = 'spatial') {
  let createdKey = null;
  editor.update(() => {
    const headers = Array.from({ length: numCols }, (_, i) => `Header ${i + 1}`);
    const rows = Array.from({ length: numRows }, (_, ri) =>
      Array.from({ length: numCols }, (_, ci) => `Row ${ri + 1}, Col ${ci + 1}`)
    );
    const node = $createTableNode(headers, rows, format);
    const sel = $getSelection();
    if ($isRangeSelection(sel)) $insertNodeToNearestRoot(node);
    else $getRoot().append(node);
    createdKey = node.getKey();
  });
  announce(t('app.table.inserted', { format: t(`app.table.fmt_${format}`) === `app.table.fmt_${format}` ? format : t(`app.table.fmt_${format}`), cols: numCols, rows: numRows }));
  const styleVal = (format === 'listed' || format === 'table-listed') ? 'table-listed' : 'table-spatial';
  if ($id('blockStyle')) syncStyleOptionVisibility(styleVal);
  const si = $id('styleInspector');
  if (si) { const badge = formatStyleInspectorBadge(styleVal, settings.profile || settings.mode || 'bana', uiText); if (si.textContent !== badge) si.textContent = badge; }
  // F12-11 (Paul, 10 Dec 2026): the keyboard goes to the first cell of the table just made, found by its node key. It used to take the
  // LAST table in the document, so a table inserted above another left the cursor in the wrong one. The cells are drawn by the
  // decorator after the update, so look for a moment rather than once after a fixed delay.
  let tries = 0;
  const focusNew = () => {
    const host = createdKey ? editor.getElementByKey(createdKey) : null;
    const firstInput = host?.querySelector('.table-cell-input');
    if (firstInput) { firstInput.focus(); refreshToolbar(firstInput); return; }
    if (++tries < 40) setTimeout(focusNew, 25);
  };
  setTimeout(focusNew, 0);
}
window.insertTable = insertTable;

// The slash menu: the text-format commands, then every style in BLOCK_STYLES (the same
// registry the style dropdown is built from), then the other inserts. The tactile graphic and graph-plotting commands
// are behind the graphics switch (`when: graphicsOn`; Paul, 11 Nov 2026, R20 — Settings > User Interface > Tactile graphics, or Ctrl/Cmd+Shift+\), whether or not
// Transcriber tools are on — see slashCommandVisible. Maths inserts stay visible (G1).
const SLASH_FORMAT_COMMANDS = [
  { id: 'slash', title: 'Insert "/"', icon: '/', keywords: ['slash', '/', 'text', 'symbol'], action: () => insertTextAtCaret('/') },
  { id: 'bold', title: 'Bold Text', icon: 'B', keywords: ['bold', 'b', 'strong'], action: () => $id('btnBold')?.click() },
  { id: 'italic', title: 'Italic Text', icon: 'I', keywords: ['italic', 'i', 'emphasis'], action: () => $id('btnItalic')?.click() },
  { id: 'underline', title: 'Underline Text', icon: 'U', keywords: ['underline', 'u'], action: () => $id('btnUnderline')?.click() },
];
const SLASH_INSERT_COMMANDS = [
  { id: 'indent', title: 'Indent / Nest Sub-item', icon: 'i:arrow-right', keywords: ['indent', 'nest', 'subitem', 'subquestion', 'sub', 'tab', 'level'], action: () => indentCurrentItem() },
  { id: 'outdent', title: 'Outdent / Promote Item', icon: 'i:arrow-left', keywords: ['outdent', 'promote', 'unindent', 'unnest', 'shift-tab', 'back'], action: () => outdentCurrentItem() },
  { id: 'continue', when: () => continueListItemAvailable(), title: 'Continue Item', icon: 'i:arrow-down-left', keywords: ['continue', 'paragraph', 'item', 'list', 'runover', 'blocks'], action: () => continueListItem() },
  { id: 'matrix', title: 'Matrix (2×2 / 3×3)', icon: 'i:calculator', keywords: ['matrix', 'pmatrix', 'bmatrix', 'linalg', 'array', 'grid', 'vector'], action: () => insertMathEquation('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', 'Matrix equation inserted') },
  { id: 'math', title: 'Insert Equation', icon: 'i:sigma-function', keywords: ['math', 'maths', 'equation', 'latex', 'formula'], action: () => $id('btnMath')?.click() },
  { id: 'formula', title: 'Equation from a list...', icon: 'i:sigma-function', keywords: ['formula', 'template', 'math', 'equation', 'matrix', 'table', 'algebra', 'calculus', 'frac', 'sqrt'], action: () => openFormulaDialog() },
  { id: 'plot', when: () => graphicsOn(settings), title: 'Graph of an equation...', icon: 'i:graph-up', keywords: ['plot', 'graph', 'function', 'curve', 'math', 'equation', 'parabola', 'sine', 'line', 'coordinate', 'axes', 'multi'], action: () => { openGraphDialog({ opener: $id('editor') }); }},   // R26: the Graph dialog (it was a one-line box)
  { id: 'graphic', when: () => graphicsOn(settings), title: 'Tactile Graphic Diagram...', icon: 'i:media-image', keywords: ['graphic', 'svg', 'image', 'diagram', 'chart', 'tactile', 'picture', 'drawing', 'map'], action: () => openGraphicDialog() },
  { id: 'drawgraphic', when: () => graphicsOn(settings), title: 'Draw a Tactile Graphic...', icon: 'i:media-image', keywords: ['draw', 'drawing', 'graphic', 'tactile', 'svg', 'diagram', 'shapes'], action: () => openTactileDrawing() },
  { id: 'brailleformat', when: () => transcriberToolsOn() && bfHasTarget(), title: 'Braille formatting…', icon: 'i:settings', keywords: ['braille', 'formatting', 'format', 'fields', 'bullet', 'columns', 'directions', 'speaker', 'stairstep', 'subdivision', 'note', 'xref', 'prefix'], action: () => openBrailleFmtDialog() },
  // K29 Stage 1d "Insert field": only offered with the caret inside a Title Page line, Transcriber tools on.
  { id: 'titlepageinsertfield', when: () => transcriberToolsOn() && titlePageInsertFieldTarget(editor.getEditorState()).available, title: 'Insert field…', icon: 'i:label', keywords: ['field', 'chip', 'title page', 'insert field', 'author', 'isbn', 'publisher'], action: () => openTpInsertFieldMenu() },
  // K9: everyone's command (not a transcriber tool) — the caret must be inside a sidebar/box.
  { id: 'unbox', when: () => unboxAvailable(), title: 'Remove box', icon: 'i:box', keywords: ['unbox', 'remove box', 'delete box', 'sidebar', 'box lines', 'callout', 'dissolve', 'border'], action: () => unboxAtCaret() },
  { id: 'break', title: 'Document Break', icon: 'i:asterisk', keywords: ['break', 'divider', 'asterisks', 'line', 'hr', 'separator'], action: () => $id('btnBreak')?.click() },
  { id: 'page', title: 'Print Page Number', icon: 'i:page', keywords: ['page', 'printpage', 'pagenum', 'break', 'number', 'pagination'], action: () => insertPrintPage() },
];
const SLASH_COMMANDS = [
  ...SLASH_FORMAT_COMMANDS,
  ...BLOCK_STYLES.map((d) => ({
    id: d.slash, i18nId: d.slashKey || d.slash, style: d.value, audience: d.audience, title: d.title, icon: d.icon, keywords: d.keywords,
    action: d.slashAction || (() => setBlockStyle(d.value)), when: d.when,   // UK-8: carries e.g. sympage's mode gate into the slash menu too
  })),
  ...SLASH_INSERT_COMMANDS,
];
// The popover machinery (filtering, keys, positioning, ARIA, running a command; and `slashCommandVisible`) is in web/editor/slash-menu.mjs (R33 step 11; the code is unchanged).
// The command table above stays here: its closures call insert functions that live in this file. initSlashMenu() is still called from the start-up code below.
// F12-4 (Paul, 10 Dec 2026): the slash menu has no grey description; a style's margin code (the bracket of its style-menu label, "Stage Direction (7-7)" -> "7-7") sits quietly beside
// its name, as in the style menu, and only with Transcriber tools on. The old descriptions are in Help (Styles and slash commands).
// Paul, 10 Dec 2026 ("margin codes is fine"): a style's margin code is the one its style badge shows for the document's own standard
// (3-1, 7-5 for UKAAF displayed text, Cell 5/Cell 7, Centered, Boxlines), so the slash menu, the badge and the braille agree; the menu
// label's own code is the fallback for a style the badge has no code for.
const slashCommandCode = (cmd) => {
  if (!cmd.style || !transcriberToolsOn()) return '';
  // pages, the contents and the tables are not margin styles: they keep their own label's word (Dot Leader, Spatial, Listed) or none
  const OWN_LABEL = new Set(['toc', 'titlepage', 'tnpage', 'sympage', 'table-spatial', 'table-listed']);
  if (OWN_LABEL.has(cmd.style)) { const d = BLOCK_STYLES.find((x) => x.value === cmd.style); const m = d && /\(([^()]+)\)\s*$/.exec(d.full()); return m ? m[1] : ''; }
  const badge = formatStyleInspectorBadge(cmd.style, settings.profile || settings.mode || 'bana', uiText);
  const head = String(badge).split(' | ')[0];
  const fromBadge = /\(([^()]+)\)\s*$/.exec(head);
  if (fromBadge) return fromBadge[1];
  const def = BLOCK_STYLES.find((d) => d.value === cmd.style);
  const m = def && /\(([^()]+)\)\s*$/.exec(def.full());
  return m ? m[1] : '';
};
const { initSlashMenu } = createSlashMenu({ commands: SLASH_COMMANDS, editor, editorEl, t, announce, audienceVisible, commandCode: slashCommandCode });

// Continue item: turn a blank new list line into a further paragraph of the item above (and
// back). Shift+Enter is already a line break within a paragraph and Enter on a blank item
// already ends the list (matching Word/Docs), so this needs its own combination: Ctrl/⌘+Shift+
// Enter is free (no other shortcut here uses Enter) and reads as "Enter, but keep it in the
// item". Lexical's own rich-text plugin claims EVERY Enter+Shift combination for "insert line
// break" regardless of Ctrl/⌘ (it checks ctrlKey/metaKey as "any"), via its own keydown listener
// on editorEl itself — a capture-phase listener on that SAME element would not reliably run
// first (per the DOM spec, listeners on the event's own target fire in registration order, not
// capture-before-bubble), so this is registered on `document`, an ANCESTOR of editorEl: a
// capture-phase listener there is guaranteed to see the event before it ever reaches editorEl,
// and stopPropagation() here stops it from reaching editorEl (and Lexical) at all.
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter' && editorEl.contains(document.activeElement)) {
    e.preventDefault();
    e.stopPropagation();
    continueListItem();
  }
}, true);

// #57c: a way out of a note, as Enter on a blank list item ends the list. Enter at the end of a note paragraph starts a further
// paragraph of the SAME note (ParagraphNode.insertNewAfter above); Enter again on that still-empty paragraph turns it into an
// ordinary body paragraph instead, so the text after the note can be typed at once.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !editorEl.contains(document.activeElement)) return;
  let ended = false;
  editor.update(() => {
    const sel = $getSelection();
    if (!$isRangeSelection(sel) || !sel.isCollapsed()) return;
    const p = sel.anchor.getNode();
    if (!(p instanceof ParagraphNode) || p.getChildrenSize() !== 0 || p.getBanaStyle() !== 'footnote') return;
    const note = p.getNote();
    const prev = p.getPreviousSibling();
    if (!note || !(prev instanceof ParagraphNode) || prev.getBanaStyle() !== 'footnote' || !prev.getNote() || prev.getNote().id !== note.id) return;
    p.setBanaStyle(null).setNote(null);
    ended = true;
  });
  if (ended) { e.preventDefault(); e.stopPropagation(); }
}, true);

// ---- Keyboard Tab / Shift+Tab & Bracket Shortcut Handler for List Item Indent / Outdent ----
editorEl.addEventListener('keydown', (e) => {
  // Support Ctrl+] / Cmd+] (Indent) and Ctrl+[ / Cmd+[ (Outdent)
  if (e.ctrlKey || e.metaKey) {
    if (e.key === ']' || e.code === 'BracketRight') {
      e.preventDefault();
      e.stopPropagation();
      indentCurrentItem();
      return;
    }
    if (e.key === '[' || e.code === 'BracketLeft') {
      e.preventDefault();
      e.stopPropagation();
      outdentCurrentItem();
      return;
    }
  }

  // Contextual Tab: Only trap Tab when inside a list item or exercise so screen reader users can Tab out freely from body text
  if (e.key === 'Tab') {
    let isInsideList = false;
    editor.getEditorState().read(() => {
      const sel = $getSelection();
      if ($isRangeSelection(sel)) {
        let node = sel.anchor.getNode();
        while (node && node !== $getRoot()) {
          if ($isListItemNode(node) || $isListNode(node)) {
            isInsideList = true;
            break;
          }
          node = node.getParent ? node.getParent() : null;
        }
      }
    });
    if (isInsideList) {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        outdentCurrentItem();
      } else {
        indentCurrentItem();
      }
    }
  }
});

// The document's text for the Choose contractions dialog's "left out in this document" list (relaxed braille, Stage 4).
function documentTextForReport() {
  let model = null;
  try { editor.getEditorState().read(() => { model = mergeListItemBlocks(buildModel()); }); } catch { model = null; }
  model = model || lastModel;
  return model ? buildSpokenItems(model).filter((it) => it.kind !== 'math').map((it) => it.text).join('\n') : '';
}
// The text of the demonstration document below, once it is in the editor; that list does not count it (S1).
let seedDocText = null;

// ---- seed demo content ----
function seed() {
  commentsApi?.loadFromModel(null);   // X7: a new document has no comments
  editor.update(() => {
    const root = $getRoot();
    root.clear();
    const h1 = $createHeadingNode('h1'); h1.append($createTextNode('Chapter One'));
    const p1 = $createParagraphNode();
    p1.append($createTextNode('This word is '));
    const b = $createTextNode('important'); b.toggleFormat('bold'); p1.append(b);
    p1.append($createTextNode(', and this is '));
    const it = $createTextNode('emphasised'); it.toggleFormat('italic'); p1.append(it);
    p1.append($createTextNode('.'));
    const p2 = $createParagraphNode();
    p2.append($createTextNode('The area of a circle is '));
    p2.append($createMathNode('\\pi r^2'));
    p2.append($createTextNode('.'));
    const p3 = $createParagraphNode();
    p3.append($createTextNode('Click any word here and its braille lights up beside it — and the other way round.'));
    const ul = $createListNode('bullet');
    ['First item', 'Second item', 'Third item'].forEach((s) => { const li = $createListItemNode(); li.append($createTextNode(s)); ul.append(li); });
    // Paul, 4 Nov 2026 (option B): one heading and no "* * *" document break — the break sat between two unrelated sentences, where no
    // book has one, and put a line of asterisks in the braille; the second heading ("A short list") is gone too, so the sample is small.
    root.append(h1, p1, p2, p3, ul);
  }, { discrete: true });
  seedDocText = documentTextForReport();
}

// ---- drag-and-drop import (parse a document into the editor) ----
// Moved to web/editor/import-file.mjs (R33 step 16; Paul's decision D-R7, 28 Nov 2026): importFile() with its loading overlay and the importing flag,
// modelToLexical() with appendBlock() and fillFromBlock() (the parsed model rebuilt as Lexical nodes), and the script-run, emphasis and list-bullet helpers.
// Created here, where the code stood. The drag/drop and file-chooser listeners below stay in this file, in their old order. Everything it is handed is declared
// above (hoisted functions, or consts made earlier), except four later ones (showParseWarning, hideParseWarning, applyOpenedTemplate and resetUndoHistory, a `let`
// assigned by the undo code), handed as wrappers that look the real one up when an import runs.
// Set by the undo/redo system: forget the history and make the current document the
// undo floor (G7 — undo after a load must not step back into the previous document).
let resetUndoHistory = () => {};
const { importFile, modelToLexical, appendBlock, getImporting } = createImportFile({
  editor, editorEl, $id, setStatus, announce, isDocumentDirty, markDocumentClean, reader, render, clearRenderTimer, clearTranslationCache,
  setLoadedDocInfo, insertGraphicDiagram,
  showParseWarning: (...a) => showParseWarning(...a), hideParseWarning: (...a) => hideParseWarning(...a), applyOpenedTemplate: (...a) => applyOpenedTemplate(...a),
  resetUndoHistory: () => resetUndoHistory(),
  fmtFromBlock, fmtOf, FMT_HEADING_KEYS, FMT_LIST_KEYS, FMT_ITEM_KEYS, FMT_PAGENUM_KEYS, FMT_PBB_KEYS, FMT_TABLE_KEYS, FMT_NOTE_KEYS, FMT_PARA_KEYS, NO_MARKER,
  $createMathNode, $createLineBreakNode, $createNoteRefNode, $createLineNumberNode, $createImgNoteNode, $createBrlNode, $createSixKeyNode, $createLinkNode,
  $createCiteNode, $createBreakNode, $createPrintPageNode, $createGraphicNode, $createImageNode, $createTitlePageNode, $createTnPageNode, $createSymPageNode,
  $createSidebarNode, $createTableNode, $createBanaParagraphNode, $fillTitlePage, $fillSymPage, $titlePageSegments, $symNodeEntries,
  onModelLoaded: (m) => { commentsApi?.loadFromModel(m); commentsApi?.noticeIfHidden(m); },   // X7
});
window.modelToLexical = modelToLexical;
window.render = render;
window.importFile = importFile;
window.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); document.body.classList.add('dropping'); } });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
window.addEventListener('drop', (e) => {
  if (!e.dataTransfer?.files?.length) return;
  e.preventDefault(); document.body.classList.remove('dropping');
  importFile(e.dataTransfer.files[0]);
});

const loadFileBtn = $id('loadFileBtn');
const loadFileInput = $id('loadFileInput');
if (loadFileBtn && loadFileInput) {
  loadFileBtn.addEventListener('click', () => loadFileInput.click());
  loadFileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      importFile(file);
      loadFileInput.value = '';
    }
  });
}

// Interface text for scripts that cannot import i18n (the service-worker update prompt,
// format/ modules): the translation, or the given English fallback (A33).
function uiText(key, params = {}, fallback = '') {
  const v = t(key, params);
  return v && v !== key ? v : String(fallback).replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');
}
window.embossT = uiText;
const { showParseWarning, hideParseWarning, updateSymbolNotice } = createNotices({ editor, $getRoot, $createParagraphNode, $createTextNode, $isHeadingNode, transcriberToolsOn, clearTranslationCache, scheduleRender: () => scheduleRender(), announce, t });   // parse-warning banner + symbols notice: web/editor/notices.mjs (R33 step 2)

let codesExpanded = false;
const displayNames = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }) : null;

function getLanguageLabel(c) {   // the language by its true name (web/braille-table.mjs: a code's `lang` is a file-name prefix, not always the language)
  return `${brailleLanguageName(languageOfCode(c), displayNames)}${c.grade ? ' — ' + c.grade : ''}`;
}

function populateUiLanguageDropdown() {
  const sel = $id('set-uiLanguage');
  if (!sel) return;
  const current = settings.uiLanguage || getLocale() || 'en';
  const ordered = getOrderedLocales(current);
  sel.innerHTML = '';
  for (const loc of ordered) {
    const opt = document.createElement('option');
    opt.value = loc.code;
    opt.textContent = `${loc.nativeName} (${loc.name})`;
    sel.appendChild(opt);
  }
  sel.value = current;
}

function populateLanguageDropdown() {
  const sel = $id('set-language');
  if (!sel) return;
  const inUseCode = settings.brailleCode || `${settings.language}_${settings.grade}`;
  const recentList = Array.isArray(settings.recentCodes) && settings.recentCodes.length
    ? [...settings.recentCodes]
    : [inUseCode];
  if (inUseCode && !recentList.includes(inUseCode)) {
    recentList.unshift(inUseCode);
  }
  const topCodes = recentList.slice(0, 5);

  const loc = (navigator.language || 'en').split('-');
  const sysLang = (loc[0] || 'en').toLowerCase();

  // Rank:
  // 0-4: Up to 5 recently chosen codes (PINNED AT THE VERY TOP!)
  // 10: System locale language codes (e.g. English for en-GB)
  // 20: All other languages
  const rank = (c) => {
    const idx = topCodes.indexOf(c.id);
    if (idx !== -1) return idx;
    if (languageOfCode(c) === sysLang) return 10;
    return 20;
  };

  const near = CODES.filter((c) => rank(c) < 20);
  const base = codesExpanded || !near.length ? CODES : near;

  // Sort by rank first (Top 5 & Local top), then alphabetically by Display Name
  const shownCodes = base.slice().sort((a, b) => {
    const rA = rank(a), rB = rank(b);
    if (rA !== rB) return rA - rB;
    const nameA = getLanguageLabel(a);
    const nameB = getLanguageLabel(b);
    return nameA.localeCompare(nameB);
  });
  const restCount = CODES.length - shownCodes.length;

  sel.innerHTML = '';
  for (const c of shownCodes) {
    const label = getLanguageLabel(c);
    sel.appendChild(new Option(c.shipped !== false ? label : t('app.codes.needs_internet', { label }), c.id));
  }
  if (!codesExpanded && restCount > 0) {
    sel.appendChild(new Option(t('app.codes.more', { count: restCount }), '__more__'));
  }
  if (inUseCode && CODES.some((c) => c.id === inUseCode)) {
    sel.value = inUseCode;
  } else if (sel.options.length) {
    sel.value = sel.options[0].value;
  }
  refreshContractionsLine();   // the Contractions line follows the code (UEB contracted only)
}

// ---- Braille View / Monarch / DotPad tabs and emulators: moved to web/editor/braille-tabs.mjs (R33 step 4); created early, see createBrailleTabs ----

// ---- Settings > Embosser connection choices, applySettingsToUI, applying a document's template, and the document's "Braille formatting options": web/editor/settings-ui.mjs (R33 step 12) ----
// Created here, where the code stood, so its listeners register in the same order. Everything it is handed is defined above (hoisted functions, or consts made earlier).
const { syncConnectionControls, applySettingsToUI, applyOpenedTemplate, applyDocOptionsToUI } = createSettingsUi({
  tOr, uiText, onHardware, getSpooler: () => spooler, activateTable, clearTranslationCache, scheduleRender,
  populateUiLanguageDropdown, populateLanguageDropdown, syncPageSizeSelect, applyExplanationBarVisibility, applyTitleFieldVisibility,
  applySixKeyInput, updateGraphicsSupportUI, updateBrailleTabsVisibility,
});

// ---- Book details… dialog (K29 Stage 1a): web/editor/book-details.mjs (R33 step 12) ----
// Created here, where the code stood. tpCurrentModel / tpMode / openTitlepageDetailsDialog are only called from functions that run later (never while this file loads).
const { tpCurrentModel, tpMode, openTitlepageDetailsDialog } = createBookDetails({ tOr, announce, transcriberToolsOn, clearTranslationCache, scheduleRender });

// Close the two tactile-graphics dialogs, wherever they are (the graphics switch went off). The drawing dialog closes through its own close event, so its promise settles.
function closeGraphicsDialogs() {
  document.getElementById('tactile-symbol-modal')?.remove();
  const d = document.getElementById('tactileDrawDialog');
  if (d && d.open) { try { d.close(); } catch { /* already closing */ } }
}
// The graphics switch (Paul, 11 Nov 2026, D-R1 / R20): one tick box in Settings > User Interface, also Ctrl/Cmd+Shift+\. `settings.graphics` is the truth; the page follows at once:
// the class body.graphics-on shows or hides Insert > Graphic and Draw a tactile graphic, the graphic cards' tools and the dialog buttons (CSS .fmt-graphics); the slash
// commands, the Plot button, the dialogs and the braille pane's device preview ask graphicsOn(settings) themselves. `say`: tell the person, on screen and to a screen reader.
function applyGraphicsSwitch(say = false) {
  const on = graphicsOn(settings);
  document.body.classList.toggle('graphics-on', on);
  if ($id('set-graphics')) $id('set-graphics').checked = settings.graphics === true;   // the stored choice: kept (not in force) while the tools are off (F12-13)
  if (!on) {
    closeGraphicsDialogs();
    document.querySelectorAll('.math-plot-btn').forEach((b) => { b.style.display = 'none'; });
  }
  document.querySelectorAll('.graphic-preview-svg-wrap').forEach((w) => w.setAttribute('aria-label', graphicWrapLabel(w.dataset.graphicName || 'Tactile graphic')));
  updateGraphicsSupportUI();
  // The graphic device preview in the braille pane follows the switch. The message is given after the render: a render writes its own status and announcement.
  const tell = () => { if (say) { const msg = t(on ? 'app.settings.graphics_on' : 'app.settings.graphics_off'); setStatus(msg); announce(msg); } };
  Promise.resolve().then(() => render()).catch(() => {}).then(tell);
}

export function updateGraphicsSupportUI() {
  updateSwellPagesMenuItem();   // R23: Export > Print graphic pages follows the graphics switch and "Made for"
  const btn = $id('btnGraphic');
  if (btn) {
    btn.disabled = false;
    btn.title = t('ui.graphic_button_title', { label: t('toolbar.insert_graphic') });
    btn.style.opacity = '';
    btn.style.cursor = 'pointer';
  }
}

function wireControls() {
  // Set just before leaving for Quick Mode: the document went with the handoff, or the user already
  // agreed to leave without it, so the close guard must not ask (again).
  let leavingForQuickMode = false;
  window.addEventListener('beforeunload', (e) => {
    if (!leavingForQuickMode && isDocumentDirty()) {
      e.preventDefault();
      e.returnValue = '';
      return '';
    }
  });

  // Autosave & crash recovery (Fable review #7): the beforeunload guard above only catches a
  // close/reload it gets to run for — never a crash or a killed tab. autosave.mjs snapshots the
  // document to IndexedDB every ~30s and on hide/pagehide while it is dirty, off the keystroke
  // path; the matching recovery check (checkForRecovery) runs once at start-up, below.
  initAutosave({
    isDirty: () => isDocumentDirty(),
    isLoading: () => getImporting(),
    isEmpty: () => isDocumentEmpty(),
    buildSnapshot: buildAutosaveSnapshot,
    onWarn: (msg) => { setStatus(msg); announce(msg); },
  });
  // A backup soon after every change, not only every 30 s (A89 step 3): a crashed or frozen tab runs no closing code.
  editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => { if (dirtyElements.size || dirtyLeaves.size) noteAutosaveChange(); });

  // Going back to Quick Mode takes the document with it, through the same handoff Quick Mode uses
  // to open a file here, so nothing is lost and there is nothing to ask (Paul, 26 Sep). Unsaved
  // edits stay marked unsaved: Quick Mode warns before its page closes, and brings the flag back
  // if the document returns here. Only if the document can't be handed over does it still ask.
  // Paul, 4 Nov 2026 (answer B): pressed while the editor is still loading its document (a hand-over from Quick Mode, a recovered backup), the button
  // waits for the load, so the document goes back rather than an empty editor; the status line says so. Never more than 10 s (18 Oct 2026: a switch
  // must never wait for ever), and a second press while it waits does nothing.
  let quickSwitchBusy = false;
  $id('backToSimple')?.addEventListener('click', async (e) => {
    e.preventDefault();
    if (quickSwitchBusy) return;
    quickSwitchBusy = true;
    try {
      if (!editorStartupLoaded) {
        const msg = tOr('messages.quick_waits_for_document', 'Going to Quick Mode as soon as the document has loaded…');
        setStatus(msg); announce(msg);
        await Promise.race([editorStartupLoad, new Promise((r) => setTimeout(r, 10000))]);
      }
      await goToQuickMode();
    } finally { quickSwitchBusy = false; }
  });
  window.__quickButtonWired = true;   // tests (test-switch-resilience)
  async function goToQuickMode() {
    const unsaved = isDocumentDirty();
    let handedOver = false;
    let handoffId = null;   // S2a #4: this transfer's own id, carried to Quick Mode in the address
    try {
      let model = null, merged = false;
      editor.getEditorState().read(() => { const raw = buildModel(); model = mergeListItemBlocks(raw); merged = model !== raw; });
      if (model && (model.blocks || []).length) {
        // the crash-recovery backup is made current as well - but the switch never waits on it more than a few seconds (18 Oct 2026: it could wait for ever)
        if (unsaved) await Promise.race([forceAutosaveTick().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
        handoffId = newHandoffId();
        // An empty paragraph the user made (a space held on a line) is a block of its own: a save writes it as <p class="bana-empty"/> and the reader marks
        // it keptEmpty on the way back. The hand-off carries the model itself, not the saved file, so it is marked here, or Quick Mode's copy comes back
        // to the editor without it (found by random-action testing, 14 Nov 2026). Same test as the writer's (nimas-export.mjs isEmptyParagraph).
        // The same goes for an empty paragraph inside a box (or any block that holds blocks) and for an empty list item (<li class="bana-empty"/>,
        // isEmptyListItem): both were lost the same way.
        const noText = (b) => (Array.isArray(b.segments) && b.segments.length
          ? b.segments.every((g) => g && (g.type === undefined || g.type === 'text') && !String(g.text ?? '').trim() && !g.href && !g.cite)
          : !String(b.text ?? '').trim());
        const keepEmptyItems = (items) => items.map((it) => {
          if (!it || typeof it !== 'object') return it;
          if (Array.isArray(it.blocks) && it.blocks.length) return { ...it, blocks: keepEmpties(it.blocks) };
          return !it.keptEmpty && !it.term && !it.def && !it.page && noText(it) ? { ...it, keptEmpty: true } : it;
        });
        const keepEmpties = (bs) => (Array.isArray(bs) ? bs.map((b) => {
          if (!b || typeof b !== 'object') return b;
          if (b.type === 'para') return !b.style && !b.keptEmpty && noText(b) ? { ...b, keptEmpty: true } : b;
          let out = b;
          if (Array.isArray(b.blocks) && b.blocks.length) out = { ...out, blocks: keepEmpties(b.blocks) };
          if (b.type === 'list' && Array.isArray(b.items)) out = { ...out, items: keepEmptyItems(b.items) };
          return out;
        }) : bs);
        const handoffDoc = {
          ...loadedDocInfo.options, ...model,
          blocks: keepEmpties(model.blocks),
          title: model.title || loadedDocInfo.title,
          metadata: loadedDocInfo.metadata,
          resources: loadedDocInfo.resources,
          _unsavedEdits: unsaved,
        };
        // The braille already made goes with the document (feedback 17 Oct 2026, item 13), but only braille that is THIS document's and these settings':
        // no render pending or running, the settings the render used, no failure (currentOutput), made with the maths engine up. Its key names the document
        // and every setting and flag the formatter read; Quick Mode uses it only if its own key for the document it reads is the same.
        let carried = null;
        window.__handoffBraille = 'none';   // tests: why braille was or was not carried
        try {
          const out = currentOutput();
          if (!out) window.__handoffBraille = 'not current (a render is waiting or running, or failed)'; else if (!(out.opts && out.opts.mathToBrf)) window.__handoffBraille = 'maths engine was not up'; else if (merged) window.__handoffBraille = 'document put back together (list items with blocks)';
          // Not for a document that had to be put back together for the hand-over (a table or other block inside a list item: mergeListItemBlocks): the live
          // braille formats those parts as they stand in the editor and the document as Quick Mode has it formats one list — close, but not always the same
          // braille (a quotation inside a list item was indented two cells less in the editor's), so Quick Mode brailles that document itself.
          if (out && out.brf && out.opts && out.opts.mathToBrf && !getRenderFailure() && !merged) {
            const key = await brailleKey(handoffDoc, brailleFlags(settings, { titleInBraille: out.opts.titleInBraille, toc: out.opts.toc, suppressHeader: out.opts.suppressHeader, mathsReady: true, relaxed: relaxedProfileKey() }));
            const still = currentOutput();   // nothing has changed while the key was worked out
            if (!key) window.__handoffBraille = 'no key'; else if (!still || still.brf !== out.brf) window.__handoffBraille = 'changed while the key was worked out';
            if (key && still && still.brf === out.brf) { window.__handoffBraille = 'carried'; carried = { key, brf: out.brf, warnings: JSON.parse(JSON.stringify(Array.isArray(lastWarnings) ? lastWarnings : [])) }; }
          }
        } catch (err) { carried = null; }
        handedOver = await setHandoffDoc(handoffDoc, handoffId, carried);
      }
    } catch (err) {
      console.warn('handoff to Quick Mode failed:', err);
    }
    // Feedback 30 Sep item 17 (Paul, 2 Oct): an empty document has nothing to lose — no question, and no backup of deleted text is
    // left to be offered on coming back. With text that could not be handed over (rare), the question says what happened.
    if (isDocumentEmpty()) clearAutosaveSnapshot();
    else if (!handedOver && unsaved && !window.confirm(tOr('messages.unsaved_handoff_failed', "Emboss couldn't take your document to Quick Mode. Leave anyway? Your changes since the last save will be lost."))) return;
    // Not markDocumentClean(): only a save or a load makes the document clean. The document is
    // still unsaved; it just travels with the handoff (marked unsaved there too).
    leavingForQuickMode = true;
    // Switching pages does not touch "Start in Quick Mode" (feedback 17 Oct 2026, item 12): that setting is where Emboss opens, not where this tab is.
    // The mark tells Quick Mode it was CHOSEN, so it stays even with that setting off.
    markStayInQuick();
    location.href = '/web/index.html' + (handoffId ? handoffHash(handoffId) : '');
  }
  let templateUi = null;   // the template picker (X1), bound below once onSet exists
  $id('settingsBtn')?.addEventListener('click', () => {
    cancelScrollSync();
    applySettingsToUI();
    translateDOM($id('settingsDialog'));
    templateUi?.refresh();   // after the words are translated: the picker's own sentences come from the same dictionary
    // F12-7a (Paul, 10 Dec 2026): three tabs, Braille first; Settings no longer jumps to a tab with the tools on (R4b's "This document" is gone).
    $id('settingsDialog')?.showModal();
  });
  // F9 item D2 (APH feedback, 9 Oct 2026: Settings slow in Safari on a big book): closing Settings used to braille the whole document
  // again every time, changed or not (2.2 s of frozen page on the 1,275-page "Collections, Grade 7", in Chrome and in WebKit alike).
  // Now it renders only if the settings are not the ones the last render used (and no render is already scheduled for them).
  $id('settingsDialog')?.addEventListener('close', () => {
    cancelScrollSync();
    updateGraphicsSupportUI();
    if (renderTimerPending() || settingsState() === getRenderedSettingsState()) return;
    render();
  });
  $id('helpBtn')?.addEventListener('click', () => {
    cancelScrollSync();
    translateDOM($id('helpDialog'));
    $id('helpDialog')?.showModal();
  });
  $id('helpClose')?.addEventListener('click', () => {
    cancelScrollSync();
    $id('helpDialog')?.close();
  });
  // Report a problem (A89 step 2): one file for the tester to email — the document as NIMAS and as the editor's own state, its
  // braille, the settings and every error since the page opened.
  $id('reportProblemBtn')?.addEventListener('click', () => {
    cancelScrollSync();
    $id('helpDialog')?.close();
    openProblemDialog({
      page: 'editor', t, settings: () => settings, buildInfo: getBuildInfo, makeZip,
      collect: async (includeDocument) => {
        let model = null;
        try { editor.getEditorState().read(() => { model = mergeListItemBlocks(buildModel()); }); } catch (e) { recordProblem('report', `Reading the document failed: ${e?.message || e}`, { stack: e?.stack || '' }); }
        const doc = model || lastModel || { title: '', blocks: [] };
        const extra = { title: doc.title || '', blocks: (doc.blocks || []).length, unsaved: isDocumentDirty(), transcriberTools: document.body.classList.contains('transcriber-tools') };
        if (!includeDocument) return { documentFiles: [], extra };
        const files = [];
        try { files.push({ name: 'document.xml', text: exportToNimasXml(doc, { title: doc.title || 'document', mode: settings.mode, template: templateRecord() }) }); }
        catch (e) { recordProblem('report', `Saving the document as NIMAS failed: ${e?.message || e}`, { stack: e?.stack || '' }); }
        try { files.push({ name: 'editor-state.json', text: JSON.stringify(editor.getEditorState().toJSON()) }); } catch { /* the NIMAS file is enough */ }
        if (lastBrf) files.push({ name: 'braille.brf', text: lastBrf });
        return { documentFiles: files, extra };
      },
      onSaved: (name, msg) => { setStatus(msg); announce(msg); },
    });
  });
  for (const d of [$id('settingsDialog'), $id('helpDialog')]) {
    d?.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  }
  $id('btnGraphic')?.addEventListener('click', () => {
    openGraphicDialog();
  });
  $id('btnGraph')?.addEventListener('click', () => { openGraphDialog({ opener: $id('btnInsertMenu') }); });   // R26: Insert > Graph of an equation

  // Tabbed settings navigation
  document.querySelectorAll('.settings-nav .tab-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const dialog = e.target.closest('.dialog');
      if (!dialog) return;
      const tabId = btn.getAttribute('data-tab');
      dialog.querySelectorAll('.tab-btn').forEach((b) => {
        const isSel = b === btn;
        b.classList.toggle('active', isSel);
        b.setAttribute('aria-selected', isSel ? 'true' : 'false');
      });
      dialog.querySelectorAll('.settings-panel').forEach((panel) => {
        panel.classList.toggle('active', panel.id === tabId);
      });
    });
  });

  $id('set-connectionType')?.addEventListener('change', () => {
    syncConnectionControls($id('set-connectionType').value);
    onSet();
  });

  // Made for (Paul, 4 Nov 2026, P-J): a Monarch or DotPad sets its own page size (32 x 10, 20 x 10); back on Paper the standard's usual page returns.
  // The embosser model (P-K) no longer sets the page size, so it just saves through the general change handler below.
  $id('set-madeFor')?.addEventListener('change', () => {
    applyMadeForSize(document, $id('set-madeFor').value, $id('set-mode')?.value, settings.madeFor);   // between the paper answers the page stays (R2)
    onSet();
  });
  // UK-7 (28 Sep, James / decisions.md "UKAAF"): the UK page-size presets (settings.mjs
  // UK_PAGE_SIZE_PRESETS) — picking one just fills Cells/Lines, same as an embosser preset;
  // "Always let the user choose" (James), so both fields stay free-standing number inputs and
  // this never overrides them on its own (a preset is applied only on an explicit change here).
  $id('set-pageSize')?.addEventListener('change', () => {
    const preset = PAGE_SIZE_PRESETS.find((p) => p.id === $id('set-pageSize').value);
    if (preset) { $id('set-cells').value = preset.cells; $id('set-lines').value = preset.lines; }
    onSet();
  });
  // settings fields → persist + re-render
  const onSet = () => {
    clearTranslationCache();
    const langVal = $id('set-language')?.value || 'en-ueb-g2';
    if (langVal === '__more__') {
      codesExpanded = true;
      populateLanguageDropdown();
      return;
    }
    const selectedCode = CODES.find((c) => c.id === langVal);
    const lang = selectedCode ? selectedCode.lang : (langVal.split('_')[0] || 'ueb');
    const gr = selectedCode ? (selectedCode.grade.includes('2') ? 'g2' : 'g1') : (langVal.split('_')[1] || 'g2');
    let recent = Array.isArray(settings.recentCodes) ? [...settings.recentCodes] : [];
    recent = [langVal, ...recent.filter((id) => id !== langVal)].slice(0, 5);
    setSettings(saveSettings({
      brailleCode: langVal,
      recentCodes: recent,
      language: lang,
      grade: gr,
      mathCode: $id('set-mathCode')?.value || 'auto',
      mode: $id('set-mode')?.value || 'ukaaf',
      connectionType: $id('set-connectionType')?.value || 'serial',
      networkHost: $id('set-networkHost')?.value || '192.168.1.150',
      networkPort: Number($id('set-networkPort')?.value) || 9100,
      madeFor: $id('set-madeFor')?.value || 'paper',
      embosser: embosserForMadeFor($id('set-madeFor')?.value || 'paper', $id('set-embosser')?.value, settings.embosser),   // the model chosen is kept for every answer (Paul, 28 Nov 2026)
      embosserDuplex: $id('set-embosserDuplex')?.value || 'double',
      baudRate: Number($id('set-baudRate')?.value) || 9600,
      tableFormat: $id('set-tableFormat')?.value || 'auto',
      cells: $id('set-cells')?.value,
      lines: $id('set-lines')?.value,
      quoteStyle: $id('set-quoteStyle')?.value,
      listStyle: $id('set-listStyle')?.value,
      paragraphStyle: $id('set-paragraphStyle')?.value || 'indented',
      volumePages: $id('set-volumePages')?.value,
    }));
    // Sync sanitized clamped values back to UI inputs
    if ($id('set-cells')) $id('set-cells').value = settings.cells;
    if ($id('set-lines')) $id('set-lines').value = settings.lines;
    if ($id('set-volumePages')) $id('set-volumePages').value = settings.volumePages;
    syncPageSizeSelect();
    syncMadeForControls(document, settings.madeFor);

    updateGraphicsSupportUI();
    updateBrailleTabsVisibility();

    // Swap the braille code in only once its tables are present (see activateTable).
    activateTable().then(() => scheduleRender());
  };
  // Feedback item 6 (Paul, 1 Oct): changing the standard takes its page size (MODE_GEOMETRY: BANA 38x25, UKAAF 38x27), as Quick
  // Mode already does, unless a hardware preset fixes the page — the editor kept the old size, so BANA stayed on the UK page.
  // Registered before onSet (below), so the new size is what onSet saves.
  $id('set-mode')?.addEventListener('change', () => {
    const g = MODE_GEOMETRY[$id('set-mode').value];
    if (g && !MADE_FOR_PAGE[$id('set-madeFor')?.value || 'paper']) { if ($id('set-cells')) $id('set-cells').value = g.cells; if ($id('set-lines')) $id('set-lines').value = g.lines; }   // P-K: the embosser model no longer fixes the page; a Monarch / DotPad does
  });
  ['set-cells', 'set-lines'].forEach((id) => $id(id)?.addEventListener('input', syncPageSizeSelect));   // typing a size shows its preset, or "Custom size"
  // set-madeFor and set-connectionType have their own change handlers above (they call
  // onSet themselves); listing them here too ran every save and render twice.
  ['set-networkHost', 'set-networkPort', 'set-baudRate', 'set-embosser', 'set-embosserDuplex', 'set-language', 'set-mathCode', 'set-mode', 'set-tableFormat', 'set-cells', 'set-lines', 'set-quoteStyle', 'set-listStyle', 'set-paragraphStyle', 'set-volumePages'].forEach((id) => {
    $id(id)?.addEventListener('change', onSet);
    if (['set-cells', 'set-lines', 'set-volumePages', 'set-networkHost', 'set-networkPort'].includes(id)) {
      // Live update while typing, but only once the number is complete and in range: onSet clamps and writes the value
      // back, so applying a half-typed "3" (on the way to 32) made it jump to 10, then 102 → 60. 'change' (Enter / leaving
      // the field) still applies and corrects whatever is there.
      $id(id)?.addEventListener('input', (e) => {
        const el = e.target;
        if (el.type === 'number') {
          const v = Number(el.value);
          const min = el.min === '' ? -Infinity : Number(el.min), max = el.max === '' ? Infinity : Number(el.max);
          if (el.value === '' || !Number.isInteger(v) || v < min || v > max) return;
        }
        onSet();
      });
    }
  });
  // The graphics switch (R20): the tick box and Ctrl/Cmd+Shift+\ are the same switch (applyGraphicsSwitch).
  $id('set-graphics')?.addEventListener('change', () => { setSettings(setGraphics($id('set-graphics').checked)); applyGraphicsSwitch(true); });
  $id('set-uiLanguage')?.addEventListener('change', async (e) => {
    const newLang = e.target.value;
    setSettings(saveSettings({ uiLanguage: newLang }));
    await setLocale(newLang);
    populateUiLanguageDropdown();
    populateLanguageDropdown();
    announce(t('aria.language_changed', { language: newLang }));
  });
  // X8: the acronym list (Settings > Braille); the braille follows when it changes (web/settings-panes.mjs bindAcronymsBox).
  bindAcronymsBox($id('set-acronyms'), (list) => { setSettings(saveSettings({ acronyms: list })); render(); });
  // X6 (Paul, 5 Dec 2026): the braille pane's "Print above each line" tick box (settings.interline, kept on this computer; the braille is unchanged)
  if ($id('chkInterline')) {
    $id('chkInterline').checked = !!settings.interline;
    $id('chkInterline').addEventListener('change', () => { setSettings(saveSettings({ interline: $id('chkInterline').checked })); render(); });
  }
  $id('set-commentAuthor')?.addEventListener('change', () => { setSettings(saveSettings({ commentAuthor: $id('set-commentAuthor').value })); });   // X7: the name comments are signed with
  $id('set-includeCovers')?.addEventListener('change', () => {
    setSettings(saveSettings({ includeCovers: $id('set-includeCovers').checked }));
    render();
  });
  // Transcriber tools: shows or hides tools only, so there is nothing to re-render (the braille never depends on it).
  $id('set-transcriberTools')?.addEventListener('change', () => {
    setTranscriberTools($id('set-transcriberTools').checked);
    setSettings(saveSettings({ transcriberTools }));
    applyTranscriberTools();
    if (settings.graphics === true) applyGraphicsSwitch(false); else document.body.classList.toggle('graphics-on', false);   // F12-13 (Paul, 10 Dec 2026): graphics are in force only with the tools on, so they follow this switch
    commentsApi?.onToolsChanged();                    // X7: comments are a Transcriber tool
    if (lastModel) updateSymbolNotice(lastModel, lastFormatOpts);
    // The Advanced Production tab goes with the switch (Paul, 4 Nov 2026, section P item 2): if it was open, Settings goes back to User Interface.
    if (!transcriberTools) { const adv = document.querySelector('#settingsDialog .tab-btn[data-tab="tab-advanced"]'); if (adv && adv.classList.contains('active')) document.querySelector('#settingsDialog .tab-btn[data-tab="tab-display"]')?.click(); }
    announce(t(transcriberTools ? 'app.settings.transcriber_tools_on' : 'app.settings.transcriber_tools_off'));
  });
  $id('set-asciiBraille')?.addEventListener('change', () => {
    setSettings(saveSettings({ asciiBraille: $id('set-asciiBraille').checked }));
    render();
  });
  $id('set-showExplanationBar')?.addEventListener('change', () => {
    setSettings(saveSettings({ showExplanationBar: $id('set-showExplanationBar').checked }));
    applyExplanationBarVisibility();
  });
  $id('set-showTitleField')?.addEventListener('change', () => {
    setSettings(saveSettings({ showTitleField: $id('set-showTitleField').checked }));
    applyTitleFieldVisibility();
  });
  // Relaxed braille (A91; Paul, 2 Nov 2026: part of the template): the Contractions line under Braille code (no ?relaxed= switch since Paul, 19 Nov 2026; shown with a UEB contracted
  // code). Done in the Choose contractions dialog saves the ticks, empties the braille caches and brailles the document again at once (relaxedProfileNow
  // would also empty them at the next render; this is the render), and the template picker shows "(modified)" if they differ from the template's. A second
  // tab reads the stored ticks at its own next render, and contractions-ui.mjs's storage listener makes it render at once.
  initContractionsUI({
    field: $id('contractionsField'), button: $id('contractionsBtn'), line: $id('contractionsLine'), label: $id('contractionsLabel'), codeSelect: $id('set-language'), t,
    onChange: () => { setSettings({ ...settings, contractions: loadSettings().contractions }); clearTranslationCache(); scheduleRender(); templateUi?.refresh(); },
    getCurrent: () => ({ settings, doc: loadedDocInfo.options || {}, producer: cleanProducer(loadedDocInfo.options) }),
    // Stage 4 (decision H): the dialog's sample sentence and "left out in this document" use the editor's own engine and table in force, and the document's text
    getEngine: async () => ({ louis, table: getActiveTable() }),
    // The demonstration document the editor opens with (seed) is not counted: untouched, it is "no document" (Paul, 3 Oct 2026: S1).
    getDocumentText: () => { const text = documentTextForReport(); return text === seedDocText ? '' : text; },
  });

  // Templates (X1; Paul, 1 Nov 2026): the picker at the top of Settings. Choosing one saves its values like any change in the controls (the braille code goes
  // to the front of the recent codes, onSet), fills the controls from them, replaces the document's Braille formatting options with the template's
  // document part (Book details stay), and brailles again. The "modified" state compares the settings in force, and the open document's options, with it.
  templateUi = bindTemplateUi($id('settingsDialog'), {
    // `producer`: the open document's producer fields (Book details: agency, place, ...), which Save and Save as take into the template; they never make it "modified".
    getCurrent: () => ({ settings, doc: loadedDocInfo.options || {}, producer: cleanProducer(loadedDocInfo.options) }),
    say: (m) => { setStatus(m); announce(m); },
    apply: async (template) => {
      setSettings(saveSettings(settingsPatch(template, settings)));
      const before = JSON.stringify(loadedDocInfo.options || {});
      const options = producerPatch(template.producer, docPatch(template.doc, loadedDocInfo.options));   // only EMPTY producer fields are filled
      replaceLoadedDocInfo({ ...loadedDocInfo, options });
      if (JSON.stringify(options) !== before) { setContentChangedSinceClean(true); setDocInfoChangedSinceClean(true); }
      clearTranslationCache();
      applySettingsToUI();   // the controls (and the document options) show the new values
      onSet();               // saves them as the controls hold them, finds the braille code's tables, and brailles again
    },
  });

  // Automatic hardware embosser USB hotplug detection
  // (Put aside with writing to embossers, P-HW, Paul 4 Nov 2026: it would change the page size when an embosser was plugged in.)
  onHardware(() => spooler.initEmbosserAutoDetect((profile) => {
    setSettings(saveSettings(profile.presets));
    applySettingsToUI();
    render();
    const msg = t('app.spool.detected', { name: profile.name, cells: profile.presets.cells, lines: profile.presets.lines, baud: profile.presets.baudRate || 9600 });
    setStatus(msg);
    announce(msg);
  }, () => {
    setStatus(t('spooler.status_disconnected'));
    announce(t('spooler.status_disconnected'));
  }));

  const handleEmbossPrint = async () => {
    const tell = (msg) => { setStatus(msg); announce(msg); };
    const connType = ['serial', 'hid', 'ble', 'network'].includes(settings.connectionType) ? settings.connectionType : 'serial';
    // S3c (audit 15 Oct #22, S2-Q2): the browser lets a page show its device chooser (serial port, HID, Bluetooth) only soon after
    // a click, and a long wait for the braille of a big book makes it forget the click. So the device is asked for FIRST, here,
    // before anything is awaited; the braille is waited for afterwards; then it is sent to the device chosen.
    let choice = null;
    if (connType !== 'network') {
      choice = await spooler.chooseEmbosserTarget(connType, { onStatus: tell, text: uiText });
      if (!choice.ok) {
        // unsupported: why; cancelled: nothing was sent; anything else: the plain reason chooseEmbosserTarget gives
        tell(choice.method === 'cancelled' ? `${choice.message} ${tOr('ui.export_nothing_sent_short', 'Nothing was sent.')}` : choice.message);
        return;
      }
    }
    // S2a #2/#3: only the braille of the document and settings as they are now (see currentOutput / waitForCurrentOutput)
    commitPendingCardDrafts();
    let out = currentOutput();
    if (!out) {
      const res = await waitForCurrentOutput();
      if (!res.out) { refuseOutput('emboss', res); return; }
      out = res.out;
    }
    const brfNow = out.brf;   // the braille checked above, not whatever a later render leaves in lastBrf
    if (!brfNow) return;

    if (connType === 'network') {
      try {
        announce(t('app.embosser.sending_network', { host: settings.networkHost || '192.168.1.150' }));
        setStatus(t('app.embosser.sending_network', { host: settings.networkHost || '192.168.1.150' }));
        const res = await spooler.spoolToNetworkEmbosser(brfNow, {
          host: settings.networkHost || '192.168.1.150',
          port: settings.networkPort || 9100,
          embosser: settings.embosser || 'generic',
          duplex: settings.embosserDuplex || 'double',
          width: settings.cells || 38,
          depth: settings.lines || 25,
          onStatus: (msg) => { setStatus(msg); announce(msg); },
          text: uiText,
        });
        if (res.message) {
          setStatus(res.message);
          announce(res.message);
        }
      } catch (err) {
        console.warn('Network embosser error:', err);
        setStatus(t('app.embosser.network_error', { message: err.message }));
        announce(t('app.embosser.network_error', { message: err.message }));
      }
      return;
    }

    announce(t('spooler.status_connecting'));
    setStatus(t('spooler.status_connecting'));
    const res = await spooler.sendToEmbosserTarget(brfNow, choice, {
      embosser: settings.embosser || 'generic',
      duplex: settings.embosserDuplex || 'double',
      width: settings.cells || 38,
      depth: settings.lines || 25,
      baudRate: settings.baudRate || 9600,
      onStatus: (msg) => { setStatus(msg); announce(msg); },
      text: uiText,
    });
    if (!res.success) console.warn('Embosser hardware communication error:', res.message);
    if (res.success) tell(res.message);
    else if (res.method === 'cancelled') tell(`${res.message || t('app.embosser.cancelled')} ${tOr('ui.export_nothing_sent_short', 'Nothing was sent.')}`);
    else tell(res.message || t('spooler.status_error', { message: '' }));
  };
  onHardware(() => {
    $id('embossBtn')?.addEventListener('click', handleEmbossPrint);
    $id('spoolBtn')?.addEventListener('click', handleEmbossPrint);
  });

  // ---- Tactile Display (Monarch / DotPad / HID) Connection & Streaming ----
  const btnConnectTactile = $id('btnConnectTactile');
  const btnConnectHid = $id('btnConnectHid');
  const btnDisconnectTactile = $id('btnDisconnectTactile');
  const btnSimulateTactile = $id('btnSimulateTactile');
  const btnSimulateDotPad = $id('btnSimulateDotPad');
  const tactileConnStatus = $id('tactileConnStatus');

  // `resetBar` false for the display's 'viewport' events: they fire on every caret move (the display follows the caret), and each used to put the
  // explanation bar back to its hint a moment after the word's explanation was shown (feedback 17 Oct 2026, item 14b: the bar went blank/hint while typing).
  function updateTactileDisplayUI({ resetBar = true } = {}) {
    const isConn = tactileDisplay.isConnected();
    const info = tactileDisplay.getConnectionInfo();
    if (tactileConnStatus) {
      tactileConnStatus.textContent = isConn ? t('ui.display_connected', { name: info.name }) : t('app.settings.tactile_none');
      tactileConnStatus.style.color = isConn ? 'var(--accent-text)' : 'var(--muted)';
    }
    const badge = $id('tactileDisplayBadge');
    if (badge) badge.style.display = isConn ? 'inline-flex' : 'none';
    updateBrailleTabsVisibility();
    if (btnConnectTactile) btnConnectTactile.style.display = isConn ? 'none' : 'inline-block';
    if (btnConnectHid) btnConnectHid.style.display = isConn ? 'none' : 'inline-block';
    if (btnDisconnectTactile) btnDisconnectTactile.style.display = isConn ? 'inline-block' : 'none';
    if (resetBar) showIdleStatus();
  }

  $id('tactilePrevBtn')?.addEventListener('click', () => {
    tactileDisplay.prevPage();
    const lbl = $id('tactileDisplayLbl');
    if (lbl) {
      const p = (typeof tactileDisplay.getCurrentPage === 'function') ? tactileDisplay.getCurrentPage() : 1;
      lbl.textContent = t('app.panels.monarch_lines', { from: (p - 1) * 10 + 1, to: p * 10 });
    }
  });
  $id('tactileNextBtn')?.addEventListener('click', () => {
    tactileDisplay.nextPage();
    const lbl = $id('tactileDisplayLbl');
    if (lbl) {
      const p = (typeof tactileDisplay.getCurrentPage === 'function') ? tactileDisplay.getCurrentPage() : 2;
      lbl.textContent = t('app.panels.monarch_lines', { from: (p - 1) * 10 + 1, to: p * 10 });
    }
  });

  const tabViewBraille = $id('tabViewBraille');
  const tabViewDotPad = $id('tabViewDotPad');
  const tabViewMonarch = $id('tabViewMonarch');
  const braillePane = $id('braille');
  const dotpadPanel = $id('dotpadPanel');
  const monarchPanel = $id('monarchPanel');

  tabViewBraille?.addEventListener('click', () => switchBrailleTab('braille'));
  tabViewDotPad?.addEventListener('click', () => switchBrailleTab('dotpad'));
  tabViewMonarch?.addEventListener('click', () => switchBrailleTab('monarch'));

  // Monarch Canvas wheel navigation (scroll through 10-line frames)
  $id('monarchPanelCanvas')?.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.deltaY > 0) {
      tactileDisplay.nextPage();
    } else if (e.deltaY < 0) {
      tactileDisplay.prevPage();
    }
    drawMonarchEmulator(tactileDisplay.getMonarchActiveFrame());
  }, { passive: false });

  // Monarch Canvas click interaction for bidirectional caret & word synchronization
  $id('monarchPanelCanvas')?.addEventListener('click', (e) => {
    const canvas = $id('monarchPanelCanvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const cx = x * scaleX;
    const cy = y * scaleY;

    const activeFrame = tactileDisplay.getMonarchActiveFrame();
    if (!activeFrame) return;

    const marginX = 14, marginY = 12;
    const gridW = canvas.width - (marginX * 2);
    const gridH = canvas.height - (marginY * 2);
    const cellRow = Math.max(0, Math.min(9, Math.floor((cy - marginY) / (gridH / 10))));
    const cellCol = Math.max(0, Math.min(31, Math.floor((cx - marginX) / (gridW / 32))));

    const docLineIdx = (activeFrame.startLine || 0) + cellRow;
    tactileDisplay.activeLineIndex = docLineIdx;

    let targetBlock = lastTrace?.rows ? lastTrace.rows[docLineIdx] : null;
    if (targetBlock == null || targetBlock < 0) {
      if (brailleEl._virtualBraille?.isVirtualized()) {
        const it = brailleEl._virtualBraille.getItems()[docLineIdx];
        if (it && it.block != null) targetBlock = it.block;
      } else {
        const row = brailleEl.querySelectorAll('.brl-row')[docLineIdx];
        if (row && row.dataset.block != null) targetBlock = Number(row.dataset.block);
      }
    }

    let targetUnit = 0;
    let targetChar = -1;

    const rCells = lastTrace?.rowCells ? lastTrace.rowCells[docLineIdx] : null;
    if (rCells && rCells.length > 0) {
      let src = rCells[cellCol];
      if (!src) {
        let closestSrc = null, minDiff = Infinity;
        for (let ci = 0; ci < rCells.length; ci++) {
          if (rCells[ci] && typeof rCells[ci].c === 'number') {
            const diff = Math.abs(ci - cellCol);
            if (diff < minDiff) { minDiff = diff; closestSrc = rCells[ci]; }
          }
        }
        if (minDiff <= 3) src = closestSrc;
      }
      if (src && typeof src.c === 'number') {
        targetUnit = src.u || 0;
        targetChar = src.c;
      }
    }

    if (targetChar >= 0 && targetBlock != null && targetBlock >= 0) {
      const text = getCellText()[`${targetBlock}:${targetUnit}`];
      if (text != null && text.length > 0) {
        const [s, en] = wordRangeAt(text, targetChar);
        highlightWord(targetBlock, targetUnit, s, en, null, 'monarch');
        showRuleInfo(text.slice(s, en));
        drawMonarchEmulator(tactileDisplay.getMonarchActiveFrame());
        return;
      }
    }

    if (targetBlock != null && !isNaN(targetBlock) && targetBlock >= 0) {
      clearWordLink();
      linkByBlock(targetBlock, true);
      const text = getCellText()[`${targetBlock}:0`];
      if (text) showRuleInfo(text.split(/\s+/)[0] || text);
      const pe = editorEl.querySelector(`[data-block-idx="${targetBlock}"]`);
      if (pe && !isElementVisibleIn(pe, editorEl)) {
        pe.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      drawMonarchEmulator(tactileDisplay.getMonarchActiveFrame());
    }
  });

  // DotPad Hardware button handlers
  $id('dotpadBtnLP')?.addEventListener('click', () => tactileDisplay.prevPage());
  $id('dotpadBtnRP')?.addEventListener('click', () => tactileDisplay.nextPage());
  $id('dotpadBtnF1')?.addEventListener('click', () => onReadClick());
  $id('dotpadBtnF2')?.addEventListener('click', () => {
    tactileDisplay.setPage(1);
    const root = editorEl.querySelector('[data-block-idx="0"]');
    if (root) {
      linkByBlock(0, true);
      scrollWithin(editorEl, root, { block: 'center', behavior: 'smooth' });
    }
  });
  $id('dotpadBtnF3')?.addEventListener('click', () => {
    toggleDotpadInvert();
    drawDotPadEmulator(tactileDisplay.getDotPadActiveFrame());
  });
  $id('dotpadBtnF4')?.addEventListener('click', () => {
    scheduleRender();
    announce(t('app.tactile.dotpad_refreshed'));
  });

  // Click interaction on emulator canvases for bidirectional caret & word synchronization
  $id('dotpadPanelCanvas')?.addEventListener('click', (e) => {
    const canvas = $id('dotpadPanelCanvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const cx = x * scaleX;
    const cy = y * scaleY;

    const activeFrame = tactileDisplay.getDotPadActiveFrame();
    if (!activeFrame) return;

    if (activeFrame.isGraphic) {
      const pageOffset = ((activeFrame.pageNumber || 1) - 1) * 10;
      const pe = editorEl.querySelector(`[data-block-idx="${pageOffset}"]`);
      if (pe) {
        linkByBlock(pageOffset, true);
        pe.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        showRuleInfo('Tactile Graphic');
      }
      return;
    }

    const marginX = 16, marginY = 14;
    const gridW = canvas.width - (marginX * 2);
    const gridH = canvas.height - (marginY * 2);
    const cellRow = Math.max(0, Math.min(9, Math.floor((cy - marginY) / (gridH / 10))));
    const cellCol = Math.max(0, Math.min(19, Math.floor((cx - marginX) / (gridW / 20))));

    const docLineIdx = (activeFrame.startLine || 0) + cellRow;
    tactileDisplay.activeLineIndex = docLineIdx;

    let targetBlock = lastTrace?.rows ? lastTrace.rows[docLineIdx] : null;
    if (targetBlock == null || targetBlock < 0) {
      if (brailleEl._virtualBraille?.isVirtualized()) {
        const it = brailleEl._virtualBraille.getItems()[docLineIdx];
        if (it && it.block != null) targetBlock = it.block;
      } else {
        const row = brailleEl.querySelectorAll('.brl-row')[docLineIdx];
        if (row && row.dataset.block != null) targetBlock = Number(row.dataset.block);
      }
    }

    let targetUnit = 0;
    let targetChar = -1;

    const rCells = lastTrace?.rowCells ? lastTrace.rowCells[docLineIdx] : null;
    if (rCells && rCells.length > 0) {
      let src = rCells[cellCol];
      if (!src) {
        let closestSrc = null, minDiff = Infinity;
        for (let ci = 0; ci < rCells.length; ci++) {
          if (rCells[ci] && typeof rCells[ci].c === 'number') {
            const diff = Math.abs(ci - cellCol);
            if (diff < minDiff) { minDiff = diff; closestSrc = rCells[ci]; }
          }
        }
        if (minDiff <= 3) src = closestSrc;
      }
      if (src && typeof src.c === 'number') {
        targetUnit = src.u || 0;
        targetChar = src.c;
      }
    }

    if (targetChar >= 0 && targetBlock != null && targetBlock >= 0) {
      const text = getCellText()[`${targetBlock}:${targetUnit}`];
      if (text != null && text.length > 0) {
        const [s, en] = wordRangeAt(text, targetChar);
        highlightWord(targetBlock, targetUnit, s, en, null, 'dotpad');
        showRuleInfo(text.slice(s, en));
        drawDotPadEmulator(tactileDisplay.getDotPadActiveFrame());
        return;
      }
    }

    if (targetBlock != null && !isNaN(targetBlock) && targetBlock >= 0) {
      clearWordLink();
      linkByBlock(targetBlock, true);
      const text = getCellText()[`${targetBlock}:0`];
      if (text) showRuleInfo(text.split(/\s+/)[0] || text);
      const pe = editorEl.querySelector(`[data-block-idx="${targetBlock}"]`);
      if (pe && !isElementVisibleIn(pe, editorEl)) {
        pe.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      drawDotPadEmulator(tactileDisplay.getDotPadActiveFrame());
    }
  });

  $id('dotpadTextCanvas')?.addEventListener('click', (e) => {
    const canvas = $id('dotpadTextCanvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const scaleX = canvas.width / rect.width;
    const cx = x * scaleX;

    const activeFrame = tactileDisplay.getDotPadActiveFrame();
    if (!activeFrame) return;

    const cols = 60;
    const marginX = 16;
    const gridW = canvas.width - (marginX * 2);
    const stepX = gridW / (cols - 1);
    const relX = cx - marginX;
    const cellCol = Math.max(0, Math.min(19, Math.floor((relX + stepX) / (3 * stepX))));

    const activeLine = (typeof activeFrame.activeLine === 'number') ? activeFrame.activeLine : (activeFrame.startLine || 0);
    tactileDisplay.activeLineIndex = activeLine;

    let targetBlock = lastTrace?.rows ? lastTrace.rows[activeLine] : null;
    if (targetBlock == null || targetBlock < 0) {
      if (brailleEl._virtualBraille?.isVirtualized()) {
        const it = brailleEl._virtualBraille.getItems()[activeLine];
        if (it && it.block != null) targetBlock = it.block;
      } else {
        const row = brailleEl.querySelectorAll('.brl-row')[activeLine];
        if (row && row.dataset.block != null) targetBlock = Number(row.dataset.block);
      }
    }

    let targetUnit = 0;
    let targetChar = -1;

    const rCells = lastTrace?.rowCells ? lastTrace.rowCells[activeLine] : null;
    if (rCells && rCells.length > 0) {
      let src = rCells[cellCol];
      if (!src) {
        let closestSrc = null, minDiff = Infinity;
        for (let ci = 0; ci < rCells.length; ci++) {
          if (rCells[ci] && typeof rCells[ci].c === 'number') {
            const diff = Math.abs(ci - cellCol);
            if (diff < minDiff) { minDiff = diff; closestSrc = rCells[ci]; }
          }
        }
        if (minDiff <= 3) src = closestSrc;
      }
      if (src && typeof src.c === 'number') {
        targetUnit = src.u || 0;
        targetChar = src.c;
      }
    }

    if (targetChar >= 0 && targetBlock != null && targetBlock >= 0) {
      const text = getCellText()[`${targetBlock}:${targetUnit}`];
      if (text != null && text.length > 0) {
        const [s, en] = wordRangeAt(text, targetChar);
        highlightWord(targetBlock, targetUnit, s, en, null, 'dotpad');
        showRuleInfo(text.slice(s, en));
        drawDotPadEmulator(tactileDisplay.getDotPadActiveFrame());
        return;
      }
    }

    if (targetBlock != null && !isNaN(targetBlock) && targetBlock >= 0) {
      clearWordLink();
      linkByBlock(targetBlock, true);
      const text = getCellText()[`${targetBlock}:0`];
      if (text) showRuleInfo(text.split(/\s+/)[0] || text);
      const pe = editorEl.querySelector(`[data-block-idx="${targetBlock}"]`);
      if (pe && !isElementVisibleIn(pe, editorEl)) {
        pe.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      drawDotPadEmulator(tactileDisplay.getDotPadActiveFrame());
    }
  });

  tactileDisplay.subscribe((event, data) => {
    if (event === 'connect' || event === 'disconnect' || event === 'viewport') {
      updateTactileDisplayUI({ resetBar: event !== 'viewport' });
      if (getCurrentBrailleTab() === 'monarch') {
        const frame = data?.activeFrame || tactileDisplay.getMonarchActiveFrame();
        drawMonarchEmulator(frame);
      } else {
        const frame = data?.activeFrame || tactileDisplay.getDotPadActiveFrame();
        drawDotPadEmulator(frame);
      }
    }
    if (event === 'connect') {
      scheduleRender();
    }
  });

  onHardware(() => btnConnectTactile?.addEventListener('click', async () => {
    if (tactileConnStatus) tactileConnStatus.textContent = t('app.tactile.scanning_ble');
    const res = await tactileDisplay.connect({ transport: 'bluetooth', target: 'dotpad' });
    if (!res.success) {
      if (tactileConnStatus) tactileConnStatus.textContent = res.error || t('ui.connection_cancelled');
    } else {
      announce(t('spooler.status_connected', { device: res.name }));
      const isDot = res.profile?.id === 'dotpad';
      const targetEmbosser = isDot ? 'dotpad' : 'monarch';
      if (settings.madeFor !== targetEmbosser) {   // (P-J: the device is "Made for" now, not an embosser model)
        if ($id('set-madeFor')) $id('set-madeFor').value = targetEmbosser;
        applyMadeForSize(document, targetEmbosser, settings.mode);
        onSet();
      }
      switchBrailleTab('dotpad');
    }
    updateTactileDisplayUI();
  }));

  onHardware(() => btnConnectHid?.addEventListener('click', async () => {
    if (tactileConnStatus) tactileConnStatus.textContent = t('app.tactile.scanning_hid');
    const res = await tactileDisplay.connect({ transport: 'hid', target: 'monarch' });
    if (!res.success) {
      if (tactileConnStatus) tactileConnStatus.textContent = res.error || t('ui.connection_cancelled');
    } else {
      announce(t('spooler.status_connected', { device: res.name }));
      if (settings.madeFor !== 'monarch') {
        if ($id('set-madeFor')) $id('set-madeFor').value = 'monarch';
        applyMadeForSize(document, 'monarch', settings.mode);
        onSet();
      }
    }
    updateTactileDisplayUI();
  }));

  onHardware(() => btnDisconnectTactile?.addEventListener('click', async () => {
    await tactileDisplay.disconnect();
    announce(t('app.tactile.disconnected'));
    updateTactileDisplayUI();
  }));

  onHardware(() => btnSimulateTactile?.addEventListener('click', async () => {
    await tactileDisplay.connect({ transport: 'simulated', target: 'monarch' });
    announce(t('app.tactile.sim_monarch'));
    if (settings.madeFor !== 'monarch') {
      if ($id('set-madeFor')) $id('set-madeFor').value = 'monarch';
      applyMadeForSize(document, 'monarch', settings.mode);
      onSet();
    }
    updateTactileDisplayUI();
  }));

  onHardware(() => btnSimulateDotPad?.addEventListener('click', async () => {
    await tactileDisplay.connect({ transport: 'dotpad-simulated', target: 'dotpad' });
    announce(t('app.tactile.sim_dotpad'));
    if (settings.madeFor !== 'dotpad') {
      if ($id('set-madeFor')) $id('set-madeFor').value = 'dotpad';
      applyMadeForSize(document, 'dotpad', settings.mode);
      onSet();
    }
    updateTactileDisplayUI();
    switchBrailleTab('dotpad');
  }));

  // Attempt silent background auto-reconnection to any previously paired tactile display
  // (P-M, Paul 4 Nov 2026: a live connection is put aside - nothing reconnects unless the hardware is switched on, hardwareEnabled)
  onHardware(() => tactileDisplay.autoReconnect('dotpad').then((res) => {
    if (res && res.success) {
      announce(t('app.tactile.reconnected', { device: res.name }));
      const isDot = res.profile?.id === 'dotpad';
      const targetEmbosser = isDot ? 'dotpad' : 'monarch';
      if (settings.madeFor !== targetEmbosser) {
        if ($id('set-madeFor')) $id('set-madeFor').value = targetEmbosser;
        applyMadeForSize(document, targetEmbosser, settings.mode);
        onSet();
      }
      updateTactileDisplayUI();
    }
  }).catch(() => {}));

  // ---- Undo & Redo History System ----
  // Snapshots are serialised JSON strings (what parseEditorState takes) keyed by a cheap
  // FNV hash, so "did anything change?" is a string compare, not a second stringify of
  // the whole document. Snapshots are taken at most once per HISTORY_DEBOUNCE_MS burst of
  // updates (plus always on blur, save, undo/redo and clear), not on every keystroke.
  const HISTORY_DEBOUNCE_MS = 400;
  const HISTORY_MAX = 80;
  const historyStack = [];      // [{ state: <json string>, hash, desc, ref: EditorState }]
  let historyIndex = -1;
  let isHistoryUpdating = false;
  let historyTimer = 0;
  let pendingHistoryDesc = null;

  function recordHistoryState(description = 'edit') {
    if (isHistoryUpdating) return;
    if (historyTimer) { clearTimeout(historyTimer); historyTimer = 0; pendingHistoryDesc = null; }
    try {
      const editorState = editor.getEditorState();
      const cur = historyStack[historyIndex];
      // Identity fast-path: the exact EditorState we last snapshotted → nothing to record.
      if (cur && cur.ref === editorState) return;
      const json = JSON.stringify(editorState.toJSON());
      const hash = hashString(json);
      // Same content as the current history position (e.g. a selection-only update).
      if (cur && cur.hash === hash && cur.state === json) { cur.ref = editorState; return; }
      if (historyIndex < historyStack.length - 1) {
        historyStack.splice(historyIndex + 1);          // a new edit after undo drops the redo branch
      }
      historyStack.push({ state: json, hash, desc: description, ref: editorState });
      if (historyStack.length > HISTORY_MAX) historyStack.shift();
      historyIndex = historyStack.length - 1;
      updateUndoRedoUI();
    } catch (e) {
      console.warn('recordHistoryState recovery:', e);
    }
  }

  // Coalesce a burst of updates into one snapshot, taken HISTORY_DEBOUNCE_MS after the last one.
  function scheduleHistorySnapshot(description = 'typing') {
    if (isHistoryUpdating) return;
    if (historyStack.length === 0) { recordHistoryState('initial'); return; }   // baseline is immediate
    pendingHistoryDesc = description;
    if (historyTimer) clearTimeout(historyTimer);
    historyTimer = setTimeout(() => {
      historyTimer = 0;
      const d = pendingHistoryDesc || 'typing';
      pendingHistoryDesc = null;
      recordHistoryState(d);
    }, HISTORY_DEBOUNCE_MS);
  }

  // Take any pending snapshot *now* (before undo/redo/save/clear, and on blur) so nothing
  // typed in the last few hundred ms is lost from the undo stack.
  function flushHistorySnapshot() {
    if (!historyTimer) return;
    clearTimeout(historyTimer); historyTimer = 0;
    const d = pendingHistoryDesc || 'typing';
    pendingHistoryDesc = null;
    recordHistoryState(d);
  }
  // Leaving the editor (clicking a toolbar button, a dialog, another pane) ends the burst.
  $id('editor')?.addEventListener('blur', flushHistorySnapshot);
  window.__flushHistorySnapshot = flushHistorySnapshot;   // X9 / W16: Put the print back is a step of its own in the undo history

  // A newly loaded document is the undo floor. Deferred so the load's editor update has
  // been committed before the baseline snapshot is taken.
  resetUndoHistory = () => {
    if (historyTimer) { clearTimeout(historyTimer); historyTimer = 0; pendingHistoryDesc = null; }
    historyStack.length = 0;
    historyIndex = -1;
    updateUndoRedoUI();
    setTimeout(() => recordHistoryState('loaded document'), 0);
  };

  function updateUndoRedoUI() {
    const btnUndo = $id('btnUndo');
    const btnRedo = $id('btnRedo');
    if (btnUndo) {
      btnUndo.disabled = historyIndex <= 0;
    }
    if (btnRedo) {
      btnRedo.disabled = historyIndex >= historyStack.length - 1;
    }
  }

  // F9 item B (APH feedback, 9 Oct 2026): Undo and Redo put a whole saved state back, which rebuilds the print pane; in Safari the
  // pane's scroll position fell to 0 (the top of a 1,200-page book) and in Chrome it drifted, so the writer lost their place.
  // The first top-level block that differs between the two states is where the change was: the view is put back, then the block
  // is brought into view if it is not and the caret placed in it.
  function firstChangedBlock(fromJson, toJson) {
    try {
      const a = JSON.parse(fromJson).root.children, b = JSON.parse(toJson).root.children;
      const n = Math.min(a.length, b.length);
      for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return i;
      return a.length === b.length ? -1 : n;
    } catch { return -1; }
  }
  function keepViewAfterHistory(fromJson, toJson, scrollTop) {
    const idx = firstChangedBlock(fromJson, toJson);
    editorEl.scrollTop = scrollTop;
    let node = null;
    try {
      editor.update(() => {
        const kids = $getRoot().getChildren();
        node = kids[Math.min(Math.max(idx, 0), kids.length - 1)] || null;
        if (idx >= 0 && node && typeof node.selectEnd === 'function' && !$isListNode(node)) { try { node.selectEnd(); } catch { /* an atomic block: no caret */ } }
      }, { discrete: true });
    } catch { /* leave the view as restored */ }
    const el = node && editor.getElementByKey(node.getKey());
    if (idx >= 0 && el && !isElementVisibleIn(el, editorEl, 0)) {
      editorEl.scrollTop = Math.max(0, el.offsetTop - editorEl.offsetTop - Math.round(editorEl.clientHeight / 3));
      if (!isElementVisibleIn(el, editorEl, 0)) scrollWithin(editorEl, el, { block: 'center' });
    }
  }

  // W18 (5 Dec 2026): the state to go back to. A snapshot keeps the editor's own state object (`ref`) beside its JSON; putting that object back keeps
  // every node's key, so Lexical redraws only the paragraphs that differ. Rebuilding from the JSON gave every node a new key and redrew the whole
  // document (a whole novel: about half a second an undo in Firefox). The object is used only while it still matches its JSON exactly (nothing
  // has changed a node in place since); otherwise the JSON, as before.
  function historyStateOf(item) {
    try {
      if (item.ref && item.ref !== editor.getEditorState()) {
        const json = JSON.stringify(item.ref.toJSON());
        if (json === item.state) return item.ref;
      }
    } catch { /* fall back to the JSON */ }
    return editor.parseEditorState(item.state);
  }

  function performUndo() {
    flushHistorySnapshot();                 // anything typed in the last burst is undone first
    if (historyIndex > 0) {
      const scrollTop = editorEl.scrollTop, fromJson = historyStack[historyIndex]?.state;
      historyIndex--;
      const item = historyStack[historyIndex];
      if (item && item.state) {
        isHistoryUpdating = true;
        try {
          editor.setEditorState(historyStateOf(item), { tag: 'historic' });   // 'historic': the list markers and the like are redrawn for the whole document
          item.ref = editor.getEditorState();    // identity fast-path for the next snapshot attempt
          keepViewAfterHistory(fromJson, item.state, scrollTop);
          announce(t('app.history.undo'));
          setStatus(t('app.history.undo_status', { what: item.desc || t('app.history.change') }));
          ding();
        } finally {
          isHistoryUpdating = false;
          updateUndoRedoUI();
        }
      }
    } else {
      announce(t('app.history.nothing_undo'));
    }
  }

  function performRedo() {
    flushHistorySnapshot();
    if (historyIndex < historyStack.length - 1) {
      const scrollTop = editorEl.scrollTop, fromJson = historyStack[historyIndex]?.state;
      historyIndex++;
      const item = historyStack[historyIndex];
      if (item && item.state) {
        isHistoryUpdating = true;
        try {
          editor.setEditorState(historyStateOf(item), { tag: 'historic' });   // 'historic': the list markers and the like are redrawn for the whole document
          item.ref = editor.getEditorState();
          keepViewAfterHistory(fromJson, item.state, scrollTop);
          announce(t('app.history.redo'));
          setStatus(t('app.history.redo_status', { what: item.desc || t('app.history.change') }));
          ding();
        } finally {
          isHistoryUpdating = false;
          updateUndoRedoUI();
        }
      }
    } else {
      announce(t('app.history.nothing_redo'));
    }
  }

  $id('btnUndo')?.addEventListener('click', () => performUndo());
  $id('btnRedo')?.addEventListener('click', () => performRedo());

  $id('btnClear')?.addEventListener('click', () => {
    if (isDocumentDirty()) {
      const ok = window.confirm(t('messages.unsaved_clear', 'You have unsaved changes. Are you sure you want to clear the document?'));
      if (!ok) return;
    }
    recordHistoryState('before clear');
    editor.update(() => {
      const root = $getRoot();
      root.clear();
      const p = $createParagraphNode();
      root.append(p);
    });
    recordHistoryState('clear');
    forgetLoadedTitle();       // a new document: the old file's title must not stay on line 1 of the braille (1 Oct 2026)
    clearAutosaveSnapshot();   // an explicit Clear discards the autosave backup too (Undo still brings the text back)
    announce(t('app.history.cleared'));
    setStatus(t('app.history.cleared'));
    ding();
    editor.focus();
  });

  // ---- Hardware controls (only where a test switches them on) and the graphics switch (Ctrl/Cmd+Shift+\) ----
  try { localStorage.removeItem('emboss_expert_hardware'); } catch {}   // the old, never-persisted key
  // One Emboss (Paul, 4 Nov 2026, P-HW / P-M): writing to embossers and live displays is put aside. The code stays, unshown: the hardware shows only where a test
  // switches it on (hardwareEnabled, settings.mjs) and the saved expertHardware says so. Ctrl/Cmd+Shift+\ no longer toggles it (Paul, 11 Nov 2026, R20): it is the
  // graphics switch, the same as Settings > User Interface > Tactile graphics (applyGraphicsSwitch, below).
  document.body.classList.toggle('expert-hardware', hardwareEnabled() && settings.expertHardware === true);
  document.body.classList.toggle('graphics-on', graphicsOn(settings));

  window.addEventListener('keydown', (e) => {
    // The graphics switch: Ctrl+Shift+\ or Cmd+Shift+\
    if (isGraphicsKey(e)) {
      if (!transcriberToolsOn()) return;   // F12-13 (Paul, 10 Dec 2026): the key works only with Transcriber tools on
      e.preventDefault();
      setSettings(setGraphics(settings.graphics !== true));
      applyGraphicsSwitch(true);
      return;
    }

    // Braille formatting… dialog: Ctrl/Cmd+Alt+B (works from the editor, not while a dialog is open)
    if (e.altKey && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyB') {
      e.preventDefault();
      if (!transcriberToolsOn()) { announce(tOr('app.braille_fmt.transcriber_only', 'The formatting options for this block are transcriber tools. Turn on Transcriber tools in Settings to see them.')); return; }
      if (!document.querySelector('dialog[open]')) openBrailleFmtDialog();
      return;
    }

    // K9 Remove box: Ctrl/Cmd+Alt+U (works from the editor, not while a dialog is open; everyone's shortcut,
    // not gated on Transcriber tools — see unboxAtCaret).
    if (e.altKey && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyU') {
      e.preventDefault();
      if (!document.querySelector('dialog[open]')) unboxAtCaret();
      return;
    }

    // Tactile display page navigation: Ctrl+Alt+Up / Down
    if (e.altKey && (e.ctrlKey || e.metaKey)) {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        tactileDisplay.prevPage();
        return;
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        tactileDisplay.nextPage();
        return;
      }
    }

    const isMac = /Mac|iPod|iPhone|iPad/.test(navigator.platform);
    const mod = isMac ? e.metaKey : e.ctrlKey;
    // Only the document's own undo stack: a text field in a dialog, a table cell input
    // or a MathLive field has its own undo and must keep it.
    const t = e.target;
    const inField = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.tagName === 'MATH-FIELD' || (t.closest && t.closest('math-field, dialog[open], .table-cell-input')));
    if (inField) return;
    if (mod && !e.altKey) {
      // UEB 9.5.1 strikethrough: Ctrl/⌘+Shift+X. Always live (task: "the shortcut still
      // works") even while Settings › Transcriber tools is off and btnStrike is hidden —
      // .click() on a display:none button still runs its handler.
      if (e.shiftKey && (e.key.toLowerCase() === 'x' || e.code === 'KeyX')) {
        e.preventDefault();
        $id('btnStrike')?.click();
        return;
      }
      // X3: Ctrl/⌘+F, Find and replace (and Ctrl+H, the Windows word processors' Replace; ⌘+H hides the app on a Mac, so it is left alone there).
      if (!e.shiftKey && ((e.key.toLowerCase() === 'f' || e.code === 'KeyF') || (!e.metaKey && (e.key.toLowerCase() === 'h' || e.code === 'KeyH')))) {
        e.preventDefault();
        findReplace.openFind();
        return;
      }
      // X4: Ctrl/⌘+G, Go to page (a braille page, a print page or a volume), as in word processors.
      if (!e.shiftKey && (e.key.toLowerCase() === 'g' || e.code === 'KeyG')) {
        e.preventDefault();
        goToPage.openGoTo();
        return;
      }
      // F12-9: Superscript Ctrl/⌘+. and Subscript Ctrl/⌘+, (as Word has them; by the key's place, e.code, as a layout may put the full stop elsewhere). Not on Shift: Ctrl+Shift+. is
      // another thing in some browsers. Neither pair of keys was used anywhere in Emboss before. (Safari opens its own Settings on ⌘+, before a page sees it.)
      if (!e.shiftKey && (e.code === 'Period' || e.code === 'Comma')) {
        e.preventDefault();
        $id(e.code === 'Period' ? 'btnSuperscript' : 'btnSubscript')?.click();
        return;
      }
      // WL3 Grade 1: Ctrl/⌘+Shift+1 (by the key's place, e.code: Shift+1 types a different character on each keyboard layout). Live with
      // Transcriber tools off, as strikethrough is; not where the braille code has no grade 1 to switch to (body.no-grade1-mark).
      if (e.shiftKey && e.code === 'Digit1') {
        e.preventDefault();
        if (!document.body.classList.contains('no-grade1-mark')) $id('btnGrade1')?.click();
        return;
      }
      // K5 / UEB §9 script typeform: Ctrl/⌘+Shift+S — same "always live" reasoning as
      // strikethrough above. Checked BEFORE the plain Ctrl/⌘+S save shortcut just below,
      // whose own check does not test e.shiftKey.
      if (e.shiftKey && (e.key.toLowerCase() === 's' || e.code === 'KeyS')) {
        e.preventDefault();
        $id('btnScript')?.click();
        return;
      }
      // K29 Stage 1d "Insert field": Ctrl/⌘+Shift+F — opens the Title Page's Insert-field combobox
      // (design §4). Free (checked against every other Ctrl/⌘(+Shift) shortcut in this handler).
      // The button's own click handler checks availability (caret in a Title Page line, Transcriber
      // tools on), so this is safe to fire unconditionally, same "always live" pattern as above.
      if (e.shiftKey && (e.key.toLowerCase() === 'f' || e.code === 'KeyF')) {
        e.preventDefault();
        // after Lexical has finished with this key press (its update restores the caret and would take the focus back from
        // the menu just opened — A89)
        setTimeout(() => $id('btnTpInsertField')?.click(), 0);
        return;
      }
      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        exportTextDocument(saveFormat());
        return;
      }
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        performUndo();
      } else if ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') {
        e.preventDefault();
        performRedo();
      }
    }
  });

  // Debounced: a selection-only update (no dirty nodes) never schedules a snapshot, and a
  // burst of keystrokes becomes one snapshot HISTORY_DEBOUNCE_MS after the last one.
  editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
    if (isHistoryUpdating) return;
    if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
    scheduleHistorySnapshot('typing');
  });

  // ---- Autosave & crash recovery (Fable review #7): the one Lexical read pass autosave.mjs's
  // periodic timer / visibilitychange / pagehide hooks need — the same NIMAS XML
  // window.exportCurrentDocumentXml() produces, plus the title/metadata/resources a save would
  // otherwise carry. All the storage, size-capping, warning and recovery-dialog logic lives in
  // autosave.mjs; this function is the only bit of it that has to reach into editor state.
  function buildAutosaveSnapshot() {
    let currentDocModel = null;
    editor.getEditorState().read(() => { currentDocModel = mergeListItemBlocks(buildModel()); });
    const doc = currentDocModel || lastModel || { title: null, blocks: [] };
    return {
      xml: exportToNimasXml(doc, { title: doc.title || 'Document', mode: settings.mode, template: templateRecord() }),   // UK-9: same as window.exportCurrentDocumentXml
      title: doc.title || null,
      metadata: loadedDocInfo.metadata || null,
      resources: loadedDocInfo.resources || [],
    };
  }

  // ---- Save / Export Text Document ----
  function exportTextDocument(format) {
    flushHistorySnapshot();                 // the saved state is always an undo point
    if (format === 'package' || format === 'xml' || format === 'nimas') maybeShowExportWarningNotice();   // Fable review #5
    const title = (lastModel?.title || "document").trim();
    const baseName = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "document";
    if (format === 'package') {
      let currentDocModel = null;
      editor.getEditorState().read(() => {
        currentDocModel = mergeListItemBlocks(buildModel());
      });
      const doc = currentDocModel || lastModel || { title, blocks: [] };
      // S2B-Q2 (Paul 15 Oct): the package builder refuses a package it cannot make correctly (a duplicate file name, an unsafe path).
      // Its message goes to the status line and is announced; nothing is written, and the document stays unsaved.
      let pkg;
      try {
        pkg = buildNimasPackage(doc, { mode: settings.mode, template: templateRecord() });   // UK-9: same as the .xml export below
        // tests only: window.__embossTestPackageFiles(files) may return other files, to reach the builder's own refusal (a duplicate name)
        // - a real document cannot, since the builder gives every file a name of its own
        if (typeof window.__embossTestPackageFiles === 'function') { pkg.files = window.__embossTestPackageFiles(pkg.files); checkPackagePaths(pkg.files); }
        saveBlob(makeZip(pkg.files), pkg.zipName);
      } catch (err) {
        console.warn('NIMAS package refused:', err);
        const msg = err && err.userFacing ? err.message : tOr('ui.save_package_failed', 'The package could not be saved: {message}. The file was not written.').replace('{message}', String((err && err.message) || err));
        setStatus(msg); announce(msg);
        return;
      }
      // Like the .xml project save, this download IS the saved document.
      markDocumentClean();
      clearAutosaveSnapshot();   // this download is the save — the autosave backup is now redundant
      announce(t('app.save.saved', { file: pkg.zipName }));
      setStatus(t('app.save.package', { file: pkg.zipName, count: pkg.imageCount }));
      return;
    }
    if (format === "xml" || format === "nimas") {
      let currentDocModel = null;
      editor.getEditorState().read(() => {
        currentDocModel = mergeListItemBlocks(buildModel());
      });
      const doc = currentDocModel || lastModel || { title, blocks: [] };
      const xmlString = exportToNimasXml(doc, { title: doc.title || title, mode: settings.mode, template: templateRecord() });   // UK-9: same as window.exportCurrentDocumentXml
      saveBlob(new Blob([xmlString], { type: "application/xml;charset=utf-8" }), `${baseName}.xml`);
      // The project file is the one download that *is* the saved document: baseline the
      // dirty tracking on it once the download has been triggered.
      markDocumentClean();
      clearAutosaveSnapshot();   // this download is the save — the autosave backup is now redundant
      announce(t('app.save.saved', { file: `${baseName}.xml` }));
      setStatus(t('app.save.nimas', { file: `${baseName}.xml` }));
      return;
    }
    // The alternative saves (S5d). None is in a menu yet (Paul decides whether to offer them); each is a derived output, so none marks the
    // document clean. Each reads the live document (liveDocumentModel) and a failure is told in the status line, not thrown.
    if (format === 'json' || format === 'md' || format === 'txt' || format === 'docx' || format === 'html') {
      const doc = liveDocumentModel();
      const docTitle = String((doc && doc.title) || 'document').trim();
      const base = docTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'document';
      const finish = (blob, ext, statusKey) => {
        saveBlob(blob, `${base}.${ext}`);
        announce(t('app.save.saved', { file: `${base}.${ext}` }));
        setStatus(t(statusKey, { file: `${base}.${ext}` }));
      };
      try {
        if (format === 'json') {
          const docObj = {
            title: docTitle,
            date: new Date().toISOString(),
            settings: { ...settings },
            model: doc,
            lexical: editor.getEditorState().toJSON()
          };
          // package pictures are bytes: written as base64, not as an object of numbers
          const json = JSON.stringify(docObj, (k, v) => (v instanceof Uint8Array ? { base64: bytesToBase64(v) } : v), 2);
          finish(new Blob([json], { type: 'application/json;charset=utf-8' }), 'json', 'app.save.native');
        } else if (format === 'md') {
          finish(new Blob([exportToMarkdown(doc, { title: docTitle })], { type: 'text/markdown;charset=utf-8' }), 'md', 'app.save.markdown');
        } else if (format === 'txt') {
          finish(new Blob([exportToText(doc, { title: docTitle })], { type: 'text/plain;charset=utf-8' }), 'txt', 'app.save.text');
        } else if (format === 'docx') {
          finish(exportToDocxBlob(doc, docTitle, { latexToMathml: convertLatexCached }), 'docx', 'app.save.word');
        } else {
          finish(new Blob([exportToHtml(doc, { title: docTitle, latexToMathml: convertLatexCached })], { type: 'text/html;charset=utf-8' }), 'html', 'app.save.html');
        }
      } catch (err) {
        console.warn(`Save as ${format} failed:`, err);
        const msg = tOr('ui.save_export_failed', 'The document could not be saved as {format}: {message}. The file was not written.').replace('{format}', format).replace('{message}', String((err && err.message) || err));
        setStatus(msg); announce(msg);
      }
      return;
    }
  }

  // Test hook (Emboss/tests/test-s5d-live-save.mjs): the alternative saves (txt, md, html, docx, json) are in no menu yet, so the test
  // reaches them here - the same exportTextDocument the Save button and Ctrl/Cmd+S call with the project format.
  window.__embossTestSaveAs = (format) => exportTextDocument(format);

  // Triggers a browser download. Deliberately does NOT touch the dirty flag: a BRF/PEF/
  // eBraille/HTML/Markdown export is a *derived* output, so downloading one must not
  // disable the unsaved-changes guards. Only the NIMAS project save (exportTextDocument
  // 'xml') marks the document clean — see there.
  const saveBlob = (blob, name) => {
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  };

  const saveDocBtn = $id('saveDocBtn');
  saveDocBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeAllDropdownMenus();
    exportTextDocument(saveFormat());
  });

  const downloadMenuBtn = $id('downloadBtn');
  const downloadMenu = $id('downloadMenu');
  downloadMenuBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!downloadMenu) return;
    const willShow = downloadMenu.hidden;
    closeAllDropdownMenus();
    downloadMenu.hidden = !willShow;
    downloadMenuBtn.setAttribute('aria-expanded', String(willShow));
    if (willShow) {
      const wrap = $id('downloadMenuWrap') || downloadMenuBtn.parentElement;
      if (wrap) {
        const rect = wrap.getBoundingClientRect();
        if (rect.right < 210) {
          downloadMenu.style.right = 'auto';
          downloadMenu.style.left = '0';
        } else {
          downloadMenu.style.right = '0';
          downloadMenu.style.left = 'auto';
        }
      }
      downloadMenu.querySelector('.menu-dropdown-item')?.focus({ preventScroll: true });
    }
  });

  async function triggerDownloadFormat(format = 'brf') {
    closeAllDropdownMenus();
    // S2a #2/#3: only the braille of the document and settings as they are now (see currentOutput / waitForCurrentOutput)
    commitPendingCardDrafts();
    let out = currentOutput();
    if (!out) {
      const res = await waitForCurrentOutput();
      if (!res.out) { refuseOutput('download', res); return; }
      out = res.out;
    }
    const { brf: curBrf, model: liveModel, opts: curOpts } = out;
    if (!curBrf) return;
    // The files are made from the document as it is saved and as Quick Mode and eBraille have it - a list whole, with a table or quotation inside
    // one of its items (mergeListItemBlocks) - never from the editor's own pieces of it: a quotation in a list item was 2 cells left of Quick
    // Mode's, and a page could end in a different place (APH feedback 17 Oct 2026).
    const curModel = liveModel ? mergeListItemBlocks(liveModel) : liveModel;
    maybeShowExportWarningNotice();   // Fable review #5: BRF / PEF / eBraille all derive from the same last-rendered braille
    const title = (curModel?.title || document.querySelector('#editor h1, #editor h2, #editor [data-block-type="heading"]')?.textContent || 'document').trim();
    const baseName = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'document';
    const opts = {
      ...(curOpts || currentFormatOpts()),
      suppressHeader: false,
      mode: settings.mode, width: settings.cells, depth: settings.lines,
      volumePages: settings.volumePages, includeCovers: settings.includeCovers,
      duplex: settings.embosserDuplex,
    };
    if (format === 'pef') {
      const pefXml = exportToPef(curModel || { title: 'Document', blocks: [] }, opts);
      saveBlob(new Blob([pefXml], { type: 'application/x-pef+xml' }), `${baseName}.pef`);
      announce(t('app.save.pef_downloaded'));
      setStatus(t('app.save.pef', { file: `${baseName}.pef` }));
      maybeOfferTitlePagePrintCopy(baseName);   // K29 Stage 1d: BRF/PEF export offer
      return;
    }
    if (format === 'ebrl' || format === 'ebrf') {
      // The document's own language, author, identifier and publisher come first; the braille code's language next; the browser's is the last
      // fallback (S3b #18, Paul B1). The system declared is that of the braille exported (opts carries it from the render, S3b #17).
      const bytes = exportToEbraille(curModel || { title: 'Document', blocks: [] },
        { ...opts, language: (navigator.language || 'en') });
      saveBlob(new Blob([bytes], { type: 'application/epub+zip' }), `${baseName}.ebrl`);
      announce(t('app.save.saved', { file: `${baseName}.ebrl` }));
      if (bytes.warnings && bytes.warnings.length) {   // S3b #20 (Paul C1): cells or labels replaced by a note - the file says so, and so does this
        const msg = ebrailleWarningText(bytes.warnings, `${baseName}.ebrl`);
        setStatus(msg, 'warn'); announce(msg);
      } else setStatus(t('app.save.ebraille', { file: `${baseName}.ebrl` }));
      return;
    }
    const maxV = Math.max(0, Number(settings.volumePages) || 0);
    const vols = (curModel && curOpts) ? formatVolumes(curModel, { ...curOpts, suppressHeader: false, volumePages: maxV }) : [{ volume: 1, of: 1, brf: curBrf || '' }];
    if (vols.length <= 1) {
      saveBlob(new Blob([vols[0].brf || ''], { type: 'application/octet-stream' }), `${baseName}.brf`);
      maybeOfferTitlePagePrintCopy(baseName);   // K29 Stage 1d: BRF/PEF export offer
      return;
    }
    const files = vols.map((v) => ({ name: `${baseName}-v${v.volume}-of-${v.of}.brf`, text: v.brf }));
    saveBlob(makeZip(files), `${baseName}-braille-volumes.zip`);
    announce(t('app.save.volumes', { count: vols.length }));
    maybeOfferTitlePagePrintCopy(baseName);   // K29 Stage 1d: BRF/PEF export offer
  }

  // K29 Stage 1d: "…offer to also save the print copy as …-title-page.html" (design §4/§5 row "1d Print
  // copy") — the print copy is paper, never inside the BRF/PEF itself, so it is offered as a separate
  // save each time a document with a Title Page is exported to BRF or PEF (not eBraille/NIMAS package,
  // which are not "BRF/PEF export").
  function maybeOfferTitlePagePrintCopy(baseName) {
    const doc = tpFullDocForPrint();
    const el = $id('titlepagePrintOffer');
    if (!el) return;
    if (!(doc.blocks || []).some((b) => b && b.type === 'titlepage')) { el.hidden = true; return; }
    el.hidden = false;
    const saveBtn = $id('titlepagePrintOfferSave');
    if (saveBtn) saveBtn.onclick = () => {
      const html = titlePagePrintHtml(doc, { mode: settings.mode, exhaustiveSymbols: doc.exhaustiveSymbols });
      saveBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${baseName}-title-page.html`);
      el.hidden = true;
      announce(t('app.titlepage_print.export_offer_saved') || 'Print copy saved.');
    };
  }
  $id('titlepagePrintOfferDismiss')?.addEventListener('click', () => { const el = $id('titlepagePrintOffer'); if (el) el.hidden = true; });
  $id('printTitlepageItem')?.addEventListener('click', () => { closeAllDropdownMenus(); openPrintTitlePage(); });
  $id('printSwellPagesItem')?.addEventListener('click', () => { closeAllDropdownMenus(); openPrintSwellPages(); });
  $id('printBrailleItem')?.addEventListener('click', () => { closeAllDropdownMenus(); openPrintBrailleDialog($id('downloadBtn')); });   // X6

  $id('downloadBrfItem')?.addEventListener('click', () => triggerDownloadFormat('brf'));
  $id('downloadPefItem')?.addEventListener('click', () => triggerDownloadFormat('pef'));
  $id('downloadEbrlItem')?.addEventListener('click', () => triggerDownloadFormat('ebrl'));
  $id('downloadPackageItem')?.addEventListener('click', () => { closeAllDropdownMenus(); exportTextDocument('package'); });
  const resize = (delta) => {
    setIsManualZoom(true);
    setBrailleCellW(Math.max(9, Math.min(40, getEffectiveCellW() + delta)));
    saveSettings({ brailleCellW: getBrailleCellW() });
    render();
  };
  $id('brlLarger')?.addEventListener('click', () => resize(3));
  $id('brlSmaller')?.addEventListener('click', () => resize(-3));
  let proofIssueIdx = 0;
  $id('proofBadge')?.addEventListener('click', async (ev) => {
    // Feedback 17 Oct 2026, item 5: Safari does not give a button the focus when it is clicked, so with the caret in the text the focus sat on
    // the page, and rescueEditorFocus (above) put it back on the text a moment later — and WebKit then scrolled the text back to the old caret,
    // undoing the jump to the word ("nothing happened"). The badge takes the focus itself, as it does in Chrome; the keyboard stays on it (Enter
    // or Space goes to the next word) and nothing is left to rescue.
    try { (ev.currentTarget || $id('proofBadge')).focus({ preventScroll: true }); } catch { /* not focusable */ }
    // F9 item A: after an edit (or leaving the picture card's description box, which commits it) the page renders again; the jump
    // waits for that, or the render's clean-up wiped the highlight a moment after it was made and "nothing happened".
    if (renderPending()) { announce(tOr('ui.proof_waiting', 'Finishing your last change, then going to the next word to check.')); await renderSettled(); }
    const issues = proofIssuesNow();
    if (issues && issues.length > 0) {
      proofIssueIdx = proofIssueIdx % issues.length;
      const issue = issues[proofIssueIdx++];
      const pe = printUnitEl(issue.idx, issue.itemIdx) || editorEl.querySelector(`[data-block-idx="${issue.idx}"]`);
      if (pe) {
        scrollWithin(editorEl, pe, { block: 'center', behavior: 'smooth' });
        highlightWord(issue.idx, issue.itemIdx || 0, issue.start, issue.end);
        const msg = tOr('app.proof.issue', `Word ${proofIssueIdx} of ${issues.length} to check: “${issue.word || ''}”. Its braille does not read back as the same word. That is often fine for a name or an unusual word; otherwise check the braille.`)
          .replace('{n}', proofIssueIdx).replace('{total}', issues.length).replace('{word}', issue.word || issue.src || '');
        announce(msg);
        // Shown in the explanation bar too (feedback item 7): the badge alone did not say why the word was picked out.
        const body = $id('ruleInfoBody');
        if (body) setTimeout(() => { body.innerHTML = `<span class="ri-note proof-explain" style="color:var(--ink)">${iconSvg('warning-triangle', 'icon icon-inline')} ${escapeHtml(msg)}</span>`; }, 60);
      }
    }
  });
  wireWarnings();   // R33 step 9: the warnings badge, its panel and the export notice (web/editor/proof-warnings.mjs)
  window.addEventListener('resize', () => {
    renderSoon(100);
  });
}

getBuildInfo().then((info) => {
  const bi = $id('buildInfo'); if (bi) bi.textContent = info ? `${info.hash}, built ${info.date}` : 'development';
});

// The start-up load (below): the Quick Mode button waits for it (Paul, 4 Nov 2026). Tests read window.__editorStartupLoaded.
let editorStartupLoaded = false;
let markEditorStartupLoaded = () => {};
const editorStartupLoad = new Promise((r) => { markEditorStartupLoaded = () => { editorStartupLoaded = true; window.__editorStartupLoaded = true; r(); }; });
(async () => {
  // (The editor no longer sends anyone to Quick Mode because "Start in Quick Mode" is on: that setting decides where the SITE ADDRESS opens, which is
  // Quick Mode's own check; the editor's address, and the switch from Quick Mode, always open the editor — feedback 17 Oct 2026, item 12.)
  // (On a phone the page's first script has already sent the editor's address to Quick Mode: Paul, 18 Oct 2026, Quick Mode only.)
  try {
    await initI18n(settings.uiLanguage || 'en');
  } catch (err) {
    console.warn('initI18n error:', err);
  }
  watchOfflineReady({ text: tOr, say: (m) => { setStatus(m); announce(m); } });   // S4-Q2
  if (typeof window !== 'undefined') {
    window.initI18n = initI18n;
    window.t = t;
    window.setLocale = setLocale;
    window.getLocale = getLocale;
    window.getLocaleInfo = getLocaleInfo;
    window.getSupportedLocales = getSupportedLocales;
    window.translateDOM = translateDOM;
  }
  applySettingsToUI();
  if (settings.sixKeyOn === true) toggleSixKey(true, true);   // F9-Q1b: the six-key button is back as the writer left it
  wireControls();
  wireReadingControls();
  updateReadButtons();
  // F9 item I (Paul 9 Oct 2026): a calm loading state — a small spinner and words in the page's own font — instead of bare monospace text.
  // The spinner is hidden from screen readers and the words are announced once, politely, through the page's live region; the
  // renders that run before the engine is up are skipped (render() checks engineLoading) so the message stays until braille shows.
  setEngineLoading(true);
  const loadingText = t('app.engine.loading');
  setStatus(loadingText);
  announce(loadingText);
  {
    const wrap = document.createElement('div');
    wrap.className = 'engine-loading';
    const spin = document.createElement('span');
    spin.className = 'engine-spinner';
    spin.setAttribute('aria-hidden', 'true');
    const words = document.createElement('span');
    words.textContent = loadingText;
    wrap.append(spin, words);
    brailleEl.replaceChildren(wrap);
  }
  try {
    const [ver] = await Promise.all([
      louis.init({ tablesBaseUrl: '/liblouis/tables' }),
      maths.initMaths().catch((e) => console.warn('maths engine:', e))
    ]);
    const ev = $id('engineVer'); if (ev) ev.textContent = (ver || '').split(' ')[0] || '3.38.0';
    await activateTable();                 // the persisted braille code, before the first render
    setEngineLoading(false);
  }
  catch (e) {
    console.error(e);
    brailleEl.textContent = `${t('app.engine.failed')}\n\n${e.message}\n\n${t('app.engine.failed_hint')}`;
    setStatus(t('app.engine.failed_status', { message: e.message }));
    return;
  }
  initToolbar();
  initSlashMenu();
  initFormulaDialog();
  // Autosave & crash recovery (Fable review #7; one backup per tab since A80): a backup only
  // survives to here when a session ended dirty (every explicit save/Clear/new-load removes this
  // tab's own — see clearAutosaveSnapshot() above). checkForRecovery() prompts "Recover unsaved
  // work from <time>?" for this tab's own backup, or one whose tab is gone — never for another
  // open tab's — and resolves the recovered model, or null if there was nothing to recover or the
  // user chose Discard. A Quick Mode handoff, when there is one, is opened instead (below).
  // A document uploaded in Quick Mode is handed over via IndexedDB / sessionStorage — load it here
  // instead of the demo (text/headings/lists/emphasis/latex-maths transfer; a docx
  // equation with only MathML becomes an ⟨equation⟩ placeholder).
  let handoff = null, handoffRec = null;
  try {
    handoffRec = await readHandoff();   // S2a #4: this page's own transfer (its id is in the address); the stored copy stays until confirmHandoff below
    handoff = handoffRec && handoffRec.doc;
  } catch (e) {
    console.warn('handoff retrieval error:', e);
  }
  const hasHandoff = !!(handoff && (handoff.blocks || []).length);
  // A handoff is the document the user just chose to open, so it wins; the recovery prompt is
  // only for an ordinary start. The backup is kept either way (it is replaced on the next
  // autosave, or offered on a later ordinary start if it is still there).
  let recovered = null;
  let recoveryAnswered = false;
  if (!hasHandoff) {
    try {
      // announce(), not setStatus(): the status line is about to be overwritten by
      // t('app.engine.ready') a few lines below, but the screen-reader announcement still lands.
      recovered = await checkForRecovery({ onStatus: (msg) => announce(msg), onAnswered: () => { recoveryAnswered = true; } });
    } catch (e) {
      console.warn('autosave recovery check error:', e);
    }
  }
  if (recovered) { setLoadedDocInfo(recovered); modelToLexical(recovered); }
  else if (hasHandoff) { setLoadedDocInfo(handoff); await applyOpenedTemplate(handoff); modelToLexical(handoff); } else { seed(); await applyOpenedTemplate(null); }   // X1: a new document starts with the active template's document options
  clearTranslationCache();
  render();
  refreshToolbar();
  markDocumentClean();
  resetUndoHistory();
  if (recovered || (hasHandoff && handoff._unsavedEdits)) markDocumentUnsaved();   // a recovered backup, or edits that went to Quick Mode and back, were never saved to a file
  await confirmHandoff(handoffRec);   // the document is loaded here: the stored copy of this transfer can go (S2a #4)
  markEditorStartupLoaded();   // the Quick Mode button may take the document now
  // Recover / Discard answered: the dialog has gone, so the keyboard goes back to the document, at its start — it was left on the
  // page itself, where Tab reached the toolbar and a space pressed Quick Mode (A89, the nightly random-action run).
  if (recoveryAnswered) { editorEl.focus({ preventScroll: true }); editor.update(() => { $getRoot().selectStart(); }, { discrete: true }); }
  // once MathCAT and MathLive are ready, re-render so the seeded equation transcribes — but only if there IS an equation (feedback 17 Oct 2026,
  // item 13): each of these two re-renders restarted the formatting of the whole document, and on a 5,000-block book with no maths (the testers'
  // Large NIMAS test) they pushed the braille from about 4 s to about 10 s, the three renders contending for the processor.
  const documentHasMaths = () => {
    try { return /"type":"(?:math|equation)"|"(?:mathml|latex)":/.test(JSON.stringify(editor.getEditorState().read(buildModel))); } catch { return true; }   // inline or display maths; unsure: render
  };
  Promise.resolve(maths.initMaths()).then(() => {
    if (!documentHasMaths()) return;
    clearTranslationCache();
    render();
  }).catch(() => {});
  if (globalThis.customElements) customElements.whenDefined('math-field').then(() => {
    if (!documentHasMaths()) return;
    clearTranslationCache();
    render();
  }).catch(() => {});
  setStatus(t('app.engine.ready'));
})();
