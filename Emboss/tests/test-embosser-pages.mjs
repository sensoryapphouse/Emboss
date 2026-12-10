// R23 stage 2 (fable-review-11nov.md; Paul's decision D-R6, 11 Nov 2026): "Print graphic pages for ..." for the graphics embossers, in the editor.
// Sibling of test-swell-pages.mjs (stage 1, swell paper). Proves, in Chrome:
//   - the Export item appears for swell paper, ViewPlus, APH and Index (with the graphics switch on and a tactile graphic) and its label names the target;
//     it does not appear for Romeo, text-only Paper, Monarch, Dot Pad, switch off, or no graphic;
//   - the BRF of an embosser document leaves a numbered blank page after the graphic's title/note/key (BANA Tactile Graphics 5.12.1), like swell;
//     Romeo / text-only Paper do not;
//   - the window gets the target's own words, the sheet size (268 x 270 mm for 40 x 25), greys kept for ViewPlus/APH and black/white only for Index;
//   - R23c: the item's hint says "Not yet tested on a real embosser" for ViewPlus, APH and Index, and not for swell paper;
//   - the printed PDF Chrome makes from it has the sheet's size; example PDFs are written to EMBOSS_EXAMPLE_DIR when it is set.
//
// Usage: node Emboss/scripts/serve.mjs 8172 &   then   node Emboss/tests/test-embosser-pages.mjs [port]
import { writeFileSync, mkdirSync } from 'node:fs';
import { launchBrowser, ENGINE, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8172);
const BASE = `http://localhost:${PORT}`;
const OUT = process.env.EMBOSS_EXAMPLE_DIR || '';
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const browser = await launchBrowser();
const EDITOR = '/web/editor/index.html';
const DRAWN = (id) => `<svg xmlns="http://www.w3.org/2000/svg" data-units="mm" width="80mm" height="50mm" viewBox="0 0 80 50"><defs><pattern id="p${id}" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="0.6" fill="#000"/></pattern></defs><rect x="2" y="2" width="40" height="30" fill="url(#p${id})" stroke="#444" stroke-width="1"/><circle cx="60" cy="25" r="15" fill="#cccccc" stroke="#000" stroke-width="1"/><rect x="45" y="2" width="30" height="10" fill="#7a7a7a"/><g data-t-kind="label" data-print="A"><text x="10" y="45" font-size="8" textLength="12.4" lengthAdjust="spacingAndGlyphs" fill="#000">⠁⠃</text></g></svg>`;
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 40, lines: 25, graphics: true, transcriberTools: true };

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
const load = async (page, withGraphic) => {
  const blocks = [{ type: 'title', text: 'Flower book' }, { type: 'para', text: 'Before the first picture.' }];
  if (withGraphic) { blocks.push({ type: 'graphic', svg: DRAWN(1), title: 'Flower', alt: 'A flower with a leaf.' }); blocks.push({ type: 'para', text: 'Text after the picture.' }); }
  await page.evaluate(async (m) => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical(m); await window.render(); }, { blocks });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 });
  await page.waitForTimeout(700);
};
const menu = (page) => page.evaluate(() => { const e = document.getElementById('printSwellPagesItem'); return { shown: !!e && !e.hidden, label: e ? (e.querySelector('.menu-item-lbl') || {}).textContent : '', hint: e ? (e.querySelector('.menu-item-hint') || {}).textContent : '' }; });
const openMenu = async (page) => { await page.click('#downloadBtn'); await page.waitForSelector('#downloadMenu:not([hidden])'); };
const intercept = (page) => page.evaluate(() => {
  window.__print = { opened: 0, printed: 0, html: null };
  window.open = () => { window.__print.opened++; return { document: { open() {}, write(h) { window.__print.html = h; }, close() {} }, focus() {}, print() { window.__print.printed++; }, close() {} }; };
});
const brfPages = (page) => page.evaluate(() => window.lastBrf.split('\f').map((p) => p.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''))));

console.log(`--- Print graphic pages for graphics embossers [${ENGINE_LABEL}] ---`);

// 1. the item and its label, per target
const CASES = [
  ['swell', { madeFor: 'paper-swell' }, true, 'Print graphic pages for swell paper…'],
  ['viewplus', { madeFor: 'paper-graphics', embosser: 'viewplus' }, true, 'Print graphic pages for a ViewPlus embosser…'],
  ['aph', { madeFor: 'paper-graphics', embosser: 'aph' }, true, 'Print graphic pages for an APH embosser…'],
  ['index', { madeFor: 'paper-graphics', embosser: 'index' }, true, 'Print graphic pages for an Index embosser…'],
  ['romeo (no printed-page route): no item', { madeFor: 'paper-graphics', embosser: 'romeo' }, false, ''],
  ['text-only paper: no item', { madeFor: 'paper', embosser: 'generic' }, false, ''],
  ['monarch: no item', { madeFor: 'monarch' }, false, ''],
  ['dotpad: no item', { madeFor: 'dotpad' }, false, ''],
  ['viewplus with the graphics switch off: no item', { madeFor: 'paper-graphics', embosser: 'viewplus', graphics: false }, false, ''],
];
for (const [name, set, want, label] of CASES) {
  const { ctx, page, errors } = await open({ ...BASE_SET, ...set });
  await load(page, true);
  await openMenu(page);
  const m = await menu(page);
  ok(`item ${want ? 'offered' : 'not offered'}: ${name}`, m.shown === want, m);
  if (want) ok(`label names the target: ${name}`, m.label === label, m.label);
  // R23c (Paul, 13 Nov 2026): the three embosser targets are shipped marked "Not yet tested on a real embosser"; swell paper is not in doubt and carries no mark
  if (want) { const marked = /Not yet tested on a real embosser/.test(m.hint); ok(`the hint ${name === 'swell' ? 'has no "not yet tested" note' : 'says "Not yet tested on a real embosser"'}: ${name}`, name === 'swell' ? !marked : marked, m.hint); }
  ok(`no page errors (${name})`, !errors.length, errors);
  await ctx.close();
}
{
  const { ctx, page } = await open({ ...BASE_SET, madeFor: 'paper-graphics', embosser: 'viewplus' });
  await load(page, false);
  await openMenu(page);
  ok('viewplus with no graphic in the document: no item', !(await menu(page)).shown);
  await ctx.close();
}

