// F12-10 and F12-12 (Paul's decisions, 10 Dec 2026): the editor's Layout menu is gone, and block styles that cannot be made by typing are not in the style menu.
//   F12-10: out of the paragraph-style menu: TOC Entry, Footnote, Title Page, Transcriber's Notes Page, Special Symbols Page, Spatial and Listed Table. A block that already has one
//           (imported) keeps its style: the style button names it and it can be changed away. New Insert items: Footnote (a note mark at the caret, the new note opened), Title page,
//           Transcriber's notes page (the last two are Transcriber tools).
//   F12-12: no Layout menu. Blocked paragraph and Directions are the "Margins" group at the end of the style menu (Transcriber tools). Braille formatting is a gear button beside the style
//           menu (Transcriber tools; Ctrl/Cmd+Alt+B kept) that opens the dialog with only that block kind's options. Print front matter is a tick in that dialog, absent in UKAAF (B004 7 has
//           no p-pages), and in BANA a front-matter block shows a quiet "p" in the margin. Insert > Box is gone: "Box" in the style menu boxes the selected blocks. The Insert menu reads:
//           Equation, Equation from a list, Table, Graphic, Footnote, Title page, Transcriber's notes page, Section break, Print page break, Comment.
//   F12-4 (the Braille formatting dialog only): no grey help line under a control; the explanation is the control's tooltip.
// Also checked: the keyboard (arrow keys in both menus, Enter on the gear, Escape), the BRF of a document with imported footnote/contents blocks the same after a save and reopen,
// and axe-core (tests/vendor/axe-core) on the open style menu, Insert menu and dialog, light and dark.
// Chrome by default (EMBOSS_ENGINE=webkit|firefox). Usage: node Emboss/scripts/serve.mjs 8341 &   then   node Emboss/tests/test-insert-style-menus.mjs 8341
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const engine = LABELS[ENGINE];
const DOC = [
  { type: 'heading', level: 1, text: 'Dedication' },
  { type: 'para', text: 'For my mother, who loved birds.' },
  { type: 'para', text: 'Robins are red and the sky is blue.' },
  { type: 'list', kind: 'bullet', items: [{ text: 'first item' }, { text: 'second item' }] },
];
const DOC_IMPORTED = [
  { type: 'heading', level: 1, text: 'Chapter One' },
  { type: 'para', segments: [{ type: 'text', text: 'Robins are red' }, { type: 'noteref', text: '1', idref: 'a' }, { type: 'text', text: ' and so is the sunset.' }] },
  { type: 'footnote', id: 'a', text: 'A note about robins.' },
  { type: 'list', kind: 'toc', items: [{ text: 'Chapter One' }, { text: 'Chapter Two' }] },
];
const browser = await launchBrowser({}, ENGINE);

