// R11 (Fable review 11 Nov 2026, finding 5): every built-in formula (web/formulas.js) and a list of typed samples go through the
// editor's own chain — the page's MathLive convertLatexToMathMl, then htmlNamedCharsToText + repairMathLiveScripts (what the editor's
// convertLatexCached does, web/editor/build-model.mjs since R33 step 14; the page does not expose it, so the chain is repeated here) — and are brailled
// in UEB ('ukaaf') and Nemeth ('bana') by the page's own maths engine. None may be rejected (error with `mathRejected`), except those
// named in KNOWN_REJECTED below: a NEW rejection fails the suite. The braille is kept as a REVIEW file (not gold):
// tests/fixtures/formula-list-braille.json, so a change in MathLive or MathCAT shows as a git diff. Differences are printed, not failed.
//
// Usage: node Emboss/scripts/serve.mjs 8153 &   then   node Emboss/tests/test-formula-list-braille.mjs [port] [--write]
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser } from './lib/launch-browser.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv.find((a) => /^\d+$/.test(a)) || process.env.PORT || 8137);
const WRITE = process.argv.includes('--write');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REVIEW = path.join(HERE, 'fixtures', 'formula-list-braille.json');

// Formulas MathCAT rejects today, by name -> the MathCAT message (substring). A listed formula that is no longer rejected also
// fails, so the list cannot go stale.
// The first run (11 Nov 2026) found 19 faults (invisible operators in the wrong place in fractions, scripts and accents; \dots; \overrightarrow;
// \ce{...} giving no MathML); all were repaired by R12 (input/omml.mjs repairMathLiveScripts and prepareLatexForMathLive; the ten chemistry
// formulas are plain LaTeX now), so the list is empty. A formula that cannot work is added here by name with MathCAT's message.
const KNOWN_REJECTED = {};

