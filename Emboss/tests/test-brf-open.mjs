// X5 (Paul, 1 Nov 2026): open a BRF. Quick Mode shows and downloads it exactly as it is (whatever the settings); the editor brings its
// braille in cell for cell as paragraphs and headings, reflowed to the page size chosen, each paragraph keeping its paragraph indent
// (brailleText), and a save and reopen keeps it. Chrome by default. Usage: node Emboss/tests/test-brf-open.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const engine = LABELS[ENGINE];
// a small BRF of the kind another program makes: 32 cells (the print page line is the longest), a centred heading, two paragraphs, a print page change, a page number
const BRF = [
  '          ,*APT] ,"O',
  '',
  '  ,! QK BR[N FOX JUMPS OV] !',
  'LAZY DOG4',
  '------------------------------#B',
  '  ,AG & AG1 ! FOX RAN4',
  '',
  '                            #A',
].join('\r\n') + '\r\n\f';
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true });
await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('x5')) { sessionStorage.setItem('x5', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: true, mode: 'bana', uiLanguage: 'en', cells: 40, lines: 25 })); } } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
try {
  // Quick Mode
  await page.goto(`http://localhost:${PORT}/web/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.__quickBrf === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.setInputFiles('#fileInput', { name: 'story.brf', mimeType: 'application/octet-stream', buffer: Buffer.from(BRF, 'latin1') });
  await page.waitForFunction(() => !!window.__quickBrf(), null, { timeout: 20000 });
  const shown = await page.evaluate(() => window.__quickBrf());
  const norm = (t) => t.split(/\r\n|\f/).map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
  ok(`${engine}: Quick Mode shows the BRF exactly as it is, not reflowed to its 40-cell setting`, norm(shown) === norm(BRF), shown);
  const meta = await page.evaluate(() => document.getElementById('resultMeta').textContent);
  ok(`${engine}: and says so, with the file's own size`, /exactly as it is \(32 cells by 8 lines\)/.test(meta), meta);
  await page.click('#downloadBtn').catch(() => {});
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('#downloadBrfItem').catch(() => {})]);
  let got = null; if (dl) { const fs = await import('node:fs'); got = fs.readFileSync(await dl.path(), 'latin1'); }
  ok(`${engine}: Download BRF gives the same braille back`, got != null && norm(got) === norm(BRF), got && got.slice(0, 120));

  // the editor
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.importFile === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const ed = await page.evaluate(async (brf) => {
    window.markDocumentClean();
    await window.importFile(new File([brf], 'story.brf'));
    await window.render();
    const m = window.lastModel;
    return { blocks: m.blocks.map((b) => [b.type, b.brailleText || false, b.page || '']), brf: window.lastBrf };
  }, BRF);
  ok(`${engine}: the editor gets a heading, two paragraphs and the print page change`, JSON.stringify(ed.blocks.map(([t]) => t)) === JSON.stringify(['heading', 'para', 'pagenum', 'para']) && ed.blocks.filter(([t]) => t === 'para').every(([, bt]) => bt), ed.blocks);
  const L = ed.brf.split(/\r\n|\f/);
  ok(`${engine}: reflowed to 40 cells with the paragraph indent: one line, cell 3`, L.includes('  ,! QK BR[N FOX JUMPS OV] ! LAZY DOG4'), L.slice(0, 10));
  const back = await page.evaluate(async () => { const brf = window.lastBrf; const xml = window.exportCurrentDocumentXml(); window.markDocumentClean(); await window.importFile(new File([xml], 'saved.xml')); await window.render(); return { same: window.lastBrf === brf, cls: /bana-braille-text/.test(xml) }; });
  ok(`${engine}: a save and reopen keeps the braille and the paragraphs' margins`, back.same && back.cls, back);
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Open a BRF [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
