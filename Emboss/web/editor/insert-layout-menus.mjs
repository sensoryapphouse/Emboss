// ---- The Insert dropdown, the Insert > Graphic submenu (R30), the more-formatting menu (F12-9; the Layout menu of R6 is gone, F12-12) and "close every dropdown" ----
// Moved out of editor.mjs unchanged apart from indentation (R33 step 18, docs/editor-split-plan.md section 22; Paul's decision D-R7, 28 Nov 2026): the menus' open/close
// code, their keyboard handling, the Insert items' close-on-click, the Graphic entry, the Title page card's "Insert field" button, and the two document listeners
// (outside click, Escape) that close every dropdown. editor.mjs calls createInsertLayoutMenus() where this code stood, so every listener is registered at the same point
// and in the same order as before. The Insert ACTIONS (btnMath, btnFormula, btnTable, btnBreak, btnSidebar, the print page ...) stay in editor.mjs.
// What editor.mjs hands in: refreshToolbar, closeStyleMenu, closeTpInsertFieldMenu and toggleTpInsertFieldMenu (all hoisted function declarations in editor.mjs).
// It returns closeAllDropdownMenus, which the style menu, the Title page "Insert field" menu, the Download menu and others in editor.mjs still call.

const $id = (id) => document.getElementById(id);

