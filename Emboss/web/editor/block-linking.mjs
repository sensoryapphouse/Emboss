// The block-level print <-> braille linking and the synchronized scrolling of the two panes, moved out of editor.mjs unchanged
// (R33 step 10, docs/editor-split-plan.md section 14; Paul's decision D-R7, 28 Nov 2026). Linking is by BLOCK (tagPrintBlocks gives each print block its
// data-block-idx; linkByBlock tints the block in both panes and scrolls it into view). The word/cell-level linking (highlightWord, clearWordLink and
// the rest) stays in editor.mjs and calls linkByBlock. It reads lastModel and lastTrace through editor-state.mjs (live imports, never assigned here).
// What editor.mjs hands to createBlockLinking() (everything else in editor.mjs the moved code touches):
//   editor, editorEl, brailleEl                      the Lexical editor and the two panes (constants, defined before the call)
//   clearWordLink                                    the word-link clearer (a hoisted function declaration, stays in editor.mjs)
//   getCurrentBrailleTab, drawMonarchEmulator,
//   drawDotPadEmulator                               from createBrailleTabs (consts, created before this call)
//   getReader                                        () => reader: read-aloud's reader is created after this call, and only read when a scroll event fires
// (`tactileDisplay` and `expandRowCells` are imported here; the Lexical selection helpers come from vendor-lexical.mjs.)
// createBlockLinking is called once, where this code used to sit in editor.mjs, so the six pane listeners register in the same order as before.
// It returns what editor.mjs still uses:
//   tagPrintBlocks, linkCursor                       called by render()
//   linkByBlock, isElementVisibleIn                  the word link, the table-of-contents preview, read aloud, the caret sync, and the scrolling helpers
//   cancelScrollSync, syncBrailleToEditor            the Monarch/DotPad tabs (through wrappers: they are created earlier) and highlightWord
//   getLastKeys, setLastKeys                         the block keys of the last render (render writes them; the click, caret, contents and read-aloud code read them)
//   getLastLinkedBlock, setLastLinkedBlock           the block last linked (the tabs read it; highlightWord sets it)
//   markProgrammaticScroll                           "the program is scrolling: ignore the scroll events for a second" (the tabs and highlightWord)
//   quietUserInteraction                             highlightWord: forget that the user was scrolling by hand
import { $getSelection, $isRangeSelection } from '/web/editor/vendor-lexical.mjs';
import { expandRowCells } from '/web/braille-render.mjs';
import { tactileDisplay } from '/format/tactile-display.mjs';
import { lastModel, lastTrace } from '/web/editor/editor-state.mjs';

