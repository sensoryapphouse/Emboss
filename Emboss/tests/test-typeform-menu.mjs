// F12-9 (Paul's decision, 10 Dec 2026): the editor's typeform buttons are Bold, Italic, a small arrow after Italic that opens a "more formatting" menu, and G1.
// The menu holds Underline, Script, Strikethrough, Superscript and Subscript and - with Transcriber tools on only, after a divider - the Third, Fourth and Fifth
// typeform (moved from the Layout menu). Each item shows a tick when it is on at the caret / selection and its keyboard shortcut. Superscript and Subscript are new:
// Lexical's own 'superscript' / 'subscript' text formats, Ctrl/Cmd+. and Ctrl/Cmd+, ; they are brailled with the UEB level indicators (RUEB 3.24: superscript
// dots 56-35 = ";9", subscript dots 56-26 = ";5" in BRF ASCII, a grade 1 indicator first where needed), shown raised / lowered in the print pane, and saved as <sup> / <sub>.
// Checks: the toolbar's order and the loose buttons gone; the menu's items with and without Transcriber tools; the ticks following the selection; every item applying its
// format; the two shortcuts (and that one turns the other off); the braille of the result; the keyboard (open with Enter, Down or Up; arrows, Home, End; Escape returns the
// focus to the arrow; Tab closes; one menu open at a time); save and reopen keeping <sup> / <sub>; axe-core (tests/vendor/axe-core) on the open menu, light and dark.
// Chrome by default (EMBOSS_ENGINE=webkit|firefox). Usage: node Emboss/tests/test-typeform-menu.mjs [port]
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
const DOC = [{ type: 'para', text: 'The area is 6 m2 and some water.' }];
const browser = await launchBrowser({}, ENGINE);

