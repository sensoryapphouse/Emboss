// R26 (fable-review-11nov.md): a graph as BANA "Guidelines and Standards for Tactile Graphics" 2022, Unit 6.6, says. Each test names its section.
// The plot is read back from the generated SVG (jsdom's DOMParser stands in for the browser's, so the transpiler turns labels into braille groups):
//   6.6.2.3  x label at the right end of the x-axis, y label at the top of the y-axis (W13);  6.6.2.2 ticks cross the axis 6 mm each side;
//   6.6.2.3  x numbers: dots 1-2-3 of the first digit on the tick, y numbers: dots 2-5 on the tick;  origin below the x-axis, left of the y-axis;
//   6.6.2.1 / 6.6.2 / 6.6.3.1  numeric indicators on axis numbers (one named option, default per the 2022 text);  6.6.1.1 / 3.4.3.9 grid squares >= 1 cm,
//   grid the least distinct line;  6.6.2.2 axes stronger than the grid, plotted lines the strongest, arrowheads outside the grid;
//   6.6.4.3 the key before the graph (a group above the plot, and the data the BRF lays out);  6.6.1.2 / 6.6.1.3 no lead lines to plotted lines;
//   3.4.3.12 labels 3 mm from other components: no label plate cuts the curve;  R26: the Monarch graph is 96 x 40 pins, not 64.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { MM } from '../format/tactile-rules.mjs';

const dom = new JSDOM('');
globalThis.DOMParser = dom.window.DOMParser; globalThis.XMLSerializer = dom.window.XMLSerializer;
const { plotTactileFunction } = await import('../format/math-plotter.mjs');
const { transpileTactileSvgForDevice } = await import('../format/tactile-svg.mjs');

const parse = (svg) => new JSDOM(svg, { contentType: 'image/svg+xml' }).window.document;
const num = (el, a) => parseFloat(el.getAttribute(a));
const CELL_W = MM.dot + 2 * MM.dotR;
/** A braille label group -> its cell boxes (from the plates, shrunk back to the cell) and its dots. */
function label(g) {
  const plate = MM.haloGap / 2;
  const rects = [...g.children].filter((k) => k.tagName === 'rect');
  const cells = rects.map((r) => ({ x: num(r, 'x') + plate, y: num(r, 'y') + plate, w: num(r, 'width') - 2 * plate, h: num(r, 'height') - 2 * plate }));
  const box = { x: cells[0].x, y: cells[0].y, r: cells.at(-1).x + cells.at(-1).w, b: cells[0].y + cells[0].h };
  return { print: g.getAttribute('data-print'), role: g.getAttribute('data-label'), braille: g.getAttribute('aria-label'), cells, box,
    cx: (box.x + box.r) / 2, cy: (box.y + box.b) / 2, rects };
}
const plot = (expr, o = {}) => {
  const r = plotTactileFunction(expr, { targetDevice: 'swell', ...o });
  const doc = parse(r.svg);
  const svgEl = doc.documentElement;
  const [l, t, rr, b] = svgEl.getAttribute('data-plot-box').split(' ').map(Number);
  const [ox, oy] = svgEl.getAttribute('data-origin').split(' ').map(Number);
  const labels = [...doc.querySelectorAll('g.tactile-braille-label')].map(label);
  return { r, doc, box: { l, t, r: rr, b }, ox, oy, labels, role: (n) => labels.filter((x) => x.role === n) };
};
const DIGIT = /[⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚]/;
const firstDigitCell = (lb) => Array.from(lb.braille).findIndex((c) => DIGIT.test(c));
const curvePoints = (doc) => {
  const pts = [];
  for (const p of doc.querySelectorAll('g.tactile-curves path')) {
    const nums = (p.getAttribute('d').match(/-?[\d.]+/g) || []).map(Number);
    for (let i = 0; i + 3 < nums.length; i += 2) {   // densify each segment so a plate between two samples is still found
      const [x0, y0, x1, y1] = [nums[i], nums[i + 1], nums[i + 2], nums[i + 3]];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.25));
      for (let k = 0; k <= n; k++) pts.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n]);
    }
  }
  return pts;
};
const dist = (p, bx) => Math.hypot(Math.max(bx.x - p[0], 0, p[0] - bx.r), Math.max(bx.y - p[1], 0, p[1] - bx.b));

const BASE = { xMin: -5, xMax: 5, yMin: -5, yMax: 10 };

