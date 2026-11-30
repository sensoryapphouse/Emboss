// Output devices and their graphics grids, in real units, each figure with its source (R24, fable-review-11nov.md; R1 will grow this
// into the one device list). Pure data and arithmetic: no DOM. `checked: true` means the figure was read on the maker's (or the
// distributor's) own page on 11 Nov 2026; `checked: false` means it could not be confirmed, and `notes` says why.

// The size of a braille cell and line on paper: the one set of tactile rules (format/tactile-rules.mjs, R25).
import { MM } from './tactile-rules.mjs';
export const MM_PER_CELL = MM.cell;
export const MM_PER_LINE = MM.line;
const MM_PER_INCH = 25.4;
const BANA_TG = 'https://www.brailleauthority.org/tg/web-manual/tgmanual.html';

export const DEVICES = {
  monarch: {
    plain: 'APH Monarch', madeFor: 'monarch', fixedPage: { cells: 32, lines: 10 },
    name: 'APH Monarch', kind: 'display', checked: true,
    sources: ['https://aph.org/product/monarch', 'https://www.humanware.com/wp-content/uploads/2024/11/Monarch-Public-FAQ.docx'],
    text: { cells: 32, lines: 10 },   // braille text: 10 lines of 32 cells (the emulator is right; do not change)
    // HumanWare public FAQ: "approximate display area of 96x40 equidistant pins"; APH product page: "3,840 pins". Graphics use every pin.
    graphics: { type: 'pins', across: 96, down: 40, source: 'https://www.humanware.com/wp-content/uploads/2024/11/Monarch-Public-FAQ.docx', checked: true,
      notes: 'HumanWare\'s specification (9.7 dots per inch) could not be re-read on 11 Nov 2026 (the PDF returned 404). The FAQ\'s "480 braille cells" is the 3,840 pins counted 8 to a cell; braille text is 10 lines of 32 cells.' },
  },
  dotpad: {
    plain: 'Dot Pad', madeFor: 'dotpad', fixedPage: { cells: 20, lines: 10 },
    name: 'Dot Pad', kind: 'display', checked: true,
    sources: ['https://www.dotincorp.com/en/product/pad'],
    text: { cells: 20, lines: 1 },    // the 20-cell braille line below the graphics area
    graphics: { type: 'pins', across: 60, down: 40, source: 'https://www.dotincorp.com/en/product/pad', checked: true,
      notes: 'Dot lists 300 cells (2,400 pins) plus a 20-cell line; 60 x 40 is Dot\'s description of the graphic area in its virtual Dot Pad (developer pages). Pin pitch in mm not found.' },
  },
  viewplus: {
    plain: 'ViewPlus Columbia / Premier', madeFor: 'paper-graphics',
    name: 'ViewPlus embosser', kind: 'graphics-embosser', checked: true,
    sources: ['https://viewplus.com/embosser-selection-guide/'],
    // Tiger models: 20 dpi tactile resolution and embossed dot density; TigerPlus models: 100 dpi placement, 17 dpi embossed density.
    graphics: { type: 'dpi', dpi: 20, placementDpi: 100, dotHeights: null, source: 'https://viewplus.com/embosser-selection-guide/', checked: true,
      notes: 'Which model is Tiger and which TigerPlus is not readable from the guide\'s table; 20 dpi (Tiger) is used for the preview. The number of dot heights is not stated there.' },
  },
  aph: {
    plain: 'APH PageBlaster / PixBlaster', madeFor: 'paper-graphics',
    name: 'APH PageBlaster / PixBlaster', kind: 'graphics-embosser', checked: false,
    sources: ['https://viewplus.com/embosser-selection-guide/'],
    graphics: { type: 'dpi', dpi: 20, dotHeights: null, source: 'https://viewplus.com/embosser-selection-guide/', checked: false,
      notes: 'Treated like a ViewPlus Tiger, as the code always did; APH\'s own page was not found to confirm it.' },
  },
  index: {
    plain: 'Index Basic-D / Everest-D V5', madeFor: 'paper-graphics',
    name: 'Index Basic-D / Everest-D V5', kind: 'graphics-embosser', checked: false,
    sources: ['https://www.indexbraille.com/support/knowledge-base/other/index-compliant-braille-quality', 'https://indexbraille.com/product/basic-d-v5/'],
    graphics: { type: 'dpi', dpi: 20, placementDpi: 500, dotHeights: null, source: 'https://www.indexbraille.com/support/knowledge-base/other/index-compliant-braille-quality', checked: false,
      notes: 'Index\'s own pages disagree: its knowledge base says V5 supports 20 dpi tactile graphics (used here); the product pages give 500 dpi "tactile resolution" (a dot can be placed to 0.05 mm); HumanWare, RNIB and a 2016 University of Minnesota comparison say 50 dpi. Dot height 0.50 mm (knowledge base) or 0.58 mm (flyer). Ask Index.' },
  },
  romeo: {
    plain: 'Romeo 60 / Enabling Juliet 120', madeFor: 'paper-graphics',
    name: 'Romeo 60 / Juliet 120 (Enabling Technologies)', kind: 'graphics-embosser', checked: true,
    sources: ['https://store.humanware.com/hus/romeo-single-sided-braille-embosser.html', 'https://store.humanware.com/hca/juliet-double-sided-braille-embosser.html'],
    graphics: { type: 'dpi', dpi: 50, dotHeights: 2, source: 'https://store.humanware.com/hus/romeo-single-sided-braille-embosser.html', checked: true,
      notes: 'HumanWare (the distributor) lists 50 tactile dpi and 2 dot heights for both; the maker\'s manual was not read. (R1: settings.mjs once said these have no graphics; this list is the one rule now.)' },
  },
  braillo: {
    plain: 'Braillo 300 / 600', madeFor: 'paper',
    name: 'Braillo 400 / 600', kind: 'text-embosser', checked: false,
    sources: ['https://braillo.com/tactile-graphics/'],
    graphics: null,   // no graphics mode found on Braillo's pages (its tactile graphics are thermoform and swell-form machines)
    notes: 'No dot-graphics specification found; the 400 SR guide only has a line-spacing setting for graphics.',
  },
  swell: {
    plain: 'Swell paper', madeFor: 'paper-swell',
    name: 'Swell paper', kind: 'swell', checked: true,
    sources: [BANA_TG],
    graphics: null,   // continuous line work, no dot grid
  },
  generic: {
    plain: 'Any braille embosser (text only)', madeFor: 'paper',
    name: 'Text braille embosser', kind: 'text-embosser', checked: true,
    sources: [BANA_TG],
    graphics: null,
  },
  custom: {
    plain: 'Simple one-page braille printer', madeFor: 'paper',
    name: 'Simple one-page braille printer (30 x 20)', kind: 'text-embosser', checked: false,
    sources: ['https://github.com/sensoryapphouse/Emboss'],
    graphics: null,
    notes: 'A 30 x 20 serial preset with no named maker. Text only (R1, Paul 11 Nov 2026: no graphics until a maker is named).',
  },
};

