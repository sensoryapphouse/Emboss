// ---- List-item commands: Indent, Outdent and Continue Item ----
// Indent / Outdent (the toolbar buttons, Tab and Shift+Tab in a list, Ctrl/Cmd+] and [, the slash commands) and Continue Item (turns a blank new list line into a further
// paragraph of the item above; the slash command "/continue" and Ctrl/Cmd+Shift+Enter). Moved out of editor.mjs unchanged apart from indentation (R33 step 19,
// docs/editor-split-plan.md section 23; Paul's decision D-R7, 28 Nov 2026). Why a module of its own, not part of the emphasis toolbar: they are list commands, called from
// the slash menu's table, the keyboard handlers and the toolbar, and they share nothing with the typeform buttons.
// editor.mjs calls createListItemCommands() where this code stood, so the #btnIndent and #btnOutdent click listeners are registered at the same point as before. It returns
// indentCurrentItem, outdentCurrentItem, continueListItem and continueListItemAvailable; editor.mjs still exports the first three (it always did), and its two window hooks
// (set earlier in the file) call them through wrappers.
// What editor.mjs hands in (all defined before the call, or hoisted function declarations):
//   editor, announce, refreshToolbar            the Lexical editor, the screen-reader announcer, the toolbar refresh
//   fmtOf, $isListItemNode                      editor.mjs's two helpers (the same functions its own code uses)

import { $getSelection, $isRangeSelection, $getRoot } from '/web/editor/vendor-lexical.mjs';
import { t } from '/web/i18n.mjs';

const $id = (id) => document.getElementById(id);

