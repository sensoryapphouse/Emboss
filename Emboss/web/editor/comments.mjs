// ---- X7 (Paul, 5 Dec 2026): proofreader comments ----
// A proofreader selects some words (or puts the cursor in a word, or clicks a braille cell) and adds a comment: Insert > Comment, or
// Ctrl/Cmd+Alt+M. The commented words are tinted in the print and in the braille; the Comments panel lists every comment in document order
// with its words, its text, who wrote it and when, and its braille page and line, with Go to, Edit, Done and Delete. "Show done" shows the
// finished ones. The panel saves the comments that are not done as a list (plain text or Word) to send back.
// Comments are a Transcriber tool (Paul, 5 Dec 2026, answer 1): with the tools off they are kept and saved, untinted, and a notice says the
// document has them. No replies (answer 2). Comments are never part of the braille or of any export: they ride each text run's style
// (--emboss-comment, format/comment-marks.mjs), which the braille formatter never reads; build-model.mjs records where each one is, and the
// NIMAS save keeps them (nimas-export.mjs / parse.mjs).
// What editor.mjs hands in: the editor and Lexical helpers; announce, setStatus, tOr; the two panes; getModel / getTrace / getPageStarts (the
// last render); transcriberToolsOn; getAuthor (Settings > User Interface > Your name for comments); onStoreChanged (a change
// that is not in the text: a comment's words, done); saveBlob; word-linking's getActiveWordHighlight / printUnitEl / charRangeInEl /
// getCellText (a comment added from the braille).
import { t } from '/web/i18n.mjs';
import { commentIdsOfStyle, withCommentIds, cleanComments, commentNumber, cellCommentIds } from '/format/comment-marks.mjs';
import { cellPlainText } from '/format/cell-markup.mjs';
import { exportToDocxBlob } from '/web/docx-export.mjs';
import { expandRowCells } from '/web/braille-render.mjs';

