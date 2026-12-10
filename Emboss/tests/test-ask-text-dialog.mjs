// R8 (fable-review-11nov): no browser prompt boxes. The three window.prompt calls in the editor (a tactile graphic's "+ Label",
// a picture's custom type word; the /plot command's function box is now the Graph dialog, R26) are replaced by one proper dialog (#askTextDialog, askText()).
// For each of the three: the dialog opens and no native dialog ever appears; typing + Enter gives the result the prompt gave;
// Escape cancels with no change; focus goes into the field with its text selected and returns to where it was. An axe scan of the
// open dialog, light and dark. Transcriber tools are on (?tools=1) for the picture type, and the graphics switch is on (settings.graphics) because the graphic
// and plot commands are behind it (Paul, 11 Nov 2026, R20).
//
// Usage: node Emboss/scripts/serve.mjs 8154 &   then   [EMBOSS_ENGINE=chrome|webkit] node Emboss/tests/test-ask-text-dialog.mjs [port]
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><circle cx="150" cy="100" r="40"/></svg>';

const browser = await launchBrowser();
const errors = [];
const native = [];
try {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: scheme, locale: 'en-US' });
    await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', graphics: true, transcriberTools: true })); } catch {} });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('dialog', (d) => { native.push(`${d.type()}: ${d.message()}`); d.dismiss().catch(() => {}); });
    const wait = (ms) => page.waitForTimeout(ms);
    const blocks = () => page.evaluate(() => window.lastModel?.blocks || []);
    const settle = async () => { let prev = null; for (let k = 0; k < 15; k++) { await wait(250); const t = JSON.stringify((await blocks()).map((b) => [b.type, b.figureType || '', (b.svg || '').length])); if (t === prev) return t; prev = t; } return prev; };
    const load = async (b) => { await page.evaluate(async (bb) => { window.markDocumentClean(); window.modelToLexical({ blocks: bb }); await window.render(); }, b); await wait(600); };
    const dlgState = () => page.evaluate(() => {
      const d = document.getElementById('askTextDialog');
      if (!d || !d.open) return null;
      const inp = d.querySelector('input');
      const lab = inp && (inp.labels?.[0]?.textContent || '');
      const active = document.activeElement;
      return { title: d.querySelector('h2')?.textContent, label: lab, value: inp?.value, focusInInput: active === inp, selected: !!inp && inp.selectionStart === 0 && inp.selectionEnd === inp.value.length };
    });
    const closed = async () => { await wait(200); return page.evaluate(() => !document.getElementById('askTextDialog')?.open); };
    const axeScan = async () => {
      if (!(await page.evaluate(() => !!document.getElementById('askTextDialog')?.open))) return ['no open dialog to scan'];
      if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
      const r = await page.evaluate(() => window.axe.run(document.getElementById('askTextDialog'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }));
      return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`);
    };
    const fieldValueAfterEnter = async (text) => {
      await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace');   // (Ctrl+A is "line start" in a Mac field)
      if (await page.evaluate(() => document.getElementById('askTextInput').value !== '')) throw new Error('the field was not emptied');
      await page.keyboard.type(text); await page.keyboard.press('Enter');
    };

    console.log(`=== ${ENGINE_LABEL}, ${scheme} ===`);
    await page.goto(`http://localhost:${PORT}/web/editor/index.html?tools=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 20000 });
    await wait(1500);

    // ---------------------------------------------------------------- 1. a tactile graphic's "+ Label"
    console.log('--- tactile graphic: + Label ---');
    await load([{ type: 'para', text: 'Before.' }, { type: 'graphic', svg: SVG, alt: 'A circle' }]);
    const labelBtn = '#editor .graphic-context-btn:has-text("Label")';
    const labelBtnOk = await page.locator(labelBtn).first().isVisible().catch(() => false);
    ok('the graphic card has a Label button', labelBtnOk);
    const svgLen0 = (await blocks()).find((b) => b.type === 'graphic')?.svg?.length || 0;
    await page.locator(labelBtn).first().focus();
    await page.locator(labelBtn).first().click();
    await wait(300);
    let st = await dlgState();
    ok('Label opens the dialog (no native prompt)', !!st && native.length === 0, { st, native });
    ok('... it has a visible label tied to the field and a title', !!st && st.label.trim().length > 3 && st.title.trim().length > 2, st);
    ok('... the field holds the default "Feature", all selected, with focus in it', !!st && st.value === 'Feature' && st.focusInInput && st.selected, st);
    if (scheme === 'light' || scheme === 'dark') { const v = await axeScan(); ok(`... axe finds nothing in the open dialog (${scheme})`, v.length === 0, v); }
    await page.keyboard.press('Escape');
    ok('Escape closes it', await closed());
    ok('... and changes nothing (cancel does nothing)', ((await blocks()).find((b) => b.type === 'graphic')?.svg?.length || 0) === svgLen0);
    ok('... and focus is back on the Label button', await page.evaluate(() => /Label/.test(document.activeElement?.textContent || '')));
    await page.locator(labelBtn).first().click();
    await wait(300);
    await fieldValueAfterEnter('Vertex');
    await settle();
    const g1 = (await blocks()).find((b) => b.type === 'graphic');
    ok('typing "Vertex" + Enter adds that label to the graphic, as the prompt did', !!g1 && g1.svg.length > svgLen0 && /Vertex/.test(g1.svg), g1 && g1.svg.slice(-300));
    ok('... and the dialog is closed', await closed());
    // empty text: today's prompt returned "" and did nothing
    await wait(1500); await settle();   // the first label's braille cells are drawn a moment later
    const svgLen1 = ((await blocks()).find((b) => b.type === 'graphic')?.svg?.length) || 0;
    await page.locator(labelBtn).first().click();
    await wait(300);
    await fieldValueAfterEnter('');
    await settle();
    { const g2 = (await blocks()).find((b) => b.type === 'graphic'); ok('an empty label adds nothing (as before)', (g2?.svg?.length || 0) === svgLen1, { svgLen1, now: g2?.svg?.length, tail: g2?.svg?.slice(-250), dlg: await dlgState() }); }

    // ---------------------------------------------------------------- 2. a picture's custom type word
    console.log('--- picture: Other… type word ---');
    await load([{ type: 'para', text: 'Before.' }, { type: 'graphic', src: PNG, alt: 'A grey square' }]);
    const sel = '#editor .doc-image-type-select';
    ok('the picture card has the type list (Transcriber tools on)', await page.locator(sel).first().isVisible().catch(() => false));
    await page.locator(sel).first().selectOption('__other__');
    await wait(300);
    st = await dlgState();
    ok('choosing Other… opens the dialog (no native prompt)', !!st && native.length === 0, { st, native });
    ok('... with a label, an empty field, and focus in it', !!st && st.label.trim().length > 3 && st.value === '' && st.focusInInput, st);
    { const v = await axeScan(); ok(`... axe finds nothing (${scheme})`, v.length === 0, v); }
    await page.keyboard.press('Escape');
    ok('Escape closes it', await closed());
    ok('... the list goes back to the default and the picture is unchanged', await page.evaluate(() => document.querySelector('#editor .doc-image-type-select').value === '') && !(await blocks()).find((b) => b.type === 'graphic')?.figureType);
    ok('... and focus is back on the type list', await page.evaluate(() => document.activeElement?.classList?.contains('doc-image-type-select')));
    await page.locator(sel).first().selectOption('__other__');
    await wait(300);
    await fieldValueAfterEnter('  Portrait ');
    await settle();
    ok('typing "  Portrait " + Enter sets the type word "Portrait" (trimmed), as before', (await blocks()).find((b) => b.type === 'graphic')?.figureType === 'Portrait', await blocks());

    // ---------------------------------------------------------------- 3. the /plot command (R26: it is no longer a one-line box)
    // R26, fable-review-11nov.md; BANA TG 2022 §6.6: /plot opens the Graph dialog (#graphDialog: functions, x and y range, grid, preview), tested in tests/test-graph-dialog.mjs.
    // What stays true here: it is not the one-line box, and no native prompt appears.
    console.log('--- /plot ---');
    await load([{ type: 'para', text: 'Plot here' }]);
    await page.click('#editor p, #editor [data-lexical-text]');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/plot');
    await wait(400);
    await page.keyboard.press('Enter');
    await wait(500);
    ok('/plot opens the Graph dialog (R26), not this one-line box, and no native prompt', await page.evaluate(() => !!document.getElementById('graphDialog')?.open && !document.getElementById('askTextDialog')?.open) && native.length === 0, native);
    await page.keyboard.press('Escape');
    await wait(300);

    ok(`no native dialog appeared at all (${scheme})`, native.length === 0, native);
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(`\n${ENGINE_LABEL}: ${pass} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(' -', f.name); process.exit(1); }
