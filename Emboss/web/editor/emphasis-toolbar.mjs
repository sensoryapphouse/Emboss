// ---- toolbar: emphasis ----
// Bold, Italic, Underline and Strikethrough (UEB 9.5.1 crossed-out text) buttons, the table-cell selection keeping (a cell's DOM selection is lost the instant focus
// moves to a button), and the script typeform (K5, UEB section 9: toggleScriptFormat, the Script button). Moved out of editor.mjs unchanged apart from indentation and
// the two getter calls named below (R33 step 19, docs/editor-split-plan.md section 23; Paul's decision D-R7, 28 Nov 2026). editor.mjs calls createEmphasisToolbar()
// where this code stood, so every button listener is registered at the same point and in the same order as before; nothing is returned.
// What editor.mjs hands in (all defined before the call, or hoisted function declarations):
//   editor, announce, refreshToolbar            the Lexical editor, the screen-reader announcer, the toolbar refresh
//   isTableCellEl, applyCellFormat, applyCellScriptFormat   the table-cell widget's helpers (they stay with the table cells)
//   $isTextNode                                 editor.mjs's instanceof test (the same function its own code uses)
//   getLastActiveTableCellInput                 a getter: editor.mjs assigns `lastActiveTableCellInput` in the table-cell widget (`let`)
//   getLastActiveEditorSelection                a getter: editor.mjs assigns `lastActiveEditorSelection` in the caret code (`let`)
// Changed beyond indentation: `lastActiveTableCellInput` is read as `getLastActiveTableCellInput()` and `lastActiveEditorSelection` as
// `getLastActiveEditorSelection()` (each read at the same moment as before, so the values are the same).

import { $getSelection, $isRangeSelection, $getNodeByKey, FORMAT_TEXT_COMMAND } from '/web/editor/vendor-lexical.mjs';
import { SCRIPT_STYLE, hasScript, transcriberTfOf, transcriberTfStyle } from '/web/editor/build-model.mjs';
import { t } from '/web/i18n.mjs';

const $id = (id) => document.getElementById(id);

