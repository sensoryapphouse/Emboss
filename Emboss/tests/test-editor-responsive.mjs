// R16a (fable-review-11nov.md; Paul, 13 Nov 2026): the editor answers while a maths-heavy book is still being built.
//
// The maths textbook (825 equations) used to be built in one stretch in which the page could not answer (Chrome 14 s, WebKit 20 s,
// Firefox up to 48 s), and the toolbar's tab-stop code forced a full page layout on every key (31 ms a key in Chrome). Now:
//   1. opening the book never blocks the page for long, and a key typed while equations are still being built is handled quickly;
//   2. an equation not built yet shows its LaTeX (a readable placeholder with a name) in the usual place;
//   3. clicking, focusing or tabbing to such an equation builds its field at once, with the field focused;
//   4. every equation ends up with its field;
//   5. the toolbar's tab-stop code reads no layout (getComputedStyle / offsetParent) while typing.
//
// R16c (Paul, 13 Nov 2026): the maths textbook now opens with pictures by default, so these R16a checks (placeholders, chunked live fields) run with ?mathpics=0, which holds a
// document to live fields. The last checks here say the default (no link) opens the book with pictures and a small document with live fields.
//
// Usage: node Emboss/scripts/serve.mjs 8169 &   then   node Emboss/tests/test-editor-responsive.mjs 8169
// Runs in Chrome (default); EMBOSS_ENGINE=webkit|firefox for one other engine. Needs a served build; run-all-tests.mjs lists it as
// "browser (not run)".
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const BASE = `http://localhost:${PORT}`;
const BOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/test_samples/9781946636171NIMAS.xml');
const BLOCK_LIMIT_MS = 4000;     // the longest the page may fail to answer while the book opens (it was 14 000 to 48 000)
const KEY_LIMIT_MS = 2500;       // a key typed while the equations are being built must show within this

let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail !== '' ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};