export function createBlockLinking({ editor, editorEl, brailleEl, clearWordLink, getCurrentBrailleTab, drawMonarchEmulator, drawDotPadEmulator, getReader }) {
  // ---- print ↔ braille linking ----
  // Highlight the braille for the block the caret is in (and the block itself), and
  // let a click in the braille pane highlight the matching print block. Linking is
  // by *block key* (not index) so it survives blocks being added/removed above.
  let lastKeys = [];
  // Set a data- attribute only when its value changes (see tagPrintBlocks), and remember that it is wanted.
  let tagTouched = null;
  function setData(el, name, value) {
    const v = String(value);
    if (el.dataset[name] !== v) el.dataset[name] = v;
    if (tagTouched) { let k = tagTouched.get(el); if (!k) { k = new Set(); tagTouched.set(el, k); } k.add(name); }
  }
  // A Transcriber's Notes page's entry paragraphs are the formatter's units 0,1,2... (traceBlock's
  // tnpageParas skips empty ones, so an empty paragraph gets no unit). The heading has none.
  function tagTnPageUnits(el, blockIdx) {
    let u = 0;
    for (const childEl of Array.from(el.children)) {
      if (!(childEl.textContent || '').trim()) continue;
      setData(childEl, 'unitIdx', u++); setData(childEl, 'parentBlockIdx', blockIdx);
    }
  }
  // A Special Symbols page's entry paragraphs are the formatter's units 0,1,2... (every entry, in order).
  function tagSymPageUnits(el, blockIdx) {
    let u = 0;
    for (const childEl of Array.from(el.children)) {
      if (!(childEl.textContent || '').trim()) continue;
      setData(childEl, 'unitIdx', u++); setData(childEl, 'parentBlockIdx', blockIdx);
    }
  }
  function tagPrintBlocks(keys) {
    lastKeys = keys || [];
    // Tester feedback of 14 Nov 2026, item 3 (Paul, 19 Nov 2026: "Adopt"): the indexes used to be removed from every block and set again on every
    // render, an attribute change on every element of the text field at each key press, which can make VoiceOver lose its place. Now only an index
    // that is new, different or no longer wanted is written (setData below; the rest are left alone). tests/test-editor-quiet-dom.mjs.
    tagTouched = new Map();
    if (keys && keys.length) {
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const el = key ? editor.getElementByKey(key) : null;
        if (el) {
          setData(el, 'blockIdx', i);
          const b = lastModel?.blocks?.[i];
          if (b && (b.type === 'box' || b.type === 'sidebar') && Array.isArray(b.blocks)) {
            const sideChildren = Array.from(el.children);
            b.blocks.forEach((cb, u) => {
              const childEl = (cb && cb._key ? editor.getElementByKey(cb._key) : null) || sideChildren[u];
              if (childEl) {
                setData(childEl, 'unitIdx', u); setData(childEl, 'parentBlockIdx', i);
              }
            });
          }
          else if (b && b.type === 'tnpage') tagTnPageUnits(el, i);
          else if (b && b.type === 'sympage') tagSymPageUnits(el, i);
        }
      }
    } else {
      const children = Array.from(editorEl.children);
      for (let i = 0; i < children.length; i++) {
        const el = children[i];
        if (el) {
          setData(el, 'blockIdx', i);
          const b = lastModel?.blocks?.[i];
          if (b && (b.type === 'box' || b.type === 'sidebar') && Array.isArray(b.blocks)) {
            const sideChildren = Array.from(el.children);
            b.blocks.forEach((cb, u) => {
              const childEl = sideChildren[u];
              if (childEl) {
                setData(childEl, 'unitIdx', u); setData(childEl, 'parentBlockIdx', i);
              }
            });
          }
          else if (b && b.type === 'tnpage') tagTnPageUnits(el, i);
          else if (b && b.type === 'sympage') tagSymPageUnits(el, i);
        }
      }
    }
    // an index no longer wanted (a block that moved into a box, a unit that went) is removed
    for (const el of editorEl.querySelectorAll('[data-block-idx],[data-unit-idx],[data-parent-block-idx]')) {
      const kept = tagTouched.get(el);
      for (const n of ['blockIdx', 'unitIdx', 'parentBlockIdx']) if (n in el.dataset && !(kept && kept.has(n))) delete el.dataset[n];
    }
    tagTouched = null;
  }

  // `keep`: the print block that is about to be tinted again - left as it is, so the text field's elements change only when the tint moves
  // (tester feedback of 14 Nov 2026, item 3: a class toggled on the caret's paragraph at each key press can make VoiceOver lose its place).
  function clearLink(keep = null) {
    if (brailleEl._virtualBraille?.isVirtualized()) {
      brailleEl._virtualBraille.setLinkedBlock(null);
    } else {
      brailleEl.querySelectorAll('.brl-linked').forEach((r) => r.classList.remove('brl-linked'));
    }
    editorEl.querySelectorAll('.print-linked').forEach((r) => { if (r !== keep) r.classList.remove('print-linked'); });
  }
  function clearAllHighlights() {
    clearLink();
    clearWordLink();
  }

  function isElementVisibleIn(el, container, padding = 24) {
    if (!el || !container) return false;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    return (eRect.bottom >= cRect.top + padding && eRect.top <= cRect.bottom - padding);
  }

  let lastLinkedBlock = null;
  function linkByBlock(idx, autoScroll = false) {
    if (idx == null || idx < 0) return;
    const isTable0 = lastModel?.blocks?.[idx]?.type === 'table';
    clearLink(isTable0 ? null : editorEl.querySelector(`[data-block-idx="${idx}"]`));
    if (idx !== lastLinkedBlock) {
      clearWordLink();
      lastLinkedBlock = idx;
    }
    // A table block can be dozens of braille rows (or span several pages); painting the
    // whole-block 'brl-linked'/'print-linked' tint over all of it reads as "the whole table
    // lit up" for one cell click. A table's own click handling always also paints the exact
    // cell/entry (cell-hl / table-cell-hl below), so the block-wide wash is skipped here and
    // that per-cell highlight is left to do the (correct, narrower) job on its own.
    const isTableBlock = lastModel?.blocks?.[idx]?.type === 'table';
    if (brailleEl._virtualBraille?.isVirtualized()) {
      brailleEl._virtualBraille.setLinkedBlock(isTableBlock ? null : idx);
      if (autoScroll) {
        brailleEl._virtualBraille.scrollToBlock(idx, 0);
      }
    } else {
      const brailleRows = Array.from(brailleEl.querySelectorAll(`.brl-row[data-block="${idx}"]`));
      if (!isTableBlock) {
        brailleRows.forEach((r) => {
          expandRowCells(r);
          r.classList.add('brl-linked');
        });
      }
      if (autoScroll) {
        const firstRow = brailleRows[0];
        if (firstRow && !isElementVisibleIn(firstRow, brailleEl)) {
          firstRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }
    const pe = editorEl.querySelector(`[data-block-idx="${idx}"]`);
    if (pe) {
      if (!isTableBlock && !pe.classList.contains('print-linked')) pe.classList.add('print-linked');
      if (autoScroll && !isElementVisibleIn(pe, editorEl)) {
        pe.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }

    // Synchronize tactile displays (Monarch / DotPad)
    let lineIdx = -1;
    if (lastTrace?.rows) lineIdx = lastTrace.rows.indexOf(idx);
    if (lineIdx < 0 && brailleEl._virtualBraille?.isVirtualized()) {
      const it = brailleEl._virtualBraille.getItems().find(item => item.block === idx);
      if (it && typeof it.rowIndex === 'number') lineIdx = it.rowIndex;
    }
    if (lineIdx >= 0 && typeof tactileDisplay !== 'undefined') {
      tactileDisplay.scrollToLine(lineIdx);
      if (getCurrentBrailleTab() === 'monarch' && typeof drawMonarchEmulator === 'function') {
        drawMonarchEmulator(tactileDisplay.getMonarchActiveFrame());
      } else if (getCurrentBrailleTab() === 'dotpad' && typeof drawDotPadEmulator === 'function') {
        drawDotPadEmulator(tactileDisplay.getDotPadActiveFrame());
      }
    }
  }
  function linkCursor() {
    let idx = null;
    editor.getEditorState().read(() => {
      const sel = $getSelection();
      if ($isRangeSelection(sel)) {
        const top = sel.anchor.getNode().getTopLevelElement();
        if (top) { const i = lastKeys.indexOf(top.getKey()); if (i >= 0) idx = i; }
      }
    });
    if (idx != null && idx >= 0) {
      linkByBlock(idx, false);
    }
  }

  // ---- synchronized scrolling: keep the two panes showing the same block ----
  let syncSrc = null, syncTs = 0;
  let scrollRaf = null;
  let programmaticScrollUntil = 0;

  function isModalOpen() {
    return !!document.querySelector('dialog[open]');
  }

  function cancelScrollSync() {
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = null;
    }
    syncSrc = null;
  }

  function editorTopBlock() {
    if (isModalOpen()) return null;
    const sTop = editorEl.scrollTop;
    const children = editorEl.children;
    const len = children.length;
    if (!len) return null;

    const edTop = editorEl.offsetTop;
    const targetY = sTop + edTop;

    // Fast O(log N) binary search across children (only ~12 iterations for 5000 elements)
    let low = 0, high = len - 1, foundIdx = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (children[mid].offsetTop <= targetY + 20) {
        foundIdx = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    const best = children[foundIdx] || children[0];
    const blockH = Math.max(1, best.offsetHeight || 20);
    const scrolledInsideBlock = Math.max(0, Math.min(blockH, targetY - best.offsetTop));
    const fraction = scrolledInsideBlock / blockH;
    const idx = Number(best.getAttribute('data-block-idx') ?? best.dataset?.blockIdx ?? foundIdx);
    return Number.isNaN(idx) ? { idx: foundIdx, fraction: 0 } : { idx, fraction };
  }

  function brailleTopBlock() {
    if (isModalOpen()) return null;
    if (brailleEl._virtualBraille?.isVirtualized()) {
      const sTop = brailleEl.scrollTop;
      const items = brailleEl._virtualBraille.getItems();
      let low = 0, high = items.length - 1, foundIdx = 0;
      while (low <= high) {
        const mid = (low + high) >> 1;
        if (items[mid].top <= sTop + 20) {
          foundIdx = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
      const it = items[foundIdx] || items[0];
      if (it.block == null) return null;
      const blockIdx = it.block;
      const blockTop = brailleEl._virtualBraille.getBlockOffset(blockIdx) ?? it.top;
      const blockH = brailleEl._virtualBraille.getBlockHeight(blockIdx) || 20;
      const fraction = Math.max(0, Math.min(1, (sTop - blockTop) / blockH));
      return { idx: blockIdx, fraction };
    }
    const cTop = brailleEl.getBoundingClientRect().top;
    const rows = Array.from(brailleEl.querySelectorAll('.brl-row[data-block]'));
    if (!rows.length) return null;
    let best = null, bestScore = Infinity;
    rows.forEach((el) => {
      const d = el.getBoundingClientRect().top - cTop;
      const score = d >= -1 ? d : 1e6 - d;
      if (score < bestScore) { bestScore = score; best = el; }
    });
    if (!best) return null;
    const idx = Number(best.getAttribute('data-block'));
    if (Number.isNaN(idx)) return null;
    const blockRows = rows.filter(r => Number(r.getAttribute('data-block')) === idx);
    const firstRow = blockRows[0];
    const lastRow = blockRows[blockRows.length - 1];
    const totalH = Math.max(1, (lastRow.offsetTop + lastRow.offsetHeight) - firstRow.offsetTop);
    const fraction = Math.max(0, Math.min(1, (brailleEl.scrollTop - firstRow.offsetTop) / totalH));
    return { idx, fraction };
  }

  function syncBrailleToEditor() {
    if (isModalOpen()) return;
    const anchor = editorTopBlock();
    if (!anchor) return;
    if (brailleEl._virtualBraille?.isVirtualized()) {
      brailleEl._virtualBraille.scrollToBlock(anchor.idx, anchor.fraction);
    } else {
      const rows = Array.from(brailleEl.querySelectorAll(`.brl-row[data-block="${anchor.idx}"]`));
      if (!rows.length) return;
      const firstRow = rows[0];
      const lastRow = rows[rows.length - 1];
      const totalBrailleH = (lastRow.offsetTop + lastRow.offsetHeight) - firstRow.offsetTop;
      const targetScroll = firstRow.offsetTop + (anchor.fraction * totalBrailleH);
      if (Math.abs(brailleEl.scrollTop - targetScroll) >= 1) {
        brailleEl.scrollTop = targetScroll;
      }
    }
    if ((getCurrentBrailleTab() === 'dotpad' || getCurrentBrailleTab() === 'monarch') && typeof tactileDisplay !== 'undefined') {
      let lineIdx = -1;
      if (lastTrace?.rows) lineIdx = lastTrace.rows.indexOf(anchor.idx);
      if (lineIdx < 0 && brailleEl._virtualBraille?.isVirtualized()) {
        const it = brailleEl._virtualBraille.getItems().find(item => item.block === anchor.idx);
        if (it && typeof it.rowIndex === 'number') lineIdx = it.rowIndex;
      }
      if (lineIdx >= 0) {
        tactileDisplay.scrollToLine(lineIdx);
        if (getCurrentBrailleTab() === 'monarch' && typeof drawMonarchEmulator === 'function') {
          drawMonarchEmulator(tactileDisplay.getMonarchActiveFrame());
        } else if (getCurrentBrailleTab() === 'dotpad' && typeof drawDotPadEmulator === 'function') {
          drawDotPadEmulator(tactileDisplay.getDotPadActiveFrame());
        }
      }
    }
  }

  function syncEditorToBraille() {
    if (isModalOpen()) return;
    const anchor = brailleTopBlock();
    if (!anchor) return;
    const el = editorEl.children[anchor.idx] || editorEl.querySelector(`[data-block-idx="${anchor.idx}"]`);
    if (!el) return;
    const edTop = editorEl.offsetTop;
    const blockH = el.offsetHeight || 20;
    const targetTop = (el.offsetTop - edTop) + (anchor.fraction * blockH);
    if (Math.abs(editorEl.scrollTop - targetTop) >= 2) {
      editorEl.scrollTop = Math.max(0, targetTop);
    }
  }

  let userIsInteracting = false;
  let userInteractTimer = null;
  function recordUserInteraction() {
    userIsInteracting = true;
    if (userInteractTimer) clearTimeout(userInteractTimer);
    userInteractTimer = setTimeout(() => { userIsInteracting = false; }, 600);
  }
  editorEl.addEventListener('wheel', recordUserInteraction, { passive: true });
  editorEl.addEventListener('pointerdown', recordUserInteraction, { passive: true });
  editorEl.addEventListener('touchstart', recordUserInteraction, { passive: true });
  brailleEl.addEventListener('wheel', recordUserInteraction, { passive: true });
  brailleEl.addEventListener('pointerdown', recordUserInteraction, { passive: true });
  brailleEl.addEventListener('touchstart', recordUserInteraction, { passive: true });

  function onPaneScroll(from, fn) {
    if (isModalOpen() || (getReader() && getReader().speaking)) return;
    const t = performance.now();
    if (t < programmaticScrollUntil) return;
    if (!userIsInteracting) return;
    if (syncSrc && syncSrc !== from && t - syncTs < 150) return;
    syncSrc = from; syncTs = t;
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = null;
      if (!isModalOpen() && (!getReader() || !getReader().speaking) && performance.now() >= programmaticScrollUntil && userIsInteracting) fn();
    });
  }
  editorEl.addEventListener('scroll', () => onPaneScroll('editor', syncBrailleToEditor), { passive: true });
  brailleEl.addEventListener('scroll', () => onPaneScroll('braille', syncEditorToBraille), { passive: true });

  // For editor.mjs, which cannot assign the `let`s above (they live in this closure).
  const getLastKeys = () => lastKeys;
  const setLastKeys = (k) => { lastKeys = k; };
  const getLastLinkedBlock = () => lastLinkedBlock;
  const setLastLinkedBlock = (b) => { lastLinkedBlock = b; };
  const markProgrammaticScroll = () => { programmaticScrollUntil = performance.now() + 1000; };
  const quietUserInteraction = () => {
    userIsInteracting = false;
    if (userInteractTimer) clearTimeout(userInteractTimer);
  };

  return {
    tagPrintBlocks, linkCursor, linkByBlock, isElementVisibleIn, cancelScrollSync, syncBrailleToEditor,
    getLastKeys, setLastKeys, getLastLinkedBlock, setLastLinkedBlock, markProgrammaticScroll, quietUserInteraction,
  };
}
