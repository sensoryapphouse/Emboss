// The flat print text of every (block, unit) of a model - a block is unit 0, a list's items 0, 1 ..., a table's cells (headers first), a box's
// blocks (and u*1000 + item for a list in a box) - the text the braille cells' data-char offsets count in (format/document.mjs traceRows).
// Moved out of word-linking.mjs's buildCellText unchanged (X6, 5 Dec 2026) so the interline print can use it too.
import { cellSegments } from '/format/cell-markup.mjs';

export function flatSegTextOf(segments) {
  return (segments || []).map((s) => (s && s.type === 'math') ? (s.latex ? `$${s.latex}$` : '⟨equation⟩') : ((s && s.text) || '').replace(/\s+/g, ' ')).join('');
}
export function flatCellTexts(model) {
  const cellText = {};
  (model.blocks || []).forEach((b, i) => {
    if (!b) return;
    if (b.type === 'list') {
      (b.items || []).forEach((it, u) => { cellText[`${i}:${u}`] = it.segments ? flatSegTextOf(it.segments) : (it.text || ''); });
    } else if (b.type === 'table') {
      const rawHeaders = Array.isArray(b.headers) ? b.headers : [];
      const rawRows = (Array.isArray(b.rows) ? b.rows : []).map((r) => (Array.isArray(r) ? r : (r == null ? [] : [r])));
      const colCount = Math.max(rawHeaders.length, ...rawRows.map((r) => r.length));
      const headerCount = rawHeaders.length;
      for (let ci = 0; ci < headerCount; ci++) {
        cellText[`${i}:${ci}`] = flatSegTextOf(cellSegments(rawHeaders[ci]));
      }
      rawRows.forEach((r, ri) => {
        for (let ci = 0; ci < colCount; ci++) {
          const unit = headerCount + ri * colCount + ci;
          cellText[`${i}:${unit}`] = flatSegTextOf(cellSegments(r && r[ci]));
        }
      });
      if (headerCount === 0 && rawRows.length === 0 && (b.title || b.caption)) {
        cellText[`${i}:0`] = String(b.title || b.caption);
      }
    } else if (b.type === 'tnpage') {
      let u = 0;   // same order as the formatter's tnpageParas: each entry, then its further paragraphs
      const add = (o) => { const tx = o.segments ? flatSegTextOf(o.segments) : (o.text || ''); if (String(tx).trim()) cellText[`${i}:${u++}`] = tx; };
      for (const e of (Array.isArray(b.entries) ? b.entries : [])) { if (!e) continue; add(e); (Array.isArray(e.paragraphs) ? e.paragraphs : []).forEach((pp) => pp && add(pp)); }
    } else if (b.type === 'sympage') {
      (Array.isArray(b._shown) ? b._shown : []).forEach((tx, u) => { if (String(tx).trim()) cellText[`${i}:${u}`] = tx; });
    } else if (b.type === 'box' || b.type === 'sidebar') {
      if (Array.isArray(b.blocks) && b.blocks.length) {
        b.blocks.forEach((cb, u) => {
          if (cb.type === 'list' && Array.isArray(cb.items)) {
            cb.items.forEach((it, liIdx) => {
              const itemUnit = u * 1000 + liIdx;
              cellText[`${i}:${itemUnit}`] = it.segments ? flatSegTextOf(it.segments) : (it.text || '');
            });
            cellText[`${i}:${u}`] = cb.items.map(it => (it.segments ? flatSegTextOf(it.segments) : (it.text || ''))).join(' ');
          } else {
            cellText[`${i}:${u}`] = cb.segments ? flatSegTextOf(cb.segments) : (cb.text || '');
          }
        });
      } else {
        cellText[`${i}:0`] = b.segments ? flatSegTextOf(b.segments) : (b.text || b.title || '');
      }
    } else {
      cellText[`${i}:0`] = b.segments ? flatSegTextOf(b.segments) : (b.text || '');
    }
  });
  return cellText;
}

// X6 (Paul, 1 Nov 2026; 5 Dec 2026: a tick box in the braille pane, and in the ink print of the braille): the print each braille line came
// from, for a sighted reader. For line i the braille cells name their print characters (trace.rowCells[i]: { u: unit, c: offset in the flat
// text }); the print is the flat text from the first such character to the end of the word holding the last (a contraction's cell names
// only its first letter). A line with cells from several units (a table row) shows each unit's words, in order, three spaces apart. A line with
// no linked cells (a running head, page number, blank, contents) has none.
export function interlineRowTexts(trace, cellTexts, lineCount) {
  const out = new Array(lineCount).fill('');
  if (!trace || !Array.isArray(trace.rows)) return out;
  for (let i = 0; i < lineCount; i++) {
    const bi = trace.rows[i];
    if (bi == null || bi < 0) continue;
    const raw = trace.rowCells ? trace.rowCells[i] : null;
    const cells = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.src) ? raw.src : null);
    if (!cells) continue;
    const units = new Map();                               // unit -> [min, max], in the order the line meets them
    for (const c of cells) {
      if (!c || typeof c.c !== 'number' || c.u == null) continue;
      const r = units.get(c.u);
      if (!r) units.set(c.u, [c.c, c.c]);
      else { r[0] = Math.min(r[0], c.c); r[1] = Math.max(r[1], c.c); }
    }
    const parts = [];
    for (const [u, [lo, hi]] of units) {
      const text = cellTexts[`${bi}:${u}`];
      if (typeof text !== 'string' || lo >= text.length) continue;
      let end = hi + 1;
      while (end < text.length && !/\s/.test(text[end])) end++;   // to the end of the last word
      const piece = text.slice(lo, end).trim();
      if (piece) parts.push(piece);
    }
    out[i] = parts.join('   ').replace(/\$([^$]*)\$/g, (m, tex) => readableTex(tex));   // an equation in print form, not its LaTeX
  }
  return out;
}

// An equation's LaTeX as a sighted reader would write it in a line of print (X6): common commands as their symbols, ^2 as ², braces dropped.
const TEX_SYMBOLS = { pi: 'π', times: '×', div: '÷', cdot: '·', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', infty: '∞',
  sqrt: '√', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', theta: 'θ', lambda: 'λ', mu: 'μ', sigma: 'σ', phi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω',
  degree: '°', circ: '°', rightarrow: '→', to: '→', leftarrow: '←', sum: 'Σ', int: '∫', angle: '∠', perp: '⊥', parallel: '∥', in: '∈', cup: '∪', cap: '∩',
  left: '', right: '', quad: ' ', qquad: ' ', ',': ' ', ';': ' ', '!': '', mathrm: '', text: '', operatorname: '', displaystyle: '' };
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', n: 'ⁿ' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
export function readableTex(tex) {
  let t = String(tex || '');
  t = t.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2');
  t = t.replace(/\\([A-Za-z]+) ?|\\([,;!])/g, (m, a1, a2) => { const name = a1 || a2; return Object.prototype.hasOwnProperty.call(TEX_SYMBOLS, name) ? TEX_SYMBOLS[name] : name; });
  t = t.replace(/\^\{?([0-9+\-n]+)\}?/g, (m, x) => ([...x].every((c) => SUP[c]) ? [...x].map((c) => SUP[c]).join('') : `^${x}`));
  t = t.replace(/_\{?([0-9]+)\}?/g, (m, x) => [...x].map((c) => SUB[c]).join(''));
  return t.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}
