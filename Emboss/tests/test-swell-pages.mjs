// R23 stage 1 (fable-review-11nov.md; Paul's decision D-R6, 11 Nov 2026): "Print graphic pages for swell paper" in the editor.
// Proves, in Chrome (the browser's print and its PDF are Chrome's; WebKit and Firefox cannot be driven to a true-size PDF here):
//   - Export > "Print graphic pages for swell paper..." appears only when the document is made for swell paper, the graphics switch is on and the document
//     has a tactile graphic - and not otherwise (Paper, text only; switch off; no graphic);
//   - the BRF of a swell-paper document leaves a numbered blank page after each graphic's title/note/key (BANA Tactile Graphics 5.12.1), and the numbers
//     after it run on; a text-only target has no such page;
//   - the item opens one window (as Print title page does), writes one printable page per graphic, calls print, and says so;
//   - each page's braille page number is the number the BRF prints on the page it left;
//   - the page is the size it says, in millimetres (measured in the page and in the PDF Chrome makes from it), @page has no margin, the 100% note is
//     there on screen and not in print, and the page has only black and white;
//   - a blocked pop-up is reported, nothing else happens;
//   - an axe-core WCAG 2 A/AA scan of the print window finds nothing.
//
// Usage: node Emboss/scripts/serve.mjs 8170 &   then   node Emboss/tests/test-swell-pages.mjs [port]
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { fileURLToPath } from 'node:url';
import { launchBrowser, ENGINE, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8170);
const BASE = `http://localhost:${PORT}`;
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const browser = await launchBrowser();
const EDITOR = '/web/editor/index.html';
const DRAWN = (id, label) => `<svg xmlns="http://www.w3.org/2000/svg" data-units="mm" width="80mm" height="50mm" viewBox="0 0 80 50"><defs><pattern id="p${id}" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="0.6" fill="#000"/></pattern></defs><rect x="2" y="2" width="40" height="30" fill="url(#p${id})" stroke="#444" stroke-width="1"/><circle cx="60" cy="25" r="15" fill="#cccccc" stroke="#000" stroke-width="1" opacity="0.5"/><g data-t-kind="label" data-print="${label}"><text x="10" y="45" font-size="8" textLength="12.4" lengthAdjust="spacingAndGlyphs" fill="#000">⠁⠃</text></g></svg>`;
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 40, lines: 25, graphics: true, transcriberTools: true, madeFor: 'paper-swell' };

const open = async (settings) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('gs')) { sessionStorage.setItem('gs', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); } } catch {} }, settings);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE + EDITOR, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.openPrintSwellPages === 'function' && typeof window.lastBrf === 'string' && window.lastBrf.length > 0, null, { timeout: 60000 });
  await page.waitForTimeout(500);
  return { ctx, page, errors };
};
const load = async (page, graphics) => {
  const blocks = [{ type: 'title', text: 'Flower book' }, { type: 'para', text: 'Before the first picture.' }];
  graphics.forEach((g, i) => { blocks.push({ type: 'graphic', svg: g.svg, title: g.title, alt: g.alt || '' }); blocks.push({ type: 'para', text: `Text after picture ${i + 1}.` }); });
  await page.evaluate(async (m) => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical(m); await window.render(); }, { blocks });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 });
  await page.waitForTimeout(700);
};
const itemShown = (page) => page.evaluate(() => { const e = document.getElementById('printSwellPagesItem'); return !!e && !e.hidden; });
const intercept = (page, { block = false } = {}) => page.evaluate((blockIt) => {
  window.__print = { opened: 0, printed: 0, html: null, closed: 0 };
  window.open = () => {
    window.__print.opened++;
    if (blockIt) return null;
    return { document: { open() {}, write(h) { window.__print.html = h; }, close() {} }, focus() {}, print() { window.__print.printed++; }, close() { window.__print.closed++; } };
  };
}, block);
const clickItem = async (page) => { await page.click('#downloadBtn'); await page.waitForSelector('#downloadMenu:not([hidden])'); await page.click('#printSwellPagesItem'); await page.waitForTimeout(900); };
const brfPages = (page) => page.evaluate(() => window.lastBrf.split('\f').map((p) => p.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''))));
const settingsOf = (over) => ({ ...BASE_SET, ...over });

console.log(`--- Print graphic pages for swell paper [${ENGINE_LABEL}] ---`);

