// First, so it records any error from the moment the page starts (A89 step 2, Report a problem).
import { openProblemDialog } from '/web/problem-report.mjs';
import { initContractionsUI, refreshContractionsLine } from '/web/contractions-ui.mjs';   // relaxed braille (A91; Paul, 2 Nov 2026: part of the template): the Contractions line in Settings (no ?relaxed= switch since Paul, 19 Nov 2026)
import * as louis from '/engine/louis-browser.mjs';
import { formatDocument, formatDocumentAsync } from '/format/document.mjs';
import { parseFile, BINARY_EXTS } from '/input/parse.mjs';
import * as maths from '/engine/maths.mjs';
import { initMaths, isMathsReady } from '/engine/maths.mjs';
import { styledTranslate } from '/format/text-style.mjs';
import { loadSettings, saveSettings, graphicsTargetOf, setGraphics, graphicsOn, isGraphicsKey, effectiveMathCode, isPhoneScreen, hardwareEnabled, keepNumbersInRange, largeFileWarning, largeFileQuestion, stayInQuickMode, clearStayInQuick, activeRelaxedProfile, relaxedProfileKey } from '/web/settings.mjs';
import { mountSettingsDialog, bindSettingsDialog } from '/web/settings-panes.mjs';
import { adoptDocumentTemplate, settingsPatch, adoptReaderProfiles } from '/web/templates.mjs';
import { renderBraille } from '/web/braille-render.mjs';
import { resolveTable, makeTranslators, UEB_TABLES, registryName, codeLanguage, settingsForTable } from '/web/braille-table.mjs';
import '/web/icons.mjs';   // adds the page's icon symbols (feedback 30 Sep, item 18)

// R34 (Paul's review of 11 Nov 2026): writing to embossers and live displays is put aside (P-HW), so the embosser spooler and the display connection module are
// not part of start-up; they are imported, once, only where a test switches the hardware on (hardwareEnabled). `onHardware(fn)` runs fn with both when loaded
// (never, with the hardware off).
const hardwareReady = hardwareEnabled()
  ? Promise.all([import('/format/spooler.mjs'), import('/format/tactile-display-connect.mjs')]).then(([spooler, display]) => ({ spooler, tactileDisplay: display.tactileDisplay }))
  : null;
const onHardware = (fn) => { if (hardwareReady) hardwareReady.then(fn).catch((e) => console.warn('Hardware modules failed to load:', e)); };
import { exportToPef } from '/format/pef.mjs';
import { exportToEbraille, ebrailleWarningText } from '/format/ebraille.mjs';
import { setHandoffDoc, readHandoff, confirmHandoff, newHandoffId, handoffHash, brailleKey, brailleFlags } from '/web/handoff-db.mjs';
import { initI18n, t, setLocale, getLocale, getOrderedLocales, translateDOM } from '/web/i18n.mjs';
import { getBuildInfo } from '/web/build-info.mjs';
import { makeZip } from '/web/zip.mjs';
import { watchOfflineReady } from '/web/offline-ready.mjs';

// The reader profiles of the earlier relaxed-braille preview become templates, once, before any page reads the settings (Paul, 2 Nov 2026; web/templates.mjs).
adoptReaderProfiles();

// Emboss opens where it was last used (Paul, 4 Dec 2026; replaces the "Start in Quick Mode" setting): the editor records itself when it opens
// (simpleMode false, web/editor/editor-state.mjs) and the site's address then goes to the editor; staying here records Quick Mode. A click on
// "Quick Mode" in the editor, or a reload of this page after it, stays here (stayInQuickMode, settings.mjs: the editor's switch leaves a mark for this tab).
// (the address's #handoff=<id> goes with it: a document sent to this page belongs to its transfer id, not to a mode - S2a #4)
if (!isPhoneScreen() && !loadSettings().simpleMode && !stayInQuickMode()) location.replace('/web/editor/index.html' + location.hash);   // never on a phone: Quick Mode only (Paul, 18 Oct 2026)
else if (!isPhoneScreen() && !loadSettings().simpleMode) saveSettings({ simpleMode: true });   // this page is open (not on a phone, which records nothing)

// The Settings dialog is made from the one source the editor's uses too (web/settings-panes.mjs; item 9a), before anything looks for its controls.
mountSettingsDialog(document.getElementById('settingsDialog'), { page: 'quick' });
keepNumbersInRange(document.getElementById('settingsDialog'));   // Settings only: dialogs that check their own numbers say why (Braille formatting)

const $ = (id) => document.getElementById(id);
const el = {
  dropzone: $('dropzone'), fileInput: $('fileInput'), chooseBtn: $('chooseBtn'),
  fileName: $('fileName'), status: $('status'),
  result: $('result'), preview: $('preview'), resultMeta: $('resultMeta'),
  downloadBtn: $('downloadBtn'), engineVer: $('engineVer'), buildInfo: $('buildInfo'),
  settingsBtn: $('settingsBtn'), helpBtn: $('helpBtn'),
  settingsDialog: $('settingsDialog'), helpDialog: $('helpDialog'), helpClose: $('helpClose'),
  settingsSummary: $('settingsSummary'), advancedBtn: $('advancedBtn'),
};

let currentDoc = null;      // parsed document model
// The document as it is brailled (Paul, 14 Nov 2026: "make Quick Mode do the same as the editor"). A document with no title of its own takes its first heading
// as the title when the title goes into the braille (Transcriber tools on; F9 E2a) - the editor's rule (buildModel: `loadedDocInfo.title || firstHeading.text`).
// Without it the same file had UKAAF running heads in the editor and none here, and this page's braille changed after Advanced editor and back (random-action
// testing, seed 490109356). The document itself is not changed: only what the formatter and the exports are given.
function docForBraille(doc) {
  if (!doc || doc.title || !document.body.classList.contains('transcriber-tools')) return doc;
  const h = (doc.blocks || []).find((b) => b && b.type === 'heading');
  const text = !h ? '' : typeof h.text === 'string' ? h.text : Array.isArray(h.segments) ? h.segments.map((x) => (x && x.text) || '').join('') : '';
  return text ? { ...doc, title: text } : doc;
}
let currentName = 'document';
let unsavedFromEditor = false;   // the document came back from the editor with edits not yet saved to a file
let lastBrf = null;
Object.defineProperty(window, 'lastBrf', { get: () => lastBrf, configurable: true });   // tests read the braille shown, as they do in the editor
let lastFile = null;        // the file last chosen or dropped, even one that could not be read — Report a problem includes it
let lastOpts = null;        // format options the preview was built with (null while the braille shown came with the document from the editor: nothing was formatted here, see ensureOpts)
let lastWarnings = [];      // opts.warnings from the last transcribe() — Fable review #5
let engineReady = false;    // liblouis loaded — until then, defer transcription

