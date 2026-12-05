// A82 (found 28 Sep 2026): UKAAF numbers every braille page in one Arabic series (B004 7: "Braille page numbering must always start at 1";
// UK-9: the title page is page 1, the accessible-copy notice page 2). It has no t (transcriber) series, so the "Note to Braille Edition" page
// (UK-8) is an ordinary numbered page after them - 3 - and the book's text follows from 4; without a title page the note is 1. A contents cites
// the body's pages by those numbers. BANA is unchanged (its Transcriber's Notes page is t2 after the title page).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatDocument, formatVolumes } from '../format/document.mjs';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const doc = ({ tp = true, tn = true } = {}) => ({ title: 'Birds', blocks: [
  ...(tp ? [{ type: 'titlepage', matter: 'transcriber', auto: true }] : []),
  ...(tn ? [{ type: 'tnpage', matter: 'transcriber', entries: [{ text: 'Print page numbers are shown at the top right.' }] }] : []),
  { type: 'heading', level: 1, text: 'Chapter One' },
  ...Array.from({ length: 30 }, (_, i) => ({ type: 'para', text: `Robins are red and sing in the morning number ${i}.` })),
] });
const opts = (mode, extra = {}) => ({ mode, standard: mode, width: 32, depth: 12, translate, ...extra });
const nums = (brf) => brf.split('\f').filter((p) => p.trim()).map((p) => { const m = /(T?#[A-J]+)\s*$/.exec(p.split('\r\n')[0]); return m ? m[1] : null; });
const isNote = (p) => /NOTE TO BRL/.test(p);

test('UKAAF: title 1, notice 2, the Note to Braille Edition 3, the text from 4 - no t numbers', () => {
  const brf = formatDocument(doc(), opts('ukaaf'));
  const N = nums(brf);
  const pages = brf.split('\f').filter((p) => p.trim());
  const note = pages.findIndex(isNote);
  assert.equal(note, 2);
  assert.deepEqual(N.slice(0, 5), ['#A', '#B', '#C', '#D', '#E'], JSON.stringify(N));
  assert.ok(!N.some((n) => n && n.startsWith('T')), 'no t numbers in UKAAF');
});
test('UKAAF without a title page: the note is page 1, the text from 2', () => {
  const N = nums(formatDocument(doc({ tp: false }), opts('ukaaf')));
  assert.deepEqual(N.slice(0, 3), ['#A', '#B', '#C'], JSON.stringify(N));
});
test('UKAAF in volumes: volume 1 has the note as page 3 and the text from 4; every volume starts its text at 3', () => {
  const vols = formatVolumes(doc(), opts('ukaaf', { volumePages: 4 }));
  assert.ok(vols.length >= 2);
  const v1 = vols[0].brf.split('\f').filter((p) => p.trim());
  assert.equal(v1.findIndex(isNote), 2, v1.map((p) => p.split('\r\n')[0].trim()).join(' / '));
  assert.deepEqual(nums(vols[0].brf).slice(0, 4), ['#A', '#B', '#C', '#D']);
  assert.ok(!vols.some((v) => nums(v.brf).some((n) => n && n.startsWith('T'))));
  assert.deepEqual(nums(vols[1].brf).slice(0, 3), ['#A', '#B', '#C']);
});
test('BANA: unchanged - the Transcriber\'s Notes page is t2 after the title page, the text from 1', () => {
  const N = nums(formatDocument(doc(), opts('bana')).replace(/\r\n/g, '\r\n'));
  const brf = formatDocument(doc(), opts('bana'));
  const last = brf.split('\f').filter((p) => p.trim()).map((p) => { const l = p.split('\r\n').filter((x) => x.trim()); return l[l.length - 1].trim().split(/\s+/).pop(); });
  assert.deepEqual(last.slice(0, 3), ['T#A', 'T#B', '#A'], JSON.stringify(last));
});