const TYPED = [
  ["prime f'(x)", "f'(x)"], ["prime f''(x)", "f''(x)"], ["prime f'''(x)", "f'''(x)"], ["prime y'", "y'"], ["prime g'(x)", "g'(x)"],
  ['f^2(x)', 'f^2(x)'], ['f^{-1}(x)', 'f^{-1}(x)'], ['sin^2 x', '\\sin^2 x'], ['sin^{-1} x', '\\sin^{-1}x'],
  ['f^{(n)}(x)', 'f^{(n)}(x)'], ["f_1'(x)", "f_1'(x)"],
  ['limit', '\\lim_{x\\to 0}\\frac{\\sin x}{x}=1'], ['limit to infinity', '\\lim_{n\\to\\infty}\\left(1+\\frac1n\\right)^n=e'],
  ['sum', '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}'], ['product', '\\prod_{k=1}^{n} k = n!'],
  ['definite integral', '\\int_0^1 x^2\\,dx'], ['indefinite integral', '\\int x\\,dx'], ['double integral', '\\iint_D f(x,y)\\,dA'],
  ['triple integral', '\\iiint_V f\\,dV'], ['contour integral', '\\oint_C \\vec F\\cdot d\\vec r'],
  ['pmatrix', '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}'], ['bmatrix', '\\begin{bmatrix}1&0\\\\0&1\\end{bmatrix}'],
  ['vmatrix', '\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}=ad-bc'],
  ['cases', 'f(x)=\\begin{cases}x&x\\ge0\\\\-x&x<0\\end{cases}'],
  ['binomial', '\\binom{n}{k}=\\frac{n!}{k!(n-k)!}'], ['square root', '\\sqrt{x^2+y^2}'], ['cube root', '\\sqrt[3]{27}=3'],
  ['units', '9.8\\,\\text{m/s}^2'], ['units kg', '5\\,\\text{kg}'],
  ['set notation', '\\{x\\in\\mathbb{R}: x>0\\}'], ['set union', 'A\\cup B\\subseteq C'], ['empty set', 'A\\cap B=\\emptyset'],
  ['inequality', '-2\\le x<5'], ['absolute value', '|x-3|<2'], ['absolute value left/right', '\\left|x\\right|\\geq 0'],
  ['dots', 'a+\\dots+z'], ['dotsc', 'a_1,\\dotsc,a_n'], ['dotsb', 'a_1+\\dotsb+a_n'], ['ldots', 'a,\\ldots,z'], ['cdots', '1\\cdot2\\cdots n'],
  ['4 pi squared', '4\\pi^2'], ['overleftarrow', '\\overleftarrow{AB}'],
  ['vector arrow', '\\vec{v}=\\overrightarrow{AB}'], ['hat', '\\hat{i}+\\hat{j}'], ['widehat', '\\widehat{AB}'], ['widetilde', '\\widetilde{AB}'], ['overline', '\\overline{x}'], ['overline group', '\\overline{AB}'],
  ['underline', '\\underline{x}'], ['underline group', '\\underline{AB}'], ['bar', '\\bar{x}'], ['dot', '\\dot{x}'],
  ['chemistry', 'H_2O'], ['chemistry sulfate', 'H_2SO_4'], ['chemistry ion', 'SO_4^{2-}'], ['chemistry reaction', '2H_2+O_2\\to 2H_2O'],
  ['partial derivative', '\\frac{\\partial f}{\\partial x}'], ['dy/dx', '\\frac{dy}{dx}'], ['second derivative', '\\frac{d^2y}{dx^2}'],
  ['trig identity', '\\sin^2\\theta+\\cos^2\\theta=1'], ['log', '\\log_{10}100=2'], ['ln', '\\ln e=1'], ['exponent', 'e^{i\\pi}+1=0'],
  ['percent', '15\\%\\text{ of }80'], ['mixed', '2\\frac{1}{2}'], ['degrees', '90^\\circ'], ['not equal', 'a\\ne b'],
];

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', standard: 'bana', grade: 'g2', uiLanguage: 'en' })); } catch {} });
const page = await context.newPage();
let failed = 0;
const fail = (m) => { failed++; console.error('  ✖ FAIL  ' + m); };
let results;
const MODES = [['ueb', 'ukaaf'], ['nemeth', 'bana']];
const openEditor = async () => {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && window.MathLive?.convertLatexToMathMl && Array.isArray(window.FORMULAS), null, { timeout: 30000 });
};
// A MathCAT panic ("unreachable", a WebAssembly trap) leaves the engine instance unusable: every later equation in that page is then
// rejected too. So after a trap the page is reloaded (a fresh engine) and the run goes on with the next (formula, code) pair; each pair's
// own first trap therefore always happens on a clean engine.
let reloads = 0;
try {
  await openEditor();
  const items = await page.evaluate(async (typed) => {
    const omml = await import('/input/omml.mjs');
    const list = window.FORMULAS.map((f) => ({ name: `${f.category}/${f.id}: ${f.name}`, latex: f.latex }));
    for (const [n, l] of typed) list.push({ name: 'typed: ' + n, latex: l });
    for (const it of list) {
      it.mathml = ''; it.errors = {};
      try { it.mathml = omml.repairMathLiveScripts(omml.htmlNamedCharsToText(window.MathLive.convertLatexToMathMl(omml.prepareLatexForMathLive(it.latex)))); }
      catch (e) { it.errors.convert = String((e && e.message) || e); }
    }
    return list;
  }, TYPED);
  const pairs = [];
  items.forEach((it, i) => { if (!it.errors.convert) MODES.forEach(([key, mode]) => pairs.push({ i, key, mode })); });
  let pos = 0;
  while (pos < pairs.length) {
    const rest = pairs.slice(pos).map((p) => ({ ...p, mathml: items[p.i].mathml }));
    const done = await page.evaluate(async (rest) => {
      const maths = await import('/engine/maths.mjs');
      await maths.initMaths();
      const out = [];
      for (const p of rest) {
        try { out.push({ ok: await maths.mathmlToBrf(p.mathml, p.mode) }); }
        catch (e) {
          const msg = (e && e.mathRejected ? 'REJECTED: ' : 'ERROR: ') + String((e && e.message) || e).slice(0, 400);
          out.push({ err: msg });
          if (/unreachable|RuntimeError/.test(msg)) break;   // engine trapped: stop, the caller reloads
        }
      }
      return out;
    }, rest);
    done.forEach((d, k) => { const p = pairs[pos + k]; if (d.err) items[p.i].errors[p.key] = d.err; else items[p.i][p.key] = d.ok; });
    pos += done.length;
    if (pos < pairs.length) { reloads++; await openEditor(); }
  }
  results = items.map((it) => ({ ueb: null, nemeth: null, ...it }));
  // Two silent faults are counted as problems too: MathLive returning no MathML at all (the equation would vanish: \ce{...}), and
  // MathCAT's own "unknown MathML element" text coming out as braille (an <merror> from MathLive's \dots).
  for (const r of results) {
    if (!r.mathml && !r.errors.convert) r.errors.mathml = 'EMPTY: MathLive returned no MathML';
    for (const [key] of MODES) if (!r.errors[key] && /UNKNOWN MATH/i.test(r[key] || '')) r.errors[key] = 'SUSPICIOUS: braille contains the text "UNKNOWN MATH ML ELEMENT"';
  }
  // R12: one MathCAT panic must not stop the page's maths. An <merror> equation is rejected before MathCAT (UEB would braille the words
  // "UNKNOWN MATH ML ELEMENT", Nemeth panics). Then a REAL trap is forced by calling the MathCAT glue directly with an <merror> in Nemeth
  // (the live instance is dead after that: the next call through the engine traps once, is rejected, and starts a fresh instance); the
  // equation after that must work in both codes.
  await openEditor();
  const rec = await page.evaluate(async () => {
    const maths = await import('/engine/maths.mjs');
    const glue = await import('/engine/mathcat/pkg-web/emboss_mathcat.js');
    await maths.initMaths();
    await new Promise((r) => setTimeout(r, 1500));        // the spare instance is made in the background after start
    const out = {};
    const x = '<math><mi>x</mi></math>';
    out.before = [await maths.mathmlToBrf(x, 'bana'), await maths.mathmlToBrf(x, 'ukaaf')];
    try { await maths.mathmlToBrf('<math><merror/></math>', 'ukaaf'); out.merror = 'NOT REJECTED'; } catch (e) { out.merror = e.mathRejected ? 'rejected' : 'ERROR ' + e.message; }
    try { glue.mathml_to_braille('<math><merror/></math>', 'Nemeth'); out.trap = 'NO TRAP'; } catch (e) { out.trap = 'trapped'; }
    try { out.first = await maths.mathmlToBrf(x, 'bana'); } catch (e) { out.first = e.mathRejected ? 'rejected' : 'ERROR ' + e.message; }
    const tryBrf = (m, c) => { try { return maths.mathmlToBrf(m, c); } catch (e) { return 'FAILED ' + e.message; } };
    out.after = [tryBrf(x, 'bana'), tryBrf(x, 'ukaaf')];
    out.again = tryBrf('<math><mfrac><mi>a</mi><mi>b</mi></mfrac></math>', 'bana');
    return out;
  });
  if (rec.merror !== 'rejected') fail(`an <merror> equation in UEB was ${rec.merror}`);
  if (rec.trap !== 'trapped') fail('could not force a MathCAT trap for the recovery check: ' + rec.trap);
  else if (JSON.stringify(rec.after) !== JSON.stringify(rec.before)) fail(`after a MathCAT trap the next equations were ${JSON.stringify(rec.after)}, wanted ${JSON.stringify(rec.before)} (first call after: ${rec.first})`);
  else if (/FAILED/.test(rec.again)) fail('the equation after the recovery failed: ' + rec.again);
  else console.log(`  panic recovery: ok (the call straight after the trap: ${rec.first === rec.before[0] ? 'worked' : rec.first})`);
} finally { await browser.close(); }
console.log(`  (engine reloaded ${reloads} time(s) after a MathCAT trap)`);

