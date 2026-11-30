// R23, stage 2 (fable-review-11nov.md; Paul's decision D-R6, 11 Nov 2026): true-size graphic pages for the graphics embossers whose maker's own
// driver or software can take a printed page - ViewPlus and APH (the Tiger driver turns grey into dot height), Index (black-and-white line art).
// Romeo/Juliet have no such route found (Enabling's own driver / ElPicsPrint only), so they stay as they were.
// Stage 1's swell pages (tests/swell_graphic_pages.test.mjs) are unchanged: black and white, `target: 'swell'` is the default.
// Authority for the BRF: BANA Tactile Graphics 2022, 5.12.1 (every braille page is numbered; some are left blank for a graphic), 4.3.1 and D.1.1
// (a graphic is printed on a graphics embosser and put with the braille), 9.8.2.3 (the page number of an inserted graphic).
import test from 'node:test';
import assert from 'node:assert/strict';

const gp = await import('../format/graphic-pages.mjs');
const { formatDocument } = await import('../format/document.mjs');

const GREY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" data-units="mm" width="60mm" height="40mm" viewBox="0 0 60 40"><rect x="1" y="1" width="20" height="20" fill="#cccccc" stroke="#000"/><rect x="25" y="1" width="20" height="20" fill="#808080" stroke="#444"/><circle cx="30" cy="30" r="5" fill="#ff0000" opacity="0.5"/><rect width="5" height="5" fill="url(#h)"/><defs><pattern id="h" width="2" height="2" patternUnits="userSpaceOnUse"><path d="M0 0L2 2" stroke="#777"/></pattern></defs></svg>`;
const G = (extra) => ({ svg: GREY_SVG, title: 'Flower', pageNumber: 2, ...extra });
const O = (extra) => ({ cells: 40, lines: 25, mode: 'bana', runningHead: '⠁⠃⠉', ...extra });
const sheetsOf = (html) => (html.match(/<svg[\s\S]*?<\/svg>\s*<\/section>/g) || []).join('\n');
const fills = (s) => [...s.matchAll(/(?:fill|stroke)="(#[0-9a-fA-F]{6})"/g)].map((m) => m[1].toLowerCase());

test('targets: swell, viewplus, aph and index have print pages; romeo, monarch, dotpad, text-only do not', () => {
  assert.deepEqual([...gp.GRAPHIC_PAGE_TARGETS].sort(), ['aph', 'index', 'swell', 'viewplus']);
  assert.equal(gp.graphicPagesTargetOf({ madeFor: 'paper-swell' }), 'swell');
  assert.equal(gp.graphicPagesTargetOf({ madeFor: 'paper-graphics', embosser: 'viewplus' }), 'viewplus');
  assert.equal(gp.graphicPagesTargetOf({ madeFor: 'paper-graphics', embosser: 'aph' }), 'aph');
  assert.equal(gp.graphicPagesTargetOf({ madeFor: 'paper-graphics', embosser: 'index' }), 'index');
  for (const s of [{ madeFor: 'paper-graphics', embosser: 'romeo' }, { madeFor: 'monarch' }, { madeFor: 'dotpad' }, { madeFor: 'paper', embosser: 'generic' }, {}, null]) assert.equal(gp.graphicPagesTargetOf(s), null);
  assert.equal(gp.graphicPagesMode({ madeFor: 'paper-graphics', embosser: 'index' }), 'separate');
  assert.equal(gp.graphicPagesMode({ madeFor: 'paper-graphics', embosser: 'romeo' }), 'inline');
  assert.equal(gp.graphicPagesMode({ madeFor: 'paper' }), 'inline');
});

