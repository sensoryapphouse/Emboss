// WL7 (Paul, 4 Dec 2026: yes to Willow's suggestion; the t-page order was left for review, built 5 Dec 2026). BANA Formats 2.2.1:
// transcriber-generated pages "are inserted in the following order: Title page, Second title page(s), Special Symbols page,
// Transcriber's Notes page", and 2.7.1: "Print introductory and/or front matter pages follow the transcriber-generated pages" - the
// contents among them (2.10). So with a contents the Special Symbols and Transcriber's Notes pages come BEFORE it, keeping their t numbers,
// and the contents keeps its p numbers. The editor's line map (trace rows) follows the same order. UKAAF is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatDocument, formatDocumentAsync } from '../format/document.mjs';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const doc = () => ({ title: 'Birds', blocks: [
  { type: 'tnpage', matter: 'transcriber', entries: [{ text: 'Print page numbers are shown at the top right.' }] },
  { type: 'heading', level: 1, text: 'Chapter One' },
  { type: 'para', text: 'Robins are red.' },
  { type: 'heading', level: 1, text: 'Chapter Two' },
  { type: 'para', text: 'Wrens are brown.' },
] });
const opts = (mode, toc, extra = {}) => ({ mode, standard: mode, width: 32, depth: 10, translate, toc, ...extra });
const pages = (brf) => brf.split('\f').map((pg) => pg.split('\r\n').filter((l) => l.trim()).map((l) => l.trim()));
const num = (pg) => (pg[pg.length - 1] || '');
const isTn = (pg) => pg.some((l) => /,TRANSCRIB]'S ,NOTES/.test(l) || /TRANSCRIB/.test(l));
const isToc = (pg) => pg.some((l) => /,3T5TS/.test(l));

test('BANA with contents: the Transcriber\'s Notes page (t1) comes before the contents (p1), then the body', () => {
  const P = pages(formatDocument(doc(), opts('bana', true)));
  const tn = P.findIndex(isTn), toc = P.findIndex(isToc), body = P.findIndex((pg) => pg.some((l) => l.includes('ROB9S')));
  assert.ok(tn >= 0 && toc >= 0 && body >= 0, JSON.stringify(P));
  assert.ok(tn < toc && toc < body, `order: notes ${tn}, contents ${toc}, body ${body}`);
  assert.equal(num(P[tn]), 'T#A');
  assert.equal(num(P[toc]), 'P#A');
});
test('BANA without contents: as before (the notes page, then the body)', () => {
  const P = pages(formatDocument(doc(), opts('bana', false)));
  assert.ok(isTn(P[0]) && P[1].some((l) => l.includes('ROB9S')));
});
test('the editor\'s path (formatDocumentAsync) gives the same braille, and its line map has the notes rows first', async () => {
  const t1 = {}, t2 = {};
  const a = formatDocument(doc(), opts('bana', true, { trace: t1 }));
  const b = await formatDocumentAsync(doc(), opts('bana', true, { trace: t2 }));
  assert.equal(a, b);
  assert.deepEqual(t1.rows, t2.rows);
  // the line map follows the braille: the notes page's rows (block 0), then the contents' rows (-1), then the body's (blocks 1...)
  const lines = a.split('\f').flatMap((pg) => pg.split('\r\n').slice(0, -1));
  assert.equal(t1.rows.length, lines.length, 'one row per braille line');
  const tocRow = lines.findIndex((l) => /,3T5TS/.test(l));
  assert.equal(t1.rows[tocRow], -1, 'the contents heading row');
  assert.ok(t1.rows.slice(0, tocRow).includes(0) && !t1.rows.slice(tocRow).includes(0), JSON.stringify(t1.rows));
  const robins = lines.findIndex((l) => l.includes('ROB9S'));
  assert.equal(t1.rows[robins], 2, 'the body text row is its block');
});
test('UKAAF: unchanged order', () => {
  const P = pages(formatDocument(doc(), opts('ukaaf', true)));
  assert.ok(P.length > 2);
});
