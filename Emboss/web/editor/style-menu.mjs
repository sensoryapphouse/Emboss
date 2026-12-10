// ---- The style menu: the Insert menu's look, an icon per style (F9 item C1, Paul 9 Oct 2026: "give the style menu icons, so the
// two menus are one style") ----
// The toolbar's style control used to be a native <select>, whose dropdown the browser draws (no icons possible). It is now a button
// (#btnStyleMenu) that opens a listbox (#styleDropdown) styled as the Insert menu (.insert-dropdown / .insert-item / .insert-icon),
// each row carrying the same icon the slash menu gives that style (BLOCK_STYLES[].icon). The <select id="blockStyle"> STAYS in the
// page, out of sight and hidden from screen readers (aria-hidden, tabindex -1), as the model: every other part of the editor (and the
// test suites) reads and sets its value and listens to its `change` event, and picking a row does exactly that. Keyboard: Up/Down
// (or Alt+Up/Down) on the button open the list on the current style; Up/Down, Home/End and typing a letter move; Enter or Space pick;
// Esc closes and puts the keyboard back on the button; Tab closes. aria-haspopup=listbox / aria-expanded on the button, role=listbox
// / option / aria-selected in the list, and the button's name says which style is current.
// Moved out of editor.mjs unchanged apart from indentation and the changes named below (R33 step 20, docs/editor-split-plan.md section 24; Paul's decision D-R7, 28 Nov 2026).
// editor.mjs calls createStyleMenu() BEFORE buildBlockStyleSelect() (the old code was hoisted function declarations, and that call reaches updateStyleMenuUI()), so every
// listener below is registered a few lines earlier than before, on #btnStyleMenu and #styleDropdown only (no other code adds listeners to those two elements). The
// first updateStyleMenuUI() call that used to follow the listeners stays in editor.mjs at the old line.
// What editor.mjs hands in:
//   BLOCK_STYLES, STYLE_GROUPS, tOr       the style registry (it stays in editor.mjs: its slash actions call the insert functions that live there) and its label helper
//   transcriberToolsOn                   editor.mjs's one-line reader of the shared flag (a hoisted function declaration there)
//   closeAllDropdownMenus                a wrapper: the real one is made later in the file (createInsertLayoutMenus), and is only called when a menu is opened
//   getEditor                            a getter: `editor` is created later in the file (createEditor); chooseStyle reads it when a row is chosen
// It returns updateStyleMenuUI and closeStyleMenu, the two the rest of editor.mjs calls. openStyleMenu, chooseStyle and the rest were used nowhere else.
// F12-12 (Paul, 10 Dec 2026): with Transcriber tools on, the menu ends with a "Margins" group, Blocked paragraph (1-1) and Directions (5-5): two toggles (rows with data-action, not styles) that were the Layout menu's.
//   Two more things come in from editor.mjs for them: getLayoutState() -> { enabled, blocked, directions } and toggleLayout('blocked' | 'directions').
// Changed beyond indentation: `editor.focus()` in chooseStyle is `getEditor().focus()`; the stale "function declarations: buildBlockStyleSelect() above runs first" remark
// after styleMenuBtn is gone.

import { iconEl } from '/web/icons.mjs';

