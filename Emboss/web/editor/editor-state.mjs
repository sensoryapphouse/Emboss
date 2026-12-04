// The editor's shared state (R33 step 5, docs/editor-split-plan.md section 8; Paul, 14 Nov 2026).
//
// editor.mjs was one module scope with about 100 top-level variables. Most belong to one feature and move with it; a few are read
// everywhere. Those few live HERE, as exported `let`s, each with a setter. An imported `let` is a live binding: every file that imports
// `settings` always sees the current value and reads it exactly as before (`settings.mode`), but only this file can assign it - a
// `settings = ...` anywhere else is a TypeError at once, so a missed place cannot hide. To change one, call its setter.
//
// Rules (tests/editor_state.test.mjs holds them):
//   - this file imports only from /web and /format, never from editor.mjs or another file in web/editor/ (it is the bottom of the tree);
//   - it never touches the page (no document, no window): it holds values and nothing else;
//   - only state read by several features goes here; a variable one feature uses stays with that feature.
//
// Step 5a: settings, transcriberTools.   Step 5b: the last render's output.   Step 5c: the open document's facts and saved-or-not.
import { loadSettings, saveSettings, isPhoneScreen } from '/web/settings.mjs';
import { adoptReaderProfiles } from '/web/templates.mjs';

// The reader profiles of the earlier relaxed-braille preview become templates, once, BEFORE the settings are first read (Paul, 2 Nov
// 2026; web/templates.mjs). Both lines were editor.mjs lines 118-119; they read only localStorage, the page address and the screen size.
adoptReaderProfiles();

/** The settings in force: standard / grade / geometry / quotes / lists / toc ... (shared with the converter). Replaced, never mutated in
 *  place by the editor: every change goes through saveSettings (which stores it and returns the new object) and then setSettings. */
// Emboss opens where it was last used (Paul, 4 Dec 2026; replaces the "Start in Quick Mode" setting): opening the editor records it, so the site's
// address comes back here next time. Not on a phone, which is Quick Mode only.
export let settings = isPhoneScreen() ? loadSettings() : saveSettings({ simpleMode: false });
export function setSettings(next) { settings = next; return settings; }

/** "Transcriber tools" (settings.transcriberTools, off by default; One Emboss, Paul, 4 Nov 2026): everyone starts with them off and
 *  turns them on in Settings > User Interface, or with a ?tools=1 link (settings.mjs). Read at load, before any toolbar update asks. */
export let transcriberTools = settings.transcriberTools === true;
export function setTranscriberTools(on) { transcriberTools = on === true; return transcriberTools; }

// ---- what the last render made (step 5b) ----
// render() in editor.mjs is the only writer. The five below are set together, by one call, after the render's last generation check,
// so no reader ever sees the braille of one render with the model of another.
/** The braille of the last render, as BRF text (form feeds between pages). */
export let lastBrf = '';
/** The document model the last render brailled (the volume-aware download formats it again). */
export let lastModel = null;
/** The format options the last render used. */
export let lastFormatOpts = null;
/** The last render's trace: which block, and which print position, each braille row and cell came from. */
export let lastTrace = null;
/** opts.warnings from the last format: the transcription warnings (Fable review #5). Always an array. */
export let lastWarnings = [];
export function setRenderOutput({ brf, model, formatOpts, trace, warnings }) {
  lastBrf = brf; lastModel = model; lastFormatOpts = formatOpts; lastTrace = trace;
  lastWarnings = Array.isArray(warnings) ? warnings : [];
}

/** The first trace row of each braille page of the last render (null before the first). render() works it out after the five above. */
export let lastPageLineStarts = null;
export function setPageLineStarts(rows) { lastPageLineStarts = rows; return lastPageLineStarts; }

// ---- the open document's facts (step 5c) ----
/** What a loaded file carries outside its text: its title (page 1, line 1 of the braille; not in the text pane), its document
 *  information, its pictures and other resources, and its own options. Replaced, never changed in place: `{ ...loadedDocInfo, title }`. */
export let loadedDocInfo = { title: null, metadata: null, resources: [], resourceUrls: new Map(), options: {} };
// (Named replace..., not set...: editor.mjs has its own setLoadedDocInfo(model), which builds these facts from a loaded model.)
export function replaceLoadedDocInfo(next) { loadedDocInfo = next; return loadedDocInfo; }

// ---- saved or not (step 5c) ----
// The functions that use these (markDocumentClean, markDocumentUnsaved, isDocumentDirty) are in editor.mjs, under "Document Dirty
// Tracking & Save State"; the title field, Book details, the document's options and a template also set the two "changed" flags.
/** Hash of the editor state at the last save or load (null: nothing to compare with yet; 'unsaved': a recovered backup). */
export let lastSavedStateSignature = null;
export function setLastSavedStateSignature(sig) { lastSavedStateSignature = sig; return lastSavedStateSignature; }
/** The EditorState object at that moment (the identity fast path of isDocumentDirty). */
export let lastSavedEditorState = null;
export function setLastSavedEditorState(state) { lastSavedEditorState = state; return lastSavedEditorState; }
/** Flipped by an update listener when a content (not selection-only) update commits: O(1) per keystroke. */
export let contentChangedSinceClean = false;
export function setContentChangedSinceClean(on) { contentChangedSinceClean = on; return contentChangedSinceClean; }
/** The title or the document's details (kept outside the text) changed since the last save (feedback item 10). */
export let docInfoChangedSinceClean = false;
export function setDocInfoChangedSinceClean(on) { docInfoChangedSinceClean = on; return docInfoChangedSinceClean; }
/** A picture's description box holds text that differs from the stored description (S2-Q3, Paul 15 Oct 2026). */
export let cardEditPending = false;
export function setCardEditPending(on) { cardEditPending = on; return cardEditPending; }
