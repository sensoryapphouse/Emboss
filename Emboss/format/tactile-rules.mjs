// The one set of tactile-graphics rules (R25, R29; fable-review-11nov.md). All lengths are millimetres on the embossed page. Both the drawing tool
// (web/tactile-draw/constants.mjs re-exports this) and the older engine (format/tactile-svg.mjs, format/math-plotter.mjs) import it.
// Authority: BANA "Guidelines and Standards for Tactile Graphics", 2022 edition (references/bana-tactile-graphics/tg-2022.txt; text extracted from
// the PDF). Every value was re-read against it on 13 Nov 2026; the comparison with the 2010 web edition is Emboss/docs/tactile-graphics-2022-check.md.
// SECTIONS gives the 2022 section number of each value. UKAAF has published no tactile graphics guidance (its B004 does not cover it), so for UKAAF
// documents these are BANA's figures and are described that way.
export const EDITION = 'BANA Guidelines and Standards for Tactile Graphics, 2022 edition';

export const MM = {
  dot: 2.5,            // distance between dots in a cell: the snap grid (a convention; BANA 3.4.1 gives no cell figures)
  cell: 6.2,           // width of one braille cell, cell to cell (convention)
  line: 10,            // height of one braille line (convention)
  labelH: 5,           // height of a one-line braille label: three dot rows 2.5 mm apart
  inch: 25.4,
  minArea: 6.35 * 6.35,      // 3.4.3.1: "Minimum size 1/4 square inch (6 square millimeters)". The two figures disagree (1/4 sq in is 161 mm2, 6 mm2 is far
  minAreaSide: 6.35,         // smaller; unchanged in 2022); the smaller reading is used: an area at least 1/4 inch (6.35 mm) square, so no false alarms.
  minLine: 12.7,       // 3.4.3.2: a primary line is at least 1/2 inch (1.25 cm) long
  minSymbol: 6.35,     // 3.4.3.11: a point symbol is at least 1/4 inch (6 mm) across
  labelGap: 3,         // 3.4.3.12: a label sits at least 1/8 inch (3 mm) from other components ...
  labelGapMax: 6,      // ... and at most 1/4 inch (6 mm) away (5.10.5 says the same in 2022; the 2010 edition's 5.10.5 said 1.25 cm by mistake)
  haloGap: 3,          // 3.4.3.13: a label inside an area texture has 1/8 inch (3 mm) of blank space on all sides
  dashMin: 6.35, dashMax: 9.5,   // 3.4.3.3: each dash 1/4 to 3/8 inch (6 mm to 1 cm), gaps about half the dash
  dash: 8, dashGap: 4,           // the dash and gap Emboss draws (inside 3.4.3.3's range; gap half the dash)
  arrowLen: 5, arrowHalf: 1.5,    // an axis arrowhead 5 mm long and 3 mm across (Emboss's design; 6.6.2.2 only says it lies outside the grid)
  tick: 6.35,          // 3.4.3.4 / 6.6.2.2: a tick mark crosses the axis 1/4 inch (6 mm) on each side
  gridMin: 10,         // 3.4.3.9: grid lines no closer than 3/8 inch (1 cm) - the 2022 text gives 1 cm
  leadMin: 20, leadMax: 37.5,    // 3.4.3.5: lead lines preferably 3/4 inch (2 cm) to 1-1/2 inches (3.75 cm)
  leadGap: 3,          // 3.4.3.6: a lead line ends at least 1/8 inch (3 mm) from the label
  keyAreaW: 25.4, keyAreaH: 12.7, // 3.4.3.14 / 5.9.1: an area sample in the key is 1 inch wide, 1/2 inch high
  keyLine: 25.4,       // 5.9.2: a line sample in the key is 1 inch long
  maxCells: 40, maxLines: 25,    // 3.4.2.1 / 3.4.2.2: at most 40 cells wide and 25 lines long (on 11.5 by 11 inch paper)
  bindingMargin: 25,   // NOT a BANA or UKAAF figure: a 25 mm binding clearance from Round Table (ANZ) guidance, used for the swell-paper preview
  // The older engine's own styling, in millimetres: conventions of Emboss, not BANA rules.
  axisStroke: 1, plotStroke: 1.4, tickStroke: 1, gridStroke: 0.4, poiR: 1.8, poiStroke: 1,
  outlineStroke: 1,    // the line width given to dark outlines of a picture brought into the tactile engine (the drawing tool's 'solid' is 1 mm too)
  leadStroke: 0.5,     // a lead line is "the least significant line" (3.4.3.5): thinner than a primary line
  dotR: 0.75,          // radius of one embossed braille dot drawn in a label
};

