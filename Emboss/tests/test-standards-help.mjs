// R10 (Fable review 11 Nov 2026): Help has a section "Standards Emboss follows" on both pages, built from web/standards.json.
//  - Quick Mode and the editor (Transcriber tools off, the everyday view): Help shows the section, its heading and one entry for every
//    standard in the data file, each with its title and edition;
//  - the data file is sound (every entry has an id, title, issuer, edition and what it governs; ids are unique);
//  - an axe-core WCAG 2 A/AA scan of the open Help dialog (light) finds nothing.
// Chrome only.
//
// Usage: node Emboss/scripts/serve.mjs 8161 &   then   node Emboss/tests/test-standards-help.mjs [port]
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
const DATA = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../web/standards.json', import.meta.url)), 'utf8')).standards;
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 1500) : ''}`); }
};

// the data file
ok('the data file lists at least the eight standards R10 names', DATA.length >= 8, DATA.length);
ok('every entry has an id, title, issuer, edition and what it governs', DATA.every((s) => ['id', 'title', 'issuer', 'edition', 'governs'].every((k) => typeof s[k] === 'string' && s[k].trim())), DATA.filter((s) => !['id', 'title', 'issuer', 'edition', 'governs'].every((k) => typeof s[k] === 'string' && s[k].trim())).map((s) => s.id));
ok('the ids are unique', new Set(DATA.map((s) => s.id)).size === DATA.length);
const text = JSON.stringify(DATA);
for (const needle of ['Unified English Braille', 'Technical Material', 'Nemeth', 'Braille Formats', 'B004', 'Tactile Graphics', 'NIMAS', 'DTBook', 'eBraille']) {
  ok(`the data file names ${needle}`, text.includes(needle));
}

async function axeScan(page) {
  await page.evaluate(() => document.fonts.ready);
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const r = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }));
  const known = (id, n) => id === 'nested-interactive' && n.target.join(' ').includes('math-field');   // MathLive's own design (as test-brand-style.mjs)
  return r.violations
    .map((v) => ({ id: v.id, nodes: v.nodes.filter((n) => !known(v.id, n)) }))
    .filter((v) => v.nodes.length)
    .map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} — ${(n.any[0]?.message || n.failureSummary || '').slice(0, 140)}`) }));
}

async function checkHelp(page, label) {
  await page.click('#helpBtn');
  await page.waitForFunction(() => document.querySelectorAll('#helpStandardsList li').length > 0, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
  const got = await page.evaluate(() => {
    const sec = document.getElementById('helpStandards');
    const dlg = document.getElementById('helpDialog');
    return {
      open: !!dlg?.open,
      visible: !!sec && sec.getClientRects().length > 0,
      heading: sec?.querySelector('h3')?.textContent.trim() || '',
      items: [...document.querySelectorAll('#helpStandardsList li')].map((li) => ({ id: li.dataset.standard, text: li.textContent })),
      inDialog: !!sec && !!dlg?.contains(sec),
    };
  });
  ok(`${label}: Help is open and the section is in it, visible`, got.open && got.inDialog && got.visible, got);
  ok(`${label}: the heading is "Standards Emboss follows"`, got.heading === 'Standards Emboss follows', got.heading);
  ok(`${label}: it lists every entry of the data file (${DATA.length})`, got.items.length === DATA.length && DATA.every((s, i) => got.items[i]?.id === s.id), got.items.map((i) => i.id));
  ok(`${label}: each entry shows its title and edition`, DATA.every((s) => { const it = got.items.find((i) => i.id === s.id); return it && it.text.includes(s.title) && it.text.includes(s.edition) && it.text.includes(s.governs); }));
  ok(`${label}: nothing about "to be confirmed" is on screen`, !/confirm/i.test(got.items.map((i) => i.text).join(' ')));
}

const browser = await launchBrowser();
const errors = [];
try {
  // ---- Quick Mode
  {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'light', locale: 'en-US' });
    await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: true, mode: 'bana', grade: 'g2', uiLanguage: 'en' })); } catch {} });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`quick: ${e}`));
    await page.goto(`http://localhost:${PORT}/web/index.html`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await checkHelp(page, 'Quick Mode');
    ok('Quick Mode [light]: nothing to fix with Help open', (await axeScan(page)).length === 0, await axeScan(page));
    await ctx.close();
  }
  // ---- the editor, Transcriber tools off (everyday view)
  {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'light', locale: 'en-US' });
    await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en' })); } catch {} });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`editor: ${e}`));
    await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.importFile === 'function', null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    await checkHelp(page, 'editor');
    ok('editor [light]: nothing to fix with Help open', (await axeScan(page)).length === 0, await axeScan(page));
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(`\n=== Standards in Help [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
