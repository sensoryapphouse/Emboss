// The tactile graphics library: the names and the small arithmetic shared by the importer (scripts/import-tactile-library.mjs, Node) and the
// app (the library browser, the graphic card, the previews). Pure: no DOM, no files. (Paul, 14 Nov 2026; R27 / D-R5: Sensory App House's own
// library replaces the placeholder picture symbols.)
//
// The library is imported from the handoff package "emboss-tactile" (its manifest.json, schema emboss-tactile-bundle-v1). A MEANING (a
// concept_id, e.g. "edu.circle") is one thing to teach. Each meaning has
//   * three paper drawings, one per paper profile (swell paper, Index dots, ViewPlus variable height), each authored at a physical size in mm;
//   * for each pin display (Monarch 96 x 40, Dot Pad 60 x 40) either ONE native frame, or - for 42 meanings whose single frame does not work on
//     pins - an ADAPTATION SEQUENCE: several frames, in order, each with a title and a teaching key. The frames of a sequence are alternative
//     views of the SAME meaning: they are never counted as meanings, never merged into one picture and never shown without their keys.
// 22 meanings are PAPER EXCEPTIONS: too detailed for one page. Their paper drawings keep their original size (up to metres across) and must
// never be shrunk to fit automatically (manifest: paper_auto_fit_allowed false).
// Nothing in the library has been checked by touch: physical_evaluation is "pending" throughout, and the app says so.

export const LIBRARY_SCHEMA = 'emboss-tactile-library-v1';     // web/tactile-library/index.json
export const MEANING_SCHEMA = 'emboss-tactile-meaning-v1';     // web/tactile-library/meanings/<id>.json
export const SOURCE_SCHEMA = 'emboss-tactile-bundle-v1';       // the package's manifest.json

/** Emboss's short name for each paper profile of the package. */
export const PAPER_PROFILES = Object.freeze({ swell: 'swell-paper-v1', index: 'index-embossed-v1', viewplus: 'viewplus-variable-height-v1' });
/** Emboss's short name for each display profile of the package. */
export const DISPLAY_PROFILES = Object.freeze({ monarch: 'monarch-display-v1', dotpad: 'dotpad-display-v1' });
/** The pin grid of each display profile: the package's own figures (README, "Native display data"), the same as format/devices.mjs. */
export const DISPLAY_PINS = Object.freeze({ monarch: Object.freeze({ across: 96, down: 40 }), dotpad: Object.freeze({ across: 60, down: 40 }) });
/** The value of paper_fit that marks a paper exception. */
export const PAPER_EXCEPTION = 'too-detailed-for-one-page';

/**
 * Which paper drawing a graphics target uses. `target` is format/devices.mjs's graphics target: 'swell', a graphics embosser model, a display, or
 * null (text-only paper). ViewPlus and APH's PixBlaster/PageBlaster (treated as a ViewPlus Tiger throughout Emboss) take the variable-height
 * drawing; Index and Romeo/Juliet (dots of one height) take the Index drawing; swell paper - and anything that only needs a picture to look at
 * (text-only paper, where the graphic is a note; eBraille's picture) - takes the swell drawing, which is plain black line work.
 * @returns {'swell'|'index'|'viewplus'}
 */
export function paperProfileOf(target) {
  if (target === 'viewplus' || target === 'tiger' || target === 'aph') return 'viewplus';
  if (target === 'index' || target === 'romeo') return 'index';
  return 'swell';
}

/** Is this target one of the two pin displays the library has frames for? @returns {'monarch'|'dotpad'|null} */
export function displayProfileOf(target) { return target === 'monarch' || target === 'dotpad' ? target : null; }

// ---- pins ----
// A frame's pins are kept as hexadecimal, 2 x 4 pins to a byte, rows of bytes from the top, in the bit order of an 8-dot braille cell
// (dots 1-3 down the left are bits 0-2, dots 4-6 down the right are bits 3-5, dot 7 bottom left is bit 6, dot 8 bottom right is bit 7).
// It is the encoding the graph plotter already writes (data-monarch-matrix / data-dotpad-matrix) and precomputedPinGrid() in tactile-svg.mjs
// reads, so a library frame goes through the same preview and device code as a plotted graph. It is exact: 96 x 40 and 60 x 40 both divide.
const BITS = [[0x01, 0, 0], [0x02, 0, 1], [0x04, 0, 2], [0x08, 1, 0], [0x10, 1, 1], [0x20, 1, 2], [0x40, 0, 3], [0x80, 1, 3]];