// The Settings controls, wired by the one module the editor's Settings is made from (web/settings-panes.mjs; Paul, 17 Oct 2026, item 9a): it saves each
// change to settings.mjs and tells this page, which brailles again.
let settingsUi = null;
function onSettingsChange(info = {}) {
  if (info.code && info.code.table) louis.ensureTables(info.code.table).catch(console.error);
  updateSummary();
  refreshContractionsLine();                        // the Contractions line follows the code (UEB contracted only)
  if (info.locale) return;                          // the words changed, not the braille
  if (info.graphics) return;                        // the graphics switch (R20): Quick Mode has no graphics to show or hide, and the braille is unchanged
  transcribe();
}
const i18nStarted = (async () => {   // the hand-over below waits for this, so its words are never shown as raw keys (29 Nov 2026: Firefox showed "quick.braille_ready")
  try { await initI18n(loadSettings().uiLanguage || 'en'); } catch (_) {}
  watchOfflineReady({ text: (k, f) => { const v = t(k); return v && v !== k ? v : f; }, say: (m) => { offlineSay = m; sayOfflineWhenFree(); } });   // S4-Q2
  // Feedback item 6 (Paul, 1 Oct): the header and the preset list describe the settings just loaded (the header was worked out before they were).
  settingsUi = bindSettingsDialog(el.settingsDialog, { onChange: onSettingsChange });
  updateSummary();
  refreshContractionsLine();
})();

// kind 'loading' (F9 item I, Paul 9 Oct 2026): the engine-loading message gets a small spinner and words in the page's own font. The status
// line is a polite live region, so the words are spoken once: asking again while the same message still shows changes nothing.
// S4-Q2: "Emboss is ready to work offline" waits until the braille engine has loaded (it replaced the engine-loading message and its spinner,
// 18 Oct 2026), and then goes after the status shown ("Ready. Drop or choose a document to begin. Emboss is ready to work offline.").
let offlineSay = null;
function sayOfflineWhenFree() {
  if (!offlineSay || !engineReady) return;
  const m = offlineSay; offlineSay = null;
  const cur = (el.status.textContent || '').trim();
  setStatus(cur && !cur.includes(m) ? `${cur} ${m}` : m, 'ok');
}
function setStatus(msg, kind = '') {
  if (kind === 'loading') {
    if (el.status.querySelector('.engine-loading')) return;
    const wrap = document.createElement('span');
    wrap.className = 'engine-loading';
    const spin = document.createElement('span');
    spin.className = 'engine-spinner';
    spin.setAttribute('aria-hidden', 'true');
    const words = document.createElement('span');
    words.textContent = msg;
    wrap.append(spin, words);
    el.status.className = 'status';
    el.status.replaceChildren(wrap);
    return;
  }
  el.status.textContent = msg; el.status.className = 'status ' + kind;
}
const engineLoadingText = () => { const v = t('app.engine.loading'); return v && v !== 'app.engine.loading' ? v : 'Loading the braille engine…'; };

// ---- build identity (Help dialog) ----
getBuildInfo().then((info) => {
  if (el.buildInfo) el.buildInfo.textContent = info ? t('quick.build_info', { hash: info.hash, date: info.date }) : t('quick.build_development');
});

// ---- engine bootstrap ----
(async () => {
  try {
    setStatus(engineLoadingText(), 'loading');
    const ver = await louis.init({ tablesBaseUrl: '/liblouis/tables' });
    el.engineVer.textContent = ver;
    engineReady = true;
    if (currentDoc && lastBrf == null) transcribe();  // a file dropped before the engine was ready (braille that came with the document is already shown)
    else if (!currentDoc) setStatus(tQ('quick.ready', {}, 'Ready. Drop or choose a document to begin.'), 'ok');
    sayOfflineWhenFree();   // S4-Q2: held back while the engine loaded
    // Maths engine (MathCAT) loads in the background; non-fatal if it fails.
    // When it arrives, re-transcribe so any equations appear.
    initMaths().then(() => { if (currentDoc && lastOpts && documentHasMaths(currentDoc)) transcribe(); }).catch((e) => console.warn('maths engine unavailable:', e));   // not for a document without equations (item 13), nor for braille that came from the editor, made with the maths engine up
  } catch (e) {
    setStatus(tQ('quick.engine_failed', { message: e.message }, 'Engine failed to load: ' + e.message), 'err');
    console.error(e);
  }
})();

// ---- a document sent back from the editor ----
// The editor's "Quick Mode" button hands its document over (the same IndexedDB handoff goEditor
// uses in the other direction), so it opens here with the edits instead of being lost. If those
// edits were never saved to a file, closing this page asks first, like the editor does.
(async () => {
  let doc = null, handoff = null;
  try { handoff = await readHandoff(); doc = handoff && handoff.doc; } catch (e) { console.warn('handoff retrieval error:', e); }
  if (!doc || !(doc.blocks || []).length) { await confirmHandoff(handoff); return; }
  await i18nStarted;                                 // the page's words first: the carried braille's status line and the file name use them
  unsavedFromEditor = !!doc._unsavedEdits;
  delete doc._unsavedEdits;
  // The braille the editor had already made comes with the document (feedback 17 Oct 2026, item 13): it is used, at once, with no formatting and no
  // wait for the engine, if its key is the key of this document under THIS page's settings and flags; otherwise the document is brailled here as before.
  // Decided before the document is put in place, so the engine's arrival cannot start brailling it in between.
  let carriedOk = false;
  const carried = handoff.braille;
  const s = loadSettings();
  if (carried && typeof carried.brf === 'string' && carried.brf && carried.key) {
    const key = await brailleKey(docForBraille(doc), brailleFlags(s, { titleInBraille: document.body.classList.contains('transcriber-tools'), toc: false, suppressHeader: false, mathsReady: true, relaxed: relaxedProfileKey() }));
    carriedOk = !!key && key === carried.key && !currentDoc && !selectionPending;
  }
  currentDoc = doc;
  const title = String(doc.title || '').trim();
  currentName = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'document';
  el.fileName.textContent = title || t('quick.editor_document_name');
  window.__quickBrailleCarried = carriedOk;          // tests
  if (carriedOk) showBraille(carried.brf, carried.warnings, null, s);
  else if (engineReady) transcribe();                // otherwise the engine bootstrap transcribes it when ready
  await confirmHandoff(handoff);                     // loaded: the stored copy of this transfer can go (S2a #4)
})();
window.addEventListener('beforeunload', (e) => {
  if (unsavedFromEditor && currentDoc) { e.preventDefault(); e.returnValue = ''; }
});

