// R12 (Fable review 11 Nov 2026): an equation the editor cannot convert (MathLive gives no MathML for it: \overline{AB} today, and the ten
// \ce{...} formulas that used to be in the formula list) must not vanish from the braille. It used to be sent on as LaTeX alone, which
// needs Temml (not loaded in the editor), so the equation disappeared with no word. Now it is an "equation could not be read" equation:
// the braille has the transcriber's note and the transcription warnings (math-unreadable) say so. Also checks that \dots now brailles (an
// ellipsis, not "UNKNOWN MATH ML ELEMENT"), through the editor's own path.
//
// Needs the dev server:  node Emboss/scripts/serve.mjs 8155 &     then   node Emboss/tests/test-equation-unreadable.mjs 8155
// Chrome by default. run-all-tests.mjs lists this as "browser (not run)".
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let failed = 0;
const ok = (name, cond, detail = '') => { if (cond) console.log(`  ✓ ok    ${name}`); else { failed++; console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 400) : ''}`); } };

const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', standard: 'bana', grade: 'g2', uiLanguage: 'en' })); } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.importFile === 'function' && window.MathLive?.convertLatexToMathMl, null, { timeout: 60000 });
  console.log(`--- unreadable equation (${ENGINE_LABEL}) ---`);
  const trial = async (latex) => {
    await page.evaluate(async () => {
      window.markDocumentClean();
      await window.importFile(new File(['<html><body><p>Before <math><mi>a</mi></math> after.</p></body></html>'], 't.html'));
    });
    await page.waitForFunction(() => document.querySelector('#editor math-field'), null, { timeout: 20000 });
    await page.waitForTimeout(800);
    await page.evaluate((l) => { const mf = document.querySelector('#editor math-field'); mf.value = l; mf.dispatchEvent(new Event('input', { bubbles: true })); }, latex);
    await page.waitForTimeout(2500);
    return page.evaluate(() => ({ brf: window.lastBrf, warnings: (window.lastWarnings || []).map((w) => ({ kind: w.kind, message: w.message })) }));
  };
  const flat = (s) => String(s || '').replace(/\s+/g, ' ');
  // \ce{..} (mhchem): MathLive draws it but gives no MathML, and Temml does not know it either
  const bad = await trial('\\ce{H2O}');
  const conv = await page.evaluate(() => ({ mathlive: window.MathLive.convertLatexToMathMl('\\ce{H2O}'), temml: (() => { try { return window.temml.renderToString('\\ce{H2O}', { throwOnError: true }); } catch (e) { return ''; } })() }));
  ok('precondition: neither MathLive nor Temml can convert \\ce{H2O}', conv.mathlive === '' && !conv.temml, conv);
  ok('the braille holds the transcriber\'s note, not nothing', /EQUA;N CD N 2 R1D/.test(flat(bad.brf)), flat(bad.brf).slice(0, 300));   // lastBrf is BRF ASCII: the note "Equation could not be read"
  ok('a math-unreadable warning is raised', bad.warnings.some((w) => w.kind === 'math-unreadable'), bad.warnings);

  const dots = await trial('a+\\dots+z');
  ok('\\dots brailles (no unreadable-equation warning, no "UNKNOWN MATH ML ELEMENT")', !dots.warnings.some((w) => w.kind === 'math-unreadable') && !/UNKNOWN MATH/i.test(dots.brf || ''), dots);
} finally { await browser.close(); }
console.log(failed ? `\n${failed} failure(s)` : '\nall ok');
process.exit(failed ? 1 : 0);
