// Six-key (Perkins) braille input: S D F = dots 3 2 1, J K L = dots 4 5 6, chorded like a Perkins brailler, and what a typed cell does to the
// document (X9 / W16: it extends a six-key run, or replaces the selection and keeps the print it replaced, "Put the print back"), with the floating
// run box (sixkey-box.mjs) and its keyboard shortcut. Moved out of editor.mjs unchanged (R33 step 7, docs/editor-split-plan.md section 11; Paul's
// decision D-R7, 28 Nov 2026). It reaches the settings through editor-state.mjs (setSettings; never assigned here) and imports the
// Lexical helpers, the braille-table helpers, `t`, and the six-key print helpers itself. What editor.mjs hands to createSixKeyInput()
// (everything else in editor.mjs the moved code touches):
//   editor, editorEl                       the Lexical editor and its contenteditable (constants, defined before the call)
//   $createSixKeyNode, $isSixKeyNode       the SixKeyNode helpers (the node class stays in editor.mjs until the nodes move)
//   $isMathNode, $createMathNode           the MathNode helpers (same reason)
//   $isTextNode, $isElementNode            editor.mjs's two instanceof/duck-type tests (the same functions its own code uses)
//   $createLineBreakNode, $isLineBreakNode Lexical's core line-break node, which editor.mjs reads from the editor's registered nodes
//   getActiveTable                         the CURRENT `activeTable` (editor.mjs reassigns it, so a getter)
//   noteTyping, typingHold, showIdleStatus the explanation bar's typing hold and idle text (hoisted function declarations)
//   announce, tOr                          screen-reader announcement and text-or-default
// createSixKeyInput is called once, where this code used to sit in editor.mjs, and registers the same listeners in the same order as before
// (keydown and keyup in the capture phase, focusout, the button's click, the box's update listener, the Ctrl/Cmd+Alt+P key). It returns what
// editor.mjs still uses: toggleSixKey (start-up restores the saved state), applySixKeyInput (start-up) and sixkeyBox (the explanation bar
// asks it `barOwned()`; editor.mjs keeps it in a `let sixkeyBox`, read by showIdleStatus, and sets the `window.__sixkeyBox` test hook).
import { $getSelection, $isRangeSelection, $getNodeByKey, $createTextNode } from '/web/editor/vendor-lexical.mjs';
import { capturePrint, normalizePrint } from '/input/sixkey-runs.mjs';   // X9 / W16: six-key braille runs keep the print they replaced
import { initSixkeyBox } from '/web/editor/sixkey-box.mjs';
import { makeTranslators } from '/web/braille-table.mjs';
import { unicodeBrailleToBrf } from '/engine/brf-ascii.mjs';
import { saveSettings } from '/web/settings.mjs';
import { t } from '/web/i18n.mjs';
import * as louis from '/engine/louis-browser.mjs';
import { setSettings } from '/web/editor/editor-state.mjs';

const $id = (id) => document.getElementById(id);

