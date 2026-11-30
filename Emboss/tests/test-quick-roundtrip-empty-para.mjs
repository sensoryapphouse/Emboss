// Found by random-action testing (14 Nov 2026, WebKit, UKAAF): a document with an empty paragraph (one the user made, so the save writes
// <p class="bana-empty"></p>), sent to Quick Mode with "Quick Mode" and brought back with "Advanced editor", came back without it - the
// editor's save before had the paragraph (and, in a table document, 430 lines) and after the round trip it was gone (424 lines). A plain
// save and reopen kept it, because the reader marks such a paragraph keptEmpty; the hand-off carries the model, which had no such mark.
// This suite makes the empty paragraph (a space typed alone on a line), goes to Quick Mode and back, and checks the saved XML and the BRF are
// the same as before, with the empty paragraph first between two others and then next to a page number and a table.
//
// Usage: node Emboss/scripts/serve.mjs 8258 &   then   node Emboss/tests/test-quick-roundtrip-empty-para.mjs [port]
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 800) : ''}`); }
};
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const browser = await launchBrowser();
const EMPTIES = (xml) => (xml.match(/<(p|li) class="bana-empty">/g) || []).length;
const body = (xml) => xml.slice(xml.indexOf('<bodymatter'));

async function ready(page) {
  await page.waitForFunction(() => typeof window.exportCurrentDocumentXml === 'function' && typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(2000);
}
async function state(page) {
  await page.waitForTimeout(2500);
  return page.evaluate(() => ({ xml: window.exportCurrentDocumentXml(), brf: String(window.lastBrf || '') }));
}
async function goAndBack(page) {
  await page.evaluate(() => window.markDocumentClean && window.markDocumentClean());
  await page.click('#backToSimple');
  await page.waitForURL(/\/web\/index\.html/, { timeout: 15000 });
  await page.waitForTimeout(3500);
  await page.click('#advancedBtn');
  await page.waitForURL(/editor\/index\.html/, { timeout: 15000 });
  await ready(page);
}
async function run(name, build) {
  console.log(`--- ${name} ---`);
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('ed')) { sessionStorage.setItem('ed', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'ukaaf', grade: 'g2', uiLanguage: 'en' })); } } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await ready(page);
  await build(page);
  const before = await state(page);
  ok(`${name}: the document holds an empty paragraph or item before the trip`, EMPTIES(before.xml) === 1, body(before.xml));
  await goAndBack(page);
  const after = await state(page);
  ok(`${name}: the saved document is the same after Quick Mode and back`, body(after.xml) === body(before.xml), { before: body(before.xml), after: body(after.xml) });
  ok(`${name}: the braille is the same after Quick Mode and back`, after.brf === before.brf, { before: before.brf.slice(0, 300), after: after.brf.slice(0, 300) });
  ok(`${name}: a second trip changes nothing`, await (async () => { await goAndBack(page); const a2 = await state(page); return body(a2.xml) === body(before.xml); })());
  ok(`${name}: no page errors`, errors.length === 0, errors);
  await ctx.close();
}
try {
  await run('between two paragraphs', async (page) => {
    await page.click('#editor'); await page.keyboard.press(`${MOD}+a`); await page.keyboard.press('Delete');
    await page.keyboard.type('First'); await page.keyboard.press('Enter');
    await page.keyboard.type('Second'); await page.keyboard.press('Enter');
    await page.keyboard.type(' '); await page.keyboard.press('Enter');
    await page.keyboard.type('Third');
  });
  await run('before a page number and a table', async (page) => {
    await page.evaluate(async () => {
      window.markDocumentClean();
      window.modelToLexical({ blocks: [
        { type: 'heading', level: 1, text: 'Tables' },
        { type: 'para', text: 'Before.' },
        { type: 'para', text: '', keptEmpty: true },
        { type: 'pagenum', id: 'p-1', page: 'normal', label: '1' },
        { type: 'table', rows: [[{ text: 'a', header: true }, { text: 'b', header: true }], [{ text: '1' }, { text: '2' }]] },
      ] });
      await window.render();
    });
  });
  // The same loss, found when the first fix was checked (14 Nov 2026): an empty list item and an empty paragraph inside a box.
  await run('an empty list item', async (page) => {
    await page.evaluate(async () => {
      window.markDocumentClean();
      window.modelToLexical({ blocks: [
        { type: 'para', text: 'Before.' },
        { type: 'list', ordered: false, items: [{ text: 'one' }, { text: '', keptEmpty: true }, { text: 'three' }] },
        { type: 'para', text: 'After.' },
      ] });
      await window.render();
    });
  });
  await run('an empty paragraph inside a box', async (page) => {
    await page.evaluate(async () => {
      window.markDocumentClean();
      window.modelToLexical({ blocks: [
        { type: 'para', text: 'Before.' },
        { type: 'sidebar', blocks: [{ type: 'para', text: 'In the box.' }, { type: 'para', text: '', keptEmpty: true }, { type: 'para', text: 'Still in the box.' }] },
      ] });
      await window.render();
    });
  });
} finally {
  await browser.close();
}
console.log(`\n=== Empty paragraph through Quick Mode and back [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
