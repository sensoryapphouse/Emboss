// X3 (Paul, 1 Nov 2026): Find and replace, including by paragraph style. Ctrl/⌘+F opens a dialog that is not modal; Find next / Previous
// move through the matches (the count said), Match case and Whole words, Replace, Replace all (one undo step), "Only in" a style, and with
// nothing to find, stepping through the paragraphs of that style; "Change them all" restyles every paragraph of the chosen style. The
// document's DOM is not changed to show the match (the CSS highlight API). Escape closes it with the cursor on the last match.
// Chrome by default. Usage: node Emboss/tests/test-find-replace.mjs [port]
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
  { type: 'heading', level: 1, text: 'The Cat Book' },
  { type: 'para', text: 'The cat sat on the mat. A category of cats.' },
  { type: 'para', style: 'quote', text: 'Quoted: the Cat was here.' },
  { type: 'para', text: 'No felines in this one.' },
  { type: 'para', style: 'quote', text: 'A second quotation.' },
];
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en' })); } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const status = () => page.evaluate(() => document.getElementById('findStatus').textContent);
const hl = () => page.evaluate(() => { const h = globalThis.CSS?.highlights?.get('emboss-find'); if (!h) return null; const r = [...h][0]; return r ? r.toString() : null; });
const texts = () => page.evaluate(async () => { await window.render(); return (window.lastModel?.blocks || []).map((b) => [b.type === 'heading' ? 'h' : (b.style || 'p'), b.text || (b.segments || []).map((g) => g.text || '').join('')]); });
const load = () => page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
const open = async () => { await page.click('#editor'); await page.keyboard.press(`${MOD}+KeyF`); await page.waitForSelector('#findDialog[open]', { timeout: 3000 }); };
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await load(); await page.waitForTimeout(1200);
  const htmlBefore = await page.evaluate(() => document.getElementById('editor').innerHTML);

  await open();
  ok(`${engine}: Ctrl/⌘+F opens Find and replace, not modal, with the keys in Find`, await page.evaluate(() => { const d = document.getElementById('findDialog'); return d.open && !d.matches(':modal') && document.activeElement?.id === 'findText'; }));
  await page.fill('#findText', 'cat'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  ok(`${engine}: Find next finds the first "cat" and says 1 of 5 (any case, inside words too: Cat, cat, category, cats, Cat)`, (await status()) === '1 of 5', { s: await status(), hl: await hl() });
  const n0 = await status();
  { const after = await page.evaluate(() => document.getElementById('editor').innerHTML); let i = 0; while (i < htmlBefore.length && htmlBefore[i] === after[i]) i++;
    ok(`${engine}: the match is highlighted without changing the document`, (await hl())?.toLowerCase() === 'cat' && after.replace(/ print-linked/g, '') === htmlBefore.replace(/ print-linked/g, ''), { hl: await hl(), b: htmlBefore.slice(Math.max(0, i - 60), i + 60), a: after.slice(Math.max(0, i - 60), i + 60) }); }
  await page.check('#findWhole'); await page.check('#findCase'); await page.click('#findNext'); await page.waitForTimeout(200);
  ok(`${engine}: Whole words + Match case: only "cat" on its own, lower case (1 of 1)`, (await status()) === '1 of 1' && (await hl()) === 'cat', { s: await status(), n0 });
  await page.uncheck('#findWhole'); await page.uncheck('#findCase');
  await page.click('#findNext'); await page.click('#findNext'); await page.waitForTimeout(150);
  const s2 = await status();
  await page.click('#findPrev'); await page.waitForTimeout(150);
  ok(`${engine}: Previous goes back one`, /^\d+ of \d+$/.test(s2) && Number(s2.split(' ')[0]) - 1 === Number((await status()).split(' ')[0]), { s2, now: await status() });

  // Only in: the quotations
  await page.selectOption('#findStyle', 'quote');
  await page.click('#findNext'); await page.waitForTimeout(150);
  ok(`${engine}: "Only in" a style searches only paragraphs of that style`, (await status()) === '1 of 1' && (await hl()) === 'Cat', { s: await status(), hl: await hl() });
  await page.fill('#findText', ''); await page.click('#findNext'); await page.waitForTimeout(150);
  ok(`${engine}: with nothing to find, Find next steps through the paragraphs of that style`, (await status()) === 'Paragraph 1 of 2 in this style', await status());

  // Replace all, one undo
  await page.selectOption('#findStyle', '');
  await page.fill('#findText', 'cat'); await page.fill('#findReplace', 'dog');
  await page.click('#findReplaceAll'); await page.waitForTimeout(600);
  let tx = await texts();
  ok(`${engine}: Replace all replaces every match and says how many`, /^Replaced \d+\.$/.test(await status()) && !tx.some(([, x]) => /cat/i.test(x)) && tx[1][1] === 'The dog sat on the mat. A dogegory of dogs.', { s: await status(), tx });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok(`${engine}: Escape closes the dialog and the keys are back in the text`, await page.evaluate(() => !document.getElementById('findDialog').open && !!document.activeElement?.closest('#editor')), await page.evaluate(() => ({ open: document.getElementById('findDialog').open, active: document.activeElement?.id || document.activeElement?.tagName })));
  await page.keyboard.press(`${MOD}+z`); await page.waitForTimeout(600);
  tx = await texts();
  ok(`${engine}: one undo puts every replacement back`, tx[1][1] === 'The cat sat on the mat. A category of cats.' && tx[2][1] === 'Quoted: the Cat was here.', tx);

  // Replace one
  await open();
  await page.fill('#findText', 'mat'); await page.fill('#findReplace', 'rug');
  await page.click('#findNext'); await page.click('#findReplaceOne'); await page.waitForTimeout(500);
  tx = await texts();
  ok(`${engine}: Replace replaces the match shown`, tx[1][1].startsWith('The cat sat on the rug.'), tx[1]);

  // Change them all: quotations to body text
  await page.fill('#findText', ''); await page.selectOption('#findStyle', 'quote'); await page.selectOption('#findRestyleTo', 'p');
  await page.click('#findRestyle'); await page.waitForTimeout(800);
  tx = await texts();
  ok(`${engine}: "Change them all" makes every quotation body text`, /Changed 2 paragraphs/.test(await status()) && !tx.some(([st]) => st === 'quote'), { s: await status(), tx });
  await page.selectOption('#findStyle', '').catch(() => {});
  ok(`${engine}: the dialog has a label for each field`, await page.evaluate(() => ['findText', 'findReplace', 'findStyle', 'findRestyleTo'].every((id) => document.querySelector(`label[for="${id}"]`)?.textContent.trim())));
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Find and replace [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
