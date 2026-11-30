#!/usr/bin/env node
// R16 (fable-review-11nov.md): maths-heavy books, measure first. Measures how Emboss copes with the maths textbook
// tests/nimas_samples/9781946636171NIMAS.xml (825 equations) in the editor and in Quick Mode, in Chrome, WebKit and Firefox.
//
//   node Emboss/scripts/serve.mjs 8163 &
//   node Emboss/scripts/measure-maths-heavy.mjs 8163 [--engines chrome,webkit,firefox] [--reps 3] [--grid min|all]
//        [--only editor|quick] [--cfg SUBSTR] [--file PATH] [--json OUT.json] [--no-typing] [--no-scroll]
//
// What it measures, per engine, per configuration (Transcriber tools off/on x graphics switch off/on, and a copy of the book with every
// <m:math>/<math> removed, made in the OS temp folder, to separate the cost of maths from the cost of text), repeated --reps times (default 3), median reported:
//   load      choosing the file -> braille pane complete (the last 'render:tactileDisplay' perf mark of window.__embossPerf, once nothing has
//             come for 2 s) and -> page responsive again (total blocking time and longest block from a 10 ms timer heartbeat that works in
//             every engine; Chrome's 'longtask' observer is read as well and reported as lt-*)
//   memory    Chrome only: performance.memory and the CDP Performance.getMetrics (after a forced garbage collection). WebKit and Firefox give no number.
//   maths     how many <math-field> elements exist, how many have a shadow root, how many have their content built, DOM nodes in the light tree and in the shadow roots
//   scroll    the editor pane scrolled top to bottom in steps: total blocking time, longest block, time of each step to the next paint
//   typing    20 characters typed one at a time near the middle of the book, each waiting for the braille pane to update: key -> input event,
//             key -> next paint (rAF + message), key -> braille pane updated (the next 'render:tactileDisplay' mark); then 20 in a burst
//   quick     Quick Mode converting the same file (file chosen -> result shown, TBT, longest block)
// Every number is printed with the 1-minute load average at the time (the machine is shared; compare runs only at similar loads).
//
// It changes no setting of the user's browser: each run is a brand-new isolated browser context (own localStorage, thrown away at the end) seeded with
// the settings of the configuration, and the only server state it touches is none. It writes nothing but the temp copy of the book (and --json).
import { launchBrowser } from '../tests/lib/launch-browser.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf('--' + n); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const PORT = Number(argv.find((a) => /^\d+$/.test(a)) || 8163);
const BASE = `http://localhost:${PORT}`;
const ENGINES = String(flag('engines', 'chrome,webkit,firefox')).split(',').map((s) => s.trim()).filter(Boolean);
const REPS = Number(flag('reps', 3));
const GRID = flag('grid', 'min');
const ONLY = flag('only', '');
const CFG = flag('cfg', '');   // only the configurations whose name contains this (several: "a|b")
const JSON_OUT = flag('json', '');
const QUERY = String(flag('query', '')).replace(/^\??/, '');   // R16b: a URL switch for the editor page, e.g. --query mathpics=1 (equations as pictures); '' = none. Since R16c (13 Nov 2026) no switch = automatic: the textbook opens as pictures, so time R16a's live-field build with --query mathpics=0
const DO_TYPING = !argv.includes('--no-typing');
const DO_SCROLL = !argv.includes('--no-scroll');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOOK = String(flag('file', path.resolve(HERE, '../tests/nimas_samples/9781946636171NIMAS.xml')));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'emboss-measure-maths-'));
const NOMATH = path.join(TMP, 'no-maths-' + path.basename(BOOK));
{
  const xml = fs.readFileSync(BOOK, 'utf8');
  fs.writeFileSync(NOMATH, xml.replace(/<(m:)?math\b[\s\S]*?<\/(m:)?math>/g, ''));
}
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 38, lines: 25 };