async function open(tools, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, colorScheme: scheme });
  await ctx.addInitScript((t) => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', uiLanguage: 'en', transcriberTools: t })); } catch {} }, tools);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
  return { ctx, page };
}
const pointAt = (page, t, o) => page.evaluate(([t, o]) => {
  const w = document.createTreeWalker(document.getElementById('editor'), NodeFilter.SHOW_TEXT); let n, at = -1;
  while ((n = w.nextNode())) { at = n.data.indexOf(t); if (at >= 0) break; }
  const r = document.createRange(); const off = at + (o === -1 ? t.length : o); r.setStart(n, off); r.setEnd(n, off);
  const b = r.getClientRects()[0] || r.getBoundingClientRect(); return { x: b.left + 0.5, y: b.top + b.height / 2 };
}, [t, o]);
const select = async (page, t) => { const p = await pointAt(page, t, 0), q = await pointAt(page, t, -1); await page.mouse.click(p.x, p.y); await page.keyboard.down('Shift'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Shift'); await page.waitForTimeout(250); };
const wait = (page, ms = 200) => page.waitForTimeout(ms);
const shown = (page, id) => page.evaluate((id) => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }, id);
const checked = (page, id) => page.evaluate((id) => document.getElementById(id)?.getAttribute('aria-checked'), id);
const focusId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
const menuOpen = (page) => page.evaluate(() => !document.getElementById('typeformDropdown').hidden);
const model = (page) => page.evaluate(async () => { await window.render(); const b = window.lastModel?.blocks?.[0]; return { text: b?.segments ? b.segments.map((s) => s.text).join('') : b?.text, brf: (window.lastBrf || '').split(/\r?\n/).filter((l) => l.trim()).join(' ') }; });
const pageHas = (page, sel) => page.evaluate((sel) => !!document.querySelector(sel), sel);
const SUP = '', SUB = '', END = '';

try {
  // ---- 1. Transcriber tools off ----
  let { ctx, page } = await open(false);
  const MOD = (await page.evaluate(() => /Mac|iPod|iPhone|iPad/.test(navigator.platform))) ? 'Meta' : 'Control';   // the editor's own test of the modifier key
  // Strikethrough, Script and G1 stay Transcriber tools (format/field-registry.mjs TRANSCRIBER_BUTTONS, Paul 26 Sep and 4 Dec): hidden with the setting off, as before F12-9.
  const order = await page.evaluate(() => ['btnBold', 'btnItalic', 'btnTypeformMenu'].map((id) => { const e = document.getElementById(id); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().left) : null; }));
  ok(`${engine}: the toolbar shows Bold, Italic and the more-formatting arrow, in that order (G1 is a Transcriber tool)`, order.every((x, i) => x !== null && (i === 0 || x > order[i - 1])), order);
  ok(`${engine}: Underline, Script, Strikethrough, Superscript and Subscript are not loose buttons (hidden until the menu opens)`, !(await Promise.all(['btnUnderline', 'btnScript', 'btnStrike', 'btnSuperscript', 'btnSubscript'].map((id) => shown(page, id)))).some(Boolean));
  const btn = await page.evaluate(() => { const b = document.getElementById('btnTypeformMenu'); return { haspopup: b.getAttribute('aria-haspopup'), expanded: b.getAttribute('aria-expanded'), name: b.getAttribute('aria-label') }; });
  ok(`${engine}: the arrow is a menu button with a name`, btn.haspopup === 'menu' && btn.expanded === 'false' && btn.name === 'More formatting', btn);

  await select(page, 'area');
  await page.click('#btnTypeformMenu'); await wait(page);
  const items = await page.evaluate(() => [...document.querySelectorAll('#typeformDropdown [role^=menuitem]')].filter((i) => i.getClientRects().length).map((i) => ({ id: i.id, role: i.getAttribute('role'), text: i.innerText.replace(/\s+/g, ' ').trim(), keys: i.getAttribute('aria-keyshortcuts') })));
  ok(`${engine}: the menu lists Underline, Superscript and Subscript (Script and Strikethrough are Transcriber tools; no typeforms without them)`, items.map((i) => i.id).join() === 'btnUnderline,btnSuperscript,btnSubscript' && items.every((i) => i.role === 'menuitemcheckbox'), items);
  ok(`${engine}: each item shows its shortcut`, /Ctrl\/⌘\+U$/.test(items[0].text) && /\+\.$/.test(items[1].text) && /\+,$/.test(items[2].text) && items.every((i) => i.keys), items);
  ok(`${engine}: the divider is hidden without Transcriber tools`, !(await shown(page, 'typeformTtfDivider')) && !(await shown(page, 'btnTtf3')));
  ok(`${engine}: a mouse click opens the menu and leaves the focus in the text`, (await menuOpen(page)) && (await page.evaluate(() => document.getElementById('btnTypeformMenu').getAttribute('aria-expanded'))) === 'true' && (await page.evaluate(() => !!document.activeElement.closest('#editor'))), await focusId(page));
  await page.keyboard.press('Escape'); await wait(page);
  ok(`${engine}: Escape closes it`, !(await menuOpen(page)));

  // ---- 2. every item applies its format, ticks follow the selection ----
  await select(page, 'area');
  for (const [id, sel, what] of [['btnUnderline', '#editor u, #editor .ed-u', 'underline']]) {
    await page.click('#btnTypeformMenu'); await wait(page);
    await page.click(`#${id}`); await wait(page, 300);
    ok(`${engine}: ${what}: the item marks the selected word`, await pageHas(page, sel));
    await page.click('#btnTypeformMenu'); await wait(page);
    ok(`${engine}: ${what}: its tick is on while the word is selected`, (await checked(page, id)) === 'true');
    await page.keyboard.press('Escape'); await wait(page, 100);
    await select(page, 'area');
    await page.click('#btnTypeformMenu'); await wait(page);
    await page.click(`#${id}`); await wait(page, 300);
    ok(`${engine}: ${what}: choosing it again takes it off`, !(await pageHas(page, sel)));
  }
  await select(page, 'water');
  await page.click('#btnTypeformMenu'); await wait(page);
  ok(`${engine}: the ticks are off for a word that has none of the formats`, (await Promise.all(['btnUnderline', 'btnSuperscript', 'btnSubscript'].map((id) => checked(page, id)))).every((v) => v === 'false'));
  await page.keyboard.press('Escape'); await wait(page, 100);

  // ---- 3. superscript and subscript: the items, the shortcuts, the braille ----
  await select(page, 'water');
  await page.click('#btnTypeformMenu'); await wait(page);
  await page.click('#btnSuperscript'); await wait(page, 400);
  ok(`${engine}: Superscript: the word is raised in the print pane (<sup>)`, await page.evaluate(() => document.querySelector('#editor sup')?.textContent === 'water'));
  let m = await model(page);
  ok(`${engine}: Superscript: the model carries the level markers and the braille the superscript indicator (;9, RUEB 3.24)`, m.text.includes(`${SUP}water${END}`) && m.brf.includes(';;9<WATER>'), m);   // a run of more than one symbol: ;; word indicator, level sign, grouping signs (RUEB 3.24.2, 11.4.3)
  await select(page, 'water');
  await page.click('#btnTypeformMenu'); await wait(page);
  ok(`${engine}: Superscript: the tick is on, Subscript's is off`, (await checked(page, 'btnSuperscript')) === 'true' && (await checked(page, 'btnSubscript')) === 'false');
  await page.click('#btnSubscript'); await wait(page, 400);
  ok(`${engine}: Subscript turns Superscript off (Lexical keeps the two apart)`, await page.evaluate(() => !document.querySelector('#editor sup') && document.querySelector('#editor sub')?.textContent === 'water'));
  await select(page, 'water');
  await page.keyboard.press(`${MOD}+Period`); await wait(page, 400);
  ok(`${engine}: Ctrl+. is Superscript`, await page.evaluate(() => document.querySelector('#editor sup')?.textContent === 'water' && !document.querySelector('#editor sub')));
  await select(page, 'water');
  await page.keyboard.press(`${MOD}+Period`); await wait(page, 400);
  ok(`${engine}: Ctrl+. again takes it off`, await page.evaluate(() => !document.querySelector('#editor sup')));
  await select(page, 'water');
  await page.keyboard.press(`${MOD}+Comma`); await wait(page, 400);
  ok(`${engine}: Ctrl+, is Subscript`, await page.evaluate(() => document.querySelector('#editor sub')?.textContent === 'water'));
  await select(page, 'water');
  await page.keyboard.press(`${MOD}+Comma`); await wait(page, 300);
  // the worked example: "6 m" and a superscript 2 (RUEB 3.24.1: #F M;9#B), H and a subscript 2 and O
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, [{ type: 'para', text: 'The area is 6 m2.' }]);
  await select(page, '2');
  await page.keyboard.press(`${MOD}+Period`); await wait(page, 500);
  m = await model(page);
  ok(`${engine}: "6 m" with a superscript 2 brailles as #F M;9#B (RUEB 3.24.1)`, m.text === `The area is 6 m${SUP}2${END}.` && m.brf.includes('#F M;9#B'), m);
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, [{ type: 'para', text: 'H2O' }]);
  await select(page, '2');
  await page.keyboard.press(`${MOD}+Comma`); await wait(page, 500);
  m = await model(page);
  ok(`${engine}: H, a subscript 2, O brailles as ,H;5#B,O (RUEB 3.24.1)`, m.text === `H${SUB}2${END}O` && m.brf.includes(',H;5#B,O'), m);

  // ---- 4. save and reopen ----
  const back = await page.evaluate(async () => {
    await window.render(); const brf = window.lastBrf; const xml = window.exportCurrentDocumentXml(); window.markDocumentClean();
    await window.importFile(new File([xml], 'saved.xml')); await window.render();
    return { xml, brf, back: window.lastBrf, sub: document.querySelector('#editor sub')?.textContent || null };
  });
  const body = (t) => t.split(/\r?\n/).filter((l) => l.trim()).slice(1).join('\n');
  ok(`${engine}: a save writes <sub>, never the private markers`, /H<sub>2<\/sub>O/.test(back.xml) && !/[-]/.test(back.xml), back.xml.slice(-400));
  ok(`${engine}: reopening shows the subscript again and brailles the same`, back.sub === '2' && body(back.brf) === body(back.back), { sub: back.sub });

  // ---- 5. keyboard ----
  await wait(page, 1200);   // WebKit: let the reopened document finish rendering before the keyboard steps (it gives the focus back to the text once)
  await select(page, 'H');
  await page.focus('#btnTypeformMenu'); await page.keyboard.press('Enter'); await wait(page);
  ok(`${engine}: Enter on the arrow opens the menu with the first item focused`, (await menuOpen(page)) && (await focusId(page)) === 'btnUnderline', await focusId(page));
  await page.keyboard.press('ArrowDown');
  ok(`${engine}: ArrowDown moves to the next item (a hidden Transcriber item is skipped)`, (await focusId(page)) === 'btnSuperscript', await focusId(page));
  await page.keyboard.press('End');
  ok(`${engine}: End goes to the last item (no Transcriber items shown)`, (await focusId(page)) === 'btnSubscript', await focusId(page));
  await page.keyboard.press('ArrowDown');
  ok(`${engine}: ArrowDown on the last item wraps to the first`, (await focusId(page)) === 'btnUnderline', await focusId(page));
  await page.keyboard.press('ArrowUp');
  ok(`${engine}: ArrowUp on the first item wraps to the last`, (await focusId(page)) === 'btnSubscript', await focusId(page));
  await page.keyboard.press('Home');
  ok(`${engine}: Home goes to the first item`, (await focusId(page)) === 'btnUnderline', await focusId(page));
  await page.keyboard.press('Escape'); await wait(page);
  ok(`${engine}: Escape closes the menu and returns the focus to the arrow`, !(await menuOpen(page)) && (await focusId(page)) === 'btnTypeformMenu', await focusId(page));
  await page.keyboard.press('ArrowDown'); await wait(page);
  ok(`${engine}: ArrowDown on the arrow opens the menu`, (await menuOpen(page)) && (await focusId(page)) === 'btnUnderline', await focusId(page));
  await page.keyboard.press('ArrowRight'); await wait(page, 100);
  ok(`${engine}: Right arrow inside the menu does not walk the toolbar away`, (await menuOpen(page)) && (await focusId(page)) === 'btnUnderline', [await menuOpen(page), await focusId(page)]);
  await page.keyboard.press('Tab'); await wait(page);
  ok(`${engine}: Tab closes the menu`, !(await menuOpen(page)), await menuOpen(page));
  // an item chosen with the keyboard applies to the selection the text had, and the menu closes with the focus back in the text
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
  await select(page, 'The');
  await page.focus('#btnTypeformMenu'); await page.keyboard.press('Enter'); await wait(page);
  await page.keyboard.press('Enter'); await wait(page, 400);
  ok(`${engine}: Enter on Underline from the keyboard underlines the selected word and closes the menu`, !(await menuOpen(page)) && (await pageHas(page, '#editor u, #editor .ed-u')) && (await page.evaluate(() => !!document.activeElement.closest('#editor'))), await focusId(page));
  // one menu open at a time
  await page.click('#btnTypeformMenu'); await wait(page);
  await page.click('#btnInsertMenu'); await wait(page);
  ok(`${engine}: opening the Insert menu closes the more-formatting menu`, !(await menuOpen(page)) && (await page.evaluate(() => !document.getElementById('insertDropdown').hidden)));
  await page.click('#btnTypeformMenu'); await wait(page);
  ok(`${engine}: and opening the more-formatting menu closes the Insert menu`, (await menuOpen(page)) && (await page.evaluate(() => document.getElementById('insertDropdown').hidden)));
  await page.mouse.click(700, 600); await wait(page);
  ok(`${engine}: a click outside closes it`, !(await menuOpen(page)));

  // ---- 6. axe, light ----
  await page.evaluate(() => document.getElementById('btnTypeformMenu').click()); await wait(page);
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const axeRun = () => page.evaluate(() => window.axe.run(document.getElementById('typeformDropdown'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'best-practice'] }, rules: { region: { enabled: false } } }).then((r) => r.violations.map((v) => ({ id: v.id, n: v.nodes.map((x) => x.html.slice(0, 120)) }))));
  ok(`${engine}: axe: nothing to fix in the open menu (light)`, (await axeRun()).length === 0, await axeRun());
  ok(`${engine}: no page error (tools off)`, page.errors.length === 0, page.errors);
  await ctx.close();

  // ---- 7. Transcriber tools on ----
  ({ ctx, page } = await open(true));
  await page.click('#btnTypeformMenu'); await wait(page);
  const order2 = await page.evaluate(() => ['btnBold', 'btnItalic', 'btnTypeformMenu', 'btnGrade1'].map((id) => { const e = document.getElementById(id); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().left) : null; }));
  ok(`${engine}: with Transcriber tools the toolbar shows Bold, Italic, the arrow and G1, in that order`, order2.every((x, i) => x !== null && (i === 0 || x > order2[i - 1])), order2);
  const items2 = await page.evaluate(() => [...document.querySelectorAll('#typeformDropdown [role^=menuitem]')].filter((i) => i.getClientRects().length).map((i) => i.id));
  ok(`${engine}: with Transcriber tools the Third, Fourth and Fifth typeform follow the five, after a divider`, items2.join() === 'btnUnderline,btnScript,btnStrike,btnSuperscript,btnSubscript,btnTtf3,btnTtf4,btnTtf5' && (await shown(page, 'typeformTtfDivider')), items2);
  ok(`${engine}: the typeforms are only in this menu (the Layout menu is gone, F12-12, Paul 10 Dec 2026)`, await page.evaluate(() => !document.getElementById('layoutDropdown') && document.querySelectorAll('#btnTtf3').length === 1 && !!document.querySelector('#typeformDropdown #btnTtf3')));
  await page.keyboard.press('Escape'); await wait(page, 100);
  ok(`${engine}: each item shows its shortcut (Script Ctrl/⌘+Shift+S, Strikethrough Ctrl/⌘+Shift+X)`, await page.evaluate(() => { const t = (id) => document.getElementById(id).innerText.replace(/\s+/g, ' '); return /Shift\+S$/.test(t('btnScript')) && /Shift\+X$/.test(t('btnStrike')); }));
  await select(page, 'area');
  for (const [id, sel, what] of [['btnStrike', '#editor s, #editor .ed-s, #editor [style*="line-through"], #editor [class*="strike"]', 'strikethrough'], ['btnScript', '#editor [style*="--bana-script"]', 'script']]) {
    await page.click('#btnTypeformMenu'); await wait(page);
    await page.click(`#${id}`); await wait(page, 300);
    ok(`${engine}: ${what}: the item marks the selected word`, await pageHas(page, sel));
    await page.click('#btnTypeformMenu'); await wait(page);
    ok(`${engine}: ${what}: its tick is on while the word is selected`, (await checked(page, id)) === 'true');
    await page.keyboard.press('Escape'); await wait(page, 100);
    await select(page, 'area');
    await page.click('#btnTypeformMenu'); await wait(page);
    await page.click(`#${id}`); await wait(page, 300);
    ok(`${engine}: ${what}: choosing it again takes it off`, !(await pageHas(page, sel)));
  }
  await page.focus('#btnTypeformMenu'); await page.keyboard.press('Enter'); await wait(page);
  await page.keyboard.press('End');
  ok(`${engine}: End goes to the Fifth typeform`, (await focusId(page)) === 'btnTtf5', await focusId(page));
  await page.keyboard.press('Escape'); await wait(page);
  ok(`${engine}: Escape returns the focus to the arrow`, (await focusId(page)) === 'btnTypeformMenu', await focusId(page));
  await page.keyboard.press('Enter'); await wait(page);
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const v2 = await axeRun();
  ok(`${engine}: axe: nothing to fix in the open menu with the typeforms (light)`, v2.length === 0, v2);
  ok(`${engine}: no page error (tools on)`, page.errors.length === 0, page.errors);
  await ctx.close();

  // ---- 8. axe, dark ----
  ({ ctx, page } = await open(true, 'dark'));
  await page.click('#btnTypeformMenu'); await wait(page);
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const v3 = await axeRun();
  ok(`${engine}: axe: nothing to fix in the open menu (dark)`, v3.length === 0, v3);
  await ctx.close();
} catch (e) {
  failures.push('exception'); console.error(e);
} finally {
  await browser.close();
}
console.log(`\n=== Typeform menu [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