const ALIAS = { tiger: 'viewplus', piaf: 'swell' };
export function getDevice(id) { return DEVICES[ALIAS[id] || id] || null; }

/**
 * The graphics grid of a target for a page of `cells` x `lines`.
 * Displays have a fixed pin grid. Embossers have a dot density (dots per inch, the same across and down) laid over the paper
 * of the page (6.2 mm a cell, 10 mm a line). Returns { type, across, down, dpi? } or null when the target has no dot grid.
 */
export function graphicsGrid(id, { cells = 38, lines = 25 } = {}) {
  const g = getDevice(id)?.graphics;
  if (!g) return null;
  if (g.type === 'pins') return { type: 'pins', across: g.across, down: g.down };
  return {
    type: 'dpi', dpi: g.dpi,
    across: Math.max(1, Math.round(cells * MM_PER_CELL / MM_PER_INCH * g.dpi)),
    down: Math.max(1, Math.round(lines * MM_PER_LINE / MM_PER_INCH * g.dpi)),
  };
}

for (const [id, d] of Object.entries(DEVICES)) d.id = id;

// ---- R1 / R2 (Paul, 11 Nov 2026, D-R3): the one list answers every question about an output device ----

// The five answers to "What is this braille made for?" (Settings, the template's `madeFor`). Order is the order Settings shows them.
//   paper          Paper, text only: any braille embosser; a tactile graphic is a note in the BRF
//   paper-graphics Paper with embossed graphics: then (only then) the embosser model, from graphicsModels()
//   paper-swell    Paper, the graphics on swell (microcapsule) paper
//   monarch        APH Monarch (fixed page 32 x 10)
//   dotpad         Dot Pad (fixed page 20 x 10)
export const MADE_FOR = Object.freeze(['paper', 'paper-graphics', 'paper-swell', 'monarch', 'dotpad']);