// resident memory (MB) of this script's own descendant processes (the browser it launched), read with ps; nothing is signalled
const treeRssMB = () => {
  try {
    const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
    const kids = new Map();
    for (const [pid, ppid, rss] of rows) { if (!kids.has(ppid)) kids.set(ppid, []); kids.get(ppid).push([pid, rss]); }
    let sum = 0; const q = [process.pid];
    while (q.length) { for (const [pid, rss] of kids.get(q.pop()) || []) { sum += rss; q.push(pid); } }
    return sum / 1024;
  } catch { return NaN; }
};
const median = (a) => { const b = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); if (!b.length) return NaN; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const load1 = () => os.loadavg()[0];
const f0 = (x) => (Number.isFinite(x) ? String(Math.round(x)) : 'n/a');
const f1 = (x) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toFixed(1) : 'n/a');

// in every page, before its own scripts: perf marks, the timer heartbeat, the long-task observer and the file-chosen clock
const INIT = () => {
  if (window !== window.top) return;
  window.__embossPerf = [];
  const m = (window.__m = { gaps: [], lt: [], t0: 0, keys: [], tDone: 0 });
  const INT = 10;
  let last = performance.now();
  const tick = () => { const n = performance.now(); const d = n - last - INT; if (d > 20) m.gaps.push([n - d, d]); last = n; setTimeout(tick, INT); };
  setTimeout(tick, INT);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) m.lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch { /* not in WebKit / Firefox */ }
  document.addEventListener('change', (e) => {
    if (e.target && (e.target.id === 'loadFileInput' || e.target.id === 'fileInput')) { m.t0 = performance.now(); m.gaps.length = 0; m.lt.length = 0; window.__embossPerf = []; }
  }, true);
  // R16b: the moment every equation is built (a live field or a picture; no R16a placeholder left), after the file was chosen
  setInterval(() => {
    if (m.tAllBuilt || !m.t0) return;
    const e = document.querySelectorAll('#editor .math-embed').length;
    if (e >= 100 && !document.querySelector('#editor .math-pending') && document.querySelectorAll('#editor math-field, #editor .math-pic').length >= e) m.tAllBuilt = performance.now();
  }, 100);
  const paint = (cb) => requestAnimationFrame(() => { const ch = new MessageChannel(); ch.port1.onmessage = () => cb(performance.now()); ch.port2.postMessage(0); });
  window.__paintAfter = paint;
  window.addEventListener('keydown', (e) => { m.keys.push({ ch: e.key, tKey: performance.now() }); }, true);
  window.addEventListener('input', () => {
    const k = m.keys[m.keys.length - 1];
    if (!k || k.tInput) return;
    k.tInput = performance.now();
    paint((t) => { k.tPaint = t; });
  }, true);
};

// blocking figures from the heartbeat between a and b (page clock): [totalBlockingTime, longest, count of blocks > 50 ms]
const blocking = (gaps, a, b) => {
  let tbt = 0, longest = 0, n = 0;
  for (const [s, d] of gaps) { if (s < a || s > b) continue; if (d > longest) longest = d; if (d > 50) { tbt += d - 50; n++; } }
  return { tbt, longest, n };
};
const blockingLT = (lt, a, b) => {
  let tbt = 0, longest = 0, n = 0;
  for (const [s, d] of lt) { if (s < a || s > b) continue; if (d > longest) longest = d; tbt += d - 50; n++; }
  return { tbt, longest, n };
};

async function newPage(browser, engine, settings) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript((s) => { try { if (s) localStorage.setItem('emboss-settings', JSON.stringify(s)); } catch { /* ignore */ } }, settings);
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  if (engine === 'chrome') { try { page.__cdp = await ctx.newCDPSession(page); await page.__cdp.send('Performance.enable'); } catch { /* no CDP */ } }
  page.__rss0 = treeRssMB();
  page.on('dialog', (d) => d.accept());
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  return { ctx, page, errors };
}

async function waitQuietMarks(page, quietMs = 2000, cap = 300000) {
  const t = Date.now();
  let prev = -1, since = Date.now();
  while (Date.now() - t < cap) {
    const n = await page.evaluate(() => { const p = window.__embossPerf; return p.length + ':' + document.querySelectorAll('#editor math-field').length + ':' + (p.length && p[p.length - 1][0]); });
    if (n !== prev) { prev = n; since = Date.now(); } else if (Date.now() - since >= quietMs && /:render:tactileDisplay$/.test(n)) return true;   // a render finished and nothing has come for quietMs
    await page.waitForTimeout(250);
  }
  return false;
}

