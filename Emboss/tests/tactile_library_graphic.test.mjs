// A graphic from the tactile library, as a document keeps it (format/tactile-library.mjs: libraryGraphicSvg, readLibraryGraphic,
// setLibraryFrame), and the library browser's topics and search. Paul, 14 Nov 2026: "Preserve adaptation frame sequences and teaching keys."
// Uses the library the app ships (web/tactile-library/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { libraryGraphicSvg, readLibraryGraphic, setLibraryFrame, isLibraryGraphic, unpackPins, pinsPreviewSvg, raisedPins, topicOf, TOPICS, matchesLibrarySearch, svgRootAttr, LIBRARY_SCHEMA } from '../format/tactile-library.mjs';
import { precomputedPinGrid, markGraphicOptions, readGraphicOptions, applyGraphicOptions } from '../format/tactile-svg.mjs';

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'tactile-library');
const record = (id) => JSON.parse(fs.readFileSync(path.join(LIB, 'meanings', `${id}.json`), 'utf8'));
const swell = (id) => fs.readFileSync(path.join(LIB, 'paper', 'swell', `${id}.svg`), 'utf8');
const index = JSON.parse(fs.readFileSync(path.join(LIB, 'index.json'), 'utf8'));
const rowsOf = (grid) => grid.map((r) => Array.from(r).join(''));

const PLAIN = 'edu.circle';                              // one native frame on both displays
const SEQ = 'edu.alaska-flag-layout-context';            // 2 frames on the Dot Pad
const LONG = index.meanings.find((m) => m.adapted && m.adapted.dotpad === 20).id;   // the longest sequence
const BIG = 'edu.united-states-flag-layout-context';     // a paper exception, 2560 x 1560 mm

test('a plain meaning: the drawing is kept, the pins of its one frame are on the root for both displays', () => {
  const r = record(PLAIN);
  const src = swell(PLAIN);
  const svg = libraryGraphicSvg(src, r);
  assert.ok(svg.startsWith('<svg '), 'no XML declaration inside a document');
  assert.ok(isLibraryGraphic(svg)); assert.ok(!isLibraryGraphic(src), 'the library file itself is not yet a document graphic');
  assert.equal(svgRootAttr(svg, 'data-emboss-library'), LIBRARY_SCHEMA);
  assert.equal(svgRootAttr(svg, 'data-concept-id'), PLAIN);
  assert.equal(svgRootAttr(svg, 'data-profile'), 'swell-paper-v1');
  assert.equal(svgRootAttr(svg, 'data-physical-evaluation'), 'pending');
  assert.equal(svgRootAttr(svg, 'data-paper-auto-fit'), null, 'only an exception is marked');
  // everything between the root tag and the added record is the library's drawing, character for character (the copyright notice included)
  const body = (s) => s.slice(s.indexOf('>', s.indexOf('<svg')) + 1, s.lastIndexOf('</svg>'));
  assert.ok(body(svg).startsWith(body(src)), 'the drawing inside is unchanged');
  assert.ok(body(svg).includes('Copyright Sensory App House Ltd'));
  // the pins the previews and devices read are the library's native frame, not a resampling of the drawing
  assert.deepEqual(rowsOf(precomputedPinGrid(svg, 'monarch')), rowsOf(unpackPins(r.displays.monarch.frames[0].pins, 96, 40)));
  assert.deepEqual(rowsOf(precomputedPinGrid(svg, 'dotpad')), rowsOf(unpackPins(r.displays.dotpad.frames[0].pins, 60, 40)));
  const g = readLibraryGraphic(svg);
  assert.equal(g.id, PLAIN); assert.equal(g.label, r.label); assert.equal(g.physicalEvaluation, 'pending');
  assert.deepEqual(g.frame, { monarch: 1, dotpad: 1 });
  assert.equal(g.displays.monarch.representation, 'single-native-frame');
  assert.equal(g.displays.monarch.frames.length, 1);
  assert.equal(g.paper.autoFit, true);
  assert.deepEqual([g.paper.widthMm, g.paper.heightMm], [r.paper.widthMm, r.paper.heightMm]);
});

test('an adaptation sequence travels whole: every frame, in order, with its id, title, teaching key and pins', () => {
  for (const id of [SEQ, LONG]) {
    const r = record(id);
    const svg = libraryGraphicSvg(swell(id), r);
    const g = readLibraryGraphic(svg);
    for (const short of ['monarch', 'dotpad']) {
      const want = r.displays[short], got = g.displays[short];
      assert.equal(got.representation, want.representation, `${id} ${short}`);
      assert.equal(got.frames.length, want.frames.length, `${id} ${short}: no frame dropped`);
      assert.deepEqual(got.frames.map((f) => [f.id, f.n, f.title, f.key, f.pins]), want.frames.map((f) => [f.frameId, f.frameNumber, f.title, f.teachingKey, f.pins]));
      assert.equal(got.reason, want.reason);
      assert.equal(got.acceptanceRequirement, want.acceptanceRequirement);
      assert.equal(got.baseDesignFit, want.baseDesignFit);
    }
  }
  assert.equal(readLibraryGraphic(libraryGraphicSvg(swell(LONG), record(LONG))).displays.dotpad.frames.length, 20);
});