export function createInsertLayoutMenus({ refreshToolbar, closeStyleMenu, closeTpInsertFieldMenu, toggleTpInsertFieldMenu }) {
  // ---- Insert Dropdown Menu ----
  const insertMenuBtn = $id('btnInsertMenu');
  const insertDropdown = $id('insertDropdown');
  const insertMenuWrap = $id('insertMenuWrap');

  function closeInsertMenu() {
    closeGraphicSubmenu(false);
    if (insertDropdown && !insertDropdown.hidden) {
      insertDropdown.hidden = true;
      insertMenuBtn?.setAttribute('aria-expanded', 'false');
    }
  }

  // ---- Insert > Graphic submenu (R30, fable-review-11nov.md; Paul, 13 Nov 2026) ----
  // One "Graphic" entry (#btnGraphicMenu) in place of three: it opens #graphicSubmenu (From the library #btnGraphic, Draw #btnDrawGraphic, Graph of an equation #btnGraph) in
  // place under it. Keys: on the entry, Right or Enter (or Space, or a click) opens it and moves into it; in it Up/Down/Home/End move (wrapping), Left or Escape closes it and
  // returns to the entry (Escape does not close the Insert menu then); Up/Down in the main list skip the closed submenu. One menu open at a time: closing the Insert menu, or
  // opening any other menu, collapses it. The whole entry has class fmt-graphics, so it is hidden with the graphics switch.
  function closeGraphicSubmenu(returnFocus = false) {
    const sub = $id('graphicSubmenu'), btn = $id('btnGraphicMenu');
    if (!sub || sub.hidden) return false;
    const focusInside = !!document.activeElement && sub.contains(document.activeElement);
    sub.hidden = true;
    btn?.setAttribute('aria-expanded', 'false');
    if (returnFocus || focusInside) btn?.focus({ preventScroll: true });   // a focused item that is hidden would leave the keyboard on a stale element (WebKit keeps sending it keys)
    return true;
  }
  function openGraphicSubmenu() {
    const sub = $id('graphicSubmenu'), btn = $id('btnGraphicMenu');
    if (!sub || !btn) return;
    sub.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    insertSubItems()[0]?.focus({ preventScroll: true });
  }
  const insertShown = (el) => !el.disabled && el.offsetParent !== null;
  const insertSubItems = () => [...($id('graphicSubmenu')?.querySelectorAll('.insert-item') || [])].filter(insertShown);
  const insertMainItems = () => [...(insertDropdown?.querySelectorAll('.insert-item') || [])].filter((i) => !i.closest('#graphicSubmenu') && insertShown(i));

  function toggleInsertMenu() {
    if (!insertDropdown) return;
    const willShow = insertDropdown.hidden;
    closeAllDropdownMenus();
    insertDropdown.hidden = !willShow;
    insertMenuBtn?.setAttribute('aria-expanded', String(willShow));
    if (willShow) {
      if (insertMenuWrap) {
        // Open to the right of the button if it fits, else to the left, else pinned inside the window's edge.
        const rect = insertMenuWrap.getBoundingClientRect();
        const dropWidth = insertDropdown.offsetWidth || 240;
        let left = 0;
        if (rect.left + dropWidth > window.innerWidth - 8) {
          left = rect.right - dropWidth >= 8 ? rect.width - dropWidth : 8 - rect.left;
        }
        insertDropdown.style.left = `${left}px`;
        insertDropdown.style.right = 'auto';
      }
      const firstItem = insertDropdown.querySelector('.insert-item:not([style*="display: none"])');
      firstItem?.focus({ preventScroll: true });
    }
  }

  // ---- More-formatting menu (F12-9, Paul, 10 Dec 2026) ----
  // The small arrow after Italic (#btnTypeformMenu) opens #typeformDropdown: Underline, Script, Strikethrough, Superscript, Subscript and, with Transcriber tools, a divider and the
  // Third, Fourth and Fifth typeform. Its items keep the old toolbar buttons' ids and handlers (emphasis-toolbar.mjs) and are role=menuitemcheckbox, their ticks kept by
  // refreshToolbar (aria-checked). Keyboard as the style menu: Down/Up on the arrow open it and move into it (so does Enter or Space, which click it); Up/Down, Home/End move
  // (wrapping) over the items shown (a hidden Transcriber item is skipped); Enter or Space do the item and the menu closes; Esc closes and returns to the arrow; Tab closes.
  // A click with the mouse opens it without moving the focus (the text keeps it and its selection).
  const typeformBtn = $id('btnTypeformMenu');
  const typeformDropdown = $id('typeformDropdown');
  const typeformWrap = $id('typeformMenuWrap');
  const typeformItems = () => [...(typeformDropdown?.querySelectorAll('[role^=menuitem]') || [])].filter((i) => !i.disabled && i.offsetParent !== null);
  function closeTypeformMenu(returnFocus = false) {
    if (!typeformDropdown || typeformDropdown.hidden) return;
    typeformDropdown.hidden = true;
    typeformBtn?.setAttribute('aria-expanded', 'false');
    if (returnFocus) typeformBtn?.focus({ preventScroll: true });
  }
  function openTypeformMenu(focusFirst = true) {
    if (!typeformDropdown || !typeformBtn) return;
    closeAllDropdownMenus();                                   // one menu open at a time
    refreshToolbar();                                          // the ticks are as of now
    typeformDropdown.hidden = false;
    typeformBtn.setAttribute('aria-expanded', 'true');
    if (typeformWrap) {
      const rect = typeformWrap.getBoundingClientRect(); const dropWidth = typeformDropdown.offsetWidth || 250;
      let left = 0;
      if (rect.left + dropWidth > window.innerWidth - 8) left = rect.right - dropWidth >= 8 ? rect.width - dropWidth : 8 - rect.left;
      typeformDropdown.style.left = `${left}px`; typeformDropdown.style.right = 'auto';
    }
    if (focusFirst) typeformItems()[0]?.focus({ preventScroll: true });
  }
  typeformBtn?.addEventListener('mousedown', (e) => e.preventDefault());   // the text keeps the focus and its selection while the menu is opened with the mouse
  typeformBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (typeformDropdown?.hidden === false) closeTypeformMenu(e.detail === 0); else openTypeformMenu(e.detail === 0);   // detail 0: from the keyboard
  });
  typeformBtn?.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); openTypeformMenu(true); }
  });
  typeformDropdown?.addEventListener('click', () => closeTypeformMenu(false));   // after the item's own handler (which puts the focus back in the text)
  typeformDropdown?.addEventListener('keydown', (e) => {
    const k = e.key; const r = typeformItems(); const i = r.indexOf(document.activeElement);
    const to = (n) => { if (r.length) r[(n + r.length) % r.length].focus({ preventScroll: true }); };
    if (k === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); to(i < 0 ? 0 : i + 1); }
    else if (k === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); to(i < 0 ? r.length - 1 : i - 1); }
    else if (k === 'Home') { e.preventDefault(); e.stopPropagation(); to(0); }
    else if (k === 'End') { e.preventDefault(); e.stopPropagation(); to(r.length - 1); }
    else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); closeTypeformMenu(true); }
    else if (k === 'Tab') { closeTypeformMenu(false); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); }   // the toolbar's own Left/Right must not walk away from an open menu (nor, in WebKit, the browser's caret move take the focus to the text)
  });

  function closeAllDropdownMenus() {
    closeTypeformMenu(false);
    closeInsertMenu();
    closeStyleMenu(false);      // the style menu (F9 C1)
    const dlMenu = $id('downloadMenu');
    const dlBtn = $id('downloadBtn');
    if (dlMenu && !dlMenu.hidden) {
      dlMenu.hidden = true;
      dlBtn?.setAttribute('aria-expanded', 'false');
    }
    closeTpInsertFieldMenu();   // K29 Stage 1d "Insert field" combobox
  }

  insertMenuBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleInsertMenu();
  });

  insertDropdown?.querySelectorAll('.insert-item').forEach((item) => {
    if (item.classList.contains('insert-parent')) return;   // the Graphic entry opens its submenu (below); the menu stays open
    item.addEventListener('click', () => {
      closeInsertMenu();
    });
  });
  $id('btnGraphicMenu')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if ($id('graphicSubmenu')?.hidden === false) closeGraphicSubmenu(false); else openGraphicSubmenu();
  });
  insertDropdown?.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key;
    const inSub = !!document.activeElement?.closest?.('#graphicSubmenu') && $id('graphicSubmenu')?.hidden === false;
    const onParent = document.activeElement?.id === 'btnGraphicMenu';
    const list = inSub ? insertSubItems() : insertMainItems();
    const i = list.indexOf(document.activeElement);
    const to = (n) => { if (list.length) list[(n + list.length) % list.length].focus({ preventScroll: true }); };
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'ArrowDown') { stop(); to(i < 0 ? 0 : i + 1); }
    else if (k === 'ArrowUp') { stop(); to(i < 0 ? list.length - 1 : i - 1); }
    else if (k === 'Home') { stop(); to(0); }
    else if (k === 'End') { stop(); to(list.length - 1); }
    else if (k === 'ArrowRight') { stop(); if (onParent) openGraphicSubmenu(); }   // (Left/Right must never walk the toolbar away from an open menu)
    else if (k === 'ArrowLeft') { stop(); if (inSub) closeGraphicSubmenu(true); }
    else if (k === 'Escape' && inSub) { stop(); closeGraphicSubmenu(true); }
  });

  // K29 Stage 1d "Insert field": the title page card's own combobox toggle (updateTpInsertFieldBtn shows/
  // hides the button; renderTpInsertFieldMenu/insertTitlePageField do the work, both above).
  $id('btnTpInsertField')?.addEventListener('click', (e) => { e.stopPropagation(); toggleTpInsertFieldMenu(); });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#insertMenuWrap') && !e.target.closest('#typeformMenuWrap') && !e.target.closest('#downloadMenuWrap') && !e.target.closest('#tpInsertFieldWrap') && !e.target.closest('#styleMenuWrap')) {
      closeAllDropdownMenus();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllDropdownMenus();
    }
  });

  return { closeAllDropdownMenus };
}
