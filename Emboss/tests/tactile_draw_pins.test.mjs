// Drawing for a pin display (Paul, 14 Nov 2026, "3. YES": the drawing tool gets a pin-display mode). Pins set by hand in the drawing tool are saved
// with the drawing as data-monarch-matrix / data-dotpad-matrix (2 x 4 pins to a byte, the encoding format/tactile-library.mjs packPins makes and
// format/tactile-svg.mjs precomputedPinGrid reads), marked data-<display>-pins="hand", so the previews and the device show exactly those pins.
// A drawing with no pins set by hand keeps none: its pins are fitted from the drawing, as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { parseSvg, writeSvg } from '../web/tactile-draw/svg-io.mjs';
import { TactileDoc, makeShape } from '../web/tactile-draw/model.mjs';
import { packPins, unpackPins } from '../format/tactile-library.mjs';
import { precomputedPinGrid } from '../format/tactile-svg.mjs';
import { setPin, togglePin, emptyPins, pinAt, raisedCount, describePin } from '../web/tactile-draw/pins.mjs';

const { DOMParser } = new JSDOM('').window;
const rows = (across, on) => Array.from({ length: 40 }, (_, y) => Array.from({ length: across }, (_, x) => (on.some(([a, b]) => a === x && b === y) ? '1' : '0')).join(''));
const drawing = () => { const d = new TactileDoc({ cells: 38, lines: 25 }); d.add(makeShape('line', { x1: 10, y1: 10, x2: 100, y2: 10, line: 'medium' })); return d; };

test('pins set by hand are saved on the drawing and read back; the previews read them', () => {
  const d = drawing();
  d.pins = { dotpad: packPins(rows(60, [[0, 0], [59, 39], [30, 20]])), monarch: packPins(rows(96, [[95, 0]])) };
  const svg = writeSvg(d, { title: 'x' });
  assert.match(svg, /data-dotpad-matrix="[0-9a-f]{600}" data-dotpad-pins="hand"/);
  assert.match(svg, /data-monarch-matrix="[0-9a-f]{960}" data-monarch-pins="hand"/);
  assert.deepEqual(precomputedPinGrid(svg, 'dotpad').map((r) => Array.from(r).join('')), rows(60, [[0, 0], [59, 39], [30, 20]]));
  const back = parseSvg(svg, { DOMParser }).doc;
  assert.deepEqual(back.pins, d.pins);
});

test('a drawing with no pins set by hand carries none (its pins are fitted, as before)', () => {
  const svg = writeSvg(drawing(), { title: 'x' });
  assert.doesNotMatch(svg, /data-(dotpad|monarch)-(matrix|pins)/);
  assert.equal(parseSvg(svg, { DOMParser }).doc.pins, undefined);
  const d = drawing(); d.pins = { dotpad: packPins(rows(60, [[1, 1]])) };
  assert.doesNotMatch(writeSvg(d, { title: 'x', noPins: true }), /data-dotpad-matrix/, 'noPins: the drawing alone, for fitting');
});

test('pins of the wrong size, or not set by hand, are not read as hand-set pins', () => {
  const bad = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-tactile-draw="1" data-dotpad-matrix="00ff" data-dotpad-pins="hand"></svg>';
  assert.equal(parseSvg(bad, { DOMParser }).doc.pins, undefined);
  const notHand = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-tactile-draw="1" data-dotpad-matrix="${'0'.repeat(600)}"></svg>`;
  assert.equal(parseSvg(notHand, { DOMParser }).doc.pins, undefined);
});

test('the pin grid: set, toggle, read, count, and say where a pin is', () => {
  let hex = emptyPins('dotpad');
  assert.equal(hex.length, 600); assert.equal(raisedCount(hex), 0);
  hex = setPin(hex, 'dotpad', 5, 7, 1);
  assert.equal(pinAt(hex, 'dotpad', 5, 7), 1);
  hex = togglePin(hex, 'dotpad', 5, 7);
  assert.equal(pinAt(hex, 'dotpad', 5, 7), 0);
  hex = togglePin(togglePin(hex, 'dotpad', 0, 0), 'dotpad', 59, 39);
  assert.equal(raisedCount(hex), 2);
  assert.deepEqual(unpackPins(hex, 60, 40)[39][59], 1);
  assert.throws(() => setPin(hex, 'dotpad', 60, 0, 1), /outside/);
  assert.equal(describePin(hex, 'dotpad', 0, 0), 'Column 1, row 1: raised');
  assert.equal(describePin(hex, 'dotpad', 1, 0), 'Column 2, row 1: lowered');
  assert.equal(emptyPins('monarch').length, 960);
});