const engine = LABELS[ENGINE];
const browser = await launchBrowser({}, ENGINE);
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en' })); } catch {}
    // a 25 ms heartbeat: how long the page was unable to run a timer
    const m = window.__resp = { gaps: [], last: performance.now(), layoutByToolbar: 0, on: false };
    setInterval(() => { const n = performance.now(); m.gaps.push([n, n - m.last - 25]); m.last = n; }, 25);
    // layout reads made by the toolbar's tab-stop code ("usable" / "ensureTabStop" / "initToolbar" in the stack)
    const fromToolbar = () => { const s = new Error().stack || ''; return /\busable\b|ensureTabStop/.test(s); };
    const gcs = window.getComputedStyle;
    window.getComputedStyle = function (...a) { if (m.on && fromToolbar()) m.layoutByToolbar++; return gcs.apply(this, a); };
    const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    if (d && d.get) Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { if (m.on && fromToolbar()) m.layoutByToolbar++; return d.get.call(this); } });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/web/editor/index.html?mathpics=0`, { waitUntil: 'load' });   // R16c: forced off, so R16a's chunked live fields are what is measured
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && document.getElementById('editor'), null, { timeout: 60000 });
  await page.waitForTimeout(1500);

  // ---- open the book
  const t0 = await page.evaluate(() => { window.__resp.gaps.length = 0; return performance.now(); });
  await page.setInputFiles('#loadFileInput', BOOK);
  // wait for the first equations to appear (placeholders or fields)
  await page.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length > 100, null, { timeout: 120000 });
  const total = await page.evaluate(() => document.querySelectorAll('#editor .math-embed').length);
  console.log(`  ${engine}: ${total} equations in the document`);
  ok(`${engine}: the book has its 825 equations`, total >= 800, total);

  // ---- 2. placeholders are readable (looked at at once, while the build is going on)
  const early = await page.evaluate(() => {
    const ph = [...document.querySelectorAll('#editor .math-pending')];
    return { n: ph.length, fields: document.querySelectorAll('#editor math-field').length,
      allText: ph.every((p) => p.textContent.trim().length > 0), allNamed: ph.every((p) => /^Equation: /.test(p.getAttribute('aria-label') || '')),
      allRole: ph.every((p) => p.getAttribute('role') === 'img' && p.tabIndex === 0), inEmbed: ph.every((p) => p.parentElement?.classList.contains('math-embed') && p.parentElement.getAttribute('data-latex')) };
  });
  console.log(`  ${engine}: early: ${early.n} placeholders, ${early.fields} fields`);
  ok(`${engine}: equations not built yet are placeholders (not a single 14-second pass)`, early.n > 0, early);
  ok(`${engine}: a placeholder shows the LaTeX, has the name "Equation: ...", role img, is focusable and sits in its .math-embed with data-latex`,
    early.n > 0 && early.allText && early.allNamed && early.allRole && early.inEmbed, early);

  // ---- 3. on demand: a click (dispatched in one task, so nothing else can build it first) builds the field at once
  const onDemand = await page.evaluate(() => {
    const phs = [...document.querySelectorAll('#editor .math-pending')];
    if (phs.length < 3) return { skipped: phs.length };
    const out = {};
    const last = phs[phs.length - 1].parentElement;
    last.scrollIntoView({ block: 'center' });
    last.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    out.clickBuilt = !!last.querySelector('math-field') && !last.querySelector('.math-pending');
    window.__clicked = last;
    return out;
  });
  if (onDemand.skipped === undefined) {
    // the field takes the focus (a frame or two after it is connected at most)
    onDemand.clickFocused = await page.waitForFunction(() => !!window.__clicked.querySelector('math-field')?.matches(':focus-within'), null, { timeout: 5000, polling: 20 }).then(() => true, () => false);
    // a placeholder given the keyboard focus (Tab, or script) is built at once
    const r = await page.evaluate(() => {
      const phs = [...document.querySelectorAll('#editor .math-pending')];
      if (!phs.length) return { none: true };
      const mid = phs[Math.floor(phs.length / 2)], e2 = mid.parentElement;
      mid.focus();
      return { focusBuilt: !!e2.querySelector('math-field') };
    });
    onDemand.focusBuilt = r.none ? true : r.focusBuilt;
  }
  if (onDemand.skipped !== undefined) console.log(`  (the build had already finished: ${onDemand.skipped} placeholders left; on-demand part not measured)`);
  else {
    ok(`${engine}: clicking an unbuilt equation builds its field at once`, onDemand.clickBuilt, onDemand);
    ok(`${engine}: ...and the field has the focus`, onDemand.clickFocused, onDemand);
    ok(`${engine}: giving a placeholder the keyboard focus builds its field at once`, onDemand.focusBuilt, onDemand);
  }

  // ---- 1. a key is handled while equations are still being built
  const pend0 = await page.evaluate(() => document.querySelectorAll('#editor .math-pending').length);
  await page.evaluate(() => {
    // the caret into the first heading text, at its end, by script (a click would first have to wait for the page)
    const h = document.querySelector('#editor h1, #editor h2, #editor p');
    const r = document.createRange(); r.selectNodeContents(h); r.collapse(false);
    document.getElementById('editor').focus();
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  const keyAt = await page.evaluate(() => performance.now());
  await page.keyboard.press('Q');
  const handled = await page.waitForFunction(() => document.getElementById('editor').innerText.includes('Q'), null, { timeout: 60000, polling: 20 }).then(() => true, () => false);
  const keyMs = await page.evaluate((k) => performance.now() - k, keyAt);
  const pend1 = await page.evaluate(() => document.querySelectorAll('#editor .math-pending').length);
  console.log(`  ${engine}: key handled in ${Math.round(keyMs)} ms with ${pend0} -> ${pend1} equations still to build`);
  ok(`${engine}: a key typed while equations are still being built is handled within ${KEY_LIMIT_MS} ms`, handled && keyMs < KEY_LIMIT_MS, { handled, keyMs, pend0, pend1 });
  ok(`${engine}: ...and it was typed while the build was still going on (otherwise this proves nothing)`, pend0 > 0 || onDemand.skipped !== undefined, { pend0 });

  // ---- 5. no layout read by the toolbar's tab-stop code while typing
  await page.evaluate(() => { window.__resp.layoutByToolbar = 0; window.__resp.on = true; });
  for (const k of 'abcdefghij') { await page.keyboard.press(k); await page.waitForTimeout(40); }
  await page.waitForTimeout(500);
  const layoutReads = await page.evaluate(() => { window.__resp.on = false; return window.__resp.layoutByToolbar; });
  ok(`${engine}: the toolbar's tab-stop code reads no layout (getComputedStyle / offsetParent) during 10 keys (${layoutReads} reads)`, layoutReads === 0, layoutReads);

  // ---- 4. every equation ends up built
  const done = await page.waitForFunction(() => document.querySelectorAll('#editor .math-pending').length === 0, null, { timeout: 240000, polling: 250 }).then(() => true, () => false);
  const tEnd = await page.evaluate((a) => performance.now() - a, t0);
  const fin = await page.evaluate(() => ({ embeds: document.querySelectorAll('#editor .math-embed').length, fields: document.querySelectorAll('#editor math-field').length,
    noField: [...document.querySelectorAll('#editor .math-embed')].filter((e) => !e.querySelector('math-field')).length }));
  console.log(`  ${engine}: all built ${Math.round(tEnd)} ms after the file was chosen: ${JSON.stringify(fin)}`);
  ok(`${engine}: every equation ends up with its field (no placeholder left)`, done && fin.noField === 0 && fin.fields === fin.embeds, fin);

  // the longest stretch the page failed to answer, from choosing the file to now
  const longest = await page.evaluate((a) => Math.max(0, ...window.__resp.gaps.filter((g) => g[0] >= a).map((g) => g[1])), t0);
  const blocked = await page.evaluate((a) => window.__resp.gaps.filter((g) => g[0] >= a && g[1] > 50).reduce((s, g) => s + g[1] - 50, 0), t0);
  console.log(`  ${engine}: longest stretch without an answer ${Math.round(longest)} ms; total blocking ${Math.round(blocked)} ms`);
  ok(`${engine}: the page never failed to answer for more than ${BLOCK_LIMIT_MS} ms while the book was opened and built`, longest < BLOCK_LIMIT_MS, longest);

  // the document is what it was: the typed letters are there, the equations unchanged
  const text = await page.evaluate(() => document.getElementById('editor').innerText);
  ok(`${engine}: the typed letters are in the document`, text.includes('Qabcdefghij'), { at: text.indexOf('abcdefghij'), near: text.slice(Math.max(0, text.indexOf('abcdefghij') - 60), text.indexOf('abcdefghij') + 70), head: text.slice(0, 150) });
  // ---- R16c: the default (no link): pictures for the book, live fields for a few equations
  {
    const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx2.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en' })); } catch {} });
    const p2 = await ctx2.newPage();
    p2.on('pageerror', (e) => errors.push(String(e)));
    p2.on('dialog', (d) => d.accept());
    await p2.goto(`${BASE}/web/editor/index.html`, { waitUntil: 'load' });
    await p2.waitForFunction(() => typeof window.modelToLexical === 'function' && document.getElementById('editor'), null, { timeout: 60000 });
    await p2.waitForTimeout(1500);
    const s0 = await p2.evaluate(() => performance.now());
    await p2.setInputFiles('#loadFileInput', BOOK);
    await p2.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length >= 800, null, { timeout: 180000 });
    await p2.waitForFunction(() => window.renderIsIdle?.() !== false, null, { timeout: 120000 }).catch(() => {});
    await p2.waitForTimeout(2000);
    const openMs = await p2.evaluate((a) => performance.now() - a, s0);
    const d = await p2.evaluate(() => ({ embeds: document.querySelectorAll('#editor .math-embed').length, pics: document.querySelectorAll('#editor .math-pic').length, fields: document.querySelectorAll('#editor math-field').length, pending: document.querySelectorAll('#editor .math-pending').length }));
    console.log(`  ${engine}: default, the book opened in ${Math.round(openMs)} ms: ${JSON.stringify(d)}`);
    ok(`${engine}: R16c - by default the book opens with pictures (no placeholder, no live field)`, d.embeds >= 800 && d.pics === d.embeds && d.fields === 0 && d.pending === 0, d);
    await p2.evaluate(async () => { window.markDocumentClean(); await window.importFile(new File(['<html><body><p>A <math><mi>a</mi></math> b <math><mi>c</mi></math> d.</p></body></html>'], 'small.html')); });
    await p2.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length === 2, null, { timeout: 30000 });
    await p2.waitForTimeout(1500);
    const sm = await p2.evaluate(() => ({ embeds: document.querySelectorAll('#editor .math-embed').length, pics: document.querySelectorAll('#editor .math-pic').length, fields: document.querySelectorAll('#editor math-field').length }));
    ok(`${engine}: R16c - a document with a few equations opened after the book has live fields`, sm.embeds === 2 && sm.fields === 2 && sm.pics === 0, sm);
    await ctx2.close();
  }
  ok(`${engine}: no page errors`, errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(`\n=== Editor responsive while the maths builds [${engine}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
