// Shared Emboss settings, persisted to localStorage so the drag-and-drop converter
// ("Simple mode") and the live editor stay in sync and honour the same standard,
// grade, page geometry, quote style and list style.
import { cleanContractions, contractionsSet } from './reader-profiles.mjs';
import { MADE_FOR, DEVICES, graphicsTargetOf, migrateMadeFor } from '../format/devices.mjs';   // R1: the one list of output devices
import { cleanAcronyms } from '../format/acronyms.mjs';   // X8: the acronym list
const KEY = 'emboss-settings';
export const SETTINGS_KEY = KEY;
// R9 (Paul's review of 11 Nov 2026): the saved settings hold only keys this version uses. The embosser / display connection keys below belong to the put-aside
// hardware code (P-HW): they are in the saved settings only where a test switches the hardware on (hardwareEnabled), and are dropped on load and never
// written otherwise. includeSpineLabels and codeIndicators (nothing read them) are gone for everyone; an older saved setting just drops them.
export const HARDWARE_DEFAULTS = {
  connectionType: 'serial',    // 'serial' (WebSerial USB) | 'hid' (Universal WebHID) | 'ble' (Web Bluetooth) | 'network' (REST / WebSockets / IP)
  networkHost: '192.168.1.150',// IP address or hostname for network embossing
  networkPort: 9100,           // Network TCP port (standard JetDirect port 9100)
  baudRate: 9600,              // WebSerial embosser baud rate (9600, 19200, 38400, 115200)
  expertHardware: false,       // shows the Emboss button and the Embosser & Hardware tab (only where hardwareEnabled)
};
export const DEFAULTS = {
  simpleMode: true,            // checked on install → the drag-and-drop converter
  mode: 'ukaaf',               // 'ukaaf' | 'bana'
  grade: 'g2',                 // 'g2' | 'g1'
  cells: 38,                   // page width
  // UK-7 (28 Sep, James / decisions.md "UKAAF"): UKAAF's own default page is 38 cells x 27 lines,
  // not the US 40x25 size (James: "40x25 is a US size"). Default `mode` above is already 'ukaaf',
  // so this is the true new-install default; MODE_GEOMETRY.ukaaf below matches it for the
  // Quick-Mode standard dropdown's own reactive apply-on-change (app.mjs).
  lines: 27,                   // page depth
  quoteStyle: 'faithful',      // 'faithful' | 'exchange'
  // UK-5 (28 Sep, James / decisions.md "UKAAF"): UKAAF bulleted lists are usually 5-1, sub-items
  // 7-1 (the 'compact' house style) — this is now the default; 'spaced' (1-3, blank lines) stays
  // available as an option. BANA ignores this field entirely (isCompactList/nestedMargins,
  // format/document.mjs, ignore listStyle outside UKAAF mode), so the change is UKAAF-only.
  listStyle: 'compact',        // 'spaced' | 'compact'
  toc: false,                  // editor: table of contents
  sixKeyOn: false,             // editor: the toolbar's six-key button was left ON (F9-Q1b, Paul 9 Oct 2026); a new user starts with it off. Not the old sixKeyInput
  sixKeyInput: true,           // editor: allow direct braille entry with S D F / J K L (turn off for a braille-display user typing their own braille)
  brailleCellW: 18,            // editor: braille dot-cell size (legibility control)
  statusScale: 1,              // editor: status-bar text scale (drag handle), 0.6–2.5
  asciiBraille: false,         // display braille as ASCII braille (for braille displays)
  volumePages: 0,              // 0 = single volume; else max braille pages per volume
  ttsRate: 1,                  // read-aloud speed (0.5–2)
  // One Emboss (Paul, 4 Nov 2026: EMBOSS-TASKS section P). "Made for" (P-J) is a template setting. Since Paul's decision of 11 Nov 2026 (D-R3) it is the one output
  // question, "What is this braille made for?": 'paper' (text only) | 'paper-graphics' (embossed graphics: then the model) | 'paper-swell' | 'monarch' | 'dotpad'.
  // Monarch and DotPad set the page size (MADE_FOR_PAGE below: 32 x 10, 20 x 10) and their emulator tab always shows beside the braille, for everyone.
  madeFor: 'paper',
  // The paper embosser model (P-K: the names are kept - the model says which graphics a job can have, and at what level). A template setting,
  // shown to everyone under "Made for: Paper" (Paul, 4 Nov 2026: teachers need it too). It no longer sets the page size (the page size presets do); unused for printing while writing to devices is put aside.
  embosser: 'generic',         // 'generic' | 'aph' | 'viewplus' | 'braillo' | 'index' | 'romeo' | 'custom' - read only when madeFor is 'paper-graphics' (devices.mjs graphicsTargetOf)
  embosserDuplex: 'double',    // 'double' (interpoint) | 'single' (simplex). A template setting (P-L: Settings > Template > Template settings > Interpoint / single-sided)
  interline: false,            // X6 (Paul, 5 Dec 2026): the braille pane's "Print above each line" tick box (on screen only; also the start of Export › Print braille's option)
  language: 'ueb',             // 'ueb' | 'spanish' | 'french' | 'german' | 'italian' | 'welsh' | 'gaelic'
  mathCode: 'auto',            // 'auto' (follow the layout standard: UKAAF→UEB maths, BANA→Nemeth) | 'ueb' | 'nemeth'
  brailleCode: 'en-ueb-g2',    // active liblouis braille code ID
  recentCodes: ['en-ueb-g2'],   // up to 5 recently used braille codes (pinned at top)
  theme: 'system',             // Appearance (Paul, 18 Nov 2026, from the Paige handover): 'system' follows the computer; 'light' | 'dark' hold the page there
  tableFormat: 'auto',         // 'auto' | 'listed' | 'columnar' | 'vertical' | 'facing' | 'interchange' | 'stairstep' | 'linear'
  paragraphStyle: 'indented',  // 'indented' (3-1 standard) | 'block' (1-1 with blank lines) | 'indented-spaced' (UKAAF B004 s9 Ex2: blank line before each paragraph, cell 3)
  // The graphics switch (Paul, 11 Nov 2026, D-R1 / R20): tactile graphics in all their forms (Insert > Graphic and Draw a tactile graphic, the Plot button, /plot /graphic
  // /drawgraphic, the symbol library, the drawing tool, the graphic device preview) are under this one tick box, OFF for everyone at first and toggled by Ctrl/Cmd+Shift+\.
  // F12-13 (Paul, 10 Dec 2026): it counts only with Transcriber tools on (graphicsOn below); the tick box is shown only then. It is not derived from the old tactileGraphics setting, which (like "Tactile graphics RIP", P-F) is gone.
  // A document's graphics are never lost when it is off; they only stop being offered.
  graphics: false,
  // R16b (Paul, 13 Nov 2026): equations drawn as still pictures (browser MathML), the live MathLive field made only when one is clicked, reached by the keyboard or typed
  // in. R16c (Paul, 13 Nov 2026): false = automatic (pictures only for a document that opens with more than MATH_DEFER_MIN equations at once, e.g. a maths textbook;
  // a few equations stay live fields); true = pictures for every document (?mathpics=1); 'off' = never pictures (?mathpics=0). ?mathpics=auto goes back to automatic.
  // (A stored false from before R16c means automatic, so nobody is held at "off" by an old link.) It changes how an equation is drawn in the editor only; never the braille or a saved file.
  mathsAsPictures: false,
  includeCovers: false,        // generate tactile volume covers when splitting volumes
  uiLanguage: 'en',            // active UI localization language code ('en', 'es', 'fr', 'de', etc.)
  // The Ctrl/Cmd+Shift+\ hardware toggle (G1, 16 Sep decision) shows the Emboss button and the Embosser & Hardware settings tab. One Emboss (Paul, 4 Nov
  // 2026, P-HW): writing to embossers and live displays is put aside - the code stays, unshown. The toggle works only where a test switches the hardware on
  // (hardwareEnabled below); for everyone else this setting is ignored. Ctrl/Cmd+Shift+\ is the graphics switch now (R20, `graphics` above), not this.
  // "Transcriber tools" (Paul's decision, 24 Sep 2026; docs/transcriber-tools-setting.md): when on, the editor also
  // offers the controls for formal braille books (Transcriber's Notes / Special Symbols pages, the Braille formatting
  // options tagged 'transcriber' in format/field-registry.mjs, the document options). Off by default. It hides and
  // shows tools only; it never changes the braille. Remembered across reloads.
  transcriberTools: false,
  // The editor's Title field above the text (Paul, 7 Oct 2026): null = follow Transcriber tools (hidden for everyone else), true / false
  // once it is ticked or unticked in Settings > User Interface. It shows or hides the field only; the title is still brailled.
  showTitleField: null,
  // X8 (Paul, 5 Dec 2026): the acronym list - acronyms brailled uncontracted wherever they stand as words, in every document. Kept on this computer
  // (Settings > User Interface), not in a template or a document. Used with UEB contracted braille only (the pages pass it to the formatter then).
  acronyms: [],
  // X7 (Paul, 5 Dec 2026): the name a proofreader comment is signed with (Settings > User Interface); empty: "Proofreader". Kept on this computer.
  commentAuthor: '',
  // The editor's explanation bar under the text and braille (Paul, 17 Oct 2026): on by default; off hides it, with its drag handle. Speech is unaffected.
  showExplanationBar: true,
  // Relaxed braille (A91; Paul, 2 Nov 2026: part of the template): the contractions the reader has learned, the "ticks" of the template in force.
  // null = All (every contraction: ordinary braille); else a list of catalogue keys (format/relaxed-signs.mjs), an empty list = none ticked. Only
  // used when the braille code is UEB contracted (no switch since Paul, 19 Nov 2026). A template carries it (web/templates.mjs).
  contractions: null,
};
// UK-7: UKAAF's own default is 38x27 (James — "40x25 is a US size"). BANA 38x25 (Paul, 28 Sep, PAGE-BANA-1): BANA 1.7.1
// sets a MAXIMUM of 40 cells, and KD normally produces 38x25; switching a document to BANA no longer widens it to 40.
export const MODE_GEOMETRY = { ukaaf: { cells: 38, lines: 27 }, bana: { cells: 38, lines: 25 } };
// UK-7 (28 Sep, James / decisions.md "UKAAF"): the UK page sizes James gave — 12-inch paper
// (38x27 or 40x27) and A4 (28x27 or 30x27) — offered as presets wherever Settings offers page
// sizes, alongside the embosser presets (EMBOSSER_PRESETS below). "Always let the user choose"
// (James) — none of these is forced; the plain Cells/Lines fields still take any value 10-60/10-45.
// Feedback 30 Sep, item 6 (Paul, 1 Oct): US braille paper too (11 x 11.5 in: 38x25, KD's usual size and BANA's default here,
// PAGE-BANA-1; 40x25, BANA 1.7.1's maximum line), and the current standard's sizes are listed first (presetsFor).
export const PAGE_SIZE_PRESETS = [
  { id: 'us-38x25', cells: 38, lines: 25, standard: 'bana', label: 'US braille paper 11 × 11½ in (38 × 25)' },
  { id: 'us-40x25', cells: 40, lines: 25, standard: 'bana', label: 'US braille paper 11 × 11½ in (40 × 25)' },
  { id: 'uk-38x27', cells: 38, lines: 27, standard: 'ukaaf', label: 'UK 12in paper (38 × 27)' },
  { id: 'uk-40x27', cells: 40, lines: 27, standard: 'ukaaf', label: 'UK 12in paper (40 × 27)' },
  { id: 'uk-28x27', cells: 28, lines: 27, standard: 'ukaaf', label: 'UK A4 (28 × 27)' },
  { id: 'uk-30x27', cells: 30, lines: 27, standard: 'ukaaf', label: 'UK A4 (30 × 27)' },
];
export const UK_PAGE_SIZE_PRESETS = PAGE_SIZE_PRESETS.filter((p) => p.standard === 'ukaaf');
// Every preset, the given standard's own first.
export const presetsFor = (mode) => [...PAGE_SIZE_PRESETS.filter((p) => p.standard === mode), ...PAGE_SIZE_PRESETS.filter((p) => p.standard !== mode)];
// The preset whose size is exactly this Cells x Lines ('' when none is: a custom size) — so the preset list shows what is in use.
export const presetIdFor = (cells, lines) => (PAGE_SIZE_PRESETS.find((p) => p.cells === Number(cells) && p.lines === Number(lines)) || { id: '' }).id;
// The i18n key of a preset's label (en.json settings.page_size_us_38x25 ...).
export const presetLabelKey = (id) => `settings.page_size_${String(id).replace(/-/g, '_')}`;

