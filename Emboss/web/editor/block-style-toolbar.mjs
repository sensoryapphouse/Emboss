// ---- toolbar: block style ----
// The paragraph-style <select id="blockStyle"> change handler (applyBlockStyle), and the Blocked-paragraph (BANA 1.9.3) and Directions (BANA 10.3.2) toggle buttons.
// Moved out of editor.mjs unchanged apart from indentation and the three getter calls named below (R33 step 20, docs/editor-split-plan.md section 24; Paul's decision D-R7,
// 28 Nov 2026). editor.mjs calls createBlockStyleToolbar() where this code stood, so the listeners are registered at the same point and in the same order as before.
// What editor.mjs hands in (all defined before the call, or hoisted function declarations):
//   editor, announce, editorEl, fmtOf, refreshToolbar              the Lexical editor, the screen-reader announcer, the document element, the fmt reader, the toolbar refresh
//   $isTableNode, $createBanaParagraphNode                          editor.mjs's node helpers (the node classes are still defined there)
//   insertSidebar, insertTitlePage, insertTnPage, insertSymPage, insertTable   the insert functions (hoisted declarations in editor.mjs)
//   updateStyleMenuUI                                               from the style menu (style-menu.mjs), created earlier in the file
//   closeAllDropdownMenus, scheduleRender, clearTranslationCache    wrappers: the real ones are made later in the file (createInsertLayoutMenus, createRender); each is only called from an event
//   getLastActiveTableCellInput, getLastActiveEditorSelection       getters: editor.mjs assigns these two `let`s (the table-cell widget, the caret code)
// It returns applyBlockStyle (the Layout menu's block-style command at old line 6259), nearestParagraphNode and selectedBodyParagraphs (used by refreshToolbar),
// and (F12-12, Paul, 10 Dec 2026: the Layout menu is gone) layoutState and toggleLayout, the style menu's Blocked paragraph / Directions rows.
// Changed beyond indentation: `lastActiveTableCellInput` is `getLastActiveTableCellInput()` (1 line, in applyBlockStyle) and `lastActiveEditorSelection` is
// `getLastActiveEditorSelection()` (2 lines, in selectedBodyParagraphs); each is read at the same moment as before.

import { $getSelection, $isRangeSelection, $getRoot, $getNodeByKey, $isListNode, $setBlocksType, $createHeadingNode, $createParagraphNode, INSERT_UNORDERED_LIST_COMMAND, INSERT_ORDERED_LIST_COMMAND, REMOVE_LIST_COMMAND } from '/web/editor/vendor-lexical.mjs';
import { t } from '/web/i18n.mjs';

const $id = (id) => document.getElementById(id);