// X1 (Templates; Paul, 1 Nov 2026, decision 3): a document Emboss saved remembers the template it was made under and reopens with it. The settings it
// carries are put in force (the template of that name becomes the active one, shown "(modified)" if the values differ; none of that name: "NAME (from
// document)" with Save as). A file with no template, an import, leaves the settings as they are. The braille is made after this, in acceptFile.
function adoptTemplateOf(doc) {
  try {
    const r = doc && doc.template ? adoptDocumentTemplate(doc.template, undefined, loadSettings()) : null;
    if (!r || !r.settings) return;
    const cur = loadSettings();
    const patch = settingsPatch({ settings: r.settings, contractions: r.contractions }, cur);
    patch.recentCodes = [patch.brailleCode, ...(Array.isArray(cur.recentCodes) ? cur.recentCodes : []).filter((id) => id !== patch.brailleCode)].slice(0, 5);
    saveSettings(patch);
    settingsUi?.apply();
    settingsUi?.templates?.refresh();
    updateSummary();
  } catch (e) { console.warn('the document\'s template could not be applied:', e); }
}

// ---- file intake ----
// S2a #1 (audit 15 Oct 2026): a file chosen while an earlier one is still being read must not be replaced by it. Every selection
// takes a number; only the LATEST selection's result or error is applied; the name shown, the document, the braille and the
// download name are committed together when its read succeeds; and while it is being read the previous result is withdrawn
// (hidden, and refused by Download / Emboss / Read aloud / Advanced editor). A hard failure of the latest file ("userFacing":
// password-protected, damaged, not a Word file ...) still leaves the previous document and result as they were.
let loadGen = 0;                  // number of the latest file selection
let selectionPending = false;     // the latest selection is still being read
let beforeSelection = null;       // what the page showed before the pending selection(s) began, to put back on a hard failure
const STILL_READING = () => t('quick.still_reading');
// S2B-Q1 (Paul 15 Oct): the import's own warnings (model.warnings) in a short notice, worded as the editor's ("Notice: ..."), in a polite
// live region, cleared with the next file. importNoticeText() is what is shown now (put back if the next file cannot be read at all).
function importNoticeText() { const n = $('importNotice'); return n && !n.hidden ? ($('importNoticeText').dataset.raw || '') : ''; }
function showImportNotice(warnings, raw = false) {
  const box = $('importNotice'), txt = $('importNoticeText');
  if (!box || !txt) return;
  const joined = raw ? String((warnings || [])[0] || '') : (Array.isArray(warnings) ? warnings.filter(Boolean).join('; ') : '');
  if (!joined) { box.hidden = true; txt.textContent = ''; delete txt.dataset.raw; return; }
  txt.dataset.raw = joined;
  txt.textContent = t('app.import.notice', { message: joined });
  box.hidden = false;
}
$('importNoticeDismiss')?.addEventListener('click', () => showImportNotice([]));
async function acceptFile(file) {
  if (unsavedFromEditor && currentDoc && !window.confirm(t('quick.unsaved_open_anyway'))) return;
  const big = largeFileWarning(file.name, file.size);   // a very large book asks first (A89 / A90)
  if (big && !window.confirm(largeFileQuestion(t, big))) return;
  const gen = ++loadGen;
  lastFile = file;
  if (!selectionPending) beforeSelection = { name: el.fileName.textContent, resultHidden: el.result.hidden, notice: importNoticeText() };
  selectionPending = true;
  showImportNotice([]);                                            // S2B-Q1: the last file's notice goes with it
  el.result.hidden = true;                                         // the old result is not offered while the new file loads
  el.downloadBtn.disabled = true;                                  // nothing to export until the new braille is made
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  try {
    setStatus(t('quick.reading', { name: file.name }));
    const payload = BINARY_EXTS.has(ext) ? await file.arrayBuffer() : await file.text();
    const doc = await parseFile(file.name, payload);
    if (gen !== loadGen) return;                                   // a newer file was chosen meanwhile: this one is dropped
    currentDoc = doc;
    adoptTemplateOf(doc);                                          // X1: a document saved under a template reopens with its settings
    currentName = file.name.replace(/\.[^.]+$/, '') || 'document';   // set the download name only after a good parse
    el.fileName.textContent = shownFileName(file.name);
    unsavedFromEditor = false;
    selectionPending = false;
    lastBrf = null;                                                // the old document's braille is not downloadable while this one is brailled
    transcribe();                                     // transcribe immediately — no separate Convert step
    showImportNotice(doc && doc.warnings);            // S2B-Q1: what the import left out (missing EPUB chapters, damaged parts) - the editor shows the same
  } catch (e) {
    if (gen !== loadGen) return;                                   // an older selection failing is not news: the newer one stands
    selectionPending = false;
    if (e && e.userFacing) {
      // A hard failure — the file could not be read at all (password-protected, damaged,
      // Word 6/95, not a Word file: see parseDocxSniffed/doc.mjs's userError). Leave any
      // previously loaded document and result untouched, and show the reader's own plain
      // message rather than wrapping it — el.status is a role="status" live region, so this
      // is announced to screen readers the same way every other status update is.
      const b = beforeSelection;
      if (b) { el.fileName.textContent = b.name; el.result.hidden = b.resultHidden; el.downloadBtn.disabled = b.resultHidden || lastBrf == null; if (b.notice) showImportNotice([b.notice], true); }
      setStatus(e.message, 'err');
    } else {
      el.fileName.textContent = shownFileName(file.name);
      currentDoc = null; lastBrf = null; lastOpts = null; el.result.hidden = true; el.downloadBtn.disabled = true;
      setStatus(t('quick.could_not_read', { message: e.message }), 'err');
    }
    console.error(e);
  }
}

el.chooseBtn.addEventListener('click', () => el.fileInput.click());
// No Load button in Quick Mode's header (Paul, 18 Oct 2026): a document comes in by dragging it on, or the drop zone's Choose file.
el.dropzone.addEventListener('click', (e) => { if (e.target === el.dropzone || e.target.closest('.dz-inner') && e.target.tagName !== 'BUTTON') el.fileInput.click(); });
el.dropzone.addEventListener('keydown', (e) => { if (e.target.closest && e.target.closest('button')) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.fileInput.click(); } });   // a button inside (Type or paste text) keeps its own keys; Choose file clicks the chooser itself
el.fileInput.addEventListener('change', () => { if (el.fileInput.files[0]) acceptFile(el.fileInput.files[0]); });

