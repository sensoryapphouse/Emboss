// Cleanup batch item 1 (fable-review-11nov.md, "R21a additions": "the numeric-indicator transcriber's note is shown in the Graph dialog but not put
// in the document"). BANA Tactile Graphics 2022, 6.6.2.1: numbers on a graph's axes without numeric indicators need a transcriber's note.
// The plotter carries that note on the SVG (data-note, like data-key), and the BRF holds it in the graphic's transcriber's note (5.6.2, as R22 lays it out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('');
globalThis.DOMParser = dom.window.DOMParser; globalThis.XMLSerializer = dom.window.XMLSerializer;
const { plotTactileFunction } = await import('../format/math-plotter.mjs');
const { formatDocument, formatBlock, traceBlock } = await import('../format/document.mjs');

const up = (s) => String(s || '').toUpperCase();
const translatePos = (s) => { const b = up(s); return { braille: b, inputPos: Array.from(b, (_, i) => i) }; };
const base = (extra) => ({ mode: 'bana', standard: 'bana', width: 38, depth: 25, translate: up, suppressHeader: true, docEndMarker: false, ...extra });
const withNote = plotTactileFunction('x^2-4', { targetDevice: 'swell', xMin: -5, xMax: 5, yMin: -5, yMax: 5 });   // four quadrants: no numeric indicators in "auto"
const without = plotTactileFunction('x^2', { targetDevice: 'swell', xMin: 0, xMax: 5, yMin: 0, yMax: 25 });          // one quadrant: indicators kept
const doc = (p) => ({ title: 'Book', blocks: [{ type: 'graphic', svg: p.svg, title: p.title, alt: p.title }] });

test('a multi-quadrant graph without numeric indicators carries its transcriber\'s note on the SVG', () => {
  assert.ok(withNote.notes.length, 'the plotter calls for a note');
  assert.match(withNote.svg, /data-note="/);
  assert.equal(without.notes.length, 0);
  assert.doesNotMatch(without.svg, /data-note=/);
});

test('the BRF holds the note in the graphic\'s transcriber\'s note, inline and for a separate graphic page', () => {
  for (const graphicPages of [undefined, 'separate']) {
    const out = formatDocument(doc(withNote), base({ graphicPages }));
    assert.match(out.replace(/\s+/g, ' '), /NUMERIC INDICATORS? (ARE|IS) OMITTED/i, `graphicPages=${graphicPages}`);
  }
  const plain = formatDocument(doc(without), base());
  assert.doesNotMatch(plain, /NUMERIC INDICATOR/i);
});

test('formatBlock and traceBlock agree on a graphic with the note (A39)', () => {
  const o = base({ translatePos });
  const blk = doc(withNote).blocks[0];
  const a = formatBlock(blk, o);
  const t = traceBlock(blk, o);
  const lines = (t.lines || t).map((l) => (typeof l === 'string' ? l : l.s));
  assert.deepEqual(lines.map((l) => l.replace(/\s+$/, '')), a.map((l) => l.replace(/\s+$/, '')));
});