// 2. the BRF and the window, per embosser target
const examples = {};
for (const [target, set] of [['viewplus', { madeFor: 'paper-graphics', embosser: 'viewplus' }], ['aph', { madeFor: 'paper-graphics', embosser: 'aph' }], ['index', { madeFor: 'paper-graphics', embosser: 'index' }], ['swell', { madeFor: 'paper-swell' }]]) {
  const { ctx, page, errors } = await open({ ...BASE_SET, ...set });
  await load(page, true);
  const pages = await brfPages(page);
  ok(`${target}: the BRF has three pages (text, the page left for the graphic, the rest)`, pages.length === 3, pages.length);
  const blank = pages[1].filter((l) => l !== '');
  ok(`${target}: the page left is blank except for the running head and its braille page number`, blank.length <= 2 && /^#B$/.test((blank.pop() || '').trim()), pages[1]);
  ok(`${target}: no dot rows for the drawing in the BRF`, !pages.flat().some((l) => /^[=]{4,}$/.test(l)));
  await intercept(page);
  await openMenu(page);
  await page.click('#printSwellPagesItem');
  await page.waitForTimeout(900);
  const r = await page.evaluate(() => window.__print);
  ok(`${target}: one window, printed once`, r.opened === 1 && r.printed === 1, r);
  const html = r.html || '';
  ok(`${target}: @page is 268 x 270 mm with no margin`, /@page\s*\{\s*size:\s*268mm 270mm;\s*margin:\s*0/.test(html));
  ok(`${target}: the page names braille page 2`, /Braille page 2/.test(html));
  const sheets = (html.match(/<svg[\s\S]*?<\/svg>\s*<\/section>/g) || []).join('');
  const colours = new Set([...sheets.matchAll(/(?:fill|stroke)="(#[0-9a-fA-F]{6})"/g)].map((m) => m[1].toLowerCase()));
  if (target === 'viewplus' || target === 'aph') {
    // (the editor's own drawing pipeline has already turned some of the test drawing's greys into textures and #111/#333; what must hold is that the page
    // keeps shades - some grey that is neither black nor white - and that every colour is a neutral grey)
    ok(`${target}: greys kept: shades other than black and white, all neutral`, [...colours].some((c) => c !== '#000000' && c !== '#ffffff') && [...colours].every((c) => c.slice(1, 3) === c.slice(3, 5) && c.slice(3, 5) === c.slice(5, 7)), [...colours]);
    ok(`${target}: the page says Windows driver and not swell paper`, /Windows driver/.test(html) && !/swell paper|heater/i.test(html.replace(/swell-[a-z-]+/g, '')));
  } else {
    ok(`${target}: black and white only`, [...colours].every((c) => c === '#000000' || c === '#ffffff'), [...colours]);
  }
  if (target === 'index') ok('index: the page says Index\'s own graphics software', /Index/.test(html) && /graphics software/.test(html));
  ok(`${target}: title of the window follows the target`, new RegExp(`<title>Graphic pages for ${{ viewplus: 'a ViewPlus embosser', aph: 'an APH embosser', index: 'an Index embosser', swell: 'swell paper' }[target]}</title>`).test(html));
  ok(`${target}: no page errors`, !errors.length, errors);
  const view = await ctx.newPage();
  await view.setContent(html);
  // Playwright can print to PDF only in Chrome; the other engines say so (run-browser-suites counts the line)
  if (ENGINE === 'chrome') {
    const pdf = await view.pdf({ preferCSSPageSize: true, printBackground: true });
    const boxes = [...pdf.toString('latin1').matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [+m[1] * 25.4 / 72, +m[2] * 25.4 / 72]);
    ok(`${target}: the PDF page is 268 x 270 mm`, boxes.length >= 1 && boxes.every(([w, h]) => Math.abs(w - 268) < 1 && Math.abs(h - 270) < 1), boxes);
    examples[target] = pdf;
  } else console.log(`  - skipped in ${ENGINE_LABEL}: ${target}: the size of the printed PDF page (only Chrome can print to PDF in the test)`);
  await view.close();
  await ctx.close();
}
if (OUT) { mkdirSync(OUT, { recursive: true }); for (const [k, v] of Object.entries(examples)) writeFileSync(`${OUT}/graphic-page-${k}.pdf`, v); console.log(`  example PDFs written to ${OUT}`); }

// 3. Romeo and text-only paper: the BRF has no blank page (graphic stays as before)
for (const [name, set] of [['romeo', { madeFor: 'paper-graphics', embosser: 'romeo' }], ['text-only paper', { madeFor: 'paper', embosser: 'generic' }]]) {
  const { ctx, page } = await open({ ...BASE_SET, ...set });
  await load(page, true);
  const pages = await brfPages(page);
  ok(`${name}: the BRF has no page left for a graphic`, pages.length === 1, pages.length);
  await ctx.close();
}

await browser.close();
console.log(`\n=== embosser-pages [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) { console.error('Failures:', failures.map((f) => f.name)); process.exit(1); }
console.log('All embosser-pages checks passed.');
