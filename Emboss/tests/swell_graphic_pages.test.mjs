// R23, stage 1 (fable-review-11nov.md; Paul's decision D-R6, 11 Nov 2026): printed graphic pages for swell paper.
//
// Part 1, the BRF. For a document "made for" swell paper (formatter option graphicPages: 'separate') the BRF keeps the graphic's title,
// transcriber's note and key where the graphic is (R22) and then leaves a whole braille page for the graphic, with its braille page number
// taken. Authority: BANA "Guidelines and Standards for Tactile Graphics", 2022 edition (references/bana-tactile-graphics/tg-2022.txt):
//   5.12.1  "Page numbers should be assigned to every braille page. Some of the pages may need to be left blank to accommodate graphics
//           and/or keys." (so the reserved page is blank and numbered, and the numbers after it run on)
//   5.11.1  the running head, when the agency uses one, is on the first line of every tactile graphic page (so the reserved page carries
//           the document's own running head, like any page)
//   5.8.3   the key is "the last item presented before the graphic" (title, note and key stay together, before the reserved page)
//   9.8.2.3 the braille page number of an inserted graphic is added when it is put into the volume (the number is in the BRF's page)
// Part 2, the print pages (format/graphic-pages.mjs): one page per graphic, true size in millimetres, black on white only.
// A new option and a new module: no existing expectation is changed. Other targets (graphicPages absent or 'inline') are byte-for-byte
// what they were (the comparison below is against the same document with the option absent).
import test from 'node:test';
import assert from 'node:assert/strict';

const { formatDocument, formatBlock, traceBlock } = await import('../format/document.mjs');

const up = (s) => String(s || '').toUpperCase();
const translatePos = (s) => { const b = up(s); return { braille: b, inputPos: Array.from(b, (_, i) => i) }; };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';
const base = (extra) => ({ mode: 'bana', standard: 'bana', width: 30, depth: 14, translate: up, suppressHeader: false, ...extra });
const pagesOf = (doc, o) => formatDocument(doc, o).split('\f');
const text = (page) => page.split('\n').map((l) => l.replace(/\s+$/, ''));

const FLOWER = { type: 'graphic', svg: SVG, title: 'Flower', alt: 'A flower with five petals.' };
const doc1 = () => ({ title: 'Book', blocks: [{ type: 'para', text: 'before' }, FLOWER, { type: 'para', text: 'after' }] });

test('inline (the default) is exactly what the formatter did before: the option absent, "inline" and undefined all agree', () => {
  const a = formatDocument(doc1(), base());
  assert.equal(formatDocument(doc1(), base({ graphicPages: 'inline' })), a);
  assert.equal(formatDocument(doc1(), base({ graphicPages: undefined })), a);
  assert.match(a, /TACTILE GRAPHIC: A FLOWER|TACTILE GRAPHIC: A/);   // the 5.4.1 label, because the drawing is not in the BRF
  assert.equal(a.split('\f').length, 1);
});

test('separate: the title and the note stay where the graphic is, then one whole numbered page is left for the graphic', () => {
  const ps = pagesOf(doc1(), base({ graphicPages: 'separate' }));
  assert.equal(ps.length, 3, 'text page, the reserved page, the page after');
  const p1 = text(ps[0]).join('\n');
  assert.match(p1, /BEFORE/);
  assert.match(p1, /FLOWER/);                                   // the title, a centred heading (5.3.1)
  assert.match(p1, /@\.<A FLOWER WITH FIVE/);                   // the note (5.6.2)
  assert.doesNotMatch(p1, /TACTILE GRAPHIC/);                   // the graphic IS provided (as the next page), so the 5.4.1 "instead of a graphic" label is not used
  // the reserved page: blank except for the running head on line 1 (5.11.1) and its braille page number (5.12.1), which is page 2
  const p2 = text(ps[1]);
  assert.deepEqual(p2.filter((l) => l !== '').map((l) => l.trim()), ['BOOK', '#B']);
  // the numbers run on after it
  const p3 = text(ps[2]);
  assert.match(p3.join('\n'), /AFTER/);
  assert.equal(p3.filter((l) => l !== '').pop().trim(), '#C');
});