// ---- Type or paste text (R7; Paul, 11 Nov 2026, D-R4) ----
// The text is made into a File named "Typed text.txt" and goes through acceptFile, the very route a dropped .txt takes (parseFile -> the model ->
// transcribe), so paragraphs, line breaks, blank lines and $maths$ behave exactly as in a .txt file, Export names it "Typed text", and Report a
// problem (lastFile) includes it as original/Typed text.txt. The box keeps its text for another go, and the tab's session remembers it (sessionStorage only).
const TYPED_KEY = 'emboss-typed-text';
const typeEl = { btn: $('typeBtn'), panel: $('typePanel'), text: $('typeText'), go: $('typeGoBtn'), clear: $('typeClearBtn') };
let focusResultNext = false;   // set by "Braille it": showBraille moves the keyboard focus to the braille once it is drawn
function setTypePanel(open) {
  typeEl.panel.hidden = !open;
  typeEl.btn.setAttribute('aria-expanded', String(open));
  // Walk-through, 14 Nov 2026: under the full-height drop zone the box's "Braille it" button sat below the fold of a 1280 x 800 window (and far below on a
  // phone). While the box is open the drop zone is a short strip: its two buttons only.
  el.dropzone.classList.toggle('dz-compact', open);
}
const TYPED_FILE = 'Typed text.txt';
const tOrQ = (key, fallback) => { const v = t(key); return v && v !== key ? v : fallback; };
// The words of the status line and its questions (keys quick.*). Messages that can appear before the dictionary has loaded keep their English as the fallback.
const tQ = (key, params, fallback) => { const v = t(key, params); return v && v !== key ? v : fallback; };
// What the page shows as the document's name: a typed text is not a file the person chose, so it is not shown as "Typed text.txt".
const shownFileName = (name) => (name === TYPED_FILE ? tOrQ('typetext.typed_name', 'Your typed text') : name);
function saveTyped() { try { if (typeEl.text.value) sessionStorage.setItem(TYPED_KEY, typeEl.text.value); else sessionStorage.removeItem(TYPED_KEY); } catch { /* private mode */ } }
async function typedTextToBraille() {
  const text = typeEl.text.value;
  saveTyped();
  if (!text.trim()) { setStatus(t('typetext.empty'), 'err'); typeEl.text.focus(); return; }
  focusResultNext = true;
  await acceptFile(new File([text], TYPED_FILE, { type: 'text/plain' }));
  if (el.status.classList.contains('err')) focusResultNext = false;   // it could not be read: nothing to move to
}
typeEl.btn.addEventListener('click', () => {
  if (typeEl.panel.hidden) { setTypePanel(true); typeEl.text.focus(); } else { setTypePanel(false); }
});
typeEl.go.addEventListener('click', typedTextToBraille);
typeEl.clear.addEventListener('click', () => { typeEl.text.value = ''; saveTyped(); typeEl.text.focus(); });
typeEl.text.addEventListener('input', saveTyped);
typeEl.text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); typedTextToBraille(); } });
// Pasted rich text is taken as plain text: the text/plain flavour, or the text of the HTML when there is none.
typeEl.text.addEventListener('paste', (e) => {
  const cd = e.clipboardData;
  if (!cd) return;
  let plain = cd.getData('text/plain');
  if (!plain) {
    const html = cd.getData('text/html');
    if (!html) return;
    const d = new DOMParser().parseFromString(html.replace(/<\/(p|div|h[1-6]|li|tr|br)>|<br\s*\/?>/gi, '$&\n'), 'text/html');
    plain = (d.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  }
  e.preventDefault();
  const ta = typeEl.text;
  ta.setRangeText(plain.replace(/\r\n?/g, '\n'), ta.selectionStart, ta.selectionEnd, 'end');
  saveTyped();
});
try { const kept = sessionStorage.getItem(TYPED_KEY); if (kept) { typeEl.text.value = kept; setTypePanel(true); } } catch { /* private mode */ }

['dragenter', 'dragover'].forEach((ev) => el.dropzone.addEventListener(ev, (e) => { e.preventDefault(); el.dropzone.classList.add('drag'); }));
['dragleave', 'drop'].forEach((ev) => el.dropzone.addEventListener(ev, (e) => { e.preventDefault(); el.dropzone.classList.remove('drag'); }));
el.dropzone.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) acceptFile(f); });

// ---- settings summary (the line under the name) ----
function updateSummary() {
  const s = loadSettings();
  // R5 (fable-review-11nov.md; Paul, 11 Nov 2026: stage 1): plain words, not "UKAAF · Grade 2 · 38×27"; the line is a button that opens Settings.
  const word = (k, fb) => { const v = t('toolbar.' + k); return v && v !== 'toolbar.' + k ? v : fb; };
  el.settingsSummary.textContent = [s.mode === 'bana' ? word('summary_bana', 'US braille rules') : word('summary_ukaaf', 'UK braille rules'), s.grade === 'g1' ? word('summary_g1', 'uncontracted') : word('summary_g2', 'contracted'), `${s.cells} × ${s.lines}`].join(' · ');
}
updateSummary();

// The words of a document, without its maths, for the Choose contractions dialog's "left out in this document" (relaxed braille, Stage 4). Quick Mode
// has no read-aloud code (feedback 17 Oct, 8b), so its own small walk: a block's text is its segments' text when it has segments, else its text field.
function documentText(doc) {
  const out = [];
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v.type === 'math') return;
    if (Array.isArray(v.segments)) { const t = v.segments.filter((g) => g && g.type !== 'math').map((g) => g.text || '').join(''); if (t.trim()) out.push(t); }
    else if (typeof v.text === 'string' && v.text.trim()) out.push(v.text);
    for (const [k, c] of Object.entries(v)) if (k !== 'segments' && k !== 'resources' && c && typeof c === 'object') walk(c);
  };
  walk(doc.blocks);
  return out.join('\n');
}

// Relaxed braille (A91; Paul, 2 Nov 2026: part of the template): the Contractions line under Braille code (shown with a UEB contracted code; no ?relaxed= switch since Paul, 19 Nov 2026).
// Done in the Choose contractions dialog saves the ticks and brailles the loaded document again at once, and the template picker shows "(modified)" if they
// differ from the template's; with no document loaded transcribe() does nothing and the next document is made with the ticks in force. A second tab (editor or
// Quick Mode) reads the ticks afresh at its next render, and web/contractions-ui.mjs also listens for the storage event, so it is made again at once too.
initContractionsUI({
  field: $('contractionsField'), button: $('contractionsBtn'), line: $('contractionsLine'), label: $('contractionsLabel'), codeSelect: document.getElementById('set-language'), t,
  onChange: () => { settingsUi?.templates?.refresh(); transcribe(); },
  getCurrent: () => ({ settings: loadSettings() }),
  // Stage 4 (decision H): the dialog's sample sentence and "left out in this document" use this page's own engine and table, and the loaded document's text
  getEngine: async () => {
    for (let i = 0; i < 600 && !engineReady; i++) await new Promise((r) => setTimeout(r, 100));       // the engine may still be loading (up to a minute)
    if (!engineReady) return null;
    const table = resolveTable(loadSettings());
    await louis.ensureTables(table);
    return { louis, table };
  },
  getDocumentText: () => (currentDoc ? documentText(currentDoc) : ''),
});   // label: "Template: <name>" in the header, beside the page size, when the template relaxes something