async function chromeMemory(page, ctx, engine, rss0) {
  const out = { rssDeltaMB: treeRssMB() - rss0 };
  if (engine !== 'chrome') return out;
  try { out.perfMemoryMB = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : NaN)); } catch { /* ignore */ }
  try {
    const cdp = page.__cdp;
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await cdp.send('Performance.getMetrics');
    const g = (n) => (metrics.find((x) => x.name === n) || {}).value;
    out.jsHeapUsedMB = g('JSHeapUsedSize') / 1048576;
    out.jsHeapTotalMB = g('JSHeapTotalSize') / 1048576;
    out.cdpNodes = g('Nodes');
    out.cdpListeners = g('JSEventListeners');
    out.cdpLayoutCount = g('LayoutCount');
    out.cdpRecalcStyleCount = g('RecalcStyleCount');
    out.cdpLayoutS = g('LayoutDuration');
    out.cdpRecalcS = g('RecalcStyleDuration');
    out.cdpScriptS = g('ScriptDuration');
    out.cdpTaskS = g('TaskDuration');
  } catch (e) { out.cdpError = String(e).slice(0, 100); }
  return out;
}

const mathCounts = (page) => page.evaluate(() => {
  const mfs = [...document.querySelectorAll('#editor math-field')];
  let shadow = 0, built = 0, shadowNodes = 0, shadowSheets = 0;
  for (const m of mfs) {
    const r = m.shadowRoot;
    if (r) { shadow++; const n = r.querySelectorAll('*').length; shadowNodes += n; shadowSheets += (r.adoptedStyleSheets || []).length + r.querySelectorAll('style').length; if (r.querySelector('.ML__latex, .ML__mathlive, .ML__base')) built++; }
  }
  return {
    mathFields: mfs.length, withShadowRoot: shadow, contentBuilt: built, shadowNodes, shadowStyleSheets: shadowSheets,
    lightNodes: document.getElementsByTagName('*').length, editorNodes: document.querySelectorAll('#editor *').length,
    kbButtons: document.querySelectorAll('#editor .math-kb-btn').length, plotButtons: document.querySelectorAll('#editor .math-plot-btn').length,
    pictures: document.querySelectorAll('#editor .math-pic').length, embeds: document.querySelectorAll('#editor .math-embed').length,
    mathLiveDefined: !!customElements.get('math-field'),
  };
});

async function scrollRun(page) {
  return page.evaluate(async () => {
    const m = window.__m;
    const ed = document.getElementById('editor');
    let sc = null;
    for (let e = ed; e; e = e.parentElement) { const cs = getComputedStyle(e); if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 5) { sc = e; break; } }
    if (!sc) sc = document.scrollingElement;
    const total = sc.scrollHeight, view = sc.clientHeight;
    const step = Math.max(view * 0.9, total / 120);
    sc.scrollTop = 0;
    await new Promise((r) => window.__paintAfter(r));
    const a = performance.now();
    const times = [];
    let steps = 0;
    for (let y = 0; y < total; y += step) {
      const t = performance.now();
      sc.scrollTop = y;
      await new Promise((r) => window.__paintAfter(r));
      times.push(performance.now() - t);
      steps++;
      await new Promise((r) => setTimeout(r, 30));
    }
    const b = performance.now();
    return { a, b, steps, total, view, times, scroller: sc.id || sc.tagName };
  });
}