test('choosing a frame changes only which pins are shown; the sequence and the drawing stay as they were', () => {
  const r = record(SEQ);
  const one = libraryGraphicSvg(swell(SEQ), r);
  assert.deepEqual(readLibraryGraphic(one).frame, { monarch: 1, dotpad: 1 });
  const two = setLibraryFrame(one, 'dotpad', 2);
  assert.deepEqual(readLibraryGraphic(two).frame, { monarch: 1, dotpad: 2 });
  assert.deepEqual(rowsOf(precomputedPinGrid(two, 'dotpad')), rowsOf(unpackPins(r.displays.dotpad.frames[1].pins, 60, 40)), 'frame 2 is shown: its own pins, not a merge with frame 1');
  assert.notDeepEqual(rowsOf(precomputedPinGrid(two, 'dotpad')), rowsOf(precomputedPinGrid(one, 'dotpad')));
  assert.deepEqual(rowsOf(precomputedPinGrid(two, 'monarch')), rowsOf(precomputedPinGrid(one, 'monarch')), 'the other display is untouched');
  assert.deepEqual(readLibraryGraphic(two).displays, readLibraryGraphic(one).displays, 'every frame is still there');
  assert.equal(setLibraryFrame(two, 'dotpad', 1), one, 'and back again gives exactly the first SVG');
  assert.throws(() => setLibraryFrame(one, 'dotpad', 3), /this graphic has 2/);
  assert.throws(() => setLibraryFrame(one, 'dotpad', 0), /frame 0/);
  assert.throws(() => setLibraryFrame(one, 'swell', 1), /not a display/);
  assert.throws(() => setLibraryFrame(swell(SEQ), 'dotpad', 1), /not a library graphic/);
  // starting on a later frame
  assert.deepEqual(readLibraryGraphic(libraryGraphicSvg(swell(SEQ), r, { dotpad: 2 })).frame, { monarch: 1, dotpad: 2 });
  assert.deepEqual(readLibraryGraphic(libraryGraphicSvg(swell(SEQ), r, { dotpad: 99 })).frame, { monarch: 1, dotpad: 2 }, 'never past the last frame');
});

test('a paper exception says so on its root, with its original size', () => {
  const svg = libraryGraphicSvg(swell(BIG), record(BIG));
  assert.equal(svgRootAttr(svg, 'data-paper-auto-fit'), 'false');
  assert.equal(svgRootAttr(svg, 'data-paper-fit'), 'too-detailed-for-one-page');
  assert.equal(svgRootAttr(svg, 'width'), '2560mm'); assert.equal(svgRootAttr(svg, 'height'), '1560mm');
  const g = readLibraryGraphic(svg);
  assert.equal(g.paper.autoFit, false);
  assert.deepEqual([g.paper.widthMm, g.paper.heightMm], [2560, 1560]);
  assert.ok(g.paper.reason.length > 20);
});

test('the teaching key of a meaning is in the document with it', () => {
  const id = index.meanings.find((m) => record(m.id).paper.teachingKey && record(m.id).paper.teachingKeyFiles.length).id;
  const r = record(id);
  const g = readLibraryGraphic(libraryGraphicSvg(swell(id), r));
  assert.deepEqual(g.paper.teachingKey, r.paper.teachingKey);
  assert.deepEqual(g.paper.keyFiles, r.paper.teachingKeyFiles.map((k) => k.file));
});

