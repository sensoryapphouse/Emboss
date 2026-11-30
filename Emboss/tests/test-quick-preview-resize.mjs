// Found by random-action testing (14 Nov 2026, Chrome and Firefox, run 1274623784 session 3, "roundtrip-differs"): Quick Mode's braille preview of a
// document of more than 80 rows draws only the rows near its scroll position (web/braille-render.mjs, the virtual window), and worked out how many
// from the preview's height when it was drawn. The window was never redrawn when the preview's height changed (a window resized, a phone turned), so a
// preview drawn small and then made taller showed a few rows and blank space below them, while the same document drawn at the taller height showed
// them all. The monkey saw it as "the braille after Advanced editor and back is not the one before" (1372 / 2378 characters): nothing was lost, the
// first copy had been drawn when the window was smaller. The preview now follows its own size.
//
// Usage: node Emboss/scripts/serve.mjs 8137 &   then   node Emboss/tests/test-quick-preview-resize.mjs [port]   (EMBOSS_ENGINE=chrome|webkit|firefox)
// run-all-tests.mjs lists this as "browser (not run)" (it imports './lib/launch-browser.mjs').
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) || process.env.PORT || 8137);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(HERE, 'fixtures', 'monkey-repro', '2026-11-14-1274623784-chrome-s3-roundtrip-differs', 'docs', '01-file_0197_Volume_197_Diverse_Corpus.xml');
let pass = 0; const failures = [];
const ok = (name, cond, detail) => { if (cond) { pass++; console.log(`  ✓ ok    ${name}`); } else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail !== undefined ? ': ' + JSON.stringify(detail) : ''}`); } };

// how far down the preview the drawn rows reach, against how far down it needs them (its own height, or the end of the document)
const coverage = (page) => page.evaluate(async () => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await new Promise((r) => setTimeout(r, 300));
  const p = document.getElementById('preview');
  const w = p.querySelector('.brl-virtual-window'), sp = p.querySelector('.brl-virtual-spacer');
  if (!w || !sp) return { virtual: false };
  const rows = [...w.children];
  const reach = rows.reduce((m, r) => Math.max(m, parseFloat(r.style.top || '0') + r.offsetHeight), 0);
  const total = parseFloat(sp.style.height);
  return { virtual: true, rows: rows.length, reach, need: Math.min(total, p.scrollTop + p.clientHeight), total, h: p.clientHeight, text: p.textContent.replace(/\s/g, '').length };
});
const preview = (page) => page.evaluate(async () => {
  const p = document.getElementById('preview');
  if (p.scrollTop !== 0) { p.scrollTop = 0; p.dispatchEvent(new Event('scroll')); }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await new Promise((r) => setTimeout(r, 400));
  return p.textContent.replace(/\s/g, '');
});
const resultShown = (page) => page.waitForFunction(() => { const r = document.getElementById('result'); return r && !r.hidden && (document.getElementById('resultMeta')?.textContent || '').trim().length > 0; }, null, { timeout: 120000 });

const browser = await launchBrowser();
try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 420 }, locale: 'en-GB' });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('pv')) { sessionStorage.setItem('pv', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: true, mode: 'ukaaf', standard: 'ukaaf', grade: 'g2', brailleCode: 'en-ueb-g2', uiLanguage: 'en', transcriberTools: true })); } } catch {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${PORT}/web/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.__quickFreshBrf === 'function', null, { timeout: 60000 });
  await page.locator('#fileInput').setInputFiles(FILE);
  await resultShown(page);
  await page.waitForTimeout(1500);
  const small = await coverage(page);
  ok('the document is long enough for the virtual window', small.virtual, small);
  ok('drawn small, the rows reach the bottom of the preview', small.reach >= small.need - 1, small);
  await page.setViewportSize({ width: 1300, height: 1300 });
  const tall = await coverage(page);
  ok('made taller, the preview is taller', tall.h > small.h, { small: small.h, tall: tall.h });
  ok('made taller, the rows are drawn down to the new bottom, no blank space', tall.reach >= tall.need - 1, tall);
  ok('made taller, there is more braille in the preview', tall.text > small.text, { small: small.text, tall: tall.text });
  await page.setViewportSize({ width: 560, height: 800 });
  const narrow = await coverage(page);
  ok('narrower and shorter, the rows still reach the bottom', narrow.reach >= narrow.need - 1, narrow);

  // the case the monkey found: loaded at 1300 x 900, then 560 x 800, Advanced editor and back
  await page.setViewportSize({ width: 1300, height: 900 });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.__quickFreshBrf === 'function', null, { timeout: 60000 });
  await page.locator('#fileInput').setInputFiles(FILE);
  await resultShown(page);
  await page.waitForTimeout(1500);
  await page.setViewportSize({ width: 560, height: 800 });
  await page.waitForTimeout(800);
  const before = await preview(page);
  await page.evaluate(() => window.markDocumentClean && window.markDocumentClean());
  await page.click('#advancedBtn');
  await page.waitForURL(/\/web\/editor\/index\.html/, { timeout: 30000 });
  await page.waitForFunction(() => typeof window.lastBrf === 'string' && window.lastBrf.length > 200, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  await page.click('#backToSimple');
  await page.waitForURL(/\/web\/index\.html/, { timeout: 30000 });
  await resultShown(page);
  await page.waitForTimeout(2000);
  const after = await preview(page);
  ok('after Advanced editor and back, the braille preview is the one before', before.length > 500 && after === before, { before: before.length, after: after.length });
  ok('no page error', errors.length === 0, errors);
  await ctx.close();
} finally { await browser.close(); }
console.log(`\n=== Quick Mode preview follows its size [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