/**
 * Pack a pin matrix. `rows` is `down` rows, each a string of '0'/'1' or an array of 0/1, each `across` long; `across` must be even and the
 * number of rows a multiple of 4. Throws on anything else: a frame is never padded, cropped or stretched.
 * @returns {string} lower-case hex, (across / 2) * (down / 4) bytes
 */
export function packPins(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length % 4) throw new Error(`pin rows: ${Array.isArray(rows) ? rows.length : typeof rows} rows (a multiple of 4 is needed)`);
  const across = rows[0].length;
  if (!across || across % 2) throw new Error(`pin rows: ${across} pins across (an even number is needed)`);
  const at = (r, c) => {
    const v = rows[r][c];
    if (v === '1' || v === 1) return 1;
    if (v === '0' || v === 0) return 0;
    throw new Error(`pin rows: row ${r + 1}, pin ${c + 1} is ${JSON.stringify(v)} (0 or 1 is needed)`);
  };
  rows.forEach((row, r) => { if (row.length !== across) throw new Error(`pin rows: row ${r + 1} has ${row.length} pins, row 1 has ${across}`); });
  let hex = '';
  for (let cr = 0; cr < rows.length / 4; cr++) {
    for (let cc = 0; cc < across / 2; cc++) {
      let mask = 0;
      for (const [bit, dx, dy] of BITS) if (at(cr * 4 + dy, cc * 2 + dx)) mask |= bit;
      hex += mask.toString(16).padStart(2, '0');
    }
  }
  return hex;
}

/**
 * Unpack what packPins made. Throws if the hex is not exactly the size of an `across` x `down` grid.
 * @returns {Uint8Array[]} `down` rows of `across` pins (0 or 1), top row first
 */
export function unpackPins(hex, across, down) {
  const cols = across / 2, lines = down / 4;
  if (!Number.isInteger(cols) || !Number.isInteger(lines)) throw new Error(`pins: ${across} x ${down} is not a whole number of 2 x 4 cells`);
  if (typeof hex !== 'string' || hex.length !== cols * lines * 2 || /[^0-9a-f]/i.test(hex)) throw new Error(`pins: ${typeof hex === 'string' ? hex.length : typeof hex} hex characters, ${cols * lines * 2} needed for ${across} x ${down}`);
  const grid = Array.from({ length: down }, () => new Uint8Array(across));
  for (let cr = 0; cr < lines; cr++) {
    for (let cc = 0; cc < cols; cc++) {
      const mask = parseInt(hex.slice((cr * cols + cc) * 2, (cr * cols + cc) * 2 + 2), 16);
      for (const [bit, dx, dy] of BITS) if (mask & bit) grid[cr * 4 + dy][cc * 2 + dx] = 1;
    }
  }
  return grid;
}

/** How many pins are raised in a packed frame. */
export function raisedPins(hex) {
  let n = 0;
  for (let i = 0; i < hex.length; i += 2) { let b = parseInt(hex.slice(i, i + 2), 16); while (b) { n += b & 1; b >>= 1; } }
  return n;
}

/**
 * Read the pin matrix of one of the package's native display SVGs: the root element's data-pins ("40 space-separated strings, top row first,
 * left column first; each exactly the profile width; 1 raised, 0 lowered"), checked against the root's viewBox and against the unit rectangles
 * the file draws (one per raised pin, at whole-number coordinates), as the package's own verifier does. The matrix is the device output: the
 * picture is never resampled.
 * @returns {string[]} `down` strings of `across` characters
 */
