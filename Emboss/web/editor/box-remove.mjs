// Remove box (K9) and the auto-remove of an emptied box/Transcriber's Notes page/Special Symbols page/Title Page, moved out of editor.mjs unchanged
// (R33 step 3, Paul's decision D-R7, 13 Nov 2026). The node classes stay in editor.mjs; their tests and creators come in through the dependency list.
// createBoxRemove() only DEFINES the functions. editor.mjs registers the two things that touch the page where the code used to sit, so listener
// order is unchanged: initAutoRemove() (the emptied-container update listener, at the old line 3243) and initUnbox() (the Remove box button's update
// listener and click handler, at the old line 11989). updateUnboxBtn is also called early, from applyTranscriberTools (editor.mjs ~5185) inside a
// try/catch, so editor.mjs creates the instance at the auto-remove line, which is before that point.
//   editor, DecoratorNode, $getRoot, $getSelection, $isRangeSelection, $getNodeByKey   Lexical
//   $isSidebarNode, $isTnPageNode, $isSymPageNode, $isTitlePageNode, $isEmbossContainerNode   the container node tests in editor.mjs
//   getLastActiveEditorSelection       getter for the reassigned `let lastActiveEditorSelection`
//   refreshToolbar, announce, t        the editor's own helpers
const $id = (id) => document.getElementById(id);

