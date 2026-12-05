// X6 (Paul, 1 Nov 2026: print above the braille, ink only, for a sighted reader; 5 Dec 2026: a tick box in the braille pane, and Export > Print
// braille with the same option). Checks:
//   - the braille pane's "Print above each line": each braille line shows the print it came from (only those words; an equation as symbols,
//     not LaTeX), blank lines and page numbers none; the BRF is unchanged; the choice is remembered; off again removes it
//   - a long book (the braille pane draws it in pieces): the lines with print do not overlap
//   - Export > Print braille: the dialog (its tick box starts as the pane's), Escape cancels, axe; Print opens a window with one sheet per braille
//     page and, when ticked, the print above each line
// Chrome by default (EMBOSS_ENGINE=webkit|firefox for another). Usage: node Emboss/tests/test-interline-print.mjs [port]
import { fileURLToPath } from 'node:url';
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const engine = LABELS[ENGINE];
const browser = await launchBrowser({}, ENGINE);
const errors = [];
const DOC = { title: 'Interline', blocks: [
  { type: 'heading', level: 1, text: 'Chapter One' },
  { type: 'para', text: 'The cat sat on the mat and the dog was there with the bird in the garden all the day long.' },
  { type: 'para', segments: [{ type: 'text', text: 'The area is ' }, { type: 'math', latex: '\\pi r^2' }, { type: 'text', text: '.' }] },
  { type: 'list', items: [{ text: 'First item' }, { text: 'Second item' }] },
] };
const BIG = { title: 'Long', blocks: Array.from({ length: 120 }, (_, i) => ({ type: 'para', text: `Paragraph ${i + 1} has a few words in it for the braille.` })) };
const newPage = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-US' });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('x6init')) { sessionStorage.setItem('x6init', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ mode: 'bana', uiLanguage: 'en' })); } } catch { /* storage off */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  if (await page.evaluate(() => !!document.querySelector('#autosaveRecoverDialog[open]'))) await page.keyboard.press('Escape');
  return page;
};
const load = async (page, d) => { await page.evaluate(async (x) => { window.markDocumentClean(); window.modelToLexical(x); await window.render(); }, d); await page.waitForTimeout(700); };
const rows = (page) => page.evaluate(() => [...document.querySelectorAll('.braille .brl-row')].map((r) => ({ print: r.querySelector('.brl-interline-print')?.textContent || '', brl: r.querySelector('.brl-sr-hint')?.textContent || '' })));

