// The ARIA toolbar (roving Tab stop, arrow keys) and the responsive toolbar fit (full / tight / short / mini modes, the paragraph-style label cap),
// moved out of editor.mjs unchanged (R33 step 2, Paul's decision D-R7, 13 Nov 2026). Both work on the page's own elements (#toolbar, #editorHeader,
// #blockStyle, #styleBtnLabel); the only helper editor.mjs hands to createToolbarFit() is
//   refreshBlockStyleLabels   writes the style dropdown's option labels for a width mode (it reads BLOCK_STYLES, the registry that stays in editor.mjs)
// createToolbarFit is called once, where this code used to sit in editor.mjs. It returns initToolbar, which init() calls as before
// (initToolbar also starts initResponsiveTextToolbar, as before).
const $id = (id) => document.getElementById(id);

export function createToolbarFit({ refreshBlockStyleLabels }) {
  // ---- ARIA toolbar: roving tabindex + Left/Right navigation ----
  // WAI-ARIA toolbar pattern: exactly one control is in the Tab sequence (tabindex=0), the
  // rest are tabindex=-1; Left/Right move focus (wrapping), Home/End jump to the ends, and
  // the last-focused control stays the Tab stop so Shift+Tab/Tab returns to where you were.
  // Disabled or hidden controls (Undo at start-up, Six-key when off) are skipped and never
  // left as the Tab stop, otherwise the whole toolbar would be unreachable from the keyboard.
  function initToolbar() {
    const toolbar = $id('toolbar');
    if (!toolbar) { initResponsiveTextToolbar(); return; }
    // Every focusable control in the toolbar shares the single Tab stop (WAI-ARIA toolbar
    // pattern) — not only the [data-tb] formatting buttons, or the Insert/Table/Style
    // controls stay as eight separate stops between the header and the editor.
    const allItems = () => [...toolbar.querySelectorAll('button, select, input, [data-tb]')];
    // R16a (Paul, 13 Nov 2026): the layout-dependent half of "usable" (offsetParent / getComputedStyle) forces the browser to
    // lay out the whole page, and the observer below used to run it on every key (a toolbar button's class changes with every
    // key) - 31 ms a key in a maths book. So: `usableNow` (attributes only, no layout) is all the observer ever uses; the
    // layout half runs only (a) when a key moves along the toolbar, and (b) inside a ResizeObserver callback, where the layout
    // has already been done and reading it is free. A control that becomes hidden changes its size, so a ResizeObserver on the
    // toolbar and on the current Tab stop catches it.
    const usableNow = (el) => !el.disabled && !el.hidden && el.getAttribute('aria-hidden') !== 'true';
    const usable = (el) => usableNow(el) &&
      !(el.offsetParent === null && getComputedStyle(el).position !== 'fixed');
    const items = () => allItems().filter(usable);
    let current = null;                                  // the control that owns tabindex=0
    let resizeObs = null;
    const setCurrent = (el) => {
      if (resizeObs && current && current !== el) resizeObs.unobserve(current);
      current = el;
      if (resizeObs && el) resizeObs.observe(el);
      allItems().forEach((it) => { const v = it === el ? 0 : -1; if (it.tabIndex !== v) it.tabIndex = v; });
    };
    const ensureTabStop = (cheap = false) => {
      const list = cheap ? allItems().filter(usableNow) : items();
      if (!list.length) return;
      if (current && list.includes(current)) { if (!cheap) setCurrent(current); return; }
      setCurrent(list[0]);
    };
    if (typeof ResizeObserver !== 'undefined') {
      // In the next frame, not inside the callback (13 Nov 2026): ensureTabStop may move the Tab stop and so start observing another
      // button, and an element first observed during the observer's own delivery made WebKit report "ResizeObserver loop completed with
      // undelivered notifications" as a page error (Layout > Blocked paragraph; test-transcriber-toolbar).
      let tabStopFrame = 0;
      resizeObs = new ResizeObserver(() => {
        if (tabStopFrame) return;
        tabStopFrame = requestAnimationFrame(() => { tabStopFrame = 0; ensureTabStop(false); });
      });
      resizeObs.observe(toolbar);
    }
    ensureTabStop();
    // Focus by mouse or programmatically (e.g. the Insert button after a dialog) also
    // "remembers" that control as the Tab stop.
    toolbar.addEventListener('focusin', (e) => {
      const el = e.target.closest ? e.target.closest('button, select, input, [data-tb]') : null;
      if (el && toolbar.contains(el) && el !== current) setCurrent(el);
    });
    toolbar.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const k = e.key;
      if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
      const active = document.activeElement;
      const el = active && active.closest ? active.closest('button, select, input, [data-tb]') : null;
      if (!el || !toolbar.contains(el)) return;
      if (el.tagName === 'SELECT' && (k === 'ArrowLeft' || k === 'ArrowRight')) return;   // leave value cycling to the select
      const list = items();
      if (!list.length) return;
      const cur = Math.max(0, list.indexOf(el));
      let next;
      if (k === 'Home') next = 0;
      else if (k === 'End') next = list.length - 1;
      else next = (cur + (k === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
      e.preventDefault();
      setCurrent(list[next]);
      list[next].focus();
    });
    // Keep a valid Tab stop when controls are enabled/disabled or shown/hidden later.
    // The mutation observer reads no layout (R16a); size changes are left to the ResizeObserver above.
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver((records) => {
        if (records.some((r) => r.attributeName !== 'class' && r.attributeName !== 'style')) ensureTabStop(true);
      }).observe(toolbar, {
        subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'aria-hidden', 'style', 'class'],
      });
    }
    initResponsiveTextToolbar();
  }

  // ---- Responsive Text Toolbar & Style Select labels ----
  function initResponsiveTextToolbar() {
    const header = $id('editorHeader');
    const pane = header?.closest('.pane-editor');
    const selectEl = $id('blockStyle');
    if (!header || !selectEl) return;

    let currentMode = 'full';

    function updateSelectLabels(mode, force = false) {
      if (mode === currentMode && !force) return;
      currentMode = mode;
      refreshBlockStyleLabels(mode);      // labels come from BLOCK_STYLES, the registry shared with the slash menu
    }

    window.addEventListener('i18n:localechange', () => {
      updateSelectLabels(currentMode, true);
    });

    // Largest layout whose controls fit on one row: full size, then smaller buttons ('tight', keeps the TEXT label and the
    // full style names), then compact, then ultra-compact. Only if even that does not fit does the toolbar wrap (Paul,
    // 24 Sep). Measured with transitions off, so the result depends on the width alone and cannot flip back and forth.
    const MODES = [['full', null, 'full'], ['tight', 'pane-tight', 'full'], ['short', 'pane-compact', 'short'], ['mini', 'pane-ultra-compact', 'mini']];
    const toolbarEl = header?.querySelector('.toolbar');
    function applyMode([, cls, labels]) {
      for (const [, c] of MODES) if (c) pane?.classList.toggle(c, c === cls);
      updateSelectLabels(labels);
    }
    function wraps() {
      const kids = [...(toolbarEl?.children || [])].filter((el) => el.offsetParent !== null && getComputedStyle(el).position !== 'absolute' && el.getBoundingClientRect().width > 0);
      if (kids.length < 2) return false;
      const top = kids[0].getBoundingClientRect().top;
      return kids.some((el) => el.getBoundingClientRect().top > top + 4);
    }
    // The paragraph-style label follows the caret ("Body Text", then "Table (Spatial)" on a click into a table). Measured with one label, the
    // toolbar wrapped onto a second row when a longer one came, and the document moved 25 px down under the pointer between its press and its
    // release, so the click landed outside the table cell it was aimed at (test-table-click, 13 Nov 2026). So after the fit the label may grow
    // only into the room left on the row: a longer style name ends in "…" (the button's own name and tooltip give it in full) and the
    // toolbar never moves as the caret does.
    const styleLabelEl = $id('styleBtnLabel');
    function capStyleLabel() {
      if (!styleLabelEl || !toolbarEl) return;
      styleLabelEl.style.maxWidth = '';
      if (wraps()) return;                           // even the smallest layout wraps: nothing to keep
      const kids = [...toolbarEl.children].filter((el) => el.offsetParent !== null && getComputedStyle(el).position !== 'absolute' && el.getBoundingClientRect().width > 0);
      if (!kids.length) return;
      const tbRect = toolbarEl.getBoundingClientRect();
      const room = tbRect.right - (parseFloat(getComputedStyle(toolbarEl).paddingRight) || 0) - Math.max(...kids.map((el) => el.getBoundingClientRect().right));
      const cssCap = parseFloat(getComputedStyle(styleLabelEl).maxWidth);
      const cap = Math.max(0, Math.floor(styleLabelEl.getBoundingClientRect().width + room - 1));
      if (!(cssCap <= cap)) styleLabelEl.style.maxWidth = `${cap}px`;
    }
    function checkDimensions() {
      header.classList.add('tb-measure');
      if (styleLabelEl) styleLabelEl.style.maxWidth = '';
      // Below 540 / 390 px the pane's container queries already apply the compact sizes, so start there.
      const pw = (pane || header).getBoundingClientRect().width;
      let i = pw < 390 ? 3 : pw < 540 ? 2 : 0;
      applyMode(MODES[i]);
      while (i < MODES.length - 1 && wraps()) applyMode(MODES[++i]);
      capStyleLabel();
      header.classList.remove('tb-measure');
    }

    let rafId = null;
    if (typeof ResizeObserver !== 'undefined') {
      let lastW = -1;
      const ro = new ResizeObserver((entries) => {
        const w = Math.round(entries[entries.length - 1].contentRect.width);
        if (w === lastW) return;                     // a height change (the toolbar wrapping) is not a reason to re-measure
        lastW = w;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => checkDimensions());
      });
      ro.observe(header);
    } else {
      window.addEventListener('resize', () => checkDimensions());
    }
    // Buttons shown or hidden later (Transcriber tools, the notes / symbols buttons) and the interface language change
    // the toolbar's width too.
    if (typeof MutationObserver !== 'undefined' && toolbarEl) {
      let queued = false;
      const recheck = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; checkDimensions(); }); };
      new MutationObserver(recheck).observe(toolbarEl, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
      new MutationObserver(recheck).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      window.addEventListener('i18n:localechange', recheck);
    }
    checkDimensions();
  }
  return { initToolbar };
}
