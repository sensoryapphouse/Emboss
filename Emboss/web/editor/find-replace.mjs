// ---- X3 (Paul, 1 Nov 2026): Find and replace, including by paragraph style ("select similar" in other braille software) ----
// Ctrl/⌘+F opens a dialog that is not modal (the document stays in use). Find next / Previous, Replace, Replace all (one undo step),
// Match case, Whole words. "Only in" limits the search to paragraphs of one style; with nothing typed in Find, Find next goes from one
// paragraph of that style to the next. "Change them all" restyles every paragraph of the "Only in" style (paragraph-level styles only:
// lists, tables and boxes are changed one at a time from the style menu). The match is drawn with the CSS Custom Highlight API, so the
// document's text and its DOM are untouched. Text inside tables (their cells are separate boxes) and equations is not searched.
// What editor.mjs hands in: editor and the Lexical helpers, announce, t, editorEl, getModel (the last block model), styles (the paragraph
// style list: [{ value, label }]), applyBlockStyle (the style menu's own), and the paragraph styles that may be changed in bulk.
export function createFindReplace({ editor, $getRoot, $getNodeByKey, $isTextNode, $isElementNode, $isDecoratorNode, announce, t, editorEl, getModel, getStyles, applyBlockStyle, RESTYLABLE }) {
  const $id = (id) => document.getElementById(id);
  const dlg = $id('findDialog');
  if (!dlg) return { openFind: () => {} };
  const keyProp = () => `__lexicalKey_${editor.getKey()}`;
  let matches = [], current = -1;

  // A model block's paragraph style, as the style menu names it
  function styleOf(b) {
    if (!b) return 'p';
    if (b.type === 'heading') return `h${Math.min(3, Math.max(1, Number(b.level) || 1))}`;
    if (b.type === 'list') { const k = String(b.kind || ''); return ['plain', 'index', 'toc', 'exercise'].includes(k) ? k : (b.ordered || k === 'number' || k === 'ordered' ? 'number' : 'bullet'); }
    if (b.type === 'table') return b.format === 'listed' ? 'table-listed' : 'table-spatial';
    if (b.type === 'box' || b.type === 'sidebar') return 'sidebar';
    if (b.type === 'code') return 'code';
    if (b.type === 'caption') return 'caption';
    if (b.type === 'footnote') return 'footnote';
    if (b.type === 'note') return 'note';
    if (b.type === 'attribution') return 'attribution';
    if (b.type === 'play') return b.subtype === 'verse' ? 'poem' : (b.subtype === 'stage' ? 'stage' : 'dialogue');
    const st = String(b.style || '');
    if (st === 'quote' || st === 'blockquote') return 'quote';
    if (['poem', 'verse', 'poetry'].includes(st)) return 'poem';
    return st && ['caption', 'attribution', 'footnote', 'note', 'stage', 'dialogue', 'code'].includes(st) ? st : 'p';
  }
  // The style of the paragraph a Lexical element is in (its model block, found through the print pane's data-block-idx)
  function styleOfElement(key) {
    const el = editor.getElementByKey(key);
    const host = el && el.closest('[data-block-idx]');
    const idx = host ? Number(host.dataset.blockIdx) : NaN;
    return Number.isFinite(idx) ? styleOf(getModel()?.blocks?.[idx]) : 'p';
  }
  // Every element that holds text directly (a paragraph, heading, list item, quote): its text and where each text node sits in it
  function textBlocks() {
    const out = [];
    editor.getEditorState().read(() => {
      const walk = (node) => {
        if (!$isElementNode(node)) return;
        const kids = node.getChildren();
        if (kids.some((k) => $isTextNode(k))) {
          let text = '', parts = [];
          for (const k of kids) {
            if ($isTextNode(k)) { const s = k.getTextContent(); parts.push({ key: k.getKey(), start: text.length, end: text.length + s.length }); text += s; }
            else { text += '￼'; }                    // an equation, a note mark …: a separator no search matches across
          }
          out.push({ key: node.getKey(), text, parts });
        }
        for (const k of kids) if ($isElementNode(k)) walk(k);
      };
      walk($getRoot());
    });
    return out;
  }
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function search() {
    const q = $id('findText').value, style = $id('findStyle').value;
    const blocks = textBlocks().filter((b) => !style || styleOfElement(b.key) === style);
    matches = [];
    if (!q) { for (const b of blocks) if (b.text.replace(/￼/g, '').trim()) matches.push({ block: b, start: 0, end: 0, whole: true }); return; }
    const flags = $id('findCase').checked ? 'gu' : 'giu';
    const re = new RegExp($id('findWhole').checked ? `(?<![\\p{L}\\p{N}])${esc(q)}(?![\\p{L}\\p{N}])` : esc(q), flags);
    for (const b of blocks) for (const m of b.text.matchAll(re)) if (!m[0].includes('￼')) matches.push({ block: b, start: m.index, end: m.index + m[0].length });
  }
  // text offset in a block -> [text node key, offset]
  function pointAt(block, off, preferEnd) {
    for (const p of block.parts) if (off >= p.start && (off < p.end || (preferEnd && off === p.end))) return [p.key, off - p.start];
    const last = block.parts[block.parts.length - 1];
    return last ? [last.key, last.end - last.start] : null;
  }
  function domRange(m) {
    const a = pointAt(m.block, m.start, false), z = pointAt(m.block, m.whole ? m.block.text.length : m.end, true);
    if (!a || !z) return null;
    const na = editor.getElementByKey(a[0]), nz = editor.getElementByKey(z[0]);
    const ta = na && (na.nodeType === 3 ? na : na.firstChild), tz = nz && (nz.nodeType === 3 ? nz : nz.firstChild);
    if (!ta || !tz) return null;
    const r = document.createRange();
    try { r.setStart(ta, Math.min(a[1], ta.length)); r.setEnd(tz, Math.min(z[1], tz.length)); } catch { return null; }
    return r;
  }
  function show(i) {
    if (!matches.length) { clearHighlight(); say(t($id('findText').value ? 'app.find.none' : 'app.find.none_style')); current = -1; return; }
    current = ((i % matches.length) + matches.length) % matches.length;
    const m = matches[current];
    const r = domRange(m);
    if (r && globalThis.CSS && CSS.highlights && typeof Highlight === 'function') CSS.highlights.set('emboss-find', new Highlight(r));
    (r ? r.startContainer.parentElement : editor.getElementByKey(m.block.key))?.scrollIntoView({ block: 'center' });
    // the editor's own selection follows, so closing the dialog leaves the cursor on the match
    const a = pointAt(m.block, m.start, false), z = pointAt(m.block, m.whole ? m.start : m.end, true);
    if (a && z) editor.update(() => { const n = $getNodeByKey(a[0]); if (n) { const sel = n.select(a[1], a[1]); sel.focus.set(z[0], z[1], 'text'); } });
    say(t(m.whole ? 'app.find.at_style' : 'app.find.at', { n: current + 1, total: matches.length }));
  }
  function clearHighlight() { try { CSS.highlights?.delete('emboss-find'); } catch { /* no highlight API */ } }
  function say(text) { $id('findStatus').textContent = text; }
  function step(dir) {
    const before = current >= 0 ? matches[current] : null;
    search();
    if (!matches.length) { show(0); return; }
    if (!before) { show(dir > 0 ? 0 : matches.length - 1); return; }
    const order = new Map(textBlocks().map((b, i) => [b.key, i]));       // the next match after the one shown, or the one before it
    const cmp = (m) => ((order.get(m.block.key) ?? 0) - (order.get(before.block.key) ?? 0)) || (m.start - before.start);
    if (dir > 0) { const i = matches.findIndex((m) => cmp(m) > 0); show(i < 0 ? 0 : i); }
    else { let i = -1; matches.forEach((m, k) => { if (cmp(m) < 0) i = k; }); show(i < 0 ? matches.length - 1 : i); }
  }
  // Replace the matches given (last first, so earlier offsets stay right), in ONE editor update: one undo step
  function replace(list) {
    const rep = $id('findReplace').value;
    const sorted = [...list].filter((m) => !m.whole).sort((x, y) => (x.block.key === y.block.key ? y.start - x.start : 0));
    let n = 0;
    editor.update(() => {
      const byBlock = new Map();
      for (const m of sorted) { if (!byBlock.has(m.block.key)) byBlock.set(m.block.key, []); byBlock.get(m.block.key).push(m); }
      for (const ms of byBlock.values()) {
        ms.sort((x, y) => y.start - x.start);
        for (const m of ms) {
          const a = pointAt(m.block, m.start, false), z = pointAt(m.block, m.end, true);
          const na = a && $getNodeByKey(a[0]);
          if (!na) continue;
          const sel = na.select(a[1], a[1]); sel.focus.set(z[0], z[1], 'text');
          sel.insertText(rep); n++;
        }
      }
    });
    return n;
  }
  function fillStyles() {
    const styles = getStyles();
    const present = new Set((getModel()?.blocks || []).map(styleOf));
    const only = $id('findStyle'), to = $id('findRestyleTo');
    const keep = only.value, keepTo = to.value;
    only.replaceChildren(new Option(t('app.find.any_style'), ''), ...styles.filter((s) => present.has(s.value)).map((s) => new Option(s.label, s.value)));
    to.replaceChildren(...styles.filter((s) => RESTYLABLE.has(s.value)).map((s) => new Option(s.label, s.value)));
    if ([...only.options].some((o) => o.value === keep)) only.value = keep;
    if ([...to.options].some((o) => o.value === keepTo)) to.value = keepTo;
  }
  function restyleAll() {
    const from = $id('findStyle').value, to = $id('findRestyleTo').value;
    if (!from) { say(t('app.find.restyle_need_style')); $id('findStyle').focus(); return; }
    if (!RESTYLABLE.has(from)) { say(t('app.find.restyle_not_paragraph')); return; }
    const keys = textBlocks().filter((b) => styleOfElement(b.key) === from).map((b) => b.key);
    for (const key of keys) {
      editor.update(() => { const n = $getNodeByKey(key); if (n && typeof n.selectStart === 'function') n.selectStart(); }, { discrete: true });
      applyBlockStyle(to);
    }
    clearHighlight(); matches = []; current = -1;
    say(t('app.find.restyled', { n: keys.length, to: $id('findRestyleTo').selectedOptions[0]?.text || to }));
    announce($id('findStatus').textContent);
    fillStyles(); $id('findRestyle').focus();
  }
  function openFind() {
    fillStyles();
    const sel = window.getSelection();
    const picked = sel && !sel.isCollapsed && editorEl.contains(sel.anchorNode) ? String(sel).trim() : '';
    if (picked && !picked.includes('\n') && picked.length <= 200) $id('findText').value = picked;
    if (!dlg.open) dlg.show();
    $id('findText').focus(); $id('findText').select();
    matches = []; current = -1; say('');
  }
  function closeFind() { clearHighlight(); dlg.close(); editor.focus(); }

  $id('findForm').addEventListener('submit', (e) => { e.preventDefault(); step(1); });
  $id('findPrev').addEventListener('click', () => step(-1));
  $id('findReplaceOne').addEventListener('click', () => {
    if (current < 0 || !matches[current] || matches[current].whole) { step(1); return; }
    const m = matches[current];
    replace([m]);
    matches = []; current = -1;
    search();
    if (matches.length) { const after = matches.findIndex((x) => x.block.key === m.block.key ? x.start >= m.start + $id('findReplace').value.length : false); show(after >= 0 ? after : 0); }
    else { clearHighlight(); say(t('app.find.replaced_last')); }
  });
  $id('findReplaceAll').addEventListener('click', () => {
    search();
    const n = $id('findText').value ? replace(matches) : 0;
    clearHighlight(); matches = []; current = -1;
    say(t('app.find.replaced_all', { n }));
    announce($id('findStatus').textContent);
    $id('findText').focus();
  });
  $id('findRestyle').addEventListener('click', restyleAll);
  $id('findClose').addEventListener('click', closeFind);
  for (const id of ['findText', 'findStyle', 'findCase', 'findWhole']) $id(id).addEventListener(id === 'findText' ? 'input' : 'change', () => { matches = []; current = -1; clearHighlight(); say(''); });
  // Escape closes it wherever the focus is (after Replace all the focus may have left the dialog), unless another dialog is open on top
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !dlg.open) return;
    if ([...document.querySelectorAll('dialog[open]')].some((d) => d !== dlg)) return;
    e.preventDefault(); e.stopPropagation(); closeFind();
  }, true);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeFind(); });
  return { openFind, closeFind };
}
