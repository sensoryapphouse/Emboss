// Printed graphic pages for swell (microcapsule) paper (R23 stage 1, fable-review-11nov.md; Paul's decision D-R6, 11 Nov 2026).
//
// A document made for "Paper, with the graphics on swell paper" leaves one numbered braille page in the BRF for each tactile graphic
// (formatter option graphicPages: 'separate', format/document.mjs; BANA Tactile Graphics 2022, 5.12.1). This module makes the sheet that is put
// into that place: one page per graphic, at true size in millimetres, black on white only (swell paper raises black), with
//   * the running head on the first line, when the document has one (BANA 5.11.1, 5.11.2: centred, at least three blank cells either side),
//   * the braille page number: BANA - the last line, right (the BRF's own page number is bottom right); UKAAF - the first line, right (B004),
//   * the graphic's title as a centred heading (5.3.1, 5.3.5: running head, blank line, centred heading, blank line, the graphic),
//   * the drawing, at the size it was drawn when it fits the area left, otherwise scaled down to fit it (never enlarged),
//     with the braille labels of the drawing tool drawn as dots at true cell size (6.2 mm cells, 2.5 mm between dots; MM in tactile-rules.mjs).
// A graphic from the tactile library (R27; Paul, 14 Nov 2026) is printed as its maker authored it: the drawing made for the paper in use (the
// swell, Index or ViewPlus drawing of that meaning; the caller hands the last two in as `printSvg`), with no recolouring and no texture or label
// conversion. One of the library's 22 paper exceptions (too detailed for one page; data-paper-auto-fit="false") is NEVER scaled down: it keeps
// its original size and its page becomes a sheet large enough to hold it, a whole number of cells and lines, with the same running head, number
// and title. The print window gives that page its own page size and says in words that it was not reduced.
// The braille on the page (running head, number, title, and any braille text label of the drawing) is drawn as dots, not typed in a font: a font
// sets its own dot spacing and, if it does not load, shows boxes, and the one braille font the app ships (APH Braille Shadows) draws the unraised
// dots as well, which swell paper would raise. Dots are positioned from the same constants the drawing tool uses.
//
// Pure and Node-testable (tests/swell_graphic_pages.test.mjs): nothing here touches window or document. The editor (web/editor/editor.mjs) is the only
// caller that opens a window and prints.
//
// Sheet size: the braille grid of the document's page (cells x MM.cell wide, lines x MM.line high - Settings > This document, or one of the page-size
// presets) with a margin of SHEET_MARGIN_MM all round, so the grid sits in the middle of the sheet as it does on braille paper and no printer has to
// print to the edge. 40 x 25 gives 268 x 270 mm, which fits US braille paper (11 x 11.5 in = 279 x 292 mm); the UK A4 presets fit A4.
import { MM, unitsPerMm } from './tactile-rules.mjs';
import { applyGraphicOptions, readGraphicOptions } from './tactile-svg.mjs';
import { graphicsTargetOf } from './devices.mjs';
import { isLibraryGraphic, paperProfileOf, svgRootAttr, PAPER_PROFILES } from './tactile-library.mjs';

export const SHEET_MARGIN_MM = 10;   // Emboss's choice, not a BANA or UKAAF figure: printers cannot print to the edge of the sheet

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => String(+Number(n).toFixed(3));

/** The sheet for a braille page of `cells` x `lines`: the grid, the margin, and the whole sheet, all in millimetres. */
export function sheetSize({ cells, lines, marginMm = SHEET_MARGIN_MM } = {}) {
  const c = Math.max(1, Math.round(Number(cells) || 40)), l = Math.max(1, Math.round(Number(lines) || 25));
  const gridWidthMm = +(c * MM.cell).toFixed(3), gridHeightMm = +(l * MM.line).toFixed(3);
  return { cells: c, lines: l, marginMm, gridWidthMm, gridHeightMm, widthMm: +(gridWidthMm + 2 * marginMm).toFixed(3), heightMm: +(gridHeightMm + 2 * marginMm).toFixed(3) };
}

