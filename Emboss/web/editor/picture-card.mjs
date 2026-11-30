// ---- The picture card (print image) mounted into an ImageNode's DOM ----
// What the decorator listener adds to a picture's meta block: the description box (feedback 30 Sep item 8), the picture type word (BANA 6.2.2b) and Delete (item 9). The rest of the card is built once in ImageNode.createDOM.
// Moved out of editor.mjs unchanged apart from indentation and the changes named below (R33 step 21, docs/editor-split-plan.md section 25; Paul's decision D-R7, 28/29 Nov 2026).
// editor.mjs keeps editor.registerDecoratorListener(...) at its old line and calls the mount function from the branch for this kind of decorator; the equation branch stays there (step 23).
// What editor.mjs hands in:
//   editor, announce, tOr, askText                the Lexical editor, the screen-reader announcer, the label helper, the one-line text dialog (a wrapper: made later in the file)
//   $isImageNode, $removeProtectedDecorator, keepKeysInText     node helpers that stay in editor.mjs
//   pendingAltDrafts, pendingCardCommits, refreshCardEditPending     from dirty-tracking.mjs (made before this factory), the unsaved description drafts
// It returns mountPictureCard(key, val, el): the whole of the old `val.type === 'image'` branch. noteAutosaveChange is imported from autosave.mjs, as editor.mjs imports it.
// Changed beyond indentation: `continue` is `return` (a card already built is left alone); the branch's closing `continue;` is gone (falling off the end does the same).

import { $getNodeByKey } from '/web/editor/vendor-lexical.mjs';
import { iconEl } from '/web/icons.mjs';
import { t } from '/web/i18n.mjs';
import { noteChange as noteAutosaveChange } from '/web/editor/autosave.mjs';