export function createBoxRemove({ editor, DecoratorNode, $getRoot, $getSelection, $isRangeSelection, $getNodeByKey, $isSidebarNode, $isTnPageNode, $isSymPageNode, $isTitlePageNode, $isEmbossContainerNode, getLastActiveEditorSelection, refreshToolbar, announce, t }) {
  // ---- Auto-remove an emptied box/tnpage/sympage. A SidebarNode/TnPageNode/SymPageNode is an
  // ordinary ElementNode with no canBeEmpty()/collapseAtStart() override, so once the boundary-clamp
  // above stops it adopting a neighbour's content, Lexical's own default Backspace/Delete leaves it
  // sitting there empty rather than removing it (the other half of the same bug report). Rather than
  // trying to special-case every keyboard path into these containers, this instead watches every
  // update for one whose container just LOST its last content (compares against prevEditorState, so
  // a freshly-inserted, still-empty page — insertTnPage()'s placeholder entry, insertSidebar()'s
  // heading+placeholder are never empty at birth anyway — is never touched: it was never "non-empty
  // a moment ago") and removes it in the same update, tagged 'history-merge' (same pattern as the
  // SymPage auto-sync below) so Undo restores the box and its last content in one step, not two.
  // The caret goes to the end of the block that is now just before it (or the start of the block
  // after, if the container was the document's first block).
  // "Empty" = no real content anywhere inside: no non-blank text, and no picture/table/equation/etc.
  // (a container holding only a picture, say, is not "empty" even though getTextContent() is '').
  function $isContainerEmpty(node) {
    if (node.getTextContent().replace(/[\s ]+/g, '') !== '') return false;
    const stack = node.getChildren();
    for (let i = 0; i < stack.length; i++) {
      const n = stack[i];
      if (n instanceof DecoratorNode) return false;
      if (typeof n.getChildren === 'function') stack.push(...n.getChildren());
    }
    return true;
  }
  function containerRemovedMessageKey(node) {
    if ($isTnPageNode(node)) return 'app.editor.tnpage_auto_removed';
    if ($isSymPageNode(node)) return 'app.editor.sympage_auto_removed';
    if ($isTitlePageNode(node)) return 'app.editor.titlepage_auto_removed';
    return 'app.editor.box_auto_removed';
  }
  function initAutoRemove() {
    editor.registerUpdateListener(({ editorState, prevEditorState, dirtyElements, dirtyLeaves, tags }) => {
      if (tags.has('emboss-skip-empty-container-check')) return;
      if (!dirtyElements.size && !dirtyLeaves.size) return;
      const candidateKeys = new Set();
      editorState.read(() => {
        const dirtyKeys = [...dirtyElements.keys(), ...dirtyLeaves];
        for (const key of dirtyKeys) {
          let n = $getNodeByKey(key);
          while (n) {
            if ($isEmbossContainerNode(n)) { candidateKeys.add(n.getKey()); break; }
            n = n.getParent ? n.getParent() : null;
          }
        }
      });
      if (!candidateKeys.size) return;
      const toRemove = [];   // [{ key, msgKey }]
      editorState.read(() => {
        for (const key of candidateKeys) {
          const node = $getNodeByKey(key);
          if (!node || !$isContainerEmpty(node)) continue;
          // An automatic Special Symbols page ($isSymPageNode && getAuto()) legitimately passes
          // through a transiently-empty state of its own: regenerateSymPage() clears it back to one
          // empty paragraph before syncSymPages (called from render(), a moment later) refills it
          // from the document's actual symbols. That is not a user emptying real content — it must
          // never be treated as one, or "Regenerate" would delete the page out from under itself.
          if ($isSymPageNode(node) && node.getAuto()) continue;
          let wasNonEmpty = false;
          try {
            prevEditorState.read(() => {
              const prev = $getNodeByKey(key);
              wasNonEmpty = !!prev && $isEmbossContainerNode(prev) && !$isContainerEmpty(prev);
            });
          } catch (_) {}
          if (wasNonEmpty) toRemove.push({ key, msgKey: containerRemovedMessageKey(node) });
        }
      });
      if (!toRemove.length) return;
      let announceMsg = null;
      // Called from inside a registerUpdateListener callback, editor.update() here does not commit
      // synchronously (Lexical defers a nested/re-entrant update to its own microtask) — so the
      // announce() call must happen in the onUpdate callback, not straight after this call returns
      // (which was tried first: announceMsg was always still null at that point).
      editor.update(() => {
        for (const { key, msgKey } of toRemove) {
          const node = $getNodeByKey(key);
          if (!node || !$isEmbossContainerNode(node)) continue;
          const prev = node.getPreviousSibling();
          const next = node.getNextSibling();
          node.remove();
          if (prev && typeof prev.selectEnd === 'function') prev.selectEnd();
          else if (next && typeof next.selectStart === 'function') next.selectStart();
          announceMsg = t(msgKey);   // last one wins if several were removed in the same update, same as elsewhere in this file
        }
      }, { tag: 'history-merge', onUpdate: () => { if (announceMsg) announce(announceMsg); } });
    });
  }
  // ---- K9: "Remove box" — dissolves the sidebar/box the caret is in, leaving its contents as ordinary
  // blocks in place (a title heading stays a heading). This is NOT the "Draw the box lines" field (boxLines,
  // field-registry.mjs): that keeps the box itself but switches its border lines on or off in braille; Remove
  // box gets rid of the box entirely, so the braille has no box lines because there is no box. Everyone can
  // use it (not a transcriber tool): the box and its border lines are ordinary, reader-visible content, like
  // any other style choice — unlike the Braille formatting dialog's production-only fields.
  // The nearest SidebarNode enclosing the caret (or null). Only the innermost box is returned, so removing a
  // nested box (A26) leaves the outer one alone.
  function $sidebarBoxAtCaret() {
    const sel = $getSelection();
    let anchor = null;
    if ($isRangeSelection(sel)) anchor = sel.anchor.getNode();
    else if (getLastActiveEditorSelection()?.anchorKey) anchor = $getNodeByKey(getLastActiveEditorSelection().anchorKey);
    if (!anchor) return null;
    for (let n = anchor; n && n !== $getRoot(); n = n.getParent ? n.getParent() : null) {
      if ($isSidebarNode(n)) return n;
    }
    return null;
  }
  function unboxAvailable() {
    try { return editor.getEditorState().read(() => !!$sidebarBoxAtCaret()); } catch (err) { console.warn('unboxAvailable', err); return false; }
  }
  // Replace the box with its own children, in place, as ordinary top-level blocks; then remove the (now
  // empty) box. One editor.update() call = one undo step. The caret moves to the start of the first block
  // that was inside the box (its title heading, if it had one).
  function unboxAtCaret() {
    let removed = false;
    let focusKey = null;
    editor.update(() => {
      const box = $sidebarBoxAtCaret();
      if (!box) return;
      removed = true;
      const children = box.getChildren();
      if (!children.length) { box.remove(); return; }
      let cursor = box;
      for (const child of children) { cursor.insertAfter(child); cursor = child; }
      box.remove();
      const first = children[0];
      focusKey = first ? first.getKey() : null;
      if (first) {
        if (typeof first.selectStart === 'function') first.selectStart();
        else if (typeof first.select === 'function') first.select(0, 0);
      }
    });
    if (!removed) { announce(t('app.editor.unbox_none')); return; }
    announce(t('app.editor.unbox_removed'));
    const domEl = focusKey ? editor.getElementByKey(focusKey) : null;
    refreshToolbar(domEl);
  }
  window.unboxAtCaret = unboxAtCaret;
  function updateUnboxBtn() {
    const btn = $id('btnUnbox');
    if (!btn) return;
    btn.hidden = !unboxAvailable();
  }
  function initUnbox() {
    editor.registerUpdateListener(() => updateUnboxBtn());
    $id('btnUnbox')?.addEventListener('click', () => unboxAtCaret());
  }
  return { unboxAvailable, unboxAtCaret, updateUnboxBtn, initAutoRemove, initUnbox };
}
