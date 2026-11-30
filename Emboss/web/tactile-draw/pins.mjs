// Tactile drawing tool: drawing for a pin display (Paul, 14 Nov 2026, "3. YES": a pin-display mode for the drawing tool).
//
// A drawing is made in millimetres for paper. A Monarch (96 x 40 pins) or a Dot Pad (60 x 40) shows it by fitting the drawing to its pins
// (format/tactile-display.mjs rasterizeSvgTo...Cells, the same code the previews and the devices use), and fine lines or crowded detail can come
// out broken or merged. In the Pins view the user starts from that fitted picture and raises or lowers single pins; pins set by hand are saved
// with the drawing (svg-io.mjs writes data-<display>-matrix and data-<display>-pins="hand"), and from then on the previews and the device show
// exactly those pins, as they do for a graphic from the tactile graphics library.
//
// The pins are kept as hex, 2 x 4 pins to a byte (format/tactile-library.mjs packPins / unpackPins).
import { DISPLAY_PINS, packPins, unpackPins, raisedPins, pinsPreviewSvg } from '../../format/tactile-library.mjs';

export { DISPLAY_PINS };
const grid = (display) => { const g = DISPLAY_PINS[display]; if (!g) throw new Error(`not a pin display: ${display}`); return g; };
const toRows = (g) => g.map((r) => Array.from(r).join(''));

/** All pins lowered. */
export function emptyPins(display) { const { across, down } = grid(display); return packPins(Array.from({ length: down }, () => '0'.repeat(across))); }
/** 1 if the pin at column x, row y (from 0, top left) is raised. */
export function pinAt(hex, display, x, y) { const { across, down } = grid(display); return unpackPins(hex, across, down)[y][x] ? 1 : 0; }
/** The pins with the one at (x, y) set to `on`. */
export function setPin(hex, display, x, y, on) {
  const { across, down } = grid(display);
  if (!(x >= 0 && x < across && y >= 0 && y < down)) throw new Error(`pin ${x}, ${y} is outside the ${across} x ${down} grid`);
  const g = unpackPins(hex, across, down);
  g[y][x] = on ? 1 : 0;
  return packPins(toRows(g));
}
export function togglePin(hex, display, x, y) { return setPin(hex, display, x, y, !pinAt(hex, display, x, y)); }
export function raisedCount(hex) { return raisedPins(hex); }
/** "Column 3, row 12: raised" - what a screen reader hears as the pin cursor moves. */
export function describePin(hex, display, x, y) { return `Column ${x + 1}, row ${y + 1}: ${pinAt(hex, display, x, y) ? 'raised' : 'lowered'}`; }

/** The drawing fitted to the display's pins, exactly as the previews and the device fit it when no pins are set by hand. Browser only. */
export async function fitPins(svgNoPins, display) {
  const td = await import('../../format/tactile-display.mjs');
  const bytes = display === 'monarch' ? await td.rasterizeSvgToMonarchCells(svgNoPins) : await td.rasterizeSvgToDotPadCells(svgNoPins);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The Pins view: the grid, a pin cursor (arrow keys; Shift moves 4), Space or Enter or a click raises or lowers a pin, and what the pins are.
 * `host` = { display, label, get(): { hex, hand }, set(hex), fit(): Promise<hex>, announce(msg) }. Returns { el, render(), focus() }.
 */
export function createPinEditor(host, h) {
  const { across, down } = grid(host.display);
  let cx = 0, cy = 0;
  const pic = h('div', { class: 'td-pins-grid', tabindex: '0', role: 'application', 'aria-roledescription': 'pin grid',
    'aria-label': `${host.label} pins, ${across} by ${down}. Arrow keys move; Space raises or lowers the pin.` });
  const info = h('p', { class: 'td-pins-info', role: 'status' });
  const stale = h('p', { class: 'td-pins-stale', hidden: true });
  const btnFit = h('button', { type: 'button', class: 'td-btn', text: 'Fit the pins to the drawing again', onclick: async () => {
    const hex = await host.fit(); host.set(hex, false); render(); host.announce(`The pins were fitted to the drawing again: ${raisedCount(hex)} raised. They are no longer set by hand.`);
  } });
  const btnClear = h('button', { type: 'button', class: 'td-btn', text: 'Lower all pins', onclick: () => { host.set(emptyPins(host.display), true); render(); host.announce('All pins lowered.'); } });
  const el = h('section', { class: 'td-pins', 'aria-label': `Pins on the ${host.label}` },
    h('p', { class: 'td-note', text: `The drawing as the ${host.label} raises it (${across} x ${down} pins). Click a pin, or move with the arrow keys and press Space, to raise or lower it. Pins you change are saved with the drawing and used on the display instead of fitting the drawing.` }),
    pic, info, stale, h('div', { class: 'td-group' }, btnFit, btnClear));

  function render() {
    const { hex, hand, outOfDate } = host.get();
    pic.innerHTML = pinsPreviewSvg(hex, across, down)
      .replace('</svg>', `<rect class="td-pin-cursor" x="${cx + 0.05}" y="${cy + 0.05}" width="0.9" height="0.9" fill="none" stroke="currentColor" stroke-width="0.12"/></svg>`);
    info.textContent = `${raisedCount(hex)} pins raised. ${hand ? 'Set by hand: the display shows exactly these pins.' : 'Fitted from the drawing (nothing changed by hand yet).'}`;
    stale.hidden = !(hand && outOfDate);
    stale.textContent = 'The drawing has changed since these pins were set by hand. Check them, or fit them to the drawing again.';
  }
  const flip = () => { const { hex } = host.get(); host.set(togglePin(hex, host.display, cx, cy), true); render(); host.announce(describePin(host.get().hex, host.display, cx, cy)); };
  pic.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 4 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault(); e.stopPropagation();
      cx = Math.max(0, Math.min(across - 1, cx + moves[e.key][0])); cy = Math.max(0, Math.min(down - 1, cy + moves[e.key][1]));
      render(); host.announce(describePin(host.get().hex, host.display, cx, cy));
    } else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); flip(); }
    else if (e.key === 'Home') { e.preventDefault(); e.stopPropagation(); cx = 0; render(); host.announce(describePin(host.get().hex, host.display, cx, cy)); }
    else if (e.key === 'End') { e.preventDefault(); e.stopPropagation(); cx = across - 1; render(); host.announce(describePin(host.get().hex, host.display, cx, cy)); }
  });
  pic.addEventListener('click', (e) => {
    const svg = pic.querySelector('svg'); if (!svg) return;
    const r = svg.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * across), y = Math.floor(((e.clientY - r.top) / r.height) * down);
    if (x < 0 || y < 0 || x >= across || y >= down) return;
    cx = x; cy = y; flip(); pic.focus();
  });
  return { el, render, focus: () => pic.focus() };
}