async function open(opts = {}, scheme = 'light', doc = DOC) {
  const { tools = true, mode = 'bana' } = opts;
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: scheme });
  await ctx.addInitScript(([t, m]) => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: m, uiLanguage: 'en', transcriberTools: t, graphics: t })); } catch {} }, [tools, mode]);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await load(page, doc);
  return { ctx, page };
}
const load = async (page, doc) => { await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, doc); await page.waitForTimeout(700); };
const pointAt = (page, t, o) => page.evaluate(([t, o]) => {
  const w = document.createTreeWalker(document.getElementById('editor'), NodeFilter.SHOW_TEXT); let n, at = -1;
  while ((n = w.nextNode())) { at = n.data.indexOf(t); if (at >= 0) break; }
  const r = document.createRange(); const off = at + (o === -1 ? t.length : o); r.setStart(n, off); r.setEnd(n, off);
  const b = r.getClientRects()[0] || r.getBoundingClientRect(); return { x: b.left + 0.5, y: b.top + b.height / 2 };
}, [t, o]);
const caretIn = async (page, t) => { const p = await pointAt(page, t, 0); await page.mouse.click(p.x, p.y); await page.waitForTimeout(250); };
const selectFromTo = async (page, a, z) => { const p = await pointAt(page, a, 0), q = await pointAt(page, z, -1); await page.mouse.click(p.x, p.y); await page.keyboard.down('Shift'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Shift'); await page.waitForTimeout(250); };
const wait = (page, ms = 250) => page.waitForTimeout(ms);
const shown = (page, id) => page.evaluate((id) => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }, id);
const focusId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute?.('data-action') || document.activeElement?.dataset?.value || document.activeElement?.tagName);
const insertIds = (page) => page.evaluate(() => [...document.querySelectorAll('#insertDropdown > .insert-item')].filter((e) => e.getClientRects().length).map((e) => e.id));
const styleRows = (page) => page.evaluate(() => [...document.querySelectorAll('#styleDropdown [role=option]')].map((r) => ({ value: r.dataset.value || null, action: r.dataset.action || null, text: r.innerText.replace(/\s+/g, ' ').trim(), sel: r.getAttribute('aria-selected'), dis: r.getAttribute('aria-disabled') })));
const openStyle = async (page) => { await page.click('#btnStyleMenu'); await wait(page); };
const styleLabel = (page) => page.evaluate(() => document.getElementById('styleBtnLabel').textContent);
const brf = (page) => page.evaluate(async () => { await window.render(); return window.lastBrf || ''; });
const models = (page) => page.evaluate(async () => { await window.render(); return JSON.parse(JSON.stringify(window.lastModel.blocks)); });
const roundTrip = (page) => page.evaluate(async () => {
  await window.render(); const before = window.lastBrf; const xml = window.exportCurrentDocumentXml();
  window.markDocumentClean(); await window.importFile(new File([xml], 'saved.xml')); await window.render(); await new Promise((r) => setTimeout(r, 600)); await window.render();
  return { same: window.lastBrf === before, before, after: window.lastBrf, xml };
});
const axeOn = async (page, sel) => {
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  return page.evaluate((sel) => window.axe.run(document.querySelector(sel), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'best-practice'] }, rules: { region: { enabled: false } } }).then((r) => r.violations.map((v) => ({ id: v.id, n: v.nodes.map((x) => x.html.slice(0, 120)) }))), sel);
};

