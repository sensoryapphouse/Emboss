// ---- The table widget and its cell widget ----
// What the decorator listener builds for a table (the context bar, the grid of contenteditable cells; G15) and the cell widget itself: makeTableCell, Enter / Tab / Up / Down in a cell, Bold / Italic / Underline / Script for a cell's selection (applyCellFormat, applyCellScriptFormat).
// Moved out of editor.mjs unchanged apart from indentation and the changes named below (R33 step 21, docs/editor-split-plan.md section 25; Paul's decision D-R7, 28/29 Nov 2026).
// editor.mjs keeps editor.registerDecoratorListener(...) at its old line and calls the mount function from the branch for this kind of decorator; the equation branch stays there (step 23).
// What editor.mjs hands in:
//   editor, editorEl                              the Lexical editor and its element
//   $isTableNode, $removeProtectedDecorator, keepKeysInText, updateTableWarningBadge, caretClientRect, lineRects     node and layout helpers that stay in editor.mjs (hoisted declarations or consts made earlier)
//   resolveCellImgSrc, openBrailleFmtDialog, handleTableCellEvent     consts made later in the file (the document's pictures; the Braille formatting dialog; word-linking.mjs): wrappers, called only from events
//   tableToList                                   WL2: turn the table into an unmarked list (editor.mjs), a wrapper
// It owns `lastActiveTableCellInput` (the cell last focused or pressed; editor.mjs assigned it before) and returns its getter.
// It returns mountTableWidget(key, val, el) (the old `val.type === 'table'` branch), isTableCellEl, applyCellFormat and applyCellScriptFormat (the emphasis toolbar and the word linking use them) and getLastActiveTableCellInput (the emphasis and block-style toolbars read it).
// Changed beyond indentation: `continue` is `return` (a widget already built is only re-synced); the factory lines, the return line and getLastActiveTableCellInput are new.

import { $getNodeByKey, $createNodeSelection, $createParagraphNode, $setSelection, DecoratorNode } from '/web/editor/vendor-lexical.mjs';
import { iconEl } from '/web/icons.mjs';
import { t } from '/web/i18n.mjs';
import { cellPlainText } from '/format/cell-markup.mjs';
import { cellToEditableHtml } from '/format/cell-dom.mjs';
import { cellCommentIds } from '/format/comment-marks.mjs';   // X7: a cell's proofreader comments (tinted while Transcriber tools are on)
const cmtAttr = (cell) => { const ids = cellCommentIds(cell); return ids.length ? `.${ids.join('.')}.` : ''; };
const setCmt = (el, cell) => { const v = cmtAttr(cell); if (v) { if (el.dataset.cmt !== v) el.dataset.cmt = v; } else if (el.dataset.cmt != null) delete el.dataset.cmt; };