export function createBlockStyleToolbar({ editor, announce, editorEl, fmtOf, refreshToolbar, $isTableNode, $createBanaParagraphNode, insertSidebar, insertTitlePage, insertTnPage, insertSymPage, insertTable, updateStyleMenuUI, closeAllDropdownMenus, scheduleRender, clearTranslationCache, getLastActiveTableCellInput, getLastActiveEditorSelection }) {
  function applyBlockStyle(v) {
    const norm_ = (v === 'ul') ? 'bullet' : (v === 'ol') ? 'number' : (v === 'body' ? 'p' : (v || 'p'));
    try {
      const norm = (v === 'ul') ? 'bullet' : (v === 'ol') ? 'number' : (v === 'body' ? 'p' : (v || 'p'));
      if (norm === 'bullet' || norm === 'number') {
        editor.dispatchCommand(norm === 'bullet' ? INSERT_UNORDERED_LIST_COMMAND : INSERT_ORDERED_LIST_COMMAND, undefined);
        editor.update(() => {
          const sel = $getSelection();
          if ($isRangeSelection(sel)) {
            let targetNode = sel.anchor.getNode();
            let listNode = null;
            while (targetNode && targetNode !== $getRoot()) {
              if ($isListNode(targetNode)) { listNode = targetNode; break; }
              targetNode = targetNode.getParent ? targetNode.getParent() : null;
            }
            if (listNode) {
              listNode.setListKind(null);
              listNode.setBanaStyle(null);
            }
          }
        });
      } else if (norm === 'toc' || norm === 'exercise' || norm === 'index' || norm === 'plain') {
        editor.dispatchCommand(norm === 'exercise' ? INSERT_ORDERED_LIST_COMMAND : INSERT_UNORDERED_LIST_COMMAND, undefined);
        editor.update(() => {
          const sel = $getSelection();
          if ($isRangeSelection(sel)) {
            let targetNode = sel.anchor.getNode();
            let listNode = null;
            while (targetNode && targetNode !== $getRoot()) {
              if ($isListNode(targetNode)) { listNode = targetNode; break; }
              targetNode = targetNode.getParent ? targetNode.getParent() : null;
            }
            if (listNode) {
              const lKind = norm;                       // 'plain' is its own list style (DTBook <list type="pl">), not an index
              listNode.setListKind(lKind);
              listNode.setBanaStyle(lKind);
              if (norm === 'index' || norm === 'plain') {
                if (typeof listNode.setListType === 'function') listNode.setListType('plain');
              }
            }
          }
        });
      } else if (norm === 'h1' || norm === 'h2' || norm === 'h3') {
        editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
        editor.update(() => {
          const sel = $getSelection();
          if ($isRangeSelection(sel)) {
            $setBlocksType(sel, () => $createHeadingNode(norm));
          }
        });
      } else if (['dialogue', 'stage', 'poem', 'caption', 'attribution', 'footnote', 'note', 'quote', 'code'].includes(norm)) {
        editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
        editor.update(() => {
          const sel = $getSelection();
          if ($isRangeSelection(sel)) {
            $setBlocksType(sel, () => $createBanaParagraphNode(norm));
          }
        });
      } else if (norm === 'sidebar') {
        insertSidebar(undefined, { removeList: true });   // WL1: selected blocks go in the box; a new box takes the list off, as before
      } else if (norm === 'titlepage') {
        editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
        insertTitlePage();
      } else if (norm === 'tnpage') {
        editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
        insertTnPage();
      } else if (norm === 'sympage') {
        editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
        insertSymPage();
      } else if (norm === 'table-spatial' || norm === 'table-listed') {
        const targetFmt = norm === 'table-listed' ? 'listed' : 'spatial';
        let switchedExisting = false;
        const activeInput = document.activeElement;
        const activeCell = (activeInput && activeInput.classList?.contains('table-cell-input')) ? activeInput : getLastActiveTableCellInput();
        if (activeCell && editorEl.contains(activeCell)) {
          const be = activeCell.closest('[data-block-idx]');
          const bi = be ? Number(be.dataset.blockIdx) : NaN;
          if (!Number.isNaN(bi)) {
            editor.update(() => {
              const root = $getRoot();
              const children = root.getChildren();
              let count = 0;
              for (const child of children) {
                if ($isTableNode(child)) {
                  if (count === bi) {
                    child.setFormat(targetFmt);
                    switchedExisting = true;
                    break;
                  }
                }
                count++;
              }
            });
          }
        }
        if (!switchedExisting) {
          editor.update(() => {
            const sel = $getSelection();
            if ($isRangeSelection(sel)) {
              let n = sel.anchor.getNode();
              while (n && n !== $getRoot()) {
                if ($isTableNode(n)) {
                  n.setFormat(targetFmt);
                  switchedExisting = true;
                  break;
                }
                n = n.getParent ? n.getParent() : null;
              }
            }
          });
        }
        if (!switchedExisting) {
          editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
          insertTable(3, 3, targetFmt);
        } else {
          announce(t('app.table.format_changed', { format: t(`app.table.fmt_${targetFmt}`) }));
        }
      } else {
        // Default to paragraph for 'p' or any unrecognized style
        editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
        editor.update(() => {
          const sel = $getSelection();
          if ($isRangeSelection(sel)) {
            $setBlocksType(sel, () => $createParagraphNode());
          }
        });
      }
    } catch (err) {
      console.warn('applyBlockStyle safe recovery:', err);
      try {
        editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
        editor.update(() => {
          const sel = $getSelection();
          if ($isRangeSelection(sel)) $setBlocksType(sel, () => $createParagraphNode());
        });
      } catch {}
    }
    editor.focus();
    refreshToolbar();
    const selectEl = $id('blockStyle');
    const label = selectEl?.selectedOptions[0]?.getAttribute('data-full') || selectEl?.selectedOptions[0]?.text || v;
    if (norm_ !== 'sidebar') announce(label);   // F12-12: Box announces what it did ("Put 2 blocks in a box", or why it could not); the style's name would replace that
  }
  $id('blockStyle')?.addEventListener('change', (e) => { updateStyleMenuUI(); applyBlockStyle(e.target.value); });
  // Feedback 30 Sep item 16 (Paul, 2 Oct): opening the style list (the browser's own dropdown) closes Emboss's open menus (Insert, the
  // Braille menu, a title page's Field… menu), as they already close each other — the tester had the style list and Insert open together.
  for (const ev of ['mousedown', 'focus']) $id('blockStyle')?.addEventListener(ev, () => closeAllDropdownMenus());

  // F-39 — BANA Formats §1.9.3: "Blocked Paragraph" toggle, alongside (not instead of) the
  // blockStyle dropdown above — it layers a `blocked` flag onto whichever paragraph(s) the
  // selection touches, the way bold/italic/underline layer onto text, rather than replacing
  // the paragraph's own style the way the dropdown does.
  function nearestParagraphNode(node) {
    let n = node;
    while (n && n !== $getRoot()) {
      if (typeof n.getBlocked === 'function' && typeof n.setBlocked === 'function') return n;
      n = n.getParent ? n.getParent() : null;
    }
    return null;
  }
  // 1-1 and 5-5 apply only to a Body Text paragraph: the formatter honours `blocked` / `directions` on plain paragraphs
  // alone (a quote, poem, note, caption… ignores them), so elsewhere the buttons are greyed out (Paul, 24 Sep).
  function isBodyParagraph(p) {
    const style = p && typeof p.getBanaStyle === 'function' ? p.getBanaStyle() : null;
    return !!p && (!style || style === 'body');
  }
  // The Body Text paragraphs the selection touches (or the one the caret was last in).
  function selectedBodyParagraphs() {
    const paras = new Set();
    const sel = $getSelection();
    if ($isRangeSelection(sel)) for (const n of sel.getNodes()) { const p = nearestParagraphNode(n); if (isBodyParagraph(p)) paras.add(p); }
    if (!paras.size && getLastActiveEditorSelection()?.anchorKey) {
      const p = nearestParagraphNode($getNodeByKey(getLastActiveEditorSelection().anchorKey));
      if (isBodyParagraph(p)) paras.add(p);
    }
    return paras;
  }
  function toggleBlockedParagraph() {
    editor.update(() => {
      const paras = selectedBodyParagraphs();
      if (!paras.size) return;
      const anyBlocked = [...paras].some((p) => p.getBlocked());
      for (const p of paras) p.setBlocked(!anyBlocked);
    });
    clearTranslationCache();
    scheduleRender();
    refreshToolbar();
  }
  // BANA Formats §10.3.2: "Use 5-5 margins for unnumbered or unlettered directions." — the same kind of
  // per-paragraph toggle as the blocked-paragraph button, stored as fmt.directions (see installFmt).
  function toggleDirectionsParagraph() {
    editor.update(() => {
      const paras = selectedBodyParagraphs();
      if (!paras.size) return;
      const anyDir = [...paras].some((p) => (fmtOf(p) || {}).directions);
      for (const p of paras) p.setFmt({ ...(fmtOf(p) || {}), directions: !anyDir });
    });
    clearTranslationCache();
    scheduleRender();
    refreshToolbar();
  }
  // F12-12 (Paul, 10 Dec 2026): the two toggles are rows of the style menu now (style-menu.mjs "Margins"); it asks for their state when it opens and calls toggleLayout.
  function layoutState() {
    let st = { enabled: false, blocked: false, directions: false };
    editor.getEditorState().read(() => {
      const paras = [...selectedBodyParagraphs()];
      st = { enabled: paras.length > 0, blocked: paras.some((p) => p.getBlocked()), directions: paras.some((p) => !!(fmtOf(p) || {}).directions) };
    });
    return st;
  }
  function toggleLayout(action) { if (action === 'blocked') toggleBlockedParagraph(); else if (action === 'directions') toggleDirectionsParagraph(); }

  return { applyBlockStyle, nearestParagraphNode, selectedBodyParagraphs, layoutState, toggleLayout };
}
