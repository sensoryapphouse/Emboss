// The word / cell-level print <-> braille linking, moved out of editor.mjs unchanged (R33 step 13, docs/editor-split-plan.md section 17; Paul's decision
// D-R7, 28 Nov 2026). Where block-linking.mjs (step 10) ties a print BLOCK to its braille lines, this ties a WORD (or one table cell, one list item, one
// equation) to the braille cells that spell it, both ways: a click or the caret in the print lights the cells and the explanation bar says what rule made
// them; a click on a braille cell lights the print word. In order of the code:
//   - the CSS Custom Highlight helpers (HL_API, setHl, delHl) and the guard that sets the document highlights aside while a modal dialog is open (F9 D1);
//   - cellText, the flat text of every (block, unit), and buildCellText which makes it after each render; printUnitEl / resolveBlockUnit (print element <-> unit);
//   - the print <-> model offset alignment (printTextOf, alignPrint, domToModel, charRangeInEl, domOffsetOfNode, caretOffsetInEl; F9 item K) and wordRangeAt;
//   - the explanation bar: its typing hold (typingHold, noteTyping), showIdleStatus, alignWord, showRuleInfo (the word's braille, its rules and contractions),
//     and the bar's size grab (applyStatusScale, wireStatusGrab) with the two resize observers that keep the bar and the braille fitted;
//   - clearWordLink / highlightWord, the pane click handlers (braille cell -> print word, print word / equation -> braille), handleTableCellEvent,
//     handleMathFieldSelect, describeGeneratedRow;
//   - the caret's sync with the braille (syncCaretWithBraille, leaveMathHighlight, caretHighlightIsLive) and describeCaretWord (Ctrl/Cmd+Shift+D).
// The table-of-contents preview factory line sat between the first part and the caret sync in editor.mjs; both parts are here, since they share
// lastCaretWordKey and cellText. Everything here runs when the factory is called (editor.mjs calls it where the code used to start), in the same order
// as before, so the listeners (the dialog guard on HTMLDialogElement, editorEl keydown / beforeinput, document pointerdown, the bar's grab, the two
// ResizeObservers, window resize, brailleEl pointerover / click, editorEl click / pointerup / focusin) register as they did.
// The window.* hooks set inside it are the ones that ran when this code ran: window.__highlightsHeld and window.__typingHold (at the factory call) and
// window.cellText / window.activeWordHighlight (inside buildCellText, clearWordLink and highlightWord, when those run). The hooks that name the
// returned functions (window.syncCaretWithBraille, window.showRuleInfo, window.__printLinkCheck) stay in editor.mjs.
// What editor.mjs hands to createWordLinking() (everything else in editor.mjs the moved code touches):
//   editor, editorEl, brailleEl                          the Lexical editor and the two panes (constants, defined before the call)
//   tOr, announce                                        the interface text and the live-region announcer (consts, defined before the call)
//   escapeHtml, mathSpeech, updatePrintToc               consts made AFTER this call (read only when a word is explained / the braille is rebuilt): passed as wrappers
//   refreshToolbar, updateCaretLocation, updateDocStatsVisibility, scrollWithin, mathFieldIn, mathTargetFor, relaxedProfileNow     hoisted function declarations
//   isTableCellEl                                        a const made earlier
//   getActiveTable, getBrailleCellW, getIsManualZoom,
//   getCurrentStatusText, getSixkeyBox                   getters for `let`s that stay in editor.mjs (the table in use, the dot-cell width, the manual-zoom flag, the status text, the six-key run box)
//   getCurrentBrailleTab, drawMonarchEmulator,
//   drawDotPadEmulator                                   from createBrailleTabs
//   linkByBlock, isElementVisibleIn, cancelScrollSync, markProgrammaticScroll,
//   quietUserInteraction, setLastLinkedBlock, getLastKeys   from createBlockLinking (step 10)
// Imported by the module itself: `t`, louis, maths, the cell and text helpers, the braille-table, relaxed-braille and settings functions, the Lexical selection
// helpers, `tactileDisplay`, and the shared state from editor-state.mjs (live, never assigned here). It never imports editor.mjs.
// It returns what editor.mjs still uses; see the return at the end.
import { t } from '/web/i18n.mjs';
import * as louis from '/engine/louis-browser.mjs';
import * as maths from '/engine/maths.mjs';
import { brfToUnicodeBraille } from '/engine/brf-ascii.mjs';
import { expandRowCells, autoFitBraille } from '/web/braille-render.mjs';
import { cellSegments } from '/format/cell-markup.mjs';
import { cellHtmlToSegments } from '/format/cell-dom.mjs';
import { styledTranslatePos, clipWordAtDashes } from '/format/text-style.mjs';
import { saveSettings, effectiveMathCode } from '/web/settings.mjs';
import { makeTranslators, relaxedApplies } from '/web/braille-table.mjs';
import { describeUebMaths } from '/Translate/ueb-maths-to-latex.mjs';
import { describeNemeth } from '/Translate/nemeth-symbols.mjs';
import { contractionsText } from '/web/contractions-ui.mjs';
import { spelledOutNote } from '/web/relaxed-explain.mjs';
import { activeTemplateName } from '/web/templates.mjs';
import { iconSvg } from '/web/icons.mjs';
import { tactileDisplay } from '/format/tactile-display.mjs';
import { $getSelection, $isNodeSelection } from '/web/editor/vendor-lexical.mjs';
import { settings, setSettings, lastModel, lastTrace, lastBrf, lastFormatOpts, lastPageLineStarts } from '/web/editor/editor-state.mjs';

const $id = (id) => document.getElementById(id);