// ---- braille as dots ----
const DIGIT_CELLS = ['⠚', '⠁', '⠃', '⠉', '⠙', '⠑', '⠋', '⠛', '⠓', '⠊'];
/** A braille page number as Unicode braille: the number sign and the digits in the upper cells. */
export function brailleNumberCells(n) {
  const digits = String(Math.max(0, Math.round(Number(n) || 0)));
  return '⠼' + Array.from(digits, (d) => DIGIT_CELLS[+d]).join('');
}
const isBrailleChar = (ch) => { const c = ch.codePointAt(0); return c >= 0x2800 && c <= 0x28ff; };
const DOT_POS = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]];   // dots 1-3 down the left, 4-6 down the right
/** The dot centres of a braille string, in the units given by `unit` (user units per mm): the first cell's top-left corner is (x, y). */
export function dotCentres(braille, x, y, unit = 1) {
  const out = [];
  Array.from(braille || '').forEach((ch, i) => {
    if (!isBrailleChar(ch)) return;
    const mask = ch.codePointAt(0) - 0x2800;
    const x0 = x + i * MM.cell * unit + ((MM.cell - MM.dot) / 2) * unit;
    DOT_POS.forEach(([col, row], b) => { if (mask & (1 << b)) out.push({ x: x0 + col * MM.dot * unit, y: y + row * MM.dot * unit }); });
  });
  return out;
}
const circles = (pts, r) => pts.map((p) => `<circle cx="${num(p.x)}" cy="${num(p.y)}" r="${num(r)}" fill="#000000"/>`).join('');

// ---- black on white only ----
const NAMED = { black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255], yellow: [255, 255, 0], orange: [255, 165, 0], purple: [128, 0, 128],
  gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192], lightgray: [211, 211, 211], lightgrey: [211, 211, 211], darkgray: [169, 169, 169], darkgrey: [169, 169, 169],
  gainsboro: [220, 220, 220], whitesmoke: [245, 245, 245], navy: [0, 0, 128], brown: [165, 42, 42], pink: [255, 192, 203], cyan: [0, 255, 255], magenta: [255, 0, 255] };
