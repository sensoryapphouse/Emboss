// M6 (random-action testing, 14 Nov 2026, Firefox, Quick Mode): "the page did not answer within 5 s" after a book (Alice in Wonderland,
// ~1000 paragraphs) was opened. Measured: Quick Mode brailled the whole book in ONE synchronous call (formatDocument), and liblouis's
// WebAssembly is about 13 times slower in Firefox than in Chrome (4.9 s of the 5.1 s in Firefox, 0.37 s in Chrome, all inside lou_translateString),
// so the page was frozen for about 6 s. The editor already brailles through formatDocumentAsync, which lets the page answer between chunks of 150
// blocks; Quick Mode now does the same. The braille is the same (check-layout-parity).
//
// To make the test the same in every engine, the engine's translate is made slow (3 ms of busy work per call, about Firefox's speed) by
// rewriting engine/louis-browser.mjs as it is served; then the longest time the page's own timer could not run is measured while the book
// is brailled. One synchronous call would hold the page for more than 3.5 s; the chunks hold it for about a second.
// The braille shown must also be the one a synchronous format of the same document gives (window.__quickFreshBrf).
//
// Usage: node Emboss/scripts/serve.mjs 8258 &   then   node Emboss/tests/test-quickmode-responsive.mjs [port]   (EMBOSS_ENGINE=chrome|webkit|firefox)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright' through launch-browser.mjs).
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOOK = path.join(HERE, 'real_samples', 'html', 'alice-in-wonderland-pg11.html');
const ENGINE_JS = path.join(HERE, '..', 'engine', 'louis-browser.mjs');
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail !== '' ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};

let engineSrc = readFileSync(ENGINE_JS, 'utf8');
const burn = 'function __burn() { const t = performance.now(); while (performance.now() - t < 3) { /* slow engine */ } }\n';
for (const head of ['function rawTranslate(text, tableList = TABLES.uebG2, typeform = null) {', 'function rawTranslatePos(text, tableList = TABLES.uebG2, typeform = null) {']) {
  if (!engineSrc.includes(head)) throw new Error('the test needs updating: ' + head + ' is not in engine/louis-browser.mjs');
  engineSrc = engineSrc.replace(head, head + ' __burn();');
}
engineSrc += '\n' + burn;

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: true, mode: 'ukaaf', standard: 'ukaaf', grade: 'g2', brailleCode: 'en-ueb-g2', uiLanguage: 'en' })); } catch {} });
const page = await context.newPage();
await page.route('**/engine/louis-browser.mjs*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: engineSrc }));
try {
  await page.goto(`http://localhost:${PORT}/web/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.getElementById('fileInput'), null, { timeout: 20000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    window.__maxStall = 0;
    let last = performance.now();
    setInterval(() => { const n = performance.now(); window.__maxStall = Math.max(window.__maxStall, n - last); last = n; }, 20);
  });
  const t0 = Date.now();
  await page.setInputFiles('#fileInput', BOOK);
  // F12-4 (Paul, 10 Dec 2026): Quick Mode's "Braille ready below" line is gone; done = the result shown with its braille rows.
  await page.waitForFunction(() => !document.getElementById('result').hidden && (window.lastBrf || '').length > 0 && !!document.querySelector('#preview .brl-row'), null, { timeout: 120000 });
  const took = Date.now() - t0;
  const stall = await page.evaluate(() => window.__maxStall);
  console.log(`  (${ENGINE_LABEL}: the book took ${took} ms to braille; the page's longest stall was ${Math.round(stall)} ms)`);
  ok('the book is brailled', took > 0);
  ok('the page answers while the book is brailled (longest stall under 2.5 s; one synchronous call held it for 3.5 s or more)', stall < 2500, Math.round(stall));
  const same = await page.evaluate(async () => {
    const shown = window.__quickBrf ? window.__quickBrf() : null;
    const fresh = await window.__quickFreshBrf();
    return { fresh: fresh.length, shown: shown == null ? null : shown.length, equal: shown == null ? null : shown === fresh };
  });
  ok('the braille is the one a synchronous format of the same document gives', same.equal === true, same);
} finally {
  await browser.close();
}
console.log(`\n=== Quick Mode answers while a book is brailled [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
