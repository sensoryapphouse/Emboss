// WL6 (Willow, via Greg; 4 Dec 2026): displayed material (BANA Formats 9). The Blockquote paragraph style already brailles as displayed
// material (cell 3, blank lines before and after, 9.2.2); a list or heading inside displayed material (9.1.2, 9.2.2c) could only come from an
// imported file. Now Layout > Braille formatting (Transcriber tools) has "Displayed material" for a list and "Inside displayed material" for a
// heading. Checks: the ticks are there, a displayed unmarked list is brailled at the adjusted margin 3-5 (9.2.2e), the flag survives a save
// and reopen, and a heading inside displayed material moves 2 cells right (9.2.2c). Chrome by default.
// Usage: node Emboss/tests/test-displayed-material.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const engine = LABELS[ENGINE];
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', transcriberTools: true })); } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const LONG = 'The participants in the debate were Lawrence High School and Delphi High School, respectively.';
const DOC = [   // three heading levels, so the third is a cell-7 heading (BANA 4.2: a document's only heading is centred, and centred headings do not move, 9.2.2c)
  { type: 'heading', level: 1, text: 'Chapter One' },
  { type: 'heading', level: 2, text: 'A Section' },
  { type: 'para', text: 'Before the sentences.' },
  { type: 'list', kind: 'unmarked', items: [{ text: LONG }, { text: 'The students respectively stated their arguments.' }] },
  { type: 'heading', level: 3, text: 'Inside the quote' },
  { type: 'para', text: 'After.' },
];
const lines = () => page.evaluate(async () => { await window.render(); return (window.lastBrf || '').split(/\r?\n/).map((l) => l.replace(/\s+$/, '')); });
const openFor = async (text) => {
  await page.locator('#editor').getByText(text, { exact: false }).first().click(); await page.waitForTimeout(250);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+KeyB' : 'Control+Alt+KeyB');
  await page.waitForSelector('#brailleFmtDialog[open]', { timeout: 3000 });
};
const apply = async () => { await page.click('#brailleFmtApply'); await page.waitForFunction(() => !document.getElementById('brailleFmtDialog').open); await page.waitForTimeout(600); };
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
  let l = await lines();
  const firstAt = l.findIndex((x) => /PARTICIPANTS|"PICIPANTS/.test(x));
  ok(`${engine}: before: the list is brailled at the ordinary list margins (1-3)`, firstAt > 0 && /^,!/.test(l[firstAt]), l.slice(0, 8));

  // 1. the list: tick Displayed material
  await openFor('participants in the debate');
  const shown = await page.evaluate(() => { const c = document.getElementById('fmtDisplayedList'); return !!c && c.closest('fieldset') && !c.closest('fieldset').hidden && !!document.querySelector('label[for="fmtDisplayedList"]')?.textContent.trim(); });
  ok(`${engine}: the Braille formatting dialog has "Displayed material" for a list, with a label`, shown);
  await page.check('#fmtDisplayedList'); await apply();
  l = await lines();
  const at = l.findIndex((x) => /"PICIPANTS/.test(x));
  ok(`${engine}: a displayed unmarked list is brailled 3-5, the sentences as a list (BANA 9.2.2e)`, at > 0 && /^  ,!/.test(l[at]) && /^    \S/.test(l[at + 1]), l.slice(at - 1, at + 4));
  ok(`${engine}: with a blank line before it (BANA 9.2.2a)`, at > 0 && l[at - 1] === '', l.slice(at - 2, at + 1));

  // 2. the heading
  const hBefore = (await lines()).find((x) => /QUOTE/.test(x));
  await openFor('Inside the quote');
  const hShown = await page.evaluate(() => { const c = document.getElementById('fmtDisplayedHeading'); return !!c && !c.closest('fieldset').hidden; });
  ok(`${engine}: the dialog has "Inside displayed material" for a heading`, hShown);
  await page.check('#fmtDisplayedHeading'); await apply();
  const hAfter = (await lines()).find((x) => /QUOTE/.test(x));
  const indent = (s) => (s || '').match(/^ */)[0].length;
  ok(`${engine}: a cell-7 heading inside displayed material moves 2 cells right (BANA 9.2.2c)`, indent(hAfter) === indent(hBefore) + 2, { hBefore, hAfter });

  // 3. save and reopen
  const back = await page.evaluate(async () => { await window.render(); const brf = window.lastBrf; const xml = window.exportCurrentDocumentXml(); window.markDocumentClean(); await window.importFile(new File([xml], 'saved.xml')); await window.render(); return { brf, back: window.lastBrf, xml: (xml.match(/bana-displayed/g) || []).length }; });
  const body = (t) => t.split(/\r?\n/).filter((x) => x.trim()).slice(1).join('\n');
  ok(`${engine}: a save and reopen keeps both and the braille`, back.xml >= 2 && body(back.brf) === body(back.back), { xml: back.xml, a: body(back.brf).slice(0, 200), b: body(back.back).slice(0, 200) });
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Displayed material [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