function rgbOf(v) {
  let m = v.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = Array.from(h, (c) => c + c).join('');
    if (h.length >= 6) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    return null;
  }
  m = v.match(/^rgba?\(\s*([\d.]+)(%?)\s*[, ]\s*([\d.]+)(%?)\s*[, ]\s*([\d.]+)(%?)/i);
  if (m) return [m[1], m[3], m[5]].map((x, i) => Math.min(255, (m[2 * i + 2] ? parseFloat(x) * 2.55 : parseFloat(x))));
  return NAMED[v.toLowerCase()] || null;
}
/** One colour value to black or white (a pattern reference, "none" and "transparent" are kept; anything unreadable is black). */
function blackOrWhite(value) {
  const v = String(value).trim();
  if (/^(none|transparent|inherit|currentcolor)$/i.test(v) || /^url\(/i.test(v)) return v;
  const rgb = rgbOf(v);
  if (!rgb) return '#000000';
  return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 < 0.5 ? '#000000' : '#ffffff';
}
const COLOUR_PROPS = 'fill|stroke|stop-color|flood-color|lighting-color|color';
const OPACITY_PROPS = 'opacity|fill-opacity|stroke-opacity|stop-opacity|flood-opacity';
/** One colour value to the grey of the same lightness (R23 stage 2: a ViewPlus/APH driver turns shade into dot height, so shades are kept; a colour is its luminance). */
function toGrey(value) {
  const v = String(value).trim();
  if (/^(none|transparent|inherit|currentcolor)$/i.test(v) || /^url\(/i.test(v)) return v;
  const rgb = rgbOf(v);
  if (!rgb) return '#000000';
  const l = Math.round(0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]).toString(16).padStart(2, '0');
  return `#${l}${l}${l}`;
}
// `opts.opacity`: true = partial opacity becomes full (swell, Index); false = kept as drawn (a grey shade the driver can read).
const cssPairs = (css, fn, opacity) => {
  let out = css.replace(new RegExp(`\\b(${COLOUR_PROPS})\\s*:\\s*([^;"'}]+)`, 'g'), (m, p, v) => `${p}:${fn(v)}`);
  if (opacity) out = out.replace(new RegExp(`\\b(${OPACITY_PROPS})\\s*:\\s*[^;"'}]+`, 'g'), (m, p) => `${p}:1`);
  return out.replace(/\bfilter\s*:\s*[^;"'}]+/g, 'filter:none');
};
function recolour(svg, fn, opacity) {
  let out = String(svg || '');
  out = out.replace(new RegExp(`\\b(${COLOUR_PROPS})=("([^"]*)"|'([^']*)')`, 'g'), (m, p, q, a, b) => `${p}="${fn(a !== undefined ? a : b)}"`);
  if (opacity) out = out.replace(new RegExp(`\\b(${OPACITY_PROPS})=("[^"]*"|'[^']*')`, 'g'), (m, p) => `${p}="1"`);
  out = out.replace(/\sfilter=("[^"]*"|'[^']*')/g, '');
  out = out.replace(/\bstyle=("([^"]*)"|'([^']*)')/g, (m, q, a, b) => `style="${cssPairs(a !== undefined ? a : b, fn, opacity)}"`);
  out = out.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (m, o, css, c) => o + cssPairs(css.replace(/@import[^;]*;?/gi, ''), fn, opacity) + c);
  return out;
}
/**
 * Swell paper raises black and nothing else: every colour becomes black or white (by lightness), partial opacity becomes full, filters (shadows)
 * go. A fill that points at a pattern (a texture) is kept, so textures survive; the pattern's own marks are made black by the same rule.
 */
export function swellBlackWhite(svg) { return recolour(svg, blackOrWhite, true); }
/** ViewPlus / APH: every colour becomes its grey, shades and opacity are kept as drawn (the Tiger driver reads them as heights), filters (shadows) go. */
export function greyShades(svg) { return recolour(svg, toGrey, false); }

/** Nothing that runs or fetches: scripts, event handlers, javascript: links, foreign objects, pictures from the network. */
function sanitizeSvg(svg) {
  return String(svg || '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<script\b[^>]*\/>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/<image\b(?![^>]*\s(?:xlink:)?href\s*=\s*["']data:)[^>]*>(?:[\s\S]*?<\/image\s*>)?/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(\s(?:xlink:)?href\s*=\s*)(["'])\s*javascript:[^"']*\2/gi, '$1$2#$2');
}

/** Every id in the drawing gets the page's prefix, so two drawings in one document never share a pattern. */
function prefixIds(svg, prefix) {
  return svg
    .replace(/(?<=\s)id=("|')([^"']+)\1/g, (m, q, id) => `id=${q}${prefix}${id}${q}`)   // the id attribute itself, not data-concept-id or another name ending in -id
    .replace(/url\(\s*(["']?)#([^)"']+)\1\s*\)/g, (m, q, id) => `url(#${prefix}${id})`)
    .replace(/((?:xlink:)?href\s*=\s*)(["'])#([^"']+)\2/g, (m, a, q, id) => `${a}${q}#${prefix}${id}${q}`);
}

/** The drawing tool's braille <text> labels become dots at true cell size (a font would set its own spacing); anything else is left alone. */
function textLabelsToDots(svg, unit) {
  let count = 0;
  const out = svg.replace(/<text\b([^>]*)>([⠀-⣿]+)<\/text>/g, (all, attrs, braille) => {
    if (/\b(transform|text-anchor)\s*=/.test(attrs)) return all;
    const x = parseFloat((attrs.match(/\sx="([-\d.]+)"/) || [])[1]);
    const y = parseFloat((attrs.match(/\sy="([-\d.]+)"/) || [])[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return all;
    const pts = dotCentres(braille, x, y - MM.labelH * unit, unit);   // the text's baseline is one label height (three dot rows) below the first dot row
    count += pts.length;
    return `<g class="swell-label-dots" fill="#000000">${circles(pts, MM.dotR * unit)}</g>`;
  });
  return { svg: out, dots: count };
}

// ---- the drawing's size ----
function drawingSize(svg) {
  const root = (svg.match(/<svg\b[^>]*>/i) || [''])[0];
  const upm = unitsPerMm(svg);
  const attr = (name) => (root.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1];
  const vb = (attr('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
  const len = (v) => { const m = String(v || '').match(/^\s*([\d.]+)\s*(mm|cm|in|px)?\s*$/i); if (!m) return null; const n = parseFloat(m[1]); const u = (m[2] || 'px').toLowerCase(); return u === 'mm' ? n : u === 'cm' ? n * 10 : u === 'in' ? n * 25.4 : n / (96 / 25.4); };
  let widthMm, heightMm, box;
  if (hasVb) {
    box = vb;
    widthMm = len(attr('width')) ?? vb[2] / upm;
    heightMm = len(attr('height')) ?? vb[3] / upm;
    // the width and the height may name only one side: the viewBox gives the shape
    if (len(attr('width')) != null && len(attr('height')) == null) heightMm = widthMm * vb[3] / vb[2];
    if (len(attr('height')) != null && len(attr('width')) == null) widthMm = heightMm * vb[2] / vb[3];
  } else {
    const w = parseFloat(attr('width')), h = parseFloat(attr('height'));
    const wUser = Number.isFinite(w) && w > 0 ? w : 100 * upm, hUser = Number.isFinite(h) && h > 0 ? h : 100 * upm;
    box = [0, 0, wUser, hUser];
    widthMm = len(attr('width')) ?? wUser / upm;
    heightMm = len(attr('height')) ?? hUser / upm;
  }
  return { widthMm: Math.max(0.1, widthMm), heightMm: Math.max(0.1, heightMm), box, upm };
}
/** The <svg> element's opening tag, rewritten to sit at (x, y) in the sheet, `w` x `h` mm, the drawing fitted in it; its content follows unchanged. */
function nestedDrawing(svg, x, y, w, h, box) {
  const m = svg.match(/<svg\b([^>]*)>([\s\S]*)<\/svg\s*>\s*$/i);
  if (!m) return '';
  const keep = m[1].replace(/\s(x|y|width|height|viewBox|preserveAspectRatio|xmlns(?::\w+)?|style|class)\s*=\s*("[^"]*"|'[^']*')/gi, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="swell-drawing"${keep} x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" viewBox="${box.map(num).join(' ')}" preserveAspectRatio="xMidYMid meet" overflow="hidden">${m[2]}</svg>`;
}

// ---- the targets (R23 stage 2) ----
// Which documents get printed graphic pages, and how the page is made for each. The research is in the stage 2 report; what could not be confirmed is said there.
//   swell     black and white only: swell paper raises black.
//   viewplus  ViewPlus embossers print from any program through their Windows (Tiger) driver, "lower tactile dots for lighter colors and higher
//   aph       tactile dots for darker colors, white resulting in no dot" (ViewPlus): shades are KEPT, colours become their grey. APH's PageBlaster and
//             PixBlaster are ViewPlus-made Tiger machines and are treated alike (devices.mjs, aph, checked: false).
//   index     black and white line art: the Index tools found (its printer driver, its Tactile Graphics software, ElPicsPrint) fill with dots, lines or
//             solid by colour and Index has no confirmed grey-to-height route from a printed page. Index's own software takes the page as an image.
// Romeo and Juliet (Enabling Technologies) have no printed-page route found (their own driver and ElPicsPrint only), so they are not targets.
export const GRAPHIC_PAGE_TARGETS = Object.freeze(['swell', 'viewplus', 'aph', 'index']);
const TARGET_GREYS = { swell: false, viewplus: true, aph: true, index: false };
/** The print-pages target of a document's settings ('swell' | 'viewplus' | 'aph' | 'index'), or null (text only, Monarch, Dot Pad, Romeo/Juliet). */
export function graphicPagesTargetOf(st) {
  const t = graphicsTargetOf(st);
  return GRAPHIC_PAGE_TARGETS.includes(t) ? t : null;
}
/** The formatter's graphicPages option for these settings: 'separate' (the graphic's page is left blank and numbered in the BRF) or 'inline'. */
export function graphicPagesMode(st) { return graphicPagesTargetOf(st) ? 'separate' : 'inline'; }
const TARGET_NOUN = { swell: 'swell paper', viewplus: 'a ViewPlus embosser', aph: 'an APH embosser', index: 'an Index embosser' };
/** The English Export menu label for a target (the editor takes it from the locale file; this is the fallback and the test's reference). */
export function menuLabelDefault(target) { return `Print graphic pages for ${TARGET_NOUN[target] || TARGET_NOUN.swell}…`; }

// ---- the page ----
// Words of a braille title, wrapped to `max` cells (a word longer than that is cut).
function wrapBraille(braille, max) {
  const words = String(braille || '').split(/[\s⠀]+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (let w of words) {
    while (Array.from(w).length > max) { if (cur) { lines.push(cur); cur = ''; } lines.push(Array.from(w).slice(0, max).join('')); w = Array.from(w).slice(max).join(''); }
    const joined = cur ? cur + '⠀' + w : w;
    if (Array.from(joined).length > max && cur) { lines.push(cur); cur = w; } else cur = joined;
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * The print pages, as data. `graphics`: [{ svg, title, titleBraille?, pageNumber? }] in document order (the braille page number each graphic's page has in
 * the BRF - trace.graphicPages from the formatter). `o`: { cells, lines, mode: 'bana'|'ukaaf', runningHead?: Unicode braille, marginMm? }.
 * Returns { sheet, pages: [{ index, title, number, numberBraille, numberLine, headLine, runningHeadBraille, titleLine, titleLines, drawing, scale, scaledDown,
 * dots, svg }] } - `svg` is the whole sheet as one SVG element; `drawing` is where the drawing went, in millimetres on the sheet.
 */
export function buildGraphicPrintPages(graphics, o = {}) {
  const sheet = sheetSize({ cells: o.cells, lines: o.lines, marginMm: o.marginMm });
  const bana = o.mode !== 'ukaaf';
  const target = GRAPHIC_PAGE_TARGETS.includes(o.target) ? o.target : 'swell';
  const greys = TARGET_GREYS[target];
  const { marginMm } = sheet;
  const runningHead = Array.from(String(o.runningHead || '')).filter(isBrailleChar).join('');
  const pages = (Array.isArray(graphics) ? graphics : []).map((g, index) => {
    const prefix = `g${index + 1}-`;
    const numberBraille = g.pageNumber != null && g.pageNumber !== '' ? brailleNumberCells(g.pageNumber) : '';

    // the drawing (read first: a library exception sets the size of its own sheet)
    const library = isLibraryGraphic(g.svg);
    const wantProfile = paperProfileOf(target);
    const profileSvg = library && typeof g.printSvg === 'string' && svgRootAttr(g.printSvg, 'data-profile') === PAPER_PROFILES[wantProfile]
      && svgRootAttr(g.printSvg, 'data-concept-id') === svgRootAttr(g.svg, 'data-concept-id') ? g.printSvg : null;   // the same meaning's drawing for this paper, or nothing
    const libraryProfile = library ? (profileSvg ? wantProfile : 'swell') : null;
    const noShrink = library && svgRootAttr(g.svg, 'data-paper-auto-fit') === 'false';
    let svg = sanitizeSvg(profileSvg || g.svg);
    let labelDots = 0;
    let size;
    if (library) {
      // as authored: no Textures / Braille labels conversion (it has neither), no recolouring (its black, white and greys are its maker's)
      size = drawingSize(svg);
      svg = prefixIds(svg, prefix);
    } else {
      svg = applyGraphicOptions(svg, readGraphicOptions(svg));             // the card's Textures / Braille labels boxes
      size = drawingSize(svg);
      const labels = textLabelsToDots(svg, size.upm);
      svg = prefixIds(greys ? greyShades(labels.svg) : swellBlackWhite(labels.svg), prefix);
      labelDots = labels.dots;
    }
    // This page's grid: the document's, or - for an exception - as many cells and lines as its original size needs.
    const cells = noShrink ? Math.max(sheet.cells, Math.ceil(size.widthMm / MM.cell - 1e-9)) : sheet.cells;
    const headLines = (bana ? !!runningHead : true) ? 2 : 0;
    const titleCount = o.noTitle || !(g.title || g.titleBraille) ? 0 : Math.max(1, wrapBraille(g.titleBraille, Math.max(1, cells - 6)).length);
    const firstAreaLine = headLines + titleCount + (titleCount ? 1 : 0);
    const lines = noShrink ? Math.max(sheet.lines, firstAreaLine + Math.ceil(size.heightMm / MM.line - 1e-9) + (bana ? 1 : 0)) : sheet.lines;
    const pageSheet = noShrink ? sheetSize({ cells, lines, marginMm }) : sheet;
    const numberLine = bana ? lines - 1 : 0;
    const cellX = (c) => marginMm + c * MM.cell, lineY = (l) => marginMm + l * MM.line;
    const dotTop = (l) => lineY(l) + (MM.line - 2 * MM.dot) / 2;   // the three dot rows (5 mm) centred in the 10 mm line
    const parts = [];
    let dots = 0;
    const put = (braille, line, cellStart) => { const pts = dotCentres(braille, cellX(cellStart), dotTop(line)); dots += pts.length; parts.push(circles(pts, MM.dotR)); };

    // the number
    const nLen = Array.from(numberBraille).length;
    if (numberBraille) put(numberBraille, numberLine, cells - nLen);
    // the running head: centred, at least three blank cells either side (5.11.2), and clear of a UKAAF number on the same line
    let headBraille = '';
    const hLen = Array.from(runningHead).length;
    if (hLen) {
      const at = Math.floor((cells - hLen) / 2);
      const clear = bana ? at >= 3 && at + hLen <= cells - 3 : at >= 3 && at + hLen + 2 <= cells - nLen;
      if (clear) { headBraille = runningHead; put(runningHead, 0, at); }
    }
    const hasHeadLine = bana ? !!runningHead : true;                 // BANA: line 1 is the running head's when there is one; UKAAF: always the number's
    // the title: a centred heading (5.3.1), after the running head and a blank line (5.3.5)
    let line = hasHeadLine ? 2 : 0;
    const titleLine = line;
    const titleLines = o.noTitle || !(g.title || g.titleBraille) ? [] : wrapBraille(g.titleBraille, Math.max(1, cells - 6));
    const reservedTitleLines = titleLines.length || ((g.title || g.titleBraille) && !o.noTitle ? 1 : 0);
    titleLines.forEach((t, k) => put(t, line + k, Math.floor((cells - Array.from(t).length) / 2)));
    line += reservedTitleLines + (reservedTitleLines ? 1 : 0);        // the title, then a blank line
    // the area under the heading, above the number line
    const areaTop = lineY(line);
    const areaBottom = lineY(bana ? lines - 1 : lines);
    const area = { x: cellX(0), y: areaTop, w: cells * MM.cell, h: Math.max(0, areaBottom - areaTop) };

    // the drawing: at its own size when it fits, otherwise reduced to fit - except a library exception, which is never reduced (its sheet was made to hold it)
    dots += labelDots;
    const scale = noShrink ? 1 : (area.w > 0 && area.h > 0 ? Math.min(1, area.w / size.widthMm, area.h / size.heightMm) : 1);
    const dw = size.widthMm * scale, dh = size.heightMm * scale;
    const drawing = { x: area.x + (area.w - dw) / 2, y: area.y, widthMm: dw, heightMm: dh };
    const drawn = nestedDrawing(svg, drawing.x, drawing.y, dw, dh, size.box);
    const title = String(g.title || '').trim();
    const inVolumes = Number(g.of) > 1 && g.volume != null && g.volume !== '';   // cleanup batch item 4: a book of several volumes numbers each volume's pages again
    const label = `${title || 'Graphic'}${g.pageNumber != null && g.pageNumber !== '' ? `, ${inVolumes ? `Volume ${g.volume}, braille page` : 'braille page'} ${g.pageNumber}` : ''}`;
    const sheetSvg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="sheet" role="img" aria-label="${esc(label)}" width="${num(pageSheet.widthMm)}mm" height="${num(pageSheet.heightMm)}mm" viewBox="0 0 ${num(pageSheet.widthMm)} ${num(pageSheet.heightMm)}">`
      + `<rect width="${num(pageSheet.widthMm)}" height="${num(pageSheet.heightMm)}" fill="#ffffff"/>`
      + `<g class="swell-braille" fill="#000000">${parts.join('')}</g>${drawn}</svg>`;
    return {
      index, title, number: g.pageNumber ?? null, volume: inVolumes ? g.volume : null, volumeOf: inVolumes ? g.of : null, numberBraille, numberLine, headLine: 0, runningHeadBraille: headBraille, titleLine, titleLines,
      target, area, drawing, scale, scaledDown: scale < 1 - 1e-9, dots, svg: sheetSvg,
      // R27: this page's own sheet (the document's, or an exception's larger one); whether it is a library exception at original size; which of the
      // library's drawings was printed, and whether the one made for this target was missing (the swell drawing is printed in its place)
      sheet: pageSheet, originalSize: noShrink, library, libraryProfile, profileMissing: library && libraryProfile !== wantProfile,
    };
  });
  return { sheet, pages, target, greys };
}

const fill = (tpl, vars) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
// The words that differ by target (docTitle, print100); the rest of DEFAULT_TEXTS is common. The editor replaces them from the locale file.
export const TARGET_TEXTS = {
  swell: {},
  viewplus: {
    docTitle: 'Graphic pages for a ViewPlus embosser',
    print100: 'Print each page at 100% (actual size) to the ViewPlus embosser through its Windows driver, on paper at least {w} by {h} mm. Do not use "Fit to page" or "Shrink to fit". The driver turns the greys into dot heights, so black is the tallest dot and white is none. Check the result in the driver\'s preview first.',
  },
  aph: {
    docTitle: 'Graphic pages for an APH embosser',
    print100: 'Print each page at 100% (actual size) to the APH PageBlaster or PixBlaster through its Windows driver, on paper at least {w} by {h} mm. Do not use "Fit to page" or "Shrink to fit". The driver turns the greys into dot heights, so black is the tallest dot and white is none. Check the result in the driver\'s preview first.',
  },
  index: {
    docTitle: 'Graphic pages for an Index embosser',
    print100: 'These pages are black and white, {w} by {h} mm. Save each page as a PDF at 100% (actual size), bring it into Index\'s own graphics software (or another tactile-graphics program that can emboss to your Index), and emboss it on paper at least that size. Do not use "Fit to page" or "Shrink to fit".',
  },
};
const DEFAULT_TEXTS = {
  docTitle: 'Graphic pages for swell paper',
  print100: 'Print at 100% (actual size). Do not use "Fit to page" or "Shrink to fit". Use swell (microcapsule) paper at least {w} by {h} mm, then put it through the heater.',
  sheetSize: 'Each page is {w} by {h} mm: the braille page ({cells} cells by {lines} lines) with a {margin} mm margin all round.',
  pageHeading: 'Graphic {n}: {title}',
  pageHeadingNoTitle: 'Graphic {n}',
  braillePage: 'Braille page {page}',
  volumeBraillePage: 'Volume {volume}, braille page {page}',   // a book of several volumes: each volume's pages are numbered again from 1
  scaledDown: 'This drawing is larger than the page, so it was reduced to {pct}% of its size. Check the sizes it keeps (BANA 3.4.3).',
  // R27: a library graphic that is too detailed for one page
  originalSize: 'This graphic is larger than one page and has not been reduced: {w} by {h} mm (reducing it would close up its lines and dots). Its sheet here is {sw} by {sh} mm. Print this page at 100% on a sheet at least that size, or as a poster over several sheets to join as a fold-out.',
  profileMissing: 'The drawing made for this embosser could not be loaded from the library, so the swell-paper drawing is shown instead. Check the internet connection and open the graphic pages again before embossing.',
};
/** The print window's whole HTML: one page per graphic, @page set to the sheet with no margins. `o.texts` replaces the (English) wording. */
export function graphicPagesHtml(graphics, o = {}) {
  const { sheet, pages } = buildGraphicPrintPages(graphics, o);
  const target = GRAPHIC_PAGE_TARGETS.includes(o.target) ? o.target : 'swell';
  const T = { ...DEFAULT_TEXTS, ...TARGET_TEXTS[target], ...(o.texts || {}) };
  const W = num(sheet.widthMm), H = num(sheet.heightMm);
  const body = pages.map((p, i) => {
    const heading = p.title ? fill(T.pageHeading, { n: i + 1, title: esc(p.title) }) : fill(T.pageHeadingNoTitle, { n: i + 1 });
    const extra = p.number != null && p.number !== '' ? ` &ndash; ${p.volume != null ? fill(T.volumeBraillePage, { volume: esc(p.volume), page: esc(p.number) }) : fill(T.braillePage, { page: esc(p.number) })}` : '';
    const warn = (p.scaledDown ? `<p class="screen-only warn">${fill(T.scaledDown, { pct: Math.round(p.scale * 100) })}</p>` : '')
      + (p.originalSize ? `<p class="screen-only warn">${fill(T.originalSize, { w: num(p.drawing.widthMm), h: num(p.drawing.heightMm), sw: num(p.sheet.widthMm), sh: num(p.sheet.heightMm) })}</p>` : '')
      + (p.profileMissing ? `<p class="screen-only warn">${T.profileMissing}</p>` : '');
    // An original-size page has a page size of its own (a named page), so a printer that can take it prints it whole at 100%.
    const own = p.originalSize ? ` style="page: original-${i + 1}; width: ${num(p.sheet.widthMm)}mm; height: ${num(p.sheet.heightMm)}mm;"` : '';
    return `<section class="swell-page${p.originalSize ? ' original-size' : ''}"${own} aria-label="${esc(heading)}">\n<h2 class="screen-only">${heading}${extra}</h2>${warn}\n${p.svg}\n</section>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="${esc(o.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(T.docTitle)}</title>
<style>
  @page { size: ${W}mm ${H}mm; margin: 0; }
${pages.map((p, i) => (p.originalSize ? `  @page original-${i + 1} { size: ${num(p.sheet.widthMm)}mm ${num(p.sheet.heightMm)}mm; margin: 0; }\n` : '')).join('')}  html, body { margin: 0; padding: 0; background: #ffffff; color: #000000; }
  .swell-page { position: relative; width: ${W}mm; height: ${H}mm; overflow: hidden; break-after: page; page-break-after: always; background: #ffffff; }
  .swell-page:last-of-type { break-after: auto; page-break-after: auto; }
  .swell-page svg.sheet { display: block; width: ${W}mm; height: ${H}mm; }
  .swell-page.original-size svg.sheet { width: 100%; height: 100%; }
  @media print { .screen-only { display: none !important; } html, body { background: #ffffff; } .swell-page { margin: 0; box-shadow: none; } }
  @media screen {
    body { background: #e8e8e8; font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif; font-size: 16px; line-height: 1.5; padding: 16px; }
    main { max-width: ${W}mm; margin: 0 auto; }
    .swell-page.original-size { max-width: none; }
    header.screen-only { padding: 8px 0 12px; }
    h1 { font-size: 1.4rem; margin: 0 0 .4rem; }
    h2 { font-size: 1.05rem; margin: 18px 0 6px; }
    p.screen-only { margin: .3rem 0; }
    p.warn { border-left: 4px solid #000000; padding: 4px 10px; background: #fff7d6; }
    .swell-page { box-shadow: 0 1px 6px rgba(0,0,0,.35); margin: 0 0 8px; }
  }
</style>
</head>
<body>
<main>
<header class="screen-only">
<h1>${esc(T.docTitle)}</h1>
<p>${fill(T.print100, { w: Math.ceil(sheet.widthMm), h: Math.ceil(sheet.heightMm) })}</p>
<p>${fill(T.sheetSize, { w: W, h: H, cells: sheet.cells, lines: sheet.lines, margin: sheet.marginMm })}</p>
</header>
${body}
</main>
</body>
</html>
`;
}