test('separate: the reserved page is a full page, so what follows starts a fresh page even when the note ended near the top', () => {
  const ps = pagesOf(doc1(), base({ graphicPages: 'separate' }));
  assert.ok(ps[1].split('\n').length >= 14 - 1, 'the page keeps its full length (depth 14)');
  assert.doesNotMatch(ps[1].replace('BOOK', ''), /[A-Z]{3}/);
});

test('separate: the key stays with the note, the last item before the reserved page (5.8.3)', () => {
  const keyed = { ...FLOWER, key: [{ kind: 'letter', symbol: 'p', text: 'Petal' }] };
  const ps = pagesOf({ title: 'Book', blocks: [{ type: 'para', text: 'before' }, keyed, { type: 'para', text: 'after' }] }, base({ graphicPages: 'separate' }));
  assert.equal(ps.length, 3);
  const p1 = text(ps[0]).join('\n');
  assert.match(p1, /KEY:/);
  assert.match(p1, /P PETAL@\.>/);
  assert.deepEqual(text(ps[1]).filter((l) => l !== '').map((l) => l.trim()), ['BOOK', '#B']);
});

test('separate: two graphics, two reserved pages, numbers 2 and 4 are reported for the print pages', () => {
  const doc = { title: 'Book', blocks: [{ type: 'para', text: 'one' }, FLOWER, { type: 'para', text: 'two' }, { ...FLOWER, title: 'Stem' }, { type: 'para', text: 'three' }] };
  const trace = {};
  const ps = pagesOf(doc, base({ graphicPages: 'separate', trace }));
  assert.equal(ps.length, 5);
  assert.deepEqual(trace.graphicPages.map((g) => ({ blockIndex: g.blockIndex, page: g.page })), [{ blockIndex: 1, page: 2 }, { blockIndex: 3, page: 4 }]);
  assert.match(ps[2], /TWO/);
  assert.match(ps[4], /THREE/);
  assert.equal(text(ps[3]).filter((l) => l !== '').pop().trim(), '#D');
});

test('separate: a graphic at the very top of the book still gets its own page; a graphic with no title or note leaves a numbered blank page', () => {
  const ps = pagesOf({ title: 'Book', blocks: [{ type: 'graphic', svg: SVG }, { type: 'para', text: 'after' }] }, base({ graphicPages: 'separate' }));
  assert.equal(ps.length, 2);
  assert.equal(text(ps[0]).filter((l) => l !== '').pop().trim(), '#A');
  assert.match(ps[1], /AFTER/);
});

test('separate with a running head (BANA 5.11.1): the reserved page carries the running head on its first line like every page', () => {
  const longDoc = { title: 'Flower book', blocks: [{ type: 'para', text: 'before' }, FLOWER, { type: 'para', text: 'after' }] };
  const ps = pagesOf(longDoc, base({ graphicPages: 'separate' }));
  assert.match(text(ps[1])[0], /FLOWER BOOK/);                  // page 2: running head on line 1
});

test('separate: UKAAF puts the number at the top right and the same blank-page rule holds', () => {
  const o = { mode: 'ukaaf', standard: 'ukaaf', width: 30, depth: 14, translate: up, graphicPages: 'separate', docEndMarker: false };
  const ps = pagesOf(doc1(), o);
  assert.equal(ps.length, 3);
  assert.equal(text(ps[1]).filter((l) => l !== '').length, 1, 'UKAAF: only the number line (page 1 has no running head)');
});

