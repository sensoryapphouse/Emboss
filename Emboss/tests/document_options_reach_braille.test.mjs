// R4a (fable-review-11nov.md; found by R4, 13 Nov 2026): the document's own braille options (Settings > This document) are saved in
// the document, and the editor and Quick Mode hand the formatter the document with them on it (the editor's getLexicalModel does
// Object.assign(model, loadedDocInfo.options)) - but formatDocument read twelve of them only from its options object, never from the
// document, so they were saved and had no effect on the braille. Each option below, set on the DOCUMENT only, must change the braille
// exactly as the same option set on the options object does; and an option the caller sets explicitly still wins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDocument } from '../format/document.mjs';

const upper = (s) => String(s).toUpperCase();
const opts = (mode, extra = {}) => ({ mode, standard: mode, width: 38, depth: 25, translate: upper, toc: false, listStyle: 'spaced', ...extra });   // 'spaced': the compact UKAAF list ignores bullets by design

const para = (text) => ({ type: 'paragraph', text });
const bullets = { type: 'list', items: [{ text: 'one', bullet: '•' }, { text: 'two', bullet: '•' }, { text: 'deeper', bullet: '•', level: 1 }] };
const table = { type: 'table', rows: [['A', 'B'], ['1', '2']] };
const heading = (text, level = 1) => ({ type: 'heading', level, text });
const blocks = [heading('Title'), para('Start of the text.'), bullets, table, heading('Second part'), para('More text here.')];

// [option, value that differs from the default, standard where it applies]
const CASES = [
  ['showBullets', false, 'ukaaf'],
  ['showBullets', false, 'bana'],
  ['tableEndMarker', false, 'ukaaf'],
  ['docEndMarker', false, 'ukaaf'],
  ['endMarkers', true, 'ukaaf'],
];

for (const [key, value, mode] of CASES) {
  test(`${key} = ${value} on the document changes the ${mode.toUpperCase()} braille as it does on the options`, () => {
    const plain = formatDocument({ blocks }, opts(mode));
    const viaOpts = formatDocument({ blocks }, opts(mode, { [key]: value }));
    const viaDoc = formatDocument({ blocks, [key]: value }, opts(mode));
    assert.notEqual(viaOpts, plain, `${key} must change the braille at all (else this case tests nothing)`);
    assert.equal(viaDoc, viaOpts, `${key} set on the document must give the same braille as on the options`);
  });
}

test('nestedBullets = true on the document changes the BANA braille as it does on the options', () => {
  // the list shape tests/nested_bullets_by_level.test.mjs uses: markers on items at levels 0-2, the 'nested' list style
  const nested = [{ type: 'list', items: [{ marker: '•', level: 0, text: 'one' }, { marker: '•', level: 1, text: 'two' }, { marker: '•', level: 2, text: 'three' }] }];
  const o = (extra = {}) => opts('bana', { listStyle: 'nested', ...extra });
  const plain = formatDocument({ blocks: nested }, o());
  const viaOpts = formatDocument({ blocks: nested }, o({ nestedBullets: true }));
  assert.notEqual(viaOpts, plain);
  assert.equal(formatDocument({ blocks: nested, nestedBullets: true }, o()), viaOpts);
});

test('an option the caller sets explicitly still wins over the document', () => {
  const viaOpts = formatDocument({ blocks, showBullets: false }, opts('ukaaf', { showBullets: true }));
  assert.equal(viaOpts, formatDocument({ blocks }, opts('ukaaf', { showBullets: true })));
});

test('every one of the twelve keys is copied from the document when the options do not set it', async () => {
  const { docOptionsFromDocument } = await import('../format/document.mjs');
  const doc = { verseKeep: false, listPageRules: false, interpointOmitEven: true, endOfVolume: true, tocRightBuffer: true, nestedBullets: true,
    endMarkers: true, tableEndMarker: false, docEndMarker: false, showBullets: false, tocHeading: 'Inhalt', lineIndicator: 'X' };
  const o = {};
  docOptionsFromDocument(doc, o);
  assert.deepEqual(o, doc);
  const o2 = { showBullets: true };
  docOptionsFromDocument({ showBullets: false }, o2);
  assert.equal(o2.showBullets, true);
});
