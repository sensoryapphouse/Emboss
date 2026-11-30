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
import { SCRIPT_STYLE, hasScript } from '/web/editor/build-model.mjs';
import { t } from '/web/i18n.mjs';

const $id = (id) => document.getElementById(id);

export function createEmphasisToolbar({ editor, announce, refreshToolbar, isTableCellEl, applyCellFormat, applyCellScriptFormat, $isTextNode, getLastActiveTableCellInput, getLastActiveEditorSelection }) {
  function fmtBtn(id, format, label) {
    $id(id).addEventListener('click', () => {
      const active = document.activeElement;
      if (isTableCellEl(active)) {
        applyCellFormat(active, format);
        announce(label + ' toggled');
        return;
      }
      if (getLastActiveTableCellInput() && document.contains(getLastActiveTableCellInput()) && (getLastActiveTableCellInput() === document.activeElement || document.activeElement === $id(id))) {
        applyCellFormat(getLastActiveTableCellInput(), format);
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
  // UEB 9.5.1: crossed-out text, the first transcriber-defined typeform — same fmtBtn shape as
  // bold/italic/underline (Lexical's built-in 'strikethrough' format; document.execCommand
  // supports it too, so applyCellFormat's table-cell path works unchanged).
  fmtBtn('btnStrike', 'strikethrough', 'Strikethrough');
  // A table cell's DOM selection (unlike a Lexical selection) is lost the instant focus
  // moves to the button, so keep focus in the cell on mousedown — the click still fires
  // fmtBtn's handler right afterwards, with the cell's selection still intact.
  ['btnBold', 'btnItalic', 'btnUnderline', 'btnStrike', 'btnScript'].forEach((id) => {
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
}
