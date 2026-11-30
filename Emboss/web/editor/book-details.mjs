// The Book details… dialog (K29 Stage 1a: the document's Title Page facts), moved out of editor.mjs unchanged (R33 step 12,
// docs/editor-split-plan.md section 16; Paul's decision D-R7, 28 Nov 2026). createBookDetails is called once, where this code used to sit in editor.mjs, so
// the dialog's buttons, form and country listeners register in the same order as before.
// What editor.mjs hands to createBookDetails() (everything else in editor.mjs the moved code touches; all are defined before the call):
//   tOr, announce, transcriberToolsOn      text and screen-reader helpers, and the Transcriber-tools test (a hoisted function)
//   clearTranslationCache, scheduleRender  the translation-cache reset and the debounced render (a hoisted function and a const)
// `settings` and `loadedDocInfo` and their setters come from editor-state.mjs (live bindings); the module never imports editor.mjs.
// It returns what editor.mjs still calls: tpCurrentModel and tpMode (the title-page card code), and openTitlepageDetailsDialog (insertTitlePage).
import { t } from '/web/i18n.mjs';
import { titlepageBookDetails, REPRODUCTION_NOTICES, ukAccessibleCopyStatement } from '/format/field-registry.mjs';
import { noteChange as noteAutosaveChange } from '/web/editor/autosave.mjs';
import { settings, loadedDocInfo, replaceLoadedDocInfo, setContentChangedSinceClean, setDocInfoChangedSinceClean } from '/web/editor/editor-state.mjs';

const $id = (id) => document.getElementById(id);

