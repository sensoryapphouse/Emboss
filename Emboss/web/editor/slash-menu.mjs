// The slash menu's popover machinery, moved out of editor.mjs unchanged (R33 step 11, docs/editor-split-plan.md section 15; Paul's decision D-R7, 28 Nov 2026):
// opening and closing, filtering by what is typed after "/", the arrow/Enter/Tab/Escape keys, positioning under the caret, the ARIA option list, and running a command.
// The command TABLE (SLASH_COMMANDS and the lists it is built from) stays in editor.mjs: its `action` closures call insert functions that still live there.
// What editor.mjs hands to createSlashMenu() (everything else in editor.mjs the moved code touches):
//   commands          SLASH_COMMANDS (a const array, built before the call)
//   editor, editorEl  the Lexical editor and its element (constants, defined before the call)
//   t, announce       the editor's text and screen-reader helpers
//   audienceVisible   the Transcriber-tools test for a command's `audience` (a const arrow function that reads the live `transcriberTools`)
//   commandCode       F12-4 (Paul, 10 Dec 2026): a command's margin code, shown quietly beside its name as in the style menu ("" for none, and in everyday mode); the grey description line is gone
// (`iconEl` is imported from /web/icons.mjs; the Lexical selection helpers come from vendor-lexical.mjs.)
// createSlashMenu is called once, where this code used to sit in editor.mjs; it returns initSlashMenu, which editor.mjs still calls from its start-up
// (after the engine has loaded), so the update listener and the capture-phase keydown handler register in the same order as before.
import { $getSelection, $isRangeSelection } from '/web/editor/vendor-lexical.mjs';
import { iconEl } from '/web/icons.mjs';

const $id = (id) => document.getElementById(id);

