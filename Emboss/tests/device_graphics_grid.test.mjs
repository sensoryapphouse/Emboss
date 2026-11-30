// R24 (fable-review-11nov.md): device graphics grids come from format/devices.mjs, in real units, each with a source.
// Monarch 96 x 40 equidistant pins (APH/HumanWare FAQ); DotPad 60 x 40; paper embossers by dots per inch in BOTH directions
// (a cell is 6.2 mm wide and a line 10 mm high, as the drawing tool's MM has it), not "3.6 / 3.2 per cell".
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEVICES, getDevice, graphicsGrid } from '../format/devices.mjs';
import { plotFunctionToPinGrid, plotTactileFunction } from '../format/math-plotter.mjs';
import { pinGridFromRgba, rasterizeSvgToMonarchCells } from '../format/tactile-display.mjs';

test('every device entry has a name, a kind, a source URL and a checked flag', () => {
  const ids = Object.keys(DEVICES);
  for (const id of ['monarch', 'dotpad', 'viewplus', 'aph', 'index', 'braillo', 'romeo', 'swell', 'generic']) assert.ok(ids.includes(id), id);
  for (const id of ids) {
    const d = DEVICES[id];
    assert.ok(d.name, id);
    assert.ok(['display', 'graphics-embosser', 'text-embosser', 'swell'].includes(d.kind), id);
    assert.ok(Array.isArray(d.sources) && d.sources.length && d.sources.every((u) => /^https:\/\//.test(u)), `${id} source`);
    assert.equal(typeof d.checked, 'boolean', `${id} checked`);
    if (d.graphics) { assert.match(d.graphics.source, /^https:\/\//, `${id} graphics source`); assert.equal(typeof d.graphics.checked, 'boolean'); }
  }
});

test('Monarch graphics grid is 96 x 40 pins; DotPad 60 x 40; text stays 32 x 10', () => {
  assert.deepEqual([graphicsGrid('monarch').across, graphicsGrid('monarch').down], [96, 40]);
  assert.deepEqual([graphicsGrid('dotpad').across, graphicsGrid('dotpad').down], [60, 40]);
  assert.deepEqual([getDevice('monarch').text.cells, getDevice('monarch').text.lines], [32, 10]);
});

test('paper embosser preview grid follows the real dots per inch, the same density across and down', () => {
  for (const id of ['viewplus', 'index']) {
    const g = graphicsGrid(id, { cells: 38, lines: 27 });
    const dpi = getDevice(id).graphics.dpi;
    assert.ok(dpi > 0);
    assert.equal(g.across, Math.round(38 * 6.2 / 25.4 * dpi));
    assert.equal(g.down, Math.round(27 * 10 / 25.4 * dpi));
    // dots per mm are equal in both directions (within one dot of rounding)
    assert.ok(Math.abs(g.across / (38 * 6.2) - g.down / (27 * 10)) < 0.02);
  }
  assert.equal(graphicsGrid('generic', { cells: 38, lines: 27 }), null);
  assert.equal(graphicsGrid('swell', { cells: 38, lines: 27 }), null);
});

test('Monarch pin-grid plot of x^2-4 uses the whole 96 x 40 grid', () => {
  const g = graphicsGrid('monarch');
  const p = plotFunctionToPinGrid('x^2-4', { widthPins: g.across, heightPins: g.down, showBrailleLabels: false });
  assert.equal(p.pins.length, 96 * 40);
  assert.equal(p.matrix.length, 48 * 10);
  let minX = 999, maxX = -1;
  for (let y = 0; y < 40; y++) for (let x = 0; x < 96; x++) if (p.pins[y * 96 + x]) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
  assert.ok(maxX - minX >= 80, `plot spans ${minX}..${maxX} of 96 columns`);
});

test('plotTactileFunction for the Monarch carries a 96 x 40 matrix (480 bytes)', () => {
  const r = plotTactileFunction('x^2-4', { targetDevice: 'monarch' });
  const m = r.svg.match(/data-monarch-matrix="([0-9a-f]+)"/);
  assert.equal(m[1].length, 480 * 2);
});

// A circle drawn into an RGBA buffer the shape of the Monarch sample canvas (fitted, not stretched).
test('Monarch raster: a circle comes out round on the 96 x 40 grid', () => {
  const W = 960, H = 400, rgba = new Uint8ClampedArray(W * H * 4).fill(255);
  const cx = W / 2, cy = H / 2, R = 150;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - cx, y - cy);
    if (Math.abs(d - R) < 6) { const i = (y * W + x) * 4; rgba[i] = rgba[i + 1] = rgba[i + 2] = 0; }
  }
  const pins = pinGridFromRgba(rgba, W, H, 96, 40);
  assert.equal(pins.length, 96 * 40);
  let x0 = 999, x1 = -1, y0 = 999, y1 = -1;
  for (let y = 0; y < 40; y++) for (let x = 0; x < 96; x++) if (pins[y * 96 + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  assert.ok(Math.abs(w - h) / h <= 0.1, `circle is ${w} pins wide and ${h} tall`);
});

test('rasterizeSvgToMonarchCells reads a precomputed 96 x 40 matrix without a canvas', async () => {
  const hex = '01'.repeat(480);
  const out = await rasterizeSvgToMonarchCells(`<svg data-monarch-matrix="${hex}"></svg>`);
  assert.equal(out.length, 480);
  assert.equal(out[0], 1);
});