export function createComments({
  editor, $getRoot, $getSelection, $isRangeSelection, $isTextNode, $getNodeByKey, announce, setStatus, tOr, editorEl, brailleEl,
  getModel, getTrace, getPageStarts, transcriberToolsOn, getAuthor, onStoreChanged, saveBlob,
  getActiveWordHighlight, printUnitEl, charRangeInEl, getCellText, getDocTitle,
}) {
  const $id = (id) => document.getElementById(id);
  const panel = $id('commentsDialog');
  const entry = $id('commentEntryDialog');
  let store = new Map();                     // id -> { id, text, author, date, done }
  let current = null;                        // the comment being looked at (its id)
  let lastList = [];                         // the attached comments in document order, from the last render

  // ---- the comments themselves ----
  function getComments() {
    return [...store.values()].sort((a, b) => commentNumber(a.id) - commentNumber(b.id)).map((c) => ({ ...c }));
  }
  function loadFromModel(model) {
    store = new Map(cleanComments(model && model.comments).map((c) => [c.id, { ...c }]));
    current = null;
  }
  function idsInText() {
    const ids = new Set();
    editor.getEditorState().read(() => {
      for (const n of $getRoot().getAllTextNodes()) for (const id of commentIdsOfStyle(n.getStyle())) ids.add(id);
    });
    return ids;
  }
  function nextId() {
    let n = 0;
    for (const id of store.keys()) n = Math.max(n, commentNumber(id) || 0);
    for (const id of idsInText()) n = Math.max(n, commentNumber(id) || 0);
    return `c${n + 1}`;
  }

  // ---- where each comment is, from the last render's model ----
  // The same (block, unit) numbering as word-linking's buildCellText: a block is unit 0, a list's items are units 0, 1 ...; inside a box,
  // its blocks are units 0, 1 ... and a list's items there u*1000 + item.
  function holdersOf(model) {
    const out = [];
    (model && model.blocks || []).forEach((b, i) => {
      if (!b) return;
      if (b.type === 'list') (b.items || []).forEach((it, u) => it && out.push({ block: i, unit: u, h: it }));
      else if (b.type === 'table') {                         // X7 (9 Dec 2026): a comment on a whole cell; units as buildCellText's (headers, then rows)
        const heads = Array.isArray(b.headers) ? b.headers : [];
        const rows = (Array.isArray(b.rows) ? b.rows : []).map((r) => (Array.isArray(r) ? r : []));
        const cols = Math.max(heads.length, ...rows.map((r) => r.length), 0);
        heads.forEach((c, ci) => { if (c && typeof c === 'object' && Array.isArray(c.comments)) out.push({ block: i, unit: ci, h: c, cell: { row: -1, col: ci } }); });
        rows.forEach((r, ri) => r.forEach((c, ci) => { if (c && typeof c === 'object' && Array.isArray(c.comments)) out.push({ block: i, unit: heads.length + ri * cols + ci, h: c, cell: { row: ri, col: ci } }); }));
      }
      else if ((b.type === 'box' || b.type === 'sidebar') && Array.isArray(b.blocks)) {
        b.blocks.forEach((cb, u) => {
          if (!cb) return;
          if (cb.type === 'list') (cb.items || []).forEach((it, li) => it && out.push({ block: i, unit: u * 1000 + li, h: it }));
          else out.push({ block: i, unit: u, h: cb });
        });
      } else out.push({ block: i, unit: 0, h: b });
    });
    return out;
  }
  // a holder offset -> the offset in word-linking's flat text of it (an equation is its LaTeX there, and runs of spaces are one)
  function flatOffset(h, off) {
    if (!Array.isArray(h.segments)) return off;
    let pos = 0, flat = 0;
    for (const s of h.segments) {
      if (!s) continue;
      if (s.type === 'math') { flat += (s.latex ? `$${s.latex}$` : '⟨equation⟩').length; continue; }
      const tx = typeof s.text === 'string' ? s.text : '';
      if (off <= pos + tx.length) return flat + tx.slice(0, off - pos).replace(/\s+/g, ' ').length;
      pos += tx.length;
      flat += tx.replace(/\s+/g, ' ').length;
    }
    return flat;
  }
  function plainOf(h) {
    if (Array.isArray(h.segments)) return h.segments.map((g) => (g && typeof g.text === 'string' ? g.text : '')).join('');
    return typeof h.text === 'string' ? h.text : '';
  }
  // the braille row a (block, unit, flat range) starts on, and its page and line
  function braillePlace(block, unit, fs, fe) {
    const trace = getTrace();
    if (!trace || !Array.isArray(trace.rows)) return null;
    let row = -1, first = -1;
    for (let r = 0; r < trace.rows.length; r++) {
      if (trace.rows[r] !== block) continue;
      if (first < 0) first = r;
      const cells = trace.rowCells && trace.rowCells[r];
      const list = Array.isArray(cells) ? cells : (cells && Array.isArray(cells.src) ? cells.src : null);
      if (list && list.some((c) => c && Number(c.u) === unit && c.c >= fs && c.c < Math.max(fe, fs + 1))) { row = r; break; }
    }
    if (row < 0) row = first;
    if (row < 0) return null;
    const starts = getPageStarts() || [];
    let page = 0;
    while (page + 1 < starts.length && starts[page + 1] <= row) page++;
    return { row, page: starts.length ? page + 1 : null, line: starts.length ? row - starts[page] + 1 : row + 1 };
  }
  function printPageBefore(model, block) {
    const blocks = (model && model.blocks) || [];
    for (let i = Math.min(block, blocks.length - 1); i >= 0; i--) {
      const b = blocks[i];
      if (b && b.type === 'pagenum') return String(b.page ?? b.text ?? '').trim() || null;
    }
    return null;
  }
  // every comment attached somewhere, in document order, with its words and places
  function attached(model) {
    const byId = new Map();
    for (const { block, unit, h, cell } of holdersOf(model)) {
      if (!Array.isArray(h.comments)) continue;
      const plain = cell ? cellPlainText(h) : plainOf(h);
      for (const r of h.comments) {
        if (!r || r.end <= r.start) continue;
        const piece = { block, unit, start: r.start, end: r.end, fs: cell ? 0 : flatOffset(h, r.start), fe: cell ? Math.max(1, plain.length) : flatOffset(h, r.end), words: cell ? plain : plain.slice(r.start, r.end), cell };
        if (!byId.has(r.id)) byId.set(r.id, { id: r.id, pieces: [] });
        byId.get(r.id).pieces.push(piece);
      }
    }
    const list = [...byId.values()];
    for (const c of list) {
      const p = c.pieces[0];
      c.order = [p.block, p.unit, p.start];
      c.words = c.pieces.map((x) => x.words.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' … ');
      c.place = braillePlace(p.block, p.unit, p.fs, p.fe);
      c.printPage = printPageBefore(model, p.block);
      c.info = store.get(c.id) || { id: c.id, text: '', author: '', date: '' };
    }
    list.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2] - b.order[2]);
    list.forEach((c, i) => { c.n = i + 1; });
    return list;
  }

  // ---- the braille tint ----
  function paintBraille() {
    if (!brailleEl) return;
    brailleEl.querySelectorAll('.bcell.cmt-cell').forEach((c) => c.classList.remove('cmt-cell', 'cmt-cell-current'));
    if (!transcriberToolsOn() || !lastList.length) return;
    if (brailleEl._virtualBraille && brailleEl._virtualBraille.isVirtualized && brailleEl._virtualBraille.isVirtualized()) return;   // a very long book: tinted only through Go to
    for (const c of lastList) {
      for (const p of c.pieces) {
        const rows = Array.from(brailleEl.querySelectorAll(`.brl-row[data-block="${p.block}"]`));
        rows.forEach(expandRowCells);
        for (const r of rows) {
          r.querySelectorAll('.bcell[data-char]').forEach((cell) => {
            if (Number(cell.dataset.unit) !== p.unit) return;
            const n = +cell.dataset.char;
            if (n < p.fs || n >= p.fe) return;
            cell.classList.add('cmt-cell');
            if (c.id === current) cell.classList.add('cmt-cell-current');
          });
        }
      }
    }
  }
  // the print tint of the comment being looked at (the others are tinted by CSS from the style: index.html)
  function paintCurrent() {
    let st = $id('commentCurrentStyle');
    if (!st) { st = document.createElement('style'); st.id = 'commentCurrentStyle'; document.head.appendChild(st); }
    st.textContent = current && commentNumber(current) != null
      ? `body.transcriber-tools .editor [style*=".${current}."], body.transcriber-tools .editor [data-cmt*=".${current}."] { background: var(--cmt-current); box-shadow: 0 2px 0 var(--accent); }` : '';
  }

  // ---- after every render: the list, the toolbar button, the tint ----
  function afterRender(model) {
    try {
      lastList = attached(model);
      const btn = $id('btnComments');
      if (btn) {
        btn.hidden = !lastList.length || !transcriberToolsOn();
        const open = lastList.filter((c) => !c.info.done).length;
        const lbl = $id('btnCommentsCount');
        if (lbl) lbl.textContent = String(open);
        btn.setAttribute('aria-label', t('app.comments.button_aria', { n: open }));
        btn.title = t('app.comments.button_title');
      }
      paintBraille();
      if (panel && panel.open) fillPanel();
    } catch (err) { console.warn('[comments] after render:', err); }
  }

  // ---- what a new comment is attached to ----
  const keyProp = () => `__lexicalKey_${editor.getKey()}`;
  function lexPoint(domNode, off) {
    let el = domNode && domNode.nodeType === 3 ? domNode.parentElement : domNode;
    while (el && el !== editorEl && el[keyProp()] == null) el = el.parentElement;
    if (!el || el === editorEl) return null;
    return [el[keyProp()], domNode.nodeType === 3 ? off : 0];
  }
  const WORD_CH = /[\p{L}\p{N}'’\-]/u;
  // { a: [key, offset], z: [key, offset], words } or null: the selection, else the word at the cursor
  // The browser's own selection when it is in the text (it is current at once; Lexical takes a click's new caret a moment later), else Lexical's.
  function domSelectionPoints() {
    const ds = window.getSelection();
    if (!ds || !ds.rangeCount || !editorEl.contains(ds.anchorNode) || !editorEl.contains(ds.focusNode)) return null;
    if (ds.anchorNode.nodeType !== 3 || ds.focusNode.nodeType !== 3) return null;
    const a = lexPoint(ds.anchorNode, ds.anchorOffset), z = lexPoint(ds.focusNode, ds.focusOffset);
    return a && z ? { a, z } : null;
  }
  function targetFromEditor() {
    let out = null;
    const dom = domSelectionPoints();
    editor.getEditorState().read(() => {
      let anchor = null, focus = null, collapsed = false;
      if (dom) {
        const an = $getNodeByKey(dom.a[0]), fn = $getNodeByKey(dom.z[0]);
        if ($isTextNode(an) && $isTextNode(fn)) {
          let a = dom.a, z = dom.z;
          if (a[0] !== z[0] ? fn.isBefore(an) : z[1] < a[1]) [a, z] = [z, a];
          anchor = { key: a[0], offset: a[1], type: 'text' }; focus = { key: z[0], offset: z[1], type: 'text' };
          collapsed = a[0] === z[0] && a[1] === z[1];
        }
      }
      if (!anchor) {
        const sel = $getSelection();
        if (!$isRangeSelection(sel)) return;
        const [s, e] = sel.isBackward() ? [sel.focus, sel.anchor] : [sel.anchor, sel.focus];
        anchor = { key: s.key, offset: s.offset, type: s.type }; focus = { key: e.key, offset: e.offset, type: e.type };
        collapsed = sel.isCollapsed();
      }
      if (!collapsed) {
        let words = '';
        const an = $getNodeByKey(anchor.key), fn = $getNodeByKey(focus.key);
        if ($isTextNode(an) && an === fn) words = an.getTextContent().slice(anchor.offset, focus.offset);
        else { const sel = $getSelection(); words = $isRangeSelection(sel) ? sel.getTextContent() : (window.getSelection()?.toString() || ''); }
        if (dom) words = window.getSelection()?.toString() || words;
        words = words.replace(/\s+/g, ' ').trim();
        if (!words) return;
        out = { a: [anchor.key, anchor.offset, anchor.type], z: [focus.key, focus.offset, focus.type], words };
        return;
      }
      const node = $getNodeByKey(anchor.key);
      if (!$isTextNode(node)) return;
      const text = node.getTextContent();
      let i = anchor.offset;
      if (!(i < text.length && WORD_CH.test(text[i])) && i > 0 && WORD_CH.test(text[i - 1])) i -= 1;
      if (!(i < text.length && WORD_CH.test(text[i]))) return;
      let s = i, e = i + 1;
      while (s > 0 && WORD_CH.test(text[s - 1])) s--;
      while (e < text.length && WORD_CH.test(text[e])) e++;
      out = { a: [node.getKey(), s, 'text'], z: [node.getKey(), e, 'text'], words: text.slice(s, e) };
    });
    return out;
  }
  // the print word of the braille cell last clicked (word-linking's highlight)
  function targetFromBraille() {
    const hl = typeof getActiveWordHighlight === 'function' ? getActiveWordHighlight() : null;
    if (!hl || hl.block == null) return null;
    const el = printUnitEl(hl.block, hl.unit);
    if (!el) return null;
    let range = null;
    try { const ct = typeof getCellText === 'function' ? getCellText() : null; range = charRangeInEl(el, hl.s, hl.e, ct ? ct[`${hl.block}:${hl.unit}`] : null); } catch { range = null; }
    if (!range) return null;
    const a = lexPoint(range.startContainer, range.startOffset), z = lexPoint(range.endContainer, range.endOffset);
    const words = range.toString().replace(/\s+/g, ' ').trim();
    return a && z && words ? { a: [...a, 'text'], z: [...z, 'text'], words } : null;
  }
  function inBraille() { const a = document.activeElement; return !!(a && brailleEl && brailleEl.contains(a)); }
  // X7 (9 Dec 2026): in a table cell, a comment is on the whole cell
  // The last table cell the keys were in, while they have not gone back to the text or the braille since (Insert > Comment takes the focus to the menu)
  let lastCell = null;
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    const c = t && t.closest ? t.closest('[data-table-key][data-row][data-col]') : null;
    if (c && editorEl.contains(c)) lastCell = c;
    else if (t && (editorEl.contains(t) || (brailleEl && brailleEl.contains(t)))) lastCell = null;
  }, true);
  function targetCell() {
    const a = document.activeElement;
    let el = a && a.closest ? a.closest('[data-table-key][data-row][data-col]') : null;
    if (!el && lastCell && lastCell.isConnected && !(a && (editorEl.contains(a) || (brailleEl && brailleEl.contains(a))))) el = lastCell;
    if (!el || !editorEl.contains(el)) return null;
    return { key: el.dataset.tableKey, row: Number(el.dataset.row), col: Number(el.dataset.col), words: (el.textContent || '').replace(/\s+/g, ' ').trim(), el };
  }
  const tableNodes = () => [...editor.getEditorState()._nodeMap.values()].filter((n) => n && typeof n.getType === 'function' && n.getType() === 'emboss-table');

  // ---- the comment dialog (add and edit) ----
  function askComment({ title, words, value = '' }) {
    if (!entry || entry.open) return Promise.resolve(null);
    const box = $id('commentEntryText');
    $id('commentEntryTitle').textContent = title;
    $id('commentEntryWords').textContent = words ? t('app.comments.on_words', { words: words.length > 120 ? `${words.slice(0, 117)}…` : words }) : '';
    box.value = value;
    const back = document.activeElement;
    return new Promise((resolve) => {
      const form = $id('commentEntryForm');
      let result = null;
      const onSubmit = (e) => { e.preventDefault(); result = box.value.trim(); entry.close(); };
      const onCancel = () => { result = null; entry.close(); };
      const onKey = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
      const onClose = () => {
        form.removeEventListener('submit', onSubmit);
        $id('commentEntryCancel').removeEventListener('click', onCancel);
        box.removeEventListener('keydown', onKey);
        entry.removeEventListener('close', onClose);
        const target = back && back.isConnected && typeof back.focus === 'function' && back !== document.body ? back : editorEl;
        try { target.focus(); } catch { /* the page is going away */ }
        resolve(result);
      };
      form.addEventListener('submit', onSubmit);
      $id('commentEntryCancel').addEventListener('click', onCancel);
      box.addEventListener('keydown', onKey);
      entry.addEventListener('close', onClose);   // Escape: result stays null
      entry.showModal();
      box.focus();
      box.select();
    });
  }

  // ---- adding, editing, done, deleting ----
  async function addCellComment(cell) {
    if (!cell.words) { const m = t('app.comments.nothing_selected'); setStatus(m); announce(m); return false; }
    const text = await askComment({ title: t('app.comments.add_title'), words: cell.words });
    if (!text) return false;
    const id = nextId();
    let ok = false;
    editor.update(() => {
      const n = $getNodeByKey(cell.key);
      if (!n || typeof n.setCellComments !== 'function') return;
      n.setCellComments(cell.row, cell.col, [...n.getCellCommentIds(cell.row, cell.col), id]);
      ok = true;
    }, { discrete: true });
    if (!ok) return false;
    store.set(id, { id, text, author: (getAuthor() || '').trim() || t('app.comments.default_author'), date: new Date().toISOString().slice(0, 10) });
    current = id;
    paintCurrent();
    onStoreChanged();
    try { cell.el.focus(); } catch { /* the cell was redrawn */ }
    const m = t('app.comments.added', { words: cell.words });
    setStatus(m); announce(m);
    return true;
  }
  async function addComment() {
    if (!transcriberToolsOn()) return false;
    const cell = targetCell();
    if (cell) return addCellComment(cell);
    const target = (inBraille() ? targetFromBraille() : null) || targetFromEditor() || (inBraille() ? null : targetFromBraille());
    if (!target) { const m = t('app.comments.nothing_selected'); setStatus(m); announce(m); return false; }
    const text = await askComment({ title: t('app.comments.add_title'), words: target.words });
    if (!text) return false;
    const id = nextId();
    let ok = false;
    editor.update(() => {
      const a = $getNodeByKey(target.a[0]), z = $getNodeByKey(target.z[0]);
      if (!a || !z || typeof a.select !== 'function') return;
      if ($isTextNode(a)) a.select(target.a[1], target.a[1]); else a.select(target.a[1], target.a[1]);
      const sel = $getSelection();
      if (!$isRangeSelection(sel)) return;
      sel.anchor.set(target.a[0], target.a[1], target.a[2] || 'text');
      sel.focus.set(target.z[0], target.z[1], target.z[2] || 'text');
      for (const n of sel.extract()) {
        if (!$isTextNode(n) || !n.getTextContent()) continue;
        n.setStyle(withCommentIds(n.getStyle(), [...commentIdsOfStyle(n.getStyle()), id]));
        ok = true;
      }
    }, { discrete: true });
    if (!ok) { const m = t('app.comments.nothing_selected'); setStatus(m); announce(m); return false; }
    store.set(id, { id, text, author: (getAuthor() || '').trim() || t('app.comments.default_author'), date: new Date().toISOString().slice(0, 10) });
    current = id;
    paintCurrent();
    onStoreChanged();
    const m = t('app.comments.added', { words: target.words });
    setStatus(m); announce(m);
    return true;
  }
  async function editComment(id) {
    const c = store.get(id);
    if (!c) return;
    const words = (lastList.find((x) => x.id === id) || {}).words || '';
    const text = await askComment({ title: t('app.comments.edit_title'), words, value: c.text });
    if (text == null || !text || text === c.text) return;
    c.text = text;
    onStoreChanged();
    announce(t('app.comments.edited'));
  }
  function setDone(id, done) {
    const c = store.get(id);
    if (!c) return;
    if (done) c.done = true; else delete c.done;
    onStoreChanged();
    announce(done ? t('app.comments.marked_done') : t('app.comments.marked_not_done'));
  }
  function deleteComment(id) {
    editor.update(() => {
      for (const n of $getRoot().getAllTextNodes()) {
        const ids = commentIdsOfStyle(n.getStyle());
        if (ids.includes(id)) n.setStyle(withCommentIds(n.getStyle(), ids.filter((x) => x !== id)));
      }
      for (const tn of tableNodes()) { const w = $getNodeByKey(tn.getKey()); if (w && typeof w.removeCellComment === 'function') w.removeCellComment(id); }   // X7: and off any table cell
    }, { discrete: true });
    if (current === id) { current = null; paintCurrent(); }
    // the comment itself stays in the store, so Undo brings it back with its words; a save writes only comments still in the text
    announce(t('app.comments.deleted'));
  }
  function goTo(id) {
    const cellEl = editorEl.querySelector(`[data-table-key][data-cmt*=".${id}."]`);   // X7: a comment on a table cell: the keys go to the cell
    if (cellEl && !editorEl.querySelector(`[style*=".${id}."]`)) {
      current = id; paintCurrent(); paintBraille();
      cellEl.scrollIntoView({ block: 'center' });
      try { cellEl.focus(); const r = document.createRange(); r.selectNodeContents(cellEl); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } catch { /* not focusable */ }
      return true;
    }
    let found = false;
    editor.update(() => {
      const nodes = $getRoot().getAllTextNodes().filter((n) => commentIdsOfStyle(n.getStyle()).includes(id));
      if (!nodes.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      first.select(0, 0);
      const sel = $getSelection();
      if ($isRangeSelection(sel)) sel.focus.set(last.getKey(), last.getTextContentSize(), 'text');
      found = true;
    });
    if (!found) return false;
    current = id;
    paintCurrent();
    paintBraille();
    const c = lastList.find((x) => x.id === id);
    const el = c ? brailleEl?.querySelector(`.brl-row[data-row="${c.place ? c.place.row : -1}"]`) : null;
    const vb = brailleEl && brailleEl._virtualBraille;
    if (c && c.place) {
      if (vb && vb.isVirtualized && vb.isVirtualized()) vb.scrollToRow(c.place.row, 0);
      else el?.scrollIntoView({ block: 'center' });
    }
    requestAnimationFrame(() => {
      const dom = editorEl.querySelector(`[style*=".${id}."]`);
      dom?.scrollIntoView({ block: 'center' });
    });
    return true;
  }
  function step(dir) {
    const shown = lastList.filter((c) => !c.info.done || $id('commentsShowDone')?.checked);
    if (!shown.length) { announce(t('app.comments.none')); return; }
    let i = shown.findIndex((c) => c.id === current);
    i = i < 0 ? (dir > 0 ? 0 : shown.length - 1) : (i + dir + shown.length) % shown.length;
    const c = shown[i];
    goTo(c.id);
    if (panel && panel.open) { fillPanel(); panel.querySelector(`.cmt-item[data-id="${c.id}"] .cmt-go`)?.focus(); }
    announce(describe(c));
  }

  // ---- the panel ----
  function fmtDate(d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return d || '';
    try { return new Date(`${d}T12:00:00`).toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return d; }
  }
  function placeText(c) {
    const parts = [];
    if (c.place && c.place.page != null) parts.push(t('app.comments.braille_place', { page: c.place.page, line: c.place.line }));
    if (c.printPage) parts.push(t('app.comments.print_place', { page: c.printPage }));
    return parts.join(', ');
  }
  function describe(c) {
    return t('app.comments.describe', { n: c.n, words: c.words, text: c.info.text, place: placeText(c) || '' });
  }
  function fillPanel() {
    const ul = $id('commentsList');
    if (!ul) return;
    const showDone = !!$id('commentsShowDone')?.checked;
    const shown = lastList.filter((c) => showDone || !c.info.done);
    const doneCount = lastList.filter((c) => c.info.done).length;
    $id('commentsSummary').textContent = lastList.length
      ? t('app.comments.summary', { n: lastList.length - doneCount, done: doneCount })
      : t('app.comments.none');
    const focusedId = document.activeElement?.closest?.('.cmt-item')?.dataset.id;
    const focusedCls = document.activeElement?.className;
    ul.textContent = '';
    for (const c of shown) {
      const li = document.createElement('li');
      li.className = 'cmt-item' + (c.info.done ? ' cmt-done' : '') + (c.id === current ? ' cmt-current' : '');
      li.dataset.id = c.id;
      const head = document.createElement('p');
      head.className = 'cmt-head';
      head.textContent = t('app.comments.item_heading', { n: c.n });
      const q = document.createElement('blockquote');
      q.className = 'cmt-quote';
      q.textContent = `“${c.words.length > 160 ? `${c.words.slice(0, 157)}…` : c.words}”`;
      const body = document.createElement('p');
      body.className = 'cmt-text';
      body.textContent = c.info.text;
      const meta = document.createElement('p');
      meta.className = 'cmt-meta';
      meta.textContent = [c.info.author, fmtDate(c.info.date), placeText(c), c.info.done ? t('app.comments.done_badge') : ''].filter(Boolean).join(' · ');
      const acts = document.createElement('div');
      acts.className = 'cmt-actions';
      const mk = (cls, key, onClick, extra = {}) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = cls; b.textContent = t(key);
        b.setAttribute('aria-label', t(`${key}_aria`, { n: c.n }));
        for (const [k, v] of Object.entries(extra)) b.setAttribute(k, v);
        b.addEventListener('click', onClick);
        return b;
      };
      acts.append(
        mk('cmt-go', 'app.comments.go', () => { goTo(c.id); fillPanel(); announce(describe(c)); }),
        mk('cmt-edit', 'app.comments.edit', () => editComment(c.id)),
        mk('cmt-done-btn', 'app.comments.done', () => setDone(c.id, !c.info.done), { 'aria-pressed': c.info.done ? 'true' : 'false' }),
        mk('cmt-delete', 'app.comments.delete', () => { deleteComment(c.id); requestAnimationFrame(() => ($id('commentsList')?.querySelector('.cmt-go') || $id('commentsClose'))?.focus()); }),
      );
      li.append(head, q, body, meta, acts);
      ul.appendChild(li);
    }
    if (focusedId && focusedCls) {
      const again = ul.querySelector(`.cmt-item[data-id="${focusedId}"] .${String(focusedCls).split(/\s+/)[0]}`);
      if (again) again.focus();
    }
    const any = shown.length > 0;
    $id('commentsPrev').disabled = !any;
    $id('commentsNext').disabled = !any;
    const openOnes = lastList.some((c) => !c.info.done);
    $id('commentsSaveText').disabled = !openOnes;
    $id('commentsSaveWord').disabled = !openOnes;
  }
  function openPanel() {
    if (!panel || !transcriberToolsOn()) return;
    fillPanel();
    if (!panel.open) panel.show();
    ($id('commentsList')?.querySelector('.cmt-current .cmt-go') || $id('commentsList')?.querySelector('.cmt-go') || $id('commentsAdd'))?.focus();
  }
  function closePanel() { if (panel && panel.open) panel.close(); editorEl.focus(); }

  // ---- the list to send back ----
  function openOnes() { return lastList.filter((c) => !c.info.done); }
  function listTitle() { const ti = (getDocTitle() || '').trim(); return ti ? t('app.comments.list_title_named', { title: ti }) : t('app.comments.list_title'); }
  function fileBase() { return ((getDocTitle() || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'document') + '-comments'; }
  function listAsText() {
    const lines = [listTitle(), t('app.comments.list_date', { date: fmtDate(new Date().toISOString().slice(0, 10)) }), ''];
    for (const c of openOnes()) {
      lines.push(t('app.comments.item_heading', { n: c.n }) + (placeText(c) ? ` - ${placeText(c)}` : ''));
      lines.push(t('app.comments.on_words', { words: c.words }));
      lines.push(c.info.text);
      const by = [c.info.author, fmtDate(c.info.date)].filter(Boolean).join(', ');
      if (by) lines.push(`(${by})`);
      lines.push('');
    }
    return lines.join('\r\n');
  }
  function listAsModel() {
    const blocks = [{ type: 'para', text: t('app.comments.list_date', { date: fmtDate(new Date().toISOString().slice(0, 10)) }) }];
    for (const c of openOnes()) {
      blocks.push({ type: 'heading', level: 2, text: t('app.comments.item_heading', { n: c.n }) + (placeText(c) ? ` - ${placeText(c)}` : '') });
      blocks.push({ type: 'para', style: 'quote', text: t('app.comments.on_words', { words: c.words }) });
      blocks.push({ type: 'para', text: c.info.text });
      const by = [c.info.author, fmtDate(c.info.date)].filter(Boolean).join(', ');
      if (by) blocks.push({ type: 'para', text: `(${by})` });
    }
    return { title: listTitle(), blocks: [{ type: 'title', text: listTitle() }, ...blocks] };
  }
  function saveList(kind) {
    if (!openOnes().length) return;
    const name = `${fileBase()}.${kind === 'word' ? 'docx' : 'txt'}`;
    const blob = kind === 'word' ? exportToDocxBlob(listAsModel(), listTitle()) : new Blob(['﻿' + listAsText()], { type: 'text/plain;charset=utf-8' });
    saveBlob(blob, name);
    const m = t('app.comments.list_saved', { file: name });
    setStatus(m); announce(m);
  }

  // ---- wiring ----
  if (panel) {
    $id('commentsClose')?.addEventListener('click', closePanel);
    $id('commentsAdd')?.addEventListener('click', () => { closePanelForAdd(); });
    $id('commentsPrev')?.addEventListener('click', () => step(-1));
    $id('commentsNext')?.addEventListener('click', () => step(1));
    $id('commentsShowDone')?.addEventListener('change', fillPanel);
    $id('commentsSaveText')?.addEventListener('click', () => saveList('text'));
    $id('commentsSaveWord')?.addEventListener('click', () => saveList('word'));
    panel.addEventListener('cancel', (e) => { e.preventDefault(); closePanel(); });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !panel.open || (entry && entry.open)) return;
      if (document.querySelector('dialog[open]:modal')) return;
      e.preventDefault(); closePanel();
    });
  }
  // "Add comment" in the panel: the words are the ones selected in the document (the panel does not take them away)
  async function closePanelForAdd() {
    editorEl.focus();
    await addComment();
    if (panel && panel.open) { fillPanel(); panel.querySelector('.cmt-current .cmt-go')?.focus(); }
  }
  $id('btnComment')?.addEventListener('click', (e) => { e.preventDefault(); addComment(); });
  $id('btnComments')?.addEventListener('click', (e) => { e.preventDefault(); openPanel(); });
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.shiftKey || e.code !== 'KeyM') return;
    if (!transcriberToolsOn()) return;
    if (document.querySelector('dialog[open]:modal')) return;
    const a = document.activeElement;
    if (a && !(editorEl.contains(a) || (brailleEl && brailleEl.contains(a)) || a === document.body)) return;
    e.preventDefault(); e.stopPropagation();
    addComment().then(() => { if (panel && panel.open) fillPanel(); });
  }, true);

  // A document with comments opened while Transcriber tools are off: say so once (the comments are kept and saved)
  function noticeIfHidden(model) {
    if (transcriberToolsOn()) return;
    const n = attached(model).length;
    if (n) setStatus(t('app.comments.hidden_notice', { n }));
  }
  function onToolsChanged() { paintCurrent(); afterRender(getModel() || {}); if (!transcriberToolsOn() && panel && panel.open) panel.close(); }

  return { getComments, loadFromModel, afterRender, addComment, openPanel, closePanel, goTo, step, noticeIfHidden, onToolsChanged, listAsText, getList: () => lastList };
}