// Automatic hardware embosser USB hotplug detection
onHardware(({ spooler }) => spooler.initEmbosserAutoDetect((profile) => {
  saveSettings(profile.presets);
  settingsUi?.apply();                              // the Settings controls show what was detected
  updateSummary();
  transcribe();
  setStatus(t('quick.embosser_detected', { name: profile.name, cells: profile.presets.cells, lines: profile.presets.lines, baud: profile.presets.baudRate || 9600 }), 'ok');
}, () => {
  setStatus(t('quick.embosser_disconnected'));
}));

// Switch to the live editor, carrying the uploaded document across so it opens there
// (the editor loads this stashed model instead of its demo). No re-parsing.
async function goEditor() {
  if (selectionPending) { setStatus(STILL_READING()); return; }   // the document shown is about to be replaced (S2a #1)
  // S2a #4: this transfer has an id of its own, carried to the editor in the address, so another tab's transfer cannot take it
  const id = newHandoffId();
  if (currentDoc) {
    await setHandoffDoc({ ...currentDoc, _unsavedEdits: unsavedFromEditor }, id);   // the editor keeps it marked unsaved
  }
  unsavedFromEditor = false;   // it travels with the handoff, so the close guard below need not ask
  // Switching pages does not touch "Start in Quick Mode" (feedback 17 Oct 2026, item 12): that setting is where Emboss opens, not where this tab is.
  clearStayInQuick();
  location.href = '/web/editor/index.html' + (currentDoc ? handoffHash(id) : '');
}

// On a phone there is no editor (Paul, 18 Oct 2026: Quick Mode only): the button is hidden (html.is-phone) and does nothing there.
if (el.advancedBtn) el.advancedBtn.addEventListener('click', () => { if (!isPhoneScreen()) goEditor(); });
// The class is set before paint (index.html); keep it in step if the screen changes while the page is open (a browser's device mode, a window moved to
// another screen), so a shown button always works and a hidden one stays hidden (4 Nov 2026: random-action testing found the button shown but doing nothing).
// WebKit updates window.screen only after the resize event (29 Nov 2026: the class lagged one change behind there), so check again just after it.
const syncPhoneClass = () => document.documentElement.classList.toggle('is-phone', isPhoneScreen());
window.addEventListener('resize', () => { syncPhoneClass(); setTimeout(syncPhoneClass, 50); });
el.settingsBtn.addEventListener('click', () => {
  settingsUi?.templates?.refresh();
  // R4b (Paul, 13 Nov 2026): Settings opens on "This document" with Transcriber tools on - in the editor. Quick Mode's "This document" holds only the volume covers (no document is
  // being edited), so there it opens on Template, the pane that holds the braille choices.
  if (loadSettings().transcriberTools === true) el.settingsDialog.querySelector('.tab-btn[data-tab="tab-rules"]')?.click();
  el.settingsDialog.showModal();
});   // the template picker shows what is in force now (X1)
$('settingsSummaryBtn')?.addEventListener('click', () => el.settingsBtn.click());   // the header line under the name opens Settings too (R5)
el.helpBtn.addEventListener('click', () => el.helpDialog.showModal());
el.helpClose.addEventListener('click', () => el.helpDialog.close());
// Report a problem (A89 step 2): one file for the tester to email — the file they loaded, its braille, the settings, the errors.
document.getElementById('reportProblemBtn')?.addEventListener('click', () => {
  el.helpDialog.close();
  openProblemDialog({
    page: 'quick', t, settings: () => loadSettings(), buildInfo: getBuildInfo, makeZip,
    collect: async (includeDocument) => {
      const extra = { fileName: lastFile?.name || null, fileSize: lastFile?.size ?? null, status: el.status.textContent, converted: lastBrf != null, warnings: lastWarnings.length };
      if (!includeDocument) return { documentFiles: [], extra };
      const files = [];
      if (lastFile) files.push({ name: `original/${lastFile.name}`, data: new Uint8Array(await lastFile.arrayBuffer()) });
      if (lastBrf != null) files.push({ name: 'braille.brf', text: lastBrf });
      return { documentFiles: files, extra };
    },
    onSaved: (name, msg) => setStatus(msg, 'ok'),
  });
});
// close dialogs on backdrop click
for (const d of [el.settingsDialog, el.helpDialog]) {
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}