export function createEmphasisToolbar({ editor, announce, refreshToolbar, isTableCellEl, applyCellFormat, applyCellScriptFormat, $isTextNode, getLastActiveTableCellInput, getLastActiveEditorSelection, askText = null, typeformMeaning = null }) {
  function fmtBtn(id, format, label, cellFormat = (cell) => applyCellFormat(cell, format)) {   // cellFormat: how a table cell takes it (WL3: grade 1 has no execCommand)
    $id(id).addEventListener('click', () => {
      const active = document.activeElement;
      if (isTableCellEl(active)) {
        cellFormat(active);
        announce(label + ' toggled');
        return;
      }
      if (getLastActiveTableCellInput() && document.contains(getLastActiveTableCellInput()) && (getLastActiveTableCellInput() === document.activeElement || document.activeElement === $id(id))) {
        cellFormat(getLastActiveTableCellInput());
        announce(label + ' toggled');
        return;
      }
      let caretInWord = null;   // a plain caret inside a word: where in the word it was (the word is formatted; the caret goes back there)
      editor.update(() => {
        let sel = $getSelection();
        if (!sel && getLastActiveEditorSelection()?.anchorKey) {
          const node = $getNodeByKey(getLastActiveEditorSelection().anchorKey);
          if (node && $isTextNode(node)) {
            sel = node.select(getLastActiveEditorSelection().anchorOffset, getLastActiveEditorSelection().focusOffset);
            // F12-9: a selection over several text nodes comes back whole (a menu item pressed from the keyboard has taken the focus from the text)
            const fnode = getLastActiveEditorSelection().focusKey ? $getNodeByKey(getLastActiveEditorSelection().focusKey) : null;
            if (fnode && $isTextNode(fnode) && !fnode.is(node)) sel.focus.set(fnode.getKey(), Math.min(getLastActiveEditorSelection().focusOffset ?? 0, fnode.getTextContentSize()), 'text');
          }
        }
        if ($isRangeSelection(sel) && sel.isCollapsed()) {
          let anchorNode = sel.anchor.getNode();
          let offset = sel.anchor.offset;
          if (sel.anchor.type === 'element' && anchorNode && typeof anchorNode.getChildren === 'function') {
            const children = anchorNode.getChildren();
            const childIdx = Math.min(offset, Math.max(0, children.length - 1));
            const child = children[childIdx] || children[0];
            if (child && $isTextNode(child)) {
              anchorNode = child;
              offset = 0;
            }
          }
          if (anchorNode && $isTextNode(anchorNode)) {
            const text = anchorNode.getTextContent();
            let start = Math.min(offset, text.length), end = start;
            while (start > 0 && /[\w'-]/.test(text[start - 1])) start--;
            while (end < text.length && /[\w'-]/.test(text[end])) end++;
            if (end > start) {
              caretInWord = offset - start;
              sel.setTextNodeRange(anchorNode, start, anchorNode, end);
            }
          }
        }
      });
      editor.dispatchCommand(FORMAT_TEXT_COMMAND, format);
      // As a word processor does (18 Oct 2026, Paul: Backspace "deletes the wrong thing"): the whole word is formatted but the caret goes back
      // to where it was - the word was left selected, and the next Backspace deleted all of it.
      if (caretInWord != null) editor.update(() => {
        const s2 = $getSelection();
        if (!$isRangeSelection(s2) || s2.isCollapsed()) return;
        const first = s2.isBackward() ? s2.focus : s2.anchor;
        const node = first.getNode();
        if (!$isTextNode(node)) return;
        const o = Math.min(first.offset + caretInWord, node.getTextContentSize());
        s2.anchor.set(node.getKey(), o, 'text');
        s2.focus.set(node.getKey(), o, 'text');
      });
      editor.focus();
      refreshToolbar();
      editor.getEditorState().read(() => {
        const s = $getSelection();
        announce(label + (($isRangeSelection(s) && s.hasFormat(format)) ? ' on' : ' off'));
      });
    });
  }
  fmtBtn('btnBold', 'bold', 'Bold'); fmtBtn('btnItalic', 'italic', 'Italic'); fmtBtn('btnUnderline', 'underline', 'Underline');
  // F12-9 (Paul, 10 Dec 2026): Superscript and Subscript, Lexical's own 'superscript' / 'subscript' text formats (it keeps the two apart: one turns the other off).
  // build-model's scriptMarked brackets such a node's text with the level markers (format/text-style.mjs SCRIPT_MARKS), which the braille step turns into the
  // UEB level indicators (RUEB 3.24) and a save writes as <sup> / <sub>. Ctrl/Cmd+. and Ctrl/Cmd+, (editor.mjs) click these two items.
  fmtBtn('btnSuperscript', 'superscript', 'Superscript'); fmtBtn('btnSubscript', 'subscript', 'Subscript');
  // UEB 9.5.1: crossed-out text, the first transcriber-defined typeform — same fmtBtn shape as
  // bold/italic/underline (Lexical's built-in 'strikethrough' format; document.execCommand
  // supports it too, so applyCellFormat's table-cell path works unchanged).
  fmtBtn('btnStrike', 'strikethrough', 'Strikethrough');
  // WL3 (Willow, via Greg; Paul, 4 Dec 2026): Grade 1 - the word or passage is brailled uncontracted, with the grade 1 indicators
  // format/document.mjs works out (RUEB section 5). It is Lexical's own 'code' text format, the mark an imported uncontracted run
  // (a NIMAS <code class="uncontracted">, a Word or Markdown code run) already has - shown as a dotted underline and a small 1 (.ed-g1).
  // In a table cell it is the cell's own `cell-code` span (format/cell-dom.mjs reads it back as uncontracted).
  fmtBtn('btnGrade1', 'code', 'Grade 1', (cell) => applyCellScriptFormat(cell, 'cell-code'));
  // A table cell's DOM selection (unlike a Lexical selection) is lost the instant focus
  // moves to the button, so keep focus in the cell on mousedown — the click still fires
  // fmtBtn's handler right afterwards, with the cell's selection still intact.
  ['btnBold', 'btnItalic', 'btnUnderline', 'btnStrike', 'btnScript', 'btnSuperscript', 'btnSubscript', 'btnGrade1'].forEach((id) => {
    $id(id)?.addEventListener('mousedown', (e) => { if (isTableCellEl(document.activeElement)) e.preventDefault(); });
  });

  // K5 / UEB §9 script typeform: unlike fmtBtn's bold/italic/underline/strikethrough, which all
  // dispatch Lexical's own FORMAT_TEXT_COMMAND, script has no Lexical format bit to dispatch
  // (see SCRIPT_STYLE/hasScript, defined below with the other CSS-custom-property runs). This
  // walks the selection's own text nodes, splitting any node the selection only partly covers —
  // FORMAT_TEXT_COMMAND does the equivalent split internally for Lexical's own format bits, but
  // there is nothing built in for a style property, so it is reimplemented here, once.
  function $scriptSelectionTextNodes(sel) {
    if (sel.isCollapsed()) return [];
    const isBackward = sel.isBackward();
    const startPoint = isBackward ? sel.focus : sel.anchor;
    const endPoint = isBackward ? sel.anchor : sel.focus;
    const startNode = startPoint.getNode();
    const endNode = endPoint.getNode();
    if (startNode.is(endNode) && $isTextNode(startNode)) {
      const lo = Math.min(startPoint.offset, endPoint.offset);
      const hi = Math.max(startPoint.offset, endPoint.offset);
      if (lo === hi) return [];
      const size = startNode.getTextContentSize();
      if (lo === 0 && hi === size) return [startNode];
      const offsets = [lo, hi].filter((o) => o > 0 && o < size);
      const parts = startNode.splitText(...offsets);
      return [lo > 0 ? parts[1] : parts[0]];
    }
    const nodes = sel.getNodes().filter($isTextNode);
    if (!nodes.length) return [];
    // A selection that starts at the very END of a text node, or ends at the very START of one, does not take in any of that node
    // (WebKit often reports a selection starting after "The " rather than before "red"); before 4 Dec 2026 such a node was marked whole.
    if (nodes.length > 1 && nodes[0].is(startNode) && startPoint.offset >= startNode.getTextContentSize()) nodes.shift();
    if (nodes.length > 1 && nodes[nodes.length - 1].is(endNode) && endPoint.offset === 0) nodes.pop();
    if (nodes[0].is(startNode) && startPoint.offset > 0 && startPoint.offset < startNode.getTextContentSize()) {
      nodes[0] = startNode.splitText(startPoint.offset)[1];
    }
    const lastIdx = nodes.length - 1;
    if (nodes[lastIdx].is(endNode) && endPoint.offset > 0 && endPoint.offset < endNode.getTextContentSize()) {
      nodes[lastIdx] = endNode.splitText(endPoint.offset)[0];
    }
    return nodes.filter((n) => n.getTextContent().length > 0);
  }
  function $setScriptStyle(node, on) {
    const cur = (typeof node.getStyle === 'function' ? node.getStyle() || '' : '').replace(/--bana-script\s*:\s*1;?\s*/g, '').trim();
    node.setStyle(on ? [cur, SCRIPT_STYLE].filter(Boolean).join(' ') : cur);
  }
  function toggleScriptFormat() {
    const active = document.activeElement;
    if (isTableCellEl(active)) {
      applyCellScriptFormat(active);
      announce(t('ui.script_toggled'));
      return;
    }
    let turnedOn = null;
    editor.update(() => {
      const sel = $getSelection();
      if (!$isRangeSelection(sel)) return;
      const nodes = $scriptSelectionTextNodes(sel);
      if (!nodes.length) return;
      const allOn = nodes.every((n) => hasScript(n));
      turnedOn = !allOn;
      nodes.forEach((n) => $setScriptStyle(n, turnedOn));
    });
    editor.focus();
    refreshToolbar();
    if (turnedOn !== null) announce(t(turnedOn ? 'ui.script_on' : 'ui.script_off'));
  }
  $id('btnScript')?.addEventListener('click', () => toggleScriptFormat());

  // ---- WL4 (Willow, via Greg; Paul, 4 Dec 2026): the transcriber's own transcriber-defined typeforms, UEB 9.5.1 ----
  // The more-formatting menu's (F12-9; before, the Layout menu's) Third / Fourth / Fifth typeform items mark the selection (or the word at the caret) with slot 3, 4 or 5 - the node's
  // --bana-ttf style, which build-model reads as segment.transcriberTypeform 'trans3'..'trans5' (slots 1 and 2 are Emboss's own: hyperlink and
  // crossed-out text). Chosen again on text that has it, it comes off. A slot with no print meaning yet asks for one first (UEB 9.5.1 has it
  // listed on the Special Symbols page); the meaning is the document's ttfNMeaning, also in Settings > This document.
  const ORD = { 3: 'Third', 4: 'Fourth', 5: 'Fifth' };
  const $ttfStyle = (node, ttf) => {
    const cur = (typeof node.getStyle === 'function' ? node.getStyle() || '' : '').replace(/--bana-ttf\s*:\s*[a-z0-9-]+;?\s*/g, '').trim();
    node.setStyle([cur, transcriberTfStyle(ttf)].filter(Boolean).join(' '));
  };
  // The editor's selection, or the one it had before the menu took the focus; a caret in a word widens to the word (as the emphasis buttons do).
  function $selectionForMark() {
    let sel = $getSelection();
    const last = getLastActiveEditorSelection();
    if (!$isRangeSelection(sel) && last?.anchorKey) {
      const a = $getNodeByKey(last.anchorKey), f = $getNodeByKey(last.focusKey || last.anchorKey);
      if (a && f && $isTextNode(a) && $isTextNode(f)) {
        sel = a.select(last.anchorOffset, last.anchorOffset);   // as fmtBtn does (this Lexical bundle has no $createRangeSelection)
        sel.focus.set(f.getKey(), last.focusOffset ?? last.anchorOffset, 'text');
      }
    }
    if (!$isRangeSelection(sel)) return null;
    if (sel.isCollapsed() && $isTextNode(sel.anchor.getNode())) {
      const node = sel.anchor.getNode(), text = node.getTextContent();
      let s = Math.min(sel.anchor.offset, text.length), e = s;
      while (s > 0 && /[\w'-]/.test(text[s - 1])) s--;
      while (e < text.length && /[\w'-]/.test(text[e])) e++;
      if (e > s) sel.setTextNodeRange(node, s, node, e);
    }
    return sel;
  }
  function slotState() {
    const on = { 3: false, 4: false, 5: false };
    editor.getEditorState().read(() => {
      const sel = $getSelection();
      if (!$isRangeSelection(sel)) {                       // the menu took the selection (WebKit): the caret's node as it was
        const last = getLastActiveEditorSelection();
        let n = last && last.anchorKey ? $getNodeByKey(last.anchorKey) : null;
        if (n && $isTextNode(n) && last.anchorOffset >= n.getTextContentSize() && $isTextNode(n.getNextSibling())) n = n.getNextSibling();   // at the end of "The ": the next node
        if (n && $isTextNode(n)) for (const k of [3, 4, 5]) on[k] = transcriberTfOf(n) === `trans${k}`;
        return;
      }
      // the nodes the selection really covers (not one it only touches at an edge), read without splitting anything
      const first = sel.isBackward() ? sel.focus : sel.anchor, last = sel.isBackward() ? sel.anchor : sel.focus;
      const tns = sel.getNodes().filter($isTextNode).filter((x, i, all) => !(all.length > 1 && ((i === 0 && x.getKey() === first.key && first.offset >= x.getTextContentSize()) || (i === all.length - 1 && x.getKey() === last.key && last.offset === 0))));
      for (const n of [3, 4, 5]) on[n] = tns.length > 0 && tns.every((x) => transcriberTfOf(x) === `trans${n}`);
    });
    return on;
  }
  function labelSlots() {
    const on = slotState();
    for (const n of [3, 4, 5]) {
      const item = $id(`btnTtf${n}`); if (!item) continue;
      const meaning = typeformMeaning?.get(n) || '';
      const text = meaning ? t('app.layout_menu.ttf_named', { ord: t(`app.layout_menu.ttf_ord_${n}`), meaning }) : t('app.layout_menu.ttf_unnamed', { ord: t(`app.layout_menu.ttf_ord_${n}`) });
      const lbl = item.querySelector('.ttf-lbl'); if (lbl && lbl.textContent !== text) lbl.textContent = text;
      item.setAttribute('aria-label', text);
      item.setAttribute('aria-checked', String(on[n]));
    }
  }
  async function markTypeform(n) {
    if (!typeformMeaning) return;
    if (!typeformMeaning.get(n)) {
      if (!askText) return;
      const meaning = await askText({ title: t('app.layout_menu.ttf_ask_title', { ord: t(`app.layout_menu.ttf_ord_${n}`) }), label: t('app.layout_menu.ttf_ask_label'), hint: t('app.layout_menu.ttf_ask_hint'), okLabel: t('app.layout_menu.ttf_ask_ok') });
      if (!meaning || !meaning.trim()) { editor.focus(); return; }
      typeformMeaning.set(n, meaning.trim());
    }
    let turnedOn = null;
    editor.update(() => {
      const sel = $selectionForMark();
      if (!sel) return;
      const nodes = $scriptSelectionTextNodes(sel);
      if (!nodes.length) return;
      turnedOn = !nodes.every((x) => transcriberTfOf(x) === `trans${n}`);
      nodes.forEach((x) => $ttfStyle(x, turnedOn ? `trans${n}` : null));
    });
    editor.focus();
    refreshToolbar();
    if (turnedOn !== null) announce(t(turnedOn ? 'app.layout_menu.ttf_on' : 'app.layout_menu.ttf_off', { ord: t(`app.layout_menu.ttf_ord_${n}`), meaning: typeformMeaning.get(n) }));
  }
  for (const n of [3, 4, 5]) $id(`btnTtf${n}`)?.addEventListener('click', () => { markTypeform(n); });
  // The items' words and ticks are brought up to date each time the more-formatting menu opens (F12-9: they were in the Layout menu).
  const typeformDropdown = $id('typeformDropdown');
  if (typeformDropdown) new MutationObserver(() => { if (!typeformDropdown.hidden) labelSlots(); }).observe(typeformDropdown, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('i18n:localechange', () => labelSlots());   // the words come from the language file, which may load after this runs
  labelSlots();
}