test('every target: the same sheet (braille grid + 10 mm margin), running head, braille page number, title', () => {
  for (const target of ['swell', 'viewplus', 'aph', 'index']) {
    const r = gp.buildGraphicPrintPages([G()], O({ target }));
    assert.equal(r.sheet.widthMm, 268); assert.equal(r.sheet.heightMm, 270);
    const p = r.pages[0];
    assert.equal(p.numberBraille, '⠼⠃'); assert.equal(p.numberLine, 24); assert.equal(p.runningHeadBraille, '⠁⠃⠉');
    assert.ok(p.dots > 10);
    assert.match(gp.graphicPagesHtml([G()], O({ target })), /@page\s*\{\s*size:\s*268mm 270mm;\s*margin:\s*0/);
  }
});

test('swell and Index: black and white only', () => {
  for (const target of ['swell', 'index', undefined]) {
    const s = sheetsOf(gp.graphicPagesHtml([G()], O({ target })));
    assert.ok(fills(s).every((c) => c === '#000000' || c === '#ffffff'), `${target}: ${fills(s)}`);
    assert.doesNotMatch(s, /opacity="0\./);
  }
});

test('ViewPlus and APH: greys are kept (the Tiger driver turns shade into height); colour becomes its grey; nothing is invented', () => {
  for (const target of ['viewplus', 'aph']) {
    const s = sheetsOf(gp.graphicPagesHtml([G()], O({ target })));
    const cs = new Set(fills(s));
    assert.ok(cs.has('#cccccc') && cs.has('#808080') && cs.has('#444444') && cs.has('#777777'), `${target}: the drawing's greys stay as drawn: ${[...cs]}`);
    assert.ok([...cs].every((c) => c.slice(1, 3) === c.slice(3, 5) && c.slice(3, 5) === c.slice(5, 7)), `${target}: every colour is a grey (red -> its luminance): ${[...cs]}`);
    assert.ok(!cs.has('#ff0000'));
    assert.match(s, /url\(#g1-h\)/, 'textures are kept');
    assert.doesNotMatch(s, /filter=/, 'no shadows: they would be raised');
  }
});

test('ViewPlus: black stays black (the tallest dot) and a white fill stays white', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" data-units="mm" width="30mm" height="30mm" viewBox="0 0 30 30"><rect width="10" height="10" fill="#ffffff" stroke="#000000"/></svg>`;
  const s = sheetsOf(gp.graphicPagesHtml([G({ svg })], O({ target: 'viewplus' })));
  assert.ok(fills(s).includes('#ffffff') && fills(s).includes('#000000'));
});

test('the page words follow the target (swell paper, ViewPlus/APH, Index)', () => {
  const doc = (target) => gp.graphicPagesHtml([G()], O({ target }));
  assert.match(doc('swell'), /<title>Graphic pages for swell paper<\/title>/);
  assert.match(doc('viewplus'), /<title>Graphic pages for a ViewPlus embosser<\/title>/);
  assert.match(doc('aph'), /<title>Graphic pages for an APH embosser<\/title>/);
  assert.match(doc('index'), /<title>Graphic pages for an Index embosser<\/title>/);
  assert.match(doc('viewplus'), /driver/i);
  assert.doesNotMatch(doc('viewplus'), /swell paper|microcapsule/i);
  assert.doesNotMatch(doc('index'), /heater/i);
});

test('menu labels per target', () => {
  assert.equal(gp.menuLabelDefault('swell'), 'Print graphic pages for swell paper…');
  assert.equal(gp.menuLabelDefault('viewplus'), 'Print graphic pages for a ViewPlus embosser…');
  assert.equal(gp.menuLabelDefault('aph'), 'Print graphic pages for an APH embosser…');
  assert.equal(gp.menuLabelDefault('index'), 'Print graphic pages for an Index embosser…');
});

test('the BRF for the embosser targets leaves a numbered blank page (5.12.1) exactly as for swell; other targets are byte-identical to before', () => {
  const up = (s) => String(s || '').toUpperCase();
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';
  const doc = () => ({ title: 'Book', blocks: [{ type: 'para', text: 'before' }, { type: 'graphic', svg: SVG, title: 'Flower', alt: 'A flower.' }, { type: 'para', text: 'after' }] });
  const base = (extra) => ({ mode: 'bana', standard: 'bana', width: 30, depth: 14, translate: up, ...extra });
  const swell = formatDocument(doc(), base({ graphicPages: gp.graphicPagesMode({ madeFor: 'paper-swell' }) }));
  for (const embosser of ['viewplus', 'aph', 'index']) {
    const out = formatDocument(doc(), base({ graphicPages: gp.graphicPagesMode({ madeFor: 'paper-graphics', embosser }) }));
    assert.equal(out, swell);
    assert.equal(out.split('\f').length, 3);
  }
  for (const st of [{ madeFor: 'paper-graphics', embosser: 'romeo' }, { madeFor: 'paper' }, { madeFor: 'monarch' }]) {
    assert.equal(formatDocument(doc(), base({ graphicPages: gp.graphicPagesMode(st) })), formatDocument(doc(), base()));
  }
});