try {
  // ---- 1. Transcriber tools off ----
  let { ctx, page } = await open({ tools: false });
  ok(`${engine}: the Layout menu is gone`, (await page.evaluate(() => !document.getElementById('btnLayoutMenu') && !document.getElementById('layoutDropdown' ) && !document.getElementById('btnBlockedPara') && !document.getElementById('btnFrontMatter'))));
  ok(`${engine}: no Braille formatting gear without Transcriber tools`, !(await shown(page, 'btnBrailleFmt')));
  await caretIn(page, 'Robins');
  await page.click('#btnInsertMenu'); await wait(page);
  ok(`${engine}: Insert reads Equation, Equation from a list, Table, Footnote, Section break, Print page break (the Transcriber items hidden)`, (await insertIds(page)).join() === 'btnMath,btnFormula,btnTable,btnInsertFootnote,btnBreak,btnInsertPrintPage', await insertIds(page));
  ok(`${engine}: there is no Insert > Box`, await page.evaluate(() => !document.getElementById('btnSidebar')));
  await page.keyboard.press('Escape');
  await openStyle(page);
  let rows = await styleRows(page);
  ok(`${engine}: the style menu (everyday) has no Footnote, TOC Entry, Title Page, Notes Page, Symbols Page or table`, !rows.some((r) => ['footnote', 'toc', 'titlepage', 'tnpage', 'sympage', 'table-spatial', 'table-listed'].includes(r.value)), rows.map((r) => r.value));
  ok(`${engine}: and no Margins rows`, !rows.some((r) => r.action));
  await page.keyboard.press('Escape');
  await ctx.close();

  // ---- 2. Transcriber tools on: the Insert menu ----
  ({ ctx, page } = await open({ tools: true }));
  await caretIn(page, 'Robins');
  await page.click('#btnInsertMenu'); await wait(page);
  const ins = await insertIds(page);
  ok(`${engine}: Insert reads Equation, Equation from a list, Table, Graphic, Footnote, Title page, Transcriber's notes page, Section break, Print page break, Comment`, ins.join() === 'btnMath,btnFormula,btnTable,btnGraphicMenu,btnInsertFootnote,btnInsertTitlePage,btnInsertTnPage,btnBreak,btnInsertPrintPage,btnComment', ins);
  const labels = await page.evaluate(() => [...document.querySelectorAll('#insertDropdown > .insert-item')].filter((e) => e.getClientRects().length).map((e) => e.querySelector('.insert-lbl').textContent.trim()));
  ok(`${engine}: the labels are those names`, labels.slice(1, 3).join() === 'Equation from a list,Table' && labels.slice(4, 8).join() === "Footnote,Title page,Transcriber's notes page,Section break (* * *)", labels);
  ok(`${engine}: arrow keys walk the new items in order, Down from Graphic reaches Footnote`, await (async () => { await page.focus('#btnGraphicMenu'); await page.keyboard.press('ArrowDown'); return (await focusId(page)) === 'btnInsertFootnote'; })());
  await page.keyboard.press('Escape'); await wait(page);

  // ---- 3. the style menu: removed styles, Box, Margins ----
  await caretIn(page, 'Robins');
  await openStyle(page);
  rows = await styleRows(page);
  ok(`${engine}: the style menu lacks the removed styles`, !rows.some((r) => ['footnote', 'toc', 'titlepage', 'tnpage', 'sympage', 'table-spatial', 'table-listed'].includes(r.value)), rows.map((r) => r.value));
  ok(`${engine}: it still lists Body Text, the headings, lists, Box and Computer Code`, ['p', 'h1', 'bullet', 'sidebar', 'code', 'quote'].every((v) => rows.some((r) => r.value === v)), rows.map((r) => r.value));
  ok(`${engine}: the Box row is called Box (Sidebar Box is gone)`, rows.find((r) => r.value === 'sidebar')?.text.startsWith('Box') && !rows.some((r) => /Sidebar Box/.test(r.text)), rows.find((r) => r.value === 'sidebar'));
  ok(`${engine}: the menu ends with Blocked paragraph 1-1 and Directions 5-5`, rows.slice(-2).map((r) => r.action).join() === 'blocked,directions' && /Blocked paragraph.*1-1/.test(rows.at(-2).text) && /Directions.*5-5/.test(rows.at(-1).text), rows.slice(-2));
  ok(`${engine}: they are not ticked and not greyed on a Body Text paragraph`, rows.slice(-2).every((r) => r.sel === 'false' && r.dis === null), rows.slice(-2));
  await page.click('#styleDropdown [data-action=blocked]'); await wait(page, 400);
  ok(`${engine}: choosing Blocked paragraph closes the menu, blocks the paragraph and leaves the keyboard in the text`, !(await page.evaluate(() => !document.getElementById('styleDropdown').hidden)) && (await models(page)).some((b) => b.blocked) && (await page.evaluate(() => document.getElementById('editor').contains(document.activeElement))));
  await openStyle(page);
  ok(`${engine}: and the row is now ticked`, (await styleRows(page)).find((r) => r.action === 'blocked').sel === 'true');
  await page.click('#styleDropdown [data-action=blocked]'); await wait(page, 400);
  ok(`${engine}: chosen again, it comes off`, !(await models(page)).some((b) => b.blocked));
  await page.click('#styleDropdown', { trial: true }).catch(() => {});
  await openStyle(page);
  await page.click('#styleDropdown [data-action=directions]'); await wait(page, 400);
  ok(`${engine}: Directions marks the paragraph (5-5)`, (await models(page)).some((b) => b.directions));
  await openStyle(page); await page.click('#styleDropdown [data-action=directions]'); await wait(page, 400);
  // on a heading the two rows are greyed
  await caretIn(page, 'Dedication'); await openStyle(page);
  ok(`${engine}: on a heading the Margins rows are greyed (aria-disabled) and do nothing`, (await styleRows(page)).slice(-2).every((r) => r.dis === 'true'));
  await page.click('#styleDropdown [data-action=blocked]', { force: true }); await wait(page, 300);
  ok(`${engine}: choosing a greyed one changes nothing`, !(await models(page)).some((b) => b.blocked));
  // keyboard
  await caretIn(page, 'Robins'); await page.focus('#btnStyleMenu'); await page.keyboard.press('ArrowDown'); await wait(page);
  ok(`${engine}: keyboard: Down on the style button opens the menu on the current style`, (await page.evaluate(() => !document.getElementById('styleDropdown').hidden)) && (await focusId(page)) === 'p', await focusId(page));
  await page.keyboard.press('End'); await wait(page, 100);
  ok(`${engine}: End goes to Directions (the last row)`, (await focusId(page)) === 'directions', await focusId(page));
  await page.keyboard.press('ArrowUp'); await wait(page, 100);
  ok(`${engine}: Up goes to Blocked paragraph`, (await focusId(page)) === 'blocked', await focusId(page));
  await page.keyboard.press('Enter'); await wait(page, 400);
  ok(`${engine}: Enter on it blocks the paragraph and closes the menu`, (await models(page)).some((b) => b.blocked) && !(await page.evaluate(() => !document.getElementById('styleDropdown').hidden)));
  await page.focus('#btnStyleMenu'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('End'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter'); await wait(page, 400);
  await page.focus('#btnStyleMenu'); await page.keyboard.press('ArrowDown'); await wait(page, 100); await page.keyboard.press('Escape'); await wait(page, 100);
  ok(`${engine}: Escape closes the style menu and returns to its button`, (await focusId(page)) === 'btnStyleMenu', await focusId(page));

  // ---- 4. Box from the style menu ----
  await selectFromTo(page, 'For my mother', 'sky is blue');
  await openStyle(page); await page.click('#styleDropdown [data-value=sidebar]'); await wait(page, 500);
  ok(`${engine}: Box in the style menu puts the selected paragraphs in a box`, (await models(page)).some((b) => b.type === 'box'), (await models(page)).map((b) => b.type));
  await page.evaluate(() => window.unboxAtCaret && window.unboxAtCaret());
  await ctx.close();

  // ---- 5. the gear and Ctrl/Cmd+Alt+B ----
  ({ ctx, page } = await open({ tools: true }));
  ok(`${engine}: the gear button is beside the style menu, named Braille layout, with its shortcut`, await page.evaluate(() => { const g = document.getElementById('btnBrailleFmt'), s = document.getElementById('btnStyleMenu'); const gb = g.getBoundingClientRect(), sb = s.getBoundingClientRect(); return g.getClientRects().length > 0 && gb.left >= sb.right - 2 && gb.left - sb.right < 60 && /Braille/.test(g.getAttribute('aria-label')) && /Alt\+B/i.test(g.getAttribute('aria-keyshortcuts')) && g.getAttribute('aria-haspopup') === 'dialog'; }));
  await caretIn(page, 'Robins');
  await page.click('#btnBrailleFmt'); await wait(page, 400);
  const dlg = () => page.evaluate(() => ({ open: document.getElementById('brailleFmtDialog').open, fieldsets: [...document.querySelectorAll('#brailleFmtGroups fieldset')].filter((f) => !f.hidden && f.getClientRects().length).map((f) => f.id), helps: [...document.querySelectorAll('#brailleFmtDialog .fmt-help')].filter((e) => e.getClientRects().length && e.textContent.trim()).map((e) => e.id || e.textContent.slice(0, 40)), front: !document.getElementById('fmtFrontMatterRow').hidden, hintEl: !!document.getElementById('brailleFmtHint') }));
  let d = await dlg();
  ok(`${engine}: the gear opens the dialog with only the paragraph's options`, d.open && d.fieldsets.length >= 1 && d.fieldsets.length <= 6 && !d.fieldsets.some((f) => /List|Table|Box|Pagenum/i.test(f)), d);
  ok(`${engine}: F12-4: no grey help line under any control, and the explanation is a tooltip`, d.helps.length === 0 && !d.hintEl && (await page.evaluate(() => [...document.querySelectorAll('#brailleFmtGroups fieldset:not([hidden]) :is(input, select, textarea)')].filter((e) => e.getClientRects().length).every((e) => (e.title || e.labels?.[0]?.title || '').length > 3))), d);
  ok(`${engine}: BANA: the dialog offers Print front matter (p-pages)`, d.front);
  await page.keyboard.press('Escape'); await wait(page, 300);
  ok(`${engine}: Escape closes it and the focus returns to the gear`, (await focusId(page)) === 'btnBrailleFmt', await focusId(page));
  await caretIn(page, 'first item');
  await page.keyboard.press(`${(await page.evaluate(() => /Mac|iPod|iPhone|iPad/.test(navigator.platform))) ? 'Meta' : 'Control'}+Alt+b`); await wait(page, 400);
  d = await dlg();
  ok(`${engine}: Ctrl/Cmd+Alt+B opens it, for a list showing the list's options (a different block kind, different fields)`, d.open && d.fieldsets.some((f) => /list/i.test(f)), d);
  await page.keyboard.press('Escape'); await wait(page, 300);
  await page.focus('#btnBrailleFmt'); await page.keyboard.press('Enter'); await wait(page, 400);
  ok(`${engine}: Enter on the gear opens it`, (await dlg()).open);
  await page.keyboard.press('Escape'); await wait(page, 300);

  // ---- 6. Print front matter: tick, "p" mark, BRF ----
  await selectFromTo(page, 'Dedication', 'sky is blue');
  const before = await brf(page);
  await page.click('#btnBrailleFmt'); await wait(page, 400);
  ok(`${engine}: the tick is unticked at first`, await page.evaluate(() => !document.getElementById('fmtFrontMatter').checked));
  await page.check('#fmtFrontMatter'); await page.click('#brailleFmtApply'); await wait(page, 900);
  const mk = await page.evaluate(() => [...document.querySelectorAll('#editor [data-bana-fmt~="frontMatter"]')].map((e) => ({ tag: e.tagName, content: getComputedStyle(e, '::before').content })));
  ok(`${engine}: BANA: the front-matter blocks show a quiet "p" in the margin`, mk.length >= 2 && mk.every((m) => /^"p"/.test(m.content)), mk);
  const after = await brf(page);
  ok(`${engine}: the braille now has p-pages (a page numbered p...)`, after !== before && /P#[A-J]/.test(after), after.slice(0, 200));
  await selectFromTo(page, 'Dedication', 'sky is blue');
  await page.click('#btnBrailleFmt'); await wait(page, 400);
  ok(`${engine}: reopened, the tick shows it is on`, await page.evaluate(() => document.getElementById('fmtFrontMatter').checked));
  await page.keyboard.press('Escape'); await wait(page, 300);
  const rt = await roundTrip(page);
  ok(`${engine}: a save and reopen keeps the front matter (same braille)`, rt.same, [rt.before.slice(0, 80), rt.after.slice(0, 80)]);
  await selectFromTo(page, 'Dedication', 'sky is blue');
  await page.click('#btnBrailleFmt'); await wait(page, 400);
  await page.uncheck('#fmtFrontMatter'); await page.click('#brailleFmtApply'); await wait(page, 900);
  ok(`${engine}: unticked, it comes off: the original braille and no "p" mark`, (await brf(page)) === before && (await page.evaluate(() => document.querySelectorAll('#editor [data-bana-fmt~="frontMatter"]').length)) === 0);
  await ctx.close();

  // UKAAF: no tick
  ({ ctx, page } = await open({ tools: true, mode: 'ukaaf' }));
  await caretIn(page, 'Robins');
  await page.click('#btnBrailleFmt'); await wait(page, 400);
  d = await dlg();
  ok(`${engine}: UKAAF: the dialog opens but has no Print front matter tick (B004 7 has no p-pages)`, d.open && !d.front, d);
  await page.keyboard.press('Escape');
  await ctx.close();

  // ---- 7. Insert > Footnote ----
  ({ ctx, page } = await open({ tools: false }, 'light', DOC_IMPORTED.slice(0, 2)));
  await caretIn(page, 'sunset');
  const brfBefore = await brf(page);
  await page.click('#btnInsertMenu'); await page.click('#btnInsertFootnote'); await wait(page, 600);
  ok(`${engine}: Insert > Footnote puts a second note mark in the text (the new note paragraph is in the editor, empty until typed in)`, (await page.evaluate(() => document.querySelectorAll('#editor .ed-noteref').length)) === 2 && (await page.evaluate(() => document.querySelectorAll('#editor p.bana-style-footnote').length)) === 1);
  ok(`${engine}: the new note is open for typing (the caret is in the footnote paragraph, the style button says Footnote)`, (await styleLabel(page)).includes('Footnote') && (await page.evaluate(() => document.getElementById('editor').contains(document.activeElement))), await styleLabel(page));
  await page.keyboard.type('A fresh note.'); await wait(page, 600);
  const m = await models(page);
  const fn = m.find((b) => b.type === 'footnote');
  ok(`${engine}: what is typed is the note's text, tied to the mark's id`, fn && /A fresh note\./.test(fn.text || '') && fn.id && JSON.stringify(m).includes(`"idref":"${fn.id}"`), fn);
  const b2 = await brf(page);
  ok(`${engine}: it is in the braille`, b2 !== brfBefore && b2.replace(/\s+/g, '').length > brfBefore.replace(/\s+/g, '').length + 8, [b2.length, brfBefore.length]);
  const rt2 = await roundTrip(page);
  ok(`${engine}: a save writes the note and its reference and reopens the same`, rt2.same && /<noteref/.test(rt2.xml) && /<note\b/.test(rt2.xml), rt2.xml.match(/<noteref[^>]*>|<note\b[^>]*>/g));
  await page.evaluate(() => document.execCommand('undo'));
  await ctx.close();

  // ---- 8. Insert > Title page and Transcriber's notes page ----
  ({ ctx, page } = await open({ tools: true }));
  await caretIn(page, 'Robins');
  await page.click('#btnInsertMenu'); await page.click('#btnInsertTitlePage'); await wait(page, 800);
  ok(`${engine}: Insert > Title page adds the Title Page at the start of the book`, (await models(page))[0]?.type === 'titlepage', (await models(page)).map((b) => b.type));
  await page.evaluate(() => { const d = document.getElementById('titlepageDetailsDialog'); if (d?.open) d.close(); });
  await caretIn(page, 'Robins');
  await page.click('#btnInsertMenu'); await page.click('#btnInsertTnPage'); await wait(page, 800);
  ok(`${engine}: Insert > Transcriber's notes page adds that page`, (await page.evaluate(() => document.querySelectorAll('#editor .emboss-tnpage-card').length)) === 1);
  await page.evaluate(() => { for (const id of ['tnSuggestDialog', 'titlepageDetailsDialog']) { const d = document.getElementById(id); if (d?.open) d.close(); } });
  await ctx.close();

  // ---- 9. imported blocks keep their style, and can be changed away ----
  ({ ctx, page } = await open({ tools: true }, 'light', DOC_IMPORTED));
  const brfImp = await brf(page);
  await caretIn(page, 'A note about robins');
  ok(`${engine}: the caret in an imported footnote: the style button names Footnote`, (await styleLabel(page)).includes('Footnote'), await styleLabel(page));
  await openStyle(page);
  rows = await styleRows(page);
  ok(`${engine}: the menu lists Footnote (selected) while the caret is in that block`, rows.find((r) => r.value === 'footnote')?.sel === 'true', rows.map((r) => r.value));
  await page.keyboard.press('Escape');
  await caretIn(page, 'Chapter Two');
  ok(`${engine}: the caret in an imported contents entry: the style button names TOC Entry`, /TOC/.test(await styleLabel(page)), await styleLabel(page));
  const rtI = await roundTrip(page);
  ok(`${engine}: a save and reopen of imported footnote and contents blocks gives the same braille`, rtI.same && rtI.before === brfImp, [rtI.before.slice(0, 60), rtI.after.slice(0, 60)]);
  await caretIn(page, 'A note about robins');
  await openStyle(page); await page.click('#styleDropdown [data-value=p]'); await wait(page, 500);
  ok(`${engine}: the imported footnote can be changed to Body Text`, !(await models(page)).some((b) => b.type === 'footnote') && (await styleLabel(page)).includes('Body'), await styleLabel(page));
  await ctx.close();

  // ---- 10. axe ----
  for (const scheme of ['light', 'dark']) {
    ({ ctx, page } = await open({ tools: true }, scheme));
    await caretIn(page, 'Robins');
    await openStyle(page);
    let v = await axeOn(page, '#styleDropdown');
    ok(`${engine}: axe: nothing to fix in the open style menu (${scheme})`, v.length === 0, v);
    await page.keyboard.press('Escape');
    await page.click('#btnInsertMenu'); await wait(page, 200);
    v = await axeOn(page, '#insertDropdown');
    ok(`${engine}: axe: nothing to fix in the open Insert menu (${scheme})`, v.length === 0, v);
    await page.keyboard.press('Escape');
    await page.click('#btnBrailleFmt'); await wait(page, 400);
    v = await axeOn(page, '#brailleFmtDialog');
    ok(`${engine}: axe: nothing to fix in the Braille formatting dialog (${scheme})`, v.length === 0, v);
    await page.keyboard.press('Escape');
    ok(`${engine}: no page error (${scheme})`, page.errors.length === 0, page.errors);
    await ctx.close();
  }
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Insert and style menus [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
