// R25 (coordinator's review, 13 Nov 2026): a braille label's plates (white halos) and dots use one cell pitch (MM.cell) and dot spacing (MM.dot); every
// dot is inside its own cell's plate, and no plate is drawn after a dot (a neighbour's plate must never cover a dot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { MM } from '../format/tactile-rules.mjs';

const parse = (markup) => new JSDOM(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, { contentType: 'image/svg+xml' }).window.document;

test('label plates and dots: one cell pitch and dot spacing, every dot in its own plate, plates before dots', async () => {
  const dom = new JSDOM('');
  globalThis.DOMParser = dom.window.DOMParser; globalThis.XMLSerializer = dom.window.XMLSerializer;
  try {
    const { plotTactileFunction } = await import('../format/math-plotter.mjs');
    const { createLeadLineSvg } = await import('../format/tactile-svg.mjs');
    const plot = plotTactileFunction('x^2-4', { targetDevice: 'swell' });
    const groups = [...parse(plot.svg.replace(/<\/?svg[^>]*>/g, '')).querySelectorAll('g.tactile-braille-label')];
    const lead = createLeadLineSvg(30, 40, 60, 20, 'Vertex', { translator: () => '⠠⠧⠑⠗⠞⠑⠭', unitsPerMm: 1 });
    groups.push(parse(lead).querySelector('g.tactile-lead-line-group'));
    assert.ok(groups.length >= 5, 'the plot has braille labels');
    let multi = 0;
    for (const g of groups) {
      const kids = [...g.children];
      const rects = kids.filter((k) => k.tagName === 'rect'), dots = kids.filter((k) => k.tagName === 'circle').filter((c) => c.getAttribute('r') !== null);
      const labelDots = g.classList.contains('tactile-lead-line-group') ? dots.slice(1) : dots;   // the lead line's first circle is its pointer
      const firstDot = kids.findIndex((k) => k.tagName === 'circle');
      const lastRect = kids.map((k) => k.tagName).lastIndexOf('rect');
      assert.ok(firstDot === -1 || lastRect < firstDot || g.classList.contains('tactile-lead-line-group'), 'no plate is drawn after a dot');
      if (g.classList.contains('tactile-lead-line-group')) assert.ok(kids.filter((k) => k.tagName === 'rect').length >= 1 && kids.map((k) => k.tagName).lastIndexOf('rect') < kids.map((k) => k.tagName).indexOf('circle', 2), 'lead line: plates before the label dots');
      if (rects.length > 1) multi++;
      for (let i = 1; i < rects.length; i++) assert.ok(Math.abs((+rects[i].getAttribute('x') - +rects[i - 1].getAttribute('x')) - MM.cell) < 0.15, 'plates are one cell pitch apart');
      for (const d of labelDots) {
        const cx = +d.getAttribute('cx'), cy = +d.getAttribute('cy');
        // the dot's cell: the plate whose cell (plate left edge + margin) starts at or before the dot, nearest to it
        const cellStarts = rects.map((r) => ({ r, start: +r.getAttribute('x') + (+r.getAttribute('width') - (MM.dot + 2 * MM.dotR)) / 2 }));
        const own = cellStarts.filter((c) => c.start <= cx + 0.1).pop();
        assert.ok(own, 'a dot has a cell');
        const col = (cx - own.start - MM.dotR) / MM.dot;
        assert.ok(Math.abs(col) < 0.1 || Math.abs(col - 1) < 0.1, `dot column is one of the cell's two columns at MM.dot spacing (got ${col.toFixed(2)})`);
        assert.ok(cx - MM.dotR >= +own.r.getAttribute('x') - 0.1 && cx + MM.dotR <= +own.r.getAttribute('x') + +own.r.getAttribute('width') + 0.1, 'dot inside its own plate (x)');
        assert.ok(cy - MM.dotR >= +own.r.getAttribute('y') - 0.1 && cy + MM.dotR <= +own.r.getAttribute('y') + +own.r.getAttribute('height') + 0.1, 'dot inside its own plate (y)');
      }
    }
    assert.ok(multi >= 1, 'at least one label has several cells');
  } finally { delete globalThis.DOMParser; delete globalThis.XMLSerializer; }
});
