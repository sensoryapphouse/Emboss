// W18 (found by random-action testing, 4 Nov 2026): 30 undos in a row on a whole novel took over 40 s in Firefox. Measures it, in the engine given
// (EMBOSS_ENGINE=firefox|chrome|webkit; Firefox by default here), on Pride and Prejudice (tests/real_samples/epub/pride-and-prejudice-pg1342.epub):
// 30 separate edits (a letter typed, then a pause longer than the undo history's 400 ms), then 30 undos, each waited for until the page is free
// again; then 30 redos. Checks the text is back as it was after the undos and as edited after the redos, and that 30 undos take under
// LIMIT_S seconds (default 15; the budget is generous because a busy machine is slower). Not run by run-all (it needs a served build).
// Usage: node Emboss/tests/test-undo-speed.mjs [port]
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchBrowser, LABELS } from './lib/launch-browser.mjs';

const ENGINE = process.env.EMBOSS_ENGINE || 'firefox';
const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const LIMIT_S = Number(process.env.LIMIT_S || 15);
const BOOK = fileURLToPath(new URL('./real_samples/epub/pride-and-prejudice-pg1342.epub', import.meta.url));
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 400) : ''}`); }
};
const engine = LABELS[ENGINE] || ENGINE;
const browser = await launchBrowser({}, ENGINE);
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('w18')) { sessionStorage.setItem('w18', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ mode: 'bana', uiLanguage: 'en' })); } } catch { /* storage off */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.importFile === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  if (await page.evaluate(() => !!document.querySelector('#autosaveRecoverDialog[open]'))) await page.keyboard.press('Escape');
  const bytes = [...fs.readFileSync(BOOK)];
  const t0 = Date.now();
  await page.evaluate(async (b) => { window.markDocumentClean(); await window.importFile(new File([new Uint8Array(b)], 'pride-and-prejudice.epub', { type: 'application/epub+zip' })); await window.render(); }, bytes);
  console.log(`  (${engine}: the book opened in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  const idle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))));
  const text = () => page.evaluate(() => document.getElementById('editor').textContent.length);
  // the caret at the end of the first paragraph of the text
  await page.evaluate(() => { const p = document.querySelector('#editor p'); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); document.getElementById('editor').focus(); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await page.waitForTimeout(800);
  const before = await text();
  for (let i = 0; i < 30; i++) { await page.keyboard.type('x'); await page.waitForTimeout(550); }
  await idle();
  const edited = await text();
  ok(`${engine}: 30 letters typed as 30 separate edits`, edited === before + 30, { before, edited });
  const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
  const redoKey = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+y';
  let t = Date.now(); const each = [];
  for (let i = 0; i < 30; i++) { const s = Date.now(); await page.keyboard.press(undoKey); await idle(); each.push(Date.now() - s); }
  const undoS = (Date.now() - t) / 1000;
  ok(`${engine}: after 30 undos the text is as it was`, (await text()) === before, { now: await text(), before });
  ok(`${engine}: 30 undos in a row take under ${LIMIT_S} s (${undoS.toFixed(1)} s; slowest ${Math.max(...each)} ms)`, undoS < LIMIT_S, each);
  t = Date.now();
  for (let i = 0; i < 30; i++) { await page.keyboard.press(redoKey); await idle(); }
  const redoS = (Date.now() - t) / 1000;
  ok(`${engine}: after 30 redos the text is as edited`, (await text()) === edited);
  ok(`${engine}: 30 redos take under ${LIMIT_S} s (${redoS.toFixed(1)} s)`, redoS < LIMIT_S);
  await page.evaluate(async () => { await window.render(); });
  const brl = await page.evaluate(() => (window.lastBrf || '').length);
  ok(`${engine}: the braille is made after it all`, brl > 100000, brl);
  await ctx.close();
} catch (err) {
  failures.push(`threw: ${err && err.stack || err}`);
  console.error(err);
} finally {
  await browser.close();
}
ok(`${engine}: no page errors`, errors.length === 0, errors);
console.log(`\n=== Undo speed on a whole novel [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
