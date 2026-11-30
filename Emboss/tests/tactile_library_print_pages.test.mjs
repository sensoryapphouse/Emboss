// Print pages for a graphic from the tactile library (format/graphic-pages.mjs; Paul, 14 Nov 2026: "Do not automatically shrink the 22
// original-size paper exceptions."). A library graphic is printed as it was authored: the drawing made for the paper in use (swell, Index dots
// or ViewPlus heights), at its own size, with no recolouring; a paper exception keeps its original size on a sheet large enough for it.
// Uses the library the app ships (web/tactile-library/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { libraryGraphicSvg } from '../format/tactile-library.mjs';
import { buildGraphicPrintPages, graphicPagesHtml, sheetSize } from '../format/graphic-pages.mjs';
import { MM } from '../format/tactile-rules.mjs';

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'tactile-library');
const record = (id) => JSON.parse(fs.readFileSync(path.join(LIB, 'meanings', `${id}.json`), 'utf8'));
const paper = (id, profile) => fs.readFileSync(path.join(LIB, 'paper', profile, `${id}.svg`), 'utf8');
const doc = (id) => libraryGraphicSvg(paper(id, 'swell'), record(id));
const inner = (svg) => svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>'));
const O = (o = {}) => ({ cells: 40, lines: 25, mode: 'bana', ...o });

