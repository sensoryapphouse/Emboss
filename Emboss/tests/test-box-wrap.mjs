// F12-12 (Paul, 10 Dec 2026) CHANGED this file: Insert > Box is gone; "Box" in the paragraph-style menu (the old Sidebar Box style) does what Insert > Box did.
// WL1 (Willow's transcriber comments, via Greg, 4 Dec 2026): "Can't figure out how to apply a box to a set of blocks."
// With blocks selected, Box (the style menu, Insert, /sidebar) puts those blocks in a box — the reverse of Remove box —
// instead of inserting a new empty box (words selected in one paragraph box that paragraph). With no selection it still
// inserts a new box. The Title Page, Transcriber's Notes
// page and Special Symbols page cannot go in a box. One undo step; the same braille after a save and reopen.
// Chrome by default (EMBOSS_ENGINE=webkit|firefox for another). Usage: node Emboss/tests/test-box-wrap.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const DOC = [
  { type: 'para', text: 'Alpha paragraph.' },
  { type: 'heading', level: 2, text: 'Beta heading' },
  { type: 'para', text: 'Gamma paragraph.' },
  { type: 'para', text: 'Delta paragraph.' },
];
const engine = LABELS[ENGINE];
const browser = await launchBrowser({}, ENGINE);
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', transcriberTools: true })); } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const load = (blocks) => page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, blocks);
// Select as a user does: click at `fromText` offset fo, shift-click at `toText` offset to (-1 = its end). A selection set
// from script is not always taken up by the editor (it waits for the browser's selectionchange); a click always is.
const pointAt = (text, off) => page.evaluate(([t, o]) => {
  const ed = document.getElementById('editor');
  const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes(t)) break;
  const at = o === -1 ? n.data.length : o;
  const r = document.createRange(); r.setStart(n, at); r.setEnd(n, at);
  const box = r.getClientRects()[0] || r.getBoundingClientRect();
  return { x: box.left + 0.5, y: box.top + box.height / 2 };
}, [text, off]);
const select = async (fromText, fo, toText, to) => {
  const p = await pointAt(fromText, fo);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(150);   // F12-12: the second point is found after the first click (the layout can move when the caret enters a box), which made one run in three flaky
  const q = await pointAt(toText, to);
  if (fromText !== toText || fo !== to) { await page.keyboard.down('Shift'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Shift'); }
  await page.waitForTimeout(250);
};
const shape = () => page.evaluate(async () => {
  await window.render();
  const top = (window.lastModel?.blocks || []).map((b) => (b.type === 'box' || b.type === 'sidebar') ? { box: (b.blocks || []).map((c) => c.text || c.type), title: b.title || '' } : (b.text || b.type));
  return { top, brf: window.lastBrf };
});
const viaStyleMenu = () => page.evaluate(() => window.applyBlockStyle ? window.applyBlockStyle('sidebar') : (document.getElementById('blockStyle').value = 'sidebar', document.getElementById('blockStyle').dispatchEvent(new Event('change', { bubbles: true }))));
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.insertSidebar === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1200);

  // 1. Two blocks selected (middle of the heading to the middle of Gamma), Box (style menu)
  await load(DOC);
  await select('Beta heading', 2, 'Gamma paragraph.', 3);
  await page.click('#btnStyleMenu'); await page.click('#styleDropdown [data-value=sidebar]'); await page.waitForTimeout(400);
  let s = await shape();
  const boxed = s.top.find((x) => x && x.box);
  ok(`${engine}: Box (style menu) with two blocks selected puts exactly those two in a box`, JSON.stringify(s.top) === JSON.stringify(['Alpha paragraph.', { box: ['Beta heading', 'Gamma paragraph.'], title: 'Beta heading' }, 'Delta paragraph.']), s.top);
  ok(`${engine}: the box's title is its first heading`, boxed && boxed.title === 'Beta heading', boxed);
  const lines = (s.brf || '').split(/\r?\n/);
  ok(`${engine}: the braille has box lines round them`, lines.some((l) => /^7{6,}/.test(l.trim())) && lines.some((l) => /^G{6,}/.test(l.trim())), lines.slice(0, 12));
  // the same braille after a save and reopen
  const saved = await page.evaluate(async () => { await window.render(); const brf = window.lastBrf; const xml = window.exportCurrentDocumentXml(); window.markDocumentClean(); await window.importFile(new File([xml], 'saved.xml')); await window.render(); return { brf, back: window.lastBrf }; });
  const body = (t) => t.split(/\r?\n/).filter((l) => l.trim()).slice(1).join('\n');
  ok(`${engine}: the same braille after a save and reopen`, body(saved.brf) === body(saved.back), { a: body(saved.brf).slice(0, 300), b: body(saved.back).slice(0, 300) });
  // one undo puts it back
  await load(DOC);
  await select('Beta heading', 2, 'Gamma paragraph.', 3);
  await page.click('#btnStyleMenu'); await page.click('#styleDropdown [data-value=sidebar]'); await page.waitForTimeout(400);
  await page.click('#editor'); await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await page.waitForTimeout(500);
  s = await shape();
  ok(`${engine}: one undo takes the box away again`, JSON.stringify(s.top) === JSON.stringify(DOC.map((b) => b.text)), s.top);

  // 2. A selection that only reaches the start of the next block (a triple-click) does not take that block
  await load(DOC);
  await select('Gamma paragraph.', 0, 'Delta paragraph.', 0);
  await viaStyleMenu(); await page.waitForTimeout(400);
  s = await shape();
  ok(`${engine}: the style menu's Box; a selection ending at the start of the next block boxes only the block before it`, JSON.stringify(s.top) === JSON.stringify(['Alpha paragraph.', 'Beta heading', { box: ['Gamma paragraph.'], title: '' }, 'Delta paragraph.']), s.top);

  // 3. No selection: a new box, as before — but beside the caret's paragraph, never splitting it (it used to split at the caret)
  await load(DOC);
  await select('Alpha paragraph.', 3, 'Alpha paragraph.', 3);
  await page.click('#btnStyleMenu'); await page.click('#styleDropdown [data-value=sidebar]'); await page.waitForTimeout(400);
  s = await shape();
  ok(`${engine}: no selection, caret mid-paragraph — a new box with a title and a placeholder goes after that paragraph, not splitting it`, JSON.stringify(s.top) === JSON.stringify(['Alpha paragraph.', { box: ['Sidebar Title', 'Sidebar content paragraph.'], title: 'Sidebar Title' }, 'Beta heading', 'Gamma paragraph.', 'Delta paragraph.']), s.top);
  await load(DOC);
  await select('Gamma paragraph.', 0, 'Gamma paragraph.', 0);
  await page.click('#btnStyleMenu'); await page.click('#styleDropdown [data-value=sidebar]'); await page.waitForTimeout(400);
  s = await shape();
  ok(`${engine}: no selection, caret at the start of a paragraph — the new box goes before it`, JSON.stringify(s.top) === JSON.stringify(['Alpha paragraph.', 'Beta heading', { box: ['Sidebar Title', 'Sidebar content paragraph.'], title: 'Sidebar Title' }, 'Gamma paragraph.', 'Delta paragraph.']), s.top);

  // 4. Words selected within one paragraph: that paragraph goes in the box, whole
  await load(DOC);
  await select('Gamma paragraph.', 1, 'Gamma paragraph.', 5);
  await page.click('#btnStyleMenu'); await page.click('#styleDropdown [data-value=sidebar]'); await page.waitForTimeout(400);
  s = await shape();
  ok(`${engine}: a few words selected in one paragraph box that paragraph, whole (it used to be split round a new box)`, JSON.stringify(s.top) === JSON.stringify(['Alpha paragraph.', 'Beta heading', { box: ['Gamma paragraph.'], title: '' }, 'Delta paragraph.']), s.top);

  // 5. Inside a box: two of its blocks go in a box of their own (boxes nest)
  await load([{ type: 'para', text: 'Before.' }, { type: 'box', title: '', blocks: [{ type: 'para', text: 'One inside.' }, { type: 'para', text: 'Two inside.' }, { type: 'para', text: 'Three inside.' }] }, { type: 'para', text: 'After.' }]);
  await select('Two inside.', 1, 'Three inside.', 2);
  await page.click('#btnStyleMenu'); await page.click('#styleDropdown [data-value=sidebar]'); await page.waitForTimeout(400);
  const nested = await page.evaluate(() => {
    const kids = (n) => n.getChildren ? n.getChildren() : [];
    let out = null;
    window.__lexEditor?.getEditorState?.().read?.(() => {});
    const asides = [...document.querySelectorAll('#editor aside.emboss-sidebar-card')];
    return { boxes: asides.length, innerText: asides.map((a) => a.textContent.replace(/\s+/g, ' ').trim()) };
  });
  ok(`${engine}: two blocks inside a box go into a box inside it`, nested.boxes === 2 && nested.innerText.some((t) => t === 'Two inside.Three inside.' || t === 'Two inside. Three inside.'), nested);

  // 6. The Title Page cannot go in a box: nothing changes, and Emboss says why
  await load(DOC);
  await page.evaluate(() => window.insertTitlePage && window.insertTitlePage());
  await page.waitForTimeout(800); await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  const before = (await shape()).top;
  // Select all as a user does (click in the text, Ctrl/Cmd+A): a range set from script was not always taken up by the editor
  // after Lexical 0.54 (F12-11), which then made a new empty box at the caret instead.
  { const p = await pointAt('Alpha paragraph.', 2); await page.mouse.click(p.x, p.y); }
  await page.keyboard.press('ControlOrMeta+a');
  await page.waitForTimeout(250);
  await page.click('#btnStyleMenu'); await page.click('#styleDropdown [data-value=sidebar]'); await page.waitForTimeout(400);
  const after = (await shape()).top;
  const said = await page.evaluate(() => [...document.querySelectorAll('[aria-live]')].map((e) => e.textContent).join(' | '));
  ok(`${engine}: everything selected with a Title Page — nothing is boxed`, JSON.stringify(before) === JSON.stringify(after), { before, after });
  ok(`${engine}: and Emboss says a box cannot hold the Title Page`, /cannot hold the Title Page/.test(said), said.slice(0, 300));
} finally {
  await browser.close();
}
console.log(`\n=== Box round selected blocks [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
