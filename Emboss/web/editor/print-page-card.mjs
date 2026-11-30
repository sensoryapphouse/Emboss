// ---- The print-page card (the page-number badge) mounted into a PrintPageNode's DOM ----
// What the decorator listener builds for a print page: the badge, the page-number input, the formatting button (a transcriber tool) and Delete.
// Moved out of editor.mjs unchanged apart from indentation and the changes named below (R33 step 24, docs/editor-split-plan.md section 28; Paul's decision D-R7, 30 Nov 2026).
// editor.mjs keeps editor.registerDecoratorListener(...) at its old line and calls mountPrintPageCard(key, val, el) from the branch for this kind of decorator, where the body stood.
// What editor.mjs hands in:
//   editor, announce                               the Lexical editor and the screen-reader announcer
//   $removeProtectedDecorator, keepKeysInText      node helpers that stay in editor.mjs
//   clearTranslationCache, scheduleRender, bfKindIsTranscriberOnly, openBrailleFmtDialog     made later in the file (createRender, createBrailleFmtDialog): wrappers, only called from events or when a card is mounted
// Imported here instead of handed in: $getNodeByKey, $isPrintPageNode (editor-nodes.mjs), iconEl, t.
// It returns mountPrintPageCard(key, val, el): the whole of the old `val?.type === 'print-page'` branch; it was the listener's last branch.
// Changed beyond indentation: `continue` (a badge already built is left alone) is `return`; `export`/`return` are new.

import { $getNodeByKey } from '/web/editor/vendor-lexical.mjs';
import { $isPrintPageNode } from '/web/editor/editor-nodes.mjs';
import { iconEl } from '/web/icons.mjs';
import { t } from '/web/i18n.mjs';

export function createPrintPageCard({ editor, announce, $removeProtectedDecorator, keepKeysInText, clearTranslationCache, scheduleRender, bfKindIsTranscriberOnly, openBrailleFmtDialog }) {
  function mountPrintPageCard(key, val, el) {
    if (el.querySelector('.page-badge')) return;
    el.innerHTML = '';

    const badge = document.createElement('span');
    badge.className = 'page-badge';
    badge.replaceChildren(iconEl('page', 'icon icon-inline'), ` ${t('app.printpage.badge')}`);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'page-num-input';
    input.value = val.page || '1';
    input.setAttribute('aria-label', t('app.printpage.input_aria'));
    input.title = t('app.printpage.input_title');

    input.addEventListener('input', (e) => {
      const newPage = e.target.value;
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isPrintPageNode(n)) n.setPage(newPage);
      });
      clearTranslationCache();
      scheduleRender();
    });
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('keydown', (e) => e.stopPropagation());

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'page-del-btn';
    btnDel.replaceChildren(iconEl('xmark'));
    btnDel.title = t('app.printpage.remove');
    btnDel.setAttribute('aria-label', t('app.printpage.remove'));
    btnDel.addEventListener('click', (e) => {
      e.stopPropagation();
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isPrintPageNode(n)) $removeProtectedDecorator(n);
      }, { onUpdate: keepKeysInText });
      clearTranslationCache();
      scheduleRender();
      announce(t('app.printpage.removed'));
    });

    const btnFmt = document.createElement('button');
    btnFmt.type = 'button';
    btnFmt.className = 'page-fmt-btn';
    // Every print-page-change field is a transcriber tool (field-registry.mjs): hidden with the rest while Transcriber tools is off.
    if (bfKindIsTranscriberOnly('pagenum')) btnFmt.classList.add('fmt-transcriber');
    btnFmt.replaceChildren(iconEl('settings'));
    btnFmt.title = t('app.braille_fmt.pagenum_button');
    btnFmt.setAttribute('aria-label', t('app.braille_fmt.pagenum_button'));
    btnFmt.setAttribute('aria-haspopup', 'dialog');
    btnFmt.addEventListener('pointerdown', (e) => e.stopPropagation());
    btnFmt.addEventListener('click', (e) => { e.stopPropagation(); openBrailleFmtDialog(key); });

    el.appendChild(badge);
    el.appendChild(input);
    el.appendChild(btnFmt);
    el.appendChild(btnDel);
  }

  return { mountPrintPageCard };
}
