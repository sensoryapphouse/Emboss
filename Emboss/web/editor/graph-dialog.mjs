// The Graph dialog (#graphDialog), moved out of editor.mjs unchanged (R33 step 1, Paul's decision D-R7, 13 Nov 2026).
// It touches the page only through its own element ids and the few helpers editor.mjs hands to createGraphDialog() below (no editor state of its own):
//   t, tOr, announce                  the editor's text and screen-reader helpers
//   graphicsOn, getSettings           the graphics switch, read from the CURRENT settings (editor.mjs reassigns its `settings`, so it is passed as a getter)
//   targetFlags, graphicsTarget       the document's graphics target (is it a DotPad or a Monarch?)
//   graphPlotOptions, plotAndInsertGraph   the editor's own plot options and the insert into the document
//   plotTactileFunction, isPlottableEquation   format/math-plotter.mjs
// createGraphDialog is called once, where this code used to sit in editor.mjs, so nothing here runs earlier than before.
const $id = (id) => document.getElementById(id);

export function createGraphDialog({ t, tOr, announce, graphicsOn, getSettings, targetFlags, graphicsTarget, graphPlotOptions, plotAndInsertGraph, plotTactileFunction, isPlottableEquation }) {
  // ---- R26 (fable-review-11nov.md): the Graph dialog (#graphDialog) ----
  // The functions (one per line or separated by commas), the x and y ranges (blank = automatic), grid on or off, and a live preview of the graph as it will be
  // inserted (BANA Tactile Graphics 2022, 6.6, drawn by format/math-plotter.mjs). Opened from Insert > Graph of an equation, the /plot command and an equation's
  // Plot button (which fills in its equation). Insert puts the graph in (with its key when there are several lines); Cancel / Escape change nothing.
  const GRAPH_NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)$/;
  function readGraphForm() {
    const val = (id) => String($id(id)?.value ?? '').trim();
    const funcs = val('graphFunctions').split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
    const out = { funcs, extra: { showGrid: !!$id('graphGrid')?.checked }, error: '', focus: null };
    if (!funcs.length) { out.error = tOr('app.graph.err_none', 'Type at least one function of x, for example x^2 - 4.'); out.focus = 'graphFunctions'; return out; }
    const bad = funcs.filter((fn) => !isPlottableEquation(fn));
    if (bad.length) { out.error = t('app.graph.err_bad', { list: bad.join(', ') }); out.focus = 'graphFunctions'; return out; }
    for (const [axis, lo, hi] of [['x', 'graphXMin', 'graphXMax'], ['y', 'graphYMin', 'graphYMax']]) {
      const a = val(lo).replace(/\u2212/g, '-'), b = val(hi).replace(/\u2212/g, '-');
      if (!a && !b) continue;
      if (!a || !b) { out.error = t('app.graph.err_range_pair', { axis }); out.focus = a ? hi : lo; return out; }
      if (!GRAPH_NUMBER.test(a) || !GRAPH_NUMBER.test(b)) { out.error = t('app.graph.err_range_number', { axis }); out.focus = GRAPH_NUMBER.test(a) ? hi : lo; return out; }
      if (!(parseFloat(a) < parseFloat(b))) { out.error = t('app.graph.err_range_order', { axis }); out.focus = lo; return out; }
      out.extra[axis + 'Min'] = parseFloat(a); out.extra[axis + 'Max'] = parseFloat(b);
    }
    return out;
  }
  let graphDlgInit = false;
  let graphDlgCtx = null;   // { targetNodeKey, opener, inserted } while the dialog is open
  function updateGraphPreview() {
    const form = readGraphForm();
    const err = $id('graphError'), box = $id('graphPreview'), sum = $id('graphSummary');
    if (!err || !box || !sum) return form;
    err.textContent = form.error;
    for (const id of ['graphFunctions', 'graphXMin', 'graphXMax', 'graphYMin', 'graphYMax']) { const el = $id(id); if (el) el.removeAttribute('aria-invalid'); }
    if (form.error) {
      if (form.focus) $id(form.focus)?.setAttribute('aria-invalid', 'true');
      box.replaceChildren(); sum.textContent = tOr('app.graph.preview_empty', 'Type a function of x to see the graph.');
      return form;
    }
    try {
      const plot = plotTactileFunction(form.funcs.join(', '), graphPlotOptions(form.extra));
      const svg = new DOMParser().parseFromString(plot.svg, 'image/svg+xml').documentElement;
      svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
      box.replaceChildren(document.importNode(svg, true));
      const note = plot.notes && plot.notes.length ? ' ' + tOr('app.graph.note_prefix', 'Note for the transcriber:') + ' ' + plot.notes.join(' ') : '';
      sum.textContent = t('app.graph.summary', { title: plot.title, xmin: plot.xDomain[0], xmax: plot.xDomain[1], ymin: plot.yDomain[0], ymax: plot.yDomain[1] }) + note;
      form.plot = plot;
    } catch (e) {
      box.replaceChildren(); sum.textContent = '';
      err.textContent = t('app.graphic.plot_failed', { message: e && e.message ? e.message : String(e) });
      form.error = err.textContent;
    }
    return form;
  }
  function closeGraphDialog(insert) {
    const dlg = $id('graphDialog');
    if (!dlg || !dlg.open || !graphDlgCtx) return;
    graphDlgCtx.inserted = !!insert;
    dlg.close();
  }
  function initGraphDialog() {
    if (graphDlgInit) return;
    const dlg = $id('graphDialog');
    if (!dlg) return;
    graphDlgInit = true;
    let timer = null;
    const later = () => { clearTimeout(timer); timer = setTimeout(updateGraphPreview, 250); };
    for (const id of ['graphFunctions', 'graphXMin', 'graphXMax', 'graphYMin', 'graphYMax']) $id(id)?.addEventListener('input', later);
    $id('graphGrid')?.addEventListener('change', () => { clearTimeout(timer); updateGraphPreview(); });
    $id('graphCancel')?.addEventListener('click', () => closeGraphDialog(false));
    $id('graphForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      clearTimeout(timer);
      const form = updateGraphPreview();
      if (form.error) { $id(form.focus || 'graphFunctions')?.focus(); return; }   // stays open; the error is in #graphError, tied to the field with aria-invalid
      const ctx = graphDlgCtx;
      closeGraphDialog(true);
      plotAndInsertGraph(form.funcs.join(', '), ctx ? ctx.targetNodeKey : null, form.extra);
    });
    dlg.addEventListener('close', () => {
      clearTimeout(timer);
      const ctx = graphDlgCtx; graphDlgCtx = null;
      const back = ctx && !ctx.inserted && ctx.opener && ctx.opener.isConnected && ctx.opener.getClientRects().length ? ctx.opener : null;   // an inserted graph: the caret goes back to the document
      try { (back || $id('editor'))?.focus(); } catch { /* the page is going away */ }
    });
  }
  /** Opens the Graph dialog. `functions` fills the function box (the equation of a Plot button); `targetNodeKey` puts the graph after that block; `opener` gets the focus back on cancel. */
  function openGraphDialog({ functions = '', targetNodeKey = null, opener = null } = {}) {
    const dlg = $id('graphDialog');
    if (!dlg || dlg.open || !graphicsOn(getSettings())) return false;
    initGraphDialog();
    graphDlgCtx = { targetNodeKey, opener: opener || document.activeElement, inserted: false };
    $id('graphFunctions').value = functions && String(functions).trim() ? String(functions).trim() : 'x^2 - 4';
    for (const id of ['graphXMin', 'graphXMax', 'graphYMin', 'graphYMax']) $id(id).value = '';
    const display = targetFlags(graphicsTarget());
    $id('graphGrid').checked = !(display.isDotpad || display.isMonarch);   // the pin displays are drawn without a grid by default; paper has one (6.6.1.1)
    dlg.showModal();
    updateGraphPreview();
    const fn = $id('graphFunctions');
    fn.focus(); fn.select();
    announce(tOr('app.graph.title', 'Graph of an equation'));
    return true;
  }
  return { openGraphDialog };
}