export function createSlashMenu({ commands, editor, editorEl, t, announce, audienceVisible, commandCode = () => '' }) {
  // The tactile graphic commands show only while the graphics switch is on (their `when`, in the command table in editor.mjs).
  const slashCommandVisible = (cmd) => audienceVisible(cmd.audience) && (!cmd.when || cmd.when());   // audience: a transcriber page style needs Transcriber tools   // `when`: only offered where it applies (the Braille formatting command needs a block that has fields)

  function initSlashMenu() {
    const menuEl = $id('slashMenu');
    const listEl = $id('slashList');
    if (!menuEl || !listEl) return;

    let activeQuery = '';
    let filteredCommands = [];
    let selectedIndex = 0;
    let isMenuOpen = false;

    function hideSlashMenu() {
      isMenuOpen = false;
      menuEl.hidden = true;
      menuEl.style.display = 'none';
      activeQuery = '';
      filteredCommands = [];
      selectedIndex = 0;
    }

    function showSlashMenu() {
      isMenuOpen = true;
      menuEl.hidden = false;
      menuEl.style.display = 'block';
    }

    function renderSlashList() {
      listEl.innerHTML = '';
      filteredCommands.forEach((cmd, idx) => {
        const item = document.createElement('div');
        item.className = 'slash-item';
        item.role = 'option';
        item.id = `slash-opt-${cmd.id}`;
        item.setAttribute('aria-selected', String(idx === selectedIndex));

        const ico = document.createElement('span');
        ico.className = 'slash-ico';
        if (String(cmd.icon || '').startsWith('i:')) ico.append(iconEl(cmd.icon.slice(2)));
        else ico.textContent = cmd.icon;

        const info = document.createElement('div');
        info.className = 'slash-info';

        const title = document.createElement('span');
        title.className = 'slash-title';
        title.textContent = slashText(cmd, 'title');

        info.appendChild(title);
        const code = commandCode(cmd);
        if (code) {
          const c = document.createElement('span');
          c.className = 'slash-code';
          c.textContent = code;
          info.appendChild(c);
        }
        item.appendChild(ico);
        item.appendChild(info);

        item.addEventListener('mousedown', (e) => {
          e.preventDefault();
          executeCommand(cmd);
        });

        listEl.appendChild(item);
      });

      const activeItem = listEl.children[selectedIndex];
      if (activeItem) {
        activeItem.scrollIntoView({ block: 'nearest' });
        menuEl.setAttribute('aria-activedescendant', activeItem.id);
      }
    }

    function updateSlashQuery(query) {
      activeQuery = (query || '').toLowerCase().trim();
      filteredCommands = commands.filter((cmd) => {
        if (!slashCommandVisible(cmd)) return false;
        if (!activeQuery) return true;
        return cmd.id.includes(activeQuery) ||
               cmd.title.toLowerCase().includes(activeQuery) ||
               cmd.keywords.some((k) => k.includes(activeQuery));
      });

      if (!filteredCommands.length) {
        hideSlashMenu();
        return;
      }

      selectedIndex = 0;
      renderSlashList();
      showSlashMenu();
      const cur = filteredCommands[0];
      if (cur) announce(t('app.slash.option', { title: slashText(cur, 'title'), n: 1, total: filteredCommands.length }));
    }

    function positionSlashMenu() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      const pane = editorEl.closest('.pane');
      if (!pane) return;
      const paneRect = pane.getBoundingClientRect();
      const menuHeight = 280;
      const spaceBelow = paneRect.bottom - (rect.bottom || rect.top || 100);
      let top;
      if (spaceBelow < menuHeight && (rect.top - paneRect.top) > menuHeight) {
        top = Math.max(10, (rect.top || 100) - paneRect.top - menuHeight - 6);
      } else {
        top = (rect.bottom || rect.top || 100) - paneRect.top + 6;
      }
      const left = Math.min(Math.max(10, (rect.left || 20) - paneRect.left), paneRect.width - 290);
      menuEl.style.top = `${top}px`;
      menuEl.style.left = `${left}px`;
    }

    function removeSlashQueryText(len) {
      try {
        editor.update(() => {
          const sel = $getSelection();
          if ($isRangeSelection(sel) && sel.isCollapsed()) {
            const anchor = sel.anchor;
            const node = anchor.getNode();
            if (!node || typeof node.getTextContent !== 'function') return;
            const offset = anchor.offset;
            const start = Math.max(0, offset - (Math.max(0, len) + 1));
            if (typeof sel.setTextNodeRange === 'function') {
              sel.setTextNodeRange(node, start, node, offset);
              sel.insertText('');
            }
          }
        });
      } catch (e) {
        console.warn('removeSlashQueryText safely recovered:', e);
      }
    }

    // A slash command's title in the interface language (slash.<id>_title).
  function slashText(cmd, part) {
    const key = `slash.${cmd.i18nId || cmd.id}_${part}`;
    const v = t(key);
    return v && v !== key ? v : cmd[part];
  }

  function executeCommand(cmd) {
      if (!cmd || typeof cmd.action !== 'function') {
        hideSlashMenu();
        return;
      }
      removeSlashQueryText(activeQuery.length);
      hideSlashMenu();
      setTimeout(() => {
        try {
          cmd.action();
          announce(t('app.slash.applied', { title: slashText(cmd, 'title') }));
        } catch (err) {
          console.warn(`Safe recovery: Slash command "${cmd.title}" encountered an error:`, err);
        }
      }, 10);
    }

    // Monitor text caret for slash trigger
    editor.registerUpdateListener(() => {
      editor.getEditorState().read(() => {
        const sel = $getSelection();
        if ($isRangeSelection(sel) && sel.isCollapsed()) {
          const anchor = sel.anchor;
          const node = anchor.getNode();
          const offset = anchor.offset;
          const text = node.getTextContent();
          const beforeCaret = text.slice(0, offset);
          const match = beforeCaret.match(/(?:^|\s)\/([a-zA-Z0-9]*)$/);
          if (match) {
            updateSlashQuery(match[1]);
            positionSlashMenu();
            return;
          }
        }
        hideSlashMenu();
      });
    });

    // Handle keyboard navigation when slash menu is active
    editorEl.addEventListener('keydown', (e) => {
      if (!isMenuOpen || !filteredCommands.length) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIndex = (selectedIndex + 1) % filteredCommands.length;
        renderSlashList();
        const cur = filteredCommands[selectedIndex];
        if (cur) announce(t('app.slash.option', { title: slashText(cur, 'title'), n: selectedIndex + 1, total: filteredCommands.length }));
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIndex = (selectedIndex - 1 + filteredCommands.length) % filteredCommands.length;
        renderSlashList();
        const cur = filteredCommands[selectedIndex];
        if (cur) announce(t('app.slash.option', { title: slashText(cur, 'title'), n: selectedIndex + 1, total: filteredCommands.length }));
        return;
      }

      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopImmediatePropagation();   // Lexical's own Enter/Tab handler must not also split the block or indent
        const cmd = filteredCommands[selectedIndex];
        if (cmd) executeCommand(cmd);
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        hideSlashMenu();
        announce(t('app.slash.closed'));
        return;
      }
    }, true);
  }

  return { initSlashMenu };
}