export function createListItemCommands({ editor, announce, refreshToolbar, fmtOf, $isListItemNode }) {
  function indentCurrentItem() {
    let changed = false;
    let newLevelAnnounce = null;
    editor.update(() => {
      const sel = $getSelection();
      if (!$isRangeSelection(sel)) return;
      const listItems = new Set();
      let aNode = sel.anchor.getNode();
      while (aNode && aNode !== $getRoot()) {
        if ($isListItemNode(aNode)) { listItems.add(aNode); break; }
        aNode = aNode.getParent ? aNode.getParent() : null;
      }
      let fNode = sel.focus.getNode();
      while (fNode && fNode !== $getRoot()) {
        if ($isListItemNode(fNode)) { listItems.add(fNode); break; }
        fNode = fNode.getParent ? fNode.getParent() : null;
      }
      for (const node of sel.getNodes()) {
        if ($isListItemNode(node)) {
          listItems.add(node);
        } else {
          let p = node.getParent ? node.getParent() : null;
          while (p && p !== $getRoot()) {
            if ($isListItemNode(p)) { listItems.add(p); break; }
            p = p.getParent ? p.getParent() : null;
          }
        }
      }
      for (const li of listItems) {
        const cur = li.getLevel() || 0;
        if (cur < 4) {
          const next = cur + 1;
          li.setLevel(next);
          changed = true;
          newLevelAnnounce = next;
        }
      }
    });
    if (changed) {
      editor.focus();
      refreshToolbar();
      const lvlNames = [t('app.list.level_1'), t('app.list.level_2'), t('app.list.level_3'), t('app.list.level_4'), '5'];
      announce(t('app.list.indented', { level: lvlNames[newLevelAnnounce] || newLevelAnnounce + 1 }));
    }
    return changed;
  }

  function outdentCurrentItem() {
    let changed = false;
    let newLevelAnnounce = null;
    editor.update(() => {
      const sel = $getSelection();
      if (!$isRangeSelection(sel)) return;
      const listItems = new Set();
      let aNode = sel.anchor.getNode();
      while (aNode && aNode !== $getRoot()) {
        if ($isListItemNode(aNode)) { listItems.add(aNode); break; }
        aNode = aNode.getParent ? aNode.getParent() : null;
      }
      let fNode = sel.focus.getNode();
      while (fNode && fNode !== $getRoot()) {
        if ($isListItemNode(fNode)) { listItems.add(fNode); break; }
        fNode = fNode.getParent ? fNode.getParent() : null;
      }
      for (const node of sel.getNodes()) {
        if ($isListItemNode(node)) {
          listItems.add(node);
        } else {
          let p = node.getParent ? node.getParent() : null;
          while (p && p !== $getRoot()) {
            if ($isListItemNode(p)) { listItems.add(p); break; }
            p = p.getParent ? p.getParent() : null;
          }
        }
      }
      for (const li of listItems) {
        const cur = li.getLevel() || 0;
        if (cur > 0) {
          const next = cur - 1;
          li.setLevel(next);
          changed = true;
          newLevelAnnounce = next;
        }
      }
    });
    if (changed) {
      editor.focus();
      refreshToolbar();
      const lvlNames = [t('app.list.level_1'), t('app.list.level_2'), t('app.list.level_3'), t('app.list.level_4'), '5'];
      announce(t('app.list.outdented', { level: lvlNames[newLevelAnnounce] || newLevelAnnounce + 1 }));
    }
    return changed;
  }

  // The list item the caret is currently in (or null), read without mutating the editor — used
  // by both the slash command's `when` and the keyboard shortcut so they agree on availability.
  function caretListItem() {
    let li = null;
    editor.getEditorState().read(() => {
      const sel = $getSelection();
      if (!$isRangeSelection(sel)) return;
      let node = sel.anchor.getNode();
      while (node && node !== $getRoot()) {
        if ($isListItemNode(node)) { li = node; break; }
        node = node.getParent ? node.getParent() : null;
      }
    });
    return li;
  }
  // "Empty", for Continue Item: genuinely blank, OR its whole text is still just the "/continue"
  // slash query being typed (removeSlashQueryText only erases that text once the command RUNS —
  // the `when` check that decides whether to OFFER it in the menu runs earlier, while it's
  // still there, so a line reading only "/continue" must count as empty too).
  const liIsEmpty = (li) => {
    const t = li.getTextContent();
    return (t.trim() === '' || /^\/[a-zA-Z0-9]*$/.test(t.trim())) && !li.getChildren().some((c) => typeof c.getType === 'function' && !['text', 'linebreak'].includes(c.getType()));
  };
  // "Continue item": turns a blank new list line into a further paragraph of the item above it —
  // saved/exported as that item's item.blocks (document.mjs formatItemBlocks), shown at the
  // runover+2 margin, no marker or number of its own (fmt.itemCont; see isItemContLi above and
  // the load-time construction in appendBlock's list branch). Pressing it again on a continuation
  // paragraph turns it back into an ordinary new item (its marker is then computed as usual).
  // Slash command "/continue" and Ctrl/⌘+Shift+Enter (see the editorEl keydown handler) both
  // call this. Chosen over Enter-on-empty-item (which already ends a list in Lexical, matching
  // Word/Docs) and over Shift+Enter (already a soft line break within the same paragraph).
  function continueListItem() {
    let result = null;   // 'on' | 'off' | null (not applicable here)
    editor.update(() => {
      const sel = $getSelection();
      if (!$isRangeSelection(sel) || !sel.isCollapsed()) return;
      let li = null;
      let node = sel.anchor.getNode();
      while (node && node !== $getRoot()) { if ($isListItemNode(node)) { li = node; break; } node = node.getParent ? node.getParent() : null; }
      if (!li) return;
      const f = fmtOf(li) || {};
      if (f.itemCont) {
        li.setFmt({ ...f, itemCont: null });
        result = 'off';
        return;
      }
      if (!liIsEmpty(li)) return;
      const prev = li.getPreviousSibling();
      if (!prev || !$isListItemNode(prev) || (prev.getLevel() || 0) !== (li.getLevel() || 0)) return;
      if (typeof li.setMarker === 'function') li.setMarker(null);
      li.setFmt({ ...f, itemCont: true, enum: null, start: null });
      result = 'on';
    });
    if (result) {
      editor.focus();
      refreshToolbar();
      announce(t(result === 'on' ? 'app.list.item_cont_on' : 'app.list.item_cont_off'));
    }
    return result;
  }
  // `when` for the slash command: available on a blank new list line right after another item
  // (would turn 'on'), or on an existing continuation paragraph (would turn 'off').
  function continueListItemAvailable() {
    const li = caretListItem();
    if (!li) return false;
    const f = fmtOf(li) || {};
    if (f.itemCont) return true;
    if (!liIsEmpty(li)) return false;
    const prev = li.getPreviousSibling();
    return !!(prev && $isListItemNode(prev) && (prev.getLevel() || 0) === (li.getLevel() || 0));
  }

  $id('btnIndent')?.addEventListener('click', () => indentCurrentItem());
  $id('btnOutdent')?.addEventListener('click', () => outdentCurrentItem());

  return { indentCurrentItem, outdentCurrentItem, continueListItem, continueListItemAvailable };
}