export function createBookDetails({ tOr, announce, transcriberToolsOn, clearTranslationCache, scheduleRender }) {
  // ---- Book details… dialog (K29 Stage 1a): document-level Title Page facts ----------------------------------
  // design docs/transcriber-pages-customisation-design.md §4; fields described once in format/field-registry.mjs
  // (audience 'transcriber', save: bana-tp-* meta). A Transcriber tool: reached from the "Book details…" button in
  // Settings (class fmt-transcriber, hidden the same CSS way as the rest of the transcriber UI). Unlike the generic
  // "Braille formatting options" group, these fields have no registry `ui` (they are not the per-block dialog GROUPS
  // drive) so this markup and its wiring are hand-written, the same way the dialog looked before that generator
  // existed. Most fields ride on loadedDocInfo.options, like the doc-options group above; `title`, `authors` and
  // `publisher` are the document's own existing top-level fields (loadedDocInfo.title / .metadata.docauthors /
  // .metadata.publisher) — this is the first UI Emboss has had to edit them (design §3.1: they are NOT new bana-tp-*
  // fields, just read from / written to the fields that already exist).
  const TP_TEXT_KEYS = ['tpSeries', 'tpGradeLevel', 'tpSubtitle', 'tpEdition', 'tpTranslator', 'tpPublisherCity', 'tpPublisherUrl',
    'tpCopyright', 'tpReproductionNotice', 'tpPrintingHistory', 'tpYear', 'tpTranscriber', 'tpProofreader', 'tpTactileSpecialist',
    'tpAgency', 'tpAgencyLocation'];
  const TP_ENUM_KEYS = ['tpPublishedBy', 'tpCountry'];
  const TP_LIST_KEYS = ['tpEditors', 'tpIsbn'];
  const tpLines = (s) => String(s || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  function tpCurrentModel() {
    return { title: loadedDocInfo.title, metadata: loadedDocInfo.metadata, publisher: loadedDocInfo.options?.tpPublisher, ...(loadedDocInfo.options || {}) };
  }
  // UK-9: which titlePageTemplateSegments() variant the card should render — the SAME mode
  // format/document.mjs's traceTitlePage picks by (isBanaOpts: o.standard/o.mode === 'bana').
  function tpMode() { return settings.mode === 'bana' ? 'bana' : 'ukaaf'; }
  function tpUpdateReproductionWarning(country) {
    const w = $id('tpReproductionNoticeWarning');
    if (!w) return;
    w.textContent = country === 'US' ? t('app.titlepage_details.reproductionNotice_warning_us')
      : country === 'UK' ? t('app.titlepage_details.reproductionNotice_warning_uk') : '';
  }
  function applyTitlepageDetailsToUI() {
    const d = titlepageBookDetails(tpCurrentModel());
    const opts = loadedDocInfo.options || {};
    const set = (id, val) => { const el = $id(id); if (el) el.value = val == null ? '' : String(val); };
    set('tpTitle', d.title.value);
    for (const key of TP_TEXT_KEYS) set(key, opts[key] || '');
    set('tpAuthors', (d.authors.value || []).join('\n'));
    set('tpEditors', (opts.tpEditors || []).join('\n'));
    set('tpPublishedBy', opts.tpPublishedBy || '');
    set('tpPublisher', d.publisher.value);
    set('tpCopyright', d.copyright.value);
    const copyrightNote = $id('tpCopyrightComputed');
    if (copyrightNote) { copyrightNote.hidden = !d.copyright.computed; copyrightNote.textContent = d.copyright.computed ? t('app.titlepage_details.from_document') : ''; }
    const country = opts.tpCountry || '';
    set('tpCountry', country);
    let notice = opts.tpReproductionNotice || '';
    if (!notice && country === 'US') notice = REPRODUCTION_NOTICES.US;
    else if (!notice && country === 'UK') notice = ukAccessibleCopyStatement({ title: d.title.value, authors: d.authors.value });
    set('tpReproductionNotice', notice);
    tpUpdateReproductionWarning(country);
    set('tpIsbn', (d.isbn.value || []).join('\n'));
    const isbnNote = $id('tpIsbnComputed');
    if (isbnNote) { isbnNote.hidden = !d.isbn.computed; isbnNote.textContent = d.isbn.computed ? t('app.titlepage_details.isbn_from_source', { isbn: (d.isbn.value || [])[0] || '' }) : ''; }
    set('tpYear', opts.tpYear || String(new Date().getFullYear()));
    set('tpBrailleCode', d.brailleCode.value);
    const st = $id('titlepageDetailsStatus'); if (st) st.textContent = '';
  }
  function saveTitlepageDetailsFromUI() {
    const val = (id) => ($id(id)?.value || '').trim();
    const st = $id('titlepageDetailsStatus');
    const yr = val('tpYear');
    if (yr && !/^\d{4}$/.test(yr)) {
      if (st) st.textContent = t('app.titlepage_details.err_year');
      $id('tpYear')?.focus();
      return false;
    }
    const meta = { ...(loadedDocInfo.metadata || {}) };
    const authors = tpLines(val('tpAuthors'));
    if (authors.length) { meta.docauthors = authors; meta.docauthor = authors[0]; } else { delete meta.docauthors; delete meta.docauthor; }
    const publisher = val('tpPublisher');
    if (publisher) meta.publisher = publisher; else delete meta.publisher;
    const opts = { ...(loadedDocInfo.options || {}) };
    const setOpt = (key, v) => { if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) delete opts[key]; else opts[key] = v; };
    for (const key of TP_TEXT_KEYS) setOpt(key, val(key));
    for (const key of TP_ENUM_KEYS) setOpt(key, val(key) || null);
    for (const key of TP_LIST_KEYS) setOpt(key, tpLines(val(key)));
    replaceLoadedDocInfo({ ...loadedDocInfo, title: val('tpTitle') || null, metadata: meta, options: opts });
    setContentChangedSinceClean(true);
    setDocInfoChangedSinceClean(true);
    noteAutosaveChange();   // the title and book details are part of the backup too (A89 step 3)
    clearTranslationCache();
    scheduleRender();
    if (st) st.textContent = '';
    return true;
  }
  function openTitlepageDetailsDialog() {
    if (!transcriberToolsOn()) { announce(tOr('app.braille_fmt.transcriber_only', 'The formatting options for this block are transcriber tools. Turn on Transcriber tools in Settings to see them.')); return; }
    const dlg = $id('titlepageDetailsDialog');
    if (!dlg || dlg.open) return;
    applyTitlepageDetailsToUI();
    dlg.showModal();
    announce(t('app.titlepage_details.opened'));
    $id('tpTitle')?.focus();
  }
  function closeTitlepageDetailsDialog() { $id('titlepageDetailsDialog')?.close(); }
  (function initTitlepageDetailsDialog() {
    $id('btnTitlepageDetails')?.addEventListener('click', () => { $id('settingsDialog')?.close(); openTitlepageDetailsDialog(); });
    $id('titlepageDetailsClose')?.addEventListener('click', closeTitlepageDetailsDialog);
    $id('titlepageDetailsCancel')?.addEventListener('click', closeTitlepageDetailsDialog);
    $id('titlepageDetailsForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (saveTitlepageDetailsFromUI()) { announce(t('app.titlepage_details.saved')); closeTitlepageDetailsDialog(); }
    });
    $id('tpCountry')?.addEventListener('change', () => {
      const country = $id('tpCountry').value;
      tpUpdateReproductionWarning(country);
      const noticeEl = $id('tpReproductionNotice');
      if (noticeEl && !noticeEl.value.trim()) {
        if (country === 'US') noticeEl.value = REPRODUCTION_NOTICES.US;
        else if (country === 'UK') noticeEl.value = ukAccessibleCopyStatement({ title: $id('tpTitle')?.value || '', authors: tpLines($id('tpAuthors')?.value) });
      }
    });
    const dlg = $id('titlepageDetailsDialog');
    dlg?.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  })();
  return { tpCurrentModel, tpMode, openTitlepageDetailsDialog };
}