export function pinsFromDisplaySvg(svgText, across, down = 40) {
  const root = /<svg\b[^>]*>/.exec(String(svgText));
  if (!root) throw new Error('display SVG: no <svg> element');
  const attr = (name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(root[0]); return m ? m[1] : null; };
  if (attr('viewBox') !== `0 0 ${across} ${down}`) throw new Error(`display SVG: viewBox is ${JSON.stringify(attr('viewBox'))}, "0 0 ${across} ${down}" needed`);
  const rows = (attr('data-pins') || '').split(' ');
  if (rows.length !== down || !rows.every((r) => r.length === across && !/[^01]/.test(r))) throw new Error(`display SVG: data-pins is not ${down} rows of ${across} pins`);
  const drawn = new Set();
  let rects = 0;
  for (const m of String(svgText).matchAll(/<rect\b([^>]*)>/g)) {
    const a = (name) => { const x = new RegExp(`\\s${name}="([^"]*)"`).exec(m[1]); return x ? x[1] : null; };
    if (a('width') !== '1' || a('height') !== '1' || !/^\d+$/.test(a('x') || '') || !/^\d+$/.test(a('y') || '')) throw new Error('display SVG: a rectangle that is not one pin at whole-number coordinates');
    drawn.add(`${a('x')},${a('y')}`); rects++;
  }
  let raised = 0;
  rows.forEach((row, y) => { for (let x = 0; x < across; x++) if (row[x] === '1') { raised++; if (!drawn.has(`${x},${y}`)) throw new Error(`display SVG: pin ${x},${y} is raised in data-pins but not drawn`); } });
  if (rects !== raised || drawn.size !== raised) throw new Error(`display SVG: ${rects} rectangles drawn for ${raised} raised pins`);
  return rows;
}

/**
 * The physical size of one of the package's paper SVGs, from its root element (width and height in mm; the viewBox has the same width and height,
 * so one user unit is one millimetre).
 * @returns {{ widthMm: number, heightMm: number }}
 */
export function paperSizeOfSvg(svgText) {
  const root = /<svg\b[^>]*>/.exec(String(svgText));
  if (!root) throw new Error('paper SVG: no <svg> element');
  const mm = (name) => { const m = new RegExp(`\\s${name}="([0-9.]+)mm"`).exec(root[0]); return m ? Number(m[1]) : NaN; };
  const widthMm = mm('width'), heightMm = mm('height');
  if (!(widthMm > 0) || !(heightMm > 0)) throw new Error('paper SVG: width and height in mm are needed on the root element');
  // One user unit is one millimetre in every drawing of the package; the viewBox may start away from 0 0 (93 drawings do).
  const vb = /\sviewBox="(-?[0-9.]+) (-?[0-9.]+) ([0-9.]+) ([0-9.]+)"/.exec(root[0]);
  if (!vb || Math.abs(Number(vb[3]) - widthMm) > 1e-6 || Math.abs(Number(vb[4]) - heightMm) > 1e-6) throw new Error('paper SVG: the viewBox is not in the same millimetres as width and height');
  return { widthMm, heightMm };
}

/** A root attribute of an SVG (null if absent). */
export function svgRootAttr(svgText, name) {
  const root = /<svg\b[^>]*>/.exec(String(svgText));
  const m = root && new RegExp(`\\s${name}="([^"]*)"`).exec(root[0]);
  return m ? m[1] : null;
}

// ---- a library graphic in a document ----
// A graphic block keeps one SVG string, and everything a graphic needs travels inside it (as the graph plotter's pin matrices and the
// Textures / Braille labels choices already do): a saved file, the autosave backup, Quick Mode and eBraille all carry the string unchanged.
// A graphic chosen from the library is the library's SWELL drawing (plain line work: the picture on the card and in eBraille), unchanged
// inside, with
//   * on its root: data-emboss-library (this schema), data-paper-fit and - for a paper exception - data-paper-auto-fit="false";
//     data-monarch-matrix / data-dotpad-matrix, the pins of the frame now chosen for each display (the attributes the previews, the emulators
//     and the device code already read: a library frame is never made by resampling the paper drawing);
//     data-emboss-frame-monarch / data-emboss-frame-dotpad, the number of that frame (1 for a single native frame);
//   * a <metadata id="emboss-tactile-library"> element holding, as JSON, the meaning's id and label, its paper facts and teaching key, and for
//     each display the whole selection: representation, reason, acceptance requirement and EVERY frame in order with its id, title, teaching
//     key and pins. Choosing another frame only rewrites the two root attributes; the sequence is never cut down.
// For Index or ViewPlus paper the print pages take that profile's own drawing from the library by the meaning's id (paperProfileOf).
export const LIBRARY_MARK = 'data-emboss-library';
const META_ID = 'emboss-tactile-library';
const xmlText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unXmlText = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const META_RE = new RegExp(`<metadata id="${META_ID}">([\\s\\S]*?)</metadata>`);
const rootTag = (svg) => /<svg\b[^>]*>/.exec(String(svg));
function setRootAttrs(svg, attrs) {
  const root = rootTag(svg);
  if (!root) throw new Error('not an SVG');
  let tag = root[0];
  for (const [name, value] of Object.entries(attrs)) {
    tag = tag.replace(new RegExp(`\\s${name}="[^"]*"`), '');
    if (value != null) tag = tag.replace(/\s*\/?>$/, (end) => ` ${name}="${String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"${end.includes('/') ? '/>' : '>'}`);
  }
  return svg.slice(0, root.index) + tag + svg.slice(root.index + root[0].length);
}

