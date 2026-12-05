// X4 (Paul, 1 Nov 2026): Ctrl/⌘+G - go to a braille page, a print page or a volume. The dialog takes "12", "p 45" or "v 2"; the braille pane
// moves to that page, the cursor goes to the print there, and the answer is said (the live region). Checks each kind, the out-of-range and
// not-understood answers, Escape, and that the keys are back in the text. Chrome by default. Usage: node Emboss/tests/test-go-to-page.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const engine = LABELS[ENGINE];
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
// a book of 12 print pages, about 3 braille pages each: enough for the virtualised braille pane
const DOC = [];
for (let p = 1; p <= 12; p++) {
  DOC.push({ type: 'pagenum', page: String(p) });
  for (let k = 1; k <= 6; k++) DOC.push({ type: 'para', text: `Print page ${p}, paragraph ${k}: ` + 'the quick brown fox jumps over the lazy dog and runs on. '.repeat(3) });
}
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', volumePages: 10 })); } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const live = () => page.evaluate(() => [...document.querySelectorAll('[aria-live]')].map((e) => e.textContent).join(' | '));
const caretText = () => page.evaluate(() => { const s = getSelection(); const n = s && s.anchorNode; const el = n && (n.nodeType === 1 ? n : n.parentElement); return { inEditor: !!(el && el.closest('#editor')), text: el ? (el.closest('p, li, h1, h2, h3') || el).textContent.slice(0, 40) : null }; });
const brailleTopRow = () => page.evaluate(() => { const b = document.getElementById('braille'); const top = b.getBoundingClientRect().top; const rows = [...b.querySelectorAll('.brl-row[data-row]')].filter((r) => r.getBoundingClientRect().bottom > top + 2); return rows.length ? Number(rows[0].dataset.row) : null; });
const ask = async (text) => {
  await page.click('#editor'); await page.keyboard.press(`${MOD}+KeyG`);
  await page.waitForSelector('#askTextDialog[open]', { timeout: 3000 });
  await page.fill('#askTextInput', text); await page.keyboard.press('Enter'); await page.waitForTimeout(900);
};
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
  await page.waitForTimeout(800);
  const starts = await page.evaluate(() => window.__pageStartsForTest ? window.__pageStartsForTest() : null);

  await page.click('#editor'); await page.keyboard.press(`${MOD}+KeyG`);
  const dlg = await page.waitForSelector('#askTextDialog[open]', { timeout: 3000 }).then(() => page.evaluate(() => ({ title: document.getElementById('askTextTitle').textContent, focus: document.activeElement?.id }))).catch(() => null);
  ok(`${engine}: Ctrl/⌘+G opens "Go to page" with the keys in the answer box`, dlg && dlg.title === 'Go to page' && dlg.focus === 'askTextInput', dlg);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok(`${engine}: Escape closes it and the keys are back in the text`, (await caretText()).inEditor && !(await page.evaluate(() => document.getElementById('askTextDialog').open)));

  await ask('5');
  let said = await live(), c = await caretText(), top = await brailleTopRow();
  const want5 = await page.evaluate(() => { const s = window.__pageStartsForTest?.(); return s ? s[4] : null; });
  ok(`${engine}: "5" goes to braille page 5: said, the braille pane shows its top line`, /Braille page 5 of \d+/.test(said) && top != null && Math.abs(top - want5) <= 1, { said, top, want5 });
  ok(`${engine}: and the cursor is in the print brailled on that page`, c.inEditor && /Print page \d+, paragraph/.test(c.text || ''), c);

  await ask('p 9');
  said = await live(); c = await caretText();
  ok(`${engine}: "p 9" goes to print page 9: the cursor at its first paragraph, the braille page said`, /Print page 9, on braille page \d+/.test(said) && /^Print page 9, paragraph 1/.test(c.text || ''), { said, c });

  await ask('v 2');
  said = await live(); c = await caretText();
  ok(`${engine}: "v 2" goes to the first braille page of volume 2 (10 pages a volume)`, /Volume 2 of \d+, braille page 11/.test(said) && c.inEditor, { said, c });

  await ask('999');
  ok(`${engine}: a page past the end says how many there are`, /There is no braille page 999: the braille has \d+ pages/.test(await live()), await live());
  await ask('p 77');
  ok(`${engine}: a print page the book does not have says so`, /There is no print page 77/.test(await live()), await live());
  await ask('chapter');
  ok(`${engine}: an answer that is not a page says what to type`, /is not a page/.test(await live()), await live());
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Go to page [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
