// Document dirty tracking and save state: has the document changed since it was last saved or loaded? Moved out of editor.mjs unchanged
// (R33 step 8, docs/editor-split-plan.md section 12; Paul's decision D-R7, 28 Nov 2026). The state it keeps (lastSavedStateSignature,
// lastSavedEditorState, contentChangedSinceClean, docInfoChangedSinceClean, cardEditPending) lives in editor-state.mjs (step 5c) and is
// set with its setters; this module imports it. What editor.mjs hands to createDirtyTracking() (everything else the moved code touches):
//   editor                 the Lexical editor (a constant, defined before the call)
//   $isTextNode            editor.mjs's instanceof test for text nodes
//   $isLineBreakNode       editor.mjs's duck-type test for line breaks
//   $isImageNode           editor.mjs's instanceof test for ImageNode (the node class stays in editor.mjs until the nodes move)
// createDirtyTracking is called once, where this code used to sit in editor.mjs, and registers the same update listener as before. It
// returns the functions editor.mjs uses, and the two picture-description Maps (constants, so no getters): the picture card (editor.mjs) sets
// and clears the drafts, and buildModel's imageBlock() reads them. The window.* test hooks stay assigned in editor.mjs.
import { $getRoot, $getNodeByKey } from '/web/editor/vendor-lexical.mjs';
import {
  loadedDocInfo, contentChangedSinceClean, setContentChangedSinceClean, docInfoChangedSinceClean, setDocInfoChangedSinceClean,
  lastSavedStateSignature, setLastSavedStateSignature, lastSavedEditorState, setLastSavedEditorState, cardEditPending, setCardEditPending,
} from '/web/editor/editor-state.mjs';

// ---- Document Dirty Tracking & Save State ----
// O(1) per keystroke: an update listener flips `contentChangedSinceClean` whenever a
// content (not selection-only) update commits. The full-state signature is only computed
// lazily — when something actually asks (beforeunload / load / clear) — so that an undo
// back to the saved state still reads as clean without stringifying on every update.
// lastSavedStateSignature (hash of the state at the last save/load), lastSavedEditorState (the EditorState object at that moment,
// the identity fast-path), contentChangedSinceClean, docInfoChangedSinceClean and cardEditPending live in
// /web/editor/editor-state.mjs (R33 step 5c); set them with their setters.

// FNV-1a 32-bit over the string: a cheap structural signature of a JSON snapshot.
export function hashString(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + ':' + s.length;
}

export function createDirtyTracking({ editor, $isTextNode, $isLineBreakNode, $isImageNode }) {
  function getEditorStateSignature() {
    try {
      return hashString(JSON.stringify(editor.getEditorState().toJSON()));
    } catch {
      return '';
    }
  }

  // True when the document has no content at all: only empty paragraphs, no pictures, tables, equations or other items, and no title
  // typed into the Title field (feedback 30 Sep item 17: an emptied document is nothing to recover or to ask about).
  function isDocumentEmpty() {
    if (loadedDocInfo.titleTyped) return false;
    return editor.getEditorState().read(() => $getRoot().getChildren().every((c) => typeof c.getChildren === 'function'
      && c.getTextContent().trim() === '' && c.getChildren().every((k) => $isTextNode(k) || $isLineBreakNode(k))));
  }
  // The document's title and details live outside the text (loadedDocInfo): a change to them since the last save (the Title field,
  // Book details) is unsaved too (feedback item 10), though the text's own state is unchanged.
  // (docInfoChangedSinceClean: editor-state.mjs.)
  // A picture description being typed (feedback item 8's box) is committed when the box is left; until then it is unsaved work too,
  // so leaving the page asks first.
  // (cardEditPending: editor-state.mjs.)
  // S2a #5 (audit 15 Oct 2026): what is typed in a picture's description box is not in the document until the box is left, so the
  // autosave backup, a save and the transfer to Quick Mode (all built from the document) missed it. The draft is now kept here,
  // by the picture's node key: buildModel's imageBlock() reads it in place of the stored description (so every copy of the model
  // built meanwhile has the text being typed), typing asks for an autosave, and commitPendingCardDrafts() puts the drafts into the
  // document (the braille and a download need that: they are rendered from it).
  const pendingAltDrafts = new Map();     // picture node key -> the text typed in its description box, not yet committed
  const pendingCardCommits = new Map();   // picture node key -> () => commits that draft to the document
  function commitPendingCardDrafts() {
    for (const commit of [...pendingCardCommits.values()]) { try { commit(true); } catch (e) { console.warn('committing a picture description failed:', e); } }
  }
  // S3c (S2-Q3, Paul 15 Oct): "unsaved" must mean a real change. cardEditPending is true only while a description box holds text
  // that differs from the picture's stored description (typing a letter and deleting it, or a trailing space, is no change).
  function refreshCardEditPending() {
    let pending = false;
    if (pendingAltDrafts.size) {
      editor.getEditorState().read(() => {
        for (const [k, v] of pendingAltDrafts) {
          const n = $getNodeByKey(k);
          const stored = $isImageNode(n) ? (n.getAlt() || '') : '';
          if (stored !== String(v).replace(/\s+/g, ' ').trim()) { pending = true; break; }
        }
      });
    }
    setCardEditPending(pending);
  }
  function markDocumentClean() {
    // A description still in its box was saved with the document (S2a #5: the save reads the draft). Put it into the document now,
    // before the saved state is taken, so that leaving the box later does not look like a change since the save (S2-Q3).
    commitPendingCardDrafts();
    setLastSavedEditorState(editor.getEditorState());
    setLastSavedStateSignature(getEditorStateSignature());
    setContentChangedSinceClean(false);
    setDocInfoChangedSinceClean(false);
    setCardEditPending(false);
  }

  // A recovered autosave has never been saved to a file: it starts dirty, so the close guard
  // still asks and autosave keeps backing it up until the user saves.
  function markDocumentUnsaved() {
    setLastSavedEditorState(null);
    setLastSavedStateSignature('unsaved');
    setContentChangedSinceClean(true);
  }

  function isDocumentDirty() {
    if (!lastSavedStateSignature) return false;
    if (docInfoChangedSinceClean || cardEditPending) return true;
    if (!contentChangedSinceClean) return false;
    const cur = editor.getEditorState();
    if (cur === lastSavedEditorState) { setContentChangedSinceClean(false); return false; }
    // Something changed since the save; check (lazily, only now) whether an undo/redo has
    // brought the content back to exactly the saved state.
    const same = getEditorStateSignature() === lastSavedStateSignature;
    if (same) { setLastSavedEditorState(cur); setContentChangedSinceClean(false); }
    return !same;
  }

  editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
    if (contentChangedSinceClean) return;
    if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;   // selection-only update
    setContentChangedSinceClean(true);
  });

  return {
    getEditorStateSignature, isDocumentEmpty, pendingAltDrafts, pendingCardCommits, commitPendingCardDrafts, refreshCardEditPending,
    markDocumentClean, markDocumentUnsaved, isDocumentDirty,
  };
}
