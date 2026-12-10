// F12-12 (Paul, 10 Dec 2026) CHANGED this file: the Layout menu is gone; Print front matter is a tick in the Braille formatting dialog (the gear beside the style menu), offered in BANA only.
// WL7 / A10 (Willow, via Greg; Paul, 4 Dec 2026): Print front matter. The selected blocks are print front matter: in BANA their
// braille pages are numbered p1, p2 ... after the contents' own p pages, each front-matter heading starts a page, the body starts on a fresh
// page at 1, and the contents give the front headings their p numbers. Chosen again, it comes off; a save and reopen keeps it; UKAAF numbers
// every page from 1 (B004 7), so nothing changes there. Chrome by default. Usage: node Emboss/tests/test-front-matter.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const engine = LABELS[ENGINE];
const DOC = [
  { type: 'heading', level: 1, text: 'Dedication' },
  { type: 'para', text: 'For my mother, who loved birds.' },
  { type: 'heading', level: 1, text: 'Preface' },
  { type: 'para', text: 'This book is about the birds of the garden.' },
  { type: 'heading', level: 1, text: 'Chapter One' },
  { type: 'para', text: 'Robins are red.' },
];
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('fm')) { sessionStorage.setItem('fm', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', transcriberTools: true, toc: true })); } } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const pointAt = (t, o) => page.evaluate(([t, o]) => {
  const w = document.createTreeWalker(document.getElementById('editor'), NodeFilter.SHOW_TEXT); let n, at = -1;
  while ((n = w.nextNode())) { at = n.data.indexOf(t); if (at >= 0) break; }
  const r = document.createRange(); const off = at + (o === -1 ? t.length : o); r.setStart(n, off); r.setEnd(n, off);
  const b = r.getClientRects()[0] || r.getBoundingClientRect(); return { x: b.left + 0.5, y: b.top + b.height / 2 };
}, [t, o]);
const pages = () => page.evaluate(async () => { await window.render(); return (window.lastBrf || '').split('\f').map((pg) => pg.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.trim())); });
const choose = async (on = true) => { await page.click('#btnBrailleFmt'); await page.waitForTimeout(300); if (on) await page.check('#fmtFrontMatter'); else await page.uncheck('#fmtFrontMatter'); await page.click('#brailleFmtApply'); await page.waitForTimeout(700); };
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
  await page.waitForTimeout(1500);
  // select from "Dedication" to the end of the preface paragraph
  const a = await pointAt('Dedication', 0), z = await pointAt('of the garden.', -1);
  await page.mouse.click(a.x, a.y); await page.keyboard.down('Shift'); await page.mouse.click(z.x, z.y); await page.keyboard.up('Shift');
  await page.waitForTimeout(250);
  await choose();
  let P = await pages();
  const last = (pg) => pg[pg.length - 1] || '';
  ok(`${engine}: the contents page is p1 and gives the Dedication and the Preface their p pages`, last(P[0]) === 'P#A' && P[0].some((l) => /D\$ICA;N .*P#B$/.test(l)) && P[0].some((l) => /PREFACE .*P#C$/.test(l)), P[0]);
  ok(`${engine}: the Dedication is p2 and the Preface p3, each on its own page`, P[1].some((l) => l.includes(',D$ICA;N')) && last(P[1]) === 'P#B' && P[2].some((l) => l.includes(',PREFACE')) && last(P[2]) === 'P#C', [P[1], P[2]]);
  ok(`${engine}: the body starts on a fresh page, numbered 1`, P[3].some((l) => l.includes(',*APT]')) && last(P[3]) === '#A', P[3]);
  await page.mouse.click(a.x, a.y); await page.waitForTimeout(200);
  await page.click('#btnBrailleFmt'); await page.waitForTimeout(300);
  ok(`${engine}: the dialog ticks Print front matter for a front-matter block`, await page.evaluate(() => document.getElementById('fmtFrontMatter').checked));
  await page.keyboard.press('Escape');
  const back = await page.evaluate(async () => { const brf = window.lastBrf; const xml = window.exportCurrentDocumentXml(); window.markDocumentClean(); await window.importFile(new File([xml], 'saved.xml')); await window.render(); return { same: window.lastBrf === brf, n: (xml.match(/bana-front-matter/g) || []).length }; });
  ok(`${engine}: a save and reopen keeps it`, back.same && back.n === 4, back);
  // off again
  const a2 = await pointAt('Dedication', 0), z2 = await pointAt('of the garden.', -1);
  await page.mouse.click(a2.x, a2.y); await page.keyboard.down('Shift'); await page.mouse.click(z2.x, z2.y); await page.keyboard.up('Shift');
  await page.waitForTimeout(250);
  await choose(false);
  P = await pages();
  ok(`${engine}: unticked, it comes off: no p pages but the contents`, P.flat().filter((l) => /P#[B-J]$/.test(l)).length === 0, P.map(last));
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Print front matter [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
