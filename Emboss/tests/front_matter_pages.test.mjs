// WL7 / A10 (Paul, 4 Dec 2026): print front matter (block.frontMatter). BANA 2.7.1: "Each item in the front matter begins on a new braille
// page"; "Precede braille page numbers by p". The generated contents come first among the front matter (Paul), so the front pages follow
// its own p pages, and its entries for front headings carry their p numbers; the body starts on a fresh page at 1. UKAAF B004 7: "Braille
// page numbering must always start at 1", so nothing changes there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatDocument } from '../format/document.mjs';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const doc = (front) => ({ title: 'Birds', blocks: [
  { type: 'heading', level: 1, text: 'Dedication', frontMatter: front },
  { type: 'para', text: 'For my mother, who loved birds.', frontMatter: front },
  { type: 'heading', level: 1, text: 'Preface', frontMatter: front },
  { type: 'para', text: 'This book is about birds of the garden.', frontMatter: front },
  { type: 'heading', level: 1, text: 'Chapter One' },
  { type: 'para', text: 'Robins are red.' },
] });
const pages = (front, mode, toc) => formatDocument(doc(front), { mode, standard: mode, width: 32, depth: 10, translate, toc }).split('\f').map((pg) => pg.split('\r\n').filter((l) => l.trim()).map((l) => l.trim()));
const num = (pg) => (pg[pg.length - 1] || '');

test('BANA, no contents: the front matter is p1, p2, one item a page; the body starts at 1 on a fresh page', () => {
  const P = pages(true, 'bana', false);
  assert.deepEqual(P.map(num), ['P#A', 'P#B', '#A']);
  assert.ok(P[0].some((l) => l.includes(',D$ICA;N')) && P[1].some((l) => l.includes(',PREFACE')) && P[2].some((l) => l.includes(',*APT]')));
});
test('BANA with contents: contents p1, front matter p2 and p3, cited so in the contents', () => {
  const P = pages(true, 'bana', true);
  assert.deepEqual(P.map(num), ['P#A', 'P#B', 'P#C', '#A']);
  assert.ok(P[0].some((l) => /D\$ICA;N .*P#B$/.test(l)) && P[0].some((l) => /PREFACE .*P#C$/.test(l)) && P[0].some((l) => /\*APT\] ,"O .*#A$/.test(l)));
});
test('off: the book is as it was', () => {
  assert.deepEqual(pages(false, 'bana', false).map(num), ['#A', '#B']);
});
test('UKAAF: unchanged (B004 7: braille pages from 1)', () => {
  assert.deepEqual(pages(true, 'ukaaf', false), pages(false, 'ukaaf', false));
});
