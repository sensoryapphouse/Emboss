// WL5 part 2 (Paul, 4 Dec 2026): Layout > Braille formatting > "Keep Nemeth on through the list" (Transcriber tools, BANA). The editor's own
// braille: _% at the end of the directions, Nemeth identifiers, one _: after the last item; untick: each item has its own switches; a save
// and reopen keeps it. Chrome by default. Usage: node Emboss/tests/test-nemeth-list.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const engine = LABELS[ENGINE];
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const DOC = [
  { type: 'para', text: 'Find and simplify each of the following expressions.' },
  { type: 'list', kind: 'ordered', items: [{ marker: '8.', segments: [{ type: 'math', latex: 'f(7)' }] }, { marker: '9.', segments: [{ type: 'math', latex: 'g(2)' }] }] },
];
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', transcriberTools: true })); } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const brl = () => page.evaluate(async () => { await window.render(); return (window.lastBrf || '').split(/\r?\n|\f/).filter((l) => l.trim()).map((l) => l.replace(/\s+$/, '')); });
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
  await page.waitForTimeout(1500);   // the equations' fields
  let L = await brl();
  ok(`${engine}: before: each item has its own switches`, L.filter((l) => l.includes('_%')).length === 2, L);
  // the list's Braille formatting: click into the list's first item (its equation card), then Ctrl/Cmd+Alt+B
  await page.evaluate(() => { const li = document.querySelector('#editor li'); const r = document.createRange(); r.selectNodeContents(li); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  await page.locator('#editor li').first().click({ position: { x: 2, y: 5 } });
  await page.keyboard.press(`${MOD}+Alt+KeyB`);
  const opened = await page.waitForSelector('#brailleFmtDialog[open]', { timeout: 3000 }).then(() => true).catch(() => false);
  const shown = opened && await page.evaluate(() => { const c = document.getElementById('fmtNemethList'); return !!c && !c.closest('fieldset').hidden; });
  ok(`${engine}: the list's Braille formatting has "Keep Nemeth on through the list"`, shown, { opened });
  if (shown) { await page.check('#fmtNemethList'); await page.click('#brailleFmtApply'); await page.waitForTimeout(800); }
  L = await brl();
  const i = L.findIndex((l) => l.endsWith(' _%'));
  ok(`${engine}: ticked: _% at the end of the directions, Nemeth identifiers, one _: after the last item`, i >= 0 && L[i + 1] === '#8_4 F(7)' && L[i + 2] === '#9_4 G(2) _:', L);
  const back = await page.evaluate(async () => { const brf = window.lastBrf; const xml = window.exportCurrentDocumentXml(); window.markDocumentClean(); await window.importFile(new File([xml], 'saved.xml')); await window.render(); return { same: window.lastBrf === brf, cls: /bana-nemeth-list/.test(xml) }; });
  ok(`${engine}: a save and reopen keeps it`, back.same && back.cls, back);
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Nemeth list [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