const FITS = 'edu.circle';                                  // 100 x 100 mm
const TALL = 'aac.ant-insect';                              // 170 x 200 mm, the page-fit limit
const BIG = 'edu.united-states-flag-layout-context';        // an exception: 2560 x 1560 mm
const WIDE = 'edu.electromagnetic-spectrum-band-model';     // an exception: 680 x 90 mm
const GREY = (() => { const idx = JSON.parse(fs.readFileSync(path.join(LIB, 'index.json'), 'utf8')); return idx.meanings.find((m) => /#808080/.test(paper(m.id, 'viewplus'))).id; })();

test('a library graphic that fits is printed at its authored size, not enlarged to fill the page', () => {
  for (const id of [FITS, TALL]) {
    const r = record(id);
    const p = buildGraphicPrintPages([{ svg: doc(id), title: r.label, titleBraille: '⠁⠃⠉', pageNumber: 3 }], O()).pages[0];
    assert.equal(p.scale, 1, id);
    assert.equal(p.scaledDown, false);
    assert.deepEqual([p.drawing.widthMm, p.drawing.heightMm], [r.paper.widthMm, r.paper.heightMm], `${id}: millimetre for millimetre`);
    assert.equal(p.originalSize, false);
    assert.deepEqual([p.sheet.widthMm, p.sheet.heightMm], [sheetSize(O()).widthMm, sheetSize(O()).heightMm], 'the ordinary sheet');
  }
});

test('a paper exception is never reduced: it is printed at its original size on a sheet large enough for it', () => {
  for (const mode of ['bana', 'ukaaf']) {
    for (const id of [BIG, WIDE]) {
      const r = record(id);
      const p = buildGraphicPrintPages([{ svg: doc(id), title: r.label, titleBraille: '⠁⠃⠉', pageNumber: 7 }], O({ mode, lines: mode === 'ukaaf' ? 27 : 25 })).pages[0];
      assert.equal(p.scale, 1, `${id} ${mode}: not scaled`);
      assert.equal(p.scaledDown, false);
      assert.equal(p.originalSize, true);
      assert.deepEqual([p.drawing.widthMm, p.drawing.heightMm], [r.paper.widthMm, r.paper.heightMm], `${id} ${mode}: its original size`);
      // the whole drawing is on the sheet, inside the margin
      assert.ok(p.drawing.x >= p.sheet.marginMm - 1e-6 && p.drawing.x + p.drawing.widthMm <= p.sheet.widthMm - p.sheet.marginMm + 1e-6, `${id} ${mode}: across`);
      assert.ok(p.drawing.y + p.drawing.heightMm <= p.sheet.heightMm - p.sheet.marginMm + 1e-6, `${id} ${mode}: down`);
      assert.ok(p.sheet.widthMm >= r.paper.widthMm && p.sheet.heightMm >= r.paper.heightMm);
      // the sheet is still a whole number of cells and lines, never smaller than the document's page
      assert.ok(p.sheet.cells >= 40 && p.sheet.lines >= 25);
      assert.equal(p.sheet.widthMm, +(p.sheet.cells * MM.cell + 2 * p.sheet.marginMm).toFixed(3));
      // the page number is still on the sheet: BANA last line, UKAAF first line
      assert.equal(p.numberLine, mode === 'bana' ? p.sheet.lines - 1 : 0);
      // the nested drawing is placed 1:1 (its viewBox is in millimetres)
      assert.match(p.svg, new RegExp(`class="swell-drawing"[^>]* width="${r.paper.widthMm}" height="${r.paper.heightMm}" viewBox="0 0 ${r.paper.widthMm} ${r.paper.heightMm}"`));
    }
  }
});

test('the same drawing that is not from the library is still reduced to fit (the rule is the library\'s flag, not the size)', () => {
  const plain = `<svg xmlns="http://www.w3.org/2000/svg" width="2560mm" height="1560mm" viewBox="0 0 2560 1560"><rect width="2560" height="1560" fill="none" stroke="#000"/></svg>`;
  const p = buildGraphicPrintPages([{ svg: plain, title: 'Big' }], O()).pages[0];
  assert.ok(p.scaledDown && p.scale < 0.2);
  assert.equal(p.originalSize, false);
  // and a library graphic that MAY be fitted is reduced on a page too small for it, as any drawing is
  const small = buildGraphicPrintPages([{ svg: doc(TALL), title: 'Ant' }], O({ cells: 20, lines: 12 })).pages[0];
  assert.ok(small.scaledDown, 'paper_auto_fit_allowed: true');
});

test('the drawing is printed as authored: no recolouring, no texture or label conversion, for every target', () => {
  for (const target of ['swell', 'viewplus', 'aph', 'index']) {
    const profile = target === 'swell' ? 'swell' : target === 'index' ? 'index' : 'viewplus';
    const src = paper(GREY, profile);
    const g = { svg: doc(GREY), title: 'x', ...(profile === 'swell' ? {} : { printSvg: src }) };
    const p = buildGraphicPrintPages([g], O({ target })).pages[0];
    const nested = /<svg[^>]*class="swell-drawing"[^>]*>([\s\S]*)<\/svg><\/svg>$/.exec(p.svg)[1];
    const unprefixed = nested.replace(/\bid="g1-/g, 'id="');
    assert.ok(unprefixed.startsWith(inner(src)), `${target}: the drawing made for ${profile}, character for character (ids aside)`);
    assert.equal(p.libraryProfile, profile);
    if (profile === 'viewplus') assert.ok(nested.includes('#808080'), 'the ViewPlus greys are the maker\'s');
    assert.ok(nested.includes('Copyright Sensory App House Ltd'), `${target}: the notice is printed with it`);
  }
  // another meaning's drawing is never printed in a graphic's place
  const wrong = buildGraphicPrintPages([{ svg: doc(FITS), title: 'x', printSvg: paper(TALL, 'index') }], O({ target: 'index' })).pages[0];
  assert.equal(wrong.libraryProfile, 'swell'); assert.equal(wrong.profileMissing, true);
  assert.ok(wrong.svg.includes('data-concept-id="edu.circle"') && !wrong.svg.includes('data-concept-id="aac.ant-insect"'));
  // a drawing that is not from the library still becomes black and white for swell paper
  const grey = `<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 50 50"><rect width="50" height="50" fill="#808080"/></svg>`;
  assert.ok(!buildGraphicPrintPages([{ svg: grey }], O({ target: 'swell' })).pages[0].svg.includes('#808080'));
});

test('when the drawing for an embosser could not be fetched, the page says so and prints the swell drawing rather than nothing', () => {
  const p = buildGraphicPrintPages([{ svg: doc(FITS), title: 'Circle' }], O({ target: 'index' })).pages[0];
  assert.equal(p.libraryProfile, 'swell');
  assert.equal(p.profileMissing, true);
  const html = graphicPagesHtml([{ svg: doc(FITS), title: 'Circle' }], O({ target: 'index' }));
  assert.match(html, /class="screen-only warn"[^>]*>[^<]*drawing made for this embosser could not be loaded/);
  assert.equal(buildGraphicPrintPages([{ svg: doc(FITS), title: 'Circle' }], O({ target: 'swell' })).pages[0].profileMissing, false);
});

test('the print window: an original-size page has its own page size and says it was not reduced', () => {
  const r = record(WIDE);
  const html = graphicPagesHtml([{ svg: doc(FITS), title: 'Circle', pageNumber: 2 }, { svg: doc(WIDE), title: r.label, pageNumber: 3 }], O());
  assert.match(html, /@page\s*\{\s*size:\s*268mm 270mm;\s*margin:\s*0/, 'the ordinary pages are the document\'s sheet');
  const named = /@page (original-2)\s*\{\s*size:\s*([\d.]+)mm ([\d.]+)mm;\s*margin:\s*0/.exec(html);
  assert.ok(named, 'a page size of its own');
  assert.ok(Number(named[2]) >= 680 + 20 && Number(named[3]) >= 270);
  assert.match(html, /<section class="swell-page original-size" style="page: original-2; width: [\d.]+mm; height: [\d.]+mm;"/);
  assert.match(html, /larger than one page and has not been reduced: 680 by 90 mm/);
  assert.ok(!/reduced to \d+%/.test(html), 'nothing was reduced');
  // one page for each graphic, in order
  assert.equal((html.match(/<section class="swell-page/g) || []).length, 2);
});
