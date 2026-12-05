// WL2 (Willow's transcriber comments, via Greg, 4 Dec 2026): "a way to turn a table into a regular list" — a NIMAS file's
// one-column "table" could not be made a list. The table bar's "Make a list" turns a table into an unmarked list, one
// item per row; a title, caption or heading row becomes a paragraph above it; a row's cells are joined by "; ";
// emphasis is kept; empty rows are left out; one undo brings the table back; the same braille after a save and reopen.
// For everyone (Transcriber tools off here). Chrome by default (EMBOSS_ENGINE=… for another). Usage: node Emboss/tests/test-table-to-list.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const ONE_COL = [
  { type: 'para', text: 'Before the table.' },
  { type: 'table', headers: ['Steps'], rows: [['Mix the flour.'], [{ text: 'Add the eggs.', segments: [{ type: 'text', text: 'Add the ' }, { type: 'text', text: 'eggs', tf: 4 }, { type: 'text', text: '.' }] }], [''], ['Bake it.']] },
  { type: 'para', text: 'After the table.' },
];
const TWO_COL = [{ type: 'table', headers: ['Word', 'Meaning'], rows: [['cat', 'a small animal'], ['sun', 'a star']] }];
const engine = LABELS[ENGINE];
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', transcriberTools: false })); } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const load = (blocks) => page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, blocks);
const model = () => page.evaluate(async () => { await window.render(); return { blocks: window.lastModel.blocks, brf: window.lastBrf }; });
const show = (b) => b.type === 'list' ? { list: b.kind || b.style || (b.ordered ? 'number' : 'bullet'), items: b.items.map((i) => i.text ?? (i.segments || []).map((g) => g.text || '').join('')) } : b.type === 'table' ? 'TABLE' : b.text;
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.tableToList === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1200);

  await load(ONE_COL);
  const btn = page.locator('.table-to-list-btn').first();
  ok(`${engine}: the table bar has "Make a list", with Transcriber tools off`, await btn.isVisible(), await btn.count());
  await btn.click(); await page.waitForTimeout(400);
  let m = await model();
  const shape = m.blocks.map(show);
  ok(`${engine}: a one-column table becomes its heading as a paragraph and an unmarked list of its rows, the empty row left out`,
    JSON.stringify(shape) === JSON.stringify(['Before the table.', 'Steps', { list: 'plain', items: ['Mix the flour.', 'Add the eggs.', 'Bake it.'] }, 'After the table.']), shape);
  const list = m.blocks.find((b) => b.type === 'list');
  const eggs = list?.items?.[1]?.segments?.find((g) => /eggs/.test(g.text || ''));
  ok(`${engine}: a cell's bold is kept in its item`, eggs && (eggs.tf & 4), list?.items?.[1]);
  ok(`${engine}: the braille has no table left in it (no column of guide dots or box lines)`, !/7{6,}|G{6,}/.test(m.brf) && /MIX/.test(m.brf), m.brf.slice(0, 400));
  const said = await page.evaluate(() => [...document.querySelectorAll('[aria-live]')].map((e) => e.textContent).join(' | '));
  ok(`${engine}: Emboss says what happened`, /now a list of 3 items/.test(said), said.slice(0, 300));
  const saved = await page.evaluate(async () => { await window.render(); const brf = window.lastBrf; const xml = window.exportCurrentDocumentXml(); window.markDocumentClean(); await window.importFile(new File([xml], 'saved.xml')); await window.render(); return { brf, back: window.lastBrf, blocks: window.lastModel.blocks.map((b) => b.type) }; });
  const body = (t) => t.split(/\r?\n/).filter((l) => l.trim()).slice(1).join('\n');
  ok(`${engine}: the same braille after a save and reopen`, body(saved.brf) === body(saved.back), { a: body(saved.brf).slice(0, 300), b: body(saved.back).slice(0, 300), blocks: saved.blocks });

  await load(ONE_COL);
  await page.locator('.table-to-list-btn').first().click(); await page.waitForTimeout(400);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await page.waitForTimeout(500);
  m = await model();
  ok(`${engine}: one undo brings the table back`, JSON.stringify(m.blocks.map(show)) === JSON.stringify(['Before the table.', 'TABLE', 'After the table.']), m.blocks.map(show));

  await load(TWO_COL);
  await page.locator('.table-to-list-btn').first().click(); await page.waitForTimeout(400);
  m = await model();
  ok(`${engine}: a row with two columns becomes one item, its cells joined by "; "`,
    JSON.stringify(m.blocks.map(show)) === JSON.stringify(['Word; Meaning', { list: 'plain', items: ['cat; a small animal', 'sun; a star'] }]), m.blocks.map(show));
} finally {
  await browser.close();
}
console.log(`\n=== Table to list [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