// ---- transcribe ----
// Runs automatically as soon as a document is loaded, and again whenever a setting
// changes — no "Convert" step. Export stays the one deliberate action.
// The formatting options of the braille made from the saved settings (what the PEF / eBraille exports re-format with too). Needs the engine.
async function buildOpts(s = loadSettings()) {
  const table = resolveTable(s);
  // The code's own table list, fetched on demand (most of the 142 codes are not in the engine's filesystem until first use). The translators
  // normalise to BRF ASCII — the codes are listed with unicode.dis, and a .brf must never carry Unicode.
  await louis.ensureTables(table);
  // Relaxed braille (A91; always available since Paul, 19 Nov 2026; settings.mjs): the profile's contractions only, UEB grade 2 only. The grade 1 translator below
  // (translateG1) is never relaxed. The braille shown, the BRF/PEF/eBraille downloads and the embosser all come from these options.
  const tr = makeTranslators(louis, table, { relaxed: activeRelaxedProfile() });
  const translateG1 = /en-ueb/.test(table) ? (t, tf) => makeTranslators(louis, UEB_TABLES.g1).translate(t, tf) : undefined;
  // tf: bold/italic/underline typeform; in contracted UEB a sub/superscript run longer than one item puts its word in grade 1 (text-style.mjs)
  const translate = styledTranslate((t, tf) => tr.translate(t, tf), s.quoteStyle || 'faithful', /en-ueb-g2/.test(table) ? translateG1 : null);
  return {
    mode: s.mode || 'ukaaf',
    width: Math.max(10, Number(s.cells) || 38),
    depth: Math.max(10, Number(s.lines) || 25),
    paragraphStyle: s.paragraphStyle || 'indented',
    listStyle: s.listStyle || 'compact',   // UK-5: UKAAF default is now 'compact'
    tableFormat: s.tableFormat || 'auto',
    interpoint: (s.embosserDuplex || 'double') !== 'single',   // K15: facing-pages tables start on an even page in interpoint
    translate, translateG1,
    acronyms: /en-ueb-g2/.test(table) ? s.acronyms : undefined,   // X8: the acronym list (Settings > Emboss on this computer), brailled uncontracted; UEB grade 2 only
    titleInBraille: document.body.classList.contains('transcriber-tools'),   // F9 E2a (Paul, 9 Oct 2026): Quick Mode has no Title field; no title is added to the braille unless Transcriber tools is on
    mathToBrf: isMathsReady() ? (seg) => maths.mathToBrf(seg, effectiveMathCode(s)) : null,
    // What the eBraille export declares (S3b #17, #18): the braille system and language of the table this braille was made with, and the maths code.
    brailleSystem: registryName(settingsForTable(table)), brailleCode: settingsForTable(table).brailleCode, codeLanguage: codeLanguage(settingsForTable(table)), mathCode: effectiveMathCode(s),
  };
}
// The options the exports need, made on demand when the braille shown came with the document from the editor (no formatting was done here).
async function ensureOpts() {
  if (lastOpts) return lastOpts;
  const t0 = Date.now();
  while (!engineReady && Date.now() - t0 < 60000) await new Promise((r) => setTimeout(r, 50));
  if (!engineReady) throw new Error('the braille engine did not load');
  lastOpts = await buildOpts();
  return lastOpts;
}
// The preview's cells are sized to the width of its box when it is drawn (renderBraille), so braille drawn in a wider window and shown in a narrower one
// (or the other way) looked different from the same braille drawn at that width: the cells, the row heights and so the rows in view were not the same
// (found by random-action testing, 14 Nov 2026: "after Advanced editor and back the braille preview is not the one before", the window having been
// narrowed in between). So the preview is drawn again when its width changes, as a fresh draw at the new width would have drawn it, keeping its place.
let previewDraw = null, previewDrawnW = 0;
function drawPreview() {
  if (!previewDraw) return;
  el.preview.textContent = '';                       // measured empty, as a first draw is (a scrollbar would change the width the cells are sized to)
  previewDrawnW = Math.round(el.preview.getBoundingClientRect().width);
  renderBraille(el.preview, previewDraw.brf, previewDraw.opts);
}
// Watched with the window's resize event, not a ResizeObserver: an observer on the preview made WebKit report "ResizeObserver loop completed with
// undelivered notifications" (a page error) whenever the result panel was shown and drawn in the same frame.
let previewRedrawTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(previewRedrawTimer);
  previewRedrawTimer = setTimeout(() => {
    if (!previewDraw || el.result.hidden) return;
    const w = Math.round(el.preview.getBoundingClientRect().width);   // the box's own width: it does not change when a scrollbar comes or goes
    if (!w || w === previewDrawnW) return;
    const p = el.preview, frac = p.scrollHeight > 0 ? p.scrollTop / p.scrollHeight : 0;
    drawPreview();
    p.scrollTop = Math.round(frac * p.scrollHeight);
  }, 100);
});
// Show braille that has been made (here, or by the editor): the preview drawn by the editor's own renderer (web/braille-render.mjs: dot cells,
// "page N" markers, the same size and spacing as the editor's braille pane), the meta line, the warnings badge and the Export menu.
function showBraille(brf, warnings, opts, s = loadSettings()) {
  lastBrf = brf;
  lastOpts = opts;                                   // the PEF/eBraille exports re-format with exactly these (null: made on demand, ensureOpts)
  lastWarnings = Array.isArray(warnings) ? warnings : [];   // Fable review #5: transcription-warnings channel
  updateQuickWarningsUI();
  el.result.hidden = false;                          // before drawing: the renderer sizes the cells to the box's width
  previewDraw = { brf, opts: {
    cells: Number(s.cells) || 38, textMode: false, asciiBraille: !!s.asciiBraille, volumePages: Number(s.volumePages) || 0,
    graphicsTarget: graphicsTargetOf(s), hardwarePreview: false,   // R1: Quick Mode shows no pictures; it follows the same one target
  } };
  drawPreview();
  const pages = brf.split('\x0c').length;
  // Walk-through, 14 Nov 2026: this line said "38×27 · UKAAF · Grade 2 · 1 page" under a header that says "UK braille rules · contracted · 38 × 27" (R5's plain
  // words). The header carries the settings; this line says how much braille there is.
  el.resultMeta.textContent = pages === 1 ? tOrQ('typetext.pages_one', '1 braille page') : tOrQ('typetext.pages_many', '{n} braille pages').replace('{n}', String(pages));
  el.downloadBtn.disabled = false;                   // there is braille to export
  if (graphicsTargetOf(s) === 'monarch') onHardware(({ tactileDisplay }) => { if (tactileDisplay.isConnected()) tactileDisplay.updateBraille(brf); });   // a live display: hardware only (R34)
  setStatus(t('quick.braille_ready'), 'ok');
  if (focusResultNext) { focusResultNext = false; el.preview.focus({ preventScroll: false }); }   // R7: after "Braille it" the keyboard is on the braille (the status line announces it)
}
// M6 (random-action testing, 14 Nov 2026): the whole book used to be brailled in one synchronous call, which froze the page for about 6 s in Firefox
// (liblouis's WebAssembly is about 13 times slower there; Alice in Wonderland: 4.9 s of it inside the translator). formatDocumentAsync, which the editor
// uses, gives the same braille and lets the page answer between chunks of 150 blocks. Only the newest request's result is shown: a settings change or a
// new file while a book is being brailled starts another run, and this one stops without showing anything.
let transcribeGen = 0;
async function transcribe() {
  if (!currentDoc || selectionPending) return;   // a file is being read: its own commit transcribes (S2a #1)
  if (!engineReady) { setStatus(engineLoadingText(), 'loading'); return; }   // will re-run once init resolves
  const gen = ++transcribeGen, doc = currentDoc;
  // While the braille is being made again (now in chunks, so the page answers), the braille shown is for the old settings: Export is off until the
  // new braille is shown (showBraille turns it back on), so a download can never give braille that contradicts the settings now chosen.
  el.downloadBtn.disabled = true;
  try {
    setStatus(t('quick.transcribing'));
    const s = loadSettings();
    // X5: a BRF is braille already formatted: shown and downloaded exactly as it is, whatever the settings (Advanced editor reflows it)
    if (doc.sourceBrf) {
      showBraille(doc.sourceBrf, [], null, s);
      const L = doc.brfLayout || {};
      el.resultMeta.textContent += ' · ' + t('quick.brf_as_is', { cells: L.cells || '?', lines: L.lines || '?' });
      return;
    }
    const opts = await buildOpts(s);
    const brf = await formatDocumentAsync(docForBraille(doc), opts);
    if (gen !== transcribeGen || doc !== currentDoc || selectionPending) return;   // a newer run (or file) has taken over
    showBraille(brf, opts.warnings, opts, s);
  } catch (e) {
    if (gen !== transcribeGen) return;
    // Never leave a stale, downloadable BRF that contradicts the current settings/preview.
    lastBrf = null; lastOpts = null; el.result.hidden = true; el.downloadBtn.disabled = true;
    setStatus(t('quick.transcription_failed', { message: e.message }), 'err');
    console.error(e);
  }
}
// Test hook (tests/test-mode-switch.mjs): the braille this page would make for the document now, formatted here with the saved settings.
window.__quickFreshBrf = async () => formatDocument(docForBraille(currentDoc), await buildOpts());
window.__quickBrf = () => lastBrf;                  // tests (tests/test-quickmode-responsive.mjs): the braille shown now
// Does the document have any maths? Only then does the maths engine's arrival need the braille to be made again.
const documentHasMaths = (doc) => { try { return /"type":"(?:math|equation)"|"(?:mathml|latex)":/.test(JSON.stringify(doc, (k, v) => (k === 'resources' ? undefined : v))); } catch { return true; } };