// Can this device make a tactile graphic of its own (a display's pins, an embosser's dots, swell paper's line work)? Text embossers cannot.
export function deviceHasGraphics(id) { const d = getDevice(id); return !!d && d.kind !== 'text-embosser'; }
// The "Made for" answer a device belongs to (null for an unknown id).
export function madeForOf(id) { const d = getDevice(id); return d ? d.madeFor : null; }
// The graphics-capable embosser models Settings lists under "Paper, with embossed graphics" (ViewPlus, APH, Index, Romeo), in menu order.
export function graphicsModels() { return ['aph', 'viewplus', 'index', 'romeo'].filter((id) => getDevice(id)?.kind === 'graphics-embosser'); }
// Every embosser model a settings file may carry in `embosser` (stored ids are unchanged since the models were one list).
export function paperModels() { return ['generic', 'aph', 'viewplus', 'braillo', 'index', 'romeo', 'custom'].filter((id) => !!getDevice(id)); }

/**
 * What is this document's graphics target? From its settings (`madeFor`, `embosser`):
 * 'monarch' | 'dotpad' | 'swell' | a graphics embosser model id | null (text only: a graphic is a note in the BRF).
 */
export function graphicsTargetOf(st) {
  const s = st || {};
  if (s.madeFor === 'monarch' || s.madeFor === 'dotpad') return s.madeFor;
  if (s.madeFor === 'paper-swell') return 'swell';
  if (s.madeFor === 'paper-graphics') return graphicsModels().includes(s.embosser) ? s.embosser : null;
  return null;
}

/**
 * The migration of the old build's two questions into the one (Paul, 11 Nov 2026, D-R3/R2): old `madeFor: 'paper'` with a graphics-capable `embosser`
 * (viewplus, aph, index, romeo) is 'paper-graphics'; with generic, Braillo or custom it stays 'paper'. Monarch and DotPad are unchanged, and an
 * embosser of 'monarch' or 'dotpad' is the oldest shape of the same answer. Returns { madeFor, embosser }; embosser is unchanged except that
 * 'paper-graphics' always has a graphics model.
 */
export function migrateMadeFor(madeFor, embosser, old = true) {
  let m = MADE_FOR.includes(madeFor) ? madeFor : (embosser === 'monarch' || embosser === 'dotpad' ? embosser : 'paper');
  const e = paperModels().includes(embosser) ? embosser : 'generic';
  // Only for settings written before 28 Nov 2026 (`old`): since then a text-only job can name a graphics model (Paul, 28 Nov 2026: the model list is always shown),
  // so 'paper' + a graphics model is no longer the old build's way of saying "with graphics". The callers decide `old` by the `madeForV2` mark (web/settings.mjs).
  if (old && m === 'paper' && graphicsModels().includes(e)) m = 'paper-graphics';
  return { madeFor: m, embosser: m === 'paper-graphics' && !graphicsModels().includes(e) ? 'viewplus' : e };
}

/**
 * The `embosser` value to save when the user has chosen a "Made for" answer and the model list shows `selected`. Paul, 28 Nov 2026 (replaces D-R3's
 * "the model list appears only when the answer is paper with embossed graphics"): the list is shown for every answer and holds every paper model, and the
 * model chosen is kept whatever the answer - only 'paper-graphics' reads it (graphicsTargetOf), and that answer needs a model that embosses graphics
 * (otherwise the stored graphics model, else ViewPlus). An unknown `selected` keeps the stored model, else Generic.
 */
export function embosserForMadeFor(madeFor, selected, stored) {
  const pick = paperModels().includes(selected) ? selected : (paperModels().includes(stored) ? stored : 'generic');
  if (madeFor !== 'paper-graphics') return pick;
  return graphicsModels().includes(pick) ? pick : (graphicsModels().includes(stored) ? stored : 'viewplus');
}

/**
 * Which look a graphics target is drawn in (R1): the one place that says what 'tiger', 'piaf' or 'aph' mean to the renderers
 * (tactile-svg.mjs renderTactileDotCanvas, math-plotter.mjs). Unknown ids are none of them.
 */
export function targetFlags(id) {
  const d = getDevice(id);
  const k = d ? d.id : null;
  return {
    isSwell: !!d && d.kind === 'swell',
    isMonarch: k === 'monarch',
    isDotpad: k === 'dotpad',
    isTiger: k === 'viewplus' || k === 'aph',   // ViewPlus (and APH's PixBlaster, treated like a Tiger: see its note above)
    isIndex: k === 'index',
  };
}
