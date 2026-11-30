// Quick Mode and the editor braille a document that has no title of its own the same way (Paul, 14 Nov 2026: "make Quick Mode do the
// same as the editor"). Found by random-action testing (seed 490109356, replayed against v141: an old fault): with Transcriber tools
// on, the editor takes the first heading as the title when the document has none (buildModel), so a UKAAF document's pages 2 onward
// carry it as their running head; Quick Mode took none, so the same file gave different braille in the two, and Quick Mode's own
// braille changed after Advanced editor and back (the file came back with the title). Quick Mode now uses the same fallback.
// With Transcriber tools off no title is added to the braille in either (F9 E2a, Paul, 9 Oct 2026): unchanged.
//
// Usage: node Emboss/scripts/serve.mjs 8137 &   then   node Emboss/tests/test-quick-title-parity.mjs [port]   (EMBOSS_ENGINE=chrome|webkit)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) || process.env.PORT || 8137);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(HERE, 'real_samples', 'md', 'ch10-01-syntax.md');   // a Markdown chapter: headings, no title of its own
let pass = 0; const failures = [];
const ok = (name, cond, detail) => { if (cond) { pass++; console.log(`  ✓ ok    ${name}`); } else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail !== undefined ? ': ' + JSON.stringify(detail) : ''}`); } };
const tops = (brf) => brf.split('\f').slice(0, 3).map((p) => p.split(/\r?\n/)[0].trim());
const norm = (brf) => brf.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim();

const browser = await launchBrowser();
try {
  for (const [mode, tools] of [['ukaaf', true], ['ukaaf', false], ['bana', true], ['bana', false]]) {
    const label = `${mode.toUpperCase()}, ${tools ? 'Transcriber tools on' : 'Transcriber tools off'}`;
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true, locale: 'en-GB' });
    await ctx.addInitScript(([m, tt]) => { try { if (!sessionStorage.getItem('tt')) { sessionStorage.setItem('tt', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: true, mode: m, standard: m, grade: 'g2', brailleCode: 'en-ueb-g2', uiLanguage: 'en', transcriberTools: tt })); } } catch {} }, [mode, tools]);
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://localhost:${PORT}/web/index.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.__quickFreshBrf === 'function', null, { timeout: 60000 });
    await page.locator('#fileInput').setInputFiles(FILE);
    await page.waitForFunction(() => { const r = document.getElementById('result'); return r && !r.hidden && (document.getElementById('resultMeta')?.textContent || '').trim().length > 0; }, null, { timeout: 120000 });
    const quickBrf = async () => { await page.click('#downloadBtn'); await page.waitForTimeout(200); const [d] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBrfItem')]); return readFileSync(await d.path(), 'latin1'); };
    const before = await quickBrf();
    await page.click('#advancedBtn');
    await page.waitForURL(/\/web\/editor\/index\.html/, { timeout: 30000 });
    await page.waitForFunction(() => typeof window.lastBrf === 'string' && window.lastBrf.length > 200, null, { timeout: 120000 });
    await page.waitForTimeout(2500);
    const editorBrf = await page.evaluate(() => window.lastBrf);
    await page.click('#backToSimple');
    await page.waitForURL(/\/web\/index\.html/, { timeout: 30000 });
    await page.waitForFunction(() => { const r = document.getElementById('result'); return r && !r.hidden && (document.getElementById('resultMeta')?.textContent || '').trim().length > 0; }, null, { timeout: 120000 });
    await page.waitForTimeout(1500);
    const after = await quickBrf();
    const t = { quick: tops(before), editor: tops(editorBrf), after: tops(after) };
    if (tools && mode === 'ukaaf') ok(`${label}: Quick Mode's pages 2 and 3 carry the first heading as the running head, as the editor's do`, /G5\]IC DATA TYPES/.test(t.quick[1]) && /G5\]IC DATA TYPES/.test(t.quick[2]) && /G5\]IC DATA TYPES/.test(t.editor[1]), t);
    else if (!tools) ok(`${label}: no title is added to the braille, in Quick Mode or the editor`, !/DATA TYPES/.test(t.quick[1]) && !/DATA TYPES/.test(t.editor[1]) && !/DATA TYPES/.test(t.after[1]), t);
    ok(`${label}: Quick Mode's braille is the editor's braille for the same file`, norm(before) === norm(editorBrf), { quick: before.length, editor: editorBrf.length, tops: t });
    ok(`${label}: after Advanced editor and back, Quick Mode's braille is the one before`, before === after, t);
    ok(`${label}: no page error`, errors.length === 0, errors);
    await ctx.close();
  }
} finally { await browser.close(); }
console.log(`\n=== Quick Mode title parity [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
