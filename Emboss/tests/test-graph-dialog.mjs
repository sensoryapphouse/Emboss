// R26 (fable-review-11nov.md; BANA Tactile Graphics 2022, 6.6): the Graph dialog that replaces the one-line /plot box (and the equation's straight-away Plot button).
// It opens from Insert > Graph of an equation..., from /plot, and from an equation's Plot button (with that equation filled in). It has the functions (one a line or
// comma-separated), the x and y ranges (blank = automatic), a grid tick box and a live preview of the graph; Insert puts the graph in with its key (data-key on the SVG,
// laid out in the BRF by the formatter, 6.6.4.3); Cancel and Escape change nothing; the label is tied to every field, an error names the field (aria-invalid), focus goes
// into the dialog and back out, and an axe scan of the open dialog, light and dark, finds nothing. The graph itself (label places, ticks, plates ...) is tests/graph_bana_66.test.mjs.
// The graphics switch is on (settings.graphics) because Insert > Graph, /plot and the Plot button are behind it (R20); a second context with it off checks they are gone.
//
// Usage: node Emboss/scripts/serve.mjs 8162 &   then   [EMBOSS_ENGINE=chrome|webkit] node Emboss/tests/test-graph-dialog.mjs [port]   (SHOTS=dir keeps screenshots)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const SHOTS = process.env.SHOTS || '';
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};

