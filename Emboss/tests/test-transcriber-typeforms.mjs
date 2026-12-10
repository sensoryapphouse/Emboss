// WL4 (Willow, via Greg; Paul, 4 Dec 2026): the transcriber's own transcriber-defined typeforms (UEB 9.5.1). With Transcriber tools on, the
// (F12-9, Paul's decision of 10 Dec 2026: the typeform items moved from the Layout menu to the more-formatting menu, the arrow after Italic, #btnTypeformMenu)
// more-formatting menu has Third, Fourth and Fifth typeform (slots 1 and 2 are Emboss's: hyperlink and crossed-out text). The first use of a slot asks
// what it shows in print; that meaning is the document's (Settings > This document) and goes on the Special Symbols page. Checks: the question,
// the mark and its braille indicator, the menu's words and tick, a second choice taking it off, the Settings field, the keyboard (arrow keys
// reach the items), and a save and reopen keeping marks and meanings. Chrome by default (EMBOSS_ENGINE=webkit|firefox).
// Usage: node Emboss/tests/test-transcriber-typeforms.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const engine = LABELS[ENGINE];
const DOC = [{ type: 'para', text: 'The red word and the small capitals here.' }];
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', transcriberTools: true })); } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const pointAt = (t, o) => page.evaluate(([t, o]) => {
  const w = document.createTreeWalker(document.getElementById('editor'), NodeFilter.SHOW_TEXT); let n, at = -1;
  while ((n = w.nextNode())) { at = n.data.indexOf(t); if (at >= 0) break; }
  const r = document.createRange(); const off = at + (o === -1 ? t.length : o); r.setStart(n, off); r.setEnd(n, off);
  const b = r.getClientRects()[0] || r.getBoundingClientRect(); return { x: b.left + 0.5, y: b.top + b.height / 2 };
}, [t, o]);
const select = async (t) => { const p = await pointAt(t, 0), q = await pointAt(t, -1); await page.mouse.click(p.x, p.y); await page.keyboard.down('Shift'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Shift'); await page.waitForTimeout(250); };
const state = () => page.evaluate(async () => {
  await window.render();
  const segs = (window.lastModel?.blocks?.[0]?.segments || []).filter((g) => g.transcriberTypeform).map((g) => [g.text, g.transcriberTypeform]);
  return { segs, brf: (window.lastBrf || '').split(/\r?\n/).filter((l) => l.trim()).join(' '), m3: window.lastModel?.ttf3Meaning || null, m5: window.lastModel?.ttf5Meaning || null };
});
const item = (n) => page.evaluate((n) => { const b = document.getElementById(`btnTtf${n}`); return { label: b?.getAttribute('aria-label'), checked: b?.getAttribute('aria-checked') }; }, n);
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);

  // 1. first use of the third slot: asked what it shows, then the word is marked
  await select('red');
  await page.click('#btnTypeformMenu'); await page.waitForTimeout(200);
  const before = await item(3);
  ok(`${engine}: the more-formatting menu offers the third typeform (F12-9: moved from the Layout menu), not yet named`, /Third typeform/.test(before.label || '') && !/:/.test(before.label || ''), before);
  await page.click('#btnTtf3');
  await page.waitForSelector('#askTextDialog[open]', { timeout: 3000 }).catch(() => {});
  const asked = await page.evaluate(() => ({ open: document.getElementById('askTextDialog').open, title: document.getElementById('askTextTitle').textContent, focus: document.activeElement?.id }));
  ok(`${engine}: the first use asks what the typeform shows in print, with the keys in the answer box`, asked.open && /Third/.test(asked.title) && asked.focus === 'askTextInput', asked);
  await page.keyboard.type('red text'); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
  let s = await state();
  ok(`${engine}: the selected word is marked with the third typeform`, JSON.stringify(s.segs) === '[["red","trans3"]]', s.segs);
  ok(`${engine}: its braille has the third typeform's word indicator (UEB 9.5: _#1)`, s.brf.includes('_#1R$'), s.brf);
  ok(`${engine}: the meaning is the document's`, s.m3 === 'red text', s.m3);
  const look = await page.evaluate(() => { const el = document.querySelector('#editor [style*="--bana-ttf: trans3"]'); return el ? { deco: getComputedStyle(el).textDecorationStyle, after: getComputedStyle(el, '::after').content } : null; });
  ok(`${engine}: the marked word has a wavy underline and a small T3`, look && look.deco === 'wavy' && /T3/.test(look.after), look);
  const field = await page.evaluate(() => document.getElementById('docTtf3Meaning')?.value);
  ok(`${engine}: Settings > This document shows the meaning`, field === 'red text', field);
  // 2. the menu now names it and ticks it for the marked word
  await select('red');
  await page.click('#btnTypeformMenu'); await page.waitForTimeout(200);
  const after = await item(3);
  ok(`${engine}: the menu names the slot and ticks it for the marked word`, after.label === 'Third typeform: red text' && after.checked === 'true', after);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  // 3. the keyboard reaches the items
  await page.focus('#btnTypeformMenu'); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(150);
  const ids = [];
  for (let k = 0; k < 10; k++) { ids.push(await page.evaluate(() => document.activeElement?.id)); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(60); }
  ok(`${engine}: the arrow keys go through the more-formatting menu to the three typeforms (F12-9)`, ['btnTtf3', 'btnTtf4', 'btnTtf5'].every((x) => ids.includes(x)), ids);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  // 4. a second slot, already named in Settings: no question
  await page.evaluate(() => { const el = document.getElementById('docTtf5Meaning'); el.value = 'small capitals'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await select('small capitals');
  await page.click('#btnTypeformMenu'); await page.waitForTimeout(200);
  await page.click('#btnTtf5'); await page.waitForTimeout(500);
  const askedAgain = await page.evaluate(() => document.getElementById('askTextDialog').open);
  s = await state();
  ok(`${engine}: a slot named in Settings marks at once, no question`, !askedAgain && s.segs.some(([t, v]) => t === 'small capitals' && v === 'trans5') && s.brf.includes('.#1SMALL .#1CAPITALS'), { askedAgain, s });
  // 5. save and reopen
  const back = await page.evaluate(async () => { await window.render(); const brf = window.lastBrf; const xml = window.exportCurrentDocumentXml(); window.markDocumentClean(); await window.importFile(new File([xml], 'saved.xml')); await window.render(); return { brf, back: window.lastBrf, xml: /bana-ttf-3/.test(xml) && /bana-ttf3/.test(xml), m3: window.lastModel?.ttf3Meaning, m5: window.lastModel?.ttf5Meaning }; });
  const body = (t) => t.split(/\r?\n/).filter((l) => l.trim()).slice(1).join('\n');
  ok(`${engine}: a save and reopen keeps the marks, the meanings and the braille`, back.xml && back.m3 === 'red text' && back.m5 === 'small capitals' && body(back.brf) === body(back.back), { xml: back.xml, m3: back.m3, m5: back.m5, a: body(back.brf).slice(0, 160), b: body(back.back).slice(0, 160) });
  // 6. choosing it again takes it off
  await select('red');
  await page.click('#btnTypeformMenu'); await page.waitForTimeout(200);
  await page.click('#btnTtf3'); await page.waitForTimeout(500);
  s = await state();
  ok(`${engine}: choosing the typeform again takes it off`, !s.segs.some(([t]) => t === 'red') && !s.brf.includes('_#1'), s);
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Transcriber typeforms [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