try {
  const page = await newPage();
  await load(page, DOC);
  const brfBefore = await page.evaluate(() => window.lastBrf);
  ok(`${engine}: the braille pane has the "Print above each line" tick box, off at first`, await page.evaluate(() => { const c = document.getElementById('chkInterline'); return !!c && !c.checked && /Print above each line/.test(c.closest('label').textContent); }));
  ok(`${engine}: off, no print lines`, (await rows(page)).every((r) => !r.print));
  await page.click('#chkInterline'); await page.waitForTimeout(1200);
  let R = await rows(page);
  const withText = R.filter((r) => r.brl.trim());
  const words = R.filter((r) => r.print).map((r) => r.print);
  ok(`${engine}: on, each braille line of text shows the print it came from`, words[0] === 'Chapter One' && words.some((w) => w.startsWith('The cat sat')) && words.includes('First item') && words.includes('Second item'), words);
  const paraLines = R.filter((r) => /cat|garden|long\./.test(r.print)).map((r) => r.print);
  ok(`${engine}: a paragraph over several braille lines: each line has only its own words, together the whole paragraph`, paraLines.length >= 2 && paraLines.join(' ') === DOC.blocks[1].text, paraLines);
  ok(`${engine}: an equation is shown as symbols, not LaTeX`, words.some((w) => w.includes('πr²') || w.includes('π r²')) && !words.some((w) => w.includes('\\pi')), words);
  ok(`${engine}: blank lines and the page number line have no print`, R.filter((r) => !r.brl.trim() || /^\s+#\w+$/.test(r.brl)).every((r) => !r.print) && withText.length > 0);
  ok(`${engine}: the braille is unchanged`, (await page.evaluate(() => window.lastBrf)) === brfBefore);
  ok(`${engine}: the choice is kept on this computer`, await page.evaluate(() => JSON.parse(localStorage.getItem('emboss-settings') || '{}').interline === true));
  const geom = await page.evaluate(() => { const rs = [...document.querySelectorAll('.braille .brl-row')].map((r) => r.getBoundingClientRect()); let over = 0; for (let i = 1; i < rs.length; i++) if (rs[i].top < rs[i - 1].bottom - 1) over++; return over; });
  ok(`${engine}: no line overlaps the next`, geom === 0, geom);

  // ---- a long book (drawn in pieces)
  await load(page, BIG);
  const big = await page.evaluate(() => {
    const rs = [...document.querySelectorAll('.braille .brl-row')];
    const withPrint = rs.filter((r) => r.querySelector('.brl-interline-print'));
    const boxes = rs.map((r) => r.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    let over = 0; for (let i = 1; i < boxes.length; i++) if (boxes[i].top < boxes[i - 1].bottom - 1) over++;
    return { virtual: !!(document.getElementById('braille')._virtualBraille), withPrint: withPrint.length, over };
  });
  ok(`${engine}: a long book drawn in pieces: print lines shown and nothing overlaps`, big.virtual && big.withPrint > 5 && big.over === 0, big);
  await page.evaluate(() => { const b = document.getElementById('braille'); b.scrollTop = b.scrollHeight / 2; });
  await page.waitForTimeout(600);
  const mid = await page.evaluate(() => { const rs = [...document.querySelectorAll('.braille .brl-row')].map((r) => r.getBoundingClientRect()).sort((a, b) => a.top - b.top); let over = 0; for (let i = 1; i < rs.length; i++) if (rs[i].top < rs[i - 1].bottom - 1) over++; return { n: rs.length, over, text: [...document.querySelectorAll('.braille .brl-interline-print')].map((e) => e.textContent).slice(0, 3) }; });
  ok(`${engine}: ... and halfway down too`, mid.n > 0 && mid.over === 0 && mid.text.some((x) => /^Paragraph \d+/.test(x)), mid);

  // ---- remembered after a reload
  await page.evaluate(() => window.markDocumentClean()); await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 }); await page.waitForTimeout(1500);
  if (await page.evaluate(() => !!document.querySelector('#autosaveRecoverDialog[open]'))) await page.keyboard.press('Escape');
  await load(page, DOC);
  ok(`${engine}: after a reload the tick box is still on, and the print is shown`, await page.evaluate(() => document.getElementById('chkInterline').checked) && (await rows(page)).some((r) => r.print === 'Chapter One'));

  // ---- Export > Print braille
  await page.click('#downloadBtn'); await page.click('#printBrailleItem'); await page.waitForTimeout(300);
  let d = await page.evaluate(() => ({ open: document.getElementById('printBrailleDialog').open, ticked: document.getElementById('printBrailleInterline').checked, focus: document.activeElement.id }));
  ok(`${engine}: Export > Print braille opens its dialog; the tick box starts as the pane's (on), with the keys on it`, d.open && d.ticked && d.focus === 'printBrailleInterline', d);
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const ax = await page.evaluate(() => window.axe.run(document.getElementById('printBrailleDialog'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }).then((r) => r.violations.map((v) => v.id)));
  ok(`${engine}: axe finds nothing in the dialog`, ax.length === 0, ax);
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  ok(`${engine}: Escape cancels and the keys go back to the Export button`, await page.evaluate(() => !document.getElementById('printBrailleDialog').open && document.activeElement.id === 'downloadBtn'));
  // Print: the window it opens (a stand-in, so no printer dialog)
  await page.evaluate(() => { window.__printed = null; window.open = () => { const w = { document: { _h: '', open() {}, write(h) { this._h += h; }, close() { window.__printed = this._h; } }, focus() {}, print() {}, close() {} }; return w; }; });
  await page.click('#downloadBtn'); await page.click('#printBrailleItem'); await page.waitForTimeout(250);
  await page.click('#printBrailleOk'); await page.waitForFunction(() => !!window.__printed, null, { timeout: 15000 }).catch(() => {});
  const html = await page.evaluate(() => window.__printed || '');
  const sheets = (html.match(/<section class="sheet"/g) || []).length;
  const pages = await page.evaluate(() => window.lastBrf.split('\f').filter((p, i, a) => i < a.length - 1 || p.trim()).length);
  ok(`${engine}: Print writes one sheet per braille page, the braille as dots, the print above each line`, sheets === pages && /⠠⠉⠁⠏⠞⠻|⠠⠡⠁⠏⠞⠻/.test(html) && /<div class="print">Chapter One<\/div>/.test(html), { sheets, pages, head: html.slice(html.indexOf('<body>'), html.indexOf('<body>') + 400) });
  const plain = await page.evaluate(() => window.__printBrailleHtml(false));
  ok(`${engine}: without the tick, no print lines`, !!plain && !/class="print"/.test(plain));
  // off again
  await page.click('#chkInterline'); await page.waitForTimeout(1200);
  ok(`${engine}: unticked, the print lines go`, (await rows(page)).every((r) => !r.print));
  await page.context().close();
} catch (err) {
  failures.push(`threw: ${err && err.stack || err}`);
  console.error(err);
} finally {
  await browser.close();
}
ok(`${engine}: no page errors`, errors.length === 0, errors);
console.log(`\n=== Interline print [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