const browser = await launchBrowser();
const errors = [];
const native = [];
const SETTINGS = (graphics) => JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', graphics });
try {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: scheme, locale: 'en-US' });
    await ctx.addInitScript((s) => { try { localStorage.setItem('emboss-settings', s); } catch {} }, SETTINGS(true));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('dialog', (d) => { native.push(`${d.type()}: ${d.message()}`); d.dismiss().catch(() => {}); });
    const wait = (ms) => page.waitForTimeout(ms);
    const blocks = () => page.evaluate(() => window.lastModel?.blocks || []);
    const graphics = async () => (await blocks()).filter((b) => b.type === 'graphic');
    const load = async (b) => { await page.evaluate(async (bb) => { window.markDocumentClean(); window.modelToLexical({ blocks: bb }); await window.render(); }, b); await wait(600); };
    const isOpen = () => page.evaluate(() => !!document.getElementById('graphDialog')?.open);
    const closed = async () => { await wait(250); return !(await isOpen()); };
    const previewState = () => page.evaluate(() => {
      const p = document.getElementById('graphPreview');
      const svg = p && p.querySelector('svg');
      return {
        hasSvg: !!svg, axes: !!p?.querySelector('.tactile-axes'), labels: p ? p.querySelectorAll('g.tactile-braille-label').length : 0,
        key: !!p?.querySelector('g.tactile-key'), grid: p ? p.querySelectorAll('line.grid-x').length : 0, curves: p ? p.querySelectorAll('g.tactile-curves path').length : 0,
        summary: document.getElementById('graphSummary')?.textContent || '', error: document.getElementById('graphError')?.textContent || '',
        inv: [...document.querySelectorAll('#graphDialog [aria-invalid="true"]')].map((e) => e.id), hiddenFromAt: svg?.getAttribute('aria-hidden'),
      };
    });
    const dlgState = () => page.evaluate(() => {
      const d = document.getElementById('graphDialog');
      if (!d || !d.open) return null;
      const fn = document.getElementById('graphFunctions');
      const lab = (id) => { const e = document.getElementById(id); return e && ((e.labels && e.labels[0] && e.labels[0].textContent) || e.getAttribute('aria-label') || ''); };
      return {
        title: d.querySelector('h2')?.textContent, fn: fn.value, focusInFn: document.activeElement === fn,
        labels: ['graphFunctions', 'graphXMin', 'graphXMax', 'graphYMin', 'graphYMax', 'graphGrid'].map(lab),
        grid: document.getElementById('graphGrid').checked, modal: d.matches(':modal'),
      };
    });
    const axeScan = async () => {
      if (!(await isOpen())) return ['no open dialog to scan'];
      if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
      const r = await page.evaluate(() => window.axe.run(document.getElementById('graphDialog'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }));
      return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`);
    };
    const setField = async (id, v) => { await page.fill(`#${id}`, v); await wait(450); };
    const shot = async (name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.locator('#graphDialog').screenshot({ path: `${SHOTS}/${name}-${scheme}.png` }); } };

    console.log(`=== ${ENGINE_LABEL}, ${scheme} ===`);
    await page.goto(`http://localhost:${PORT}/web/editor/index.html?tools=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.openGraphDialog === 'function', null, { timeout: 20000 });
    await wait(1500);
    await load([{ type: 'para', text: 'Graph here' }]);

    // ---------------------------------------------------------------- 1. from the Insert menu
    console.log('--- Insert > Graph of an equation ---');
    await page.click('#btnInsertMenu');
    ok('the Insert menu has "Graph of an equation" in the Graphic submenu with the other graphic items (R30)', await page.evaluate(() => { const b = document.getElementById('btnGraph'); return !!b && getComputedStyle(b).display !== 'none' && /Graph of an equation/.test(b.textContent) && b.classList.contains('fmt-graphics') && ['btnGraphic', 'btnDrawGraphic'].includes(b.previousElementSibling?.id); }));
    await page.click('#btnGraphicMenu');   // R30/R21a (fable-review-11nov.md): the graphics items are in the Graphic submenu of Insert
    await page.click('#btnGraph');
    await wait(500);
    let st = await dlgState();
    ok('it opens the Graph dialog (modal), no native prompt', !!st && st.modal && native.length === 0, { st, native });
    ok('... titled, with the example function in the box, all selected, focus in it', !!st && /Graph of an equation/.test(st.title) && st.fn === 'x^2 - 4' && st.focusInFn, st);
    ok('... every field has a visible label or an aria-label', !!st && st.labels.every((l) => l.trim().length > 3), st && st.labels);
    ok('... the grid box starts ticked (paper has a grid, 6.6.1.1)', !!st && st.grid);
    let pv = await previewState();
    ok('... a preview of the graph is there at once: axes, braille labels, the curve, the grid', pv.hasSvg && pv.axes && pv.labels >= 6 && pv.curves === 1 && pv.grid >= 2, pv);
    ok('... one function: no key', !pv.key);
    ok('... a text summary for screen readers says the range', /Graph of y = x\^2 - 4\. x from -?\d+ to \d+, y from -?\d+ to \d+/.test(pv.summary), pv.summary);
    ok('... the drawing itself is hidden from screen readers (the summary stands for it)', pv.hiddenFromAt === 'true');
    await shot('graph-single');
    { const v = await axeScan(); ok(`... axe finds nothing in the open dialog (${scheme})`, v.length === 0, v); }

    // two functions: the key
    await setField('graphFunctions', 'x^2 - 4\n2x + 1');
    pv = await previewState();
    ok('two functions (one per line): two curves and a key above the graph', pv.curves === 2 && pv.key, pv);
    await setField('graphFunctions', 'x^2 - 4, 2x + 1');
    pv = await previewState();
    ok('... the same with commas', pv.curves === 2 && pv.key, pv);
    await shot('graph-two');
    // a function that is not one
    await setField('graphFunctions', 'hello there');
    pv = await previewState();
    ok('a line that is not an expression in x: an error naming it, the field marked, the preview cleared', /hello there/.test(pv.error) && pv.inv.includes('graphFunctions') && !pv.hasSvg, pv);
    await page.click('#graphInsert');
    await wait(300);
    ok('... Insert is refused and the dialog stays open, with the focus on the field', (await isOpen()) && await page.evaluate(() => document.activeElement?.id === 'graphFunctions') && (await graphics()).length === 0);
    await setField('graphFunctions', '');
    pv = await previewState();
    ok('nothing typed: asks for a function', /at least one function/.test(pv.error), pv);
    await setField('graphFunctions', 'x^2 - 4, 2x + 1');

    // ranges
    await setField('graphXMin', '-3');
    pv = await previewState();
    ok('one end of a range only: an error that says both are needed, on the other field', /both ends of the x range/.test(pv.error) && pv.inv.includes('graphXMax'), pv);
    await setField('graphXMax', '3');
    await setField('graphYMin', '-6');
    await setField('graphYMax', '8');
    pv = await previewState();
    ok('both ranges given: the preview follows them (x from -3 to 3, y from -6 to 8)', !pv.error && /x from -3 to 3, y from -6 to 8/.test(pv.summary), pv);
    await setField('graphYMax', '-9');
    pv = await previewState();
    ok('a range the wrong way round: an error', /smaller number to a larger/.test(pv.error), pv);
    await setField('graphYMax', 'abc');
    pv = await previewState();
    ok('a range that is not a number: an error', /must be numbers/.test(pv.error), pv);
    await setField('graphYMax', '8');
    // grid
    await page.uncheck('#graphGrid'); await wait(450);
    pv = await previewState();
    ok('grid off: the preview has no grid lines', pv.grid === 0 && pv.axes, pv);
    await page.check('#graphGrid'); await wait(450);
    pv = await previewState();
    ok('grid on: it has them again', pv.grid >= 2, pv);

    // Escape changes nothing
    await page.keyboard.press('Escape');
    ok('Escape closes the dialog', await closed());
    ok('... and nothing was inserted', (await graphics()).length === 0);
    ok('... and focus is back on the Insert button', await page.evaluate(() => document.activeElement?.id === 'btnInsertMenu'));

    // Insert
    await page.click('#btnInsertMenu'); await page.click('#btnGraphicMenu'); await page.click('#btnGraph'); await wait(500);   // R30: via the Graphic submenu
    st = await dlgState();
    ok('reopened: back to the example, the ranges are blank (nothing is remembered from the cancelled go)', !!st && st.fn === 'x^2 - 4' && await page.evaluate(() => ['graphXMin', 'graphXMax', 'graphYMin', 'graphYMax'].every((id) => document.getElementById(id).value === '')));
    await setField('graphFunctions', 'x^2 - 4, 2x + 1');
    await page.click('#graphInsert');
    ok('Insert closes the dialog', await closed());
    await wait(1200);
    let gs = await graphics();
    ok('... and puts one graph in the document', gs.length === 1, gs.length);
    const g = gs[0] || {};
    ok('... which is the paper graph: axes, braille labels, two curves', /tactile-axes/.test(g.svg || '') && (g.svg.match(/tactile-braille-label/g) || []).length >= 6 && (g.svg.match(/<path/g) || []).length >= 2);
    ok('... carries its key (data-key: two line entries)', (() => { try { const m = /data-key="([^"]*)"/.exec(g.svg); return JSON.parse(m[1].replace(/&quot;/g, '"')).length === 2; } catch { return false; } })());
    ok('... and the BRF has the key: a "Key:" note, then a line sample and the text of each of the two lines (6.6.4.3, 5.8.4.3)', await page.evaluate(() => { const b = window.lastBrf || ''; return /@\.<,KEY3/.test(b) && (b.match(/^[- ]{4} ;Y/gm) || []).length === 2; }), await page.evaluate(() => (window.lastBrf || '').slice(0, 500)));
    // Cleanup batch item 1 (BANA 2022 6.6.2.1): this graph crosses the axes, so its axis numbers have no numeric indicators and the note that says so is in the BRF's transcriber's note ("Numeric indicators are omitted from the numbers on the axes of this graph.")
    ok('... carries the numeric-indicator note on the SVG (data-note) and the BRF holds it in the graphic\'s transcriber\'s note', /data-note="/.test(g.svg || '') && await page.evaluate(() => /,NUM\]IC\s+9DICATORS >E OMITT\$ F ! NUMB\]S ON\s+! AXES/.test(window.lastBrf || '')), await page.evaluate(() => (window.lastBrf || '').slice(0, 400)));
    ok('... with the caret back in the document', await page.evaluate(() => !!document.activeElement?.closest?.('#editor')));
    ok('... title and description say what it is', /Graph of y = x\^2 - 4 and y = 2x \+ 1/.test(g.title || '') && /Graph of/.test(g.alt || ''), { title: g.title, alt: g.alt });
    await page.screenshot({ path: SHOTS ? `${SHOTS}/editor-graph-${scheme}.png` : undefined }).catch(() => {});

    // ---------------------------------------------------------------- 2. from /plot
    console.log('--- /plot ---');
    await load([{ type: 'para', text: 'Plot here' }]);
    await page.click('#editor p, #editor [data-lexical-text]');
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await page.keyboard.type('/plot'); await wait(400);
    ok('the slash menu lists it as "Graph of an equation…"', await page.evaluate(() => /Graph of an equation/.test(document.getElementById('slashList')?.textContent || '')));
    await page.keyboard.press('Enter'); await wait(500);
    st = await dlgState();
    ok('/plot opens the Graph dialog (and not the one-line box)', !!st && st.fn === 'x^2 - 4' && !(await page.evaluate(() => !!document.getElementById('askTextDialog')?.open)) && native.length === 0, { st, native });
    await page.keyboard.press('Escape');
    ok('Escape closes it, nothing is plotted', (await closed()) && (await graphics()).length === 0);
    ok('... and focus is back in the editor', await page.evaluate(() => !!document.activeElement?.closest?.('#editor')));
    await page.keyboard.press('Enter'); await page.keyboard.type('/plot'); await wait(400); await page.keyboard.press('Enter'); await wait(500);
    await setField('graphFunctions', '\\sin(x)');
    await page.keyboard.press('Enter'); await wait(300);   // Enter in the textarea is a new line, not Insert
    ok('Enter in the function box adds a line, it does not insert', (await isOpen()) && (await graphics()).length === 0);
    await page.fill('#graphFunctions', '\\sin(x)'); await wait(400);
    await page.click('#graphXMin'); await page.keyboard.press('Enter'); await wait(500);   // Enter in a range field submits
    ok('Enter in a range field inserts the graph (as Enter does in the editor\'s other dialogs)', (await closed()) && (await graphics()).length === 1);

    // ---------------------------------------------------------------- 3. from an equation's Plot button
    console.log("--- an equation's Plot button ---");
    await load([{ type: 'para', text: 'Before' }, { type: 'math', latex: 'y=x^2-4', mathml: '' }, { type: 'para', text: 'After.' }]);
    await page.locator('#editor math-field').first().hover();
    await wait(400);
    const plotBtn = page.locator('#editor .math-plot-btn').first();
    ok('a plottable equation shows its Plot button', await plotBtn.isVisible().catch(() => false));
    await plotBtn.click();
    await wait(500);
    st = await dlgState();
    ok('the Plot button opens the Graph dialog with that equation filled in', !!st && /x\^2-4|x\^\{2\}-4|x\^2 - 4/.test(st.fn) && !(await graphics()).length, st);
    pv = await previewState();
    ok('... and the preview shows it', pv.hasSvg && pv.curves === 1, pv);
    await page.click('#graphInsert');
    ok('Insert puts the graph right after the equation\'s paragraph', await (async () => { await closed(); await wait(1000); const b = await blocks(); const i = b.findIndex((x) => x.type === 'graphic'); return i > 0 && b.slice(0, i).some((x) => x.type === 'math' || /x/.test(JSON.stringify(x))) && b[i - 1] && b[i - 1].type !== 'graphic'; })(), (await blocks()).map((b) => b.type));

    ok(`no native dialog appeared at all (${scheme})`, native.length === 0, native);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 4. the graphics switch off: no way in
  {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'light', locale: 'en-US' });
    await ctx.addInitScript((s) => { try { localStorage.setItem('emboss-settings', s); } catch {} }, SETTINGS(false));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://localhost:${PORT}/web/editor/index.html?tools=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    console.log(`=== ${ENGINE_LABEL}, graphics switch off ===`);
    await page.click('#btnInsertMenu');
    ok('graphics off: Insert > Graph of an equation is not shown', await page.evaluate(() => getComputedStyle(document.getElementById('btnGraph')).display === 'none'));
    await page.keyboard.press('Escape');
    ok('... and the dialog cannot be opened', await page.evaluate(() => window.openGraphDialog() === false && !document.getElementById('graphDialog').open));
    await ctx.close();
  }
  // ---------------------------------------------------------------- 5. the Monarch preview of a graph is the plotter's own 96 x 40 pins (R26; before, a narrow V with no axes)
  {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'light', locale: 'en-US' });
    await ctx.addInitScript((s) => { try { localStorage.setItem('emboss-settings', s); } catch {} }, JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', graphics: true, transcriberTools: true, madeFor: 'monarch' }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://localhost:${PORT}/web/editor/index.html?tools=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    console.log(`=== ${ENGINE_LABEL}, Monarch preview ===`);
    await page.evaluate(async () => { window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Graph:' }] }); await window.render(); });
    await page.evaluate(() => window.plotAndInsertGraph('x^2 - 4'));
    await page.waitForFunction(() => !!document.querySelector('#braille canvas.tactile-dot-canvas'), null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const pins = await page.evaluate(() => {
      const c = document.querySelector('#braille canvas.tactile-dot-canvas');
      const g = c.getContext('2d'), sx = c.width / 96, sy = c.height / 40;
      const rows = new Array(40).fill(0), cols = new Array(96).fill(0);
      for (let r = 0; r < 40; r++) for (let k = 0; k < 96; k++) {
        const d = g.getImageData(Math.floor((k + 0.5) * sx), Math.floor((r + 0.5) * sy), 1, 1).data;
        if (d[0] > 200 && d[1] > 200 && d[2] > 200) { rows[r]++; cols[k]++; }   // a raised pin is silver (#f1f5f9) on the dark display
      }
      return { widest: Math.max(...rows), tallest: Math.max(...cols), total: rows.reduce((a, b) => a + b, 0), badge: document.querySelector('#braille .hardware-badge')?.textContent };
    });
    ok('the Monarch preview shows the whole graph: a row of raised pins nearly the width of the display (the x-axis) and a column of them (the y-axis)', pins.widest >= 60 && pins.tallest >= 28, pins);
    ok('... and it is the Monarch preview', /Monarch/.test(pins.badge || ''), pins.badge);
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(`\n${ENGINE_LABEL}: ${pass} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(' -', f.name); process.exit(1); }