const nFormulas = results.length;
const bad = results.filter((r) => Object.keys(r.errors).length);
const seenKnown = new Set();
for (const r of bad) {
  if (KNOWN_REJECTED[r.name]) {
    seenKnown.add(r.name);
    const msgs = JSON.stringify(r.errors);
    if (new RegExp(KNOWN_REJECTED[r.name]).test(msgs)) console.log(`  known failure: ${r.name}: ${msgs.slice(0, 160)}`);
    else fail(`${r.name} is a known failure but with a different error: ${msgs}`);
  }
  else fail(`${r.name} (${r.latex}) -> ${JSON.stringify(r.errors)}`);
}
for (const n of Object.keys(KNOWN_REJECTED)) if (!seenKnown.has(n)) fail(`${n} is listed as a known failure but is no longer rejected: remove it from KNOWN_REJECTED`);
for (const r of results) if (!Object.keys(r.errors).length && (!String(r.ueb || '').trim() || !String(r.nemeth || '').trim())) console.log(`  note: empty braille for ${r.name} (${r.latex})`);

const names = results.map((r) => r.name);
if (new Set(names).size !== names.length) fail('formula names are not unique');
const review = results.map(({ name, latex, mathml, ueb, nemeth, errors }) => ({ name, latex, mathml, ueb, nemeth, ...(Object.keys(errors).length ? { errors } : {}) }))
  .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
const text = JSON.stringify(review, null, 2) + '\n';
if (WRITE) { fs.mkdirSync(path.dirname(REVIEW), { recursive: true }); fs.writeFileSync(REVIEW, text); console.log(`  wrote ${REVIEW}`); }
else if (!fs.existsSync(REVIEW)) console.log('  (no review file yet: run with --write)');
else {
  const old = new Map(JSON.parse(fs.readFileSync(REVIEW, 'utf8')).map((r) => [r.name, r]));
  let diffs = 0;
  for (const r of review) {
    const o = old.get(r.name);
    if (!o) { diffs++; console.log(`  review: new formula ${r.name}`); }
    else if (JSON.stringify(o) !== JSON.stringify(r)) { diffs++; console.log(`  review: changed ${r.name}\n    was ${JSON.stringify({ ueb: o.ueb, nemeth: o.nemeth })}\n    now ${JSON.stringify({ ueb: r.ueb, nemeth: r.nemeth })}`); }
  }
  for (const n of old.keys()) if (!names.includes(n)) { diffs++; console.log(`  review: formula gone ${n}`); }
  console.log(`  review file: ${diffs ? diffs + ' difference(s) (reported, not failed; --write to accept)' : 'no differences'}`);
}
console.log(`\n${nFormulas} formulas (${nFormulas - TYPED.length} built in + ${TYPED.length} typed), ${bad.length} rejected/errored, ${failed} failure(s)`);
process.exit(failed ? 1 : 0);
