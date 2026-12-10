// The drawing tool's Pins view (Paul, 14 Nov 2026, "3. YES": a pin-display mode for the drawing tool; web/tactile-draw/pins.mjs).
//   - offered only when the document is made for a Monarch or a Dot Pad, named for that display;
//   - it starts from the drawing fitted to the display's pins (what the display showed before);
//   - single pins are raised or lowered by click or keyboard (arrow keys, Space), with each pin named for a screen reader;
//   - pins set by hand are saved with the drawing, and the block the previews and devices read carries exactly those pins;
//   - after the drawing changes, the view says the hand-set pins may be out of date; "Fit the pins to the drawing again" drops them;
//   - axe finds nothing on the view.
// Usage: node Emboss/scripts/serve.mjs 8166 &   then   node Emboss/tests/test-tactile-draw-pins.mjs [port]      (EMBOSS_ENGINE=webkit for Safari's engine)
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';
import { unpackPins } from '../format/tactile-library.mjs';
import { precomputedPinGrid } from '../format/tactile-svg.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8166);
const BASE = `http://localhost:${PORT}`;
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const browser = await launchBrowser();
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 40, lines: 25, graphics: true, transcriberTools: true };

const open = async (madeFor) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('tp')) { sessionStorage.setItem('tp', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); } } catch {} }, { ...BASE_SET, madeFor });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.openTactileDrawing === 'function' && typeof window.lastBrf === 'string' && window.lastBrf.length > 0, null, { timeout: 60000 });
  await page.evaluate(async () => { window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Pins.' }] }); await window.render(); });
  return { ctx, page, errors };
};
const openTool = async (page, editKey = false) => {
  await page.evaluate((k) => { if (k) [...document.querySelectorAll('#editor .doc-graphic-block .graphic-context-btn')].find((b) => /Edit drawing/.test(b.textContent)).click(); else window.openTactileDrawing(); }, editKey);
  await page.waitForSelector('#tactileDrawDialog[open]', { timeout: 20000 }); await page.waitForTimeout(400);
};
const addLine = (page, y, name) => page.evaluate(([yy, nm]) => { const td = document.getElementById('tactileDrawDialog')._td; td.doc.add({ id: nm, kind: 'line', name: nm, visible: true, locked: false, x1: 20, y1: yy, x2: 200, y2: yy, line: 'thick' }); }, [y, name]);
const pinsButton = (page) => page.evaluate(() => [...document.querySelectorAll('#tactileDrawDialog .td-btn')].find((b) => /pins$/.test(b.textContent))?.textContent || null);
const pinsView = (page) => page.evaluate(() => {
  const w = document.querySelector('#tactileDrawDialog .td-pins-wrap');
  const p = w && w.querySelector('.pins-preview path[stroke-width="0.78"]');
  return { shown: !!w && !w.hidden, raised: p ? p.getAttribute('d').split('M').length - 1 : 0, info: w?.querySelector('.td-pins-info')?.textContent || '', stale: !!w && !w.querySelector('.td-pins-stale').hidden, viewBox: w?.querySelector('.pins-preview')?.getAttribute('viewBox') };
});
const save = async (page) => {
  await page.click('#tactileDrawDialog .td-btn.primary');
  await page.waitForFunction(() => !document.getElementById('tactileDrawDialog')?.open, null, { timeout: 20000 });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(600);
};
const blockSvg = (page) => page.evaluate(() => (window.lastModel.blocks || []).find((b) => b.type === 'graphic')?.svg || '');

console.log(`--- The drawing tool's Pins view [${ENGINE_LABEL}] ---`);

// paper: no Pins view
{
  const { ctx, page, errors } = await open('paper-swell');
  await openTool(page);
  ok('on paper the drawing tool offers no Pins view', (await pinsButton(page)) === null);
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

// the Dot Pad
{
  const { ctx, page, errors } = await open('dotpad');
  await openTool(page);
  ok('for a Dot Pad document: "Show as Dot Pad pins"', (await pinsButton(page)) === 'Show as Dot Pad pins');
  await addLine(page, 60, 'top'); await addLine(page, 150, 'bottom');
  await page.click('#tactileDrawDialog .td-btn[aria-pressed]:is(:not([data-tool]))>> text=Show as Dot Pad pins').catch(async () => page.evaluate(() => [...document.querySelectorAll('#tactileDrawDialog .td-btn')].find((b) => b.textContent === 'Show as Dot Pad pins').click()));
  await page.waitForFunction(() => document.querySelector('#tactileDrawDialog .td-pins-wrap .pins-preview'), null, { timeout: 15000 }); await page.waitForTimeout(300);
  let v = await pinsView(page);
  ok('the Pins view shows the drawing fitted to the 60 x 40 pins, not yet set by hand', v.shown && v.viewBox === '0 0 60 40' && v.raised > 10 && /Fitted from the drawing/.test(v.info), v);
  const fitted = v.raised;
  // the keyboard: to column 3, row 2, raise it
  await page.focus('#tactileDrawDialog .td-pins-grid');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(150);   // the status line is filled 30 ms after a key (so a screen reader hears each change)
  const said = await page.evaluate(() => document.getElementById('tdStatus').textContent);
  await page.keyboard.press('Space'); await page.waitForTimeout(150);
  v = await pinsView(page);
  ok('arrow keys move the pin cursor and each pin is named', /^Column 3, row 2: (lowered|raised)$/.test(said), said);
  ok('Space raises the pin: one more raised, and the pins are now set by hand', v.raised === fitted + 1 && /Set by hand/.test(v.info), v);
  ok('the keyboard stays on the pin grid', await page.evaluate(() => document.activeElement.classList.contains('td-pins-grid')));
  // a click lowers a pin that is raised: find one
  const at = await page.evaluate(() => { const r = document.querySelector('#tactileDrawDialog .td-pins-grid svg').getBoundingClientRect(); return { x: r.left + (2.5 / 60) * r.width, y: r.top + (1.5 / 40) * r.height }; });
  await page.mouse.click(at.x, at.y); await page.waitForTimeout(150);
  v = await pinsView(page);
  ok('a click on the pin lowers it again', v.raised === fitted, v);
  await page.keyboard.press('Space'); await page.waitForTimeout(150);   // and raise it again
  const handRaised = (await pinsView(page)).raised;
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const ax = await page.evaluate(() => window.axe.run(document.getElementById('tactileDrawDialog'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }).then((r) => r.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join('; ')}`)));
  ok('axe (WCAG 2 A/AA): nothing on the Pins view', ax.length === 0, ax);
  await save(page);
  let svg = await blockSvg(page);
  ok('saved: the drawing carries the hand-set pins, marked as set by hand', /data-dotpad-pins="hand"/.test(svg) && /data-dotpad-matrix="[0-9a-f]{600}"/.test(svg));
  const grid = precomputedPinGrid(svg, 'dotpad');
  ok('the block the previews and the Dot Pad read has exactly those pins, with the raised pin at column 3, row 2', !!grid && grid[1][2] === 1 && grid.reduce((n, r) => n + r.reduce((a, b) => a + b, 0), 0) === handRaised);
  // edit again: the pins are still set by hand; change the drawing and they are flagged
  await openTool(page, true);
  await page.evaluate(() => [...document.querySelectorAll('#tactileDrawDialog .td-btn')].find((b) => b.textContent === 'Show as Dot Pad pins').click());
  await page.waitForFunction(() => document.querySelector('#tactileDrawDialog .td-pins-wrap .pins-preview'), null, { timeout: 15000 }); await page.waitForTimeout(300);
  v = await pinsView(page);
  ok('reopened: the hand-set pins are there, and not out of date', v.raised === handRaised && /Set by hand/.test(v.info) && !v.stale, v);
  await page.evaluate(() => [...document.querySelectorAll('#tactileDrawDialog .td-btn')].find((b) => b.textContent === 'Show as Dot Pad pins').click());   // back to the drawing
  await addLine(page, 220, 'later');
  await page.evaluate(() => { const d = document.getElementById('tactileDrawDialog'); [...d.querySelectorAll('.td-btn')].find((b) => b.textContent === 'Show as Dot Pad pins').click(); });
  await page.waitForTimeout(400);
  v = await pinsView(page);
  ok('after the drawing changes, the view says the hand-set pins may be out of date', v.stale, v);
  await page.evaluate(() => [...document.querySelectorAll('#tactileDrawDialog .td-pins .td-btn')].find((b) => /Fit the pins/.test(b.textContent)).click());
  await page.waitForTimeout(600);
  v = await pinsView(page);
  ok('"Fit the pins to the drawing again": fitted, no longer set by hand, not out of date', /Fitted from the drawing/.test(v.info) && !v.stale && v.raised > 10, v);
  await save(page);
  svg = await blockSvg(page);
  ok('saved after fitting again: no pins kept with the drawing (they are fitted, as for any drawing)', !/data-dotpad-(matrix|pins)/.test(svg));
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

// the Monarch
{
  const { ctx, page, errors } = await open('monarch');
  await openTool(page);
  ok('for a Monarch document: "Show as Monarch pins", on its 96 x 40 grid', (await pinsButton(page)) === 'Show as Monarch pins');
  await addLine(page, 100, 'm');
  await page.evaluate(() => [...document.querySelectorAll('#tactileDrawDialog .td-btn')].find((b) => b.textContent === 'Show as Monarch pins').click());
  await page.waitForFunction(() => document.querySelector('#tactileDrawDialog .td-pins-wrap .pins-preview'), null, { timeout: 15000 });
  ok('the Monarch grid is 96 x 40', (await pinsView(page)).viewBox === '0 0 96 40');
  await page.focus('#tactileDrawDialog .td-pins-grid'); await page.keyboard.press('Space'); await page.waitForTimeout(150);
  await save(page);
  const svg = await blockSvg(page);
  ok('saved with the Monarch pins set by hand (pin 1, 1 raised)', /data-monarch-pins="hand"/.test(svg) && precomputedPinGrid(svg, 'monarch')[0][0] === 1);
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

await browser.close();
console.log(`\n=== The drawing tool's Pins view [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) { for (const f of failures) console.error(`  ✖ ${f.name}`); process.exit(1); }