// 1. when the item is offered
{
  const cases = [
    ['swell paper, graphics on, one graphic', {}, true, true],
    ['Paper (text only): no item', { madeFor: 'paper' }, true, false],
    ['graphics switch off: no item', { graphics: false }, true, false],
    ['swell paper, graphics on, but no graphic in the document: no item', {}, false, false],
  ];
  for (const [name, over, withGraphic, want] of cases) {
    const { ctx, page, errors } = await open(settingsOf(over));
    await load(page, withGraphic ? [{ svg: DRAWN(1, 'A'), title: 'Flower' }] : []);
    await page.click('#downloadBtn'); await page.waitForSelector('#downloadMenu:not([hidden])');
    ok(`item ${want ? 'offered' : 'not offered'}: ${name}`, (await itemShown(page)) === want);
    ok(`no console/page errors (${name})`, !errors.length, errors);
    await ctx.close();
  }
}

// 2. the BRF leaves a numbered blank page; the window gets one page per graphic with the page's own number
{
  const { ctx, page, errors } = await open(settingsOf({}));
  await load(page, [{ svg: DRAWN(1, 'A'), title: 'Flower', alt: 'A flower with a leaf.' }, { svg: DRAWN(2, 'B'), title: 'Stem', alt: 'A stem.' }]);
  const pages = await brfPages(page);
  const nonBlank = (p) => p.filter((l) => l !== '');
  ok('BRF: the graphic\'s note (cell 7, 5.6.2) stays on the text page, without the "instead of a graphic" label', pages[0].some((l) => /^\s{6}@\.</.test(l)) && !pages[0].some((l) => /,TACT/.test(l)), pages[0]);
  const blank = pages.map((p, i) => ({ i, p })).filter(({ p }) => nonBlank(p).length <= 2 && !p.some((l) => /[a-z]{3}/i.test(l.replace(/#.*$/, '')) && !/FLOWER BOOK/i.test(l)));
  ok('BRF: two pages are left blank (a running head and a number only)', blank.length === 2, blank.map((b) => b.i));
  ok('BRF: no dot rows for the drawings', !pages.flat().some((l) => /^[=]+$/.test(l)));
  const numberOf = (p) => { const last = nonBlank(p).pop() || ''; return last.trim(); };
  const nums = blank.map((b) => numberOf(b.p));
  ok('BRF: each blank page carries its braille page number', nums.every((n) => /^#[A-J]+$/.test(n)), nums);

  await intercept(page);
  await clickItem(page);
  const r = await page.evaluate(() => window.__print);
  ok('one window opened', r.opened === 1);
  ok('print was called', r.printed === 1);
  ok('the window got a page (HTML)', typeof r.html === 'string' && r.html.length > 1000);
  ok('one printable page per graphic', (r.html.match(/class="swell-page"/g) || []).length === 2);
  ok('@page is the sheet (268 x 270 mm for 40 x 25) with no margin', /@page\s*\{\s*size:\s*268mm 270mm;\s*margin:\s*0/.test(r.html), r.html.slice(0, 600));
  ok('the 100% note is in the page for the screen only', /Print at 100%/.test(r.html) && /@media print\s*\{\s*\.screen-only\s*\{\s*display:\s*none/.test(r.html));
  // the numbers: page index (0-based) i of the BRF is braille page i+1
  const wantNums = blank.map((b) => b.i + 1);
  const gotNums = [...r.html.matchAll(/Braille page (\d+)/g)].map((m) => +m[1]);
  ok('each page names the braille page the BRF left for it', JSON.stringify(gotNums) === JSON.stringify(wantNums), { gotNums, wantNums });
  ok('a pattern id is made unique to its page (two drawings, one window)', r.html.includes('g1-p1') && r.html.includes('g2-p2'));
  ok('the drawing is kept as drawn: the colours are black or white only inside the printed pages', (() => {
    const sheets = (r.html.match(/<svg[\s\S]*?<\/svg>\s*<\/section>/g) || []).join('');
    const bad = [...sheets.matchAll(/(?:fill|stroke)="(#[0-9a-fA-F]{3,8})"/g)].map((m) => m[1].toLowerCase()).filter((c) => !['#000000', '#ffffff'].includes(c));
    return bad.length === 0 && !/opacity="0\./.test(sheets);
  })());
  ok('the drawing\'s braille label stays dots at true cell size (r = 0.75 mm), never text in a font', !/<text[^>]*>[\u2800-\u28ff]+<\/text>/.test(r.html) && /<circle[^>]*r="0\.75"/.test(r.html));
  ok('no console/page errors', !errors.length, errors);

  // 3. measured: open the HTML as a page, check the size of a page in mm, make the PDF Chrome would print
  const view = await ctx.newPage();
  await view.setContent(r.html);
  const geom = await view.evaluate(() => {
    const el = document.querySelector('.swell-page');
    const probe = document.createElement('div'); probe.style.cssText = 'position:absolute;left:0;top:0;width:100mm;height:100mm;visibility:hidden'; document.body.appendChild(probe);
    const pxPerMm = probe.getBoundingClientRect().width / 100;
    const b = el.getBoundingClientRect();
    return { w: b.width / pxPerMm, h: b.height / pxPerMm, count: document.querySelectorAll('.swell-page').length, bannerHidden: null };
  });
  ok('a page is 268 x 270 mm on screen', Math.abs(geom.w - 268) < 0.6 && Math.abs(geom.h - 270) < 0.6, geom);
  // Playwright can print to PDF only in Chrome; the other engines say so (run-browser-suites counts the line)
  if (ENGINE === 'chrome') {
    const pdf = await view.pdf({ preferCSSPageSize: true, printBackground: true });
    const text = pdf.toString('latin1');
    const boxes = [...text.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [+m[1] * 25.4 / 72, +m[2] * 25.4 / 72]);
    const pageObjs = (text.match(/\/Type\s*\/Page[^s]/g) || []).length;
    ok('the PDF Chrome makes has two pages', pageObjs === 2, pageObjs);
    ok('every PDF page is 268 x 270 mm', boxes.length >= 1 && boxes.every(([w, h]) => Math.abs(w - 268) < 1 && Math.abs(h - 270) < 1), boxes);
  } else console.log(`  - skipped in ${ENGINE_LABEL}: the number and size of the printed PDF pages (only Chrome can print to PDF in the test)`);
  // the 100% note and the headings are screen only: the print view hides them
  await view.emulateMedia({ media: 'print' });
  const hidden = await view.evaluate(() => [...document.querySelectorAll('.screen-only')].every((e) => getComputedStyle(e).display === 'none'));
  ok('in print, the notes and headings are hidden (black text would raise on swell paper)', hidden);
  await view.emulateMedia({ media: 'screen' });
  // axe on the print window
  await view.addScriptTag({ path: AXE });
  const axe = await view.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }));
  ok('axe WCAG 2 A/AA: nothing to fix in the print window', axe.violations.length === 0, axe.violations.map((v) => ({ id: v.id, nodes: v.nodes.length, html: v.nodes[0] && v.nodes[0].html.slice(0, 160) })));
  await view.close();
  await ctx.close();
}

// 4. a blocked pop-up is said, nothing printed
{
  const { ctx, page, errors } = await open(settingsOf({}));
  await load(page, [{ svg: DRAWN(1, 'A'), title: 'Flower' }]);
  await intercept(page, { block: true });
  await clickItem(page);
  const r = await page.evaluate(() => ({ p: window.__print, said: (document.getElementById('announce') || {}).textContent || '' }));
  ok('a blocked pop-up: window.open tried once, nothing printed', r.p.opened === 1 && r.p.printed === 0);
  ok('a blocked pop-up is explained', /Pop-up blocked/i.test(r.said), r.said);
  ok('no console/page errors', !errors.length, errors);
  await ctx.close();
}

// 5. Paper (text only): the same document makes a BRF with no blank page
{
  const { ctx, page } = await open(settingsOf({ madeFor: 'paper' }));
  await load(page, [{ svg: DRAWN(1, 'A'), title: 'Flower', alt: 'A flower.' }]);
  const pages = await brfPages(page);
  ok('Paper (text only): one page, the graphic is a note on it, no blank page', pages.length === 1 && /TACTILE GRAPHIC/i.test(pages[0].join('\n')), pages.length);
  await ctx.close();
}

// 6. cleanup batch item 4: with volumes (volumePages) each volume's pages are numbered again from 1, so the print pages name the volume and the number the BRF
//    gives that page in its volume (not the number in the one-document layout)
{
  const { ctx, page, errors } = await open(settingsOf({ volumePages: 4 }));
  await load(page, [1, 2, 3, 4].map((i) => ({ svg: DRAWN(i, 'A'), title: `Fig ${i}`, alt: `Figure ${i}.` })));
  await intercept(page);
  await clickItem(page);
  const r = await page.evaluate(() => window.__print);
  const found = [...(r.html || "").matchAll(/<h2[^>]*>[^<]*Volume (\d+), braille page (\d+)/g)].map((m) => [+m[1], +m[2]]);   // the headings (the sheets' aria-labels say it too)
  ok('volumes: every print page names its volume and its number in that volume', found.length === 4 && new Set(found.map((f) => f[0])).size >= 2, found);
  ok('volumes: the page numbers restart in the next volume (a later volume has a number lower than an earlier one\'s)', found.some((f, i) => i && f[0] > found[i - 1][0] && f[1] < found[i - 1][1]), found);
  ok('no console/page errors (volumes)', !errors.length, errors);
  await ctx.close();
}

await browser.close();
console.log(`\n=== swell-pages [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) { console.error('Failures:', failures.map((f) => f.name)); process.exit(1); }
console.log('All swell-pages checks passed.');