// The pin-grid equivalents (cleanup batch item 2, fable-review-11nov.md): a display's pin grid (DotPad, Monarch) is drawn in pins, so the millimetre rules above
// are turned into whole pins here, once, at the pin pitch of the snap grid (MM.dot; the real pitch of a display is its maker's, see devices.mjs). The
// display plot (math-plotter.mjs plotFunctionToPinGrid) reads these and has no figures of its own for spacing and lengths.
export const PIN = {
  pitch: MM.dot,
  tickSpacing: Math.ceil(MM.gridMin / MM.dot),               // 3.4.3.9: ticks / grid lines no closer than 1 cm = 4 pins
  tickReach: Math.round(MM.tick / MM.dot),                   // 3.4.3.4, 6.6.2.2: a tick crosses the axis 6.35 mm each side = 3 pins (2.5 rounded)
  labelClear: Math.max(1, Math.round(MM.labelGap / MM.dot)), // 3.4.3.12: a label sits 3 mm clear of other components = 1 blank pin all round
};

// An SVG with no units is read as CSS pixels, 96 to the inch: the one factor for pictures that do not say their size in millimetres.
export const PX_PER_MM = 96 / 25.4;
/** User units per millimetre of an SVG's text: 1 for the drawing tool's and the plotter's (data-units="mm" or a width in mm), else from its width, else CSS pixels. */
export function unitsPerMm(svg) {
  const s = String(svg || '');
  if (/data-units=["']mm["']/.test(s)) return 1;
  const w = s.match(/<svg[^>]*\swidth=["']\s*([\d.]+)\s*(mm|cm|in|px)?\s*["']/i);
  const vb = s.match(/viewBox=["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+[\d.]+/);
  if (w) {
    const n = parseFloat(w[1]), u = (w[2] || 'px').toLowerCase();
    const mm = u === 'mm' ? n : u === 'cm' ? n * 10 : u === 'in' ? n * 25.4 : n / PX_PER_MM;
    if (vb && mm > 0) return parseFloat(vb[1]) / mm;
    if (u === 'mm') return 1;
    if (u === 'cm') return 0.1;
    if (u === 'in') return 1 / 25.4;
  }
  return PX_PER_MM;
}
export const LIMITS = { textures: 5, lines: 5, symbols: 5 };   // 3.2.2: no more than five of each in one graphic
export const LINE_DASHES = { dashed: `${MM.dash} ${MM.dashGap}`, dotted: '1 3', 'dash-dot': `${MM.dash} 3 1 3` };

export const SECTIONS = {
  textures: '3.2.2', lines: '3.2.2', symbols: '3.2.2',
  maxCells: '3.4.2.1', maxLines: '3.4.2.2', reservedLines: '3.4.2.2',
  minArea: '3.4.3.1', minAreaSide: '3.4.3.1', minLine: '3.4.3.2', dashMin: '3.4.3.3', dashMax: '3.4.3.3',
  tick: '3.4.3.4', arrowLen: '6.6.2.2', arrowHalf: '6.6.2.2', leadMin: '3.4.3.5', leadMax: '3.4.3.5', leadGap: '3.4.3.6', gridMin: '3.4.3.9',
  labelPlacement: '5.10.5', minSymbol: '3.4.3.11', labelGap: '3.4.3.12', labelGapMax: '3.4.3.12', haloGap: '3.4.3.13',
  keyAreaW: '3.4.3.14', keyAreaH: '3.4.3.14', keyLine: '5.9.2',
};

/** Lines a key takes: a texture sample is two braille lines (5.9.1.2), a line or point sample one. */
export const KEY_LINES = { texture: 2, line: 1, symbol: 1 };

/**
 * The size a tactile graphic may be on a document's page (R28). BANA's maximum (40 cells by 25 lines, 3.4.2) is for BANA's 11.5 by 11 inch paper;
 * for a BANA document it caps the page. UKAAF has no such rule, so for UKAAF (and any other standard) the page itself is the limit and the
 * note says so. The running head and page number (one line each), the title (1), the transcriber's note and the key take lines off the page (3.4.2.2).
 * `{standard, cells, lines, title, noteLines, keyLines}` -> `{maxCells, maxLines, tooBig, reserved, drawingLines, rule, note}`.
 */
export function graphicLimits({ standard = 'bana', cells, lines, title = false, noteLines = 0, keyLines = 0 }) {
  const bana = standard === 'bana';
  const maxCells = bana ? Math.min(cells, MM.maxCells) : cells;
  const maxLines = bana ? Math.min(lines, MM.maxLines) : lines;
  const reserved = 2 + (title ? 1 : 0) + noteLines + keyLines;
  return {
    maxCells, maxLines, reserved, drawingLines: Math.max(0, maxLines - reserved),
    tooBig: bana ? (cells > MM.maxCells || lines > MM.maxLines) : false,
    rule: bana ? `BANA 3.4.2.1 and 3.4.2.2 (${EDITION})` : 'The page of this document',
    ruleLines: 'BANA 3.4.2.2',
    note: bana ? '' : 'UKAAF has no guidance on the size of a tactile graphic, so the document\'s own page is the limit; BANA\'s figures (40 cells by 25 lines, including running head, page number, title, note and key) are used for the lines the heading and key need.',
  };
}
