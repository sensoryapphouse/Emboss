// WL7 (Paul, 5 Dec 2026: "Replace at its place"): with a contents made from the headings (toc on) and the book's own printed contents among its
// print front matter, Emboss's contents takes the place of the book's - where the book has it (BANA 2.7.1d: follow print for page order) and under
// the book's own heading wording (2.10.3a) - and the book's list is not brailled as well. The front pages before it keep their p numbers, those
// after follow its pages, and the contents cites them so. Without the book's own contents in the front matter nothing changes. UKAAF: unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatDocument, formatDocumentAsync, formatVolumes } from '../format/document.mjs';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const doc = (withBookContents = true) => ({ title: 'Birds', blocks: [
  { type: 'heading', level: 1, text: 'Dedication', frontMatter: true },
  { type: 'para', text: 'For my mother.', frontMatter: true },
  ...(withBookContents ? [
    { type: 'heading', level: 1, text: 'What You Will Read', frontMatter: true },
    { type: 'list', kind: 'toc', frontMatter: true, items: [{ text: 'Preface', page: 'v' }, { text: 'Chapter One Robins', page: '1' }] },
  ] : []),
  { type: 'heading', level: 1, text: 'Preface', frontMatter: true },
  { type: 'para', text: 'This book is about birds.', frontMatter: true },
  { type: 'heading', level: 1, text: 'Chapter One' },
  { type: 'para', text: 'Robins are red.' },
] });
const opts = (mode, extra = {}) => ({ mode, standard: mode, width: 32, depth: 10, translate, toc: true, ...extra });
const pages = (brf) => brf.split('\f').filter((p) => p.trim()).map((pg) => pg.split('\r\n').filter((l) => l.trim()).map((l) => l.trim()));
const num = (pg) => (pg[pg.length - 1] || '');
const top = (pg) => pg.find((l) => l !== ',BIRDS') || '';   // the page's first line under its running head

test('BANA: the contents stands where the book has its own, under its wording; the front pages around it numbered in order', () => {
  const P = pages(formatDocument(doc(), opts('bana')));
  const firstLine = P.map(top);
  assert.deepEqual(P.map(num), ['P#A', 'P#B', 'P#C', '#A'], JSON.stringify(P));
  assert.match(firstLine[0], /,D\$ICA;N/);
  assert.match(firstLine[1], /,:AT ,Y ,W ,R1D/);          // the book's heading wording, on the contents
  assert.match(firstLine[2], /,PREFACE/);
  assert.ok(P[1].some((l) => /D\$ICA;N .*P#A$/.test(l)) && P[1].some((l) => /PREFACE .*P#C$/.test(l)) && P[1].some((l) => /\*APT\] ,"O .*#A$/.test(l)), JSON.stringify(P[1]));
  assert.ok(!P.flat().some((l) => /ROB9S/.test(l) && /ROB9S .*#A/.test(l) && !/\*APT\]/.test(l)), 'the book\'s own list is not brailled');
  assert.ok(!P.flat().some((l) => /,*APT] ,"O ,ROB9S/.test(l)), 'the book\'s own entry text is gone');
});
test('the editor\'s path gives the same braille and a line map as long as the braille', async () => {
  const t1 = {}, t2 = {};
  const a = formatDocument(doc(), opts('bana', { trace: t1 }));
  const b = await formatDocumentAsync(doc(), opts('bana', { trace: t2 }));
  assert.equal(a, b);
  assert.deepEqual(t1.rows, t2.rows);
  const lines = a.split('\f').flatMap((pg) => pg.split('\r\n').slice(0, -1));
  assert.equal(t1.rows.length, lines.length);
  const tocHead = lines.findIndex((l) => /,:AT ,Y ,W ,R1D/.test(l));
  assert.equal(t1.rows[tocHead], -1, 'the contents heading row is the contents\'');
  const pref = lines.findIndex((l) => /,PREFACE/.test(l) && !/P#/.test(l));
  assert.equal(t1.rows[pref], 4, 'the Preface heading row is its own block');
});
test('without the book\'s own contents in the front matter: as before (the contents first)', () => {
  const P = pages(formatDocument(doc(false), opts('bana')));
  assert.match(top(P[0]), /,3T5TS/);
  assert.deepEqual(P.map(num), ['P#A', 'P#B', 'P#C', '#A']);
});
test('in volumes: volume 1 has the contents at the same place', () => {
  const vols = formatVolumes(doc(), opts('bana', { volumePages: 50 }));
  const P = pages(vols[0].brf);
  const at = P.findIndex((pg) => /,:AT ,Y ,W ,R1D/.test(top(pg)));
  const ded = P.findIndex((pg) => /,D\$ICA;N/.test(top(pg)));
  assert.ok(ded >= 0 && at === ded + 1, JSON.stringify(P.map(top)));
});
test('UKAAF: unchanged - the book\'s own contents list is brailled where it is', () => {
  const brf = formatDocument(doc(), opts('ukaaf'));
  assert.ok(/,:AT ,Y ,W ,R1D/.test(brf) && /ROB9S/.test(brf.split('\f').slice(0, -1).join('\f') + brf), 'the book\'s heading and its entries are there');
});
