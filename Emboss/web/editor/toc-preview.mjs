// The Table of Contents preview above the print pane (#printTocContainer: expand / shrink, click a heading to jump to it), moved out of editor.mjs
// unchanged (R33 step 2, Paul's decision D-R7, 13 Nov 2026). Its one private state is isTocBoxCollapsed (kept in localStorage 'emboss-toc-box-collapsed').
// createTocPreview() is handed:
//   editor, editorEl, $getNodeByKey   the Lexical editor, its element and the node lookup (a click on a heading puts the caret in it)
//   getLastModel, getLastKeys         the CURRENT `lastModel` and `lastKeys` (editor.mjs reassigns them, so they are getters)
//   scrollWithin, linkByBlock         the editor's scroll helper and print-braille linking (function declarations, hoisted)
//   t, escapeHtml                     text helper; escapeHtml is a const defined later in editor.mjs, so it is passed as an arrow function
// createTocPreview is called once, where this code used to sit in editor.mjs. It returns updatePrintToc, which render's model pass calls as before.
import { iconSvg } from '/web/icons.mjs';

const $id = (id) => document.getElementById(id);

export function createTocPreview({ editor, editorEl, $getNodeByKey, getLastModel, getLastKeys, scrollWithin, linkByBlock, t, escapeHtml }) {
  // ---- Table of Contents print preview in editor (Expandable / Collapsible) ----
  let isTocBoxCollapsed = localStorage.getItem('emboss-toc-box-collapsed') === 'true';

  function updatePrintToc() {
    const container = $id('printTocContainer');
    if (!container) return;
    const headings = [];
    (getLastModel()?.blocks || []).forEach((b, idx) => {
      if ((b.type === 'heading' || b.type === 'title') && b.text) headings.push({ text: b.text.replace(/\n/g, ' '), level: b.type === 'title' ? 1 : (b.level || 1), blockIdx: idx });   // #57b: a title still shows in the contents, as the level-1 heading it was
    });
    if (!headings.length) {
      container.innerHTML = '';
      return;
    }

    const countText = headings.length === 1 ? t('app.toc.section_one') : t('app.toc.sections', { count: headings.length });
    // Iconoir nav-arrows, not the ▾ ▴ characters (Paul, 17 Oct 2026, feedback item 3); the label is HTML here, built from escaped text and the icon.
    const toggleLabel = `${escapeHtml(isTocBoxCollapsed ? t('app.toc.expand') : t('app.toc.shrink'))} ${iconSvg(isTocBoxCollapsed ? 'nav-arrow-down' : 'nav-arrow-up', 'icon icon-inline')}`;
    const toggleAria = escapeHtml(isTocBoxCollapsed ? t('app.toc.expand_aria') : t('app.toc.shrink_aria'));
    const ariaExpanded = !isTocBoxCollapsed;

    container.innerHTML = `
      <div class="print-toc-box ${isTocBoxCollapsed ? 'collapsed' : ''}" id="printTocBox">
        <div class="print-toc-head" id="printTocHead" title="${toggleAria}">
          <h3>${iconSvg('list', 'icon icon-inline')} ${escapeHtml(t('app.toc.title'))} <span class="print-toc-count">(${escapeHtml(countText)})</span></h3>
          <button type="button" class="print-toc-toggle-btn" id="printTocToggleBtn" aria-label="${toggleAria}" aria-expanded="${ariaExpanded}" aria-controls="printTocList">${toggleLabel}</button>
        </div>
        <ul class="print-toc-list" id="printTocList">
          ${headings.map(h => `<li style="margin-left:${(h.level - 1) * 1.2}em"><a href="#" data-jump-block="${h.blockIdx}">${escapeHtml(h.text)}</a></li>`).join('')}
        </ul>
      </div>
    `;

    const toggleAction = () => {
      isTocBoxCollapsed = !isTocBoxCollapsed;
      localStorage.setItem('emboss-toc-box-collapsed', String(isTocBoxCollapsed));
      updatePrintToc();
    };

    const headEl = container.querySelector('#printTocHead');
    headEl?.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      toggleAction();
    });
    // The keyboard reaches the toggle through its own button (whose click bubbles here); the heading is not a second, nested button.

    container.querySelectorAll('a[data-jump-block]').forEach(a => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const bIdx = Number(a.dataset.jumpBlock);
        const target = editorEl.querySelector(`[data-block-idx="${bIdx}"]`);
        if (target) {
          scrollWithin(editorEl, target, { block: 'center' });
          // the caret goes to the heading too (18 Oct 2026): it stayed where it was, so the next key - Backspace - acted off-screen
          const key = getLastKeys()[bIdx];
          if (key) editor.update(() => { const n = $getNodeByKey(key); if (n && typeof n.selectStart === 'function') n.selectStart(); });
          editorEl.focus({ preventScroll: true });
          linkByBlock(bIdx, true);
        }
      });
    });
  }
  return { updatePrintToc };
}
