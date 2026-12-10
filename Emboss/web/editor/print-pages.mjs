// "Print title page..." (K29 Stage 1d) and "Print graphic pages..." (R23), moved out of editor.mjs unchanged (R33 step 1, Paul's decision D-R7, 13 Nov 2026).
// Both build a page of HTML with a pure module (format/titlepage-print.mjs, format/graphic-pages.mjs) and open it in a window to print; this is the one place that does.
// createPrintPages() is called once, where this code used to sit in editor.mjs (so its two update listeners register in the same order as before). It is handed:
//   editor, $getRoot, $isTitlePageNode, $isGraphicNode      the Lexical editor and the node tests (the nodes themselves stay in editor.mjs)
//   buildModel, mergeListItemBlocks                          the editor's own model builders (function declarations, hoisted)
//   waitForCurrentOutput, refuseOutput                       the braille render's "current output" helpers
//   getSettings, getLastModel, getLastTrace                  the CURRENT values of `settings`, `lastModel`, `lastTrace` (editor.mjs reassigns them, so they are getters)
//   t, tOr, announce                                         text and screen-reader helpers
// It returns what editor.mjs still calls: tpFullDocForPrint (the File menu's own title-page print), updateSwellPagesMenuItem, openPrintTitlePage, openPrintSwellPages.
import { titlePagePrintHtml } from '/format/titlepage-print.mjs';
import { graphicPagesHtml, graphicPagesTargetOf, menuLabelDefault } from '/format/graphic-pages.mjs';
import { isLibraryGraphic, readLibraryGraphic, paperProfileOf } from '/format/tactile-library.mjs';
import { loadLibraryRecord, loadLibraryPaper } from '/web/tactile-library-store.mjs';
import { formatVolumes } from '/format/document.mjs';
import { brfToUnicodeBraille } from '/engine/brf-ascii.mjs';
import { graphicsOn } from '/web/settings.mjs';
import { braillePrintHtml } from '/format/braille-print.mjs';   // X6: Export > Print braille
import { flatCellTexts, interlineRowTexts } from '/web/editor/cell-text.mjs';

const $id = (id) => document.getElementById(id);