test('6.6.2.3 labels: the x label at the right end of the x-axis, the y label at the top of the y-axis', () => {
  const g = plot('x^2 - 4', BASE);
  const [xl] = g.role('axis-x'), [yl] = g.role('axis-y');
  assert.ok(xl && yl, 'both axis labels are braille groups');
  assert.ok(xl.box.x >= g.box.r, 'the x label is beyond the right end of the grid');
  assert.ok(Math.abs(xl.cy - g.oy) < 0.6, `the x label is level with the x-axis (${xl.cy} vs ${g.oy})`);
  assert.ok(Math.abs(yl.cx - g.ox) < 0.6, `the y label is above the y-axis (${yl.cx} vs ${g.ox})`);
  assert.ok(yl.box.b <= g.box.t, 'the y label is above the top of the grid');
  const arrowX = g.doc.querySelector('polygon.arrow-x'), arrowY = g.doc.querySelector('polygon.arrow-y');
  const px = arrowX.getAttribute('points').trim().split(/\s+/).map((p) => p.split(',').map(Number));
  assert.ok(xl.box.x - Math.max(...px.map((p) => p[0])) >= MM.labelGap - 0.05, 'the label is 3 mm from the arrowhead (3.4.3.12)');
  const py = arrowY.getAttribute('points').trim().split(/\s+/).map((p) => p.split(',').map(Number));
  assert.ok(Math.min(...py.map((p) => p[1])) - yl.box.b >= MM.labelGap - 0.05, 'and the y label too');
});

test('6.6.2.2 tick marks cross the axis 1/4 inch (6 mm) on either side; they are as strong as the axis', () => {
  const g = plot('x^2 - 4', BASE);
  const xt = [...g.doc.querySelectorAll('line.tick-x')], yt = [...g.doc.querySelectorAll('line.tick-y')];
  assert.ok(xt.length >= 3 && yt.length >= 3);
  for (const t of xt) { assert.ok(Math.abs(num(t, 'y1') - (g.oy - MM.tick)) < 0.06 && Math.abs(num(t, 'y2') - (g.oy + MM.tick)) < 0.06, 'x tick 6.35 mm each side'); }
  for (const t of yt) { assert.ok(Math.abs(num(t, 'x1') - (g.ox - MM.tick)) < 0.06 && Math.abs(num(t, 'x2') - (g.ox + MM.tick)) < 0.06, 'y tick 6.35 mm each side'); }
  assert.equal(num(xt[0], 'stroke-width'), num(g.doc.querySelector('line.axis-x'), 'stroke-width'));
});

test('6.6.2.3 number alignment: x numbers have dots 1-2-3 of the first digit on the tick, y numbers have dots 2-5 on the tick', () => {
  const g = plot('x^2 - 4', { ...BASE, axisNumericIndicators: true });
  const xt = [...g.doc.querySelectorAll('line.tick-x')];
  const yt = [...g.doc.querySelectorAll('line.tick-y')];
  const xn = g.role('num-x'), yn = g.role('num-y');
  assert.ok(xn.length >= 2 && yn.length >= 3, 'numbers are shown on both axes (the wide ones on the x-axis every second tick, 6.6.2.3)');
  for (const n of xn) {
    const tick = xt.find((t) => Math.abs(num(t, 'x1') - (n.cells[firstDigitCell(n)].x + MM.dotR)) < 0.06);
    assert.ok(tick, `x number ${n.print}: the left dot column (dots 1-2-3) of its first digit is on a tick`);
    assert.ok(n.box.y >= g.oy + MM.tick + MM.labelGap - 0.06 || n.box.b <= g.oy - MM.tick - MM.labelGap + 0.06, 'and it is 3 mm clear of the tick');
    assert.equal(String(n.print), String(Number(n.print)), 'printed value');
    if (n.print.startsWith('-')) assert.ok(n.cells[0].x < n.cells[firstDigitCell(n)].x, 'the minus sign is left of the tick');
  }
  for (const n of yn) {
    const tick = yt.find((t) => Math.abs(num(t, 'y1') - n.cy) < 0.06);   // the middle dot row (dots 2-5) is the cell's vertical centre
    assert.ok(tick, `y number ${n.print}: dots 2-5 are level with a tick`);
    assert.ok(Math.abs(n.cells[0].y + MM.dotR + MM.dot - n.cy) < 0.06, 'the middle row of the cell is its centre');
  }
});

