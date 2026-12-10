// The one-line text dialog (R8), moved out of editor.mjs unchanged (R33 step 17, docs/editor-split-plan.md section 21; Paul's decision D-R7, 28 Nov 2026).
// askText({ title, label, hint, value, okLabel, opener }) replaces window.prompt for the graphic card's label and the picture type word (and /plot's
// callers); it is in a module of its own because those callers sit all over editor.mjs, not with the Braille formatting dialog.
// editor.mjs calls createAskText() before the Braille formatting section, so the name exists before any of its users can run (it was a hoisted function).
// What editor.mjs hands to createAskText(): tOr (the interface text with a fallback). It returns askText.
const $id = (id) => document.getElementById(id);

export function createAskText({ tOr }) {
  // R8: a small "type a line of text" dialog in place of window.prompt (which is not translated, cannot follow dark mode and behaves
  // differently across browsers and screen readers). askText({ title, label, hint, value, okLabel, opener }) -> Promise of the text
  // (as typed; '' if the field was empty) or null when cancelled (Escape, Cancel). Enter = OK. The field is focused with its text
  // selected; on close focus returns to `opener` (default: whatever had it), or the editor.
  function askText({ title = '', label = '', hint = '', value = '', okLabel = '', opener = null } = {}) {
    const dlg = $id('askTextDialog');
    if (!dlg || dlg.open) return Promise.resolve(null);
    const input = $id('askTextInput');
    const back = opener || document.activeElement;
    $id('askTextTitle').textContent = title;
    $id('askTextLabel').textContent = label;
    // F12-4 (Paul, 10 Dec 2026): the hint is no longer a line under the field; it is the field's tooltip (and in Help).
    if (hint) input.title = hint; else input.removeAttribute('title');
    $id('askTextOk').textContent = okLabel || tOr('common.ok', 'OK');
    input.value = value == null ? '' : String(value);
    return new Promise((resolve) => {
      const form = $id('askTextForm');
      let result = null;
      const onSubmit = (e) => { e.preventDefault(); result = input.value; dlg.close(); };
      const onCancel = () => { result = null; dlg.close(); };
      const onClose = () => {
        form.removeEventListener('submit', onSubmit);
        $id('askTextCancel').removeEventListener('click', onCancel);
        dlg.removeEventListener('close', onClose);
        const target = back && back.isConnected && typeof back.focus === 'function' ? back : $id('editor');
        try { target?.focus(); } catch { /* the page is going away */ }
        resolve(result);
      };
      form.addEventListener('submit', onSubmit);
      $id('askTextCancel').addEventListener('click', onCancel);
      dlg.addEventListener('close', onClose);   // Escape closes the <dialog> itself: result stays null
      dlg.showModal();
      input.focus();
      input.select();
    });
  }
  return askText;
}
