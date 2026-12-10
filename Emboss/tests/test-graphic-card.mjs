// R30 and R21a (Emboss/docs/fable-review-11nov.md; Paul, 13 Nov 2026): the Insert menu has ONE "Graphic" entry that opens a submenu (From the library, Draw, Graph of
// an equation), and the tactile graphic's card works:
//   R30   - Insert > Graphic opens a submenu in place under it, three items with their old ids (#btnGraphic, #btnDrawGraphic, #btnGraph) and ARIA menu roles;
//           keyboard: Right/Enter open it, Up/Down/Home/End move, Left/Escape close it (Escape does not close Insert then); one menu open at a time;
//           the whole entry is hidden with the graphics switch off; each item still does what it did.
//   R21a  - the card's button bar wraps whole controls onto a second row: no control's words break across lines (1280, 1024 and 768 wide), no horizontal overflow;
//           "Textures" off draws areas as plain outlines (card, the block the braille/previews/eBraille read), "Braille labels" off shows the print text instead of the
//           braille label groups; the stored SVG is never changed; both survive a save and reopen; the keyboard stays on the tick box after it is toggled;
//           axe (WCAG 2 A/AA) finds nothing on a card, light and dark.
//
// Usage: node Emboss/scripts/serve.mjs 8166 &   then   node Emboss/tests/test-graphic-card.mjs [port]      (EMBOSS_ENGINE=webkit for Safari's engine)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { unzip } from '../../Translate/unmxl.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8166);
const BASE = `http://localhost:${PORT}`;
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const browser = await launchBrowser();
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 38, lines: 25 };

// A drawing-tool graphic (kept exactly as drawn): a textured area and a label with its braille text.
const DRAW = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60" viewBox="0 0 100 60" data-tactile-draw="1" data-units="mm" data-cells="38" data-lines="15">\n'
  + '  <defs>\n    <pattern id="tx-dots" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="0.8" fill="#000"/></pattern>\n  </defs>\n'
  + '  <rect x="5" y="5" width="30" height="20" fill="url(#tx-dots)" stroke="none" data-t-line="none" data-t-texture="dots"/>\n'
  + '  <line x1="0" y1="50" x2="40" y2="50" fill="none" stroke="#000" stroke-width="1"/>\n'
  + '  <g data-t-kind="label" data-print="Lake">\n    <rect class="halo" x="10" y="30" width="20" height="5" fill="#fff" stroke="none"/>\n'
  + '    <text x="11" y="33" font-size="3.2" textLength="14" lengthAdjust="spacingAndGlyphs" fill="#000">⠇⠁⠅⠑</text>\n  </g>\n</svg>\n';
// A picture from outside the drawing tool: the editor makes its labels into braille label groups.
const PLAIN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100"><rect x="10" y="10" width="80" height="60" fill="#3366cc" stroke="#000"/>'
  + '<text x="120" y="50" data-print="Hill">Hill</text></svg>';
const model = (extra = []) => ({ blocks: [{ type: 'heading', level: 1, text: 'Graphics' }, { type: 'para', text: 'Before.' },
  { type: 'graphic', svg: DRAW, title: 'A pond', alt: 'A pond with a lake label' }, ...extra] });