test('the record survives what a document does to a graphic\'s SVG string', () => {
  const svg = libraryGraphicSvg(swell(SEQ), record(SEQ), { dotpad: 2 });
  // the Textures / Braille labels marks of the graphic card (format/tactile-svg.mjs) are written on the same root
  const marked = markGraphicOptions(svg, { textures: false, brailleLabels: false });
  assert.deepEqual(readLibraryGraphic(marked), readLibraryGraphic(svg));
  assert.equal(readGraphicOptions(marked).textures, false);
  // a data: address and back (how a saved file carries the drawing)
  const viaUri = decodeURIComponent(encodeURIComponent(svg));
  assert.equal(viaUri, svg);
  const viaBase64 = Buffer.from(Buffer.from(svg, 'utf8').toString('base64'), 'base64').toString('utf8');
  assert.equal(viaBase64, svg);
  // JSON (the autosave backup and the hand-over to Quick Mode)
  assert.equal(JSON.parse(JSON.stringify({ svg })).svg, svg);
  // a record that has been damaged is not half-read
  assert.equal(readLibraryGraphic(svg.replace('"v":1', '"v":9')), null);
  assert.equal(readLibraryGraphic('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), null);
  assert.equal(readLibraryGraphic(null), null);
  // what the card shows (applyGraphicOptions) still holds the drawing
  assert.ok(applyGraphicOptions(svg, { textures: true, brailleLabels: true }).includes('data-concept-id'));
});

test('every meaning of the library can be put in a document and read back', () => {
  let frames = 0;
  for (const m of index.meanings) {
    const r = record(m.id);
    const g = readLibraryGraphic(libraryGraphicSvg(swell(m.id), r));
    assert.ok(g, m.id);
    assert.equal(g.displays.monarch.frames.length, r.displays.monarch.frames.length, m.id);
    assert.equal(g.displays.dotpad.frames.length, r.displays.dotpad.frames.length, m.id);
    assert.equal(g.paper.autoFit, m.fit !== 'exception', m.id);
    frames += g.displays.monarch.frames.length + g.displays.dotpad.frames.length;
  }
  assert.equal(frames, 1126 + 1137);
});

test('topics: every meaning has one, none is empty, and school topics come before everyday things', () => {
  const counts = Object.fromEntries(TOPICS.map((t) => [t.id, 0]));
  for (const m of index.meanings) counts[topicOf(m.category)]++;
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 898);
  for (const t of TOPICS) assert.ok(counts[t.id] >= 40, `${t.name}: ${counts[t.id]}`);
  assert.deepEqual(TOPICS.map((t) => t.id), ['maths', 'science', 'living', 'earth-space', 'geography', 'culture', 'everyday']);
  assert.equal(topicOf('education/mathematics/fractions'), 'maths');
  assert.equal(topicOf('education/geometry/shapes'), 'maths');
  assert.equal(topicOf('education/science/chemistry/atomic-shell-models'), 'science');
  assert.equal(topicOf('education/biology/cells'), 'living');
  assert.equal(topicOf('nature/animals'), 'living');
  assert.equal(topicOf('education/astronomy'), 'earth-space');
  assert.equal(topicOf('education/geography/maps/united-states'), 'geography');
  assert.equal(topicOf('education/history/monuments'), 'culture');
  assert.equal(topicOf('food/fruit'), 'everyday');
  assert.equal(topicOf(''), 'everyday');
});

test('search: every word typed must be found; British and American spellings both work', () => {
  const circle = index.meanings.find((m) => m.id === 'edu.circle');
  assert.ok(matchesLibrarySearch(circle, 'circle'));
  assert.ok(matchesLibrarySearch(circle, '  CIRCLE geometry '));
  assert.ok(!matchesLibrarySearch(circle, 'circle fruit'));
  assert.ok(matchesLibrarySearch(circle, ''));
  const found = (q) => index.meanings.filter((m) => matchesLibrarySearch(m, q)).map((m) => m.id);
  assert.ok(found('flag').length >= 70);
  assert.ok(found('ant').includes('aac.ant-insect'));
  assert.deepEqual(found('colour'), found('color'));
  assert.deepEqual(found('centre'), found('center'));
  assert.deepEqual(found('zzzz'), []);
});

test('the picture of a frame has one dot for every raised pin, on the display\'s own grid', () => {
  const f = record(SEQ).displays.dotpad.frames[1];
  const svg = pinsPreviewSvg(f.pins, 60, 40, { title: 'Five-point star form' });
  assert.ok(svg.includes('viewBox="0 0 60 40"'));
  assert.ok(svg.includes('aria-label="Five-point star form"'));
  const paths = [...svg.matchAll(/<path d="([^"]*)" stroke-width="([0-9.]+)"/g)];
  const raisedPath = paths.find((p) => p[2] === '0.78')[1];
  assert.equal(raisedPath.split('M').length - 1, raisedPins(f.pins), 'one dot per raised pin');
  assert.equal(paths.find((p) => p[2] === '0.22')[1].split('M').length - 1, 60 * 40 - raisedPins(f.pins), 'and a faint one for each lowered pin');
  const grid = unpackPins(f.pins, 60, 40);
  for (const m of raisedPath.matchAll(/M([0-9.]+) ([0-9.]+)h0/g)) assert.equal(grid[Number(m[2]) - 0.5][Number(m[1]) - 0.5], 1);
  assert.ok(!pinsPreviewSvg(f.pins, 60, 40, { wells: false }).includes('0.22'));
  assert.throws(() => pinsPreviewSvg(f.pins, 96, 40), /hex characters/);   // a Dot Pad frame is not drawn on the Monarch's grid
});
