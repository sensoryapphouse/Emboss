// An editable copy of a tactile library graphic (Paul, 14 Nov 2026: "Should it be allowed to import a tactile graphic from the library and edit it?"
// - "3. YES": as a copy, opened in the drawing tool). The drawing tool must read the library's swell drawings as they were made: black areas are
// solid (all raised on swell paper), white is no fill, the library's 1.4 mm lines stay 1.4 mm, dashes stay dashed; shapes and positions exactly.
// format/tactile-library.mjs libraryCopySvg makes the drawing that is opened (the library's record and pins taken off, the licence kept), and
// libraryCopyNotice / withLibraryCopyNotice keep "adapted from" and the licence on the copy through every later save of the drawing tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { parseSvg, writeSvg } from '../web/tactile-draw/svg-io.mjs';
import { LINE_STYLES, TEXTURES, checkDrawing } from '../web/tactile-draw/tactile.mjs';
import { libraryGraphicSvg, libraryCopySvg, libraryCopyNotice, withLibraryCopyNotice, isLibraryGraphic } from '../format/tactile-library.mjs';
import { precomputedPinGrid } from '../format/tactile-svg.mjs';

const { DOMParser } = new JSDOM('').window;
const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'tactile-library');
const swell = (id) => fs.readFileSync(path.join(LIB, 'paper', 'swell', `${id}.svg`), 'utf8');
const record = (id) => JSON.parse(fs.readFileSync(path.join(LIB, 'meanings', `${id}.json`), 'utf8'));
const read = (svg) => parseSvg(svg, { DOMParser, cells: 40, lines: 25 });

test('the drawing tool has a solid fill and a 1.4 mm line', () => {
  const solid = TEXTURES.find((t) => t.id === 'solid');
  assert.ok(solid && /solid/i.test(solid.name), 'a Solid area fill');
  const medium = LINE_STYLES.find((l) => l.id === 'medium');
  assert.ok(medium && medium.width === 1.4 && medium.dash === '', 'a Medium line, 1.4 mm');
  // a solid area is written as a plain black fill, with no pattern
  const r = read('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="30" fill="#000000"/></svg>');
  assert.equal(r.doc.shapes[0].texture, 'solid');
  const out = writeSvg(r.doc, { title: 'x' });
  assert.match(out, /<circle [^>]*fill="#000"/);
  assert.doesNotMatch(out, /tx-solid/);
  assert.equal(read(out).doc.shapes[0].texture, 'solid', 'and reads back as solid');
});

test('black is solid, white is no fill, lines keep their width class, for any imported drawing', () => {
  const r = read('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
    + '<rect x="0" y="0" width="100" height="100" fill="#ffffff"/>'
    + '<rect x="10" y="10" width="20" height="20" fill="black"/>'
    + '<path d="M0 0L50 50" stroke="#000000" stroke-width="1.4" fill="none"/>'
    + '<path d="M0 10L50 60" stroke="#000" stroke-width="1" fill="none"/>'
    + '<path d="M0 20L50 70" stroke="#000" stroke-width="2.4" fill="none"/>'
    + '<path d="M0 30L50 80" stroke="#000" stroke-width="0.5" fill="none"/>'
    + '<path d="M0 40L50 90" stroke="#000" stroke-width="1.4" stroke-dasharray="3 3" fill="none"/></svg>');
  const [bg, box, med, sol, thick, thin, dash] = r.doc.shapes;
  assert.equal(bg.texture, 'none', 'white: no fill');
  assert.equal(box.texture, 'solid', 'black: solid');
  assert.deepEqual([med.line, sol.line, thick.line, thin.line, dash.line], ['medium', 'solid', 'thick', 'thin', 'dashed']);
});

