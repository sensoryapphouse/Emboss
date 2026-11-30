// R25 / R28 / R29 (fable-review-11nov.md): one set of tactile rules in millimetres, each with its BANA 2022-edition section; the drawing
// tool's checks follow the document's own page and standard. Source: BANA "Guidelines and Standards for Tactile Graphics", 2022 edition
// (references/bana-tactile-graphics/tg-2022.txt). Comparison with the 2010 web edition: docs/tactile-graphics-2022-check.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MM, LIMITS, SECTIONS, EDITION, graphicLimits } from '../format/tactile-rules.mjs';
import * as drawConst from '../web/tactile-draw/constants.mjs';
import { TactileDoc, makeShape } from '../web/tactile-draw/model.mjs';
import { checkDrawing, LINE_STYLES } from '../web/tactile-draw/tactile.mjs';
import { plotTactileFunction } from '../format/math-plotter.mjs';
import { MM_PER_CELL, MM_PER_LINE } from '../format/devices.mjs';

test('R25: the drawing tool re-exports the one rules module; devices.mjs uses its cell and line sizes', () => {
  assert.equal(drawConst.MM, MM);
  assert.equal(drawConst.LIMITS, LIMITS);
  assert.equal(MM_PER_CELL, MM.cell);
  assert.equal(MM_PER_LINE, MM.line);
});

test('R29: values and 2022 section numbers', () => {
  assert.match(EDITION, /2022/);
  const v = [['textures', LIMITS.textures, 5, '3.2.2'], ['minLine', MM.minLine, 12.7, '3.4.3.2'], ['minSymbol', MM.minSymbol, 6.35, '3.4.3.11'],
    ['labelGap', MM.labelGap, 3, '3.4.3.12'], ['labelGapMax', MM.labelGapMax, 6, '3.4.3.12'], ['haloGap', MM.haloGap, 3, '3.4.3.13'],
    ['keyAreaW', MM.keyAreaW, 25.4, '3.4.3.14'], ['keyAreaH', MM.keyAreaH, 12.7, '3.4.3.14'], ['keyLine', MM.keyLine, 25.4, '5.9.2'],
    ['tick', MM.tick, 6.35, '3.4.3.4'], ['gridMin', MM.gridMin, 10, '3.4.3.9'], ['leadMin', MM.leadMin, 20, '3.4.3.5'], ['leadMax', MM.leadMax, 37.5, '3.4.3.5'],
    ['maxCells', MM.maxCells, 40, '3.4.2.1'], ['maxLines', MM.maxLines, 25, '3.4.2.2']];
  for (const [k, got, want, sec] of v) { assert.equal(got, want, k); assert.equal(SECTIONS[k], sec, `${k} section`); }
  assert.equal(SECTIONS.labelPlacement, '5.10.5');   // 2022 5.10.5 says 6 mm (2010's 5.10.5 said 1.25 cm by mistake)
});

test('R25: dashes come from the one module; the plotter draws in millimetres', () => {
  assert.equal(LINE_STYLES.find((l) => l.id === 'dashed').dash, `${MM.dash} ${MM.dashGap}`);
  assert.ok(MM.dash >= MM.dashMin && MM.dash <= MM.dashMax && MM.dashGap === MM.dash / 2);
  const r = plotTactileFunction('x^2, x', { targetDevice: 'index' });
  const m = r.svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  assert.ok(m, 'viewBox present');
  assert.ok(Number(m[1]) <= MM.maxCells * MM.cell, 'plot is no wider than 40 cells');
  assert.match(r.svg, /data-units="mm"/);
  assert.ok(r.svg.includes(`stroke-dasharray="${MM.dash} ${MM.dashGap}"`), 'a dashed curve uses the shared dash');
});

test('R28: limits for BANA 38x25, UKAAF 38x27 and a custom page', () => {
  const b = graphicLimits({ standard: 'bana', cells: 38, lines: 25 });
  assert.equal(b.maxCells, 38); assert.equal(b.maxLines, 25);
  assert.match(b.rule, /BANA 3\.4\.2/);
  const u = graphicLimits({ standard: 'ukaaf', cells: 38, lines: 27 });
  assert.equal(u.maxCells, 38); assert.equal(u.maxLines, 27);
  assert.match(u.note, /UKAAF has no/i); assert.match(u.note, /BANA/);
  const c = graphicLimits({ standard: 'bana', cells: 30, lines: 20 });
  assert.equal(c.maxCells, 30); assert.equal(c.maxLines, 20);
  const big = graphicLimits({ standard: 'bana', cells: 42, lines: 26 });
  assert.equal(big.maxCells, 40); assert.equal(big.maxLines, 25);
  assert.equal(big.tooBig, true); assert.equal(b.tooBig, false); assert.equal(u.tooBig, false);
});

test('R28: lines for page number, running head, title, note and key are taken off', () => {
  const none = graphicLimits({ standard: 'bana', cells: 38, lines: 25 });
  assert.equal(none.reserved, 2); assert.equal(none.drawingLines, 23);
  const full = graphicLimits({ standard: 'bana', cells: 38, lines: 25, title: true, noteLines: 2, keyLines: 4 });
  assert.equal(full.reserved, 2 + 1 + 2 + 4); assert.equal(full.drawingLines, 25 - 9);
});

test('R28: checkDrawing follows the document page and standard', () => {
  const w = checkDrawing(new TactileDoc({ cells: 38, lines: 27 }), { standard: 'ukaaf' });
  assert.ok(!w.some((x) => x.code === 'page-too-big'), 'a UKAAF 38x27 page is not "too big"');
  const big = checkDrawing(new TactileDoc({ cells: 42, lines: 26 }), { standard: 'bana' }).find((x) => x.code === 'page-too-big');
  assert.ok(big && /BANA 3\.4\.2/.test(big.rule) && /40 cells/.test(big.message));
  const d = new TactileDoc({ cells: 38, lines: 25 });
  d.shapes.push(Object.assign(makeShape('rect', { x: 0, y: 0, width: 20, height: 240 }), { id: 'r1' }));   // 24 lines tall
  const t = checkDrawing(d, { standard: 'bana', title: true, noteLines: 1 }).find((x) => x.code === 'no-room-for-text');
  assert.ok(t && /BANA 3\.4\.2\.2/.test(t.rule), 'a drawing running into the lines kept for running head, page number, title and note is reported');
  const ok = new TactileDoc({ cells: 38, lines: 25 });
  ok.shapes.push(Object.assign(makeShape('rect', { x: 0, y: 0, width: 20, height: 100 }), { id: 'r2' }));
  assert.ok(!checkDrawing(ok, { standard: 'bana' }).some((x) => x.code === 'no-room-for-text'));
});
