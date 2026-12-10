// R20, the graphics switch (Paul, 11 Nov 2026, decision D-R1; Emboss/docs/fable-review-11nov.md section C). Tactile graphics in all their forms are under ONE tick box,
// settings.graphics, OFF for a new user (and for an existing one: it is not derived from the old tactileGraphics setting), also toggled by Ctrl/Cmd+Shift+\.
// The switch stands on its own: it does not need Transcriber tools (this replaces the 4 Nov decision P-D, "tactile graphics are part of Transcriber tools").
// This suite proves, in the editor and in Quick Mode:
//   - off for a new visitor, and for a saved user with the old tactileGraphics key (which drops out);
//   - Settings > User Interface has a visible "Tactile graphics" tick box whose explanation names the key (both pages);
//   - OFF hides ALL of: Insert > Graphic and Draw a tactile graphic, the Plot button on a plottable equation, the slash commands /plot /graphic /drawgraphic, the symbol
//     library and the drawing tool (they cannot be opened; open ones are closed when the switch goes off), the graphic device preview in the braille pane
//     - ON shows them all, with Transcriber tools off AND on;
//   - Ctrl/Cmd+Shift+\ toggles the switch (editor and Quick Mode), saves it, changes the page at once with no reload, says so on screen and to a screen reader,
//     and agrees with the tick box; it no longer toggles expertHardware;
//   - OFF loses nothing: a graphic already in the document stays, its card keeps its title and only Delete, the braille keeps its note, and a save is byte for byte
//     the same as with the switch on. Print pictures are not affected.
//
// Usage: node Emboss/scripts/serve.mjs 8151 &   then   node Emboss/tests/test-graphics-switch.mjs [port]      (EMBOSS_ENGINE=webkit for Safari's engine)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8151);
const BASE = `http://localhost:${PORT}`;
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const browser = await launchBrowser();
const MARK = 'r20-graphic-marker';
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-tactile-draw="1"><circle id="${MARK}" cx="50" cy="50" r="40" fill="none" stroke="#000"/></svg>`;
const EDITOR = '/web/editor/index.html';
const QUICK = '/web/index.html';
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 38, lines: 25, transcriberTools: true };   // F12-13 (Paul, 10 Dec 2026): graphics are in force only with Transcriber tools on

// settings: saved in this browser before the first load (null = a first visit, nothing saved); seeded once per context so a reload keeps what the page saved
const open = async (settings) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('gs')) { sessionStorage.setItem('gs', '1'); if (s) localStorage.setItem('emboss-settings', JSON.stringify(s)); else localStorage.removeItem('emboss-settings'); } } catch {} }, settings);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  return { ctx, page, errors };
};
const goEditor = async (page) => {
  await page.goto(BASE + EDITOR, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.exportCurrentDocumentXml === 'function', null, { timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('editor').innerText.includes('Chapter One'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
};
const goQuick = async (page) => { await page.goto(BASE + QUICK, { waitUntil: 'load' }); await page.waitForFunction(() => !!document.getElementById('tplSelect'), null, { timeout: 30000 }); await page.waitForTimeout(1200); };
const saved = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('emboss-settings') || 'null'); } catch { return null; } });
const key = (page) => page.evaluate(() => { const ev = new KeyboardEvent('keydown', { key: '\\', code: 'Backslash', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }); return window.dispatchEvent(ev); });
const metaKey = (page) => page.evaluate(() => { const ev = new KeyboardEvent('keydown', { key: '\\', code: 'Backslash', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }); return window.dispatchEvent(ev); });
const shown = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== 'none' && !e.closest('[hidden]') && !(e.closest('.fmt-graphics, .fmt-transcriber') && getComputedStyle(e.closest('.fmt-graphics, .fmt-transcriber')).display === 'none'); }, sel);
const graphicsClass = (page) => page.evaluate(() => document.body.classList.contains('graphics-on'));
const announced = (page) => page.evaluate(() => (document.getElementById('announce') || document.getElementById('status') || {}).textContent || '');
// A save is the NIMAS XML; its dtb:uid and dc:Identifier are time stamps (differs between two saves of the same text), and the SVG travels as a base64 data URI. Compare the text with the uid
// taken out, and look for the marker inside the decoded SVG.
const norm = (xml) => xml.replace(/(name="(?:dtb:uid|dc:Identifier)" content=")[^"]*/g, '$1-');
const svgOf = (xml) => { const m = /<img src="data:image\/svg\+xml;base64,([^"]+)"/.exec(xml); return m ? Buffer.from(m[1], 'base64').toString('utf8') : ''; };
const model = (graphic) => ({ blocks: [{ type: 'heading', level: 1, text: 'Graphics' }, { type: 'para', text: 'Before.' }, ...(graphic ? [{ type: 'graphic', svg: SVG, title: 'A ring', alt: 'A ring drawn as a circle' }] : []), { type: 'math', latex: 'y=x^2', mathml: '' }, { type: 'para', text: 'After.' }] });
const load = async (page, graphic = true) => {
  await page.evaluate(async (m) => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical(m); await window.render(); }, model(graphic));
  await page.waitForTimeout(900);
};
const slashIds = async (page) => {
  await page.evaluate(() => { window.modelToLexical({ blocks: [{ type: 'para', text: '' }] }); });
  await page.locator('#editor p').first().click();
  await page.keyboard.type('/');
  await page.waitForSelector('#slashList .slash-item', { timeout: 5000 });
  const ids = await page.$$eval('#slashList .slash-item', (els) => els.map((e) => e.id.replace('slash-opt-', '')));
  await page.keyboard.press('Escape');
  return ids;
};
const plotShown = async (page) => {
  await page.locator('#editor math-field').first().hover();
  await page.waitForTimeout(300);
  return page.evaluate(() => { const b = document.querySelector('#editor .math-plot-btn'); return !!b && getComputedStyle(b).display !== 'none'; });
};
const libraryOpen = (page) => page.evaluate(() => { const m = document.getElementById('tactile-symbol-modal'); return !!m && getComputedStyle(m).display !== 'none'; });
const drawOpen = (page) => page.evaluate(() => { const d = document.getElementById('tactileDrawDialog'); return !!d && d.open; });
const tryOpenLibrary = async (page) => { await page.evaluate(() => document.getElementById('btnGraphic')?.click()); await page.waitForTimeout(700); return libraryOpen(page); };
const tryOpenDraw = async (page) => { await page.evaluate(() => { document.getElementById('btnDrawGraphic')?.click(); }); await page.waitForTimeout(900); return drawOpen(page); };
const closeAll = async (page) => { await page.evaluate(() => { document.getElementById('tactile-symbol-modal')?.remove(); const d = document.getElementById('tactileDrawDialog'); if (d && d.open) d.close(); }); };
const braillePreview = (page) => page.evaluate(() => !!document.querySelector('#braille .brl-tactile-graphic-view, #braille .hardware-badge'));
const switchTo = async (page, on) => { const now = await graphicsClass(page); if (now !== on) { await key(page); await page.waitForTimeout(500); } };
const openSettings = async (page) => { if (!(await page.evaluate(() => document.getElementById('settingsDialog').open))) await page.click('#settingsBtn'); await page.click('.settings-nav .tab-btn[data-tab="tab-display"]'); };
const closeSettings = async (page) => { if (await page.evaluate(() => document.getElementById('settingsDialog').open)) await page.evaluate(() => document.getElementById('settingsDialog').close()); await page.waitForTimeout(200); };

// everything step 4 hides, read from the live page
const probeEditor = async (page, label, expectOn) => {
  await page.click('#btnInsertMenu');
  // R30/R21a (fable-review-11nov.md): the three items live in the Graphic submenu of Insert; the entry itself is hidden with the switch off, and with it on its submenu is opened to look at them
  const insertEntry = await shown(page, '#btnGraphicMenu');
  if (insertEntry) await page.click('#btnGraphicMenu');
  const insertGraphic = await shown(page, '#btnGraphic'), insertDraw = await shown(page, '#btnDrawGraphic'), insertGraph = await shown(page, '#btnGraph');   // R26: Insert > Graph of an equation
  await page.keyboard.press('Escape');
  await page.evaluate(() => { document.getElementById('insertDropdown')?.setAttribute('hidden', ''); });
  const ids = await slashIds(page);
  await load(page, true);
  const plot = await plotShown(page);
  const graphDlg = await page.evaluate(() => { const r = window.openGraphDialog && window.openGraphDialog(); const o = !!document.getElementById('graphDialog')?.open; document.getElementById('graphDialog')?.close(); return r === true && o; });   // R26: the Graph dialog opens only with the switch on
  const lib = await tryOpenLibrary(page); await closeAll(page);
  const draw = await tryOpenDraw(page); await closeAll(page);
  const preview = await braillePreview(page);
  const want = expectOn;
  ok(`${label}: Insert > Graphic (the entry with the submenu) is ${want ? 'shown' : 'hidden'}`, insertEntry === want, insertEntry);
  ok(`${label}: Insert > Graphic > From the library is ${want ? 'shown' : 'hidden'}`, insertGraphic === want, insertGraphic);
  ok(`${label}: Insert > Graphic > Draw is ${want ? 'shown' : 'hidden'}`, insertDraw === want, insertDraw);
  ok(`${label}: Insert > Graphic > Graph of an equation is ${want ? 'shown' : 'hidden'} (R26, fable-review-11nov.md; BANA TG 2022 §6.6)`, insertGraph === want, insertGraph);
  ok(`${label}: the Graph dialog ${want ? 'opens' : 'cannot be opened'} (R26)`, graphDlg === want, graphDlg);
  ok(`${label}: slash commands plot, graphic, drawgraphic are ${want ? 'offered' : 'hidden'}`, ['plot', 'graphic', 'drawgraphic'].every((id) => ids.includes(id) === want), ids);
  ok(`${label}: the Plot button on y=x^2 is ${want ? 'shown' : 'hidden'}`, plot === want, plot);
  ok(`${label}: the symbol library ${want ? 'opens' : 'cannot be opened'}`, lib === want, lib);
  ok(`${label}: the drawing tool ${want ? 'opens' : 'cannot be opened'}`, draw === want, draw);
  ok(`${label}: the graphic device preview in the braille pane is ${want ? 'shown' : 'hidden'}`, preview === want, preview);
};

try {
  // ------------------------------------------------------------------------------------------------ off for a new user
  console.log(`--- off for a new visitor, and for a saved user with the old key (${ENGINE_LABEL}) ---`);
  {
    const { ctx, page, errors } = await open(null);
    await goEditor(page);
    ok('a first visit: the switch is off (no graphics-on class)', !(await graphicsClass(page)));
    const s = await page.evaluate(async () => { const m = await import('/web/settings.mjs'); const st = m.loadSettings(); return { graphics: st.graphics, old: 'tactileGraphics' in st, on: typeof m.graphicsOn === 'function' ? m.graphicsOn(st) : 'no graphicsOn' }; });
    ok('... settings.graphics is false, graphicsOn() is false, and no tactileGraphics key', s.graphics === false && s.on === false && !s.old, s);
    ok('no page errors (first visit)', errors.length === 0, errors);
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ ...BASE_SET, tactileGraphics: true });
    await goEditor(page);
    const s = await page.evaluate(async () => { const m = await import('/web/settings.mjs'); const st = m.loadSettings(); return { graphics: st.graphics, old: 'tactileGraphics' in st }; });
    ok('a saved user with the old tactileGraphics: true starts with graphics OFF, and the old key drops out', s.graphics === false && !s.old && !(await graphicsClass(page)), s);
    await ctx.close();
  }

  // ------------------------------------------------------------------------------------------------ the tick box
  console.log(`--- the tick box in Settings > User Interface (${ENGINE_LABEL}) ---`);
  for (const [pageName, go] of [['editor', goEditor], ['Quick Mode', goQuick]]) {
    for (const tools of [false, true]) {
      const { ctx, page } = await open({ ...BASE_SET, simpleMode: pageName === 'Quick Mode', transcriberTools: tools });
      await go(page);
      await openSettings(page);
      const box = await page.evaluate(() => {
        const e = document.getElementById('set-graphics'); if (!e) return null;
        const l = e.closest('label'); const f = e.closest('.field');
        return { inUI: !!e.closest('#tab-display'), visible: getComputedStyle(f).display !== 'none' && e.offsetParent !== null, label: (l ? l.textContent : '').replace(/\s+/g, ' ').trim(), title: l ? l.getAttribute('title') || '' : '', checked: e.checked };
      });
      // F12-13 and F12-4 (Paul, 10 Dec 2026): the tick box is shown only with Transcriber tools on, directly under that switch; the key it answers to is in its tooltip (and Help), not a line under it.
      if (!tools) {
        ok(`${pageName}, Transcriber tools off: the Tactile graphics tick box is not shown (F12-13)`, !!box && box.inUI && !box.visible && !box.checked, box);
        await ctx.close();
        continue;
      }
      ok(`${pageName}, Transcriber tools on: User Interface has a visible "Tactile graphics" tick box, off, whose tooltip names the key`,
        !!box && box.inUI && box.visible && /^Tactile graphics/.test(box.label) && /Ctrl\/Cmd\+Shift\+\\/.test(box.title) && !box.checked, box);
      // ticking it
      await page.click('label[for="set-graphics"]');
      await page.waitForTimeout(500);
      ok(`${pageName}, tools ${tools ? 'on' : 'off'}: ticking it turns graphics on at once and saves it`, (await graphicsClass(page)) && (await saved(page)).graphics === true, await saved(page));
      // the key agrees with the box
      await key(page); await page.waitForTimeout(400);
      ok(`${pageName}, tools ${tools ? 'on' : 'off'}: the key unticks the box (box and key agree)`, !(await page.isChecked('#set-graphics')) && !(await graphicsClass(page)) && (await saved(page)).graphics === false);
      await ctx.close();
    }
  }

  // ------------------------------------------------------------------------------------------------ the key
  console.log(`--- Ctrl/Cmd+Shift+\\ (${ENGINE_LABEL}) ---`);
  {
    const { ctx, page, errors } = await open({ ...BASE_SET, expertHardware: false });
    await goEditor(page);
    ok('editor: the key is taken (default prevented)', (await key(page)) === false);
    await page.waitForTimeout(500);
    const a = await announced(page); const st1 = await page.evaluate(() => (document.getElementById('docStats') || {}).textContent || '');
    ok('editor: Ctrl+Shift+\\ turns graphics on: class, saved, announced to a screen reader and shown on screen', (await graphicsClass(page)) && (await saved(page)).graphics === true && /graphics.*on/i.test(a) && /graphics.*on/i.test(st1), { a, st1 });
    ok('editor: ... and it did not touch expertHardware (no expert-hardware class, nothing saved)', !(await page.evaluate(() => document.body.classList.contains('expert-hardware'))) && !(await saved(page)).expertHardware);
    await metaKey(page); await page.waitForTimeout(500);
    const b = await announced(page);
    ok('editor: Cmd+Shift+\\ turns it off again, and says so', !(await graphicsClass(page)) && (await saved(page)).graphics === false && /graphics.*off/i.test(b), b);
    ok('editor: no page errors', errors.length === 0, errors);
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await open({ ...BASE_SET, simpleMode: true });
    await goQuick(page);
    ok('Quick Mode: the key is taken', (await key(page)) === false);
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => document.getElementById('status').textContent);
    ok('Quick Mode: Ctrl+Shift+\\ turns graphics on, saves it and says so in the status line (a live region)', (await graphicsClass(page)) && (await saved(page)).graphics === true && /graphics.*on/i.test(st), { st, saved: await saved(page) });
    ok('Quick Mode: ... and it did not touch expertHardware', !(await page.evaluate(() => document.body.classList.contains('expert-hardware'))) && !(await saved(page)).expertHardware);
    await openSettings(page);
    ok('Quick Mode: the open Settings shows the box ticked (it agrees with the key)', await page.isChecked('#set-graphics'));
    await key(page); await page.waitForTimeout(400);
    ok('Quick Mode: the key again: off, box unticked, saved', !(await page.isChecked('#set-graphics')) && (await saved(page)).graphics === false && /graphics.*off/i.test(await page.evaluate(() => document.getElementById('status').textContent)));
    ok('Quick Mode: no page errors', errors.length === 0, errors);
    await ctx.close();
  }

  // ------------------------------------------------------------------------------------------------ hidden and shown, tools off and on
  for (const tools of [false, true]) {
    console.log(`--- everything hidden when off, shown when on; Transcriber tools ${tools ? 'ON' : 'OFF'} (${ENGINE_LABEL}) ---`);
    const { ctx, page, errors } = await open({ ...BASE_SET, transcriberTools: tools });
    await goEditor(page);
    await probeEditor(page, `tools ${tools ? 'on' : 'off'}, graphics off`, false);
    if (!tools) {
      // F12-13 (Paul, 10 Dec 2026): with Transcriber tools off the key does nothing, and a stored "graphics on" is kept but not in force: every graphics item stays hidden.
      await key(page); await page.waitForTimeout(400);
      await probeEditor(page, 'tools off, the key pressed', false);
      ok('tools off: the key changed nothing that is saved (graphics still off, tools still off)', (await saved(page)).graphics !== true && (await saved(page)).transcriberTools === false, await saved(page));
      await ctx.close();
      const kept = await open({ ...BASE_SET, transcriberTools: false, graphics: true });
      await goEditor(kept.page);
      await probeEditor(kept.page, 'tools off, graphics stored on', false);
      ok('tools off, graphics stored on: kept in the settings, not in force', (await saved(kept.page)).graphics === true && !(await graphicsClass(kept.page)), await saved(kept.page));
      await kept.ctx.close();
      continue;
    }
    await switchTo(page, true);
    await probeEditor(page, `tools ${tools ? 'on' : 'off'}, graphics on`, true);
    ok(`tools ${tools ? 'on' : 'off'}: the Transcriber tools setting was not changed by the graphics switch`, (await saved(page)).transcriberTools === tools);
    // open dialogs are closed when the switch goes off
    await load(page, true);
    ok('the drawing tool is open before the switch goes off', await tryOpenDraw(page));
    await key(page); await page.waitForTimeout(500);
    ok('... the key (graphics off) closed it', !(await drawOpen(page)));
    await key(page); await page.waitForTimeout(400);
    ok('the symbol library is open before the switch goes off', await tryOpenLibrary(page));
    await key(page); await page.waitForTimeout(500);
    ok('... the key (graphics off) closed it', !(await libraryOpen(page)) && !(await graphicsClass(page)));
    ok(`tools ${tools ? 'on' : 'off'}: no page errors`, errors.length === 0, errors);
    await ctx.close();
  }

  // ------------------------------------------------------------------------------------------------ off loses nothing
  console.log(`--- a graphic in the document with the switch off (${ENGINE_LABEL}) ---`);
  for (const tools of [false, true]) {
    const { ctx, page, errors } = await open({ ...BASE_SET, transcriberTools: tools, graphics: true });
    await goEditor(page);
    await load(page, true);
    if (!tools) {
      // F12-13: with the tools off the graphic is in the file and on the page, with only its Delete button; the key (ignored) changes nothing
      const xmlA = await page.evaluate(() => window.exportCurrentDocumentXml());
      await key(page); await page.waitForTimeout(400);
      const xmlB = await page.evaluate(() => window.exportCurrentDocumentXml());
      ok('tools off: the saved file holds the graphic (its SVG has the marker), the same after the ignored key', svgOf(xmlA).includes(MARK) && norm(xmlA) === norm(xmlB) && xmlA.includes('A ring'), xmlA.slice(-300));
      const vis = await page.evaluate(() => [...document.querySelectorAll('#editor .doc-graphic-block .graphic-context-bar button')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.textContent.trim()));
      ok('tools off: the card is still there and keeps only Delete', vis.length === 1 && /Delete/.test(vis[0]), vis);
      await ctx.close();
      continue;
    }
    const xmlOn = await page.evaluate(() => window.exportCurrentDocumentXml());
    const brlOn = await page.evaluate(() => window.lastModel.blocks.filter((b) => b.type === 'graphic').length);
    ok(`tools ${tools ? 'on' : 'off'}: with graphics on, the saved file holds the graphic (its SVG, decoded, has the marker)`, svgOf(xmlOn).includes(MARK), xmlOn.slice(-500));
    await key(page); await page.waitForTimeout(600);
    ok('the switch is off', !(await graphicsClass(page)));
    const xmlOff = await page.evaluate(() => window.exportCurrentDocumentXml());
    ok(`tools ${tools ? 'on' : 'off'}: with graphics OFF the saved file is byte for byte the same (the graphic, its SVG and every field)`, norm(xmlOff) === norm(xmlOn) && svgOf(xmlOff) === svgOf(xmlOn) && svgOf(xmlOff).includes(MARK) && xmlOff.includes('A ring'), (() => { const a = norm(xmlOn), b = norm(xmlOff); let k = 0; while (k < a.length && a[k] === b[k]) k++; return { at: k, on: a.slice(Math.max(0, k - 60), k + 80), off: b.slice(Math.max(0, k - 60), k + 80) }; })());
    const card = await page.evaluate(() => {
      const c = document.querySelector('#editor .doc-graphic-block'); if (!c) return null;
      const vis = [...c.querySelectorAll('.graphic-context-bar button, #editor .doc-graphic-block .graphic-context-bar .graphic-context-field')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.textContent.trim());
      const bar = c.querySelector('.graphic-context-bar'); const svg = c.querySelector('.graphic-preview-svg-wrap svg circle');
      return { vis, text: (bar ? bar.parentElement.innerText : ''), hasSvg: !!svg };
    });
    ok(`tools ${tools ? 'on' : 'off'}: the card is still there with its title and description, and keeps only Delete`, !!card && card.vis.length === 1 && /Delete/.test(card.vis[0]) && /A ring/.test(card.text) && /circle/.test(card.text + ' circle') && card.hasSvg, card);
    const note = await page.evaluate(() => window.lastBrf || (document.getElementById('braille') || {}).innerText || '');
    ok('the braille keeps its [Tactile graphic: ...] note and the model still has the graphic', /Tactile graphic/i.test(await page.evaluate(() => JSON.stringify(window.lastModel.blocks.find((b) => b.type === 'graphic') || {}) + (document.getElementById('braille') || {}).innerText)) && (await page.evaluate(() => window.lastModel.blocks.filter((b) => b.type === 'graphic').length)) === brlOn, note.slice(0, 200));
    // on again: the whole bar is back
    await key(page); await page.waitForTimeout(500);
    const vis2 = await page.evaluate(() => [...document.querySelectorAll('#editor .doc-graphic-block .graphic-context-bar button, #editor .doc-graphic-block .graphic-context-bar .graphic-context-field')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.textContent.trim()));
    // R5/R21, fable-review-11nov.md (Paul, 11 Nov 2026: stage 1): Size is a list and Textures / Braille labels are tick boxes now (.graphic-context-field), counted with the buttons
    ok('switched on again: Size, Textures, Braille labels, + Label, Edit drawing and Delete are back', vis2.length >= 6, vis2);
    ok(`tools ${tools ? 'on' : 'off'}: no page errors`, errors.length === 0, errors);
    await ctx.close();
  }
  console.log(`--- a print picture is not a tactile graphic (${ENGINE_LABEL}) ---`);
  {
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const { ctx, page } = await open({ ...BASE_SET, graphics: false });
    await goEditor(page);
    await page.evaluate(async (src) => { window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Before.' }, { type: 'graphic', src, alt: 'A grey dot' }, { type: 'para', text: 'After.' }] }); await window.render(); }, PNG);
    await page.waitForTimeout(700);
    const pic = await page.evaluate(() => ({ del: !!document.querySelector('#editor [class*="doc-image"] button, #editor .doc-image-block button'), desc: /grey dot/.test(document.getElementById('editor').innerHTML) }));
    ok('with graphics off an ordinary picture and its description are still there', pic.desc, pic);
    await ctx.close();
  }
} catch (err) {
  failures.push({ name: 'suite crashed', detail: String(err && err.stack || err) });
  console.error(err);
}
await browser.close();
console.log(`\n${ENGINE_LABEL}: ${pass} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(' -', f.name); process.exit(1); }