// Fill a "Page size preset" <select> (Quick Mode #pageSize, the editor's #set-pageSize): "Custom size", then every preset with the
// standard's own first, and select the one that matches Cells x Lines (or "Custom size") — so the list always shows what is in
// use. `tr(key)` is the page's i18n lookup; each option also carries data-i18n so a language change re-labels it.
export function fillPageSizeSelect(sel, mode, cells, lines, tr = null) {
  if (!sel) return;
  const doc = sel.ownerDocument;
  const label = (key, fallback) => { const v = tr ? tr(key) : null; return v && v !== key ? v : fallback; };
  const opt = (value, key, fallback) => { const o = doc.createElement('option'); o.value = value; o.setAttribute('data-i18n', key); o.textContent = label(key, fallback); return o; };
  sel.replaceChildren(opt('', 'settings.page_size_custom', 'Custom size'), ...presetsFor(mode).map((p) => opt(p.id, presetLabelKey(p.id), p.label)));
  // "Custom size" chosen on purpose stays chosen while the size still matches a preset: it is how Cells and Lines are shown without Transcriber tools (Paul, 4 Dec 2026)
  sel.value = sel.dataset.custom === '1' ? '' : presetIdFor(cells, lines);
}

// Feedback 30 Sep, item 6 (Paul, 1 Oct): on the very first run the standard follows the browser and machine. The first of the
// browser's languages that names a region decides — the United States or Canada (BANA's countries, and their territories) gives
// BANA, any other region UKAAF; with no region anywhere, a time zone in the Americas gives BANA. Without a browser (Node), the
// built-in default (UKAAF).
const BANA_REGIONS = new Set(['US', 'CA', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM']);
export function machineStandard(nav = globalThis.navigator, timeZone) {
  const langs = nav ? [...(Array.isArray(nav.languages) ? nav.languages : []), nav.language].filter((l) => typeof l === 'string' && l) : [];
  for (const l of langs) {
    let region = null;
    try { region = new Intl.Locale(l).region || null; } catch { region = (/^[a-z]{2,3}(?:[-_][A-Za-z]{4})?[-_]([A-Za-z]{2}|\d{3})\b/i.exec(l) || [])[1] || null; }
    if (region) return BANA_REGIONS.has(region.toUpperCase()) ? 'bana' : 'ukaaf';
  }
  if (!nav) return DEFAULTS.mode;
  let tz = timeZone;
  if (tz === undefined) { try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { tz = ''; } }
  return /^America\//.test(tz || '') ? 'bana' : DEFAULTS.mode;
}
export const EMBOSSER_PRESETS = {
  generic: { cells: 38, lines: 25, baudRate: 9600 },
  monarch: { cells: 32, lines: 10, baudRate: 115200 },
  dotpad: { cells: 20, lines: 10, brailleCells: 20, baudRate: 115200 },
  custom: { cells: 30, lines: 20, baudRate: 115200 },
  aph: { cells: 34, lines: 25, baudRate: 38400 },
  viewplus: { cells: 40, lines: 25, baudRate: 115200 },
  braillo: { cells: 42, lines: 25, baudRate: 9600 },
  index: { cells: 42, lines: 25, baudRate: 38400 },
  romeo: { cells: 40, lines: 25, baudRate: 9600 },
};
// "Made for" (Paul, 4 Nov 2026, P-J): the device a template's braille is made for. Monarch and DotPad fix the page size (the same 32 x 10 and 20 x 10 the
// embosser presets above hold); Paper uses the page size presets. The emulator tab of a Monarch / DotPad template always shows beside the braille.
export { MADE_FOR, graphicsTargetOf };   // the five answers and the graphics target live in format/devices.mjs (R1)
export const MADE_FOR_PAGE = { monarch: DEVICES.monarch.fixedPage, dotpad: DEVICES.dotpad.fixedPage };
// Is the graphics switch on? (R20) Everything tactile is offered or hidden through this one test. It does not ask about the DEVICE (R1, Paul 11 Nov 2026: with the switch on a teacher can plot even for text-only paper; the graphic is then a note in the BRF).
// F12-13 (Paul, 10 Dec 2026; replaces R20's "for everyone"): graphics are in force only with Transcriber tools on. With the tools off every graphics item stays hidden whatever the stored
// `graphics` choice is (it is kept, so switching the tools on again brings the graphics back), and a graphic already in a document is kept unchanged.
export function graphicsOn(st = {}) { return !!st && st.graphics === true && st.transcriberTools === true; }
// Ctrl/Cmd+Shift+\ (the graphics switch's key, on both pages)
export function isGraphicsKey(e) { return !!e && (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === '\\' || e.code === 'Backslash' || e.key === '|'); }
// Switch graphics on or off: saves it and puts the class on the page that the CSS and the page code hide and show everything by. Returns the saved settings.
export function setGraphics(on) {
  const next = saveSettings({ graphics: on === true });
  try { document.body.classList.toggle('graphics-on', graphicsOn(next)); } catch { /* no page */ }
  return next;
}
export const LANGUAGE_TABLES = {
  ueb: { name: 'English (UEB)', tableG2: '/tables/en-us-brf.dis,/tables/en-ueb-g2.ctb', tableG1: '/tables/en-us-brf.dis,/tables/en-ueb-g1.ctb' },
  spanish: { name: 'Spanish', tableG2: '/tables/en-us-brf.dis,/tables/es-g2.ctb', tableG1: '/tables/en-us-brf.dis,/tables/es-g2.ctb' },
  french: { name: 'French', tableG2: '/tables/en-us-brf.dis,/tables/fr-bfu-g2.ctb', tableG1: '/tables/en-us-brf.dis,/tables/fr-bfu-g2.ctb' },
  german: { name: 'German', tableG2: '/tables/en-us-brf.dis,/tables/de-g2.ctb', tableG1: '/tables/en-us-brf.dis,/tables/de-g1.ctb' },
  italian: { name: 'Italian', tableG2: '/tables/en-us-brf.dis,/tables/it-it-comp6.utb', tableG1: '/tables/en-us-brf.dis,/tables/it-it-comp6.utb' },
  welsh: { name: 'Welsh', tableG2: '/tables/en-us-brf.dis,/tables/cy-cy-g2.ctb', tableG1: '/tables/en-us-brf.dis,/tables/cy-cy-g2.ctb' },
  gaelic: { name: 'Gaelic', tableG2: '/tables/en-us-brf.dis,/tables/ga-g2.ctb', tableG1: '/tables/en-us-brf.dis,/tables/ga-g2.ctb' },
};

export const CONNECTION_TYPES = ['serial', 'hid', 'ble', 'network'];   // the embosser connection choices (format/spooler.mjs has the senders)
export function sanitizeSettings(s) {
  const raw = s || {};
  const hw = hardwareEnabled();
  const clean = { ...DEFAULTS, ...(hw ? HARDWARE_DEFAULTS : null), ...raw };
  for (const k of Object.keys(HARDWARE_DEFAULTS)) if (!hw) delete clean[k];   // R9: not in this version - dropped on load, never written back
  delete clean.includeSpineLabels; delete clean.codeIndicators;               // R9: nothing reads them
  // Made for (P-J, D-R3). The old build's two questions become one (devices.mjs migrateMadeFor): old 'paper' + a graphics-capable model is 'paper-graphics';
  // an older setup that chose the Monarch or DotPad as its "embosser" is made for that device. Stored model ids are unchanged.
  // `madeForV2` (Paul, 28 Nov 2026): settings written by this build carry it; without it they are an older build's, where 'paper' + a graphics model meant
  // "with embossed graphics". With it, text-only braille may name any model (the list is always shown).
  const m = migrateMadeFor(raw.madeFor, clean.embosser, raw.madeForV2 !== true);
  clean.madeFor = m.madeFor;
  clean.embosser = m.embosser;
  clean.madeForV2 = true;
  clean.embosserDuplex = clean.embosserDuplex === 'single' ? 'single' : 'double';
  // The model no longer sets the page size (P-K); a device fixes it (P-J): Monarch 32 x 10, DotPad 20 x 10, whatever Cells and Lines were given.
  const device = MADE_FOR_PAGE[clean.madeFor] || null;
  clean.cells = device ? device.cells : Math.max(10, Math.min(60, Math.round(Number(clean.cells)) || DEFAULTS.cells));
  clean.lines = device ? device.lines : Math.max(10, Math.min(45, Math.round(Number(clean.lines)) || DEFAULTS.lines));
  clean.volumePages = Math.max(0, Math.min(300, Math.round(Number(clean.volumePages)) || 0));
  clean.brailleCellW = Math.max(8, Math.min(36, Math.round(Number(clean.brailleCellW)) || DEFAULTS.brailleCellW));
  clean.ttsRate = Math.max(0.5, Math.min(2.0, Number(clean.ttsRate) || 1));
  clean.statusScale = Math.max(0.6, Math.min(2.5, Number(clean.statusScale) || 1));
  clean.mode = clean.mode === 'bana' ? 'bana' : 'ukaaf';
  // Feedback item 6 (Paul, 1 Oct): a setup with no page size of its own takes its standard's (MODE_GEOMETRY: BANA 38x25, UKAAF
  // 38x27) — the built-in defaults are UKAAF's, and a saved BANA setup without a size was laid out on the UK page. A saved size,
  // or a hardware preset's, always wins.
  if (!device && MODE_GEOMETRY[clean.mode]) {
    if (!(Number(raw.cells) > 0)) clean.cells = MODE_GEOMETRY[clean.mode].cells;
    if (!(Number(raw.lines) > 0)) clean.lines = MODE_GEOMETRY[clean.mode].lines;
  }
  clean.grade = clean.grade === 'g1' ? 'g1' : 'g2';
  clean.mathCode = ['auto', 'ueb', 'nemeth'].includes(clean.mathCode) ? clean.mathCode : 'auto';
  clean.quoteStyle = clean.quoteStyle === 'exchange' ? 'exchange' : 'faithful';
  clean.listStyle = clean.listStyle === 'compact' ? 'compact' : 'spaced';
  clean.paragraphStyle = ['block', 'indented-spaced'].includes(clean.paragraphStyle) ? clean.paragraphStyle : 'indented';   // 'indented-spaced': UKAAF B004 section 9 Example 2 (blank line before each paragraph; UKAAF only, ignored in BANA)
  // The editor's Table Layout setting also offers the BANA wide-table formats (T4; K15 facing pages; BANA 11.15 interchanged
  // columns and rows): keep them on reload.
  clean.tableFormat = ['auto', 'listed', 'columnar', 'vertical', 'facing', 'interchange', 'stairstep', 'linear'].includes(clean.tableFormat) ? clean.tableFormat : 'auto';
  if (hw) {
    clean.baudRate = [9600, 19200, 38400, 57600, 115200].includes(Number(clean.baudRate)) ? Number(clean.baudRate) : 9600;
    // S3c (audit 15 Oct #22, Paul): all four choices Settings offers are kept (they used to become 'serial' on save).
    clean.connectionType = CONNECTION_TYPES.includes(clean.connectionType) ? clean.connectionType : 'serial';
    clean.networkHost = String(clean.networkHost || '192.168.1.150').trim();
    clean.networkPort = Math.max(1, Math.min(65535, Number(clean.networkPort) || 9100));
    clean.expertHardware = clean.expertHardware === true;
  }
  clean.brailleCode = String(clean.brailleCode || 'en-ueb-g2');
  clean.mathsAsPictures = clean.mathsAsPictures === true ? true : clean.mathsAsPictures === 'off' ? 'off' : false;   // R16b/R16c: true = always pictures, 'off' = never, anything else = automatic (pictures for a document that opens with many equations)
  clean.graphics = clean.graphics === true;   // R20: off unless the person switched it on; never derived from the old tactileGraphics key
  delete clean.tactileGraphics;               // removed (Paul, 11 Nov 2026, R20 / P-F); an older saved setting just drops out
  delete clean.tactileRip;   // removed (Paul, 4 Nov 2026, P-F); an older saved setting just drops out
  clean.transcriberTools = clean.transcriberTools === true;
  clean.sixKeyOn = clean.sixKeyOn === true;
  clean.showTitleField = clean.showTitleField === true ? true : clean.showTitleField === false ? false : null;
  clean.showExplanationBar = clean.showExplanationBar !== false;
  clean.contractions = cleanContractions(clean.contractions);
  clean.theme = ['light', 'dark'].includes(clean.theme) ? clean.theme : 'system';
  clean.acronyms = cleanAcronyms(clean.acronyms);   // X8
  clean.commentAuthor = typeof clean.commentAuthor === 'string' ? clean.commentAuthor.replace(/\s+/g, ' ').trim().slice(0, 100) : '';   // X7
  return clean;
}

// The maths code actually in force: an explicit choice wins, otherwise it follows the
// layout standard (BANA → Nemeth, UKAAF → UEB maths). Both modes and every maths
// call site ask this, so the preview, the rule-info panel and the download agree.
export function effectiveMathCode(s) {
  if (s && s.mathCode === 'nemeth') return 'nemeth';
  if (s && s.mathCode === 'ueb') return 'ueb';
  return s && s.mode === 'bana' ? 'nemeth' : 'ueb';
}

export function loadSettings() {
  try {
    const link = toolsFromLink();   // ?tools=1 / ?tools=0 (see above): saved first, so everything that reads the settings sees it
    if (link !== null) {
      try {
        const was = localStorage.getItem(KEY);
        const base = was == null ? { mode: machineStandard() } : JSON.parse(was || '{}');
        localStorage.setItem(KEY, JSON.stringify(sanitizeSettings({ ...base, transcriberTools: link })));
      } catch { /* private mode etc. */ }
    }
    const pics = mathpicsFromLink();   // ?mathpics=1 / ?mathpics=0 (R16b)
    if (pics !== null) {
      try {
        const was = localStorage.getItem(KEY);
        const base = was == null ? { mode: machineStandard() } : JSON.parse(was || '{}');
        localStorage.setItem(KEY, JSON.stringify(sanitizeSettings({ ...base, mathsAsPictures: pics })));
      } catch { /* private mode etc. */ }
    }
    const stored = localStorage.getItem(KEY);
    if (stored == null) {
      // The very first run (nothing saved yet): the standard follows the browser and machine (machineStandard), and is saved at
      // once so it never changes by itself afterwards (feedback item 6, Paul, 1 Oct). Transcriber tools start off for everyone (Paul, 4 Nov 2026).
      const first = sanitizeSettings({ mode: machineStandard() });
      try { localStorage.setItem(KEY, JSON.stringify(first)); } catch { /* private mode etc. */ }
      return first;
    }
    return sanitizeSettings(JSON.parse(stored || '{}'));
  }
  catch { return sanitizeSettings(DEFAULTS); }
}
// Appearance (Paul, 18 Nov 2026). The stylesheets already turn dark with the computer (prefers-color-scheme) unless :root has .light, and turn dark
// regardless with .dark: this sets those classes from the saved choice. MathLive's virtual keyboard has its own dark look keyed to the computer's
// setting, so it also gets MathLive's `theme` attribute ('system' removes it and MathLive follows the computer, as the page does). Both pages' inline
// scripts do the same before the first paint; this is for a change made in Settings.
export function applyTheme(theme = loadSettings().theme) {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  root.classList.toggle('dark', theme === 'dark');
  root.classList.toggle('light', theme === 'light');
  if (theme === 'dark' || theme === 'light') root.setAttribute('theme', theme); else root.removeAttribute('theme');
}

export function saveSettings(patch) {
  const next = sanitizeSettings({ ...loadSettings(), ...(patch || {}) });
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode etc. */ }
  return next;
}

// Feedback 30 Sep item 12 (Paul, 1 Oct): a phone, judged by the device's screen (its shorter side under 500 points, in either
// orientation), not the window — a narrow window on a computer is not a phone, and a tablet keeps the editor.
export function isPhoneScreen() {
  try { return Math.min(window.screen.width, window.screen.height) < 500; } catch { return false; }
}
// Feedback 17 Oct 2026, item 12 (Paul): "Start in Quick Mode" decides only where Emboss OPENS. The editor's "Quick Mode" button (and the phone notice's)
// leave this mark in the tab's session just before going to Quick Mode, so Quick Mode — which sends a fresh arrival to the editor when that setting is
// off — knows it was CHOSEN: it stays, for this switch and for a reload or Back to it afterwards. A fresh arrival (a new tab, the address typed
// some time later) has no mark and follows the setting. Quick Mode's own switch to the editor takes the mark away.
export const STAY_QUICK_KEY = 'emboss-stay-quick';
export function markStayInQuick() { try { sessionStorage.setItem(STAY_QUICK_KEY, String(Date.now())); } catch { /* private mode */ } }
export function clearStayInQuick() { try { sessionStorage.removeItem(STAY_QUICK_KEY); } catch { /* private mode */ } }
export function stayInQuickMode(now = Date.now()) {
  try {
    const t = Number(sessionStorage.getItem(STAY_QUICK_KEY));
    if (!t) return false;
    let type = '';
    try { type = (performance.getEntriesByType('navigation')[0] || {}).type || ''; } catch { /* no navigation timing */ }
    return now - t < 30000 || type === 'reload' || type === 'back_forward';
  } catch { return false; }
}
// "Open the editor anyway" is remembered until the tab is closed.
export const PHONE_EDITOR_ANYWAY_KEY = 'emboss-editor-anyway';

// ONE EMBOSS (Paul, 4 Nov 2026: EMBOSS-TASKS section P). There is no beta lock and no Plus build any more: a page marked emboss-beta or emboss-plus (the deploy
// scripts still write the marker) behaves exactly like an unmarked one. Everyone starts in everyday braille mode (Transcriber tools off, no first-visit question)
// and turns Transcriber tools on in Settings > User Interface. The old isBetaBuild / isPlusBuild / betaLocked / betaToolsUnlocked are gone.
//
// A link with ?tools=1 (testers have them) turns Transcriber tools on, ?tools=0 turns them off; the choice is saved like any other, and a link is applied once
// per page load, before anything reads the settings.
let TOOLS_LINK_DONE = false;
function toolsFromLink() {
  if (TOOLS_LINK_DONE) return null;
  TOOLS_LINK_DONE = true;
  try {
    const q = new URLSearchParams(location.search).get('tools');
    return q === '1' ? true : q === '0' ? 'off' : q === 'auto' ? false : null;   // R16c: 0 forces live fields; auto clears a forced choice
  } catch { return null; }
}
// R16b/R16c: ?mathpics=1 turns "equations as still pictures" on for every document, ?mathpics=0 off, ?mathpics=auto back to automatic (many equations = pictures); saved like any setting, applied once per page load before anything reads the settings.
let MATHPICS_LINK_DONE = false;
function mathpicsFromLink() {
  if (MATHPICS_LINK_DONE) return null;
  MATHPICS_LINK_DONE = true;
  try {
    const q = new URLSearchParams(location.search).get('mathpics');
    return q === '1' ? true : q === '0' ? 'off' : q === 'auto' ? false : null;   // R16c: 0 forces live fields; auto clears a forced choice
  } catch { return null; }
}
// Writing to embossers and live tactile displays is put aside in this version (P-HW, P-M): the Emboss button, the Embosser & Hardware tab, the connection
// settings, the live Monarch / DotPad connection and Ctrl/Cmd+Shift+\ are not available. The code stays. A test (or a developer) can switch it back on with
// window.EMBOSS_HARDWARE = true before the page loads; nothing a user can do reaches it.
export function hardwareEnabled() {
  try { return window.EMBOSS_HARDWARE === true; } catch { return false; }
}

// Relaxed braille (A91, task 3; Paul 3 Oct 2026, decision L): UEB contracted braille that uses only the contractions a reader has
// learned, every other one spelled out. PAUL, 19 NOV 2026 (feedback of 14 Nov, item 6): "remove the switch. The default is that the full
// braille code is used and someone has to explicitly turn it off." There is no ?relaxed= switch any more: relaxed braille is always available,
// and the braille is byte-identical to the full code until someone unticks contractions (Settings > Contractions > Choose...). relaxedEnabled
// stays, always true, so its callers need not change; the old 'emboss-relaxed' key is ignored.
export const RELAXED_KEY = 'emboss-relaxed';
export function relaxedEnabled() { return true; }
// The ticks in force (Paul, 2 Nov 2026: relaxed braille is part of the template - one name): the setting `contractions`, which the template in
// force carries and Settings > Template > Contractions > Choose... changes. A Set of the catalogue keys (format/relaxed-signs.mjs) the reader
// holds, or null = All (the full code). What makeTranslators(louis, table, { relaxed }) takes.
// Read afresh on every call, so a change made in another tab is used at the next render; it is cheap (the parsed Set is kept while the stored
// settings text is unchanged, so the same Set comes back and relaxedProfileKey below is worked out once).
let TICKS_MEMO = { raw: undefined, set: null };
export function activeRelaxedProfile() {
  if (!relaxedEnabled()) return null;
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch { raw = null; }
  if (TICKS_MEMO.raw === raw && raw !== undefined) return TICKS_MEMO.set;
  let set = null;
  try { set = contractionsSet(raw == null ? null : JSON.parse(raw || '{}').contractions); } catch { set = null; }
  TICKS_MEMO = { raw, set };
  return set;
}
// A short text for anything that must tell braille made with different profiles apart (a cache key): '' when off or All.
const PROFILE_KEYS = new WeakMap();   // activeRelaxedProfile hands out the same Set while nothing changed, so the text is worked out once
export function relaxedProfileKey(p = activeRelaxedProfile()) {
  if (!p) return '';
  let k = PROFILE_KEYS.get(p);
  if (k === undefined) { k = `relaxed:${[...p].sort().join(',')}`; PROFILE_KEYS.set(p, k); }
  return k;
}

// A number field takes the nearest allowed value as soon as it is changed (A89, found by random-action testing): Cells -1 became
// -1 in Quick Mode's braille settings, and Settings — a form — then refused to close ("An invalid form control … is not
// focusable"). One listener for the Settings dialog (the root given), in the capture phase so every other change handler already
// sees the value. Not page-wide: a dialog that checks its own numbers and says why (Braille formatting's Columns) keeps doing so.
export function keepNumbersInRange(root = globalThis.document) {
  if (!root || root.__embossNumbersInRange) return;
  root.__embossNumbersInRange = true;
  root.addEventListener('change', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || el.type !== 'number' || el.value === '') return;
    const min = el.min !== '' ? Number(el.min) : -Infinity;
    const max = el.max !== '' ? Number(el.max) : Infinity;
    let v = Number(el.value);
    if (!Number.isFinite(v)) v = Number.isFinite(min) ? min : 0;
    v = Math.min(max, Math.max(min, v));
    if (String(v) !== el.value) el.value = String(v);
  }, true);
}