/** Is this SVG a graphic from the library (as libraryGraphicSvg made it)? */
export function isLibraryGraphic(svg) { return typeof svg === 'string' && new RegExp(`\\s${LIBRARY_MARK}="`).test((rootTag(svg) || [''])[0]); }

/**
 * The SVG a document keeps for a meaning chosen from the library.
 * @param {string} paperSvg  the library's swell drawing of the meaning (paper/swell/<id>.svg), as fetched
 * @param {object} record    the meaning's record (meanings/<id>.json)
 * @param {{ monarch?: number, dotpad?: number }} [frame]  the frame number to start on for each display (default 1)
 */
export function libraryGraphicSvg(paperSvg, record, frame = {}) {
  let svg = String(paperSvg).replace(/^﻿?\s*<\?xml[^>]*\?>\s*/, '');   // the XML declaration cannot stand inside a document; the drawing itself is untouched
  if (svgRootAttr(svg, 'data-concept-id') !== record.id) throw new Error(`the drawing is of ${svgRootAttr(svg, 'data-concept-id')}, the record of ${record.id}`);
  const meta = {
    v: 1, id: record.id, label: record.label, category: record.category,
    physicalEvaluation: record.physicalEvaluation || 'pending', copyrightNotice: record.copyrightNotice || '',
    paper: {
      fit: record.paper.fit, autoFit: record.paper.autoFitAllowed !== false, widthMm: record.paper.widthMm, heightMm: record.paper.heightMm,
      reason: record.paper.reason || '', teachingKey: record.paper.teachingKey || null,
      keyFiles: (record.paper.teachingKeyFiles || []).map((k) => k.file),
    },
    displays: {},
  };
  // data-physical-evaluation: 275 of the library's drawings (the ones not remade for the page) do not carry it themselves; in a document every one does.
  const attrs = { [LIBRARY_MARK]: LIBRARY_SCHEMA, 'data-physical-evaluation': meta.physicalEvaluation, 'data-paper-fit': record.paper.fit,
    'data-paper-auto-fit': record.paper.autoFitAllowed === false ? 'false' : null };
  for (const short of Object.keys(DISPLAY_PROFILES)) {
    const d = record.displays[short];
    const { across, down } = DISPLAY_PINS[short];
    const frames = d.frames.map((f) => { unpackPins(f.pins, across, down); return { id: f.frameId, n: f.frameNumber, ...(f.title != null ? { title: f.title } : {}), ...(f.teachingKey != null ? { key: f.teachingKey } : {}), pins: f.pins }; });
    meta.displays[short] = {
      representation: d.representation, digitalFit: d.digitalFit || null,
      ...(d.baseDesignFit != null ? { baseDesignFit: d.baseDesignFit } : {}),
      reason: d.reason || '',
      ...(d.acceptanceRequirement != null ? { acceptanceRequirement: d.acceptanceRequirement } : {}),
      ...(d.adaptationKind ? { adaptationKind: d.adaptationKind } : {}),
      physicalEvaluation: d.physicalEvaluation || 'pending',
      frames,
    };
    const n = Math.min(frames.length, Math.max(1, Math.round(Number(frame[short]) || 1)));
    attrs[`data-${short}-matrix`] = frames[n - 1].pins;
    attrs[`data-emboss-frame-${short}`] = n;
  }
  svg = setRootAttrs(svg, attrs);
  const end = svg.lastIndexOf('</svg>');
  if (end < 0) throw new Error('not an SVG');
  return `${svg.slice(0, end)}<metadata id="${META_ID}">${xmlText(JSON.stringify(meta))}</metadata>${svg.slice(end)}`;
}