export function createStyleMenu({ BLOCK_STYLES, STYLE_GROUPS, tOr, transcriberToolsOn, closeAllDropdownMenus, getEditor, getLayoutState = () => ({ enabled: false, blocked: false, directions: false }), toggleLayout = () => {} }) {
  function styleMenuBtn() { return document.getElementById('btnStyleMenu'); }
  function styleMenuList() { return document.getElementById('styleDropdown'); }
  // A row's label without the leading glyph the toolbar label carries ("¶ Body Text", "1. Numbered List", "H1 Heading"): the icon is
  // shown on its own beside it. The row keeps the full label as its accessible name, so "H1 Heading" is still spoken.
  function styleRowLabel(full, icon) {
    const ic = String(icon || '');
    if (!ic || ic.startsWith('i:') || !full.startsWith(ic)) return full;
    const rest = full.slice(ic.length).replace(/^\s+/, '');
    return rest || full;
  }
  function styleIconNode(def) {
    const ico = document.createElement('span');
    ico.className = 'insert-icon style-icon';
    ico.setAttribute('aria-hidden', 'true');
    const ic = String(def.icon || '');
    if (ic.startsWith('i:')) ico.append(iconEl(ic.slice(2)));
    else { ico.textContent = ic; if (ic.length > 2) ico.classList.add('style-icon-wide'); if (/^H\d$/.test(ic)) ico.classList.add('style-icon-h'); }
    return ico;
  }
  function updateStyleMenuUI() {
    const btn = styleMenuBtn(); const sel = document.getElementById('blockStyle');
    if (!btn || !sel) return;
    const opt = sel.selectedOptions[0];
    const shown = opt ? (transcriberToolsOn() ? opt.textContent : splitStyleCode(opt.textContent).name) : '';   // everyday mode: no margin code
    const lbl = document.getElementById('styleBtnLabel'); if (lbl) lbl.textContent = shown;
    // The current style's Iconoir icon beside its name (feedback 17 Oct, item 3: the "¶" in "¶ Body Text" was a symbol used as an icon). A style whose
    // icon is lettering (H1, 1.) keeps its name alone, as before.
    const def = BLOCK_STYLES.find((d) => d.value === sel.value);
    const ico = document.getElementById('styleBtnIcon');
    if (ico) { ico.replaceChildren(); const n = def && String(def.icon || ''); if (n && n.startsWith('i:')) ico.append(iconEl(n.slice(2))); ico.hidden = !ico.firstChild; }
    const name = `${tOr('app.editor.style_label', 'Paragraph style')}: ${transcriberToolsOn() ? ((opt && opt.dataset.full) || shown) : shown}`;
    btn.setAttribute('aria-label', name);
    btn.title = name;
    const list = styleMenuList();
    if (list && !list.hidden) for (const row of list.querySelectorAll('[role=option]')) if (row.dataset.value != null) row.setAttribute('aria-selected', String(row.dataset.value === sel.value));
  }
  function buildStyleMenuRows() {
    const list = styleMenuList(); const sel = document.getElementById('blockStyle');
    if (!list || !sel) return;
    list.setAttribute('aria-label', tOr('app.editor.style_label', 'Paragraph style'));
    list.textContent = '';
    const grouped = transcriberToolsOn();      // R6: everyday mode keeps its short flat list, names only
    const defs = new Map(BLOCK_STYLES.map((d) => [d.value, d]));
    const makeRow = (opt, def) => {
      const full = opt.dataset.full || def.full();
      const row = document.createElement('div');
      row.className = 'insert-item style-item';
      row.setAttribute('role', 'option');
      row.tabIndex = -1;
      row.dataset.value = opt.value;
      row.setAttribute('aria-selected', String(opt.value === sel.value));
      row.setAttribute('aria-label', grouped ? full : splitStyleCode(full).name);   // with Transcriber tools the full name, margin code included, is spoken; everyday mode, the name
      const lbl = document.createElement('span');
      lbl.className = 'insert-lbl';
      const shown = styleRowLabel(full, def.icon);
      // everyday mode: the name alone; with Transcriber tools the margin code as its own quiet span (R6). The labels come from the language
      // file since the language work of 19 Nov 2026 (tester feedback of 14 Nov, item 2), and its names carry the code: "Heading 1 (Centered)".
      const split = splitStyleCode(shown);
      const { name, code } = grouped ? split : { name: split.name, code: '' };
      lbl.append(document.createTextNode(name));
      if (code) { const c = document.createElement('span'); c.className = 'style-code'; c.textContent = code; lbl.append(c); }   // the margin code: the second, quieter part
      const tick = document.createElement('span');
      tick.className = 'style-tick';
      tick.setAttribute('aria-hidden', 'true');
      tick.append(iconEl('check', 'icon icon-inline'));   // Iconoir, not a ✓ character (feedback 17 Oct 2026, item 3)
      row.append(styleIconNode(def), lbl, tick);
      return row;
    };
    if (!grouped) {
      for (const opt of sel.options) { const def = defs.get(opt.value); if (def) list.appendChild(makeRow(opt, def)); }
      return;
    }
    const byValue = new Map([...sel.options].map((o) => [o.value, o]));
    const placed = new Set();
    for (const g of STYLE_GROUPS) {
      const rows = g.values.filter((v) => byValue.has(v) && defs.has(v)).map((v) => { placed.add(v); return makeRow(byValue.get(v), defs.get(v)); });
      if (!rows.length) continue;
      const box = document.createElement('div');
      box.className = 'style-group';
      box.setAttribute('role', 'group');
      const gname = g.name();
      box.setAttribute('aria-label', gname);
      const head = document.createElement('div');       // a heading, not an option: not focusable, and the arrow keys (which walk the options) never land on it
      head.className = 'style-group-label';
      head.setAttribute('aria-hidden', 'true');
      head.textContent = gname;
      box.append(head, ...rows);
      list.appendChild(box);
    }
    for (const opt of sel.options) if (!placed.has(opt.value) && defs.has(opt.value)) list.appendChild(makeRow(opt, defs.get(opt.value)));   // a style in no group (none today) still shows
    appendLayoutGroup(list);
  }
  // F12-12 (Paul, 10 Dec 2026): Blocked paragraph (1-1) and Directions (5-5), the two toggles of the old Layout menu, are the last group of the style menu with
  // Transcriber tools on. They are not styles: each is a row (role=option) with its own data-action, and its aria-selected is whether the paragraph(s) have it.
  // They are greyed (aria-disabled) unless the selection touches a Body Text paragraph, as the old buttons were. Choosing one toggles it and puts the keyboard
  // back in the text.
  function appendLayoutGroup(list) {
    const st = getLayoutState();
    const items = [
      { action: 'blocked', on: st.blocked, name: tOr('app.layout_menu.blocked', 'Blocked paragraph'), code: '1-1', aria: tOr('app.layout_menu.blocked_aria', 'Blocked paragraph, 1-1 margins'), tip: tOr('app.layout_menu.blocked_title', 'Blocked paragraph (BANA §1.9.3: 1-1 margins)') },
      { action: 'directions', on: st.directions, name: tOr('app.layout_menu.directions', 'Directions'), code: '5-5', aria: tOr('app.layout_menu.directions_aria', 'Directions, 5-5 margins'), tip: tOr('app.layout_menu.directions_title', 'Directions (BANA §10.3.2: 5-5 margins)') },
    ];
    const box = document.createElement('div');
    box.className = 'style-group';
    box.setAttribute('role', 'group');
    const gname = tOr('app.style_groups.margins', 'Margins');
    box.setAttribute('aria-label', gname);
    const head = document.createElement('div');
    head.className = 'style-group-label';
    head.setAttribute('aria-hidden', 'true');
    head.textContent = gname;
    box.append(head);
    for (const it of items) {
      const row = document.createElement('div');
      row.className = 'insert-item style-item style-action';
      row.setAttribute('role', 'option');
      row.tabIndex = -1;
      row.dataset.action = it.action;
      row.setAttribute('aria-selected', String(!!it.on));
      if (!st.enabled) row.setAttribute('aria-disabled', 'true');
      row.setAttribute('aria-label', it.aria);
      row.title = it.tip;
      const lbl = document.createElement('span');
      lbl.className = 'insert-lbl';
      lbl.append(document.createTextNode(it.name));
      const c = document.createElement('span'); c.className = 'style-code'; c.textContent = it.code; lbl.append(c);
      const tick = document.createElement('span');
      tick.className = 'style-tick';
      tick.setAttribute('aria-hidden', 'true');
      tick.append(iconEl('check', 'icon icon-inline'));
      row.append(lbl, tick);
      box.append(row);
    }
    list.appendChild(box);
  }
  // A style's name and its margin code, from a label like "Stage Direction (7-7)" or "Heading 2 (Cell 5)": the code is the last bracket. No bracket, no code.
  function splitStyleCode(label) {
    const m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(label);
    return m ? { name: m[1], code: m[2] } : { name: label, code: '' };
  }
  function closeStyleMenu(returnFocus = false) {
    const list = styleMenuList(); const btn = styleMenuBtn();
    if (!list || list.hidden) return;
    list.hidden = true;
    btn?.setAttribute('aria-expanded', 'false');
    if (returnFocus) btn?.focus({ preventScroll: true });
  }
  function openStyleMenu() {
    const list = styleMenuList(); const btn = styleMenuBtn(); const wrap = document.getElementById('styleMenuWrap');
    if (!list || !btn) return;
    closeAllDropdownMenus();                                   // one menu open at a time (feedback 30 Sep item 16)
    buildStyleMenuRows();
    list.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    if (wrap) {                                                // right of the button if it fits, else pinned inside the window's edge (as Insert)
      const rect = wrap.getBoundingClientRect(); const dropWidth = list.offsetWidth || 200;
      let left = 0;
      if (rect.left + dropWidth > window.innerWidth - 8) left = rect.right - dropWidth >= 8 ? rect.width - dropWidth : 8 - rect.left;
      list.style.left = `${left}px`; list.style.right = 'auto';
    }
    const cur = list.querySelector('[aria-selected="true"]:not(.style-action)') || list.querySelector('[role=option]');
    cur?.focus({ preventScroll: false });
    cur?.scrollIntoView?.({ block: 'nearest' });
  }
  function chooseLayout(action) {
    closeStyleMenu(false);
    if (getLayoutState().enabled) toggleLayout(action);
    getEditor().focus();
  }
  function chooseStyle(value) {
    const sel = document.getElementById('blockStyle');
    closeStyleMenu(false);
    if (!sel || !value) return;
    if (sel.value !== value || value === 'sidebar') { sel.value = value; sel.dispatchEvent(new Event('change', { bubbles: true })); }   // F12-12: Box always does its job, also with the caret in a box (Insert > Box, which could, is gone)   // applyBlockStyle listens to this
    else getEditor().focus();
  }
  {
    let typed = ''; let typedAt = 0;
    const rows = () => [...(styleMenuList()?.querySelectorAll('[role=option]') || [])];
    const move = (to) => { const r = rows(); if (!r.length) return; const i = Math.max(0, Math.min(r.length - 1, to)); r[i].focus(); r[i].scrollIntoView?.({ block: 'nearest' }); };
    styleMenuBtn()?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (styleMenuList()?.hidden === false) closeStyleMenu(true); else openStyleMenu();
    });
    styleMenuBtn()?.addEventListener('keydown', (e) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); openStyleMenu(); }
    });
    styleMenuList()?.addEventListener('click', (e) => {
      e.stopPropagation();
      const row = e.target.closest?.('[role=option]');
      if (row?.dataset.action) chooseLayout(row.dataset.action);
      else if (row) chooseStyle(row.dataset.value);
    });
    styleMenuList()?.addEventListener('keydown', (e) => {
      const r = rows(); const i = r.indexOf(document.activeElement);
      const k = e.key;
      if (k === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); move(i < 0 ? 0 : i + 1); }
      else if (k === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); move(i < 0 ? r.length - 1 : i - 1); }
      else if (k === 'Home') { e.preventDefault(); e.stopPropagation(); move(0); }
      else if (k === 'End') { e.preventDefault(); e.stopPropagation(); move(r.length - 1); }
      else if (k === 'Enter' || k === ' ') { e.preventDefault(); e.stopPropagation(); if (i >= 0) { if (r[i].dataset.action) chooseLayout(r[i].dataset.action); else chooseStyle(r[i].dataset.value); } }
      else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); closeStyleMenu(true); }
      else if (k === 'Tab') { closeStyleMenu(false); }
      else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {                      // type-ahead, as the native list had
        const now = Date.now(); typed = now - typedAt > 700 ? k.toLowerCase() : typed + k.toLowerCase(); typedAt = now;
        const labels = r.map((row) => (row.querySelector('.insert-lbl')?.textContent || '').toLowerCase());
        const from = typed.length === 1 ? i + 1 : i;                                          // a repeated letter steps on; a longer prefix stays
        let hit = -1;
        for (let n = 0; n < labels.length; n++) { const j = (from + n) % labels.length; if (labels[j].startsWith(typed)) { hit = j; break; } }
        if (hit >= 0) { e.preventDefault(); e.stopPropagation(); move(hit); }
      }
    });
    // Focus leaving the list (a click elsewhere) closes it, unless it went to the button itself.
    styleMenuList()?.addEventListener('focusout', (e) => {
      const next = e.relatedTarget;
      if (next && (styleMenuList().contains(next) || next === styleMenuBtn())) return;
      if (next === null) return;                                // clicks on non-focusable page areas are closed by the document click handler
      closeStyleMenu(false);
    });
  }

  return { updateStyleMenuUI, closeStyleMenu };
}