// A very large book is not opened silently (A89 / A90; Paul, 2 Oct: a precaution — a book big enough to run a browser tab out of
// memory must not just crash it). Measured: a 10 MB book brailles at ~1.2 GB, a 60 MB one needs ~5 GB, beyond a tab's usual limit;
// real NIMAS books are 1–5 MB of text. Above 20 MB for a text format, or 100 MB for a packaged one (Word, ODT, EPUB, a zipped
// NIMAS book — pictures make those big without adding braille), Emboss asks first. Returns null, or { mb } for the question.
export const LARGE_TEXT_FILE_BYTES = 20 * 1024 * 1024;
export const LARGE_PACKAGE_FILE_BYTES = 100 * 1024 * 1024;
const PACKAGED_EXTS = new Set(['docx', 'docm', 'dotx', 'dotm', 'doc', 'dot', 'odt', 'ott', 'epub', 'zip', 'nimas']);
export function largeFileWarning(name, bytes) {
  if (!(bytes > 0)) return null;
  const ext = String(name || '').split('.').pop().toLowerCase();
  const limit = PACKAGED_EXTS.has(ext) ? LARGE_PACKAGE_FILE_BYTES : LARGE_TEXT_FILE_BYTES;
  return bytes > limit ? { mb: Math.round(bytes / (1024 * 1024)) } : null;
}
export const largeFileQuestion = (t, w) => {
  const v = t && t('messages.large_file', { size: w.mb });
  return v && v !== 'messages.large_file' ? v : `This book is very large (${w.mb} MB) and may be slow to open, or fail to open, in the browser. Open it anyway?`;
};