// ---- unified emboss / print & direct spool ----
async function handleEmbossPrint(spooler) {
  if (selectionPending) { setStatus(STILL_READING()); return; }
  if (!lastBrf) return;
  const s = loadSettings();
  const conn = s.connectionType || 'serial';
  try {
    const modeLabel = t(conn === 'ble' ? 'quick.conn_bluetooth' : (conn === 'hid' ? 'quick.conn_hid' : (conn === 'network' ? 'quick.conn_network' : 'quick.conn_serial')));
    setStatus(t('quick.embosser_connecting', { mode: modeLabel }));
    const opts = {
      connectionType: conn,
      embosser: s.embosser || 'generic',
      duplex: s.embosserDuplex || 'double',
      width: Number(s.cells) || 38,
      depth: Number(s.lines) || 25,
      baudRate: Number(s.baudRate) || 9600,
      networkHost: s.networkHost || '192.168.1.150',
      networkPort: Number(s.networkPort) || 9100,
      onStatus: (msg) => setStatus(msg, 'ok'),
    };
    // S3c (audit 15 Oct #22): serial, HID and Bluetooth go through the same choose-then-send path as the editor's Emboss button
    // (the browser's device chooser first, inside this click), with a plain message when the browser cannot do it.
    let res;
    if (conn === 'network') {
      res = await spooler.spoolToEmbosser(lastBrf, opts);
    } else {
      const choice = await spooler.chooseEmbosserTarget(conn, opts);
      if (!choice.ok) { setStatus(choice.method === 'cancelled' ? t('quick.nothing_sent', { message: choice.message }) : choice.message); return; }
      res = await spooler.sendToEmbosserTarget(lastBrf, choice, opts);
    }
    if (res.success) {
      setStatus(res.message, 'ok');
    } else if (res.method === 'cancelled') {
      setStatus(t('quick.embosser_cancelled'));
    } else if (res.message) {
      setStatus(res.message);
    }
  } catch (err) {
    console.warn('Direct embosser error:', err);
    setStatus(t('quick.embosser_error', { message: err.message }));
  }
}

// "Send to embosser" is an item of the Export menu now (it was a button beside Read and Download, and another in the drop zone); it is shown only
// once the hardware controls are revealed (Ctrl/Cmd+Shift+\), and never in a beta build that has not been unlocked.
onHardware(({ spooler }) => $('downloadEmbossItem')?.addEventListener('click', () => { closeDownloadMenu(true); handleEmbossPrint(spooler); }));   // hardware only (R34)

// registryName (the eBraille Braille Codes Registry value of a braille code) now lives in web/braille-table.mjs, shared with the editor (S3b #17).

// ---- unified download BRF / PEF / eBraille popup menu ----
// THE SAME OPEN, CLOSE AND KEYBOARD BEHAVIOUR AS TRANSLATE'S EXPORT MENU (feedback 10 Oct, item 6; Paul: "I am happy with Translate's").
// The button opens and closes it; opening puts the focus on the first item; Down and Up move between the items and wrap; Escape closes it
// and puts the focus back on the button; Tab closes it and carries on along the page; a click anywhere else closes it and leaves the
// focus where the click put it; choosing an item closes it and puts the focus back on the button. Before, an item that had been chosen,
// or Escape, hid the menu with the focus still on an item that had just disappeared, so a keyboard user landed on nothing, and the arrow
// keys did nothing in it. Translate also speaks each step through its own voice; Emboss has none, and a screen reader announces
// aria-expanded and the focus move for itself.
const downloadMenu = $('downloadMenu');
const downloadBtn = $('downloadBtn');
// The items on offer. The PEF item is hidden (Paul, 25 Sep), and focus() on a hidden item does nothing, so the arrow keys must skip it.
const downloadItems = () => [...(downloadMenu ? downloadMenu.querySelectorAll('[role=menuitem]') : [])].filter((b) => !b.hidden && b.getClientRects().length > 0);   // not the PEF item (hidden) nor Send to embosser until the hardware controls are revealed

function closeDownloadMenu(focusButton) {
  if (!downloadMenu || downloadMenu.hidden) return;
  downloadMenu.hidden = true;
  downloadBtn?.setAttribute('aria-expanded', 'false');
  if (focusButton) downloadBtn?.focus();
}
function openDownloadMenu() {
  downloadMenu.hidden = false;
  downloadBtn.setAttribute('aria-expanded', 'true');
  downloadItems()[0]?.focus({ preventScroll: true });
}
downloadBtn?.addEventListener('click', () => {
  if (!downloadMenu) return;
  if (downloadMenu.hidden) openDownloadMenu(); else closeDownloadMenu(true);
});
// On the whole wrapper, not only the menu, so Escape also closes it when the focus is on the button (Translate's listens on the menu).
$('downloadMenuWrap')?.addEventListener('keydown', (e) => {
  if (!downloadMenu || downloadMenu.hidden) return;
  const items = downloadItems();
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); closeDownloadMenu(true); }
  else if (!items.length) return;
  else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i <= 0 ? items.length : i) - 1].focus(); }
  else if (e.key === 'Tab' && downloadMenu.contains(e.target)) closeDownloadMenu(false);
});

// Fable review #5: a small badge in the result bar (mirrors resultMeta, no persistent document
// here to jump within — Quick Mode is a one-shot convert-and-download) plus a short notice
// shown once before a BRF/PEF/eBraille download whenever the last transcribe() produced any
// transcription warnings ("Emboss had to skip or change N things — see details").
let quickWarnDismissTimer = null;
function updateQuickWarningsUI() {
  const badge = $('quickWarnBadge');
  if (!badge) return;
  const n = lastWarnings.length;
  if (!n) { badge.hidden = true; return; }
  badge.hidden = false;
  const label = n === 1 ? (t('app.warnings.badge_one') || '1 transcription warning') : (t('app.warnings.badge_other', { count: n }) || `${n} transcription warnings`);
  badge.textContent = label;
  const title = t('app.warnings.badge_title', { count: n }) || `Emboss had to skip or change ${n} thing(s) while brailling this document.`;
  badge.title = title;
  badge.setAttribute('aria-label', title);
}
function maybeShowExportWarningNotice() {
  if (!lastWarnings.length) return;
  const notice = $('exportWarnNotice'), textEl = $('exportWarnNoticeText');
  if (!notice || !textEl) return;
  const msg = t('app.warnings.export_notice', { count: lastWarnings.length }) || `Emboss had to skip or change ${lastWarnings.length} thing(s) — see details`;
  textEl.textContent = msg;
  notice.hidden = false;
  setStatus(msg, 'warn');
  if (quickWarnDismissTimer) clearTimeout(quickWarnDismissTimer);
  quickWarnDismissTimer = setTimeout(() => { notice.hidden = true; }, 12000);
}
$('exportWarnNoticeDismiss')?.addEventListener('click', () => {
  $('exportWarnNotice').hidden = true;
  if (quickWarnDismissTimer) clearTimeout(quickWarnDismissTimer);
});

