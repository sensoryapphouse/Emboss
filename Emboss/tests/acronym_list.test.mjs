// X8 (Paul, 1 Nov 2026: yes; 5 Dec 2026: the list is kept on this computer): the acronym list. Each listed acronym, written as it stands in the text,
// found as a whole word, is brailled uncontracted with the grade 1 indicators of RUEB 2024 section 5 (the G1 mark's own run, WL3):
//   5.3.1 one word: the grade 1 word indicator; 5.8.1 before the capitals indicator; 8.4.2 an apostrophe ends capitals word mode (WHO's).
// Not inside a longer word, not a different case, not in computer code or typed braille; without a grade 1 translator nothing changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { formatDocument, cleanAcronyms } = await import(path.join(EMBOSS, 'format', 'document.mjs'));
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const translateG1 = (t, tf) => louis.translate(t, louis.TABLES.uebG1, tf || null);
const ACR = ['WHO', 'ST', 'AND'];
const opts = (mode, extra = {}) => ({ mode, standard: mode, width: 40, depth: 25, translate, translateG1, suppressHeader: true, acronyms: ACR, ...extra });
const first = (s) => s.split('\x0c')[0].split('\r\n')[0].trim();
const brf = (blocks, mode = 'bana', extra) => formatDocument({ title: null, blocks }, opts(mode, extra));
const para = (text) => ({ type: 'para', text });

test('cleanAcronyms: trimmed, no repeats, no spaces, at least one letter', () => {
  assert.deepEqual(cleanAcronyms([' NASA ', 'NASA', 'a b', '123', '', 'U.K.']), ['NASA', 'U.K.']);
  assert.deepEqual(cleanAcronyms('WHO\nST, AND'), ['WHO', 'ST', 'AND']);
});

for (const mode of ['bana', 'ukaaf']) {
  test(`${mode}: a listed acronym is brailled uncontracted with the grade 1 word indicator (RUEB 5.3.1, 5.8.1)`, () => {
    assert.equal(first(brf([para('The WHO and NASA met.')], mode)), ',! ;;,,WHO & ,,NASA MET4');
    assert.equal(first(brf([para('Go to ST Andrews.')], mode)), ',G TO ;;,,ST ,&REWS4');
  });
  test(`${mode}: an ending after an apostrophe goes with it (RUEB 8.4.2)`, () => {
    assert.equal(first(brf([para("WHO's view")], mode)), ";;,,WHO'S VIEW");
  });
  test(`${mode}: not another case, not part of a longer word`, () => {
    assert.equal(first(brf([para('who stands WHOLE')], mode)), ':O /&S ,,:OLE');
  });
}

test('a heading, a list item and a table cell are covered too', () => {
  const out = brf([{ type: 'heading', level: 2, text: 'The WHO' }, { type: 'list', items: [{ marker: '•', segments: [{ type: 'text', text: 'See WHO' }] }] },
    { type: 'table', headers: ['Body'], rows: [['WHO']] }], 'bana');
  assert.equal((out.match(/;;,,WHO/g) || []).length, 2, out);   // the heading and the table cell
  // the list item: uncontracted (,,WHO, not the contraction ,,:O) with no indicator, as the formatter does for any uncontracted run in a list item that
  // cannot be misread (UEB 5.1; BANA Formats 17.2.2d, Samples 17-1..17-3 - format/document.mjs g1IndicatorNeeded)
  assert.match(out, /,SEE ,,WHO/);
});

test('not in computer code or typed braille, and nothing without a grade 1 translator', () => {
  assert.ok(!/;;,,WHO/.test(brf([{ type: 'code', text: 'WHO = 1' }], 'bana')));
  assert.ok(!/;;/.test(brf([para('The WHO met.')], 'bana', { translateG1: undefined })));
  assert.equal(brf([para('The WHO met.')], 'bana', { acronyms: [] }), brf([para('The WHO met.')], 'bana', { acronyms: undefined }));
});

test('the text and so the editor positions are unchanged: only the runs are split', () => {
  const plain = brf([para('The WHO met.')], 'bana', { acronyms: [] });
  assert.notEqual(brf([para('The WHO met.')], 'bana'), plain);
  assert.equal(first(plain), ',! ,,:O MET4');
});