test('6.6.2 / 6.6.2.1 / 6.6.3.1 numeric indicators on axis numbers: one option, default per the 2022 text', () => {
  const hasInd = (g) => g.labels.filter((l) => /^num-/.test(l.role)).map((l) => l.braille.includes('⠼'));
  const multi = plot('x^2 - 4', BASE);                                       // all four quadrants: omitted (6.6.2, 6.6.3.1), with a note
  assert.ok(hasInd(multi).length > 3 && hasInd(multi).every((x) => !x), 'multiple-quadrant graph: no numeric indicator on the axis numbers by default');
  assert.ok(multi.r.notes.some((n) => /numeric indicator/i.test(n)), 'the omission comes with its transcriber\'s note');
  const single = plot('x^2', { xMin: 0, xMax: 6, yMin: 0, yMax: 12 });      // single quadrant: kept (6.6.2.1)
  assert.ok(hasInd(single).length > 3 && hasInd(single).every(Boolean), 'single-quadrant graph: numeric indicator on every axis number by default');
  assert.deepEqual(single.r.notes.filter((n) => /numeric indicator/i.test(n)), [], 'nothing omitted, no note');
  const forcedOn = plot('x^2 - 4', { ...BASE, axisNumericIndicators: true });
  assert.ok(hasInd(forcedOn).every(Boolean), 'axisNumericIndicators: true puts them on every graph');
  const forcedOff = plot('x^2', { xMin: 0, xMax: 6, yMin: 0, yMax: 12, axisNumericIndicators: false });
  assert.ok(hasInd(forcedOff).every((x) => !x), 'axisNumericIndicators: false takes them off every graph');
  assert.ok(forcedOff.r.notes.some((n) => /numeric indicator/i.test(n)), 'and says so in a note (6.6.2.1)');
});

test('6.6.2.3 the origin label (0) is below the x-axis and to the left of the y-axis', () => {
  const g = plot('x^2 - 4', BASE);
  const [o] = g.role('origin');
  assert.ok(o, 'the origin is labelled');
  assert.equal(o.print, '0');
  assert.ok(o.box.y >= g.oy, 'below the x-axis');
  assert.ok(o.box.r <= g.ox - MM.labelGap + 0.06, 'left of the y-axis, 3 mm clear');
  const nothing = plot('x^2 - 4', { ...BASE, showNumbers: false });
  assert.equal(nothing.role('origin').length, 0, 'no numbers on the axes: no origin label');
});

test('6.6.1.1 / 3.4.3.9 grid lines are no closer than 1 cm and are the least distinct lines; 6.6.2.2 axes stronger, plotted lines strongest', () => {
  for (const o of [BASE, { xMin: -20, xMax: 20, yMin: -20, yMax: 20 }, { xMin: -0.5, xMax: 0.5, yMin: -1, yMax: 1 }]) {
    const g = plot('x^2 - 4', { ...o, showGrid: true });
    const vx = [...new Set([...g.doc.querySelectorAll('g.tactile-grid line.grid-x')].map((l) => num(l, 'x1')))].sort((a, b) => a - b);
    const hy = [...new Set([...g.doc.querySelectorAll('g.tactile-grid line.grid-y')].map((l) => num(l, 'y1')))].sort((a, b) => a - b);
    assert.ok(vx.length >= 2 && hy.length >= 2, 'grid lines exist');
    for (const v of [vx, hy]) for (let i = 1; i < v.length; i++) assert.ok(v[i] - v[i - 1] >= MM.gridMin - 0.06, `grid lines ${(v[i] - v[i - 1]).toFixed(2)} mm apart (>= 10)`);
    const grid = g.doc.querySelector('g.tactile-grid line'), axis = g.doc.querySelector('line.axis-x'), curve = g.doc.querySelector('g.tactile-curves path');
    assert.ok(num(grid, 'stroke-width') < num(axis, 'stroke-width') && num(axis, 'stroke-width') < num(curve, 'stroke-width'), 'grid < axis < plotted line');
    assert.ok(grid.getAttribute('stroke-dasharray'), 'the grid is the lightest line: dashed');
  }
});

test('6.6.2.2 arrowheads lie outside the grid; the plotted line stays inside it', () => {
  const g = plot('x^2 - 4', BASE);
  const ax = g.doc.querySelector('polygon.arrow-x').getAttribute('points').trim().split(/\s+/).map((p) => p.split(',').map(Number));
  const ay = g.doc.querySelector('polygon.arrow-y').getAttribute('points').trim().split(/\s+/).map((p) => p.split(',').map(Number));
  assert.ok(Math.min(...ax.map((p) => p[0])) >= g.box.r - 0.01, 'x arrowhead right of the grid');
  assert.ok(Math.max(...ay.map((p) => p[1])) <= g.box.t + 0.01, 'y arrowhead above the grid');
  for (const [x, y] of curvePoints(g.doc)) assert.ok(x >= g.box.l - 0.06 && x <= g.box.r + 0.06 && y >= g.box.t - 0.06 && y <= g.box.b + 0.06, `curve point ${x},${y} is inside the grid`);
});