async function typingRun(page) {
  // a plain paragraph near the middle of the book
  const ok = await page.evaluate(() => {
    const ed = document.getElementById('editor');
    const kids = [...ed.children];
    const mid = kids.length >> 1;
    let best = null;
    for (let d = 0; d < kids.length; d++) {
      for (const i of [mid + d, mid - d]) {
        const k = kids[i];
        if (k && k.tagName === 'P' && !k.querySelector('math-field, .math-embed') && (k.textContent || '').length > 60) { best = k; break; }
      }
      if (best) break;
    }
    if (!best) return false;
    best.scrollIntoView({ block: 'center' });
    ed.focus({ preventScroll: true });
    const w = document.createTreeWalker(best, NodeFilter.SHOW_TEXT);
    let t, last = null;
    while ((t = w.nextNode())) last = t;
    const sel = getSelection();
    sel.collapse(last, last.textContent.length);
    return true;
  });
  if (!ok) return { error: 'no plain paragraph found' };
  await page.waitForTimeout(800);
  const paced = [];
  for (let i = 0; i < 20; i++) {
    const before = await page.evaluate(() => ({ nk: window.__m.keys.length, nm: window.__embossPerf.length }));
    await page.keyboard.press(i % 2 ? 'b' : 'a');
    const r = await page.evaluate(async ({ nk, nm }) => {
      const m = window.__m, deadline = performance.now() + 40000;
      const k = m.keys[nk];
      let tb = 0, fmt = NaN;
      while (performance.now() < deadline) {
        const mk = window.__embossPerf.slice(nm).find((x) => x[0] === 'render:tactileDisplay');
        if (mk && k && k.tPaint) { tb = mk[1]; const f = window.__embossPerf.slice(nm); const a = f.find((x) => x[0] === 'render:before-format'), b = f.find((x) => x[0] === 'render:formatDocument'); if (a && b) fmt = b[1] - a[1]; break; }
        await new Promise((r) => setTimeout(r, 15));
      }
      if (!k) return null;
      return { toInput: k.tInput - k.tKey, toPaint: k.tPaint - k.tKey, toBraille: tb ? tb - k.tKey : NaN, format: fmt };
    }, before);
    paced.push(r);
  }
  // burst: 20 characters with no waiting
  const b0 = await page.evaluate(() => ({ nk: window.__m.keys.length, t: performance.now() }));
  for (let i = 0; i < 20; i++) await page.keyboard.press(i % 2 ? 'd' : 'c');
  await page.waitForTimeout(1500);
  const burst = await page.evaluate(async (nk) => {
    await new Promise((r) => setTimeout(r, 500));
    return window.__m.keys.slice(nk).map((k) => ({ toInput: k.tInput - k.tKey, toPaint: k.tPaint - k.tKey }));
  }, b0.nk);
  await waitQuietMarks(page, 1500, 60000);
  const bl = await page.evaluate(([a]) => ({ gaps: window.__m.gaps.filter((g) => g[0] >= a), lt: window.__m.lt.filter((g) => g[0] >= a) }), [b0.t]);
  return { paced, burst, burstBlock: blocking(bl.gaps, 0, Infinity), burstLT: blockingLT(bl.lt, 0, Infinity) };
}