export function createSixKeyInput({
  editor, editorEl, $createSixKeyNode, $isSixKeyNode, $isMathNode, $createMathNode, $isTextNode, $isElementNode, $createLineBreakNode, $isLineBreakNode,
  getActiveTable, noteTyping, typingHold, showIdleStatus, announce, tOr,
}) {
  // S D F = dots 3 2 1 (left hand), J K L = dots 4 5 6 (right hand), chorded like a
  // Perkins brailler. Directly inserts Unicode Braille cells (U+2800..U+28FF) into the
  // document without back-translating, preserving the exact typed dot patterns.
  const SK_DOT = { KeyF: 0x01, KeyD: 0x02, KeyS: 0x04, KeyJ: 0x08, KeyK: 0x10, KeyL: 0x20 };
  let sixKeyOn = false;
  let skChord = 0;                 // dots accumulated in the in-progress chord
  const skHeld = new Set();        // physical keys currently down in this chord

  // X9 / W16 (Paul, 4 Nov 2026): what a six-key cell does to the document.
  //  - Typed at (or inside) a six-key run: it extends that run.
  //  - Typed over a selection: the selection goes and the cell starts a new run that keeps the print it replaced (text, equations, or an earlier
  //    run's own print when that whole run was selected), so the writer can see it and put it back (Put the print back).
  //  - Typed anywhere else: it starts a new run with no print.
  // A space typed at the end of a run stays in the run; a space anywhere else is an ordinary space.
  const UNEDITABLE_EQ = '\\text{[equation]}';
  function $selectTextEnd(n) { const l = n.getTextContentSize(); n.select(l, l); }
  function $sixkeyRunAtCaret(sel) {
    const a = sel.anchor, an = a.getNode();
    if ($isSixKeyNode(an)) return { node: an, offset: a.offset };
    if (a.type === 'element') {
      const prev = an.getChildAtIndex(a.offset - 1);
      if ($isSixKeyNode(prev)) return { node: prev, offset: prev.getTextContentSize() };
    } else if ($isTextNode(an) && a.offset === 0) {
      const prev = an.getPreviousSibling();
      if ($isSixKeyNode(prev)) return { node: prev, offset: prev.getTextContentSize() };
    }
    return null;
  }
  function $selectedPrint(sel) {
    const nodes = sel.getNodes();
    const [start, end] = sel.isBackward() ? [sel.focus, sel.anchor] : [sel.anchor, sel.focus];
    const pieces = [];
    for (const n of nodes) {
      if ($isMathNode(n)) {
        const latex = (n.getLatex() || '').trim();
        pieces.push({ latex: latex === UNEDITABLE_EQ ? '' : latex, mathml: n.getSourceMathml() || undefined });
      } else if ($isLineBreakNode(n)) pieces.push({ text: '\n' });
      else if ($isTextNode(n)) {
        const full = n.getTextContent().replace(/​/g, '');
        const from = start.type === 'text' && n.is(start.getNode()) ? start.offset : 0;
        const to = end.type === 'text' && n.is(end.getNode()) ? end.offset : n.getTextContentSize();
        const text = n.getTextContent().slice(from, to).replace(/​/g, '');
        pieces.push($isSixKeyNode(n) ? { run: true, text, print: n.getPrint(), whole: text === full } : { text });
      } else if ($isElementNode(n)) { if (n.isInline && n.isInline()) continue; return null; }   // a whole block (or more) selected: nothing kept
      else return null;                                  // a picture, table ...: not print text
    }
    return capturePrint(pieces);
  }
  function $sixkeyInsert(text, spaceOnly = false) {
    const sel = $getSelection();
    if (!$isRangeSelection(sel)) return;
    if (!sel.isCollapsed()) {
      if (spaceOnly) { sel.insertText(text); return; }
      const print = $selectedPrint(sel);
      const format = sel.format, style = sel.style;
      sel.removeText();
      const after = $getSelection();
      if (!$isRangeSelection(after)) return;
      const run = $sixkeyRunAtCaret(after);               // the selection ended inside a run: with no print to keep, the cell joins what is left of it
      if (run && !print) { run.node.select(run.offset, run.offset); run.node.spliceText(run.offset, 0, text, true); return; }
      const node = $createSixKeyNode(text, print).setFormat(format).setStyle(style);
      after.insertNodes([node]);
      $selectTextEnd(node);
      return;
    }
    const run = $sixkeyRunAtCaret(sel);
    if (run) { run.node.select(run.offset, run.offset); run.node.spliceText(run.offset, 0, text, true); return; }
    if (spaceOnly) { sel.insertText(text); return; }
    const node = $createSixKeyNode(text).setFormat(sel.format).setStyle(sel.style);
    sel.insertNodes([node]);
    $selectTextEnd(node);
  }
  function skInsert(text) { editor.update(() => $sixkeyInsert(text, text === ' ')); }
  // Put the print back (B1): the run's typed braille is replaced by the print (text, equations) it replaced, as one change (one undo step), the caret after it.
  function putPrintBack(key) {
    let done = false;
    window.__flushHistorySnapshot?.();                     // what was typed so far is its own undo step: undo brings the braille back
    editor.update(() => {
      const node = $getNodeByKey(key);
      if (!$isSixKeyNode(node) || !node.isAttached()) return;
      const parts = normalizePrint(node.getPrint());
      if (!parts) return;
      const made = [];
      for (const p of parts) {
        if (typeof p === 'string') {
          p.split('\n').forEach((line, i) => { if (i > 0) made.push($createLineBreakNode()); if (line) made.push($createTextNode(line).setFormat(node.getFormat()).setStyle(node.getStyle())); });
        } else made.push($createMathNode(p.latex || '', p.mathml || null));
      }
      if (!made.length) return;
      let prev = node;
      for (const m of made) { prev.insertAfter(m); prev = m; }
      node.remove();
      const last = made[made.length - 1];
      if ($isTextNode(last)) $selectTextEnd(last); else last.selectNext(0, 0);
      done = true;
    }, { discrete: true });
    if (done) window.__flushHistorySnapshot?.();
    return done;
  }
  function skParagraph() { editor.update(() => { const s = $getSelection(); if ($isRangeSelection(s)) s.insertParagraph(); }); }
  function skDeleteBack() { editor.update(() => { const s = $getSelection(); if ($isRangeSelection(s)) s.deleteCharacter(true); }); }
  function inMathField(e) { return !!(e.target && e.target.closest && e.target.closest('math-field')); }
  function skKeydown(e) {
    if (!sixKeyOn || e.ctrlKey || e.metaKey || e.altKey || inMathField(e)) return;
    const code = e.code;
    // stop() also halts propagation so Lexical's OWN key handlers don't ALSO fire
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (code in SK_DOT) { stop(); noteTyping(); if (e.repeat) return; skHeld.add(code); skChord |= SK_DOT[code]; return; }
    if (code === 'Space')     { stop(); noteTyping(); if (!e.repeat) skInsert(' '); return; }
    if (code === 'Enter')     { stop(); noteTyping(); if (!e.repeat) skParagraph(); return; }
    if (code === 'Backspace') { stop(); noteTyping(); skDeleteBack(); return; }
    if (code === 'Escape')    { stop(); toggleSixKey(false); return; }
    if (e.key && e.key.length === 1) stop();   // block stray letters/digits while brailling
  }
  function skKeyup(e) {
    if (!sixKeyOn) return;
    const code = e.code; if (!(code in SK_DOT)) return;
    e.preventDefault(); skHeld.delete(code);
    if (skHeld.size === 0 && skChord) {
      const cell = String.fromCodePoint(0x2800 + (skChord & 0x3f));
      noteTyping();
      skInsert(cell);
      skChord = 0;
    }
  }
  // F9-Q1b (Paul, 9 Oct 2026): the button remembers its last state between visits (the saved setting `sixKeyOn`, off for a new user).
  // `restoring` is the start-up call: it only sets the state — no announcement, and the keyboard is not moved.
  function toggleSixKey(on, restoring = false) {
    const want = on == null ? !sixKeyOn : on;
    sixKeyOn = want;
    $id('btnSixKey')?.setAttribute('aria-pressed', String(sixKeyOn));
    skHeld.clear(); skChord = 0;
    if (!restoring) { try { setSettings(saveSettings({ sixKeyOn })); } catch { /* not remembered */ } }
    if (restoring) return;
    if (sixKeyOn) { editorEl.focus(); announce(t('app.sixkey.on')); }
    else announce(t('app.sixkey.off'));
  }
  // Screen reader mode: braille pane is real cells for a display (see renderBraille),
  // and six-key input is hidden + disabled (it fights a display user's own braille input).
  // `on` = six-key (S D F / J K L) braille entry is available. Turned off, the button is
  // hidden and any active six-key session ends — a braille-display user entering braille on
  // their own device does not want the editor grabbing those keys.
  function applySixKeyInput(on) {
    const btn = $id('btnSixKey'); if (btn) btn.style.display = on ? '' : 'none';
    if (!on && sixKeyOn) toggleSixKey(false);
  }
  editorEl.addEventListener('keydown', skKeydown, true);
  editorEl.addEventListener('keyup', skKeyup, true);
  // If focus leaves the editor mid-chord (Tab, alt-tab, clicking a math-field, an OS
  // shortcut), the keyups never arrive — without this the held keys stay "down" forever
  // and six-key input silently dies. Reset the chord and commit the in-progress word.
  editorEl.addEventListener('focusout', (e) => {
    if (!sixKeyOn) return;
    if (e.relatedTarget && editorEl.contains(e.relatedTarget)) return;   // focus stayed inside the editor → normal
    skHeld.clear(); skChord = 0;
  });
  $id('btnSixKey')?.addEventListener('click', () => toggleSixKey());

  // X9 / W16 (Paul, 4 Nov 2026): the dotted underline, the floating box ("Replaced print: ..." and "Reads as: ...", Put the print back) and the explanation
  // bar's words for runs of six-key braille. "Reads as" is the typed braille turned back into print by the braille code in use (the engine's back-translation).
  function sixkeyReadsAs(cells) {
    try {
      const tr = makeTranslators(louis, getActiveTable());
      const out = tr.backTranslate(unicodeBrailleToBrf(String(cells)));
      return typeof out === 'string' ? out.replace(/\s+/g, ' ').trim() : null;
    } catch { return null; }
  }
  const SIXKEY_PUTBACK_KEY = /Mac|iPod|iPhone|iPad/.test(navigator.platform) ? 'Command+Option+P' : 'Ctrl+Alt+P';
  const sixkeyBox = initSixkeyBox({
    editorEl,
    getRun: (key) => editor.getEditorState().read(() => { const n = $getNodeByKey(key); return $isSixKeyNode(n) ? { text: n.getTextContent(), print: n.getPrint() } : null; }),
    readsAs: sixkeyReadsAs,
    putBack: (key) => { if (putPrintBack(key)) { announce(tOr('app.sixkey.put_back_done', 'The print is back.')); editorEl.focus(); } },
    t: tOr,
    renderEq: (latex) => {
      if (!latex || typeof globalThis.temml === 'undefined') return null;
      try { const out = globalThis.temml.renderToString(latex, { displayMode: false }); return out && !out.includes('temml-error') ? out : null; } catch { return null; }
    },
    setBar: (html) => { const body = $id('ruleInfoBody'); if (html == null) showIdleStatus(); else if (body) body.innerHTML = html; },
    announce,
    typing: typingHold,
    shortcut: SIXKEY_PUTBACK_KEY,
  });
  editor.registerUpdateListener(() => sixkeyBox.refresh());
  // Put the print back from the keyboard (Ctrl/Cmd+Alt+P), for the run the caret is in
  document.addEventListener('keydown', (e) => {
    if (!(e.altKey && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyP')) return;
    if (document.querySelector('dialog[open]') || !editorEl.contains(document.activeElement)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const key = sixkeyBox.state().caretKey;
    if (!key) { announce(tOr('app.sixkey.no_run', 'The caret is not in braille typed with the six keys.')); return; }
    const had = editor.getEditorState().read(() => { const n = $getNodeByKey(key); return $isSixKeyNode(n) && !!n.getPrint(); });
    if (!had) { announce(tOr('app.sixkey.nothing_to_put_back', 'This braille replaced no print, so there is none to put back.')); return; }
    sixkeyBox.hide();
    if (putPrintBack(key)) announce(tOr('app.sixkey.put_back_done', 'The print is back.'));
  }, true);

  return { toggleSixKey, applySixKeyInput, sixkeyBox };
}
