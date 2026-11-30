// The editor keeps still for screen readers (tester feedback of 14 Nov 2026, item 3; Paul, 19 Nov 2026: "Adopt").
// With VoiceOver in Safari and Chrome, typing in Emboss's editor behaved unlike the plain Lexical demo: speech was interrupted and the braille
// display kept showing the document's first line ("Chapter One") while the caret was further down. Measured (19 Nov 2026), each key press:
//   - rewrote data-block-idx on every block of the document (removed, then set again to the same value) - web/editor/editor.mjs tagPrintBlocks;
//   - toggled the caret paragraph's class (print-linked) about 20 times (removed from all, added back) - clearLink / linkByBlock;
//   - rewrote the style badge (#styleInspector, a polite live region) with the same words, which a screen reader may speak again.
// Attribute changes on the text field's own elements make the browser tell the screen reader that the content changed, and VoiceOver can lose its
// place in the text. The plain Lexical demo changes only the text. This suite types and moves the caret and counts what changes:
//   - inside #editor: text changes only (and the attributes Lexical itself writes for the new text), no attribute rewritten to the same value,
//     no class toggled on a paragraph the caret stays in;
//   - #styleInspector: changed only when its words change.
// Chrome; Usage: node Emboss/tests/test-editor-quiet-dom.mjs PORT
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || 8137);
const BASE = `http://localhost:${PORT}`;
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 900) : ''}`); }
};

const browser = await launchBrowser();
try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.importFile === 'function' && typeof window.markDocumentClean === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(async () => { window.markDocumentClean(); await window.importFile(new File(['Chapter One\n\nThis word is important.\n\nThe last paragraph here\n'], 'a.txt', { type: 'text/plain' })); });
  await page.waitForFunction(() => /PARAGRAPH|P>AGRAPH/.test(window.lastBrf || ''), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.click('#editor >> text=The last paragraph here');
  await page.keyboard.press('End');
  await page.waitForTimeout(1500);

  const watch = () => page.evaluate(() => {
    const log = window.__quiet = [];
    const ed = document.getElementById('editor');
    window.__quietObs?.forEach((o) => o.disconnect());
    const a = new MutationObserver((ms) => { for (const m of ms) {
      if (m.type !== 'attributes') continue;
      const now = m.target.getAttribute(m.attributeName);
      log.push({ where: 'editor', tag: m.target.tagName, attr: m.attributeName, old: m.oldValue, now });
    } });
    a.observe(ed, { subtree: true, attributes: true, attributeOldValue: true });
    const si = document.getElementById('styleInspector');
    const b = new MutationObserver(() => log.push({ where: 'styleInspector', text: si.textContent }));
    if (si) b.observe(si, { subtree: true, childList: true, characterData: true });
    window.__quietObs = [a, b];
  });
  const read = () => page.evaluate(() => window.__quiet);

  // 1. typing at the end of a paragraph
  await watch();
  const before = await page.evaluate(() => window.lastBrf);
  await page.keyboard.type(' and more', { delay: 120 });
  await page.waitForFunction((b) => window.lastBrf !== b, before, { timeout: 20000 });
  await page.waitForTimeout(1500);
  let log = await read();
  const ed = log.filter((l) => l.where === 'editor');
  const sameValue = ed.filter((l) => l.old === l.now);
  const blockIdx = ed.filter((l) => /^data-(block|unit|parent-block)-idx$/.test(l.attr));
  const classFlips = ed.filter((l) => l.attr === 'class');
  ok(`${ENGINE_LABEL}: typing - no attribute in the text field is rewritten to the value it had`, sameValue.length === 0, sameValue.slice(0, 8));
  ok(`${ENGINE_LABEL}: typing - the blocks' index attributes are not touched when the blocks have not moved`, blockIdx.length === 0, blockIdx.slice(0, 8));
  ok(`${ENGINE_LABEL}: typing - the caret paragraph's class is not toggled`, classFlips.length === 0, classFlips.slice(0, 8));
  const si = log.filter((l) => l.where === 'styleInspector');
  ok(`${ENGINE_LABEL}: typing - the style badge (a live region) is not rewritten while its words stay the same`, si.length === 0, si);

  // 2. moving within the same paragraph, then to another paragraph of the same style
  await watch();
  for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150); }
  await page.waitForTimeout(800);
  log = await read();
  ok(`${ENGINE_LABEL}: arrows within a paragraph - nothing in the text field changes`, log.filter((l) => l.where === 'editor').length === 0, log.slice(0, 8));
  ok(`${ENGINE_LABEL}: arrows within a paragraph - the style badge is not rewritten`, log.filter((l) => l.where === 'styleInspector').length === 0, log);
  await watch();
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(1200);
  log = await read();
  const moved = log.filter((l) => l.where === 'editor');
  ok(`${ENGINE_LABEL}: up to another paragraph - only the two paragraphs' link tint changes (one off, one on)`, moved.length <= 2 && moved.every((l) => l.attr === 'class' && l.old !== l.now), moved);
  ok(`${ENGINE_LABEL}: up to a paragraph of the same style - the style badge is not rewritten`, log.filter((l) => l.where === 'styleInspector').length === 0, log);

  // 3. the links still work: the caret paragraph is tinted, and the braille row too
  const linked = await page.evaluate(() => ({ print: [...document.querySelectorAll('#editor .print-linked')].map((e) => e.textContent.slice(0, 30)), brl: document.querySelectorAll('#braille .brl-linked').length }));
  ok(`${ENGINE_LABEL}: the caret's paragraph is still the one tinted, and its braille`, linked.print.length === 1 && /This word is important/.test(linked.print[0]) && linked.brl >= 1, linked);
  // 4. a new paragraph still gets its index (the blocks moved)
  await page.keyboard.press('End'); await page.keyboard.press('Enter'); const b2 = await page.evaluate(() => window.lastBrf);
  await page.keyboard.type('New one', { delay: 60 });
  await page.waitForFunction((b) => window.lastBrf !== b, b2, { timeout: 20000 });
  await page.waitForTimeout(1200);
  const idx = await page.evaluate(() => [...document.querySelectorAll('#editor > [data-block-idx]')].map((e) => [Number(e.dataset.blockIdx), e.textContent.slice(0, 12)]));
  ok(`${ENGINE_LABEL}: after Enter every block has its index, in order`, idx.length === 4 && idx.every(([n], i) => n === i) && idx.some(([, t]) => /New one/.test(t)), idx);
  ok(`${ENGINE_LABEL}: no page errors`, errors.length === 0, errors);
  await page.evaluate(() => window.markDocumentClean());
  await ctx.close();
} finally {
  await browser.close();
}
console.log(`\n=== Editor keeps still for screen readers [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