async function editorRun(browser, engine, cfg, bookPath) {
  const settings = { ...BASE_SET, transcriberTools: cfg.tools, graphics: cfg.graphics };
  const { ctx, page, errors } = await newPage(browser, engine, settings);
  const res = { load1: load1(), errors };
  try {
    await page.goto(BASE + '/web/editor/index.html' + (QUERY ? '?' + QUERY : ''), { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.modelToLexical === 'function' && document.getElementById('editor') && document.getElementById('editor').innerText.includes('Chapter One'), null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    await page.setInputFiles('#loadFileInput', bookPath);
    const completed = await waitQuietMarks(page, 2000, 300000);
    const d = await page.evaluate(() => {
      const m = window.__m, marks = window.__embossPerf;
      const td = marks.filter((x) => x[0] === 'render:tactileDisplay');
      const rs = marks.filter((x) => x[0] === 'render:start');
      return { t0: m.t0, firstRender: rs.length ? rs[0][1] - m.t0 : NaN, firstBraille: td.length ? td[0][1] - m.t0 : NaN, lastBraille: td.length ? td[td.length - 1][1] - m.t0 : NaN, renders: td.length, end: performance.now(), gaps: m.gaps.slice(), lt: m.lt.slice() };
    });
    res.completed = completed;
    res.allBuiltMs = await page.evaluate(() => (window.__m.tAllBuilt ? window.__m.tAllBuilt - window.__m.t0 : NaN));   // R16b: the file chosen -> every equation built (field or picture)
    res.firstRenderMs = d.firstRender; res.firstBrailleMs = d.firstBraille; res.brailleCompleteMs = d.lastBraille; res.renders = d.renders;
    // everything after the file was chosen, up to now minus the 2 s of quiet
    const win = blocking(d.gaps, d.t0 - 30, d.end - 1500);
    res.tbtMs = win.tbt; res.longestMs = win.longest; res.longTasks = win.n;
    const lw = blockingLT(d.lt, d.t0 - 30, d.end - 1500);
    res.ltTbtMs = d.lt.length || engine === 'chrome' ? lw.tbt : NaN; res.ltLongestMs = engine === 'chrome' ? lw.longest : NaN;
    Object.assign(res, await mathCounts(page));
    Object.assign(res, await chromeMemory(page, ctx, engine, page.__rss0));
    if (DO_SCROLL) {
      const s = await scrollRun(page);
      await page.waitForTimeout(600);
      const g = await page.evaluate(([a, b]) => ({ gaps: window.__m.gaps.filter((x) => x[0] >= a && x[0] <= b + 600), lt: window.__m.lt.filter((x) => x[0] >= a && x[0] <= b + 600) }), [s.a, s.b]);
      const bl = blocking(g.gaps, 0, Infinity);
      res.scroll = { steps: s.steps, totalPx: s.total, scroller: s.scroller, tbtMs: bl.tbt, longestMs: bl.longest, blocks: bl.n, stepMedianMs: median(s.times), stepWorstMs: Math.max(...s.times), ltTbtMs: engine === 'chrome' ? blockingLT(g.lt, 0, Infinity).tbt : NaN };
    }
    if (DO_TYPING) {
      const t = await typingRun(page);
      if (t.error) res.typing = t;
      else {
        const col = (k) => t.paced.filter(Boolean).map((x) => x[k]);
        const bt = t.burst.map((x) => x.toPaint);
        res.typing = {
          toInputMedian: median(col('toInput')), toInputWorst: Math.max(...col('toInput')),
          toPaintMedian: median(col('toPaint')), toPaintWorst: Math.max(...col('toPaint')),
          toBrailleMedian: median(col('toBraille')), toBrailleWorst: Math.max(...col('toBraille').filter(Number.isFinite)),
          formatMedian: median(col('format')),
          burstPaintMedian: median(bt), burstPaintWorst: Math.max(...bt), burstTbtMs: t.burstBlock.tbt, burstLongestMs: t.burstBlock.longest,
        };
      }
    }
    res.load1End = load1();
  } catch (e) { res.error = String(e).slice(0, 300); }
  await ctx.close();
  return res;
}

async function quickRun(browser, engine, bookPath) {
  const { ctx, page, errors } = await newPage(browser, engine, { ...BASE_SET, simpleMode: true, transcriberTools: false, graphics: false });   // simpleMode: that is what keeps a person in Quick Mode
  const res = { load1: load1(), errors };
  try {
    await page.goto(BASE + '/web/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!document.getElementById('fileInput'), null, { timeout: 60000 });
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
      const m = window.__m;
      const iv = setInterval(() => {
        const r = document.getElementById('result'), b = document.getElementById('downloadBtn');
        if (m.t0 && r && !r.hidden && b && !b.disabled) { m.tDone = performance.now(); clearInterval(iv); }
      }, 50);
    });
    await page.setInputFiles('#fileInput', bookPath);
    await page.waitForFunction(() => window.__m.tDone > 0, null, { timeout: 300000, polling: 200 });
    await page.waitForTimeout(1500);
    const d = await page.evaluate(() => ({ t0: window.__m.t0, done: window.__m.tDone, end: performance.now(), gaps: window.__m.gaps.slice(), lt: window.__m.lt.slice() }));
    res.toBrailleMs = d.done - d.t0;
    const w = blocking(d.gaps, d.t0 - 30, d.end);
    res.tbtMs = w.tbt; res.longestMs = w.longest; res.longTasks = w.n;
    if (engine === 'chrome') { const l = blockingLT(d.lt, d.t0 - 30, d.end); res.ltTbtMs = l.tbt; res.ltLongestMs = l.longest; }
    Object.assign(res, await chromeMemory(page, ctx, engine, page.__rss0));
  } catch (e) { res.error = String(e).slice(0, 300); }
  await ctx.close();
  return res;
}

// ---- run ----
const CONFIGS = [
  { id: 'book tools-off graphics-off', book: 'full', tools: false, graphics: false },
  { id: 'book tools-on  graphics-off', book: 'full', tools: true, graphics: false },
  { id: 'book tools-off graphics-on ', book: 'full', tools: false, graphics: true },
  { id: 'book tools-on  graphics-on ', book: 'full', tools: true, graphics: true },
  { id: 'no-maths tools-off graphics-off', book: 'nomath', tools: false, graphics: false },
  { id: 'no-maths tools-on  graphics-on ', book: 'nomath', tools: true, graphics: true },
];
if (GRID === 'all') CONFIGS.push({ id: 'no-maths tools-on  graphics-off', book: 'nomath', tools: true, graphics: false }, { id: 'no-maths tools-off graphics-on ', book: 'nomath', tools: false, graphics: true });

const launchers = { chrome: () => launchBrowser({}, 'chrome'), webkit: () => launchBrowser({}, 'webkit'), firefox: () => launchBrowser({}, 'firefox') };
const all = { started: new Date().toISOString(), port: PORT, reps: REPS, book: BOOK, engines: {} };
const medianOf = (runs, pick) => median(runs.map(pick));
for (const engine of ENGINES) {
  const browser = await launchers[engine]();
  const version = browser.version();
  console.log(`\n===== ${engine} ${version} (load average at start ${f1(load1())}) =====`);
  const E = (all.engines[engine] = { version, editor: {}, quick: {} });
  if (ONLY !== 'quick') {
    for (const cfg of CONFIGS.filter((c) => !CFG || CFG.split('|').some((s) => c.id.includes(s)))) {
      const runs = [];
      for (let r = 0; r < REPS; r++) {
        const x = await editorRun(browser, engine, cfg, cfg.book === 'full' ? BOOK : NOMATH);
        runs.push(x);
        console.log(`  [${cfg.id}] run ${r + 1}: braille ${f0(x.brailleCompleteMs)} ms, TBT ${f0(x.tbtMs)}, longest ${f0(x.longestMs)}, all built ${f0(x.allBuiltMs)} ms, math-fields ${x.mathFields}, pictures ${x.pictures}, load ${f1(x.load1)}${x.error ? ' ERROR ' + x.error : ''}`);
      }
      E.editor[cfg.id] = { runs, median: {
        allBuiltMs: medianOf(runs, (x) => x.allBuiltMs), pictures: medianOf(runs, (x) => x.pictures),
        brailleCompleteMs: medianOf(runs, (x) => x.brailleCompleteMs), firstBrailleMs: medianOf(runs, (x) => x.firstBrailleMs), tbtMs: medianOf(runs, (x) => x.tbtMs), longestMs: medianOf(runs, (x) => x.longestMs),
        jsHeapUsedMB: medianOf(runs, (x) => x.jsHeapUsedMB), rssDeltaMB: medianOf(runs, (x) => x.rssDeltaMB), perfMemoryMB: medianOf(runs, (x) => x.perfMemoryMB), cdpNodes: medianOf(runs, (x) => x.cdpNodes),
        mathFields: medianOf(runs, (x) => x.mathFields), withShadowRoot: medianOf(runs, (x) => x.withShadowRoot), contentBuilt: medianOf(runs, (x) => x.contentBuilt),
        lightNodes: medianOf(runs, (x) => x.lightNodes), shadowNodes: medianOf(runs, (x) => x.shadowNodes),
        scrollTbtMs: medianOf(runs, (x) => x.scroll && x.scroll.tbtMs), scrollLongestMs: medianOf(runs, (x) => x.scroll && x.scroll.longestMs), scrollStepMedianMs: medianOf(runs, (x) => x.scroll && x.scroll.stepMedianMs), scrollStepWorstMs: medianOf(runs, (x) => x.scroll && x.scroll.stepWorstMs),
        typeInputMedian: medianOf(runs, (x) => x.typing && x.typing.toInputMedian), typePaintMedian: medianOf(runs, (x) => x.typing && x.typing.toPaintMedian), typePaintWorst: medianOf(runs, (x) => x.typing && x.typing.toPaintWorst),
        typeBrailleMedian: medianOf(runs, (x) => x.typing && x.typing.toBrailleMedian), typeBrailleWorst: medianOf(runs, (x) => x.typing && x.typing.toBrailleWorst), typeFormatMedian: medianOf(runs, (x) => x.typing && x.typing.formatMedian),
        burstPaintMedian: medianOf(runs, (x) => x.typing && x.typing.burstPaintMedian), burstPaintWorst: medianOf(runs, (x) => x.typing && x.typing.burstPaintWorst), burstTbtMs: medianOf(runs, (x) => x.typing && x.typing.burstTbtMs),
        load1: medianOf(runs, (x) => x.load1),
      } };
    }
  }
  if (ONLY !== 'editor') {
    const runs = [];
    for (let r = 0; r < REPS; r++) {
      const x = await quickRun(browser, engine, BOOK);
      runs.push(x);
      console.log(`  [quick mode] run ${r + 1}: to braille ${f0(x.toBrailleMs)} ms, TBT ${f0(x.tbtMs)}, longest ${f0(x.longestMs)}, load ${f1(x.load1)}${x.error ? ' ERROR ' + x.error : ''}`);
    }
    E.quick = { runs, median: { toBrailleMs: medianOf(runs, (x) => x.toBrailleMs), tbtMs: medianOf(runs, (x) => x.tbtMs), longestMs: medianOf(runs, (x) => x.longestMs), jsHeapUsedMB: medianOf(runs, (x) => x.jsHeapUsedMB), rssDeltaMB: medianOf(runs, (x) => x.rssDeltaMB), load1: medianOf(runs, (x) => x.load1) } };
  }
  await browser.close();
  // a table per engine (medians of REPS runs)
  console.log(`\n--- ${engine}: medians of ${REPS} runs ---`);
  const hdr = ['configuration', 'braille ms', 'TBT ms', 'longest', 'heapMB', 'rssMB', 'mathflds', 'shadow', 'built', 'DOM+shadow', 'scrTBT', 'scrStepW', 'keyPaint', 'keyPaintW', 'keyBrl', 'format', 'burstTBT', 'load'];
  console.log(hdr.join(' | '));
  for (const [id, v] of Object.entries(E.editor)) {
    const m = v.median;
    console.log([id, f0(m.brailleCompleteMs), f0(m.tbtMs), f0(m.longestMs), f0(m.jsHeapUsedMB), f0(m.rssDeltaMB), f0(m.mathFields), f0(m.withShadowRoot), f0(m.contentBuilt), f0(m.lightNodes + m.shadowNodes), f0(m.scrollTbtMs), f0(m.scrollStepWorstMs), f0(m.typePaintMedian), f0(m.typePaintWorst), f0(m.typeBrailleMedian), f0(m.typeFormatMedian), f0(m.burstTbtMs), f1(m.load1)].join(' | '));
  }
  if (E.quick.median) { const q = E.quick.median; console.log(`quick mode: to braille ${f0(q.toBrailleMs)} ms, TBT ${f0(q.tbtMs)}, longest ${f0(q.longestMs)}, heap ${f0(q.jsHeapUsedMB)} MB, rss +${f0(q.rssDeltaMB)} MB, load ${f1(q.load1)}`); }
}
if (JSON_OUT && JSON_OUT !== true) { fs.writeFileSync(JSON_OUT, JSON.stringify(all, null, 1)); console.log('\nwrote ' + JSON_OUT); }
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