const open = async (settings, scheme = 'light', width = 1400) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, acceptDownloads: true });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('gc')) { sessionStorage.setItem('gc', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); } } catch {} }, settings);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.exportCurrentDocumentXml === 'function' && typeof window.openGraphDialog === 'function', null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  return { ctx, page, errors };
};
const load = async (page, m) => {
  await page.evaluate(async (mm) => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical(mm); await window.render(); }, m);
  await page.waitForTimeout(900);
};
const texts = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent !== null).map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const state = (page) => page.evaluate(() => ({
  insert: !document.getElementById('insertDropdown').hidden,
  sub: !document.getElementById('graphicSubmenu').hidden,
  expanded: document.getElementById('btnGraphicMenu').getAttribute('aria-expanded'),
  style: !document.getElementById('styleDropdown').hidden,
  braille: !document.getElementById('downloadMenu').hidden,
  focus: document.activeElement && (document.activeElement.id || document.activeElement.tagName),
}));
const shown = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== 'none' && !e.closest('[hidden]') && e.offsetParent !== null; }, sel);
const axeScan = async (page, sel) => {
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const r = await page.evaluate((s) => window.axe.run(s.split(',').map((x) => document.querySelector(x.trim())), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }), sel);
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`);
};
// every control in the card's bar: the lines its words are on (one each), and whether it spills out of itself
const barMetrics = (page) => page.evaluate(() => {
  const bar = document.querySelector('#editor .graphic-context-bar');
  if (!bar) return null;
  const controls = [];
  for (const c of bar.children) {
    if (c.tagName === 'STRONG' || getComputedStyle(c).display === 'none') continue;
    const walker = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    let lines = 0, word = '';
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.trim()) continue;
      const r = document.createRange(); r.selectNodeContents(n);
      const tops = []; for (const q of r.getClientRects()) if (q.width > 0 && !tops.some((t) => Math.abs(t - q.top) < 4)) tops.push(q.top);
      lines = Math.max(lines, tops.length); word += n.textContent.trim() + ' ';
    }
    controls.push({ word: word.trim(), lines, overflow: c.scrollWidth - c.clientWidth });
  }
  const tops = []; for (const c of bar.children) { const t = Math.round(c.getBoundingClientRect().top); if (!tops.includes(t) && !tops.some((x) => Math.abs(x - t) < 6)) tops.push(t); }
  return { controls, rows: tops.length, barOverflow: bar.scrollWidth - bar.clientWidth, barWidth: Math.round(bar.getBoundingClientRect().width) };
});
const cardSvg = (page) => page.evaluate(() => (document.querySelector('#editor .graphic-preview-svg-wrap svg') || {}).outerHTML || '');
const blockSvg = (page, n = 0) => page.evaluate((i) => ((window.lastModel?.blocks || []).filter((b) => b.type === 'graphic')[i] || {}).svg || '', n);

try {
  console.log(`=== ${ENGINE_LABEL} ===`);

  // ---------------- R30: the Insert submenu ----------------
  {
    const { ctx, page, errors } = await open({ ...BASE_SET, graphics: true, transcriberTools: true });
    await load(page, model());
    await page.click('#btnInsertMenu');
    ok('Insert opens with the Graphic entry in place of three graphics items; the submenu is closed', (await texts(page, '#insertDropdown > .insert-item')).join('|') === "Equation (Ctrl+E)|Equation from a list|Table|Graphic|Footnote|Title page|Transcriber's notes page|Section break (* * *)|Print page break|Comment"   /* F12-13 (Paul, 10 Dec 2026): graphics need Transcriber tools, which add Title page, Transcriber's notes page and Comment to the menu; F12-10/F12-12 (Paul, 10 Dec 2026): Box is out of Insert, Footnote, Title page and Transcriber's notes page are in */
      && !(await state(page)).sub, await texts(page, '#insertDropdown > .insert-item'));
    ok('the entry is a menu item that says it has a menu (aria-haspopup, aria-expanded=false, aria-controls)', await page.evaluate(() => { const b = document.getElementById('btnGraphicMenu'); return b.getAttribute('role') === 'menuitem' && b.getAttribute('aria-haspopup') === 'menu' && b.getAttribute('aria-expanded') === 'false' && b.getAttribute('aria-controls') === 'graphicSubmenu'; }));
    await page.click('#btnGraphicMenu');
    let s = await state(page);
    ok('a click opens the submenu in place, aria-expanded=true, and Insert stays open', s.sub && s.insert && s.expanded === 'true', s);
    ok('the submenu is a menu of three items: From the library, Draw, Graph of an equation', await page.evaluate(() => { const m = document.getElementById('graphicSubmenu'); return m.getAttribute('role') === 'menu' && !!m.getAttribute('aria-label') && [...m.children].map((c) => c.id + ':' + c.getAttribute('role')).join() === 'btnGraphic:menuitem,btnDrawGraphic:menuitem,btnGraph:menuitem'; }));
    ok('... with their words', (await texts(page, '#graphicSubmenu .insert-item')).join('|') === 'From the library|Draw|Graph of an equation', await texts(page, '#graphicSubmenu .insert-item'));
    ok('every submenu item is fully on screen (the menu scrolls; nothing clipped away)', await page.evaluate(() => { const d = document.getElementById('insertDropdown'); d.scrollTop = d.scrollHeight; const dr = d.getBoundingClientRect(); return [...document.querySelectorAll('#graphicSubmenu .insert-item')].every((b) => { const r = b.getBoundingClientRect(); return r.width > 40 && r.height > 10 && r.bottom <= dr.bottom + 1 && r.top >= dr.top - 1; }); }));
    await page.click('#btnGraphicMenu');
    ok('a second click closes the submenu', !(await state(page)).sub && (await state(page)).expanded === 'false');
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);

    // keyboard
    await page.click('#btnInsertMenu'); await page.waitForTimeout(150);
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
    s = await state(page);
    ok('Down moves through the main list (Equation, list, Table) to the Graphic entry', s.focus === 'btnGraphicMenu' && !s.sub, s);
    await page.keyboard.press('ArrowRight');
    s = await state(page);
    ok('Right on the entry opens the submenu and moves into it (From the library)', s.sub && s.expanded === 'true' && s.focus === 'btnGraphic', s);
    await page.keyboard.press('ArrowDown');
    ok('Down moves to Draw', (await state(page)).focus === 'btnDrawGraphic');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    ok('Down past Graph of an equation wraps to From the library (inside the submenu)', (await state(page)).focus === 'btnGraphic');
    await page.keyboard.press('End');
    ok('End goes to the last item, Home to the first', (await state(page)).focus === 'btnGraph' && (await page.keyboard.press('Home'), (await state(page)).focus === 'btnGraphic'));
    await page.keyboard.press('ArrowLeft');
    s = await state(page);
    ok('Left closes the submenu and returns to the entry; Insert stays open', !s.sub && s.insert && s.focus === 'btnGraphicMenu' && s.expanded === 'false', s);
    await page.keyboard.press('Enter');
    s = await state(page);
    ok('Enter on the entry opens the submenu too', s.sub && s.focus === 'btnGraphic', s);
    await page.keyboard.press('Escape');
    s = await state(page);
    ok('Escape in the submenu closes only the submenu (focus on the entry, Insert still open)', !s.sub && s.insert && s.focus === 'btnGraphicMenu', s);
    await page.keyboard.press('ArrowDown');
    ok('Down from the entry (submenu closed) goes to the next main item (Footnote since F12-10/F12-12, Paul, 10 Dec 2026: Insert > Box is gone), skipping the closed submenu', (await state(page)).focus === 'btnInsertFootnote', await state(page));
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    s = await state(page);
    ok('a second Escape closes the Insert menu', !s.insert && !s.sub, s);

    // one menu open at a time
    await page.click('#btnInsertMenu'); await page.click('#btnGraphicMenu');
    await page.click('#btnStyleMenu'); await page.waitForTimeout(150);
    s = await state(page);
    ok('opening the style list closes Insert and its Graphic submenu', s.style && !s.insert && !s.sub, s);
    await page.keyboard.press('Escape');
    await page.click('#btnInsertMenu'); await page.waitForTimeout(150);
    ok('Insert opens again with the submenu collapsed', !(await state(page)).sub);
    await page.click('#btnGraphicMenu'); await page.click('#downloadBtn'); await page.waitForTimeout(150);
    s = await state(page);
    ok('opening the Braille menu closes Insert and the submenu', s.braille && !s.insert && !s.sub, s);
    await page.keyboard.press('Escape');

    // the items still work
    await page.click('#btnInsertMenu'); await page.click('#btnGraphicMenu'); await page.click('#btnGraphic'); await page.waitForTimeout(700);
    ok('From the library opens the symbol library, and the menu closes', await page.evaluate(() => { const m = document.getElementById('tactile-symbol-modal'); return !!m && getComputedStyle(m).display !== 'none'; }) && !(await state(page)).insert);
    await page.evaluate(() => document.getElementById('tactile-symbol-modal')?.remove());
    await page.click('#btnInsertMenu'); await page.click('#btnGraphicMenu'); await page.click('#btnDrawGraphic');
    await page.waitForSelector('#tactileDrawDialog[open]', { timeout: 8000 }).catch(() => {});
    ok('Draw opens the drawing tool, and the menu closes', await page.evaluate(() => !!document.querySelector('#tactileDrawDialog[open]')) && !(await state(page)).insert);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.evaluate(() => { const d = document.getElementById('tactileDrawDialog'); if (d) { try { d.close(); } catch {} d.remove(); } });
    await page.click('#btnInsertMenu'); await page.click('#btnGraphicMenu'); await page.click('#btnGraph');
    await page.waitForSelector('#graphDialog[open]', { timeout: 8000 }).catch(() => {});
    ok('Graph of an equation opens its dialog, and the menu closes', await page.evaluate(() => !!document.querySelector('#graphDialog[open]')) && !(await state(page)).insert);
    ok('editor: no page error', errors.length === 0, errors);
    await ctx.close();
  }
  {
    // the graphics switch off: the whole entry is gone, the rest of the menu is as before
    const { ctx, page, errors } = await open({ ...BASE_SET, graphics: false });
    await page.click('#btnInsertMenu');
    ok('graphics off: no Graphic entry in Insert, and no submenu', !(await shown(page, '#btnGraphicMenu')) && !(await shown(page, '#graphicSubmenu')) && !(await shown(page, '#btnGraph')) && !(await shown(page, '#btnGraphic')));
    ok('graphics off: the other Insert items are all there', (await texts(page, '#insertDropdown .insert-item')).join('|') === 'Equation (Ctrl+E)|Equation from a list|Table|Footnote|Section break (* * *)|Print page break', await texts(page, '#insertDropdown .insert-item'));
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    ok('graphics off: Down from Table goes straight to Footnote (F12-10; it was Section break)', (await state(page)).focus === 'btnInsertFootnote', await state(page));
    await page.keyboard.press('Escape');
    // and the switch turns the entry on at once
    await page.evaluate(() => document.body.classList.add('graphics-on'));
    await page.click('#btnInsertMenu');
    ok('graphics on again: the Graphic entry shows', await shown(page, '#btnGraphicMenu'));
    ok('editor: no page error', errors.length === 0, errors);
    await ctx.close();
  }

  // ---------------- R21a: the card ----------------
  for (const width of [1280, 1024, 768]) {
    const { ctx, page, errors } = await open({ ...BASE_SET, graphics: true, transcriberTools: true }, 'light', width);
    await load(page, model());
    const m = await barMetrics(page);
    ok(`${width} wide: the card's bar has its controls (Size, Textures, Braille labels, + Label, Edit drawing, Delete)`, m && ['Size', 'Textures', 'Braille labels', '+ Label', 'Edit drawing', 'Delete'].every((w, i) => (m.controls[i]?.word || '').startsWith(w)), m && m.controls.map((c) => c.word));
    ok(`${width} wide: every control's words are on one line (nothing breaks mid-word)`, m && m.controls.every((c) => c.lines === 1), m && m.controls.filter((c) => c.lines !== 1));
    ok(`${width} wide: no control spills out of itself, and the bar has no sideways scroll`, m && m.controls.every((c) => c.overflow <= 1) && m.barOverflow <= 1, m);
    ok(`${width} wide: ${m && m.rows} row(s) of controls - whole controls move to a second row when they do not fit`, m && m.rows >= 1 && m.rows <= 3, m);
    ok(`${width} wide: no page error`, errors.length === 0, errors);
    await ctx.close();
  }
  {
    // a long title still leaves the controls whole
    const { ctx, page } = await open({ ...BASE_SET, graphics: true, transcriberTools: true }, 'light', 1024);
    await load(page, { blocks: [{ type: 'para', text: 'Before.' }, { type: 'graphic', svg: DRAW, title: 'A very long title for a picture of a pond with a lake and some reeds and a boat', alt: 'x' }] });
    const m = await barMetrics(page);
    ok('1024 wide, a long title: the controls are still whole', m && m.controls.every((c) => c.lines === 1 && c.overflow <= 1), m);
    await ctx.close();
  }

  // the tick boxes
  {
    const { ctx, page, errors } = await open({ ...BASE_SET, graphics: true, transcriberTools: true });
    await load(page, model([{ type: 'graphic', svg: PLAIN, title: 'A hill', alt: 'A hill with a name' }]));
    const cards = '#editor .doc-graphic-block';
    const svgOf = (i) => page.evaluate((n) => (document.querySelectorAll('#editor .graphic-preview-svg-wrap svg')[n] || {}).outerHTML || '', i);
    ok('both boxes start ticked; the card draws the pattern fill and the braille label', await page.evaluate(() => [...document.querySelectorAll('#editor .doc-graphic-block')].every((c) => c.querySelector('.graphic-textures-box').checked && c.querySelector('.graphic-labels-box').checked)) && /fill="url\(#tx-dots\)"/.test(await svgOf(0)) && /⠇⠁⠅⠑/.test(await svgOf(0)));
    ok('a picture from outside the drawing tool has braille label groups', /class="tactile-braille-label"/.test(await svgOf(1)), (await svgOf(1)).slice(0, 300));
    const stored = await blockSvg(page, 0);
    ok('the block the braille, previews and eBraille read has the pattern fill and the braille label while the boxes are ticked', /fill="url\(#tx-dots\)"/.test(stored) && /⠇⠁⠅⠑/.test(stored), stored.slice(0, 200));

    // Textures off
    await page.locator(`${cards} >> nth=0`).locator('.graphic-textures-box').click();
    await page.waitForTimeout(900);
    let svg = await svgOf(0);
    ok('Textures off: the card has no pattern fill, the area is a plain outline', !/fill="url\(/.test(svg) && /<rect[^>]*fill="none"[^>]*stroke="#000"/.test(svg), svg.slice(0, 400));
    ok('Textures off: the braille label and the line are untouched', /⠇⠁⠅⠑/.test(svg) && /<line /.test(svg));
    ok('Textures off: the keyboard is still on the tick box (the card was rebuilt)', await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('graphic-textures-box') && !document.activeElement.checked));
    ok('Textures off: the second picture (not from the drawing tool) is unchanged', /class="tactile-braille-label"/.test(await svgOf(1)));
    let blk = await blockSvg(page, 0);
    ok('Textures off: the block the braille, previews and eBraille read has no pattern fill either', !/fill="url\(/.test(blk) && /⠇⠁⠅⠑/.test(blk), blk.slice(0, 300));
    const xmlOff = await page.evaluate(() => window.exportCurrentDocumentXml());
    const saved = (xml, i = 0) => { const all = [...xml.matchAll(/<img src="data:image\/svg\+xml;base64,([^"]+)"/g)].map((m) => Buffer.from(m[1], 'base64').toString('utf8')); return all[i] || ''; };
    ok('Textures off: the saved file still holds the full drawing (the pattern fill is kept) and records the box as off', /fill="url\(#tx-dots\)"/.test(saved(xmlOff)) && /data-textures="off"/.test(saved(xmlOff)), saved(xmlOff).slice(0, 300));

    // Braille labels off
    await page.locator(`${cards} >> nth=0`).locator('.graphic-labels-box').click();
    await page.waitForTimeout(900);
    svg = await svgOf(0);
    ok('Braille labels off: the drawing\'s label shows its print text, not the braille', !/⠇⠁⠅⠑/.test(svg) && />Lake<\/text>/.test(svg), svg.slice(0, 500));
    await page.locator(`${cards} >> nth=1`).locator('.graphic-labels-box').click();
    await page.waitForTimeout(900);
    svg = await svgOf(1);
    ok('Braille labels off: the braille label groups are gone and the print label is shown instead', !/tactile-braille-label/.test(svg) && />Hill<\/text>/.test(svg), svg.slice(0, 500));
    blk = await blockSvg(page, 0);
    ok('Braille labels off: the block the braille, previews and eBraille read shows the print text', !/⠇⠁⠅⠑/.test(blk) && />Lake<\/text>/.test(blk), blk.slice(0, 300));

    // the eBraille copy
    await page.click('#downloadBtn');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#downloadEbrlItem')]);
    const dest = (await dl.path()) || '';
    const files = await unzip((() => { const b = readFileSync(dest); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); })());
    const dec = new TextDecoder();
    const gsvg = [...files.keys()].filter((k) => /^graphics\/.*\.svg$/.test(k)).map((k) => dec.decode(files.get(k)));
    ok('eBraille: the graphics in the package have no pattern fill and show the print label, the first one as plain outlines', gsvg.length >= 2 && !/fill="url\(/.test(gsvg[0]) && />Lake<\/text>/.test(gsvg[0]) && !/tactile-braille-label/.test(gsvg[1]) && />Hill<\/text>/.test(gsvg[1]), gsvg.map((x) => x.slice(0, 200)));

    // save and reopen
    const xml = await page.evaluate(() => window.exportCurrentDocumentXml());
    ok('the save holds both choices on the first drawing, and still the whole drawing', /data-textures="off"/.test(saved(xml)) && /data-braille-labels="off"/.test(saved(xml)) && /⠇⠁⠅⠑/.test(saved(xml)) && /fill="url\(#tx-dots\)"/.test(saved(xml)));
    await page.evaluate(() => window.markDocumentClean && window.markDocumentClean());
    await page.evaluate(() => window.modelToLexical({ blocks: [{ type: 'para', text: 'Empty.' }] }));
    await page.waitForTimeout(500);
    await page.setInputFiles('#loadFileInput', { name: 'graphic-card.xml', mimeType: 'text/xml', buffer: Buffer.from(xml) });
    await page.waitForSelector('#editor .doc-graphic-block .graphic-textures-box', { timeout: 20000 });
    await page.waitForTimeout(1200);
    const re = await page.evaluate(() => [...document.querySelectorAll('#editor .doc-graphic-block')].map((c) => ({ t: c.querySelector('.graphic-textures-box').checked, l: c.querySelector('.graphic-labels-box').checked })));
    ok('reopened: the first graphic has both boxes unticked, the second has Braille labels unticked and Textures ticked', re.length >= 2 && !re[0].t && !re[0].l && re[1].t && !re[1].l, re);
    svg = await svgOf(0);
    ok('reopened: the card is drawn as plain outlines with the print label', !/fill="url\(/.test(svg) && />Lake<\/text>/.test(svg), svg.slice(0, 300));
    // ticking back gives back exactly what was drawn
    await page.locator(`${cards} >> nth=0`).locator('.graphic-textures-box').click(); await page.waitForTimeout(800);
    await page.locator(`${cards} >> nth=0`).locator('.graphic-labels-box').click(); await page.waitForTimeout(800);
    svg = await svgOf(0);
    ok('ticking both back gives back the pattern fill and the braille label', /fill="url\(#tx-dots\)"/.test(svg) && /⠇⠁⠅⠑/.test(svg), svg.slice(0, 300));
    ok('editor: no page error', errors.length === 0, errors);
    await ctx.close();
  }

  // axe on a card, light and dark
  for (const scheme of ['light', 'dark']) {
    const { ctx, page, errors } = await open({ ...BASE_SET, graphics: true, transcriberTools: true }, scheme, 1280);
    await load(page, model());
    const v = await axeScan(page, '#editor .doc-graphic-block');
    ok(`[${scheme}] axe (WCAG 2 A/AA): nothing to fix on a graphic card`, v.length === 0, v);
    await page.locator('#editor .doc-graphic-block .graphic-textures-box').click();
    await page.waitForTimeout(800);
    const v2 = await axeScan(page, '#editor .doc-graphic-block');
    ok(`[${scheme}] axe: nothing to fix with Textures off`, v2.length === 0, v2);
    await page.click('#btnInsertMenu'); await page.click('#btnGraphicMenu');
    const v3 = await axeScan(page, '#btnGraphicMenu, #graphicSubmenu');   // (btnMath no longer carries aria-pressed: test-insert-menu-axe.mjs scans the whole menu)
    ok(`[${scheme}] axe: nothing to fix in the Insert menu with the Graphic submenu open`, v3.length === 0, v3);
    ok(`[${scheme}] no page error`, errors.length === 0, errors);
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`\n=== Graphic card and Insert > Graphic [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