async function triggerQuickDownload(format = 'brf') {
  closeDownloadMenu(true);
  if (selectionPending) { setStatus(STILL_READING()); return; }
  if (lastBrf == null) return;
  maybeShowExportWarningNotice();
  const s = loadSettings();
  // PEF and eBraille are made again from the document, with the options the braille was made with: braille that came with the document
  // from the editor has none yet (nothing was formatted here), so they are made now (the .brf is the braille shown, as it is).
  if (format !== 'brf' && !lastOpts) { try { await ensureOpts(); } catch (e) { setStatus(t('quick.export_prepare_failed', { message: e.message }), 'err'); return; } }
  const opts = {
    ...(lastOpts || {}),
    mode: s.mode, width: Number(s.cells) || 38, depth: Number(s.lines) || 25,
    volumePages: Number(s.volumePages) || 0, includeCovers: !!s.includeCovers,
    duplex: s.embosserDuplex,
  };
  let content = lastBrf;
  let mimeType = 'application/octet-stream';
  let ext = '.brf';
  let ebrlWarnings = [];

  if (format === 'pef') {
    content = exportToPef(docForBraille(currentDoc) || { title: currentName, blocks: [] }, opts);
    mimeType = 'application/x-pef+xml';
    ext = '.pef';
  } else if (format === 'ebrl' || format === 'ebrf') {
    // The document's own language, author, identifier and publisher come first; the code's language next; the browser's is the last fallback (B1).
    content = exportToEbraille(docForBraille(currentDoc) || { title: currentName, blocks: [] }, { ...opts, language: (navigator.language || 'en') });
    mimeType = 'application/epub+zip';
    ext = '.ebrl';
    ebrlWarnings = content.warnings || [];
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = currentName + ext;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  // S3b #20 (Paul C1): table cells or labels that could not be brailled stand as transcriber's notes in the eBraille; say so, not just "Exported".
  if (ebrlWarnings.length) setStatus(ebrailleWarningText(ebrlWarnings, `${currentName}${ext}`), 'warn');
  else setStatus(t('quick.exported', { name: `${currentName}${ext}` }), 'ok');
}

$('downloadBrfItem')?.addEventListener('click', () => triggerQuickDownload('brf'));
$('downloadPefItem')?.addEventListener('click', () => triggerQuickDownload('pef'));
$('downloadEbrlItem')?.addEventListener('click', () => triggerQuickDownload('ebrl'));

// CAPTURING, as Translate's is: a handler further down that stopped a click from bubbling would otherwise leave the menu open behind
// whatever that click opened.
document.addEventListener('click', (e) => {
  if (!e.target.closest('#downloadMenuWrap')) closeDownloadMenu(false);
}, true);

// ---- toolbar arrow keys (as Translate's toolbar; feedback 10 Oct, item 6) ----
// The header and the Read / Emboss / Download group are role="toolbar", and Left, Right, Home and End move between their buttons as an
// EXTRA way round: Tab still reaches each one on its own (no roving tabindex), so nothing became harder to reach.
// Screen readers are left alone, as in Translate: a screen reader's browse-mode arrow keys never reach the page, so this only runs when the
// browser itself delivers the key to one of these buttons.
// Two differences from Translate's, both for safety. A key held with Alt, Ctrl, Cmd or Shift is left to the browser (Alt+Left and Cmd+Left
// are Back, and Shift+Arrow is not a move between buttons). And in a right-to-left language the arrows follow the screen, so Left goes to
// the next button in the document, which sits on the left there.
// A LIVE QUERY on every key, as Translate's is: Emboss and Download can be hidden or revealed (Ctrl/Cmd+Shift+\), and a cached list would go stale.
function wireToolbar(toolbar, selector) {
  if (!toolbar) return;
  const buttons = () => [...toolbar.querySelectorAll(selector)].filter((b) => b.offsetParent !== null && !b.disabled);
  toolbar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const items = buttons();
    const from = items.indexOf(document.activeElement);
    if (from === -1) return;    // focus is on something else inside the toolbar, such as an open menu's items
    e.preventDefault();
    const rtl = getComputedStyle(toolbar).direction === 'rtl';
    const step = (e.key === 'ArrowRight') === !rtl ? 1 : -1;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (from + step + items.length) % items.length;
    items[to].focus();
  });
}
wireToolbar($('headRight'), '#advancedBtn, #downloadBtn, #helpBtn, #settingsBtn');

// ---- Hardware controls (only where a test switches them on) ----
try { localStorage.removeItem('emboss_expert_hardware'); } catch {}   // the old, never-persisted key
// One Emboss (Paul, 4 Nov 2026, section P): no beta lock. Writing to devices is put aside (P-HW): the hardware controls are available only where a test switches
// them on (hardwareEnabled, settings.mjs); the saved expertHardware then shows them. Ctrl/Cmd+Shift+\ no longer toggles this (it is the graphics switch, below).
document.body.classList.toggle('expert-hardware', hardwareEnabled() && loadSettings().expertHardware === true);
// Settings shown only to transcribers (Paul, 7 Oct 2026: paragraph style and quotation marks): Transcriber tools is switched on in Settings > User Interface
// (either page) and shared through the saved settings.
document.body.classList.toggle('transcriber-tools', loadSettings().transcriberTools === true);

// ---- The graphics switch (Paul, 11 Nov 2026, D-R1 / R20) ----
// One tick box (Settings > User Interface > Tactile graphics, settings.graphics), off at first, also toggled by Ctrl/Cmd+Shift+\. Quick Mode has no graphics of its own,
// but the setting is shared with the editor, so the key and the tick box work here too, and say what they did on screen and (the status line is a live region) to a screen reader.
document.body.classList.toggle('graphics-on', graphicsOn(loadSettings()));
window.addEventListener('keydown', (e) => {
  if (!isGraphicsKey(e)) return;
  e.preventDefault();
  const on = !graphicsOn(loadSettings());
  setGraphics(on);
  settingsUi?.apply?.();   // an open Settings shows the box as it now is
  setStatus(t(on ? 'app.settings.graphics_on' : 'app.settings.graphics_off'), 'ok');
});