export function createPictureCard({ editor, announce, tOr, askText, $isImageNode, $removeProtectedDecorator, keepKeysInText, pendingAltDrafts, pendingCardCommits, refreshCardEditPending }) {
  function mountPictureCard(key, val, el) {
    const meta = el.querySelector('.doc-image-meta');
    if (!meta || meta.querySelector('.doc-image-type-select')) return;
    const FIGURE_TYPE_OPTIONS = ['Photograph', 'Map', 'Diagram', 'Illustration', 'Picture', 'Cartoon'];
    const OTHER = '__other__';
    const isPreset = FIGURE_TYPE_OPTIONS.includes(val.figureType);
    // The description for the braille reader (the alt text; feedback 30 Sep item 8, Paul 1 Oct): typed here, it becomes the
    // picture's transcriber's note in the braille. Committed when the box is left (change), so the card is not rebuilt while
    // typing; keys stay in the box (Lexical would otherwise take Backspace / Enter as edits to the document around the picture).
    const altId = `img-alt-${key}`;
    const altLabel = document.createElement('label');
    altLabel.className = 'doc-image-alt-label';
    altLabel.htmlFor = altId;
    altLabel.textContent = tOr('app.editor.image_alt_label', 'Description for the braille reader');
    const altBox = document.createElement('textarea');
    altBox.id = altId;
    altBox.className = 'doc-image-alt';
    altBox.rows = 2;
    altBox.value = val.alt || '';
    altBox.placeholder = tOr('app.editor.image_alt_placeholder', 'What the picture shows. Leave empty for a decorative picture.');
    for (const ev of ['pointerdown', 'mousedown', 'click', 'keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'paste', 'cut', 'copy', 'focusin']) altBox.addEventListener(ev, (e) => e.stopPropagation());
    altBox.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); altBox.blur(); } });
    pendingAltDrafts.delete(key); pendingCardCommits.delete(key);   // a rebuilt card starts from the document's description
    const commitAlt = (discrete = false) => {
      const v = altBox.value;
      pendingAltDrafts.delete(key); pendingCardCommits.delete(key);
      if (!altBox.isConnected) { refreshCardEditPending(); return; }
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isImageNode(n) && n.getAlt() !== v.replace(/\s+/g, ' ').trim()) n.setAlt(v);   // only a real change touches the document (S2-Q3)
      }, discrete === true ? { discrete: true } : undefined);
      refreshCardEditPending();   // a real change is now in the document (its own dirty mark); an unchanged box leaves nothing pending
    };
    altBox.addEventListener('input', () => {
      pendingAltDrafts.set(key, altBox.value);
      pendingCardCommits.set(key, commitAlt);
      refreshCardEditPending();   // S2-Q3: unsaved only if the text differs from the stored description
      noteAutosaveChange();   // S2a #5: a backup follows the typing, as it does for the text itself
    });
    altBox.addEventListener('change', () => commitAlt());
    const altRow = document.createElement('div');
    altRow.className = 'doc-image-alt-row';
    altRow.append(altLabel, altBox);
    meta.appendChild(altRow);
    const row = document.createElement('div');
    // The picture type (the note's label word, BANA 6.2.2b) is a transcriber's choice: hidden while Transcriber tools is off
    // (class fmt-transcriber), when every picture uses the default, "Illustration" (feedback item 8).
    row.className = 'doc-image-type-row fmt-transcriber';
    const selId = `img-type-${key}`;
    const label = document.createElement('label');
    label.className = 'doc-image-type-label';
    label.htmlFor = selId;
    label.textContent = tOr('ui.picture_type_label', 'Picture type:');
    const sel = document.createElement('select');
    sel.id = selId;
    sel.className = 'doc-image-type-select';
    sel.title = tOr('ui.picture_type_title', 'The transcriber\'s-note label word for this picture (BANA 6.2.2b) — untested on real hardware output, blank uses "Illustration".');
    const addOption = (value, text, selected) => {
      const o = document.createElement('option');
      o.value = value; o.textContent = text;
      if (selected) o.selected = true;
      sel.appendChild(o);
    };
    addOption('', tOr('ui.picture_type_default', '(default — Illustration)'), !val.figureType);
    for (const word of FIGURE_TYPE_OPTIONS) addOption(word, word, val.figureType === word);
    addOption(OTHER, tOr('ui.picture_type_other', 'Other…'), Boolean(val.figureType) && !isPreset);
    sel.addEventListener('pointerdown', (e) => e.stopPropagation());
    sel.addEventListener('click', (e) => e.stopPropagation());
    sel.addEventListener('change', async (e) => {
      e.stopPropagation();
      let value = sel.value;
      if (value === OTHER) {
        const custom = await askText({
          title: tOr('app.ask_text.type_title', 'Picture type'), label: tOr('app.ask_text.type_label', 'Picture type word'),
          hint: tOr('app.ask_text.type_hint', "The word that starts the transcriber's note for this picture, for example Cover or Portrait."),
          value: !isPreset ? (val.figureType || '') : '', opener: sel,
        });
        value = custom ? custom.trim() : '';
        if (!value) { sel.value = isPreset ? val.figureType : ''; return; }
      }
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isImageNode(n)) n.setFigureType(value);
      });
    });
    row.appendChild(label);
    row.appendChild(sel);
    meta.appendChild(row);
    // Feedback 30 Sep item 9 (Paul, 1 Oct): a Delete button, as tables, tactile graphics, equations and page numbers have
    // (a picture had none, and a mouse user could not remove one). Undo brings it back.
    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'doc-image-delete table-context-btn danger';
    btnDel.replaceChildren(iconEl('trash', 'icon icon-inline'), ` ${t('common.delete')}`);
    btnDel.title = tOr('app.editor.image_delete_title', 'Delete this picture (Undo brings it back)');
    btnDel.addEventListener('pointerdown', (e) => e.stopPropagation());
    btnDel.addEventListener('click', (e) => {
      e.stopPropagation();
      editor.update(() => { const n = $getNodeByKey(key); if ($isImageNode(n)) $removeProtectedDecorator(n); }, { onUpdate: keepKeysInText });
      announce(tOr('app.editor.image_deleted', 'Picture deleted. Undo brings it back.'));
    });
    const delRow = document.createElement('div');
    delRow.className = 'doc-image-delete-row';
    delRow.appendChild(btnDel);
    meta.appendChild(delRow);
  }

  return { mountPictureCard };
}