/**
 * What a library graphic in a document carries, or null if the SVG is not one (or its record cannot be read).
 * `frame` is the frame now chosen for each display; `displays[x].frames` is always the whole sequence.
 */
export function readLibraryGraphic(svg) {
  if (!isLibraryGraphic(svg)) return null;
  const m = META_RE.exec(svg);
  if (!m) return null;
  let meta;
  try { meta = JSON.parse(unXmlText(m[1])); } catch { return null; }
  if (!meta || meta.v !== 1 || !meta.id || !meta.displays) return null;
  const frame = {};
  for (const short of Object.keys(DISPLAY_PROFILES)) {
    const frames = meta.displays[short] && meta.displays[short].frames;
    if (!Array.isArray(frames) || !frames.length) return null;
    const n = Math.round(Number(svgRootAttr(svg, `data-emboss-frame-${short}`)) || 1);
    frame[short] = Math.min(frames.length, Math.max(1, n));
  }
  return { ...meta, frame };
}

/**
 * The same graphic showing frame `n` (1-based) of its sequence on `display` ('monarch' | 'dotpad'). Only the two root attributes change.
 * Throws if the graphic has no such frame.
 */
export function setLibraryFrame(svg, display, n) {
  const g = readLibraryGraphic(svg);
  if (!g || !DISPLAY_PINS[display]) throw new Error('not a library graphic, or not a display');
  const frames = g.displays[display].frames;
  if (!Number.isInteger(n) || n < 1 || n > frames.length) throw new Error(`frame ${n}: this graphic has ${frames.length} on ${display}`);
  return setRootAttrs(svg, { [`data-${display}-matrix`]: frames[n - 1].pins, [`data-emboss-frame-${display}`]: n });
}

// ---- the library browser's topics and search ----
// The library opens on school topics, not on the alphabet (R27). A meaning's topic comes from its category path in the package
// ("education/geography/maps/united-states"); the first rule that matches wins, and anything unmatched is an everyday object.
export const TOPICS = Object.freeze([
  { id: 'maths', name: 'Maths', test: /^(education\/(mathematics|geometry|measurement|spatial|comparison|relations|patterns|shape|time|classification)|mathematics)(\/|$)/ },
  { id: 'science', name: 'Science', test: /^(education\/(science|physics|chemistry|optics|engineering)|science)(\/|$)/ },
  { id: 'living', name: 'Living things', test: /^(education\/(biology|anatomy|animals|plants|botany|ecology|life-science|human-poses|people)|nature|animals)(\/|$)/ },
  { id: 'earth-space', name: 'Earth and space', test: /^(education\/(astronomy|earth-science|earth|weather)|earth-science)(\/|$)/ },
  { id: 'geography', name: 'Geography', test: /^education\/geography(\/|$)/ },
  { id: 'culture', name: 'History, culture and sport', test: /^(education\/(history|culture|cultural-[a-z-]+|music|music-and-cultural-structures|performing-arts|fiction|events|historical-food-frameworks|learned-symbols|signs|sport|structures|social-studies|art-history|architecture|art)|arts|art|physical-education)(\/|$)/ },
  { id: 'everyday', name: 'Everyday things', test: /^/ },
]);
export function topicOf(category) { return TOPICS.find((t) => t.test.test(String(category || ''))).id; }

const fold = (s) => String(s || '').toLowerCase()
  .replace(/\bcolour/g, 'color').replace(/\bcentre/g, 'center').replace(/\bgrey\b/g, 'gray').replace(/\bmetre/g, 'meter').replace(/\blitre/g, 'liter')
  .replace(/[^a-z0-9]+/g, ' ').trim();
/** Does an index entry ({ id, label, category }) match what was typed? Every word typed must be in its label, category or id (British or American spelling). */
export function matchesLibrarySearch(entry, query) {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = ` ${fold(entry.label)} ${fold(entry.category)} ${fold(entry.id)} `;
  return words.every((w) => hay.includes(w));
}