test('3.4.3.12 / 3.4.3.13 no label plate cuts the plotted curve, and every label dot is 3 mm from it', () => {
  for (const [expr, o] of [['x^2 - 4', BASE], ['x^2 - 4', {}], ['x^3 - 3x', {}], ['\\sin(x)', {}], ['2x + 1', BASE], ['x^2 - 4, 2x + 1', BASE]]) {
    const g = plot(expr, { ...o, showGrid: true });
    const pts = curvePoints(g.doc);
    assert.ok(pts.length > 50);
    for (const lb of g.labels) {
      for (const r of lb.rects) {
        const [rx, ry, rw, rh] = [num(r, 'x'), num(r, 'y'), num(r, 'width'), num(r, 'height')];
        assert.ok(!pts.some(([x, y]) => x > rx && x < rx + rw && y > ry && y < ry + rh), `${expr}: the plate of label ${lb.role} "${lb.print}" cuts the curve`);
      }
      if (/^(num|origin)/.test(lb.role)) assert.ok(pts.every((p) => dist(p, lb.box) >= MM.labelGap - 0.3), `${expr}: label ${lb.role} "${lb.print}" is within 3 mm of the curve`);
    }
    assert.ok(g.role('num-x').length + g.role('num-y').length >= 4, `${expr}: labels are not all dropped`);
  }
});

test('6.6.4.3 the key to the line textures is a group before the graph (above the plot), with its data for the BRF; no lead lines (6.6.1.3)', () => {
  const g = plot('x^2 - 4, 2x + 1', BASE);
  const key = g.doc.querySelector('g.tactile-key');
  assert.ok(key, 'two curves: there is a key');
  const keyYs = [...key.querySelectorAll('line')].flatMap((l) => [num(l, 'y1'), num(l, 'y2')]);
  assert.ok(keyYs.length >= 4 && Math.max(...keyYs) < g.box.t - MM.labelGap, 'every key sample is above the top of the graph, which does not overlap it');
  for (const lb of key.querySelectorAll('g.tactile-braille-label')) assert.ok(label(lb).box.b < g.box.t, 'and so is every key text');
  const data = JSON.parse(g.doc.documentElement.getAttribute('data-key'));
  assert.equal(data.length, 2);
  assert.deepEqual(data.map((e) => e.kind), ['line', 'line']);
  assert.ok(data.every((e) => /^[⠁-⣿⠀]+$/.test(e.sample) && /^y = /.test(e.text)), 'braille sample and "y = ..." text');
  assert.notEqual(data[0].sample, data[1].sample, 'the two line styles have different samples');
  assert.equal(g.doc.querySelectorAll('.tactile-lead-line-group, .lead-line').length, 0, 'no lead lines to plotted lines');
  const one = plot('x^2 - 4', BASE);
  assert.equal(one.doc.querySelector('g.tactile-key'), null, 'one curve: no key');
  assert.equal(one.doc.documentElement.getAttribute('data-key'), null);
});

test('the key reaches the BRF: the formatter lays out the graph\'s own key (6.6.4.3, 5.8.4)', async () => {
  const { formatBlock } = await import('../format/document.mjs');
  const up = (s) => String(s || '').toUpperCase();
  const g = plot('x^2 - 4, 2x + 1', BASE);
  const out = formatBlock({ type: 'graphic', svg: g.r.svg, title: g.r.title, alt: g.r.title }, { mode: 'bana', standard: 'bana', width: 38, depth: 25, translate: up, suppressHeader: true }, false);
  const text = out.map((l) => (typeof l === 'string' ? l : l.s));
  const keyAt = text.findIndex((l) => /KEY:/.test(l));
  assert.ok(keyAt >= 0, `a Key: line: ${JSON.stringify(text)}`);
  assert.ok(text.slice(keyAt).some((l) => /Y = X/.test(l)), 'with an entry per curve');
});