export function createPrintPages({ editor, $getRoot, $isTitlePageNode, $isGraphicNode, buildModel, mergeListItemBlocks, waitForCurrentOutput, refuseOutput, getSettings, getLastModel, getLastTrace, t, tOr, announce }) {
  // ---- K29 Stage 1d: "Print title page…" (design §4/§5 row "1d Print copy"; addendum 2.3.1/2.3.6e; KD's
  // round-2 answer 5d, questions-register.md). format/titlepage-print.mjs builds the HTML (pure, unit-
  // tested by tests/titlepage_print_copy.test.mjs); this is the one place that opens a window and prints it.
  function tpFullDocForPrint() {
    let currentDocModel = null;
    editor.getEditorState().read(() => { currentDocModel = mergeListItemBlocks(buildModel()); });
    return currentDocModel || getLastModel() || { title: null, blocks: [] };
  }
  // Runs on every update, so it only looks for a Title Page node rather than building the document model.
  function printTitlePageAvailable() { return editor.getEditorState().read(() => $getRoot().getChildren().some((n) => $isTitlePageNode(n))); }
  function updatePrintTitlepageMenuItem() {
    const item = $id('printTitlepageItem'), div = $id('printTitlepageDivider');
    const show = printTitlePageAvailable();
    if (item) item.hidden = !show;
    if (div) div.hidden = !show;
  }
  editor.registerUpdateListener(() => updatePrintTitlepageMenuItem());
  function openPrintTitlePage() {
    const doc = tpFullDocForPrint();
    if (!(doc.blocks || []).some((b) => b && b.type === 'titlepage')) { announce(t('app.titlepage_print.unavailable') || 'There is no Title Page to print. Insert one first.'); return; }
    const html = titlePagePrintHtml(doc, { mode: getSettings().mode, exhaustiveSymbols: doc.exhaustiveSymbols });
    const win = window.open('', '_blank');
    if (!win) { announce(t('app.titlepage_print.blocked') || 'Pop-up blocked: allow pop-ups for this page to print the Title Page.'); return; }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
    announce(t('app.titlepage_print.opened') || 'Print copy opened in a new window.');
  }
  window.openPrintTitlePage = openPrintTitlePage;   // Playwright test hook (test-titlepage-editor.mjs)

  // ---- R23 stage 1: "Print graphic pages for swell paper…" (fable-review-11nov.md; Paul's decision D-R6, 11 Nov 2026). For a document made for swell
  // paper ("Paper, with the graphics on swell paper") the BRF leaves a numbered blank braille page after each tactile graphic's title, note and key
  // (document.mjs, graphicPages: 'separate'); this makes the sheet that goes there: format/graphic-pages.mjs builds the HTML (pure, tested by
  // tests/swell_graphic_pages.test.mjs), this is the one place that opens a window and prints it, as "Print title page" does.
  function swellGraphicNodeAvailable() {
    return editor.getEditorState().read(() => $getRoot().getChildren().some((n) => $isGraphicNode(n)));
  }
  function swellPagesAvailable() {
    return !!graphicPagesTargetOf(getSettings()) && graphicsOn(getSettings()) && swellGraphicNodeAvailable();   // R23 stage 2: swell paper, ViewPlus, APH and Index (not Romeo/Juliet, no printed-page route found)
  }
  const GP_UNAVAILABLE = 'There are no graphic pages to print. Choose "Paper, with the graphics on swell paper" or "Paper, with embossed graphics" (ViewPlus, APH or Index) in Settings and add a tactile graphic.';
  function updateSwellPagesMenuItem() {
    const item = $id('printSwellPagesItem'), div = $id('printSwellPagesDivider');
    const show = swellPagesAvailable();
    if (show && item) {   // the label names this document's target
      const tg = graphicPagesTargetOf(getSettings());
      const lbl = item.querySelector('.menu-item-lbl'), hint = item.querySelector('.menu-item-hint');
      if (lbl) lbl.textContent = tOr('app.graphic_pages.menu_item_' + tg, menuLabelDefault(tg));
      // F12-4 (Paul, 10 Dec 2026): the sentence under the item is the item's tooltip; only the caution stays under it.
      item.title = tOr('app.graphic_pages.menu_hint_' + tg, tOr('app.swell_pages.menu_hint', ''));
      if (hint) { hint.textContent = tg === 'swell' ? '' : tOr('app.graphic_pages.untested_note', 'Not yet tested on a real embosser.'); hint.hidden = tg === 'swell'; }   // R23c (Paul, 13 Nov 2026): shipped, marked as not yet tested on a real embosser; swell paper is not in doubt
      item.dataset.target = tg;
    }
    if (item) item.hidden = !show;
    if (div) div.hidden = !show;
  }
  editor.registerUpdateListener(() => updateSwellPagesMenuItem());
  async function openPrintSwellPages() {
    if (!swellPagesAvailable()) { announce(tOr('app.swell_pages.unavailable', GP_UNAVAILABLE)); return; }
    // The window is opened now, inside the click, so a browser does not take it for a pop-up; the pages are written into it once the braille is current.
    const win = window.open('', '_blank');
    if (!win) { announce(tOr('app.swell_pages.blocked', 'Pop-up blocked: allow pop-ups for this page to print the graphic pages.')); return; }
    const res = await waitForCurrentOutput();
    if (!res.out) { try { win.close(); } catch {} refuseOutput('download', res); return; }
    const { model, opts } = res.out;
    let trace = getLastTrace() || {};
    // Cleanup batch item 4: with volumes, each volume's pages are numbered again from 1, so the numbers (and the volume each page is in) come from the volume split.
    const maxVol = Math.max(0, Number(getSettings().volumePages) || 0);
    if (maxVol > 0) {
      try { const vt = {}; formatVolumes(model, { ...opts, suppressHeader: false, volumePages: maxVol, trace: vt }); if (Array.isArray(vt.graphicPages)) trace = { ...trace, graphicPages: vt.graphicPages }; } catch (e) { console.error('volume page numbers', e); }
    }
    const toUni = (text) => { try { return brfToUnicodeBraille(String(opts.translate(String(text || '').trim()) || '').replace(/[\r\n]+/g, ' ').trim()); } catch { return ''; } };
    const graphics = (trace.graphicPages || []).map((g) => {
      const b = model.blocks[g.blockIndex] || {};
      const title = String(b.title || '').trim();
      return { svg: b.svg, title, titleBraille: title ? toUni(title) : '', pageNumber: g.page, volume: g.volume, of: g.of };
    }).filter((g) => g.svg);
    if (!graphics.length) { try { win.close(); } catch {} announce(tOr('app.swell_pages.unavailable', GP_UNAVAILABLE)); return; }
    const docTitle = String(model.title || '').trim();
    const runningHead = opts.suppressHeader || opts.titleInBraille === false || !docTitle ? '' : toUni(docTitle);   // BANA 5.11: the book's title, when the document has one and page headings are on
    const target = graphicPagesTargetOf(getSettings()) || 'swell';
    // R27: a graphic from the tactile library is printed from the drawing its maker made for this paper. The document keeps the swell drawing;
    // for an Index or a ViewPlus/APH embosser that meaning's own drawing is fetched from the library here (checked against its recorded hash).
    // If it cannot be fetched the page says so in words and shows the swell drawing (format/graphic-pages.mjs, profileMissing).
    const profile = paperProfileOf(target);
    if (profile !== 'swell') {
      await Promise.all(graphics.filter((g) => isLibraryGraphic(g.svg)).map(async (g) => {
        try { const lib = readLibraryGraphic(g.svg); if (lib) g.printSvg = await loadLibraryPaper(await loadLibraryRecord(lib.id), profile); } catch (e) { console.warn('tactile library drawing for print:', e); }
      }));
    }
    const texts = {};
    for (const k of ['docTitle', 'print100', 'sheetSize', 'pageHeading', 'pageHeadingNoTitle', 'braillePage', 'scaledDown', 'originalSize', 'profileMissing']) {
      const own = k === 'docTitle' || k === 'print100' ? t('app.graphic_pages.' + target + '_' + k) : '';   // the words that differ by target
      if (own && own !== 'app.graphic_pages.' + target + '_' + k) { texts[k] = own; continue; }
      if (target !== 'swell' && (k === 'docTitle' || k === 'print100')) continue;                        // the module's own English for that target
      const v = t('app.swell_pages.' + k); if (v && v !== 'app.swell_pages.' + k) texts[k] = v;
    }
    const html = graphicPagesHtml(graphics, { target, cells: opts.width, lines: opts.depth, mode: opts.mode === 'bana' ? 'bana' : 'ukaaf', runningHead, lang: document.documentElement.lang || 'en', texts });
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
    announce(tOr('app.graphic_pages.opened_' + target, tOr('app.swell_pages.opened', 'The graphic pages are open in a new window. Print them at 100%.')));
  }
  window.openPrintSwellPages = openPrintSwellPages;   // Playwright test hook (test-swell-pages.mjs)

  // ---- X6 (Paul, 5 Dec 2026): Export > Print braille. The dialog asks whether to print the print above each braille line (it starts as the braille
  // pane's tick box is); Print opens the window inside the click (so it is not taken for a pop-up) and writes the pages once the braille is current.
  function openPrintBrailleDialog(opener) {
    const dlg = $id('printBrailleDialog');
    if (!dlg || dlg.open) return;
    const box = $id('printBrailleInterline');
    box.checked = !!getSettings().interline;
    const back = opener || document.activeElement;
    const form = $id('printBrailleForm');
    const onSubmit = (e) => { e.preventDefault(); const interline = box.checked; dlg.close(); printBraille(interline); };
    const onCancel = () => dlg.close();
    const onClose = () => {
      form.removeEventListener('submit', onSubmit); $id('printBrailleCancel').removeEventListener('click', onCancel); dlg.removeEventListener('close', onClose);
      try { (back && back.isConnected && back !== document.body ? back : $id('editor'))?.focus(); } catch { /* the page is going away */ }
    };
    form.addEventListener('submit', onSubmit);
    $id('printBrailleCancel').addEventListener('click', onCancel);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
    box.focus();
  }
  async function printBraille(interline) {
    const win = window.open('', '_blank');
    if (!win) { announce(tOr('app.print_braille.blocked', 'Pop-up blocked: allow pop-ups for this page to print the braille.')); return; }
    const res = await waitForCurrentOutput();
    if (!res.out) { try { win.close(); } catch {} refuseOutput('download', res); return; }
    const { brf, model } = res.out;
    const lineCount = String(brf || '').split('\f').reduce((n, p) => { const l = p.split(/\r\n|\n/); if (l.length && l[l.length - 1] === '') l.pop(); return n + l.length; }, 0);
    const lineTexts = interline ? interlineRowTexts(getLastTrace() || {}, flatCellTexts(model || {}), lineCount) : null;
    const html = braillePrintHtml({ brf, title: (model && model.title) || '', lineTexts, interline, lang: document.documentElement.lang || 'en', labels: { page: tOr('app.print_braille.page_label', 'Braille page {n} of {total}') } });
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
    announce(tOr('app.print_braille.opened', 'The braille is ready to print in a new window.'));
  }
  window.__printBrailleHtml = async (interline) => {   // tests: the page Print braille would print
    const res = await waitForCurrentOutput();
    if (!res.out) return null;
    const { brf, model } = res.out;
    const lineCount = String(brf || '').split('\f').reduce((n, p) => { const l = p.split(/\r\n|\n/); if (l.length && l[l.length - 1] === '') l.pop(); return n + l.length; }, 0);
    return braillePrintHtml({ brf, title: (model && model.title) || '', lineTexts: interline ? interlineRowTexts(getLastTrace() || {}, flatCellTexts(model || {}), lineCount) : null, interline });
  };
  return { tpFullDocForPrint, updateSwellPagesMenuItem, openPrintTitlePage, openPrintSwellPages, openPrintBrailleDialog };
}
