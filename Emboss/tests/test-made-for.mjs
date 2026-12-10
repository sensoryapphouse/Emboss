// R1 (one list of output devices) and R2 (one output question); Emboss/docs/fable-review-11nov.md; Paul, 11 Nov 2026, D-R3; Paul, 4 Dec 2026: the question is
// "Braille device", one list for what were "What is this braille made for?" and "Embosser model" - the text-only embossers, the graphics embossers, swell paper,
// the APH Monarch and the Dot Pad. The stored settings are unchanged (madeFor and embosser). The picture in the braille pane, the plot, the library and Quick Mode all follow the one graphics target.
// This suite proves, on the live pages in Chrome (and WebKit with EMBOSS_ENGINE=webkit):
//   - Settings (editor and Quick Mode): the device list in its three groups; each device saves the pair it stands for; swell paper and the displays keep the
//     embosser model stored; Monarch / Dot Pad fix the page (the Paper list goes, a line names the device's page), the embossers keep it; a text-only device
//     says it cannot make graphics while the graphics switch is on;
//   - the braille pane, graphics switch on: Monarch shows the Monarch preview, Dot Pad the Dot Pad, swell the swell preview, a model its own, text only the BRF note (no drawing);
//   - the Plot button is gated by the graphics switch alone: with the switch on it shows even for text-only paper;
//   - the symbol library has no device list: it shows "Braille device: <device>" and "Change…", which opens Settings at the question;
//   - settings and a template saved by the OLD build (madeFor 'paper' with a graphics model) open as the right new answer; a document saved with the old values keeps its braille;
//     "(modified)" behaves as before.
//
// Usage: node Emboss/scripts/serve.mjs 8157 &   then   node Emboss/tests/test-made-for.mjs [port]      (EMBOSS_ENGINE=webkit for Safari's engine)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8157);
const BASE = `http://localhost:${PORT}`;
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail !== '' ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const browser = await launchBrowser();
const EDITOR = '/web/editor/index.html';
const QUICK = '/web/index.html';
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 38, lines: 25, graphics: true, transcriberTools: true };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-tactile-draw="1"><circle cx="50" cy="50" r="40" fill="none" stroke="#000"/></svg>';
const GRAPHIC = { type: 'graphic', svg: SVG, title: 'A ring', alt: 'A ring drawn as a circle' };

const open = async (settings, templates) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(([s, t]) => { try { if (!sessionStorage.getItem('mf')) { sessionStorage.setItem('mf', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); if (t) localStorage.setItem('emboss-templates', JSON.stringify(t)); } } catch { /* */ } }, [settings, templates || null]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  return { ctx, page, errors };
};
const goEditor = async (page) => {
  await page.goto(BASE + EDITOR, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.exportCurrentDocumentXml === 'function', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
};
const goQuick = async (page) => { await page.goto(BASE + QUICK, { waitUntil: 'load' }); await page.waitForFunction(() => !!document.getElementById('tplSelect'), null, { timeout: 30000 }); await page.waitForTimeout(1200); };
const saved = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('emboss-settings') || 'null'); } catch { return null; } });
const store = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('emboss-templates') || 'null'); } catch { return null; } });
const shown = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);   // drawn on the page
const openSettings = async (page) => { if (!(await page.evaluate(() => document.getElementById('settingsDialog').open))) await page.click('#settingsBtn'); await page.click('.settings-nav .tab-btn[data-tab="tab-rules"]'); await page.waitForTimeout(200); };
const closeSettings = async (page) => { if (await page.evaluate(() => document.getElementById('settingsDialog').open)) await page.click('#settingsDialog .dialog-foot button'); await page.waitForTimeout(200); };
const enabledValues = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s + ' option')].filter((o) => !o.disabled).map((o) => o.value), sel);
const optionValues = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s + ' option')].map((o) => o.value), sel);
const loadBlocks = async (page, blocks) => {
  await page.evaluate(async (m) => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical(m); await window.render(); }, { blocks });
  await page.waitForTimeout(900);
};
const badge = (page) => page.evaluate(() => { const b = document.querySelector('#braille .hardware-badge'); return b ? { text: b.textContent.replace(/\s+/g, ' ').trim(), cls: b.className, canvas: !!document.querySelector('#braille .brl-tactile-graphic-view canvas') } : null; });
const plotShown = async (page) => {
  await page.locator('#editor math-field').first().hover();
  await page.waitForTimeout(300);
  return page.evaluate(() => { const b = document.querySelector('#editor .math-plot-btn'); return !!b && getComputedStyle(b).display !== 'none'; });
};

