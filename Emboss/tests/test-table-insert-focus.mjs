// F12-11 step 1 (Paul, 10 Dec 2026; found by ChatGPT's review of the Lexical blocks): after Insert > Table the keyboard goes to the first
// cell of the NEW table. It used to go to the last table in the document, so a table inserted above an existing one left the cursor in the
// wrong table. Chrome by default (EMBOSS_ENGINE for another; tests/lib/launch-browser.mjs).
// Usage: node Emboss/scripts/serve.mjs 8137 &   then   node Emboss/tests/test-table-insert-focus.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('tif')) { sessionStorage.setItem('tif', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', transcriberTools: true })); } } catch {} });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
page.on('dialog', (d) => d.accept());
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.insertTable === 'function', null, { timeout: 60000 });
  // Wait for the start-up document (the sample) to finish loading first, or it can replace ours afterwards (it did in WebKit).
  await page.waitForFunction(() => document.querySelectorAll('#editor > *').length > 0, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const discard = page.locator('button:has-text("Discard")');
  if (await discard.isVisible().catch(() => false)) await discard.click();
  // Two paragraphs; the first table goes after the second.
  await page.evaluate(async () => { window.markDocumentClean?.(); window.modelToLexical({ blocks: [
    { type: 'para', text: 'First paragraph.' },
    { type: 'para', text: 'Second paragraph.' },
  ] }); await window.render?.(); });
  await page.waitForTimeout(500);
  const placeCaret = (text) => page.evaluate((t) => {
    const w = document.createTreeWalker(document.getElementById('editor'), NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) { const at = n.data.indexOf(t); if (at >= 0) { const r = document.createRange(); r.setStart(n, at + t.length); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.getElementById('editor').focus(); return true; } }
    return false;
  }, text);
  await placeCaret('Second paragraph.');
  await page.waitForTimeout(200);
  await page.evaluate(() => window.insertTable(2, 2, 'spatial'));
  await page.waitForTimeout(800);
  const tablesAfterFirst = await page.evaluate(() => document.querySelectorAll('#editor .doc-table-block').length);
  ok('the first table is inserted', tablesAfterFirst === 1, { tablesAfterFirst });
  // Mark the existing table, then insert a new one ABOVE it (after the first paragraph).
  await page.evaluate(() => document.querySelector('#editor .doc-table-block').setAttribute('data-test-old', '1'));
  // A real click and End, so every engine's editor takes the caret there (a script-set selection did not reach WebKit's).
  await page.locator('#editor p', { hasText: 'First paragraph.' }).click();
  await page.keyboard.press('End');
  await page.waitForTimeout(300);
  await page.evaluate(() => window.insertTable(2, 2, 'spatial'));
  await page.waitForTimeout(1000);
  const state = await page.evaluate(() => {
    const tables = [...document.querySelectorAll('#editor .doc-table-block')];
    const a = document.activeElement;
    const inTable = a?.closest?.('.doc-table-block');
    const newAt = tables.findIndex((t) => !t.hasAttribute('data-test-old'));
    return { count: tables.length, newAt, focusInTable: tables.indexOf(inTable), focusInOld: !!inTable?.hasAttribute('data-test-old'), cell: a?.classList?.contains('table-cell-input') ? `${a.dataset.row},${a.dataset.col}` : null };
  });
  ok('a second table is inserted, above the old one', state.count === 2 && state.newAt === 0, state);
  ok('the keyboard is in the NEW table (the first one in the document), not the old one', state.focusInTable === 0 && !state.focusInOld, state);
  ok('the keyboard is in a cell of it', !!state.cell, state);
  ok('no page errors', errors.length === 0, errors);
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n${LABELS[ENGINE]}: ${pass} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