test('separate applies only to a drawing (an SVG): a print picture and a graphic with only dot rows are laid out as before', () => {
  const pic = { type: 'graphic', caption: 'Figure 1. A cat', alt: 'A cat', src: 'cat.png' };
  const rows = { type: 'graphic', title: 'Dots', lines: ['⠿⠿'] };
  for (const g of [pic, rows]) {
    const d = { title: 'Book', blocks: [{ type: 'para', text: 'before' }, g, { type: 'para', text: 'after' }] };
    assert.equal(formatDocument(d, base({ graphicPages: 'separate' })), formatDocument(d, base()));
  }
});

test('formatBlock and traceBlock agree on a separate graphic (A39), in both modes, with and without a position map', () => {
  const shapes = [
    FLOWER,
    { ...FLOWER, key: [{ kind: 'texture', sample: '⠿⠿', text: 'Marsh' }, { kind: 'number', symbol: '1', text: 'Weir' }] },
    { type: 'tactile', svg: SVG, alt: 'Only a note' },
    { type: 'graphic', svg: SVG, lines: ['⠿⠿'], title: 'With rows' },
  ];
  for (const mode of ['bana', 'ukaaf']) {
    const mk = (extra) => ({ mode, standard: mode, width: 30, depth: 14, translate: up, suppressHeader: true, docEndMarker: false, graphicPages: 'separate', ...extra });
    for (const b of shapes) {
      const real = formatBlock(b, mk(), false);
      assert.deepEqual(traceBlock(b, mk({ translatePos }), false).map((x) => x.s), real);
      assert.deepEqual(traceBlock(b, mk(), false).map((x) => x.s), real);
      assert.doesNotMatch(real.join('\n'), /⠿/);
      assert.ok(!real.some((l) => /^=+$/.test(l)), 'no dot rows in the BRF: the drawing is on its own page');
    }
  }
});

