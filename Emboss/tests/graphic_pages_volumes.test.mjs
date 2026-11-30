// Cleanup batch item 4 (fable-review-11nov.md, R23): the print pages for a graphic carry the braille page number the BRF gives the reserved page. In a book of
// several volumes (volumePages, formatVolumes) every volume's pages are numbered again from 1 (BANA Formats 1.15.1d; B004 7), so the number of a reserved page
// is its place in ITS volume, and the print page has to name the volume as well. formatVolumes fills opts.trace.graphicPages with
// [{ blockIndex, page, volume, of }] and the print pages show "Volume V, braille page N" when the book has more than one volume.
// BANA Tactile Graphics 2022, 5.12.1 and 9.8.2.3: the braille page number is added to the inserted graphic when it is put into the volume.
import test from 'node:test';
import assert from 'node:assert/strict';

const { formatDocument, formatVolumes } = await import('../format/document.mjs');
const { graphicPagesHtml, buildGraphicPrintPages } = await import('../format/graphic-pages.mjs');

const up = (s) => String(s || '').toUpperCase();
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';
const base = (extra) => ({ mode: 'bana', standard: 'bana', width: 30, depth: 14, translate: up, suppressHeader: false, graphicPages: 'separate', docEndMarker: false, ...extra });
const G = (title) => ({ type: 'graphic', svg: SVG, title, alt: `The ${title}.` });
const bookDoc = () => ({ title: 'Book', blocks: [
  { type: 'para', text: 'one' }, G('Alpha'), { type: 'para', text: 'two' }, { type: 'para', text: 'three' }, G('Beta'),
  { type: 'para', text: 'four' }, { type: 'para', text: 'five' }, G('Gamma'), { type: 'para', text: 'six' }, G('Delta'), { type: 'para', text: 'seven' },
] });
const cells = 'ABCDEFGHIJ';
const numberOf = (n) => '#' + String(n).split('').map((d) => cells[Number(d) === 0 ? 9 : Number(d) - 1]).join('');
const pagesOfBrf = (brf) => brf.split('\f').map((p) => p.split('\n').map((l) => l.replace(/\s+$/, '')));
const lastNonEmpty = (lines) => lines.filter((l) => l !== '').pop().trim();

test('a two-volume book: each reserved page is reported with its own volume and its number in that volume', () => {
  const trace = {};
  const vols = formatVolumes(bookDoc(), base({ volumePages: 5, trace }));
  assert.ok(vols.length >= 2, `volumes: ${vols.length}`);
  const g = trace.graphicPages;
  assert.equal(g.length, 4, 'four graphics');
  assert.ok(new Set(g.map((x) => x.volume)).size >= 2, 'the graphics are in at least two volumes');
  for (const x of g) {
    assert.equal(x.of, vols.length);
    const pg = pagesOfBrf(vols[x.volume - 1].brf)[x.page - 1 + titleOffset(vols[x.volume - 1].brf)];
    assert.ok(pg, `volume ${x.volume} has a page for number ${x.page}`);
    // the reserved page is blank except for the running head and its own page number
    const nonEmpty = pg.filter((l) => l !== '').map((l) => l.trim());
    assert.deepEqual(nonEmpty, ['BOOK', numberOf(x.page)], `graphic ${x.blockIndex}: volume ${x.volume}, page ${x.page}`);
  }
});

// the volume's title page comes first in each volume's BRF (BANA: volumeTitlePage); find how many pages precede the page numbered 1
function titleOffset(brf) {
  const ps = pagesOfBrf(brf);
  for (let i = 0; i < ps.length; i++) if (lastNonEmpty(ps[i]) === '#A') return i;
  return 0;
}

test('a book of one volume reports volume 1 of 1 and the same numbers as formatDocument', () => {
  const t1 = {}, t2 = {};
  const vols = formatVolumes(bookDoc(), base({ trace: t1 }));
  formatDocument(bookDoc(), base({ trace: t2 }));
  assert.equal(vols.length, 1);
  assert.deepEqual(t1.graphicPages.map((x) => [x.blockIndex, x.page]), t2.graphicPages.map((x) => [x.blockIndex, x.page]));
  assert.ok(t1.graphicPages.every((x) => x.volume === 1 && x.of === 1));
});

test('the print pages name the volume when the book has several, and not when it has one', () => {
  const gs = [{ svg: SVG, title: 'Alpha', pageNumber: 2, volume: 1, of: 2 }, { svg: SVG, title: 'Beta', pageNumber: 3, volume: 2, of: 2 }];
  const html = graphicPagesHtml(gs, { cells: 30, lines: 14, mode: 'bana' });
  assert.match(html, /Volume 1, braille page 2/);
  assert.match(html, /Volume 2, braille page 3/);
  const one = graphicPagesHtml([{ svg: SVG, title: 'Alpha', pageNumber: 2, volume: 1, of: 1 }], { cells: 30, lines: 14, mode: 'bana' });
  assert.match(one, /Braille page 2/);
  assert.doesNotMatch(one, /Volume 1/);
  const page = buildGraphicPrintPages(gs, { cells: 30, lines: 14, mode: 'bana' }).pages[1];
  assert.equal(page.volume, 2);
  assert.match(page.svg, /Volume 2, braille page 3/);
});