test('every library drawing opens in the drawing tool with nothing skipped, its shapes where they were and its styles kept', () => {
  const idx = JSON.parse(fs.readFileSync(path.join(LIB, 'index.json'), 'utf8'));
  let shapes = 0, medium = 0, solid = 0, filled = 0;
  for (const m of idx.meanings) {
    const r = read(libraryCopySvg(swell(m.id), record(m.id)));
    assert.ok(r.doc, `${m.id}: ${r.error}`);
    assert.deepEqual(r.skipped, [], `${m.id}: nothing skipped`);
    assert.ok(Math.abs(r.doc.width - m.w) <= 0.001, `${m.id}: its width in mm`);    // the drawing tool keeps 3 decimal places of a millimetre
    assert.ok(Math.abs(r.doc.height - m.h) <= 0.001, `${m.id}: its height in mm`);
    for (const s of r.doc.shapes) {
      shapes++;
      if (s.line === 'medium') medium++;
      if (s.texture === 'solid') solid++;
      if (s.texture && s.texture !== 'none' && s.texture !== 'solid') filled++;
    }
  }
  assert.ok(shapes > 10000, `${shapes} shapes`);
  assert.ok(medium > 8000, `the library's 1.4 mm lines are Medium lines (${medium})`);
  assert.ok(solid > 1000, `its black areas are solid (${solid})`);
  assert.equal(filled, 0, 'no colour became a pattern texture: the library has only black and white');
});

test('a shape keeps its exact geometry through the copy (the circle)', () => {
  const r = read(libraryCopySvg(swell('edu.circle'), record('edu.circle')));
  const disc = r.doc.shapes.find((s) => s.kind === 'ellipse');
  assert.deepEqual([disc.cx, disc.cy, disc.rx, disc.ry, disc.texture], [50, 50, 30, 30, 'solid']);
  assert.ok(checkDrawing(r.doc, { standard: 'bana' }));
});

test('the copy is an ordinary drawing: no library record, no pins or frames, the licence and "adapted from" kept', () => {
  const id = 'edu.alaska-flag-layout-context';
  const inDoc = libraryGraphicSvg(swell(id), record(id), { dotpad: 2 });
  for (const src of [swell(id), inDoc]) {
    const copy = libraryCopySvg(src, record(id));
    assert.ok(!isLibraryGraphic(copy), 'not a library graphic');
    assert.doesNotMatch(copy, /data-(monarch|dotpad)-matrix|data-emboss-frame|emboss-tactile-library"|data-paper-auto-fit/);
    assert.equal(precomputedPinGrid(copy, 'dotpad'), null, 'its pins are made from the drawing, like any drawing');
    const n = libraryCopyNotice(copy);
    assert.deepEqual(n, { from: id, label: record(id).label, notice: 'Copyright Sensory App House Ltd, CC BY-NC 4.0' });
  }
});

test('"adapted from" and the licence survive the drawing tool\'s own save, and a second edit', () => {
  const id = 'edu.circle';
  const copy = libraryCopySvg(swell(id), record(id));
  const notice = libraryCopyNotice(copy);
  // the drawing tool writes only what it knows: the notice is put back by the editor (withLibraryCopyNotice)
  let saved = writeSvg(read(copy).doc, { title: 'Circle (adapted)' });
  assert.equal(libraryCopyNotice(saved), null, 'the tool alone drops it');
  saved = withLibraryCopyNotice(saved, notice);
  assert.deepEqual(libraryCopyNotice(saved), notice);
  assert.match(saved, /Adapted from the Sensory App House tactile graphics library \(edu\.circle, Circle\)\. Copyright Sensory App House Ltd, CC BY-NC 4\.0\./);
  const again = withLibraryCopyNotice(writeSvg(read(saved).doc, { title: 'Circle (adapted)' }), libraryCopyNotice(saved));
  assert.deepEqual(libraryCopyNotice(again), notice);
  assert.equal((again.match(/emboss-library-copy/g) || []).length, 1, 'once, not twice');
  assert.equal(withLibraryCopyNotice(saved, null), saved, 'no notice: unchanged');
});
