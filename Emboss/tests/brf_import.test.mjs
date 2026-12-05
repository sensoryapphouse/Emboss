// X5 (Paul, 1 Nov 2026): open a BRF (input/brf.mjs). The file's braille is kept cell for cell: Quick Mode shows model.sourceBrf exactly,
// and the editor gets paragraphs, centred headings and print page changes of typed-braille text (X9), reflowed as paragraphs
// (block.brailleText). Checked: an Emboss BRF read back and brailled again with the same settings is byte-identical; the running head
// and page numbers are left out; the title is reported; lower-case BRF reads the same; a laid-out file warns; a non-BRF is refused;
// a reflow to a narrower page wraps at word spaces and keeps the paragraph indent.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFile } from '../input/parse.mjs';
import { formatDocument } from '../format/document.mjs';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const O = { mode: 'bana', standard: 'bana', width: 40, depth: 25, translate };
const book = () => {
  const blocks = [{ type: 'heading', level: 1, text: 'Chapter One' }, { type: 'pagenum', page: '5' }];
  for (let i = 1; i <= 14; i++) blocks.push({ type: 'para', text: `Paragraph ${i}: the quick brown fox jumps over the lazy dog, again and again, until the line wraps twice or more.` });
  blocks.splice(9, 0, { type: 'pagenum', page: '6' });
  return { title: 'My Book', blocks };
};

test('an Emboss BRF read back and brailled again with the same settings is byte-identical', async () => {
  const brf = formatDocument(book(), O);
  const m = await parseFile('book.brf', brf);
  const lines = (t) => t.split(/\r\n|\f/).map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
  assert.equal(lines(m.sourceBrf), lines(brf), 'the file is kept as it is (trailing spaces aside)');
  assert.deepEqual(m.brfLayout, { cells: 40, lines: 25, pages: brf.split('\f').filter((p) => p.trim()).length });
  assert.equal(formatDocument({ title: 'My Book', blocks: m.blocks }, O), brf);
});

test('the page furniture is left out, print page changes become print page breaks, the title is reported', async () => {
  const m = await parseFile('book.brf', formatDocument(book(), O));
  assert.deepEqual(m.blocks.filter((b) => b.type === 'pagenum').map((b) => b.page), ['5', '6']);
  assert.equal(m.blocks[0].type, 'heading');
  assert.ok(m.blocks.every((b) => !/#[A-J]+$/.test(String(b.text))), 'no page number left in the text');
  assert.ok(m.warnings.some((w) => /running head/.test(w)));
  assert.ok(m.blocks.filter((b) => b.type === 'para').every((b) => b.brailleText && b.segments[0].sixkey));
});

test('lower-case BRF reads as upper-case', async () => {
  const brf = formatDocument(book(), O);
  const a = await parseFile('a.brf', brf), b = await parseFile('b.brf', brf.toLowerCase().replace(/\\/g, '|'));
  assert.deepEqual(b.blocks, a.blocks);
});

test('a narrower page: the reflow wraps at word spaces and keeps the paragraph indent', async () => {
  const m = await parseFile('book.brf', formatDocument(book(), O));
  const lines = formatDocument({ title: 'My Book', blocks: m.blocks }, { ...O, width: 30 }).split(/\r\n|\f/);
  const p = lines.findIndex((l) => l.startsWith('  ,P>AGRAPH #A'));
  assert.ok(p > 0, 'the paragraph starts in cell 3');
  assert.ok(lines.every((l) => l.length <= 30));
  assert.ok(!lines[p + 1].startsWith(' '), 'its runover is at the margin');
});

test('a laid-out BRF warns; a file that is not braille is refused', async () => {
  const laid = 'A PARA4\r\n\r\n    ,LI/ ITEM ONE\r\n    ,LI/ ITEM TWO\r\n';
  assert.ok((await parseFile('l.brf', laid)).warnings.some((w) => /laid out with spaces/.test(w)));
  await assert.rejects(parseFile('x.brf', 'café — not braille'), /not a braille \(BRF\) file/);
});
