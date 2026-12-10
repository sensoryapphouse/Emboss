// "Transcriber tools" (Paul's decision, 24 Sep 2026; docs/transcriber-tools-setting.md), moved out of editor.mjs unchanged (R33 step 17,
// docs/editor-split-plan.md section 21; Paul's decision D-R7, 28 Nov 2026): audienceVisible, the paragraph-style dropdown's visibility
// (syncStyleOptionVisibility), the Title field's visibility (titleFieldShown, applyTitleFieldVisibility) and applyTranscriberTools.
// editor.mjs calls createTranscriberTools() where this code stood, after the "Suggested notes" dialog is made (applyTranscriberTools asks it to show or
// hide its button) and before the Braille formatting dialog (whose control-building code calls applyTranscriberTools at once, at start-up).
// What editor.mjs hands in: BLOCK_STYLES, allBlockStyleOptions (consts made earlier), updateStyleMenuUI, updateSymRegenBtn, refreshToolbar (hoisted
// functions), updateTnSuggestBtn and updateUnboxBtn (made by the factories above). `settings` and `transcriberTools` are read live from editor-state.mjs.
// It returns audienceVisible, syncStyleOptionVisibility, titleFieldShown, applyTitleFieldVisibility, applyTranscriberTools.
import { GROUPS as FIELD_GROUPS, controlById, groupControlIds, TRANSCRIBER_BUTTONS } from '/format/field-registry.mjs';
import { settings, transcriberTools } from '/web/editor/editor-state.mjs';

const $id = (id) => document.getElementById(id);

export function createTranscriberTools({ BLOCK_STYLES, allBlockStyleOptions, updateStyleMenuUI, updateTnSuggestBtn, updateSymRegenBtn, updateUnboxBtn, refreshToolbar }) {
  // ---- "Transcriber tools" (Paul's decision, 24 Sep 2026; docs/transcriber-tools-setting.md) ----
  // Off by default. When off, every control whose registry audience is 'transcriber' is hidden (CSS: body without
  // .transcriber-tools hides .fmt-transcriber), as are the transcriber page styles in the dropdown / slash menu and the
  // Notes… / Regenerate buttons. It only hides tools: the braille never depends on it, and a document that already carries
  // a field or a page keeps showing and saving it (hidden controls keep their values when the dialog applies).
  const audienceVisible = (audience) => audience !== 'transcriber' || transcriberTools;
  // Leave the dropdown's transcriber styles out while Transcriber tools is off — except the style of the block the caret
  // is in, which stays listed so the user can see what it is and change it (Paul, 26 Sep). They are removed from the
  // select rather than marked hidden: Safari's dropdown ignores `hidden` on an option (Paul, 30 Sep). `value` is the style
  // to show as selected (default: the current one); it is always kept in the list, so this is also the way to set it.
  function syncStyleOptionVisibility(value) {
    const sel = $id('blockStyle');
    if (!sel) return;
    const wanted = value ?? sel.value;
    const audience = new Map(BLOCK_STYLES.map((d) => [d.value, d.menuAudience || d.audience]));
    const when = new Map(BLOCK_STYLES.map((d) => [d.value, d.when]));   // UK-8: e.g. sympage's `when` keeps it out of UKAAF mode
    const notInMenu = new Set(BLOCK_STYLES.filter((d) => d.notInMenu).map((d) => d.value));   // F12-10: styles that cannot be made by typing are listed only for a block that has one
    const shown = allBlockStyleOptions.filter((opt) => {
      const w = when.get(opt.value);
      return opt.value === wanted || (audienceVisible(audience.get(opt.value)) && !(w && !w()) && !notInMenu.has(opt.value));
    });
    const current = [...sel.options];
    if (shown.length !== current.length || shown.some((o, i) => o !== current[i])) sel.replaceChildren(...shown);
    if (sel.value !== wanted) sel.value = wanted;
    updateStyleMenuUI();   // the style button (F9 C1) follows the select
  }
  // The Title field above the text (Paul, 7 Oct 2026): shown with Transcriber tools on, hidden for everyone else, unless the setting
  // "Show the Title field above the text" has been ticked or unticked (settings.showTitleField true / false; null = follow Transcriber tools).
  function titleFieldShown() { return settings.showTitleField == null ? transcriberTools : settings.showTitleField === true; }
  function applyTitleFieldVisibility() {
    const row = $id('docTitleRow');
    if (row) row.hidden = !titleFieldShown();
    const box = $id('set-showTitleField');
    if (box) box.checked = titleFieldShown();
  }
  function applyTranscriberTools() {
    document.body.classList.toggle('transcriber-tools', transcriberTools);
    applyTitleFieldVisibility();
    syncStyleOptionVisibility();
    for (const id of TRANSCRIBER_BUTTONS) { const b = $id(id); if (b) b.classList.add('fmt-transcriber'); }  // CSS hides them while off
    for (const g of FIELD_GROUPS) {                  // a fieldset whose controls are all transcriber tools goes too
      const el = $id(g.id);
      if (el) el.classList.toggle('fmt-transcriber', groupControlIds(g).every((id) => (controlById(id) || {}).audience === 'transcriber'));
    }
    try { updateTnSuggestBtn(); updateSymRegenBtn(); updateUnboxBtn(); refreshToolbar(); } catch (err) { /* before the editor is up: the buttons start hidden */ }
  }
  return { audienceVisible, syncStyleOptionVisibility, titleFieldShown, applyTitleFieldVisibility, applyTranscriberTools };
}