export function createTableWidget({ editor, editorEl, $isTableNode, $removeProtectedDecorator, keepKeysInText, updateTableWarningBadge, caretClientRect, lineRects, resolveCellImgSrc, openBrailleFmtDialog, handleTableCellEvent, tableToList }) {
  function mountTableWidget(key, val, el) {
    const colCount = Math.max(val.headers?.length || 0, ...(val.rows?.map(r => r.length) || [0]), 1);
    const rowCount = val.rows?.length || 0;
    const headerCount = (val.headers && val.headers.length) || 0;

    if (el.querySelector('.editor-table-widget')) {
      // In-cell edits return false from updateDOM (the comment on TableNode.updateDOM),
      // so the widget's DOM survives and only needs its *other* cells re-synced — never
      // the focused one, or the caret/in-progress edit would be clobbered mid-keystroke.
      const allCells = el.querySelectorAll('.table-cell-input');
      allCells.forEach((cellEl) => {
        const u = parseInt(cellEl.dataset.unit, 10);
        if (isNaN(u)) return;
        const html = u < headerCount
          ? cellToEditableHtml(val.headers[u], resolveCellImgSrc)
          : cellToEditableHtml(val.rows[Math.floor((u - headerCount) / colCount)]?.[(u - headerCount) % colCount], resolveCellImgSrc);
        setCmt(cellEl, u < headerCount ? val.headers[u] : val.rows[Math.floor((u - headerCount) / colCount)]?.[(u - headerCount) % colCount]);   // X7 (the focused cell too: an attribute moves no caret)
        if (cellEl === document.activeElement) return;
        if (cellEl.innerHTML !== html) cellEl.innerHTML = html;
      });
      const bar = el.querySelector('.table-context-bar');
      if (bar) updateTableWarningBadge(bar, val.headers, val.rows, val.format);
      return;
    }
    el.innerHTML = '';

    const bar = document.createElement('div');
    bar.className = 'table-context-bar';

    const curFormat = val.format || 'spatial';
    const titleSpan = document.createElement('strong');
    titleSpan.replaceChildren(iconEl('table', 'icon icon-inline'), ` ${t('app.table.title', { cols: colCount, rows: rowCount })}`);
    bar.appendChild(titleSpan);
    updateTableWarningBadge(bar, val.headers, val.rows, val.format);   // G15: too-wide warning

    // Feedback 30 Sep, item 5 (Paul, 1 Oct): the table layout (BANA §11) and "Braille formatting" are transcriber tools, as the
    // Layout dialog is (Paul, 25 Sep): hidden while Transcriber tools is off (class fmt-transcriber); a table keeps the layout it has.
    const btnFormat = document.createElement('button');
    btnFormat.type = 'button';
    btnFormat.className = 'table-context-btn fmt-transcriber';
    const FORMAT_LABEL = { auto: `${t('app.table.fmt_auto')}`, spatial: `${t('app.table.fmt_spatial')}`, listed: `${t('app.table.fmt_listed')}`, vertical: `${t('app.table.fmt_vertical')}`, facing: `${t('app.table.fmt_facing')}`, interchange: `${t('app.table.fmt_interchange')}`, stairstep: `${t('app.table.fmt_stairstep')}`, linear: `${t('app.table.fmt_linear')}` };
    const FORMAT_TITLE = {
      auto: t('app.table.fmt_auto_title'),
      spatial: t('app.table.fmt_spatial_title'),
      listed: t('app.table.fmt_listed_title'),
      vertical: t('app.table.fmt_vertical_title'),
      stairstep: t('app.table.fmt_stairstep_title'),
      linear: t('app.table.fmt_linear_title'),
      facing: t('app.table.fmt_facing_title'),
      interchange: t('app.table.fmt_interchange_title'),
    };
    btnFormat.textContent = FORMAT_LABEL[curFormat] || FORMAT_LABEL.spatial;
    btnFormat.title = t('app.table.fmt_title', { format: FORMAT_TITLE[curFormat] || FORMAT_TITLE.spatial });
    btnFormat.addEventListener('click', (e) => {
      e.stopPropagation();
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isTableNode(n)) {
          // T4 (EMBOSS-TASKS.md, Paul's decision 17 Sep 2026): 'vertical' (BANA §11.14
          // Wide Tables: Vertical Division) added to the cycle between Listed and Auto.
          // K15: 'facing' (BANA §11.13 Wide Tables: Facing Pages) after Vertical Division.
          // BANA §11.15: 'interchange' (Interchanged Columns and Rows) after Facing Pages.
          const nextFmt = { auto: 'spatial', spatial: 'listed', listed: 'vertical', vertical: 'facing', facing: 'interchange', interchange: 'stairstep', stairstep: 'linear', linear: 'auto' }[n.getFormat()] || 'listed';
          n.setFormat(nextFmt);
        }
      });
    });
    bar.appendChild(btnFormat);

    const btnFmtFields = document.createElement('button');
    btnFmtFields.type = 'button';
    btnFmtFields.className = 'table-context-btn fmt-transcriber';
    btnFmtFields.replaceChildren(iconEl('settings', 'icon icon-inline'), ` ${t('app.braille_fmt.title')}`);
    btnFmtFields.title = t('app.braille_fmt.button_title');
    btnFmtFields.setAttribute('aria-haspopup', 'dialog');
    btnFmtFields.addEventListener('click', (e) => { e.stopPropagation(); openBrailleFmtDialog(key); });
    bar.appendChild(btnFmtFields);

    const btnAddRow = document.createElement('button');
    btnAddRow.type = 'button';
    btnAddRow.className = 'table-context-btn';
    btnAddRow.textContent = `+ ${t('app.table.add_row')}`;
    btnAddRow.title = t('app.table.add_row_title');
    btnAddRow.addEventListener('click', (e) => {
      e.stopPropagation();
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isTableNode(n)) n.addRow();
      });
    });
    bar.appendChild(btnAddRow);

    const btnAddCol = document.createElement('button');
    btnAddCol.type = 'button';
    btnAddCol.className = 'table-context-btn';
    btnAddCol.textContent = `+ ${t('app.table.add_col')}`;
    btnAddCol.title = t('app.table.add_col_title');
    btnAddCol.addEventListener('click', (e) => {
      e.stopPropagation();
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isTableNode(n)) n.addColumn();
      });
    });
    bar.appendChild(btnAddCol);

    const btnDelRow = document.createElement('button');
    btnDelRow.type = 'button';
    btnDelRow.className = 'table-context-btn';
    btnDelRow.textContent = `- ${t('app.table.add_row')}`;
    btnDelRow.title = t('app.table.del_row_title');
    btnDelRow.addEventListener('click', (e) => {
      e.stopPropagation();
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isTableNode(n) && n.getRows().length > 1) {
          n.removeRow(n.getRows().length - 1);
        }
      });
    });
    bar.appendChild(btnDelRow);

    const btnDelCol = document.createElement('button');
    btnDelCol.type = 'button';
    btnDelCol.className = 'table-context-btn';
    btnDelCol.textContent = `- ${t('app.table.add_col')}`;
    btnDelCol.title = t('app.table.del_col_title');
    btnDelCol.addEventListener('click', (e) => {
      e.stopPropagation();
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isTableNode(n)) {
          const cols = Math.max(n.getHeaders().length, ...(n.getRows().map(r => r.length)));
          if (cols > 1) n.removeColumn(cols - 1);
        }
      });
    });
    bar.appendChild(btnDelCol);

    // WL2 (4 Dec 2026): a table that is really a list becomes an unmarked list, one item per row (editor.mjs tableToList).
    const btnToList = document.createElement('button');
    btnToList.type = 'button';
    btnToList.className = 'table-context-btn table-to-list-btn';
    btnToList.textContent = t('app.table.to_list');
    btnToList.title = t('app.table.to_list_title');
    btnToList.addEventListener('click', (e) => { e.stopPropagation(); tableToList(key); });
    bar.appendChild(btnToList);

    const btnDelete = document.createElement('button');
    btnDelete.type = 'button';
    btnDelete.className = 'table-context-btn danger';
    btnDelete.replaceChildren(iconEl('trash', 'icon icon-inline'), ` ${t('common.delete')}`);
    btnDelete.title = t('app.table.delete_title');
    btnDelete.addEventListener('click', (e) => {
      e.stopPropagation();
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isTableNode(n)) $removeProtectedDecorator(n);
      }, { onUpdate: keepKeysInText });
    });
    bar.appendChild(btnDelete);

    // A67/A81 follow-up (5 Dec 2026): a press on a bar button keeps the focus where it was, as the toolbar's own buttons do (editor.mjs). Taking the
    // focus moved the caret's paragraph style to the table's ("Tbl"); in a narrow pane the style button grew and wrapped the toolbar onto a
    // second row, the document moved down under the pointer, and the click landed on the table instead of the button (it did nothing).
    // The press still ends the burst of typing before it, as leaving the text did, so the button's change is an undo step of its own.
    bar.addEventListener('mousedown', (e) => { if (e.button === 0 && e.target.closest('button')) { e.preventDefault(); window.__flushHistorySnapshot?.(); } });
    el.appendChild(bar);

    const table = document.createElement('table');
    table.className = 'editor-table-widget';

    if (val.headers && val.headers.length > 0) {
      const thead = document.createElement('thead');
      const tr = document.createElement('tr');
      val.headers.forEach((h, ci) => {
        const th = document.createElement('th');
        const label = t('app.table.header_n', { n: ci + 1 });
        th.appendChild(makeTableCell(key, h, -1, ci, ci, 'table-cell-input table-header-input', label, label));
        tr.appendChild(th);
      });
      thead.appendChild(tr);
      table.appendChild(thead);
    }

    const tbody = document.createElement('tbody');
    (val.rows || []).forEach((row, ri) => {
      const tr = document.createElement('tr');
      for (let ci = 0; ci < colCount; ci++) {
        const td = document.createElement('td');
        const unit = headerCount + ri * colCount + ci;
        const headerLabel = cellPlainText(val.headers && val.headers[ci]).trim();
        const label = headerLabel
          ? t('app.table.cell_aria_named', { header: headerLabel, row: ri + 1 })
          : t('app.table.cell_aria', { col: ci + 1, row: ri + 1 });
        td.appendChild(makeTableCell(key, row[ci], ri, ci, unit, 'table-cell-input', label, '...'));
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    el.appendChild(table);
  }

  let lastActiveTableCellInput = null;
  const isTableCellEl = (el) => !!(el && el.classList && el.classList.contains('table-cell-input'));

  // One table cell's contenteditable widget (G15): shows the cell's segments as real
  // bold/italic/underline/uncontracted formatting and atomic maths/note-reference chips
  // (format/cell-dom.mjs) instead of markup characters, and keeps it wired the way the old
  // <input> cell was — the braille cell trace, Tab/Shift+Tab, and the Bold/Italic/Underline
  // toolbar (see applyCellFormat below).
  function makeTableCell(key, cell, ri, ci, unit, className, ariaLabel, placeholder) {
    const div = document.createElement('div');
    div.className = className;
    div.contentEditable = 'true';
    div.setAttribute('role', 'textbox');
    div.setAttribute('aria-multiline', 'false');
    div.setAttribute('aria-label', ariaLabel);
    if (placeholder) div.dataset.placeholder = placeholder;
    div.tabIndex = 0;
    div.dataset.unit = String(unit);
    div.dataset.row = String(ri);
    div.dataset.col = String(ci);
    div.dataset.tableKey = key;   // X7: a comment added in the cell finds its table
    setCmt(div, cell);
    div.innerHTML = cellToEditableHtml(cell, resolveCellImgSrc);

    div.addEventListener('input', () => {
      // Deleting all a cell's text can leave a stray <br> behind (Chrome keeps one so the
      // caret stays visible); clear it so :empty::before shows the placeholder again.
      if (!div.textContent && div.innerHTML !== '') div.innerHTML = '';
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isTableNode(n)) n.setCell(ri, ci, div.innerHTML);
      });
      handleTableCellEvent(div, unit);
    });
    div.addEventListener('pointerup', () => handleTableCellEvent(div, unit));
    div.addEventListener('keyup', () => handleTableCellEvent(div, unit));
    div.addEventListener('focus', () => {
      lastActiveTableCellInput = div;
      handleTableCellEvent(div, unit);
    });
    div.addEventListener('mousedown', () => { lastActiveTableCellInput = div; });
    // Paste as plain text only — no pasted-in markup or formatting (build item 1); a pasted
    // newline becomes a space, so a cell stays single-line like the old <input>.
    div.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = ((e.clipboardData || window.clipboardData).getData('text/plain') || '').replace(/\r\n|\r|\n/g, ' ');
      document.execCommand('insertText', false, text);
    });
    div.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        // Never insert a newline (build item 1): move to the cell below in the same
        // column, or do nothing past the last row.
        e.preventDefault();
        e.stopPropagation();
        focusTableCellAt(div, Number(div.dataset.row) + 1, Number(div.dataset.col));
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        focusAdjacentTableCell(div, e.shiftKey ? -1 : 1);
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && tableCellArrow(div, key, e.key === 'ArrowDown')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'b') { e.preventDefault(); e.stopPropagation(); applyCellFormat(div, 'bold'); }
        else if (k === 'i') { e.preventDefault(); e.stopPropagation(); applyCellFormat(div, 'italic'); }
        else if (k === 'u') { e.preventDefault(); e.stopPropagation(); applyCellFormat(div, 'underline'); }
      }
    });
    return div;
  }
  // Enter: the cell at (row, col) in the same table, or nothing past the last row.
  function focusTableCellAt(cell, row, col) {
    const table = cell.closest('table.editor-table-widget');
    const target = table && table.querySelector(`.table-cell-input[data-row="${row}"][data-col="${col}"]`);
    if (target) { target.focus(); placeCaretAtEnd(target); }
  }
  // Up / Down in a table cell (A89, random-action testing: in Firefox the caret could not leave a cell; Chrome and WebKit went
  // through the cells in reading order and never left the table): the cell above (below) in the same column, as in a word
  // processor's table — the nearest cell at or before that column where cells are joined — and off the top (bottom) row, the
  // text before (after) the table; a paragraph is added after a table that ends the document, so there is somewhere to go. A
  // cell whose text wraps onto several lines first moves within its own lines (the browser does that). False: not handled.
  function tableCellArrow(cell, tableKey, down) {
    const sel = window.getSelection();
    if (sel.rangeCount && cell.contains(sel.focusNode)) {
      const r = document.createRange(); r.setStart(sel.focusNode, sel.focusOffset); r.collapse(true);
      const caret = caretClientRect(r);
      if (caret && lineRects(cell).some((x) => (down ? x.top >= caret.bottom - 1 : x.bottom <= caret.top + 1))) return false;
    }
    const table = cell.closest('table.editor-table-widget');
    if (!table) return false;
    const col = Number(cell.dataset.col);
    const rows = [...new Set([...table.querySelectorAll('.table-cell-input')].map((c) => Number(c.dataset.row)))].sort((a, b) => a - b);
    let i = rows.indexOf(Number(cell.dataset.row)) + (down ? 1 : -1);
    for (; i >= 0 && i < rows.length; i += down ? 1 : -1) {
      const inRow = [...table.querySelectorAll(`.table-cell-input[data-row="${rows[i]}"]`)].filter((c) => Number(c.dataset.col) <= col);
      const target = inRow.sort((a, b) => Number(b.dataset.col) - Number(a.dataset.col))[0];
      if (target) { target.focus(); placeCaretAtEnd(target); return true; }
    }
    editorEl.focus({ preventScroll: true });
    editor.update(() => {
      const n = $getNodeByKey(tableKey);
      if (!n) return;
      let sib = down ? n.getNextSibling() : n.getPreviousSibling();
      if (!sib && down) { sib = $createParagraphNode(); n.insertAfter(sib); }
      if (!sib) { n.selectPrevious(); return; }
      if (sib instanceof DecoratorNode) { const ns = $createNodeSelection(); ns.add(sib.getKey()); $setSelection(ns); return; }
      if (down) sib.selectStart(); else sib.selectEnd();
    }, { discrete: true });
    return true;
  }
  // Tab / Shift+Tab: the next/previous cell in reading order. A contenteditable element is
  // not in the browser's own Tab order the way an <input> is, so this is done explicitly.
  function focusAdjacentTableCell(cell, dir) {
    const table = cell.closest('table.editor-table-widget');
    if (!table) return;
    const cells = Array.from(table.querySelectorAll('.table-cell-input'));
    const next = cells[cells.indexOf(cell) + dir];
    if (next) { next.focus(); placeCaretAtEnd(next); }
  }
  function placeCaretAtEnd(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
  // Bold/Italic/Underline for a table cell's selection: execCommand is deprecated but still
  // the simplest reliable way to toggle *nested* inline formatting in a small, self-contained
  // contenteditable — a table cell is decorator content, not part of Lexical's own node tree,
  // so Lexical's FORMAT_TEXT_COMMAND cannot reach it. Chrome fires the cell's own 'input'
  // listener for the DOM change, which commits it and refreshes the cell trace.
  function applyCellFormat(cell, format) {
    cell.focus();
    document.execCommand(format, false, null);
  }
  // K5 (UEB §9 script typeform): a table cell is DOM content outside Lexical's tree (see
  // applyCellFormat above), and there is no document.execCommand for a custom CSS property, so
  // this wraps/unwraps the selection's own Range directly in a `<span class="cell-script">` —
  // format/cell-dom.mjs's cellHtmlToSegments already reads that class straight back into
  // TF_SCRIPT on save (the same convention segmentsToCellHtml writes for a script run).
  // WL3: the same wrap/unwrap for the grade 1 mark, with cls 'cell-code' (an uncontracted run).
  function applyCellScriptFormat(cell, cls = 'cell-script') {
    cell.focus();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return;
    const container = range.commonAncestorContainer;
    const holder = container.nodeType === 1 ? container : container.parentElement;
    const existing = holder && holder.closest ? holder.closest('.' + cls) : null;
    if (existing && cell.contains(existing) && existing.textContent === range.toString()) {
      // The whole selection IS one script span already: unwrap it (toggle off).
      const parent = existing.parentNode;
      while (existing.firstChild) parent.insertBefore(existing.firstChild, existing);
      parent.removeChild(existing);
    } else {
      const span = document.createElement('span');
      span.className = cls;
      try {
        range.surroundContents(span);
      } catch {
        // A selection that only partly covers a node (surroundContents refuses that): extract
        // and re-wrap instead — loses no content, just less surgical about node boundaries.
        const frag = range.extractContents();
        span.appendChild(frag);
        range.insertNode(span);
      }
    }
    cell.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const getLastActiveTableCellInput = () => lastActiveTableCellInput;

  return { mountTableWidget, isTableCellEl, applyCellFormat, applyCellScriptFormat, getLastActiveTableCellInput };
}
