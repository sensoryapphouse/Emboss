// X7 (Paul, 1 Nov 2026: comments on passages, kept in the document; 5 Dec 2026: a Transcriber tool, no replies, the list as text and Word):
// proofreader comments in the editor. Checks:
//   - Ctrl/Cmd+Alt+M with the cursor in a word comments on that word; Insert > Comment on a selection; the dialog shows the words; Enter saves,
//     Escape cancels; the comment is signed with Settings > User Interface > Your name for comments ("Proofreader" when empty)
//   - the words are tinted in the print and in the braille; the braille (BRF) is exactly as it was
//   - the Comments panel (the toolbar button, with the number not done): document order, braille page and line, Go to, Edit, Done (hidden until
//     Show done), Delete, and Undo bringing a deleted comment back; Escape closes it and the keys go back to the text
//   - a comment added from the braille (a braille cell clicked, then the keys) is on the print word that cell came from
//   - save and reopen: the same comments on the same words, done kept
//   - the list of comments not done, saved as text
//   - with Transcriber tools off: no tint, no menu item, the keys do nothing, and the comments are still saved
//   - axe on the panel and on the comment dialog, light and dark
// Chrome by default (EMBOSS_ENGINE=webkit|firefox for another). Usage: node Emboss/tests/test-proofreader-comments.mjs [port]
import fs from 'node:fs';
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
const DOC = { title: 'Comment test', blocks: [
  { type: 'heading', level: 1, text: 'Chapter One' },
  { type: 'para', text: 'The cat sat on the mat and the dog was there.' },
  { type: 'para', segments: [{ type: 'text', text: 'Bold words', tf: 2 }, { type: 'text', text: ' then plain text here.' }] },
  { type: 'list', items: [{ text: 'First item' }, { text: 'Second item' }] },
] };
const newPage = async (scheme, settings) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: scheme, locale: 'en-US', acceptDownloads: true });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('x7init')) { sessionStorage.setItem('x7init', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ mode: 'bana', uiLanguage: 'en', transcriberTools: true, ...s })); } } catch { /* storage off */ } }, settings || {});
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}/web/editor/index.html?tools=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && window.__comments, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  if (await page.evaluate(() => !!document.querySelector('#autosaveRecoverDialog[open]'))) await page.keyboard.press('Escape');
  await page.evaluate(async (d) => { window.markDocumentClean(); window.modelToLexical(d); await window.render(); }, DOC);
  await page.waitForTimeout(600);
  return page;
};
// put the cursor in (or select) `find` in the print, with a real click and the keyboard
const caretIn = async (page, find, select = false) => {
  const box = await page.evaluate((f) => {
    const walker = document.createTreeWalker(document.getElementById('editor'), NodeFilter.SHOW_TEXT); let n;
    while ((n = walker.nextNode()) && !n.nodeValue.includes(f));
    if (!n) return null;
    const i = n.nodeValue.indexOf(f); const r = document.createRange(); r.setStart(n, i + 1); r.setEnd(n, i + 2);
    const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }, find);
  if (!box) throw new Error(`no "${find}" in the print`);
  await page.mouse.click(box.x, box.y);
  if (select) await page.evaluate((f) => {
    const walker = document.createTreeWalker(document.getElementById('editor'), NodeFilter.SHOW_TEXT); let n;
    while ((n = walker.nextNode()) && !n.nodeValue.includes(f));
    const i = n.nodeValue.indexOf(f); const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + f.length);
    getSelection().removeAllRanges(); getSelection().addRange(r);
  }, find);
  await page.waitForTimeout(200);
};
const entry = (page) => page.evaluate(() => { const d = document.getElementById('commentEntryDialog'); return { open: d.open, words: document.getElementById('commentEntryWords').textContent, focus: document.activeElement && document.activeElement.id }; });
const list = (page) => page.evaluate(() => window.__comments.getList().map((c) => ({ id: c.id, n: c.n, words: c.words, text: c.info.text, author: c.info.author, done: !!c.info.done, page: c.place && c.place.page, line: c.place && c.place.line })));
const tinted = (page) => page.evaluate(() => [...document.querySelectorAll('#editor [style*="--emboss-comment"]')].map((e) => ({ t: e.textContent, bg: getComputedStyle(e).backgroundColor })));
const KEYS = 'ControlOrMeta+Alt+KeyM';
const axeScan = async (page, id) => {
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const r = await page.evaluate((x) => window.axe.run(document.getElementById(x), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }), id);
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`);
};

try {
  const page = await newPage('light', { commentAuthor: 'Pat' });
  const brfBefore = await page.evaluate(() => window.lastBrf);
  ok(`${engine}: Insert has Comment (a Transcriber tool); the Comments button waits for a comment`,
    await page.evaluate(() => !!document.getElementById('btnComment') && document.getElementById('btnComment').classList.contains('fmt-transcriber') && document.getElementById('btnComments').hidden));

  // ---- the keys, with the cursor in a word
  await caretIn(page, 'cat');
  await page.keyboard.press(KEYS);
  await page.waitForTimeout(250);
  let e = await entry(page);
  ok(`${engine}: Ctrl/Cmd+Alt+M opens the comment box on the word at the cursor, with the keys in it`, e.open && e.words === 'On: “cat”' && e.focus === 'commentEntryText', e);
  ok(`${engine}: axe finds nothing in the comment box (light)`, (await axeScan(page, 'commentEntryDialog')).length === 0, await axeScan(page, 'commentEntryDialog'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  ok(`${engine}: Escape cancels: no comment`, !(await entry(page)).open && (await list(page)).length === 0);
  await caretIn(page, 'cat');
  await page.keyboard.press(KEYS); await page.waitForTimeout(250);
  await page.keyboard.type('Check this contraction'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('second line');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  let L = await list(page);
  ok(`${engine}: Enter saves it, on that word, signed with the name in Settings, and Shift+Enter is a new line in it`,
    L.length === 1 && L[0].words === 'cat' && L[0].text === 'Check this contraction\nsecond line' && L[0].author === 'Pat', L);
  ok(`${engine}: the keys are back in the text`, await page.evaluate(() => document.activeElement && document.activeElement.id === 'editor'));
  let tint = await tinted(page);
  ok(`${engine}: the word is tinted in the print`, tint.length === 1 && tint[0].t === 'cat' && tint[0].bg !== 'rgba(0, 0, 0, 0)', tint);
  const cells = await page.evaluate(() => [...document.querySelectorAll('.braille .bcell.cmt-cell')].map((c) => c.textContent).join(''));
  ok(`${engine}: its braille is tinted too`, cells === '⠉⠁⠞', cells);
  ok(`${engine}: the braille is exactly as it was`, (await page.evaluate(() => window.lastBrf)) === brfBefore);

  // ---- Insert > Comment on a selection running over two paragraphs
  await caretIn(page, 'dog was there', true);
  await page.evaluate(() => {   // extend the selection into the next paragraph's bold words
    const s = getSelection(); const walker = document.createTreeWalker(document.getElementById('editor'), NodeFilter.SHOW_TEXT); let n;
    while ((n = walker.nextNode()) && !n.nodeValue.includes('Bold words'));
    s.extend(n, 4);
  });
  await page.waitForTimeout(200);
  await page.click('#btnInsertMenu'); await page.click('#btnComment'); await page.waitForTimeout(250);
  e = await entry(page);
  ok(`${engine}: Insert > Comment shows the selected words`, e.open && /dog was there/.test(e.words) && /Bold/.test(e.words), e);
  await page.keyboard.type('Over two paragraphs'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  L = await list(page);
  ok(`${engine}: a comment over two paragraphs is one comment, on both parts`, L.length === 2 && L[1].words === 'dog was there. … Bold', L);
  ok(`${engine}: the Comments button shows 2 not done`, await page.evaluate(() => !document.getElementById('btnComments').hidden && document.getElementById('btnCommentsCount').textContent === '2'));

  // ---- the panel
  await page.click('#btnComments'); await page.waitForTimeout(300);
  let panel = await page.evaluate(() => ({ open: document.getElementById('commentsDialog').open, items: [...document.querySelectorAll('#commentsList .cmt-item')].map((li) => ({ id: li.dataset.id, meta: li.querySelector('.cmt-meta').textContent, quote: li.querySelector('.cmt-quote').textContent })), focus: document.activeElement && document.activeElement.getAttribute('aria-label') }));
  ok(`${engine}: the panel lists them in document order, with who, when and the braille page and line`, panel.open && panel.items.length === 2 && panel.items[0].quote === '“cat”' && /Pat · .*2026 · braille page 1, line \d+/.test(panel.items[0].meta), panel);
  ok(`${engine}: the keys go to the Go to of the comment being looked at (the one just added)`, /^Go to comment 2$/.test(panel.focus || ''), panel.focus);
  ok(`${engine}: axe finds nothing in the panel (light)`, (await axeScan(page, 'commentsDialog')).length === 0, await axeScan(page, 'commentsDialog'));
  await page.click('#commentsList .cmt-item:nth-child(2) .cmt-go'); await page.waitForTimeout(400);
  const sel = await page.evaluate(() => getSelection().toString());
  ok(`${engine}: Go to selects the comment's words in the print`, /dog was there/.test(sel) && /Bold/.test(sel), sel);
  // Edit
  await page.click('#commentsList .cmt-item:nth-child(1) .cmt-edit'); await page.waitForTimeout(250);
  ok(`${engine}: Edit opens the box with the comment's text`, await page.evaluate(() => document.getElementById('commentEntryDialog').open && document.getElementById('commentEntryText').value === 'Check this contraction\nsecond line'));
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('Contraction not allowed here'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
  L = await list(page);
  ok(`${engine}: Edit changes the comment's text`, L[0].text === 'Contraction not allowed here', L);
  // Done and Show done
  await page.click('#commentsList .cmt-item:nth-child(1) .cmt-done-btn'); await page.waitForTimeout(1200);
  panel = await page.evaluate(() => ({ items: document.querySelectorAll('#commentsList .cmt-item').length, count: document.getElementById('btnCommentsCount').textContent, summary: document.getElementById('commentsSummary').textContent }));
  ok(`${engine}: Done hides it and the number goes down`, panel.items === 1 && panel.count === '1' && panel.summary === 'Not done: 1. Done: 1.', panel);
  await page.click('#commentsShowDone'); await page.waitForTimeout(200);
  ok(`${engine}: Show done shows it again, its Done button pressed`, await page.evaluate(() => document.querySelectorAll('#commentsList .cmt-item').length === 2 && document.querySelector('#commentsList .cmt-item.cmt-done .cmt-done-btn').getAttribute('aria-pressed') === 'true'));
  // Delete, then Undo
  await page.click('#commentsList .cmt-item:nth-child(2) .cmt-delete'); await page.waitForTimeout(1200);
  L = await list(page);
  ok(`${engine}: Delete takes the comment off its words; the text is unchanged`, L.length === 1 && (await page.evaluate(() => document.getElementById('editor').textContent.includes('dog was there.'))), L);
  await page.evaluate(() => document.getElementById('editor').focus());
  await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(1300);
  L = await list(page);
  ok(`${engine}: Undo brings the deleted comment back, with its text`, L.length === 2 && L[1].text === 'Over two paragraphs', L);
  // Escape closes the panel
  await page.click('#commentsList .cmt-item:nth-child(1) .cmt-go'); await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('#commentsList .cmt-go').focus());
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  ok(`${engine}: Escape closes the panel and the keys go back to the text`, await page.evaluate(() => !document.getElementById('commentsDialog').open && document.activeElement.id === 'editor'));

  // ---- from the braille
  const cell = await page.evaluate(() => {
    const ct = window.cellText || {};
    const c = [...document.querySelectorAll('.braille .bcell[data-char]')].find((x) => { const row = x.closest('.brl-row'); const txt = row && ct[`${row.dataset.block}:${x.dataset.unit}`]; return txt && txt.startsWith('Second') && +x.dataset.char === 1; });
    if (!c) return null; const b = c.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  if (cell) {
    await page.mouse.click(cell.x, cell.y); await page.waitForTimeout(400);
    await page.keyboard.press(KEYS); await page.waitForTimeout(300);
    e = await entry(page);
    ok(`${engine}: from the braille, the comment is on the print word that cell came from`, e.open && e.words === 'On: “Second”', e);
    await page.keyboard.type('From the braille'); await page.keyboard.press('Enter'); await page.waitForTimeout(1300);
    L = await list(page);
    ok(`${engine}: ... and is saved on it`, L.some((c) => c.words === 'Second' && c.text === 'From the braille'), L);
  } else ok(`${engine}: from the braille: a cell of "Second" to click`, false);

  // ---- save and reopen
  const xml = await page.evaluate(async () => (await import('/input/nimas-export.mjs')).exportToNimasXml(window.lastModel));
  ok(`${engine}: the save has the comments (spans in the text, the comments in a meta)`, /emboss-comment-start c1/.test(xml) && /name="emboss-comments"/.test(xml) && /Contraction not allowed here/.test(xml));
  await page.evaluate(async (x) => { const m = await import('/input/parse.mjs'); const back = m.parseDtbook(x); window.markDocumentClean(); window.modelToLexical(back); await window.render(); }, xml);
  await page.waitForTimeout(800);
  const L2 = await list(page);
  ok(`${engine}: reopened, the same comments are on the same words, Done kept`, JSON.stringify(L2.map((c) => [c.words, c.text, c.done])) === JSON.stringify(L.map((c) => [c.words, c.text, c.done])), { before: L, after: L2 });
  ok(`${engine}: reopened, the braille is as it was`, (await page.evaluate(() => window.lastBrf)) === brfBefore);

  // ---- the list to send back
  await page.click('#btnComments'); await page.waitForTimeout(300);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#commentsSaveText')]);
  const text = fs.readFileSync(await dl.path(), 'utf8');
  ok(`${engine}: Save as text: the comments not done, with their braille place and words`, /chapter-one-comments\.txt$/.test(dl.suggestedFilename()) && /Comments on Chapter One/.test(text) && /On: “dog was there\. … Bold”/.test(text) && /From the braille/.test(text) && !/Contraction not allowed/.test(text) && /braille page 1, line/.test(text), { name: dl.suggestedFilename(), text: text.slice(0, 400) });
  const [dw] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#commentsSaveWord')]);
  ok(`${engine}: Save as Word gives a .docx`, /chapter-one-comments\.docx$/.test(dw.suggestedFilename()) && fs.readFileSync(await dw.path()).subarray(0, 2).toString() === 'PK', dw.suggestedFilename());
  await page.keyboard.press('Escape');

  // ---- a table cell (9 Dec 2026): a comment on the whole cell
  await page.evaluate(async () => { window.markDocumentClean(); window.modelToLexical({ title: 'T', blocks: [{ type: 'para', text: 'Before.' }, { type: 'table', headers: ['Place', 'Size'], rows: [['Africa', 'Big'], ['Europe', 'Small']] }] }); await window.render(); });
  await page.waitForTimeout(700);
  const brfT = await page.evaluate(() => window.lastBrf);
  const cellBox = async (txt) => page.evaluate((x) => { const c = [...document.querySelectorAll('.table-cell-input')].find((e) => e.textContent === x); const b = c.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, txt);
  let cb = await cellBox('Big');
  await page.mouse.click(cb.x, cb.y); await page.waitForTimeout(200);
  await page.keyboard.press(KEYS); await page.waitForTimeout(300);
  e = await entry(page);
  ok(`${engine}: in a table cell, the keys comment on the whole cell`, e.open && e.words === 'On: “Big”', e);
  await page.keyboard.type('Right size?'); await page.keyboard.press('Enter'); await page.waitForTimeout(1300);
  let cellState = await page.evaluate(() => { const c = [...document.querySelectorAll('.table-cell-input')].find((e) => e.textContent === 'Big'); return { cmt: c.dataset.cmt, bg: getComputedStyle(c).backgroundColor, focus: document.activeElement === c }; });
  ok(`${engine}: the cell is tinted, and the keys are back in it`, /^\.c\d+\.$/.test(cellState.cmt || '') && cellState.bg !== 'rgba(0, 0, 0, 0)' && cellState.focus, cellState);
  ok(`${engine}: the panel lists it with the cell's words; the braille is unchanged`, (await list(page)).some((c) => c.words === 'Big' && c.text === 'Right size?') && (await page.evaluate(() => window.lastBrf)) === brfT);
  cb = await cellBox('Europe');
  await page.mouse.click(cb.x, cb.y); await page.waitForTimeout(200);
  await page.click('#btnInsertMenu'); await page.click('#btnComment'); await page.waitForTimeout(300);
  e = await entry(page);
  ok(`${engine}: Insert > Comment from a table cell comments on that cell`, e.open && e.words === 'On: “Europe”', e);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  const xmlT = await page.evaluate(async () => (await import('/input/nimas-export.mjs')).exportToNimasXml(window.lastModel));
  ok(`${engine}: the save keeps it in the cell`, /<td><span class="emboss-comment-start c\d+"><\/span>Big<span class="emboss-comment-end c\d+"><\/span><\/td>/.test(xmlT));
  await page.click('#btnComments'); await page.waitForTimeout(300);
  await page.click('#commentsList .cmt-item:last-child .cmt-delete'); await page.waitForTimeout(1200);
  ok(`${engine}: Delete takes it off the cell`, await page.evaluate(() => ![...document.querySelectorAll('.table-cell-input')].some((c) => c.dataset.cmt)));
  await page.keyboard.press('Escape');
  await page.evaluate(async (x) => { const m = await import('/input/parse.mjs'); window.markDocumentClean(); window.modelToLexical(m.parseDtbook(x)); await window.render(); }, xml);   // the document with its comments again
  await page.waitForTimeout(800);

  // ---- Transcriber tools off
  await page.evaluate(() => { const c = document.getElementById('set-transcriberTools'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(500);
  tint = await tinted(page);
  ok(`${engine}: with Transcriber tools off the words are not tinted, and there is no menu item or button`, tint.length > 0 && tint.every((x) => x.bg === 'rgba(0, 0, 0, 0)') && (await page.evaluate(() => getComputedStyle(document.getElementById('btnComment')).display === 'none' && (document.getElementById('btnComments').hidden || getComputedStyle(document.getElementById('btnComments')).display === 'none'))), tint);
  await caretIn(page, 'mat');
  await page.keyboard.press(KEYS); await page.waitForTimeout(300);
  ok(`${engine}: ... and the keys do nothing`, !(await entry(page)).open);
  const xmlOff = await page.evaluate(async () => (await import('/input/nimas-export.mjs')).exportToNimasXml(window.lastModel));
  ok(`${engine}: ... and the comments are still saved`, (xmlOff.match(/emboss-comment-start/g) || []).length >= 3);
  await page.context().close();

  // ---- dark: axe on the panel and the box; no name set: "Proofreader"
  const dark = await newPage('dark', {});
  await caretIn(dark, 'mat');
  await dark.keyboard.press(KEYS); await dark.waitForTimeout(300);
  ok(`${engine}: axe finds nothing in the comment box (dark)`, (await axeScan(dark, 'commentEntryDialog')).length === 0, await axeScan(dark, 'commentEntryDialog'));
  await dark.keyboard.type('Dark'); await dark.keyboard.press('Enter'); await dark.waitForTimeout(1300);
  ok(`${engine}: with no name in Settings a comment is signed Proofreader`, (await list(dark))[0]?.author === 'Proofreader', await list(dark));
  await dark.click('#btnComments'); await dark.waitForTimeout(300);
  ok(`${engine}: axe finds nothing in the panel (dark)`, (await axeScan(dark, 'commentsDialog')).length === 0, await axeScan(dark, 'commentsDialog'));
  await dark.context().close();
} catch (err) {
  failures.push(`threw: ${err && err.stack || err}`);
  console.error(err);
} finally {
  await browser.close();
}
ok(`${engine}: no page errors`, errors.length === 0, errors);
console.log(`\n=== Proofreader comments [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