test('R26 the Monarch graph is 96 x 40 pins (480 bytes), not 64', async () => {
  const r = plotTactileFunction('x^2 - 4', { targetDevice: 'monarch' });
  const out = await transpileTactileSvgForDevice(r.svg, { targetDevice: 'monarch' });
  assert.equal(out.matrix.length, 480, 'transpiled for the Monarch: 48 x 10 bytes');
  assert.match(out.svg, /data-monarch-matrix="[0-9a-f]{960}"/, 'carried as the Monarch matrix');
  assert.ok(!/data-dotpad-matrix="[0-9a-f]{600}"[^>]*data-dotpad-matrix/.test(out.svg));
  const dp = await transpileTactileSvgForDevice(plotTactileFunction('x^2 - 4', { targetDevice: 'dotpad' }).svg, { targetDevice: 'dotpad' });
  assert.equal(dp.matrix.length, 300, 'DotPad stays 60 x 40');
});

test('R26 the preview of a graph on the Monarch uses the plotter\'s own 96 x 40 pins (axes and all), as the emulator does', async () => {
  const { precomputedPinGrid } = await import('../format/tactile-svg.mjs');
  const r = plotTactileFunction('x^2 - 4', { targetDevice: 'monarch' });
  const grid = precomputedPinGrid(r.svg, 'monarch');
  assert.equal(grid.length, 40); assert.equal(grid[0].length, 96);
  const rows = grid.map((row) => row.reduce((a, b) => a + b, 0));
  assert.ok(Math.max(...rows) > 60, 'a row of raised pins is the whole x-axis, nearly the width of the display');
  const cols = Array.from({ length: 96 }, (_, c) => grid.reduce((a, row) => a + row[c], 0));
  assert.ok(Math.max(...cols) > 28, 'and a column of them is the y-axis');
  assert.equal(precomputedPinGrid(r.svg, 'dotpad').length, 40);
  assert.equal(precomputedPinGrid('<svg xmlns="http://www.w3.org/2000/svg"/>', 'monarch'), null);
});

test('R26 the Graph dialog accepts the most ordinary lines: "2x + 1", "y = 2x + 1", "3x" are functions of x (the old check missed an x after a digit)', async () => {
  const { isPlottableEquation } = await import('../format/math-plotter.mjs');
  for (const s of ['2x + 1', 'y = 2x + 1', '3x', 'x^2 - 4', '\\sin(x)', '\\frac{1}{2}x + 3']) assert.equal(isPlottableEquation(s), true, s);
  for (const s of ['5', 'hello there', '']) assert.equal(isPlottableEquation(s), false, s);
});

// R26a: 6.6.1.1 / 3.4.3.9 "squares of a grid no smaller than 1 cm", "some grid lines may be omitted": when the axes sit on the edge of the grid (no negative
// side, so the axis is not at a round tick value) a grid line, tick and number that would stand within 1 cm of an axis are left out, not crowded against it.
test('6.6.1.1 / 3.4.3.9 no grid line, tick or number within 1 cm of an axis, also when the axes lie on the grid edge (R26a)', () => {
  for (const o of [{ xMin: 1.9, xMax: 11.9, yMin: 1.9, yMax: 11.9 }, { xMin: 5.1, xMax: 25.1, yMin: 0, yMax: 20 }, { xMin: -0.1, xMax: 19.9, yMin: -3, yMax: 7 }, { xMin: 0.04, xMax: 10.04, yMin: 0.04, yMax: 10.04 }]) {
    const g = plot('x', { ...o, showGrid: true });
    const gx = [...g.doc.querySelectorAll('g.tactile-grid line.grid-x')].map((l) => num(l, 'x1'));
    const gy = [...g.doc.querySelectorAll('g.tactile-grid line.grid-y')].map((l) => num(l, 'y1'));
    const tx = [...g.doc.querySelectorAll('line.tick-x')].map((l) => num(l, 'x1'));
    const ty = [...g.doc.querySelectorAll('line.tick-y')].map((l) => num(l, 'y1'));
    for (const x of [...gx, ...tx]) assert.ok(Math.abs(x - g.ox) >= MM.gridMin - 0.06, `${JSON.stringify(o)}: a vertical grid line/tick ${Math.abs(x - g.ox).toFixed(2)} mm from the y-axis`);
    for (const y of [...gy, ...ty]) assert.ok(Math.abs(y - g.oy) >= MM.gridMin - 0.06, `${JSON.stringify(o)}: a horizontal grid line/tick ${Math.abs(y - g.oy).toFixed(2)} mm from the x-axis`);
  }
});