// ---- a picture of a frame ----
/**
 * A frame's pins as a small SVG to look at (the library dialog and the graphic card): one dot per raised pin on the display's own grid, a faint
 * dot for a lowered pin when `wells` is true. It is a picture of the matrix, pin for pin; it is not sent to a device (the matrix is).
 * Colours come from the page (currentColor), so it follows light and dark.
 * @returns {string} an <svg> element, viewBox 0 0 across down
 */
export function pinsPreviewSvg(hex, across, down, { wells = true, title = '' } = {}) {
  const grid = unpackPins(hex, across, down);
  let raised = '', low = '';
  for (let y = 0; y < down; y++) {
    for (let x = 0; x < across; x++) {
      if (grid[y][x]) raised += `M${x + 0.5} ${y + 0.5}h0`;
      else if (wells) low += `M${x + 0.5} ${y + 0.5}h0`;
    }
  }
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${across} ${down}" class="pins-preview" role="img"${title ? ` aria-label="${esc(title).replace(/"/g, '&quot;')}"` : ' aria-hidden="true"'} fill="none" stroke="currentColor" stroke-linecap="round">`
    + (low ? `<path d="${low}" stroke-width="0.22" opacity="0.28"/>` : '')
    + (raised ? `<path d="${raised}" stroke-width="0.78"/>` : '')
    + '</svg>';
}

// ---- an editable copy of a library graphic (Paul, 14 Nov 2026: "Should it be allowed to import a tactile graphic from the library and edit it?"
// - "YES", as a copy) ----
// A library graphic is never edited in place: its paper drawings, display frames and teaching keys belong together. "Make an editable copy" opens
// its swell drawing in the drawing tool as a new, ordinary drawing: the library's record, pins and frames are taken off (the copy's display pins are
// made from the drawing, as for any drawing), and a notice says where it came from and keeps the licence. The drawing tool writes only what it
// knows, so the editor puts the notice back on every save of the copy (withLibraryCopyNotice).
const COPY_ID = 'emboss-library-copy';
const COPY_RE = new RegExp(`<metadata id="${COPY_ID}"[^>]*>[\\s\\S]*?</metadata>`, 'g');
const attrEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const attrUnesc = (s) => String(s).replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** The notice a copy carries: { from, label, notice }, or null. */
export function libraryCopyNotice(svg) {
  const m = new RegExp(`<metadata id="${COPY_ID}" data-from="([^"]*)" data-label="([^"]*)" data-notice="([^"]*)"`).exec(String(svg || ''));
  return m ? { from: attrUnesc(m[1]), label: attrUnesc(m[2]), notice: attrUnesc(m[3]) } : null;
}

/** The SVG with the notice `n` (as libraryCopyNotice returns it) on it, once; unchanged when `n` is null. */
export function withLibraryCopyNotice(svg, n) {
  if (!n || typeof svg !== 'string') return svg;
  const clean = svg.replace(COPY_RE, '');
  const end = clean.lastIndexOf('</svg>');
  if (end < 0) return svg;
  const words = `Adapted from the Sensory App House tactile graphics library (${n.from}, ${n.label}). ${n.notice}.`;
  return `${clean.slice(0, end)}<metadata id="${COPY_ID}" data-from="${attrEsc(n.from)}" data-label="${attrEsc(n.label)}" data-notice="${attrEsc(n.notice)}">${xmlText(words)}</metadata>${clean.slice(end)}`;
}

/** The drawing to open in the drawing tool for an editable copy: from the library's swell drawing or a library graphic in a document. */
export function libraryCopySvg(svg, record) {
  let out = String(svg).replace(/^﻿?\s*<\?xml[^>]*\?>\s*/, '').replace(META_RE, '');
  out = setRootAttrs(out, { [LIBRARY_MARK]: null, 'data-monarch-matrix': null, 'data-dotpad-matrix': null, 'data-emboss-frame-monarch': null, 'data-emboss-frame-dotpad': null,
    'data-paper-fit': null, 'data-paper-auto-fit': null });
  return withLibraryCopyNotice(out, { from: record.id, label: record.label, notice: record.copyrightNotice || 'Copyright Sensory App House Ltd, CC BY-NC 4.0' });
}