export function createWordLinking({
  editor, editorEl, brailleEl, tOr, announce, escapeHtml, mathSpeech, updatePrintToc,
  refreshToolbar, updateCaretLocation, updateDocStatsVisibility, scrollWithin, mathFieldIn, mathTargetFor, relaxedProfileNow, isTableCellEl,
  getActiveTable, getBrailleCellW, getIsManualZoom, getCurrentStatusText, getSixkeyBox,
  getCurrentBrailleTab, drawMonarchEmulator, drawDotPadEmulator,
  linkByBlock, isElementVisibleIn, cancelScrollSync, markProgrammaticScroll, quietUserInteraction, setLastLinkedBlock, getLastKeys,
}) {
  const HL_API = !!(globalThis.Highlight && globalThis.CSS && CSS.highlights);
  // F9 item D1 (APH feedback, 9 Oct 2026): in Safari the Settings dialog's title was painted with the word-link highlight (yellow) and the
  // words-to-check underline, though both Highlight ranges are over the document's text. WebKit paints a CSS Custom Highlight into the
  // top-layer dialog opened over it (shown with the dialog's text whether or not its text was translated). So no document highlight is
  // registered while a modal dialog is open: a dialog's opening sets them aside, anything set meanwhile (a word-check pass that finishes,
  // a read-aloud word) waits, and when the last dialog closes they go back. Highlights thus only ever cover document text.
  const hlHeld = new Map();
  let hlDialogs = 0;
  const HL_NAMES = ['link-word', 'proof-warn-word', 'tts-word'];
  // Feedback 17 Oct 2026, item 10 (Safari: stale highlights lingering as the arrow keys move through the text): WebKit has repainted the text a
  // Highlight covered only when that Highlight object itself changed, not when it was dropped from the registry or replaced under its name — and a
  // highlight Range kept over text that has since been re-rendered goes on being painted. So the Highlight being dropped or replaced is emptied first
  // (its ranges released, and its text repainted), then removed. Harmless in Chrome. (The held-over objects of the dialog guard below are moved, not dropped.)
  function releaseHl(old) { try { if (old && typeof old.clear === 'function') old.clear(); } catch { /* already empty */ } }
  function setHl(name, h) {
    if (!HL_API) return;
    if (hlDialogs > 0) { hlHeld.set(name, h); return; }
    const old = CSS.highlights.get(name);
    if (old && old !== h) releaseHl(old);
    CSS.highlights.set(name, h);
  }
  function delHl(name) {
    hlHeld.delete(name);
    if (!HL_API) return;
    releaseHl(CSS.highlights.get(name));
    CSS.highlights.delete(name);
  }
  window.__highlightsHeld = () => ({ dialogs: hlDialogs, held: [...hlHeld.keys()], shown: HL_API ? [...CSS.highlights.keys()] : [] });   // tests
  if (HL_API && typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.__hlGuard) {
    const showModal = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function guardedShowModal(...args) {
      const wasOpen = this.open;
      if (!wasOpen) {
        hlDialogs++;
        for (const n of HL_NAMES) { const h = CSS.highlights.get(n); if (h) { hlHeld.set(n, h); CSS.highlights.delete(n); } }
        this.addEventListener('close', () => {
          hlDialogs = Math.max(0, hlDialogs - 1);
          if (hlDialogs === 0) { for (const [n, h] of hlHeld) CSS.highlights.set(n, h); hlHeld.clear(); }
        }, { once: true });
      }
      try { return showModal.apply(this, args); } catch (e) { if (!wasOpen) { hlDialogs = Math.max(0, hlDialogs - 1); } throw e; }
    };
    HTMLDialogElement.prototype.__hlGuard = true;
  }
  let cellText = {};                                 // `${blockIdx}:${unit}` → flat source text
  let lastRuleSpoken = '';                            // plain-English rule info for the screen reader
  function flatSegText(segments) {
    return (segments || []).map((s) => (s && s.type === 'math') ? (s.latex ? `$${s.latex}$` : '⟨equation⟩') : ((s && s.text) || '').replace(/\s+/g, ' ')).join('');
  }
  function buildCellText(model) {
    cellText = {};
    window.cellText = cellText;
    clearWordLink();                                 // stale Range/highlights point at the pre-render DOM
    (model.blocks || []).forEach((b, i) => {
      if (!b) return;
      if (b.type === 'list') {
        (b.items || []).forEach((it, u) => { cellText[`${i}:${u}`] = it.segments ? flatSegText(it.segments) : (it.text || ''); });
      } else if (b.type === 'table') {
        const rawHeaders = Array.isArray(b.headers) ? b.headers : [];
        const rawRows = (Array.isArray(b.rows) ? b.rows : []).map((r) => (Array.isArray(r) ? r : (r == null ? [] : [r])));
        const colCount = Math.max(rawHeaders.length, ...rawRows.map((r) => r.length));
        const headerCount = rawHeaders.length;
        for (let ci = 0; ci < headerCount; ci++) {
          cellText[`${i}:${ci}`] = flatSegText(cellSegments(rawHeaders[ci]));
        }
        rawRows.forEach((r, ri) => {
          for (let ci = 0; ci < colCount; ci++) {
            const unit = headerCount + ri * colCount + ci;
            cellText[`${i}:${unit}`] = flatSegText(cellSegments(r && r[ci]));
          }
        });
        if (headerCount === 0 && rawRows.length === 0 && (b.title || b.caption)) {
          cellText[`${i}:0`] = String(b.title || b.caption);
        }
      } else if (b.type === 'tnpage') {
        let u = 0;   // same order as the formatter's tnpageParas: each entry, then its further paragraphs
        const add = (o) => { const tx = o.segments ? flatSegText(o.segments) : (o.text || ''); if (String(tx).trim()) cellText[`${i}:${u++}`] = tx; };
        for (const e of (Array.isArray(b.entries) ? b.entries : [])) { if (!e) continue; add(e); (Array.isArray(e.paragraphs) ? e.paragraphs : []).forEach((pp) => pp && add(pp)); }
      } else if (b.type === 'sympage') {
        (Array.isArray(b._shown) ? b._shown : []).forEach((tx, u) => { if (String(tx).trim()) cellText[`${i}:${u}`] = tx; });
      } else if (b.type === 'box' || b.type === 'sidebar') {
        if (Array.isArray(b.blocks) && b.blocks.length) {
          b.blocks.forEach((cb, u) => {
            if (cb.type === 'list' && Array.isArray(cb.items)) {
              cb.items.forEach((it, liIdx) => {
                const itemUnit = u * 1000 + liIdx;
                cellText[`${i}:${itemUnit}`] = it.segments ? flatSegText(it.segments) : (it.text || '');
              });
              cellText[`${i}:${u}`] = cb.items.map(it => (it.segments ? flatSegText(it.segments) : (it.text || ''))).join(' ');
            } else {
              cellText[`${i}:${u}`] = cb.segments ? flatSegText(cb.segments) : (cb.text || '');
            }
          });
        } else {
          cellText[`${i}:0`] = b.segments ? flatSegText(b.segments) : (b.text || b.title || '');
        }
      } else {
        cellText[`${i}:0`] = b.segments ? flatSegText(b.segments) : (b.text || '');
      }
    });
    updatePrintToc();
  }
  // The print element for a (block, unit): the block, its unit-th <li> for a list, or its unit-th cell for a table.
  function printUnitEl(block, unit) {
    const be = editorEl.querySelector(`[data-block-idx="${block}"]`);
    if (!be) return null;
    const lis = be.querySelectorAll('li');
    if (be.tagName !== 'ASIDE' && !be.classList.contains('emboss-sidebar-card') && lis.length) return lis[unit] || be;
    const tableInputs = be.querySelectorAll('.table-cell-input');
    // (F9 item K) not for a box: its units are its own paragraphs and lists; a table inside it has no units of its own, and its cells
    // (0, 1, 2...) were taken for the box's units, so a click in the box's heading lit the table's first cell's word.
    const isBox = be.tagName === 'ASIDE' || be.classList.contains('emboss-sidebar-card');
    if (tableInputs.length && !isBox) return tableInputs[unit] || be;
    if (isBox) {
      if (unit >= 1000) {
        const childIdx = Math.floor(unit / 1000);
        const liIdx = unit % 1000;
        const childEl = be.children[childIdx];
        if (childEl) {
          const nestedLis = childEl.querySelectorAll('li');
          if (nestedLis[liIdx]) return nestedLis[liIdx];
        }
      }
      const b = lastModel?.blocks?.[block];
      if (b && Array.isArray(b.blocks) && b.blocks[unit]) {
        const cb = b.blocks[unit];
        if (cb && cb._key) {
          const childEl = editor.getElementByKey(cb._key);
          if (childEl) return childEl;
        }
      }
      const unitEl = be.querySelector(`[data-unit-idx="${unit}"]`);
      if (unitEl) return unitEl;
      if (be.children.length) return be.children[unit] || be;
    }
    return be;
  }
  function resolveBlockUnit(target) {
    if (!target) return null;
    const rawStart = target.nodeType === 1 ? target : target.parentElement;
    const start = rawStart ? (rawStart.nodeType === 1 ? rawStart : rawStart.parentElement) : null;
    if (!start) return null;
    const be = start.closest('[data-block-idx]') || start.closest('#editor > *');
    if (!be) return null;
    const block = be.dataset?.blockIdx != null ? Number(be.dataset.blockIdx) : Array.from(editorEl.children).indexOf(be);
    if (Number.isNaN(block) || block < 0) return null;

    const li = start.closest('li');
    let unit = 0, unitEl = be;
    if (li && be.contains(li)) {
      if (be.tagName === 'ASIDE' || be.classList.contains('emboss-sidebar-card')) {
        const child = li.closest('.emboss-sidebar-card > *') || (li.parentElement?.closest('.emboss-sidebar-card > *'));
        const childIdx = child ? Math.max(0, [...be.children].indexOf(child)) : 0;
        const listEl = li.closest('ul, ol') || child;
        const liIdx = listEl ? Math.max(0, [...listEl.querySelectorAll('li')].indexOf(li)) : 0;
        unit = childIdx * 1000 + liIdx;
        unitEl = li;
      } else {
        unit = Math.max(0, [...be.querySelectorAll('li')].indexOf(li));
        unitEl = li;
      }
    } else if (be.tagName === 'ASIDE' || be.classList.contains('emboss-sidebar-card')) {
      const child = start.closest('.emboss-sidebar-card > *') || (start.parentElement === be ? start : null);
      if (child && be.contains(child)) {
        if (child.dataset.unitIdx != null) {
          unit = Number(child.dataset.unitIdx);
        } else {
          const b = lastModel?.blocks?.[block];
          if (b && Array.isArray(b.blocks) && b.blocks.length > 0) {
            const matchIdx = b.blocks.findIndex(cb => cb && cb._key && editor.getElementByKey(cb._key) === child);
            unit = matchIdx >= 0 ? matchIdx : Math.max(0, [...be.children].indexOf(child));
          } else {
            unit = Math.max(0, [...be.children].indexOf(child));
          }
        }
        unitEl = child;
      }
    }
    return { block, unit, unitEl, be };
  }
  // The caret's offset into `cellEl`'s flat text (matching flatSegText's own $latex$
  // wrapping for maths), or 0 when the selection is not inside the cell — e.g. right after
  // a click that also moved focus elsewhere, or during a programmatic .focus() before the
  // browser has placed a caret.
  function tableCellCaretOffset(cellEl) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return 0;
    const range = sel.getRangeAt(0);
    if (!cellEl.contains(range.startContainer)) return 0;
    return domOffsetOfNode(cellEl, range.startContainer, range.startOffset);
  }
  // Set around a programmatic pe.focus() (highlightWord's braille -> print table-cell path)
  // so the div's own 'focus' listener below does not re-enter handleTableCellEvent: at that
  // point the browser has not placed a caret yet (no click happened), so it would read
  // caretPos 0 and recompute a different word range, clobbering the correct highlight that
  // was just painted for the entry actually clicked in the braille pane.
  let suppressTableCellFocusSync = false;
  function handleTableCellEvent(input, unit) {
    if (!input || suppressTableCellFocusSync) return;
    const be = input.closest('[data-block-idx]');
    if (!be) return;
    const block = Number(be.dataset.blockIdx);
    if (Number.isNaN(block)) return;

    refreshToolbar();
    // Read straight from the cell's live DOM (not the model/cellText, which only catches up
    // after the next debounced render) so the cell trace tracks every keystroke.
    const text = flatSegText(cellHtmlToSegments(input.innerHTML));
    const caretPos = tableCellCaretOffset(input);
    if (!text.trim()) {
      clearWordLink();
      linkByBlock(block, false);
      input.classList.add('table-cell-hl');
      lastCaretWordKey = `${block}:${unit}:empty`;
      return;
    }
    const [s, en] = wordRangeAt(text, caretPos);
    const wordKey = `${block}:${unit}:${s}:${en}:${caretPos}`;
    if (wordKey === lastCaretWordKey && input.classList.contains('table-cell-hl')) return;
    lastCaretWordKey = wordKey;
    highlightWord(block, unit, s, en, caretPos, 'editor');
    input.classList.add('table-cell-hl');
    showRuleInfo(text.slice(s, en));
  }
  function wordRangeAt(text, pos) {                   // [start,end) of the whitespace-delimited word at pos (a dash splits it)
    pos = Math.max(0, Math.min(pos, text.length - 1));
    
    // Check if pos is strictly inside a $...$ math segment
    const dollarIndices = [];
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '$') dollarIndices.push(i);
    }
    for (let k = 0; k < dollarIndices.length - 1; k += 2) {
      const start = dollarIndices[k];
      const end = dollarIndices[k + 1];
      if (pos >= start && pos <= end) {
        return [start, end + 1];
      }
    }

    if (/\s/.test(text[pos] || '')) {
      let e = pos;
      while (e < text.length && /\s/.test(text[e])) e++;
      pos = Math.min(e, text.length - 1);
    }
    let s = pos, e = pos + 1;
    while (s > 0 && !/\s/.test(text[s - 1])) s--;
    while (e < text.length && !/\s/.test(text[e])) e++;
    return clipWordAtDashes(text, pos, s, e);   // Paul, 4 Nov 2026: an unspaced dash (waited—until) is a word boundary; the braille is unchanged
  }

  // F9 item K (APH feedback, 9 Oct 2026: "the highlight is a few letters out on some paragraphs of the large NIMAS book"): the model's flat text
  // for a unit (cellText: what the braille's cell positions count) and the text the print pane shows are not always the same string:
  //  - a literal bullet the print text starts with ("• ") is hidden in the editor's list (a ListItemNode's bullet prefix) but counted in the model;
  //  - the model joins what the print shows on separate lines (a <br>, a box's paragraphs) with a space the DOM has no character for.
  // Offsets were used as if the two were one string, so a highlight (and a click) was out by the width of every such difference before it
  // (472 list items and 105 boxes in "Collections, Grade 7"). alignPrint pairs the two texts character by character, so that print offsets
  // and model offsets convert both ways. Nothing is changed when the strings agree.
  function printTextOf(el) {
    let out = '';
    (function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) { out += node.nodeValue; return; }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.classList?.contains('math-embed') || node.tagName === 'MATH-FIELD' || node.classList?.contains('cell-math-chip')) {
        const mf = node.querySelector?.('math-field') || (node.tagName === 'MATH-FIELD' ? node : null);
        const latex = node.getAttribute?.('data-latex') || mf?.getAttribute?.('data-latex') || mf?.value || '';
        out += (latex ? `$${latex}$` : '⟨equation⟩');
        return;
      }
      for (const child of node.childNodes) walk(child);
    })(el);
    return out;
  }
  const printAlignCache = new WeakMap();
  // -> null (the two texts agree: offsets are the same), or { m2d, d2m, D }: m2d[i] the print index of model char i (-1: not shown in print),
  // d2m[j] the model index of print char j (and d2m[D.length] the model end).
  function alignPrint(el, modelText) {
    if (!el || modelText == null) return null;
    const M = String(modelText), D = printTextOf(el);
    if (D === M) return null;
    const cached = printAlignCache.get(el);
    if (cached && cached.M === M && cached.D === D) return cached.al;
    const ws = (ch) => /\s/.test(ch);
    const m2d = new Int32Array(M.length).fill(-1), d2m = new Int32Array(D.length + 1).fill(-1);
    let j = 0, hidden = 0, solid = 0;
    for (let i = 0; i < M.length; i++) {
      const mc = M[i];
      if (ws(mc)) {                                  // a space of the model: the print's own space, or nothing there (a line break)
        if (j < D.length && ws(D[j])) { m2d[i] = j; d2m[j] = i; j++; }
        continue;
      }
      solid++;
      while (j < D.length && ws(D[j])) { d2m[j] = i; j++; }   // spaces the model does not have: they belong to the next character
      if (j < D.length && D[j] === mc) { m2d[i] = j; d2m[j] = i; j++; continue; }
      let n = i + 1; while (n < M.length && ws(M[n])) n++;   // the next character of the model that is not a space
      if (j >= D.length || (n < M.length && M[n] === D[j])) { hidden++; continue; }   // the model's character, absent from print (a bullet)
      m2d[i] = j; d2m[j] = i; j++;                   // a different character in the same place (a quote mark, a ligature)
    }
    let last = M.length;
    for (let k = D.length; k >= 0; k--) { if (d2m[k] >= 0) last = d2m[k]; else d2m[k] = last; }
    d2m[D.length] = Math.max(d2m[D.length], 0);
    const al = hidden > Math.max(2, solid / 2) ? null : { m2d, d2m, D };   // not the same text at all: the old, direct offsets
    printAlignCache.set(el, { M, D, al });
    return al;
  }
  const domToModel = (el, domOffset, modelText) => { const al = alignPrint(el, modelText); return al ? al.d2m[Math.max(0, Math.min(domOffset, al.D.length))] : domOffset; };
  function charRangeInEl(el, s, e, modelText = null) {   // a DOM Range over chars [s,e) of the element's text (of the model's flat text, with modelText)
    if (!el || s >= e) return null;
    const al = alignPrint(el, modelText);
    if (al) {                                         // model offsets -> print offsets
      let ds = -1, de = -1;
      for (let k = Math.max(0, s); k < Math.min(e, al.m2d.length); k++) { const d = al.m2d[k]; if (d >= 0) { if (ds < 0) ds = d; de = d + 1; } }
      if (ds < 0) return null;
      s = ds; e = de;
    }
    let acc = 0, range = null;
    let lastTextNode = null;
    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        lastTextNode = node;
        const L = node.nodeValue.length;
        if (!range && s < acc + L) {
          range = document.createRange();
          range.setStart(node, Math.max(0, s - acc));
        }
        if (range && e <= acc + L) {
          range.setEnd(node, Math.min(L, e - acc));
          return true;
        }
        acc += L;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        // A table cell's atomic maths chip (G15) counts as `$latex$`, matching flatSegText.
        if (node.classList?.contains('math-embed') || node.tagName === 'MATH-FIELD' || node.classList?.contains('cell-math-chip')) {
          const mf = node.querySelector?.('math-field') || (node.tagName === 'MATH-FIELD' ? node : null);
          const latex = node.getAttribute?.('data-latex') || mf?.getAttribute?.('data-latex') || mf?.value || '';
          const mathLen = (latex ? `$${latex}$` : '⟨equation⟩').length;
          acc += mathLen;
        } else {
          for (const child of node.childNodes) {
            if (walk(child)) return true;
          }
        }
      }
      return false;
    }
    const done = walk(el);
    if (range && !done && lastTextNode) {
      try {
        if (range.collapsed || e > acc) {
          range.setEnd(lastTextNode, lastTextNode.nodeValue.length);
        }
      } catch {}
    }
    return range;
  }
  const SVGNS = 'http://www.w3.org/2000/svg';
  // Settings > User Interface > "Show the explanation bar" (off hides the bar and its drag handle: body.no-explanation-bar, index.html). Speech goes out through the live region, not the bar.
  function applyExplanationBarVisibility() { document.body.classList.toggle('no-explanation-bar', settings.showExplanationBar === false); }
  applyExplanationBarVisibility();
  // While the user is typing (ordinary keys or six-key braille) the explanation bar keeps showing the last explanation and only moves on to the
  // word under the caret after a pause of about 700 ms (feedback 17 Oct 2026, item 14b: it flickered through every word as each key was pressed, and
  // blanked to its hint each time the braille was redrawn). It never goes blank in between. A key that only MOVES the caret, or a click, shows the
  // new word at once. Announcements through the live region wait for the pause too (they are made by the same call).
  // State of the explanation bar's typing hold (see TYPING_PAUSE_MS, below). (Declared in editor.mjs until R33 step 13; nothing else reads it.)
  let typingAt = 0;
  let typingTimer = null;
  let pendingRuleWord = null;
  const TYPING_PAUSE_MS = 700;
  function typingHold() { return typingAt > 0 && performance.now() - typingAt < TYPING_PAUSE_MS; }
  function scheduleRuleFlush() {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
      typingTimer = null;
      if (typingHold()) { scheduleRuleFlush(); return; }
      const p = pendingRuleWord; pendingRuleWord = null;
      if (p) showRuleInfoNow(p.word);
    }, Math.max(20, TYPING_PAUSE_MS - (performance.now() - typingAt)) + 10);
  }
  function noteTyping() { typingAt = performance.now(); }
  function noteNavigation() { typingAt = 0; if (pendingRuleWord) { clearTimeout(typingTimer); typingTimer = null; pendingRuleWord = null; } }
  window.__typingHold = typingHold;   // tests
  const TYPING_NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
  editorEl.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (TYPING_NAV_KEYS.has(e.key)) { noteNavigation(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter' || e.key === 'Spacebar') noteTyping();
  }, true);   // capture, and before the six-key handler (it stops the key), which also calls noteTyping itself
  editorEl.addEventListener('beforeinput', (e) => { if (/^(insert|delete)/.test(e.inputType || '')) noteTyping(); }, true);
  document.addEventListener('pointerdown', () => noteNavigation(), true);
  function showIdleStatus() {
    const sixkeyBox = getSixkeyBox();
    if (sixkeyBox && sixkeyBox.barOwned()) return;                  // X9 / W16: the caret is in a six-key run: the bar says what the run is
    // While typing the bar keeps its last explanation; the idle hint waits for the pause too (unless a word's explanation is already waiting).
    if (typingHold()) { if (!pendingRuleWord) pendingRuleWord = { word: '' }; scheduleRuleFlush(); return; }
    const body = $id('ruleInfoBody');
    if (body) {
      body.innerHTML = `<span class="sb-hint">${escapeHtml(t('app.status.rule_hint'))}</span>`;
    } else {
      const sb = $id('statusBar') || $id('ruleInfo');
      if (sb) {
        sb.innerHTML = `<span class="sb-hint">${escapeHtml(t('app.status.rule_hint'))}</span>` +
          (getCurrentStatusText() ? `<span class="doc-stats" id="docStats">${escapeHtml(getCurrentStatusText())}</span>` : `<span class="doc-stats" id="docStats"></span>`);
      }
    }
    updateDocStatsVisibility();
  }

  let activeCaretLine = -1;
  let activeCaretCol = -1;
  let activeWordHighlight = null;

  function clearWordLink() {
    activeWordHighlight = null;
    window.activeWordHighlight = null;
    if (brailleEl._virtualBraille?.isVirtualized()) {
      brailleEl._virtualBraille.clearWordHighlight();
    }
    brailleEl.querySelectorAll('.bcell.cell-hl').forEach((c) => c.classList.remove('cell-hl'));
    brailleEl.querySelectorAll('rect.cell-box').forEach((r) => r.remove());
    editorEl.querySelectorAll('.math-hl').forEach((m) => m.classList.remove('math-hl'));
    // A table cell is a contenteditable <div class="table-cell-input">, not an <input> (G15
    // moved it off the old <input> element) — 'input.table-cell-hl' never matched anything, so
    // a cell's highlight was never cleared and stale marks piled up across clicks.
    editorEl.querySelectorAll('.table-cell-input.table-cell-hl').forEach((inp) => inp.classList.remove('table-cell-hl'));
    if (HL_API) delHl('link-word');
    showIdleStatus();                               // (held while the user types: item 14b)
    activeCaretLine = -1;
    activeCaretCol = -1;
    if (getCurrentBrailleTab() === 'monarch' && typeof drawMonarchEmulator === 'function') {
      drawMonarchEmulator(typeof tactileDisplay !== 'undefined' ? tactileDisplay.getMonarchActiveFrame() : null);
    } else if (getCurrentBrailleTab() === 'dotpad' && typeof drawDotPadEmulator === 'function') {
      drawDotPadEmulator(typeof tactileDisplay !== 'undefined' ? tactileDisplay.getDotPadActiveFrame() : null);
    }
  }
  function highlightWord(block, unit, s, e, caretOffset = null, source = 'external') {
    clearWordLink();
    quietUserInteraction();
    markProgrammaticScroll();
    cancelScrollSync();
    activeWordHighlight = { block, unit, s, e };
    window.activeWordHighlight = activeWordHighlight;
    setLastLinkedBlock(block);
    linkByBlock(block, false);
    const brailleCellW = getBrailleCellW();
  const cw = brailleCellW, ch = brailleCellW * 1.5;
    const targetOffset = (typeof caretOffset === 'number') ? caretOffset : s;

    // Find exact document row index containing this word
    let wordRowIdx = -1;
    if (lastTrace?.rowCells && lastTrace?.rows) {
      for (let r = 0; r < lastTrace.rowCells.length; r++) {
        if (lastTrace.rows[r] === block) {
          const cells = lastTrace.rowCells[r];
          const cellList = Array.isArray(cells) ? cells : (Array.isArray(cells?.src) ? cells.src : null);
          if (cellList && cellList.some(c => c && Number(c.u) === unit && c.c >= s && c.c < e)) {
            wordRowIdx = r;
            break;
          }
        }
      }
    }
    if (wordRowIdx < 0 && lastTrace?.rows) {
      wordRowIdx = lastTrace.rows.indexOf(block);
    }

    if (brailleEl._virtualBraille?.isVirtualized()) {
      brailleEl._virtualBraille.setWordHighlight({ block, unit, s, e, cw, ch, rowIdx: wordRowIdx });
      if (wordRowIdx >= 0) {
        brailleEl._virtualBraille.scrollToRow(wordRowIdx);
      } else {
        brailleEl._virtualBraille.scrollToBlock(block, 0);
      }
    } else {
      const rows = Array.from(brailleEl.querySelectorAll(`.brl-row[data-block="${block}"]`));
      rows.forEach(expandRowCells);
      let highlightedRow = null;
      let matchingCaretCell = null;

      rows.forEach((r) => {
        const rIdx = Number(r.dataset.row);
        if (wordRowIdx >= 0 && !isNaN(rIdx) && rIdx !== wordRowIdx) return;
        r.querySelectorAll('.bcell[data-char]').forEach((c) => {
          if (Number(c.dataset.unit) !== unit) return;
          const n = +c.dataset.char; if (n < s || n >= e) return;
          c.classList.add('cell-hl');
          if (!highlightedRow) highlightedRow = r;
          if (n <= targetOffset) {
            if (!matchingCaretCell || n > +matchingCaretCell.dataset.char) {
              matchingCaretCell = c;
            }
          }
          if (c.tagName.toLowerCase() === 'g') {
            const ci = +c.dataset.col;
            const rect = document.createElementNS(SVGNS, 'rect');
            rect.setAttribute('class', 'cell-box');
            rect.setAttribute('x', (ci * cw + 0.5).toFixed(1)); rect.setAttribute('y', '0.5');
            rect.setAttribute('width', (cw - 1).toFixed(1)); rect.setAttribute('height', (ch - 1).toFixed(1)); rect.setAttribute('rx', '2.5');
            c.insertBefore(rect, c.firstChild);
          }
        });
      });

      const targetBraille = highlightedRow || (wordRowIdx >= 0 ? brailleEl.querySelector(`.brl-row[data-row="${wordRowIdx}"]`) : null) || rows[0] || null;
      if (targetBraille && !isElementVisibleIn(targetBraille, brailleEl, 40)) {
        scrollWithin(brailleEl, targetBraille, { block: 'center' });
      }
    }

    if (wordRowIdx >= 0) {
      activeCaretLine = wordRowIdx;
      if (typeof tactileDisplay !== 'undefined') {
        tactileDisplay.scrollToLine(wordRowIdx);
      }
    }

    // Calculate active caret column
    if (wordRowIdx >= 0 && lastTrace?.rowCells?.[wordRowIdx]) {
      const rCells = lastTrace.rowCells[wordRowIdx];
      let col = -1;
      for (let ci = 0; ci < rCells.length; ci++) {
        const src = rCells[ci];
        if (src && Number(src.u) === unit && src.c >= s && src.c < e) {
          if (src.c <= targetOffset || col === -1) col = ci;
        }
      }
      activeCaretCol = col >= 0 ? col : -1;
    } else {
      activeCaretCol = -1;
    }
    updateCaretLocation(block, wordRowIdx, activeCaretCol);

    if (getCurrentBrailleTab() === 'monarch' && typeof drawMonarchEmulator === 'function') {
      drawMonarchEmulator(typeof tactileDisplay !== 'undefined' ? tactileDisplay.getMonarchActiveFrame() : null);
    } else if (getCurrentBrailleTab() === 'dotpad' && typeof drawDotPadEmulator === 'function') {
      drawDotPadEmulator(typeof tactileDisplay !== 'undefined' ? tactileDisplay.getDotPadActiveFrame() : null);
    }

    const pe = printUnitEl(block, unit) || editorEl.querySelector(`[data-block-idx="${block}"]`);
    if (pe) {
      if (isTableCellEl(pe)) {
        pe.classList.add('table-cell-hl');
        if (source === 'braille') {
          // A contenteditable cell has no .setSelectionRange; place a real DOM Range/
          // Selection instead (charRangeInEl already treats a maths chip as one unit).
          try {
            suppressTableCellFocusSync = true;
            pe.focus();
            const r = charRangeInEl(pe, s, e, cellText[`${block}:${unit}`]);
            if (r) {
              const domSel = window.getSelection();
              domSel.removeAllRanges();
              domSel.addRange(r);
            }
          } catch {} finally {
            suppressTableCellFocusSync = false;
          }
        }
        if (!isElementVisibleIn(pe, editorEl, 40)) {
          scrollWithin(editorEl, pe, { block: 'center' });
        }
      } else {
        let wordRange = null;
        try {
          wordRange = charRangeInEl(pe, s, e, cellText[`${block}:${unit}`]);
        } catch { wordRange = null; }

        if (wordRange && HL_API) {
          setHl('link-word', new Highlight(wordRange));
        }

        if (wordRange) {
          const rRect = wordRange.getBoundingClientRect();
          const cRect = editorEl.getBoundingClientRect();
          // A word at the caret itself ('caret', 'editor') is where the browser and Lexical have just put the caret, with the smallest move
          // that shows it, so it can sit right at the edge: centring it then threw the view half a screen (seen on deleting a card at the
          // top of the view; Paul, 1 Dec 2026). For those, a word whose middle can be seen is left where it is.
          const atCaret = source === 'caret' || source === 'editor';
          const mid = (rRect.top + rRect.bottom) / 2;
          const isVisibleInEditor = atCaret ? (mid >= cRect.top && mid <= cRect.bottom) : (rRect.top >= cRect.top + 15) && (rRect.bottom <= cRect.bottom - 15);
          if (!isVisibleInEditor && rRect.height > 0) {
            const wordDocTop = editorEl.scrollTop + (rRect.top - cRect.top);
            const targetScrollTop = Math.max(0, wordDocTop - (editorEl.clientHeight / 2) + (rRect.height / 2));
            editorEl.scrollTop = targetScrollTop;
          }
        } else if (pe && !isElementVisibleIn(pe, editorEl, 40)) {
          scrollWithin(editorEl, pe, { block: 'center' });
        }
      }

      const b = lastModel?.blocks?.[block];
      let segs = b?.segments;
      if (b?.type === 'list') segs = b?.items?.[unit]?.segments;
      if (segs) {
        let curPos = 0;
        const mathEmbeds = Array.from(pe.querySelectorAll('.math-embed, math-field')).filter(m => m.classList.contains('math-embed') || !m.closest('.math-embed'));
        let mathIdx = 0;
        for (const seg of segs) {
          if (seg.type === 'math') {
            const mLen = (seg.latex ? `$${seg.latex}$` : '⟨equation⟩').length;
            const mStart = curPos;
            const mEnd = curPos + mLen;
            if (Math.max(s, mStart) < Math.min(e, mEnd)) {
              if (mathEmbeds[mathIdx]) {
                mathEmbeds[mathIdx].classList.add('math-hl');
                const mf = mathEmbeds[mathIdx].querySelector('math-field') || (mathEmbeds[mathIdx].tagName.toLowerCase() === 'math-field' ? mathEmbeds[mathIdx] : null);
                if (mf) mf.classList.add('math-hl');
              }
            }
            mathIdx++;
            curPos += mLen;
          } else {
            curPos += (seg.text || '').replace(/\s+/g, ' ').length;
          }
        }
      }
    }
  }

  const SEG_COLOURS = 7;

  function alignWord(brl, text, table) {
    let res = null;
    const tbl = table || (louis.TABLES ? louis.TABLES.uebG2 : null);
    const tG1 = louis.TABLES ? louis.TABLES.uebG1 : null;
    for (const t of [tbl, tG1]) {
      if (!t) continue;
      try {
        const tr = makeTranslators(louis, t, { relaxed: relaxedProfileNow() });   // the same translators as the rendered braille it is matched against
        const pos = (s2, tf) => (tr.translatePos ? tr.translatePos(s2, tf) : louis.translatePos(s2, t, tf));
        const r = styledTranslatePos(pos, settings.quoteStyle)(text);   // the same house style as the rendered braille it is matched against (A71)
        if (r && (r.braille === brl || !brl)) { res = r; break; }
      } catch { /* ignore */ }
    }
    
    if (res && res.inputPos && res.braille) {
      const pos = res.inputPos;
      const b = res.braille;
      const n = b.length;
      if (pos.length >= n && n > 0) {
        const segs = [];
        let j = 0;
        let ok = true;
        while (j < n) {
          const start = pos[j];
          let k = j;
          while (k + 1 < n && pos[k + 1] === start) k++;
          let nextStart = text.length;
          if (k + 1 < n) {
            nextStart = pos[k + 1];
          }
          if (nextStart < start) {
            ok = false;
            break;
          }
          segs.push({ cells: b.slice(j, k + 1), chars: text.slice(start, nextStart) });
          j = k + 1;
        }
        if (ok && segs.length > 0) return segs;
      }
    }

    // Fallback 1: Spelt-out 1-to-1 letter mapping
    const uni = brfToUnicodeBraille(brl || '');
    const cleanUni = [...uni.replace(/\s/g, '')];
    if (cleanUni.length === text.length && text.length > 0) {
      const segs = [];
      for (let i = 0; i < text.length; i++) {
        segs.push({ cells: brl[i] || '', chars: text[i] });
      }
      return segs;
    }

    // Fallback 2: Single chunk with full word and braille
    if (text.length > 0) {
      return [{ cells: brl || '', chars: text }];
    }

    return null;
  }

  // gg, character and ought were wrong (⠛ = the letter g, ⠐⠉, ⠐⠪); tests/common_contractions_table.test.mjs checks every entry against liblouis.
  const COMMON_CONTRACTIONS = {
    '⠮': 'the', '⠯': 'and', '⠿': 'for', '⠷': 'of', '⠾': 'with',
    '⠡': 'ch', '⠩': 'sh', '⠹': 'th', '⠱': 'wh', '⠳': 'ou',
    '⠌': 'st', '⠜': 'ar', '⠫': 'ed', '⠻': 'er', '⠔': 'in', '⠢': 'en',
    '⠬': 'ing', '⠪': 'ow', '⠒': 'con', '⠲': 'dis', '⠂': 'ea', '⠆': 'bb',
    '⠖': 'ff', '⠶': 'gg', '⠐⠙': 'day', '⠐⠑': 'ever', '⠐⠋': 'father',
    '⠐⠓': 'here', '⠐⠅': 'know', '⠐⠇': 'lord', '⠐⠍': 'mother', '⠐⠝': 'name',
    '⠐⠕': 'one', '⠐⠏': 'part', '⠐⠟': 'question', '⠐⠗': 'right', '⠐⠎': 'some',
    '⠐⠞': 'time', '⠐⠥': 'under', '⠐⠺': 'work', '⠐⠽': 'young', '⠐⠡': 'character',
    '⠐⠹': 'through', '⠐⠱': 'where', '⠐⠳': 'ought', '⠰⠝': 'tion'
  };

  function getPartSpeech(p) {
    if (!p || !p.name) return '';
    const n = p.name;
    if (n.startsWith('grade-1') || n.startsWith('open Nemeth') || n.startsWith('close Nemeth') || n.startsWith('end of the grade-1') || n.startsWith('Greek letter sign')) {
      return '';
    }
    if (n.startsWith('letter ')) return n.slice(7);
    if (n.startsWith('letters ')) return n.slice(8);
    if (n.startsWith('Greek letter ')) return n.slice(13);
    if (n.startsWith('Greek capital ')) return n.slice(14);
    if (n.startsWith('capital ')) return n.slice(8);
    if (n === 'open fraction') return 'open fraction';
    if (n === 'fraction line' || n === 'fraction line (simple numeric fraction)') return 'over';
    if (n === 'close fraction') return 'close fraction';
    if (n === 'square-root sign') return 'square root of';
    if (n === 'end of square root') return 'end root';
    if (n === 'superscript (raise what follows)') return 'to the power';
    if (n === 'subscript (lower what follows)') return 'sub';
    if (n === 'open bracket') return 'open paren';
    if (n === 'close bracket') return 'close paren';
    if (n === 'open square bracket') return 'open bracket';
    if (n === 'close square bracket') return 'close bracket';
    if (n === 'open curly bracket') return 'open brace';
    if (n === 'close curly bracket') return 'close brace';
    if (n === 'open group') return 'open group';
    if (n === 'close group') return 'close group';
    if (n === 'times (dot product)') return 'dot';
    if (n === 'times') return 'times';
    if (n.startsWith('hbar')) return 'h-bar';
    if (n === 'partial derivative') return 'partial';
    if (n === 'hat accent') return 'hat';
    if (n === 'bar accent') return 'bar';
    if (n === 'vector arrow') return 'vector';
    if (n === 'decimal point') return 'point';
    if (/^[\d.,]+$/.test(n)) return n;
    return n;
  }

  // Show what braille rule/contraction produced a word: its grade-2 braille with colored
  // aligned segment chips, rule badges, and comparison against uncontracted form.
  function showRuleInfo(word) {
    if (typingHold()) { pendingRuleWord = { word }; scheduleRuleFlush(); return; }   // typing: the bar keeps its last explanation until a pause (item 14b)
    pendingRuleWord = null;
    showRuleInfoNow(word);
  }
  function showRuleInfoNow(word) {
    const sixkeyBox = getSixkeyBox();
    if (sixkeyBox && sixkeyBox.barOwned()) return;                  // X9 / W16: as showIdleStatus
    const body = $id('ruleInfoBody');
    const el = body || $id('statusBar') || $id('ruleInfo'); if (!el) return;
    const w = (word || '').trim();
    if (!w) { showIdleStatus(); return; }

    // Math indicator / equation handler
    if (w.startsWith('$') && w.endsWith('$')) {
      const mathContent = w.slice(1, -1);
      let brlMath = '';
      try { brlMath = maths.mathToBrf({ latex: mathContent }, effectiveMathCode(settings)); } catch { /* */ }
      const uniMath = brfToUnicodeBraille(brlMath);
      let spoken = '';
      try {
        const spk = mathSpeech(mathContent);
        spoken = spk && spk.spokenText ? spk.spokenText : '';
      } catch { /* */ }

      // Segment braille cells into mathematical signs and rules
      const isNemeth = effectiveMathCode(settings) === 'nemeth';   // the same decider the render used
      let parts = [];
      try {
        parts = isNemeth ? describeNemeth(uniMath) : describeUebMaths(uniMath);
      } catch { /* */ }

      let spokenSegments = [];
      if (parts && parts.length > 0) {
        parts.forEach((p, idx) => {
          const text = getPartSpeech(p);
          if (text) {
            const colorIdx = idx % SEG_COLOURS;
            spokenSegments.push(`<span class="ri-seg c${colorIdx}">${escapeHtml(text)}</span>`);
          }
        });
      }
      const desc = spokenSegments.length > 0
        ? `“${spokenSegments.join(' ')}” · `
        : (spoken ? `“${escapeHtml(spoken)}” · ` : '');

      let renderedMath = '';
      if (typeof globalThis.temml !== 'undefined') {
        try {
          const out = globalThis.temml.renderToString(mathContent, { displayMode: false });
          if (out && !out.includes('temml-error')) {
            renderedMath = out;
          }
        } catch { /* */ }
      }
      const mathHtml = renderedMath || `<span class="ri-word">${escapeHtml(w)}</span>`;

      let brlHtml = escapeHtml(uniMath);
      let rulesHtml = '';
      if (parts && parts.length > 0) {
        brlHtml = parts.map((p, i) => `<span class="ri-seg c${i % SEG_COLOURS}">${escapeHtml(p.cells)}</span>`).join('');
        rulesHtml = ' ' + parts.map((p, i) =>
          `<span class="ri-rule" aria-hidden="true"><span class="ri-seg c${i % SEG_COLOURS}" style="padding:0 4px;margin-right:2px"><span class="ri-brl" style="font-size:1.15em">${escapeHtml(p.cells)}</span></span> = &ldquo;${escapeHtml(p.name)}&rdquo;</span>`
        ).join(' ');
      }

      const mathOutput =
        `<span class="ri-brl" aria-hidden="true">${brlHtml}</span> ` +
        `<span class="ri-arrow" aria-hidden="true">→</span> ` +
        `<span class="ri-math" aria-hidden="true">${mathHtml}</span> ` +
        `<span class="ri-note" aria-hidden="true">${desc}${escapeHtml(t('explain.equation_note', { code: isNemeth ? 'Nemeth' : 'UEB Maths', cells: t([...uniMath].length === 1 ? 'explain.cells_one' : 'explain.cells_many', { n: [...uniMath].length }) }))}</span>` +
        rulesHtml;
      if (body) {
        body.innerHTML = mathOutput;
      } else {
        el.innerHTML = mathOutput + (getCurrentStatusText() ? `<span class="doc-stats" id="docStats">${escapeHtml(getCurrentStatusText())}</span>` : '');
      }
      updateDocStatsVisibility();
      return;
    }

    const table = getActiveTable();
    let g2Brf, g1Brf;
    let spelledOut = [];            // relaxed braille (A91 Stage 3, decision I): the contractions of this word the template in use spelled out
    const relaxed = relaxedProfileNow();
    try {
      const trW = makeTranslators(louis, table, { relaxed });
      g2Brf = trW.translate(w);   // the same braille the document shows (alignWord matches it)
      if (relaxedApplies(table, relaxed)) spelledOut = trW.translatePos(w).spelledOut || [];
      g1Brf = louis.translate(w, louis.TABLES.uebG1);
    } catch { showIdleStatus(); return; }

    const uniG2 = brfToUnicodeBraille(g2Brf);
    const uniG1 = brfToUnicodeBraille(g1Brf);
    const g2cells = [...uniG2.replace(/\s/g, '')].length;
    const g1cells = [...uniG1.replace(/\s/g, '')].length;
    let contracted = settings.grade !== 'g1' && g2cells < g1cells;

    const segs = alignWord(g2Brf, w, table);
    let brlHtml = escapeHtml(uniG2);
    let txtHtml = escapeHtml(w);
    let rules = [];

    if (segs) {
      brlHtml = segs.map((s, i) => `<span class="ri-seg c${i % SEG_COLOURS}">${escapeHtml(brfToUnicodeBraille(s.cells))}</span>`).join('');
      txtHtml = segs.map((s, i) => `<span class="ri-seg c${i % SEG_COLOURS}">${escapeHtml(s.chars)}</span>`).join('');
      rules = segs.filter((s) => s.chars.length > 1)
                  .map((s) => ({ cell: brfToUnicodeBraille(s.cells), meaning: s.chars }));
    } else {
      for (const [cell, name] of Object.entries(COMMON_CONTRACTIONS)) {
        if (uniG2.includes(cell)) rules.push({ cell, meaning: name });
      }
    }

    // Relaxed braille: "contracted" must stay true. A word whose every contraction the profile spelled out has no sign left that stands
    // for several letters, so it is spelt out even if a grade 1 indicator makes its grade 1 form longer.
    if (relaxedApplies(table, relaxed) && contracted && !rules.length) contracted = false;
    const relaxedNote = spelledOutNote(spelledOut, spelledOut.length ? activeTemplateName(settings) : '', contractionsText, w);   // '' with All, switched off, or nothing spelled out

    // The words of the explanation bar and of what the screen reader says about the word (keys explain.*): whole sentences, with the numbers and
    // the word as placeholders, and a _one / _many pair for each count. explain.note_contracted holds one <strong>: its other placeholders are
    // escaped here, and the text itself is our own translation file's.
    const plural = (n) => t(n === 1 ? 'explain.cells_one' : 'explain.cells_many', { n });
    const chars = t(w.length === 1 ? 'explain.characters_one' : 'explain.characters_many', { n: w.length });

    const rulesText = rules.map(r => `${r.cell} = ${r.meaning}`).join(', ');
    lastRuleSpoken = (contracted
      ? (rules.length
          ? t('explain.spoken_contracted_rules', { word: w, cells: plural(g2cells), chars, rules: rulesText })
          : t('explain.spoken_contracted', { word: w, cells: plural(g2cells), chars }))
      : t('explain.spoken_spelt_out', { word: w, cells: plural(g2cells) })) + (relaxedNote ? `. ${relaxedNote}` : '');

    const wordOutput =
      `<span class="ri-brl" aria-hidden="true">${brlHtml}</span> ` +
      `<span class="ri-arrow" aria-hidden="true">→</span> ` +
      `<span class="ri-word" aria-hidden="true">${txtHtml}</span> ` +
      `<span class="ri-note" aria-hidden="true">` +
        (contracted
          ? t('explain.note_contracted', { cells: escapeHtml(plural(g2cells)), chars: escapeHtml(chars), g1: `<span class="ri-brl" style="font-size:1.1em">${escapeHtml(uniG1)}</span>`, g1cells: escapeHtml(plural(g1cells)) })
          : t('explain.note_spelt_out', { cells: escapeHtml(plural(g2cells)), chars: escapeHtml(chars) })) +
      `</span> ` +
      (relaxedNote ? `<span class="ri-note ri-relaxed" aria-hidden="true">${escapeHtml(relaxedNote)}</span> ` : '') +
      rules.map((r) => `<span class="ri-rule" aria-hidden="true"><span class="ri-brl">${escapeHtml(r.cell)}</span> = &ldquo;${escapeHtml(r.meaning)}&rdquo;</span>`).join(' ');
    if (body) {
      body.innerHTML = wordOutput;
    } else {
      el.innerHTML = wordOutput + (getCurrentStatusText() ? `<span class="doc-stats" id="docStats">${escapeHtml(getCurrentStatusText())}</span>` : '');
    }
    updateDocStatsVisibility();
  }

  // Resizing the explanation bar via drag grab or arrow keys (matching Translate)
  const SB_MIN_SCALE = 0.85, SB_MAX_SCALE = 2.2, SB_STEP = 0.15;
  let statusScale = 1;
  function applyStatusScale(next) {
    statusScale = Math.max(SB_MIN_SCALE, Math.min(SB_MAX_SCALE, Number(next) || 1));
    document.documentElement.style.setProperty('--sb-scale', statusScale.toFixed(3));
    const targetH = Math.min(220, Math.round(44 * statusScale));
    document.documentElement.style.setProperty('--sb-h', targetH + 'px');
    // A focusable role=separator must say where it is (WCAG 4.1.2): the bar's size as a percentage of normal.
    const grab = $id('sbGrab');
    if (grab) {
      grab.setAttribute('aria-valuemin', String(Math.round(SB_MIN_SCALE * 100)));
      grab.setAttribute('aria-valuemax', String(Math.round(SB_MAX_SCALE * 100)));
      grab.setAttribute('aria-valuenow', String(Math.round(statusScale * 100)));
      grab.setAttribute('aria-valuetext', statusScale === 1 ? tOr('explain.bar_size_normal', 'normal size') : tOr('explain.bar_size_percent', '{n} per cent').replace('{n}', String(Math.round(statusScale * 100))));
    }
    updateDocStatsVisibility();
    return statusScale;
  }
  (function wireStatusGrab() {
    const grab = $id('sbGrab');
    if (!grab) return;
    applyStatusScale(settings?.statusScale || 1);
    window.addEventListener('i18n:localechange', () => applyStatusScale(statusScale));   // the bar's size is spoken in the interface language, which is loaded after this runs
    let startY = 0, startScale = 1, dragging = false;
    // saveSettings() rebuilds from localStorage, so a mutation of the in-memory object was
    // discarded; pass the patch.
    const commit = () => { if (settings) setSettings(saveSettings({ statusScale })); };
    const PX_PER_STEP = 40;
    grab.addEventListener('pointerdown', (e) => {
      dragging = true; startY = e.clientY; startScale = statusScale;
      grab.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    grab.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      applyStatusScale(startScale + ((startY - e.clientY) / PX_PER_STEP) * SB_STEP);
    });
    const end = (e) => {
      if (!dragging) return;
      dragging = false;
      try { grab.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      commit();
    };
    grab.addEventListener('pointerup', end);
    grab.addEventListener('pointercancel', end);
    grab.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? SB_STEP * 4 : SB_STEP;
      let next = null;
      if (e.key === 'ArrowUp') next = statusScale + step;
      else if (e.key === 'ArrowDown') next = statusScale - step;
      else if (e.key === 'Home') next = 1;
      else if (e.key === 'End') next = SB_MAX_SCALE;
      else return;
      e.preventDefault();
      applyStatusScale(next);
      commit();
      announce(statusScale === 1 ? t('ui.bar_announce_normal') : t('ui.bar_announce_percent', { n: Math.round(statusScale * 100) }));
    });
  })();
  if (typeof ResizeObserver !== 'undefined' && brailleEl) {
    new ResizeObserver(() => {
      if (brailleEl && !getIsManualZoom()) {
        autoFitBraille(brailleEl, (settings?.cells | 0) || 38);
      }
    }).observe(brailleEl);
  }
  if (typeof ResizeObserver !== 'undefined' && $id('statusBar')) {
    new ResizeObserver(() => updateDocStatsVisibility()).observe($id('statusBar'));
  }
  window.addEventListener('resize', updateDocStatsVisibility);
  function domOffsetOfNode(el, targetNode, targetOffset) {
    if (!el || !targetNode) return 0;
    let acc = 0;
    let found = false;
    let finalOffset = 0;

    function walk(node) {
      if (found) return;
      if (node === targetNode) {
        found = true;
        if (node.nodeType === Node.TEXT_NODE) {
          finalOffset = acc + Math.max(0, Math.min(targetOffset || 0, node.nodeValue.length));
        } else {
          let childAcc = 0;
          const children = node.childNodes;
          const limit = Math.min(targetOffset || 0, children.length);
          for (let i = 0; i < limit; i++) {
            const c = children[i];
            if (c.nodeType === Node.TEXT_NODE) childAcc += c.nodeValue.length;
            else if (c.nodeType === Node.ELEMENT_NODE) {
              if (c.classList?.contains('math-embed') || c.tagName === 'MATH-FIELD' || c.classList?.contains('cell-math-chip')) {
                const mf = c.querySelector?.('math-field') || (c.tagName === 'MATH-FIELD' ? c : null);
                const latex = c.getAttribute?.('data-latex') || mf?.getAttribute?.('data-latex') || mf?.value || '';
                childAcc += (latex ? `$${latex}$` : '⟨equation⟩').length;
              } else {
                childAcc += c.textContent.length;
              }
            }
          }
          finalOffset = acc + childAcc;
        }
        return;
      }

      if (node.nodeType === Node.TEXT_NODE) {
        acc += node.nodeValue.length;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.classList?.contains('math-embed') || node.tagName === 'MATH-FIELD' || node.classList?.contains('cell-math-chip')) {
          const mf = node.querySelector?.('math-field') || (node.tagName === 'MATH-FIELD' ? node : null);
          const latex = node.getAttribute?.('data-latex') || mf?.getAttribute?.('data-latex') || mf?.value || '';
          acc += (latex ? `$${latex}$` : '⟨equation⟩').length;
        } else {
          for (const child of node.childNodes) {
            walk(child);
            if (found) return;
          }
        }
      }
    }

    walk(el);
    return found ? finalOffset : acc;
  }

  function caretOffsetInEl(el, ev) {
    const mathEmbed = ev?.target?.closest?.('.math-embed, math-field');
    if (mathEmbed && el.contains(mathEmbed)) {
      return domOffsetOfNode(el, mathEmbed, 0);
    }
    let node = null, off = 0;
    if (ev && document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(ev.clientX, ev.clientY);
      if (p) { node = p.offsetNode; off = p.offset; }
    } else if (ev && document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(ev.clientX, ev.clientY);
      if (r) { node = r.startContainer; off = r.startOffset; }
    }
    if (!node || !el.contains(node)) {
      const sel = window.getSelection();
      if (sel && sel.anchorNode && el.contains(sel.anchorNode)) {
        node = sel.anchorNode;
        off = sel.anchorOffset;
      }
    }
    if (!node) return 0;
    return domOffsetOfNode(el, node, off);
  }
  // hover over a braille line → expand its cells on-demand
  brailleEl.addEventListener('pointerover', (e) => {
    const row = e.target.closest('.brl-row');
    if (row) expandRowCells(row);
  }, { passive: true });

  // click a braille cell → highlight its print word + the word's cells
  brailleEl.addEventListener('click', (e) => {
    const cellRow = e.target.closest('.brl-row[data-block]');   // a traced cell may sit in a row without data-block
    if (cellRow) expandRowCells(cellRow);
    let cell = e.target.closest('.bcell[data-char]');
    if (!cell && cellRow) {
      const rowCells = Array.from(cellRow.querySelectorAll('.bcell[data-char]'));
      if (rowCells.length > 0) {
        let closest = rowCells[0], minD = Infinity;
        rowCells.forEach((c) => {
          const r = c.getBoundingClientRect();
          const d = Math.abs(e.clientX - (r.left + r.width / 2));
          if (d < minD) { minD = d; closest = c; }
        });
        cell = closest;
      }
    }
    if (cell && cellRow) {
      const block = Number(cellRow.dataset.block);
      const rawUnit = cell.dataset.unit;
      const unit = (rawUnit !== undefined && rawUnit !== '' && !isNaN(Number(rawUnit))) ? Number(rawUnit) : 0;
      const text = cellText[`${block}:${unit}`];
      if (text != null) {
        const [s, en] = wordRangeAt(text, +cell.dataset.char);
        highlightWord(block, unit, s, en, null, 'braille');
        showRuleInfo(text.slice(s, en));
        return;
      }
    }
    const row = e.target.closest('.brl-row[data-block]');      // fallback: block-level (decoration/maths cells)
    if (row) {
      clearWordLink();
      const bIdx = Number(row.dataset.block);
      linkByBlock(bIdx, true);
      const text = cellText[`${bIdx}:0`];
      if (text) showRuleInfo(text.split(/\s+/)[0] || text);
      const pe = editorEl.querySelector(`[data-block-idx="${row.dataset.block}"]`);
      if (pe && !isElementVisibleIn(pe, editorEl)) {
        pe.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    // A line Emboss adds (no print of its own: the title, a running head, a page number …) says what it is and where to change it
    // (feedback 30 Sep item 10, Paul 1 Oct).
    const genRow = e.target.closest('.brl-row[data-row]');
    if (genRow) {
      const msg = describeGeneratedRow(Number(genRow.dataset.row));
      if (msg) {
        clearWordLink();
        const body = $id('ruleInfoBody');
        if (body) body.innerHTML = `<span class="ri-note generated-line-note" style="color:var(--ink)">${iconSvg('info-circle', 'icon icon-inline')} ${escapeHtml(msg)}</span>`;
        announce(msg);
      }
    }
  });
  // What a braille line with no print of its own is, from where it sits: on page 1 before the first block, the document title (BANA);
  // a page's first line, its running head / print page number (BANA) or page information line (UKAAF); a BANA page's last line, its
  // braille page number. Anything else Emboss added gets a general note. Null for a blank line.
  function describeGeneratedRow(r) {
    const rows = (lastTrace && lastTrace.rows) || [];
    const lines = String(lastBrf || '').split(/\r?\n/);
    const line = String(lines[r] ?? '').replace(/\f/g, '');
    if (!line.trim() || (rows[r] != null && rows[r] >= 0)) return null;
    const starts = Array.isArray(lastPageLineStarts) && lastPageLineStarts.length ? lastPageLineStarts : [0];
    let p = 0;
    while (p + 1 < starts.length && starts[p + 1] <= r) p++;
    const pageStart = starts[p], pageEnd = (p + 1 < starts.length ? starts[p + 1] : lines.length) - 1;
    const bana = ((lastFormatOpts && lastFormatOpts.mode) || settings.mode) === 'bana';
    const firstContent = rows.findIndex((x) => x != null && x >= 0);
    if (bana) {
      if (p === 0 && firstContent >= 0 && r < firstContent && lastModel && lastModel.title) return tOr('app.editor.generated_title', 'Document title. BANA puts the book\'s title at the top of the first braille page. Change it in the Title field above the text.');
      if (r === pageStart) return tOr('app.editor.generated_head', 'Running head and print page number.');
      if (r === pageEnd) return tOr('app.editor.generated_foot', 'Braille page number. Emboss numbers the braille pages itself.');
    } else if (r === pageStart) return tOr('app.editor.generated_ukaaf_head', 'Page information line.');
    return tOr('app.editor.generated_other', 'Emboss added this line as part of the braille layout. It has no print of its own.');
  }
  function handleMathFieldSelect(mf) {
    if (!mf) return false;
    try { if (typeof mf.focus === 'function' && document.activeElement !== mf) mf.focus(); } catch {}
    const resolved = resolveBlockUnit(mf);
    if (!resolved) return false;
    const { block, unit, unitEl } = resolved;
    const b = lastModel?.blocks?.[block];
    let segs = b?.segments;
    if (b?.type === 'list') segs = b?.items?.[unit]?.segments;
    else if ((b?.type === 'box' || b?.type === 'sidebar') && Array.isArray(b?.blocks)) {
      segs = b.blocks[unit]?.segments;
    }
    const mathEmbeds = Array.from(unitEl.querySelectorAll('.math-embed, math-field'));
    const distinctEmbeds = mathEmbeds.filter(m => m.classList.contains('math-embed') || !m.closest('.math-embed'));
    const clickedIdx = distinctEmbeds.findIndex(m => m === mf || m.contains(mf) || (mf.contains && mf.contains(m)));
    if (segs && clickedIdx >= 0) {
      let curPos = 0, mIdx = 0;
      for (const seg of segs) {
        if (seg.type === 'math') {
          const mLen = (seg.latex ? `$${seg.latex}$` : '⟨equation⟩').length;
          if (mIdx === clickedIdx) {
            lastCaretWordKey = `${block}:${unit}:${curPos}:${curPos + mLen}:math`;
            highlightWord(block, unit, curPos, curPos + mLen, null, 'editor');
            showRuleInfo(seg.latex ? `$${seg.latex}$` : '⟨equation⟩');
            mf.classList.add('math-hl');
            const wrap = mf.closest('.math-embed');
            if (wrap) wrap.classList.add('math-hl');
            refreshToolbar();
            return true;
          }
          mIdx++;
          curPos += mLen;
        } else {
          curPos += (seg.text || '').replace(/\s+/g, ' ').length;
        }
      }
    }
    clearWordLink();
    linkByBlock(block);
    lastCaretWordKey = `${block}:${unit}:math`;
    mf.classList.add('math-hl');
    const wrap = mf.closest('.math-embed');
    if (wrap) wrap.classList.add('math-hl');
    const val = mf.value || b?.latex || (mf.getValue ? mf.getValue() : '');
    if (val) showRuleInfo(`$${val}$`);
    refreshToolbar();
    return true;
  }

  // click a print word or math equation → highlight its braille cells
  editorEl.addEventListener('click', (e) => {
    const mf = e.target.closest('math-field') || mathFieldIn(e.target.closest('.math-embed')) || (e.composedPath && e.composedPath().find(el => el.tagName === 'MATH-FIELD'));
    if (mf && handleMathFieldSelect(mf)) {
      refreshToolbar(e.target);
      return;
    }
    // A table cell has its own mousedown/focus/pointerup/keyup handlers (handleTableCellEvent,
    // via makeTableCell) that already resolve the exact cell and word range. resolveBlockUnit
    // has no notion of a table cell — for any click inside one it falls through to its default
    // (unit 0, unitEl = the whole table's container), which then clobbers the correct highlight
    // that pointerup/focus just set, always landing on the table's first cell/word and letting
    // the caret jump there too. Skip this generic handler for table cells; syncCaretWithBraille
    // and describeCaretWord already carry the equivalent isTableCellEl guard.
    if (e.target.closest && e.target.closest('.table-cell-input')) {
      refreshToolbar(e.target);
      return;
    }

    const resolved = resolveBlockUnit(e.target);
    if (!resolved) {
      refreshToolbar(e.target);
      return;
    }
    const { block, unit, unitEl } = resolved;
    const text = cellText[`${block}:${unit}`];
    if (text == null || !text.trim()) {
      clearWordLink();
      linkByBlock(block);
      refreshToolbar(e.target);
      return;
    }

    const offset = domToModel(unitEl, caretOffsetInEl(unitEl, e), text);
    const [s, en] = wordRangeAt(text, offset);
    highlightWord(block, unit, s, en, offset, 'editor');
    showRuleInfo(text.slice(s, en));
    refreshToolbar(e.target);
  });

  editorEl.addEventListener('pointerup', (e) => {
    refreshToolbar(e.target);
  });

  editorEl.addEventListener('focusin', (e) => {
    const mf = e.target.closest('math-field') || mathTargetFor(e.target.closest('.math-embed')) || (e.composedPath && e.composedPath().find(el => el.tagName === 'MATH-FIELD'));
    if (mf) handleMathFieldSelect(mf);
    refreshToolbar(e.target);
  });

  // Keyboard equivalent of clicking a word: describe the braille for the word at the
  // caret (highlights it + announces the contraction) — the linking/rule transparency
  // without a mouse. Bound to Ctrl/⌘+Shift+D.
  function domOffsetInEl(el, node, offset) {
    return domOffsetOfNode(el, node, offset);
  }

  let lastCaretWordKey = '';
  let caretSyncTimer = null;
  // Is the word the caret is on still the one the page has lit? (The Highlight's Range is attached to the text and reads as that word.)
  function caretHighlightIsLive(word) {
    if (!HL_API) return true;
    const h = CSS.highlights.get('link-word');
    if (!h) return false;
    const rs = [...h];
    if (rs.length !== 1) return false;
    const r = rs[0];
    if (!r.startContainer || !r.startContainer.isConnected || r.collapsed) return false;
    return r.toString().replace(/\s+/g, ' ').trim() === String(word).replace(/\s+/g, ' ').trim() || /\$/.test(String(word));
  }
  // The caret has left an equation: drop its highlight and forget it was the last thing picked out, so the next caret move links the word it lands on.
  function leaveMathHighlight(mf) {
    try { mf.classList.remove('math-hl'); mf.closest('.math-embed')?.classList.remove('math-hl'); } catch { /* detached */ }
    if (lastCaretWordKey && lastCaretWordKey.endsWith(':math')) lastCaretWordKey = '';
  }

  function syncCaretWithBraille(immediate = false) {
    const doSync = () => {
      const active = document.activeElement;
      if (active && (active.tagName === 'MATH-FIELD' || active.closest?.('math-field'))) {
        const mf = active.tagName === 'MATH-FIELD' ? active : active.closest('math-field');
        handleMathFieldSelect(mf);
        return;
      }
      if (isTableCellEl(active)) {
        const unit = Number(active.dataset.unit || 0);
        handleTableCellEvent(active, unit);
        return;
      }
      // An equation was picked out (by a click, or the caret was in it) and the page still shows it. Leave it alone while the keyboard is somewhere
      // else (a button, a dialog) — but once the keyboard is back in the text (the arrow keys left the equation), the caret's word takes over:
      // returning here then left the equation lit, with the word after it lit as well, while the arrow keys went on through the text (item 10).
      if (lastCaretWordKey && lastCaretWordKey.endsWith(':math') && document.activeElement !== editorEl) {
        const currentMathHl = editorEl.querySelector('.math-hl');
        if (currentMathHl) return;
      }
      // A selected picture, table or graphic (a node selection, feedback item 9): link its own braille lines. The page's text cursor
      // is then at the start of the document, and reading it highlighted the first word there, as if Delete would act on it.
      let nodeSelBlock = null, nodeSelected = false;
      editor.getEditorState().read(() => {
        const ls = $getSelection();
        if (!$isNodeSelection(ls)) return;
        nodeSelected = true;
        const n = ls.getNodes()[0];
        const top = n && typeof n.getTopLevelElement === 'function' ? (n.getTopLevelElement() || n) : n;
        const i = top ? getLastKeys().indexOf(top.getKey()) : -1;
        if (i >= 0) nodeSelBlock = i;
      });
      if (nodeSelected) {
        clearWordLink();
        if (nodeSelBlock != null) linkByBlock(nodeSelBlock, false);
        lastCaretWordKey = null;
        showIdleStatus();
        return;
      }
      const sel = window.getSelection();
      if (!sel || !sel.anchorNode || !editorEl.contains(sel.anchorNode)) return;
      const node = sel.anchorNode;
      let targetChild = null;
      if (node.nodeType === 1 && typeof sel.anchorOffset === 'number' && sel.anchorOffset < node.childNodes.length) {
        targetChild = node.childNodes[sel.anchorOffset];
      }
      const target = targetChild || node;
      const mf = (target.nodeType === 1 ? target : target.parentElement)?.closest?.('math-field') || mathTargetFor((target.nodeType === 1 ? target : target.parentElement)?.closest?.('.math-embed')) || (target.tagName === 'MATH-FIELD' ? target : null);
      if (mf) {
        handleMathFieldSelect(mf);
        return;
      }
      const resolved = resolveBlockUnit(target);
      if (!resolved) {
        // The caret is somewhere that has no word (a card, the page's own edge): the last word's highlight must not stay behind (item 10).
        if (lastCaretWordKey && (activeWordHighlight || (HL_API && CSS.highlights.has('link-word')))) { clearWordLink(); lastCaretWordKey = ''; }
        return;
      }
      const { block, unit, unitEl } = resolved;
      const text = cellText[`${block}:${unit}`];
      if (text == null || !text.trim()) {
        clearWordLink();
        linkByBlock(block, false);
        lastCaretWordKey = `${block}:${unit}:empty`;
        return;
      }
      const offset = domToModel(unitEl, domOffsetInEl(unitEl, node, sel.anchorOffset), text);
      const [s, en] = wordRangeAt(text, offset);
      const wordKey = `${block}:${unit}:${s}:${en}:${offset}`;
      if (wordKey === lastCaretWordKey && caretHighlightIsLive(text.slice(s, en))) return;   // the same word, and still lit: nothing to do (a stale or dropped highlight is made again)
      lastCaretWordKey = wordKey;
      highlightWord(block, unit, s, en, offset, 'caret');
      showRuleInfo(text.slice(s, en));
    };

    if (caretSyncTimer) cancelAnimationFrame(caretSyncTimer);
    if (immediate) {
      doSync();
    } else {
      caretSyncTimer = requestAnimationFrame(doSync);
    }
  }

  function describeCaretWord() {
    const active = document.activeElement;
    if (isTableCellEl(active)) {
      const unit = Number(active.dataset.unit || 0);
      handleTableCellEvent(active, unit);
      const be = active.closest('[data-block-idx]');
      const block = be ? Number(be.dataset.blockIdx) : 0;
      const text = cellText[`${block}:${unit}`] || flatSegText(cellHtmlToSegments(active.innerHTML));
      const [s, en] = wordRangeAt(text, tableCellCaretOffset(active));
      announce(lastRuleSpoken || text.slice(s, en));
      return;
    }
    const sel = window.getSelection();
    const node = sel && sel.anchorNode;
    if (!node || !editorEl.contains(node)) { announce(t('app.editor.caret_first')); return; }
    let targetChild = null;
    if (node.nodeType === 1 && typeof sel.anchorOffset === 'number' && sel.anchorOffset < node.childNodes.length) {
      targetChild = node.childNodes[sel.anchorOffset];
    }
    const target = targetChild || node;
    const resolved = resolveBlockUnit(target);
    if (!resolved) { announce(t('app.editor.caret_first')); return; }
    const { block, unit, unitEl } = resolved;
    const text = cellText[`${block}:${unit}`];
    if (text == null) { announce(t('app.editor.no_mapping')); return; }
    const [s, en] = wordRangeAt(text, domToModel(unitEl, domOffsetInEl(unitEl, node, sel.anchorOffset), text));
    highlightWord(block, unit, s, en, null, 'caret');
    showRuleInfo(text.slice(s, en));
    announce(lastRuleSpoken || text.slice(s, en));
  }

  const getCellText = () => cellText;
  const getActiveWordHighlight = () => activeWordHighlight;
  const getActiveCaretLine = () => activeCaretLine;
  const getActiveCaretCol = () => activeCaretCol;

  return {
    HL_API, setHl, delHl, buildCellText, getCellText, printUnitEl, handleTableCellEvent, wordRangeAt, alignPrint, domToModel, charRangeInEl, domOffsetOfNode,
    applyExplanationBarVisibility, typingHold, noteTyping, showIdleStatus, clearWordLink, highlightWord, showRuleInfo, handleMathFieldSelect, leaveMathHighlight,
    syncCaretWithBraille, describeCaretWord, getActiveWordHighlight, getActiveCaretLine, getActiveCaretCol,
  };
}
