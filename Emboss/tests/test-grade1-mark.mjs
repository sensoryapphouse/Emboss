// WL3 (Willow's transcriber comments, via Greg; Paul, 4 Dec 2026): the Grade 1 button (G1, Ctrl/⌘+Shift+1) marks a word or passage
// to be brailled uncontracted. Transcriber tools only (the shortcut works with them off, as Strikethrough's does); offered only for
// contracted English UEB, the one language whose grade 1 table and indicators Emboss has (hidden for uncontracted UEB and other languages).
// Checks: the word at the caret is marked; the indicators of RUEB section 5 (symbol before a lone letter, word before each of two words,
// passage and terminator round three or more); the mark's look (dotted underline, a small 1 with no spoken text); toggling off; the
// shortcut; a table cell; one undo; save and reopen keep the mark and the braille.
// Chrome by default (EMBOSS_ENGINE=webkit|firefox for another). Usage: node Emboss/tests/test-grade1-mark.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const DOC = [{ type: 'para', text: 'Spell the word and the letter b with the other ones now.' }];
const engine = LABELS[ENGINE];
const browser = await launchBrowser({}, ENGINE);
const newPage = async (settings) => {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await ctx.addInitScript((s) => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', ...s })); } catch {} }, settings);
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.render === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  return page;
};
const load = (page, blocks) => page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, blocks);
// the n-th occurrence of `t` in the editor's text nodes, offset o (-1 = end of t)
const pointAt = (page, t, o, nth = 0) => page.evaluate(([t, o, nth]) => {
  const ed = document.getElementById('editor');
  const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT); let n, k = nth, at = -1;
  while ((n = w.nextNode())) { let i = n.data.indexOf(t); while (i >= 0 && k > 0) { k--; i = n.data.indexOf(t, i + 1); } if (i >= 0) { at = i; break; } }
  const off = at + (o === -1 ? t.length : o);
  const r = document.createRange(); r.setStart(n, off); r.setEnd(n, off);
  const box = r.getClientRects()[0] || r.getBoundingClientRect();
  return { x: box.left + 0.5, y: box.top + box.height / 2 };
}, [t, o, nth]);
const select = async (page, t, nth = 0) => {
  const p = await pointAt(page, t, 0, nth), q = await pointAt(page, t, -1, nth);
  await page.mouse.click(p.x, p.y); await page.keyboard.down('Shift'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Shift');
  await page.waitForTimeout(250);
};
const caretIn = async (page, t, o, nth = 0) => { const p = await pointAt(page, t, o, nth); await page.mouse.click(p.x, p.y); await page.waitForTimeout(250); };
const state = (page) => page.evaluate(async () => {
  await window.render();
  const segs = (window.lastModel?.blocks?.[0]?.segments || []).filter((g) => g.uncontracted).map((g) => g.text);
  const brf = (window.lastBrf || '').split(/\r?\n/).filter((l) => l.trim()).join(' ');
  return { segs, brf, pressed: document.getElementById('btnGrade1')?.getAttribute('aria-pressed') };
});
const has = (brf, s) => brf.replace(/\s+/g, ' ').includes(s);

try {
  const page = await newPage({ transcriberTools: true });
  await load(page, DOC);
  const vis = await page.evaluate(() => { const b = document.getElementById('btnGrade1'); return !!b && b.offsetParent !== null; });
  ok(`${engine}: with Transcriber tools on and contracted UEB the G1 button is shown`, vis);

  // 1. caret in "the" (the first one), no selection: the word is marked; one word -> the word indicator
  await caretIn(page, 'the', 1);
  await page.click('#btnGrade1'); await page.waitForTimeout(400);
  let s = await state(page);
  ok(`${engine}: G1 with the caret in a word marks that word`, JSON.stringify(s.segs) === '["the"]', s.segs);
  ok(`${engine}: one word takes the grade 1 word indicator (RUEB 5.3)`, has(s.brf, ',SPELL ;;THE'), s.brf);
  ok(`${engine}: the button shows it is on`, s.pressed === 'true', s.pressed);
  const look = await page.evaluate(() => { const el = document.querySelector('#editor .ed-g1'); if (!el) return null; const cs = getComputedStyle(el), af = getComputedStyle(el, '::after'); return { deco: cs.textDecorationStyle, font: cs.fontFamily === getComputedStyle(el.closest('p')).fontFamily && !/mono/i.test(cs.fontFamily), after: af.content }; });
  ok(`${engine}: the mark is a dotted underline in the ordinary font with a small 1 after it`, look && look.deco === 'dotted' && look.font && /1/.test(look.after), look);
  // 2. again: off
  await caretIn(page, 'the', 1);
  await page.click('#btnGrade1'); await page.waitForTimeout(400);
  s = await state(page);
  ok(`${engine}: pressing G1 again takes the mark off`, s.segs.length === 0 && has(s.brf, ',SPELL ! '), s);

  // 3. two words selected: the word indicator before each (RUEB 5.9.1: fewer cells than the passage form)
  await select(page, 'and the');
  await page.click('#btnGrade1'); await page.waitForTimeout(400);
  s = await state(page);
  ok(`${engine}: two words take the word indicator each`, has(s.brf, ';;AND ;;THE'), s.brf);
  // 4. a lone letter: the symbol indicator; by the shortcut
  await select(page, 'b');
  await page.keyboard.press(`${MOD}+Shift+Digit1`); await page.waitForTimeout(400);
  s = await state(page);
  ok(`${engine}: Ctrl/⌘+Shift+1 marks a single letter, which takes the grade 1 symbol indicator (RUEB 5.2)`, s.segs.includes('b') && has(s.brf, 'LR ;B '), s);
  // 5. three words: the passage indicator and terminator
  await select(page, 'the other ones');
  await page.click('#btnGrade1'); await page.waitForTimeout(400);
  s = await state(page);
  ok(`${engine}: three words take the passage indicator and terminator (RUEB 5.4, 5.5)`, has(s.brf, ";;;THE OTHER ONES;'"), s.brf);
  // 6. save and reopen
  const back = await page.evaluate(async () => { await window.render(); const brf = window.lastBrf; const xml = window.exportCurrentDocumentXml(); window.markDocumentClean(); await window.importFile(new File([xml], 'saved.xml')); await window.render(); return { brf, back: window.lastBrf, xml: /class="uncontracted"/.test(xml) }; });
  const body = (t) => t.split(/\r?\n/).filter((l) => l.trim()).slice(1).join('\n');
  ok(`${engine}: a save and reopen keeps the marks and the braille`, back.xml && body(back.brf) === body(back.back), { a: body(back.brf).slice(0, 200), b: body(back.back).slice(0, 200) });
  // 7. one undo (a pause after loading: Lexical's history merges changes made within a second into one step)
  await load(page, DOC);
  await page.waitForTimeout(1500);
  await select(page, 'word');
  await page.click('#btnGrade1'); await page.waitForTimeout(400);
  await page.keyboard.press(`${MOD}+z`); await page.waitForTimeout(500);
  s = await state(page);
  ok(`${engine}: one undo takes the mark off again`, s.segs.length === 0, s.segs);
  // 8. a table cell
  await load(page, [{ type: 'table', headers: ['Word'], rows: [['spelling']] }]);
  await page.waitForTimeout(500);
  const cellOk = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('#editor [contenteditable="true"]')].filter((c) => c.textContent.trim() === 'spelling');
    const c = cells[0]; if (!c) return false;
    c.focus(); const r = document.createRange(); r.selectNodeContents(c); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    return true;
  });
  if (cellOk) { await page.click('#btnGrade1'); await page.waitForTimeout(600); }
  const cell = await page.evaluate(async () => { await window.render(); return { html: [...document.querySelectorAll('#editor .cell-code')].map((e) => e.textContent), brf: window.lastBrf || '' }; });
  ok(`${engine}: in a table cell G1 marks the selected text and the braille has the word indicator`, cellOk && cell.html.includes('spelling') && /;;SPELL/.test(cell.brf), { cellOk, cell: { html: cell.html, brf: cell.brf.slice(0, 300) } });
  await page.context().close();

  // 9. Transcriber tools off: no button, but the shortcut still marks
  const p2 = await newPage({ transcriberTools: false });
  await load(p2, DOC);
  const hidden = await p2.evaluate(() => { const b = document.getElementById('btnGrade1'); return !b || b.offsetParent === null; });
  await caretIn(p2, 'word', 1);
  await p2.keyboard.press(`${MOD}+Shift+Digit1`); await p2.waitForTimeout(400);
  s = await state(p2);
  ok(`${engine}: with Transcriber tools off the button is hidden and the shortcut still works`, hidden && JSON.stringify(s.segs) === '["word"]', { hidden, segs: s.segs });
  await p2.context().close();

  // 10. uncontracted UEB: no grade 1 to switch to - no button, the shortcut does nothing
  const p3 = await newPage({ transcriberTools: true, brailleCode: 'en-ueb-g1', grade: 'g1' });
  await load(p3, DOC);
  await p3.waitForTimeout(800);
  const g1Hidden = await p3.evaluate(() => { const b = document.getElementById('btnGrade1'); return document.body.classList.contains('no-grade1-mark') && (!b || b.offsetParent === null); });
  await caretIn(p3, 'word', 1);
  await p3.keyboard.press(`${MOD}+Shift+Digit1`); await p3.waitForTimeout(400);
  s = await state(p3);
  ok(`${engine}: in uncontracted UEB the G1 button is hidden and the shortcut does nothing`, g1Hidden && s.segs.length === 0, { g1Hidden, segs: s.segs });
  await p3.context().close();
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Grade 1 mark [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