try {
  // ---------- Settings in the editor: the Braille device list (Paul, 4 Dec 2026: one list for the old "Made for" and "Embosser model") ----------
  const DEVICES = ['generic', 'braillo', 'custom', 'aph', 'viewplus', 'index', 'romeo', 'swell', 'monarch', 'dotpad'];
  const groups = (page) => page.evaluate(() => [...document.querySelectorAll('#set-device optgroup')].map((g) => `${g.label}: ${[...g.children].map((o) => o.value).join(',')}`));
  for (const where of ['editor', 'Quick Mode']) {
    const { ctx, page, errors } = await open({ ...BASE_SET, simpleMode: where !== 'editor' });
    if (where === 'editor') await goEditor(page); else await goQuick(page);
    await openSettings(page);
    ok(`${where}: the question reads "Braille device", and there is no Made for or Embosser model question`, (await page.textContent('label[for="set-device"]')).trim() === 'Braille device' && !(await shown(page, '#set-madeFor')) && !(await shown(page, '#set-embosser')));
    ok(`${where}: every device, in three groups: text-only embossers, graphics embossers, then swell paper and the displays`, JSON.stringify(await optionValues(page, '#set-device')) === JSON.stringify(DEVICES)
      && JSON.stringify(await groups(page)) === JSON.stringify(['Embossers, text only: generic,braillo,custom', 'Embossers, text and graphics: aph,viewplus,index,romeo', 'Swell paper and braille displays: swell,monarch,dotpad']), await groups(page));
    ok(`${where}: "Any braille embosser (text only)" is the default`, (await page.inputValue('#set-device')) === 'generic');
    // each device is the stored pair it stands for (the stored settings are unchanged: madeFor and embosser)
    for (const [dev, madeFor, embosser] of [['braillo', 'paper', 'braillo'], ['index', 'paper-graphics', 'index'], ['romeo', 'paper-graphics', 'romeo'], ['swell', 'paper-swell', 'romeo'], ['generic', 'paper', 'generic'], ['viewplus', 'paper-graphics', 'viewplus']]) {
      await page.selectOption('#set-device', dev);
      await page.waitForTimeout(400);
      const st = await saved(page);
      ok(`${where}: ${dev} saves ${madeFor} on ${embosser} and keeps the page (38 x 25)`, st.madeFor === madeFor && st.embosser === embosser && st.cells === 38 && st.lines === 25, st);
    }
    await page.selectOption('#set-device', 'monarch');
    await page.waitForTimeout(400);
    let st = await saved(page);
    ok(`${where}: the Monarch fixes the page at 32 x 10 and keeps the embosser model stored`, st.madeFor === 'monarch' && st.cells === 32 && st.lines === 10 && st.embosser === 'viewplus', st);
    ok(`${where}: ... the Paper list goes and the line under it names the Monarch's page`, !(await shown(page, '#set-pageSize')) && /APH Monarch sets the page: 32 cells by 10 lines/.test(await page.textContent('#pageSizeFixed')));
    await page.selectOption('#set-device', 'index');
    await page.waitForTimeout(400);
    st = await saved(page);
    ok(`${where}: from the Monarch to an embosser the standard page returns (38 x 25)`, st.madeFor === 'paper-graphics' && st.embosser === 'index' && st.cells === 38 && st.lines === 25 && (await shown(page, '#set-pageSize')), st);
    await page.selectOption('#set-device', 'dotpad');
    await page.waitForTimeout(400);
    st = await saved(page);
    ok(`${where}: the DotPad fixes the page at 20 x 10`, st.madeFor === 'dotpad' && st.cells === 20 && st.lines === 10, st);
    // the no-graphics line: under a text-only device, with the graphics switch on (BASE_SET has it on)
    await page.selectOption('#set-device', 'braillo');
    await page.waitForTimeout(400);
    ok(`${where}: a text-only device says it cannot make graphics (graphics switch on)`, await shown(page, '#set-deviceNoGraphics'));
    await page.selectOption('#set-device', 'swell');
    await page.waitForTimeout(400);
    ok(`${where}: ... swell paper does not`, !(await shown(page, '#set-deviceNoGraphics')));
    if (where === 'editor') {
      await page.selectOption('#set-device', 'generic');
      await page.waitForTimeout(400);
      await page.evaluate(() => window.markDocumentClean?.());
      await page.reload();
      await page.waitForFunction(() => typeof window.importFile === 'function', null, { timeout: 60000 });
      await openSettings(page);
      ok('editor: after a reload the list shows the device saved', (await page.inputValue('#set-device')) === 'generic' && (await saved(page)).madeFor === 'paper');
      await closeSettings(page);
      await page.keyboard.press('Control+Shift+Backslash');
      await page.waitForTimeout(300);
      await openSettings(page);
      ok('editor: with the graphics switch off (its key) the no-graphics line is not shown', !(await page.evaluate(() => document.body.classList.contains('graphics-on'))) && !(await page.evaluate(() => { const e = document.getElementById('set-deviceNoGraphics'); return getComputedStyle(e).display !== 'none' && !e.hidden; })));
    }
    ok(`${where}: no page error`, errors.length === 0, errors);
    await ctx.close();
  }

  // ---------- the braille pane follows the one target ----------
  {
    const cases = [
      ['monarch', { madeFor: 'monarch' }, 'Preview: APH Monarch', true],
      ['dotpad', { madeFor: 'dotpad' }, 'Preview: Dot Pad', true],
      ['swell', { madeFor: 'paper-swell' }, 'Preview: Swell paper', true],
      ['viewplus', { madeFor: 'paper-graphics', embosser: 'viewplus' }, 'Preview: ViewPlus embosser', true],
      ['romeo', { madeFor: 'paper-graphics', embosser: 'romeo' }, 'Preview: Romeo 60 / Juliet 120 (Enabling Technologies)', true],
      ['text only', { madeFor: 'paper', embosser: 'braillo' }, 'Text-only paper: the braille holds this note for the picture', false],
    ];
    for (const [name, set, want, drawn] of cases) {
      const { ctx, page, errors } = await open({ ...BASE_SET, ...set });
      await goEditor(page);
      await loadBlocks(page, [{ type: 'para', text: 'Before.' }, GRAPHIC]);
      const b = await badge(page);
      ok(`braille pane (${name}): badge "${want}"`, !!b && b.text === want, b);
      ok(`braille pane (${name}): the picture is ${drawn ? 'drawn' : 'not drawn (the BRF note shows)'}`, !!b && b.canvas === drawn, b);
      if (!drawn) ok('braille pane (text only): the note is the one the BRF holds', await page.evaluate(() => /A ring — Tactile graphic \(a note in the BRF file\)/.test(document.querySelector('#braille .brl-tactile-graphic-view').textContent)));
      ok(`braille pane (${name}): no page error`, errors.length === 0, errors);
      await ctx.close();
    }
    // the preview follows the answer when it changes, with no reload
    const { ctx, page } = await open({ ...BASE_SET, madeFor: 'paper' });
    await goEditor(page);
    await loadBlocks(page, [{ type: 'para', text: 'Before.' }, GRAPHIC]);
    ok('a document made for text-only paper shows the note', (await badge(page))?.canvas === false);
    await openSettings(page);
    await page.selectOption('#set-device', 'monarch');
    await closeSettings(page);
    await page.waitForTimeout(1200);
    const after = await badge(page);
    ok('... and shows the Monarch graphic as soon as the answer becomes the Monarch', !!after && after.text === 'Preview: APH Monarch' && after.canvas === true, after);
    await ctx.close();
  }

  // ---------- the Plot button: the graphics switch alone ----------
  {
    for (const [name, set] of [['text-only paper', { madeFor: 'paper' }], ['Monarch', { madeFor: 'monarch' }], ['embossed graphics', { madeFor: 'paper-graphics', embosser: 'viewplus' }]]) {
      const { ctx, page } = await open({ ...BASE_SET, ...set });
      await goEditor(page);
      await loadBlocks(page, [{ type: 'math', latex: 'y=x^2', mathml: '' }]);
      ok(`Plot button with the graphics switch on, made for ${name}`, await plotShown(page));
      await ctx.close();
    }
    const { ctx, page } = await open({ ...BASE_SET, graphics: false, madeFor: 'paper-graphics', embosser: 'viewplus' });
    await goEditor(page);
    await loadBlocks(page, [{ type: 'math', latex: 'y=x^2', mathml: '' }]);
    ok('Plot button with the graphics switch off is hidden, whatever the device', !(await plotShown(page)));
    await ctx.close();
  }

  // ---------- the library: the document's target and "Change…", no device list ----------
  {
    for (const [name, set, want] of [
      ['text only', { madeFor: 'paper' }, 'Braille device: Any braille embosser (text only)'],   // Paul, 4 Dec 2026: the device in the words of Settings' Braille device list
      ['swell', { madeFor: 'paper-swell' }, 'Braille device: Any embosser, with the graphics on swell paper'],
      ['embossed graphics', { madeFor: 'paper-graphics', embosser: 'index' }, 'Braille device: Index Basic-D / Everest-D V5'],
      ['Monarch', { madeFor: 'monarch' }, 'Braille device: APH Monarch (32 × 10)'],
    ]) {
      const { ctx, page, errors } = await open({ ...BASE_SET, ...set });
      await goEditor(page);
      await page.evaluate(() => document.getElementById('btnGraphic')?.click());
      await page.waitForSelector('#tactile-symbol-modal', { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(600);
      const info = await page.evaluate(() => { const m = document.getElementById('tactile-symbol-modal'); return m ? { select: !!m.querySelector('select'), line: m.querySelector('#tsb-made-for-text')?.textContent.trim(), change: m.querySelector('#tsb-change-made-for')?.textContent.trim() } : null; });
      ok(`library (${name}): no device list, and it says "${want}" with a Change… link`, !!info && info.select === false && info.line === want && info.change === 'Change…', info);
      if (name === 'text only') {
        await page.click('#tsb-change-made-for');
        await page.waitForTimeout(500);
        ok('library: "Change…" closes it and opens Settings at the Braille device question', await page.evaluate(() => document.getElementById('settingsDialog').open && document.activeElement && document.activeElement.id === 'set-device' && getComputedStyle(document.getElementById('tactile-symbol-modal')).display === 'none'));
      }
      ok(`library (${name}): no page error`, errors.length === 0, errors);
      await ctx.close();
    }
  }

  // ---------- the old build's settings and templates ----------
  {
    // settings saved by the old build: Paper with a ViewPlus -> Paper, with embossed graphics (the braille pane shows the ViewPlus preview, the page is unchanged)
    const { ctx, page, errors } = await open({ ...BASE_SET, madeFor: 'paper', embosser: 'viewplus', cells: 40, lines: 25 });
    await goEditor(page);
    await loadBlocks(page, [{ type: 'para', text: 'Before.' }, GRAPHIC]);
    const b = await badge(page);
    ok('old settings (paper + ViewPlus): the ViewPlus graphic is previewed', !!b && b.text === 'Preview: ViewPlus embosser' && b.canvas === true, b);
    await openSettings(page);
    ok('... Settings shows the ViewPlus as the braille device (embossed graphics)', (await page.inputValue('#set-device')) === 'viewplus' && (await page.inputValue('#set-madeFor')) === 'paper-graphics' /* read as converted; stored at the next save */ && (await page.inputValue('#set-cells')) === '40');
    ok('old settings: no page error', errors.length === 0, errors);
    await ctx.close();

    const old2 = await open({ ...BASE_SET, madeFor: 'paper', embosser: 'braillo' });
    await goEditor(old2.page);
    await loadBlocks(old2.page, [{ type: 'para', text: 'Before.' }, GRAPHIC]);
    ok('old settings (paper + Braillo): text only, the note shows', (await badge(old2.page))?.canvas === false);
    await old2.ctx.close();

    // a template saved by the old build opens as the right new answer, and "(modified)" behaves as before
    const oldStore = { version: 1, active: 'u-old1', list: [
      { id: 'u-old1', name: 'Old maths', settings: { mode: 'bana', madeFor: 'paper', embosser: 'index', cells: 40, lines: 25 }, doc: {}, producer: {}, contractions: null },
      { id: 'u-old2', name: 'Old novels', settings: { mode: 'ukaaf', madeFor: 'paper', embosser: 'generic', cells: 38, lines: 27 }, doc: {}, producer: {}, contractions: null },
    ], docTemplate: null };
    // (R3, Paul, 11 Nov 2026, D-R2/R3: the template picker is a Transcriber tool, so this part starts with Transcriber tools on)
    const t = await open({ ...BASE_SET, transcriberTools: true, mode: 'bana', madeFor: 'paper', embosser: 'index', cells: 40, lines: 25 }, oldStore);
    await goEditor(t.page);
    await openSettings(t.page);
    const label = await t.page.evaluate(() => document.getElementById('tplSelect').selectedOptions[0].textContent.trim());
    ok('old template "Old maths" is the active template and is not "modified"', /Old maths/.test(label) && !/modified/.test(label), label);
    const s = await store(t.page);
    ok('... and the stored template now says Paper, with embossed graphics (the other stays text only)', s.list.find((x) => x.id === 'u-old1').settings.madeFor === 'paper-graphics' && s.list.find((x) => x.id === 'u-old2').settings.madeFor === 'paper', s.list.map((x) => x.settings.madeFor));
    await t.page.click('.settings-nav .tab-btn[data-tab="tab-advanced"]');   // F12-7a (Paul, 10 Dec 2026): the template picker is in Advanced
    await t.page.selectOption('#tplSelect', 'u-old2');
    await t.page.waitForTimeout(700);
    let st = await saved(t.page);
    ok('choosing the old text-only template: Paper, text only, 38 x 27', st.madeFor === 'paper' && st.cells === 38 && st.lines === 27, st);
    await t.page.click('.settings-nav .tab-btn[data-tab="tab-rules"]');
    await t.page.selectOption('#set-device', 'swell');
    await t.page.waitForTimeout(500);
    const modified = await t.page.evaluate(() => document.getElementById('tplSelect').selectedOptions[0].textContent.trim());
    ok('changing the answer makes the template "(modified)", as before', /modified/.test(modified), modified);
    await t.page.click('.settings-nav .tab-btn[data-tab="tab-advanced"]');
    await t.page.click('#tplRevert');
    await t.page.waitForTimeout(600);
    st = await saved(t.page);
    ok('Undo changes returns to Paper, text only', st.madeFor === 'paper', st);
    ok('old templates: no page error', t.errors.length === 0, t.errors);
    await t.ctx.close();
  }

  // ---------- a document saved with the old values keeps its braille ----------
  {
    const braillePair = async (set) => {
      const { ctx, page, errors } = await open({ ...BASE_SET, ...set });
      await goEditor(page);
      await loadBlocks(page, [{ type: 'heading', level: 1, text: 'Ring' }, { type: 'para', text: 'A ring is round and has no corners at all.' }, GRAPHIC]);
      const brf = await page.evaluate(() => window.lastBrf);
      await ctx.close();   // awaited: left pending, it was rejected when the browser closed and Firefox's run ended with exit 1 after all 65 checks had passed (14 Nov 2026)
      return { brf, errors };
    };
    const a = await braillePair({ madeFor: 'paper', embosser: 'viewplus' });   // what the old build saved for a ViewPlus job
    const b = await braillePair({ madeFor: 'paper-graphics', embosser: 'viewplus' });
    const c = await braillePair({ madeFor: 'paper-swell' });
    const d = await braillePair({ madeFor: 'paper' });
    // R23 stage 1 (13 Nov 2026): swell paper now leaves a numbered blank page for each graphic (BANA Tactile Graphics 2022 5.12.1), so its
    // BRF differs by design - it must hold more pages; the other answers stay identical.
    ok('swell paper leaves a page for the graphic (more form feeds than text only)', !!c.brf && (c.brf.match(/\f/g) || []).length > (d.brf.match(/\f/g) || []).length);
    // R23 stage 2 (13 Nov 2026): embossed graphics (ViewPlus, APH, Index) also leave a numbered page for each graphic, so the old
    // "paper + ViewPlus" (migrated to paper-graphics) equals the new answer and both differ from text only.
    ok('embossed graphics leave a page for the graphic too (more form feeds than text only)', !!b.brf && (b.brf.match(/\f/g) || []).length > (d.brf.match(/\f/g) || []).length);
    ok('the BRF is the same for the old values and the new answer (paper + ViewPlus = embossed graphics)', !!a.brf && a.brf === b.brf, [a.brf, b.brf].map((x) => (x || '').length));
  }
} catch (e) {
  ok('the run completed', false, String((e && e.stack) || e));
} finally {
  await browser.close();
}
console.log(`\n=== Made for [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