test('the block cache does not hand one target the other target\'s lines', () => {
  const blockCache = new Map();
  const a = formatDocument(doc1(), base({ blockCache }));
  const b = formatDocument(doc1(), base({ blockCache, graphicPages: 'separate' }));
  const c = formatDocument(doc1(), base({ blockCache }));
  assert.notEqual(a, b);
  assert.equal(a, c);
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Part 2: the print pages (format/graphic-pages.mjs), pure and Node-testable.
const gp = await import('../format/graphic-pages.mjs');
const MM_SVG = (inner = '<rect x="0" y="0" width="60" height="40" fill="none" stroke="#000" stroke-width="1"/>') =>
  `<svg xmlns="http://www.w3.org/2000/svg" data-units="mm" width="60mm" height="40mm" viewBox="0 0 60 40">${inner}</svg>`;
const G = (extra) => ({ svg: MM_SVG(), title: 'Flower', pageNumber: 2, ...extra });

test('print page size: the braille grid (cells x 6.2 mm by lines x 10 mm) on a sheet with a 10 mm margin all round', () => {
  const s = gp.sheetSize({ cells: 40, lines: 25 });
  assert.equal(s.gridWidthMm, 248);
  assert.equal(s.gridHeightMm, 250);
  assert.equal(s.marginMm, 10);
  assert.equal(s.widthMm, 268);
  assert.equal(s.heightMm, 270);
  const a4 = gp.sheetSize({ cells: 28, lines: 27 });
  assert.ok(a4.widthMm < 210 && a4.heightMm < 297, 'the UK A4 preset fits an A4 sheet');
});

test('one page per graphic; @page is the sheet size with zero margins; the page tells the person to print at 100%', () => {
  const html = gp.graphicPagesHtml([G(), G({ title: 'Stem', pageNumber: 4 })], { cells: 40, lines: 25, mode: 'bana', lang: 'en', texts: { print100: 'Print at 100%. Do not use "fit to page".' } });
  assert.equal((html.match(/class="swell-page"/g) || []).length, 2);
  assert.match(html, /@page\s*\{\s*size:\s*268mm 270mm;\s*margin:\s*0/);
  assert.match(html, /Print at 100%/);
  assert.match(html, /<html lang="en"/);
  assert.match(html, /width="268mm"/);
  assert.match(html, /height="270mm"/);
  // the 100% note is for the screen only: it must not be printed (black text raises on swell paper)
  assert.match(html, /@media print\s*\{[^}]*\.screen-only\s*\{\s*display:\s*none/);
});

test('each page has its braille page number as dots (BANA: last line, right; UKAAF: first line, right) and the running head on line 1', () => {
  const o = { cells: 40, lines: 25, mode: 'bana', runningHead: '⠋⠇⠪⠺⠑⠗' };
  const pages = gp.buildGraphicPrintPages([G({ pageNumber: 12 })], o).pages;
  assert.equal(pages.length, 1);
  const p = pages[0];
  assert.equal(p.numberBraille, '⠼⠁⠃');
  assert.equal(p.numberLine, 24, 'BANA: the last of 25 lines');
  assert.equal(p.headLine, 0);
  assert.equal(p.runningHeadBraille, '⠋⠇⠪⠺⠑⠗');
  assert.ok(p.dots > 10, 'the head, the number and the title are drawn as dots');
  const uk = gp.buildGraphicPrintPages([G({ pageNumber: 3 })], { ...o, mode: 'ukaaf', lines: 27 }).pages[0];
  assert.equal(uk.numberLine, 0, 'UKAAF: the number is on the first line');
});

test('a running head too long to clear the number by 3 cells is left out, never overwritten (5.11.2)', () => {
  const p = gp.buildGraphicPrintPages([G()], { cells: 10, lines: 25, mode: 'bana', runningHead: '⠁'.repeat(9) }).pages[0];
  assert.equal(p.runningHeadBraille, '');
});

test('the drawing is scaled to fit the area under the heading, never enlarged, and keeps its true size when it fits', () => {
  const small = gp.buildGraphicPrintPages([G()], { cells: 40, lines: 25, mode: 'bana' }).pages[0];
  assert.equal(small.scale, 1);
  assert.equal(small.drawing.widthMm, 60);
  assert.equal(small.drawing.heightMm, 40);
  const big = gp.buildGraphicPrintPages([G({ svg: `<svg xmlns="http://www.w3.org/2000/svg" data-units="mm" width="500mm" height="100mm" viewBox="0 0 500 100"><rect width="500" height="100" fill="none" stroke="#000"/></svg>` })], { cells: 40, lines: 25, mode: 'bana', runningHead: '⠁⠃⠉' }).pages[0];
  assert.ok(big.scale < 1);
  assert.ok(big.drawing.widthMm <= 248 + 1e-9, 'inside the 40-cell grid');
  assert.ok(big.drawing.x >= 10 - 1e-9 && big.drawing.x + big.drawing.widthMm <= 258 + 1e-9);
  assert.ok(big.drawing.y >= 10 + 3 * 10 - 1e-9, 'below the running-head line, its blank line and the title');
  assert.equal(big.scaledDown, true);
});

test('black on white only: no grey, no colour, no transparency anywhere in the page', () => {
  const grey = MM_SVG('<rect x="1" y="1" width="20" height="20" fill="#cccccc" stroke="#888" opacity="0.5" fill-opacity=".4"/><circle cx="30" cy="20" r="5" fill="rgb(40,40,40)" style="stroke:#999;fill:#bbb"/><path d="M0 0L5 5" stroke="red"/><rect width="5" height="5" fill="url(#hatch)"/><defs><pattern id="hatch" width="2" height="2" patternUnits="userSpaceOnUse"><path d="M0 0L2 2" stroke="#777"/></pattern></defs>');
  const html = gp.graphicPagesHtml([G({ svg: grey })], { cells: 40, lines: 25, mode: 'bana', runningHead: '⠁' });
  const colours = new Set();
  const sheets = (html.match(/<svg[\s\S]*?<\/svg>\s*<\/section>/g) || []).join('\n');   // the printed pages (the screen-only banner has its own greys)
  assert.ok(sheets.length > 500);
  for (const m of sheets.matchAll(/(?:fill|stroke|stop-color|color|background(?:-color)?)\s*[:=]\s*["']?\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|[a-zA-Z]+)/g)) colours.add(m[1].toLowerCase());
  for (const c of colours) {
    assert.ok(['#000', '#000000', '#fff', '#ffffff', 'black', 'white', 'none', 'transparent', 'currentcolor', 'inherit'].includes(c) || /^url$/.test(c), `unexpected colour ${c}`);
  }
  assert.doesNotMatch(sheets, /\bopacity\s*[=:]\s*["']?0?\.\d/, 'no partial opacity');
  assert.doesNotMatch(sheets, /fill-opacity\s*[=:]\s*["']?0?\.\d|stroke-opacity\s*[=:]\s*["']?0?\.\d/);
  assert.match(html, /url\(#g1-hatch\)/, 'a texture pattern is kept (and its id made unique to the page)');
});

test('swellBlackWhite: dark becomes black, light becomes white, patterns and "none" stay', () => {
  const out = gp.swellBlackWhite('<svg><rect fill="#222" stroke="#eee"/><rect fill="url(#p)" stroke="blue"/><rect fill="none"/></svg>');
  assert.match(out, /fill="#000000" stroke="#ffffff"/);
  assert.match(out, /fill="url\(#p\)" stroke="#000000"/);
  assert.match(out, /fill="none"/);
});

test('a drawing\'s braille labels are drawn as dots at true cell size (6.2 mm cells, 2.5 mm dot spacing), not left to a font', () => {
  const label = MM_SVG('<g data-t-kind="label" data-print="A"><rect x="9" y="9" width="6.2" height="5" fill="#fff"/><text x="10" y="20" font-size="8" textLength="12.4" lengthAdjust="spacingAndGlyphs" fill="#000">⠁⠃</text></g>');
  const page = gp.buildGraphicPrintPages([G({ svg: label })], { cells: 40, lines: 25, mode: 'bana' }).pages[0];
  assert.doesNotMatch(page.svg, /<text[^>]*>⠁⠃<\/text>/);
  assert.match(page.svg, /<circle[^>]*r="0\.75"/);
});

test('scripts and event handlers in a drawing never reach the print window', () => {
  const evil = MM_SVG('<script>alert(1)</script><rect width="5" height="5" onclick="alert(2)" fill="none" stroke="#000"/><a href="javascript:alert(3)"><rect width="3" height="3"/></a><foreignObject><div>x</div></foreignObject>');
  const html = gp.graphicPagesHtml([G({ svg: evil })], { cells: 40, lines: 25, mode: 'bana' });
  assert.doesNotMatch(html, /<script|onclick|javascript:|foreignObject/i);
});

test('the title is the centred heading as braille dots, and the page title and ids are escaped', () => {
  const html = gp.graphicPagesHtml([G({ title: 'A <b>"x"</b> & y', titleBraille: '⠁⠃⠉' })], { cells: 40, lines: 25, mode: 'bana' });
  assert.doesNotMatch(html, /<b>"x"/);
  assert.match(html, /&lt;b&gt;/);
});

test('no graphics: no pages', () => {
  assert.deepEqual(gp.buildGraphicPrintPages([], { cells: 40, lines: 25 }).pages, []);
});

test('a graphic\'s textures and braille-labels switches (the card\'s boxes) are honoured in the print page', () => {
  const off = `<svg xmlns="http://www.w3.org/2000/svg" data-units="mm" data-textures="off" width="20mm" height="20mm" viewBox="0 0 20 20"><defs><pattern id="h" width="2" height="2" patternUnits="userSpaceOnUse"><path d="M0 0L2 2" stroke="#000"/></pattern></defs><rect width="10" height="10" fill="url(#h)"/></svg>`;
  const page = gp.buildGraphicPrintPages([G({ svg: off })], { cells: 40, lines: 25, mode: 'bana' }).pages[0];
  assert.doesNotMatch(page.svg, /fill="url\(#g1-h\)"/);
});
