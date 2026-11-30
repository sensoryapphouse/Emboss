// Cleanup batch item 2 (fable-review-11nov.md, R21a/R25): the display plot (plotFunctionToPinGrid, for DotPad and Monarch) takes its spacing and lengths from
// format/tactile-rules.mjs, in pins, instead of numbers of its own. The pin pitch is the snap grid MM.dot (2.5 mm); the pin-grid figures are derived from the
// BANA Guidelines and Standards for Tactile Graphics (2022) millimetre rules, so a change to a rule moves the display plot too:
//   3.4.3.9  grid / tick lines no closer than 1 cm      -> ticks at least PIN.tickSpacing (4) pins apart, at any scale (the old code gave 2.5 pins at a wide range)
//   3.4.3.4 / 6.6.2.2  a tick crosses the axis 1/4 inch (6.35 mm) each side  -> PIN.tickReach (3) pins each side (it was 1 pin each side)
//   3.4.3.12 a label sits clear of other components (3 mm)  -> PIN.labelClear (1) pin clear all round the label; a tick never enters a label's clear box
import test from 'node:test';
import assert from 'node:assert/strict';
import { MM, PIN } from '../format/tactile-rules.mjs';
import { plotFunctionToPinGrid } from '../format/math-plotter.mjs';

test('PIN is derived from the millimetre rules', () => {
  assert.ok(PIN, 'tactile-rules exports PIN');
  assert.equal(PIN.pitch, MM.dot);
  assert.equal(PIN.tickSpacing, Math.ceil(MM.gridMin / MM.dot));
  assert.equal(PIN.tickReach, Math.round(MM.tick / MM.dot));
  assert.equal(PIN.labelClear, Math.max(1, Math.round(MM.labelGap / MM.dot)));
});

const at = (p, x, y) => p.pins[y * p.widthPins + x] === 1;
/** The columns that carry a tick on the row above the x-axis (axis row found as the row with the most pins). */
function xTicks(p, reach = 1) {
  let axisRow = 0, best = -1;
  for (let y = 0; y < p.heightPins; y++) { let n = 0; for (let x = 0; x < p.widthPins; x++) if (at(p, x, y)) n++; if (n > best) { best = n; axisRow = y; } }
  const cols = [];
  for (let x = 0; x < p.widthPins; x++) if (at(p, x, axisRow - reach) && at(p, x, axisRow + reach) && !at(p, x - 1, axisRow - reach)) cols.push(x);
  let last = 0; for (let x = 0; x < p.widthPins; x++) if (at(p, x, axisRow)) last = x;
  return { axisRow, cols: cols.filter((c) => c < last - 2) };   // the arrowhead at the right end is not a tick
}

test('3.4.3.9: ticks are at least 4 pins apart even for a wide range (x from -40 to 40 on 60 pins)', () => {
  const p = plotFunctionToPinGrid('0', { widthPins: 60, heightPins: 40, showBrailleLabels: false, xMin: -40, xMax: 40, yMin: -40, yMax: 40, showPoints: false });
  const { cols } = xTicks(p, 1);
  assert.ok(cols.length >= 3, `ticks found: ${cols}`);
  for (let i = 1; i < cols.length; i++) assert.ok(cols[i] - cols[i - 1] >= PIN.tickSpacing, `ticks ${cols[i - 1]} and ${cols[i]}`);
});

test('3.4.3.4: a tick reaches PIN.tickReach pins each side of the axis', () => {
  const p = plotFunctionToPinGrid('0', { widthPins: 60, heightPins: 40, showBrailleLabels: false, xMin: -5, xMax: 5, yMin: -5, yMax: 5, showPoints: false });
  const { axisRow, cols } = xTicks(p, PIN.tickReach);
  assert.ok(cols.length >= 2, `ticks of full reach found: ${cols}`);
  for (const c of cols) {
    for (let d = 1; d <= PIN.tickReach; d++) { assert.ok(at(p, c, axisRow - d) && at(p, c, axisRow + d), `tick at column ${c}, reach ${d}`); }
  }
});

test('3.4.3.12: no tick enters the clear box round a braille label', () => {
  const p = plotFunctionToPinGrid('x^2-4', { widthPins: 60, heightPins: 40, xMin: -5, xMax: 5, yMin: -5, yMax: 5, showPoints: false });
  const nolabel = plotFunctionToPinGrid('x^2-4', { widthPins: 60, heightPins: 40, xMin: -5, xMax: 5, yMin: -5, yMax: 5, showPoints: false, showBrailleLabels: false });
  const added = [];
  for (let y = 0; y < p.heightPins; y++) for (let x = 0; x < p.widthPins; x++) if (at(p, x, y) && !at(nolabel, x, y)) added.push([x, y]);
  assert.ok(added.length > 0, 'the labels draw dots');
  // the clear box is PIN.labelClear (1) pin all round the cell, so no pin that the label-free plot draws (axis, tick, curve) may be next to a label dot
  let touching = 0;
  for (const [x, y] of added) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if ((dx || dy) && at(p, x + dx, y + dy) && at(nolabel, x + dx, y + dy)) touching++;
  }
  assert.equal(touching, 0, 'a plot pin touches a label dot');
});
