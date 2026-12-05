// ---- X4 (Paul, 1 Nov 2026: "Go to a braille or print page"; for large books - Collections, Grade 7: 2,429 braille pages) ----
// Ctrl/⌘+G asks for a page: a braille page ("12"), a print page ("p 45", "p xii") or a volume ("v 2"). The braille pane moves to the top of
// that braille page and the cursor goes to the start of the print there (the first block brailled on the page, or the text after the print
// page's change), so the two panes agree. The answer is said aloud. For everyone (it changes nothing in the document).
// What editor.mjs hands in: editor, $getNodeByKey, askText, announce, t, editorEl, brailleEl, and getters for the last render's trace (row ->
// block), its page starts (the first row of each braille page) and model, and the volume size.
export function createGoToPage({ editor, $getNodeByKey, askText, announce, t, editorEl, brailleEl, getTrace, getPageStarts, getModel, getVolumePages }) {
  // "12" | "b12" -> braille 12; "p45" | "print 45" | "p xii" -> print "45"/"xii"; "v2" | "vol 2" | "volume 2" -> volume 2
  function parse(text) {
    const s = String(text || '').trim();
    let m;
    if ((m = /^(?:v|vol|volume)\.?\s*(\d+)$/i.exec(s))) return { kind: 'volume', n: Number(m[1]) };
    if ((m = /^(?:p|print)\.?\s*(\S+)$/i.exec(s))) return { kind: 'print', page: m[1] };
    if ((m = /^(?:b|braille)?\.?\s*(\d+)$/i.exec(s))) return { kind: 'braille', n: Number(m[1]) };
    return null;
  }
  const rowsBlock = () => (getTrace()?.rows) || [];
  // the cursor to the start of block `b` (a model block index), the print scrolled to it
  function caretToBlock(b) {
    const el = b != null ? editorEl.querySelector(`[data-block-idx="${b}"]`) : null;
    if (!el) return false;
    const keyProp = `__lexicalKey_${editor.getKey()}`;
    let dom = el, key = null;
    while (dom && dom !== editorEl && key == null) { if (dom[keyProp] != null) key = dom[keyProp]; else dom = dom.firstElementChild; }
    if (key == null) return false;
    editor.update(() => { const n = $getNodeByKey(key); if (n && typeof n.selectStart === 'function') n.selectStart(); });
    editor.focus();
    el.scrollIntoView({ block: 'center' });
    return true;
  }
  function scrollBrailleToRow(row) {
    const vb = brailleEl && brailleEl._virtualBraille;
    if (vb && vb.isVirtualized && vb.isVirtualized()) vb.scrollToRow(row, 0);
    else brailleEl?.querySelector(`.brl-row[data-row="${row}"]`)?.scrollIntoView({ block: 'start' });
  }
  // the first block brailled at or after `row` (a page may start with its running head, which belongs to no block)
  function blockFromRow(row) {
    const rows = rowsBlock();
    for (let r = Math.max(0, row); r < rows.length; r++) if (rows[r] != null && rows[r] >= 0) return rows[r];
    return null;
  }
  function goBraille(n) {
    const starts = getPageStarts() || [];
    if (!starts.length) return t('app.goto.no_braille');
    if (!(n >= 1 && n <= starts.length)) return t('app.goto.braille_out_of_range', { n, total: starts.length });
    const row = starts[n - 1];
    caretToBlock(blockFromRow(row));
    // after the cursor: moving it makes the braille follow its paragraph (block-linking), which may start on the page before
    scrollBrailleToRow(row);
    setTimeout(() => scrollBrailleToRow(row), 400);
    return t('app.goto.at_braille', { n, total: starts.length });
  }
  function goPrint(page) {
    const blocks = getModel()?.blocks || [];
    const want = String(page).trim().toLowerCase();
    const i = blocks.findIndex((b) => b && b.type === 'pagenum' && String(b.page ?? b.text ?? '').trim().toLowerCase() === want);
    if (i < 0) return t('app.goto.print_not_found', { page });
    const rows = rowsBlock();
    let row = rows.indexOf(i);
    for (let k = i + 1; row < 0 && k < blocks.length; k++) row = rows.indexOf(k);
    const starts = getPageStarts() || [];
    let bPage = 0; while (bPage + 1 < starts.length && starts[bPage + 1] <= row) bPage++;
    if (!caretToBlock(i + 1)) caretToBlock(i);
    if (row >= 0) { scrollBrailleToRow(row); setTimeout(() => scrollBrailleToRow(row), 400); }
    return row >= 0 ? t('app.goto.at_print', { page, n: bPage + 1 }) : t('app.goto.at_print_only', { page });
  }
  function go(text) {
    const q = parse(text);
    if (!q) return t('app.goto.not_understood', { text });
    if (q.kind === 'braille') return goBraille(q.n);
    if (q.kind === 'print') return goPrint(q.page);
    const per = Number(getVolumePages()) || 0;
    if (!(per > 0)) return t('app.goto.no_volumes');
    const total = Math.ceil(((getPageStarts() || []).length || 1) / per);
    if (!(q.n >= 1 && q.n <= total)) return t('app.goto.volume_out_of_range', { n: q.n, total });
    goBraille((q.n - 1) * per + 1);
    return t('app.goto.at_volume', { n: q.n, total, page: (q.n - 1) * per + 1 });
  }
  async function openGoTo() {
    const answer = await askText({ title: t('app.goto.title'), label: t('app.goto.label'), hint: t('app.goto.hint'), okLabel: t('app.goto.ok') });
    if (answer == null || !String(answer).trim()) { editor.focus(); return; }
    announce(go(answer));
  }
  return { openGoTo, goToPage: go, parsePageQuery: parse };
}
