// R6, fable-review-11nov.md (Paul, 11 Nov 2026: stage 2) -- the transcriber toolbar.
// With Transcriber tools on, at a 1280-pixel window, the toolbar used to shrink to "Ins", "Lay", "1-1" and "5-5", and the paragraph-style
// menu was one 24-style list with a margin code in every name. Now:
//  - Insert and Layout keep their full words at 1280 px;
//  - the three layout buttons (Blocked paragraph 1-1, Directions 5-5, Braille layout) are ONE "Layout" menu with words, each item doing
//    what the old button did, with the same toggle states (aria-checked) and the same Ctrl/Cmd+Alt+B shortcut;
//  - the style menu (Transcriber tools on) is grouped under eight headings, arrow keys skip the headings, and each margin code is the
//    second, quieter part of its row (a muted span), still in the accessible name;
//  - everyday mode (tools off) is unchanged: a short, flat style menu and no Layout button;
//  - one menu open at a time; axe finds nothing wrong in an open menu, light or dark.
//
// Usage: node Emboss/scripts/serve.mjs 8158 &   then   node Emboss/tests/test-transcriber-toolbar.mjs 8158   (EMBOSS_ENGINE=webkit for Safari's engine)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { fileURLToPath } from 'node:url';
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) || process.env.PORT || 8137);
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 900) : ''}`); }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Group -> styles, in the order the menu must show them (R6; the margin-code styles of BLOCK_STYLES, editor.mjs).
const GROUPS = [
  ['Text', ['p', 'quote', 'caption', 'attribution', 'exercise']],
  ['Headings', ['h1', 'h2', 'h3']],
  ['Lists', ['bullet', 'number', 'plain', 'index', 'toc']],
  ['Drama and verse', ['dialogue', 'stage', 'poem']],
  ['Notes', ['footnote', 'note', 'sidebar']],
  ['Pages', ['titlepage', 'tnpage', 'sympage']],
  ['Tables', ['table-spatial', 'table-listed']],
  ['Code', ['code']],
];

async function axeScan(page, scope) {
  await page.evaluate(() => document.fonts.ready);
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const r = await page.evaluate((sel) => window.axe.run(document.querySelector(sel) || document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }), scope);
  return r.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 4).map((n) => `${n.target.join(' ')} -- ${(n.any[0]?.message || n.failureSummary || '').slice(0, 140)}`) }));
}

async function open(browser, { tools, scheme = 'light', width = 1280 }) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: scheme, locale: 'en-US' });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('tt')) { sessionStorage.setItem('tt', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en' })); } } catch {} });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${PORT}/web/editor/index.html${tools ? '?tools=1' : ''}`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 30000 });
  await wait(1500);
  await page.evaluate(async () => { window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Plain para.' }, { type: 'para', text: 'Second para.' }] }); await window.render(); });
  await wait(400);
  return { ctx, page };
}
const errors = [];
const visibleText = (page, id) => page.evaluate((i) => { const el = document.getElementById(i); return el ? el.innerText.replace(/\s+/g, ' ').trim() : null; }, id);
const menuState = (page) => page.evaluate(() => ({
  insert: !document.getElementById('insertDropdown').hidden,
  style: !document.getElementById('styleDropdown').hidden,
  layout: !!document.getElementById('layoutDropdown') && !document.getElementById('layoutDropdown').hidden,
  braille: !document.getElementById('downloadMenu').hidden,
}));
const xml = (page) => page.evaluate(() => window.exportCurrentDocumentXml());
const clickPara = (page, text) => page.locator('#editor').getByText(text, { exact: true }).click();

const browser = await launchBrowser();
try {
  // ================= tools on, 1280 x 800 =================
  {
    const { ctx, page } = await open(browser, { tools: true });
    const labels = await page.evaluate(() => [...document.querySelectorAll('#toolbar button')].filter((b) => b.getClientRects().length).map((b) => b.innerText.replace(/\s+/g, ' ').trim()));
    ok('1280px: Insert is shown in full, not "Ins"', (await visibleText(page, 'btnInsertMenu')) === 'Insert', await visibleText(page, 'btnInsertMenu'));
    ok('1280px: the layout menu button reads "Layout", not "Lay"', (await visibleText(page, 'btnLayoutMenu')) === 'Layout', await visibleText(page, 'btnLayoutMenu'));
    ok('1280px: no toolbar button is labelled "Ins", "Lay", "1-1" or "5-5"', !labels.some((l) => ['Ins', 'Lay', '1-1', '5-5'].includes(l)), labels);

    // ---- the Layout menu
    await clickPara(page, 'Plain para.');
    await page.click('#btnLayoutMenu'); await wait(200);
    const lay = await page.evaluate(() => {
      const dd = document.getElementById('layoutDropdown');
      const btn = document.getElementById('btnLayoutMenu');
      return {
        open: !dd.hidden, role: dd.getAttribute('role'), expanded: btn.getAttribute('aria-expanded'), haspopup: btn.getAttribute('aria-haspopup'),
        items: [...dd.querySelectorAll('[role^=menuitem]')].map((i) => ({ id: i.id, role: i.getAttribute('role'), text: i.innerText.replace(/\s+/g, ' ').trim(), checked: i.getAttribute('aria-checked'), disabled: i.disabled, visible: i.getClientRects().length > 0 })),
      };
    });
    ok('the Layout menu opens (role=menu, aria-expanded true)', lay.open && lay.role === 'menu' && lay.expanded === 'true' && lay.haspopup === 'menu', lay);
    // WL4 (4 Dec 2026): the transcriber's typeforms 3-5 follow the three layout items (UEB 9.5.1; Willow's comments via Greg); WL7 (Paul, 4 Dec
    // 2026): Print front matter before them - seven items now.
    ok('it has the three layout items, with words, then Print front matter and the three transcriber typeforms', lay.items.length === 7 && lay.items.map((i) => i.id).join() === 'btnBlockedPara,btnDirectionsPara,btnBrailleFmt,btnFrontMatter,btnTtf3,btnTtf4,btnTtf5'
      && lay.items.slice(4).every((i) => i.role === 'menuitemcheckbox' && /typeform/.test(i.text)) && lay.items[3].role === 'menuitemcheckbox'
      && /^Blocked paragraph/.test(lay.items[0].text) && /1-1/.test(lay.items[0].text) && /^Directions/.test(lay.items[1].text) && /5-5/.test(lay.items[1].text) && /^Braille formatting/.test(lay.items[2].text), lay.items);
    ok('the two toggles are menuitemcheckbox with aria-checked=false at first; the third is a plain menuitem', lay.items[0].role === 'menuitemcheckbox' && lay.items[1].role === 'menuitemcheckbox' && lay.items[0].checked === 'false' && lay.items[1].checked === 'false' && lay.items[2].role === 'menuitem', lay.items);
    ok('all seven are shown and enabled with the caret in a body paragraph', lay.items.every((i) => i.visible && !i.disabled), lay.items);

    // Blocked paragraph: toggles the paragraph's blocked margins (1-1) -- class bana-blocked on the node, aria-checked on the item
    await page.click('#btnBlockedPara'); await wait(300);
    ok('Blocked paragraph: the menu closes, and the paragraph is blocked (class "blocked" in the saved document)', !(await menuState(page)).layout
      && /<p class="blocked">Plain para\.<\/p>/.test(await xml(page)), await xml(page));
    await page.click('#btnLayoutMenu'); await wait(200);
    ok('Blocked paragraph is shown ticked (aria-checked=true) while the caret is in it; Directions is not', await page.evaluate(() => document.getElementById('btnBlockedPara').getAttribute('aria-checked') === 'true' && document.getElementById('btnDirectionsPara').getAttribute('aria-checked') === 'false'));
    await page.click('#btnBlockedPara'); await wait(300);
    ok('Blocked paragraph again switches it off', /<p>Plain para\.<\/p>/.test(await xml(page)));

    // Directions: bana-directions in the saved document, as the old "5-5" button
    await page.click('#btnLayoutMenu'); await wait(200);
    await page.click('#btnDirectionsPara'); await wait(300);
    ok('Directions: writes bana-directions on the paragraph', /<p class="bana-directions">Plain para\.<\/p>/.test(await xml(page)), await xml(page));
    await page.click('#btnLayoutMenu'); await wait(200);
    ok('Directions is shown ticked', await page.evaluate(() => document.getElementById('btnDirectionsPara').getAttribute('aria-checked') === 'true'));
    await page.click('#btnDirectionsPara'); await wait(300);
    ok('Directions again switches it off (no class left)', /<p>Plain para\.<\/p>/.test(await xml(page)), await xml(page));

    // Braille formatting: the same dialog the old "Lay" button opened
    await page.click('#btnLayoutMenu'); await wait(200);
    await page.click('#btnBrailleFmt'); await wait(400);
    ok('Braille formatting for this paragraph opens the Braille formatting dialog', await page.evaluate(() => document.getElementById('brailleFmtDialog').open));
    await page.evaluate(() => { const d = document.getElementById('brailleFmtDialog'); if (d.open) d.close(); });
    await wait(200);
    await clickPara(page, 'Plain para.');
    await page.keyboard.press('Control+Alt+KeyB'); await wait(400);
    ok('the shortcut Ctrl+Alt+B still opens the dialog', await page.evaluate(() => document.getElementById('brailleFmtDialog').open));
    await page.evaluate(() => { const d = document.getElementById('brailleFmtDialog'); if (d.open) d.close(); });
    ok('the Braille formatting item names its shortcut (aria-keyshortcuts)', await page.evaluate(() => /Alt\+B/i.test(document.getElementById('btnBrailleFmt').getAttribute('aria-keyshortcuts') || '')));

    // keyboard: arrows, Home/End, Escape, Tab
    await wait(200);
    await page.focus('#btnLayoutMenu'); await page.keyboard.press('Enter'); await wait(200);
    const focusId = () => page.evaluate(() => document.activeElement.id);
    ok('keyboard: Enter on the button opens the menu with the first item focused', (await menuState(page)).layout && (await focusId()) === 'btnBlockedPara', await focusId());
    await page.keyboard.press('ArrowDown');
    ok('keyboard: ArrowDown moves to the next item', (await focusId()) === 'btnDirectionsPara', await focusId());
    await page.keyboard.press('End');
    ok('keyboard: End goes to the last item', (await focusId()) === 'btnTtf5', await focusId());   // WL4: the fifth typeform is the last item now
    await page.keyboard.press('ArrowDown');
    ok('keyboard: ArrowDown on the last item wraps to the first', (await focusId()) === 'btnBlockedPara', await focusId());
    await page.keyboard.press('ArrowUp');
    ok('keyboard: ArrowUp on the first item wraps to the last', (await focusId()) === 'btnTtf5', await focusId());
    await page.keyboard.press('Escape'); await wait(150);
    ok('keyboard: Escape closes the menu and returns to the button', !(await menuState(page)).layout && (await focusId()) === 'btnLayoutMenu', await focusId());
    await page.keyboard.press('Enter'); await wait(150);
    await page.keyboard.press('Tab'); await wait(150);
    ok('keyboard: Tab closes the menu', !(await menuState(page)).layout);
    await page.focus('#btnLayoutMenu'); await page.keyboard.press('ArrowDown'); await wait(150);
    ok('keyboard: ArrowDown on the button opens the menu too', (await menuState(page)).layout && (await focusId()) === 'btnBlockedPara', await focusId());
    await page.keyboard.press('Space'); await wait(300);
    ok('keyboard: Space on an item does it (Blocked paragraph on)', /<p class="blocked">Plain para\.<\/p>/.test(await xml(page)));
    await page.click('#btnLayoutMenu'); await wait(200); await page.click('#btnBlockedPara'); await wait(200);   // off again

    // one menu open at a time
    await page.click('#btnLayoutMenu'); await wait(150);
    await page.click('#btnInsertMenu'); await wait(150);
    let s = await menuState(page);
    ok('opening Insert closes Layout', s.insert && !s.layout, s);
    await page.click('#btnStyleMenu'); await wait(150);
    s = await menuState(page);
    ok('opening the style menu closes Insert', s.style && !s.insert && !s.layout, s);
    await page.click('#btnLayoutMenu'); await wait(150);
    s = await menuState(page);
    ok('opening Layout closes the style menu', s.layout && !s.style && !s.insert, s);
    await page.click('#downloadBtn'); await wait(150);
    s = await menuState(page);
    ok('opening the Braille menu closes Layout', s.braille && !s.layout, s);
    await page.keyboard.press('Escape'); await wait(150);
    await ctx.close();
  }

  // ================= the style menu, tools on =================
  {
    const { ctx, page } = await open(browser, { tools: true });
    await clickPara(page, 'Plain para.');
    await page.click('#btnStyleMenu'); await wait(300);
    const menu = await page.evaluate(() => {
      const dd = document.getElementById('styleDropdown');
      return {
        role: dd.getAttribute('role'),
        groups: [...dd.querySelectorAll('.style-group')].map((g) => ({
          label: g.querySelector('.style-group-label')?.textContent.trim(), role: g.getAttribute('role'), name: g.getAttribute('aria-label'),
          labelFocusable: g.querySelector('.style-group-label')?.tabIndex >= 0 || g.querySelector('.style-group-label')?.getAttribute('role') === 'option',
          values: [...g.querySelectorAll('[role=option]')].map((o) => o.dataset.value),
        })),
        orphans: [...dd.querySelectorAll('[role=option]')].filter((o) => !o.closest('.style-group')).length,
      };
    });
    ok('the style menu shows the eight group headings in order', menu.groups.map((g) => g.label).join('|') === GROUPS.map((g) => g[0]).join('|'), menu.groups.map((g) => g.label));
    ok('each style sits under the right heading, in order', GROUPS.every(([name, vals], i) => menu.groups[i] && menu.groups[i].values.join() === vals.join()), menu.groups.map((g) => [g.label, g.values.join()]));
    ok('every row is under a heading, and the headings are not options or focusable', menu.orphans === 0 && menu.groups.every((g) => !g.labelFocusable && g.role === 'group' && g.name === g.label), menu);

    const rows = await page.evaluate(() => [...document.querySelectorAll('#styleDropdown [role=option]')].map((o) => ({
      value: o.dataset.value, name: o.getAttribute('aria-label'), lbl: o.querySelector('.insert-lbl')?.firstChild?.textContent.trim(),
      code: o.querySelector('.style-code')?.textContent.trim() || null,
      codeColour: o.querySelector('.style-code') ? getComputedStyle(o.querySelector('.style-code')).color : null,
      lblColour: getComputedStyle(o.querySelector('.insert-lbl')).color,
    })));
    const body = rows.find((r) => r.value === 'p'), stage = rows.find((r) => r.value === 'stage'), h2 = rows.find((r) => r.value === 'h2'), note = rows.find((r) => r.value === 'note');
    ok('Body Text: the name alone, with 3-1 as its own quiet span', body.lbl === 'Body Text' && body.code === '3-1', body);
    ok('Stage Direction 7-7, Heading 2 Cell 5, Transcriber Note 7-5 likewise', stage.lbl === 'Stage Direction' && stage.code === '7-7' && h2.lbl === 'Heading 2' && h2.code === 'Cell 5' && note.lbl === 'Transcriber Note' && note.code === '7-5', [stage, h2, note]);
    ok('the margin code is muted (a different, lighter colour than the name)', body.codeColour && body.codeColour !== body.lblColour, body);
    ok('the accessible name still includes the code', body.name === 'Body Text (3-1)' && stage.name === 'Stage Direction (7-7)', [body.name, stage.name]);
    ok('a style with no margin code has no code span (Plain List)', rows.find((r) => r.value === 'plain').code === null);
    ok('all 25 styles are listed (24, and Special Symbols Page in BANA)', rows.length === 25, rows.length);

    // keyboard: the menu opens on the current style; arrows skip headings; Enter applies
    await page.keyboard.press('Escape'); await wait(150);
    await page.focus('#btnStyleMenu'); await page.keyboard.press('ArrowDown'); await wait(200);
    const cur = () => page.evaluate(() => document.activeElement.dataset?.value || document.activeElement.id);
    ok('keyboard: the menu opens on the current style (Body Text)', (await cur()) === 'p', await cur());
    await page.keyboard.press('ArrowDown'); ok('ArrowDown from Body Text goes to Blockquote', (await cur()) === 'quote', await cur());
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');   // caption, attribution, exercise, then over the heading to h1
    ok('ArrowDown skips the group heading (Exercise Question -> Heading 1)', (await cur()) === 'h1', await cur());
    await page.keyboard.press('ArrowUp'); ok('ArrowUp skips it back (Heading 1 -> Exercise Question)', (await cur()) === 'exercise', await cur());
    await page.keyboard.press('Home'); ok('Home goes to the first style, not a heading', (await cur()) === 'p', await cur());
    await page.keyboard.press('End'); ok('End goes to the last style (Computer Code)', (await cur()) === 'code', await cur());
    await page.keyboard.press('Home');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');   // quote caption attribution exercise h1 h2
    await page.keyboard.press('Enter'); await wait(400);
    ok('Enter applies the style (Heading 2) and closes the menu', (await page.evaluate(() => document.getElementById('blockStyle').value)) === 'h2' && !(await menuState(page)).style, await page.evaluate(() => document.getElementById('blockStyle').value));
    ok('the paragraph is now a heading in the document', /<h2[ >]/.test(await xml(page)) || /<h2/.test(await xml(page)), (await xml(page)).slice(0, 300));
    // a click works too
    await page.click('#btnStyleMenu'); await wait(250);
    await page.click('#styleDropdown [data-value="p"]'); await wait(300);
    ok('a click on a row applies the style (back to Body Text)', (await page.evaluate(() => document.getElementById('blockStyle').value)) === 'p');
    // type-ahead still works on the names (the code is not part of what is typed)
    await page.focus('#btnStyleMenu'); await page.keyboard.press('ArrowDown'); await wait(200);
    await page.keyboard.type('stage'); await wait(100);
    ok('type-ahead: "stage" reaches Stage Direction', (await cur()) === 'stage', await cur());
    await page.keyboard.press('Escape'); await wait(150);

    // the slash menu still works, with the code quiet
    await clickPara(page, 'Second para.');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/stage'); await wait(400);
    const slash = await page.evaluate(() => { const m = document.querySelector('.slash-menu'); return m ? { shown: m.getClientRects().length > 0, text: m.innerText.replace(/\s+/g, ' ') } : null; });
    ok('the slash menu opens and finds Stage Direction', slash && slash.shown && /Stage Direction/.test(slash.text), slash);
    await page.keyboard.press('Enter'); await wait(400);
    ok('the slash command applies the style', (await page.evaluate(() => document.getElementById('blockStyle').value)) === 'stage', await page.evaluate(() => document.getElementById('blockStyle').value));
    await ctx.close();
  }

  // ================= everyday mode: unchanged =================
  {
    const { ctx, page } = await open(browser, { tools: false });
    ok('everyday mode: no Layout button (a transcriber tool)', !(await page.evaluate(() => { const b = document.getElementById('btnLayoutMenu'); return !!b && b.getClientRects().length > 0; })));
    await page.click('#btnStyleMenu'); await wait(250);
    const ev = await page.evaluate(() => ({
      names: [...document.querySelectorAll('#styleDropdown [role=option]')].map((o) => o.getAttribute('aria-label')),
      groups: document.querySelectorAll('#styleDropdown .style-group, #styleDropdown .style-group-label').length,
      codes: document.querySelectorAll('#styleDropdown .style-code').length,
    }));
    ok('everyday mode: the style menu is the short flat list, no headings, no codes', ev.names.join('|') === 'Body Text|Heading 1|Heading 2|Heading 3|Bullet List|1. Numbered List' /* Changed (19 Nov 2026): the style names now come from the language file (tester feedback of 14 Nov, item 2, Paul: "Adopt"); before, the menu was built before the file loaded and showed the code's own English ("H1 Heading"). Everyday mode shows the language file's name without its margin code. */ && ev.groups === 0 && ev.codes === 0, ev);
    await page.keyboard.press('Escape');
    ok('everyday mode: Insert still shows "Insert" at 1280px', (await visibleText(page, 'btnInsertMenu')) === 'Insert', await visibleText(page, 'btnInsertMenu'));
    await ctx.close();
  }

  // ================= axe, each open menu, light and dark =================
  for (const scheme of ['light', 'dark']) {
    const { ctx, page } = await open(browser, { tools: true, scheme });
    await clickPara(page, 'Plain para.');
    // (The Insert menu is not scanned: its Equation item carries aria-pressed, which axe flags -- an old fault outside R6, reported separately.)
    for (const [name, btn, dd] of [['Layout', '#btnLayoutMenu', '#layoutDropdown'], ['style', '#btnStyleMenu', '#styleDropdown']]) {
      await page.click(btn); await wait(300);
      const open = await page.evaluate((s) => !document.querySelector(s).hidden, dd);
      const v = await axeScan(page, '#editorHeader');
      ok(`axe [${scheme}]: nothing to fix with the ${name} menu open`, open && v.length === 0, { open, v });
      await page.keyboard.press('Escape'); await wait(150);
    }
    await ctx.close();
  }

  ok('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(`\n=== Transcriber toolbar [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
