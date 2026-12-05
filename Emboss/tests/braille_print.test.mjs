// X6 (Paul, 1 Nov 2026; 5 Dec 2026): Export > Print braille - the braille in ink for a sighted reader, one braille page to a sheet, with the
// print each braille line came from above it when asked (format/braille-print.mjs). Never part of the BRF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { braillePrintHtml, brfPages } from '../format/braille-print.mjs';

const BRF = ',CAT SAT\r\n  ,! DOG\r\n\f,PAGE TWO\r\n\f';

test('the pages of the BRF, with each line\'s index in the whole BRF (the trailing form feed is no page)', () => {
  const P = brfPages(BRF);
  assert.equal(P.length, 2);
  assert.deepEqual(P[0].map((l) => l.index), [0, 1]);
  assert.deepEqual(P[1].map((l) => [l.brl, l.index]), [[',PAGE TWO', 2]]);
});
test('one sheet per braille page, the braille as dots, headed with the title and page', () => {
  const html = braillePrintHtml({ brf: BRF, title: 'Cats & Dogs' });
  assert.equal((html.match(/<section class="sheet"/g) || []).length, 2);
  assert.match(html, /Cats &amp; Dogs - Braille page 1 of 2/);
  assert.match(html, /⠠⠉⠁⠞⠀⠎⠁⠞/);
  assert.ok(!/class="print"/.test(html), 'no print lines unless asked');
});
test('with the print above each line: each braille line has its own print, escaped, in order', () => {
  const html = braillePrintHtml({ brf: BRF, interline: true, lineTexts: ['Cat sat', 'The <dog>', 'Page two'] });
  const prints = [...html.matchAll(/<div class="print">([^<]*)<\/div>/g)].map((m) => m[1]);
  assert.deepEqual(prints, ['Cat sat', 'The &lt;dog&gt;', 'Page two']);
});
