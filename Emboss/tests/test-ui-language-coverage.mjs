// IS EVERY WORD THE INTERFACE SHOWS GOING THROUGH THE TRANSLATION? (tester feedback 14 Nov 2026, Paul: "Adopt")
//
// With the interface language set to French, parts of Emboss stayed in English: the editor's explanation bar under the text, status lines, screen-reader
// announcements, some dialogs. They were built in code from English literals and never passed through t().
//
// This suite catches that kind of bug. It builds a PSEUDO-LOCALE from web/locales/en.json - every string wrapped in the markers ⟦ and ⟧, placeholders
// kept - and serves it as the French dictionary (the page asks for /web/locales/fr.json exactly as it does for a real French user, and is switched with
// the same saved setting, uiLanguage, that Settings > Interface language writes). Anything that reaches the screen through t(), data-i18n, data-i18n-title,
// data-i18n-aria or data-i18n-placeholder therefore shows inside the markers. The suite then walks what is visible - text, and the accessible names
// (aria-label, title, placeholder, alt) - in Quick Mode and in the editor (a short document loaded, a word clicked so the explanation bar shows,
// every Settings tab, the menus), and FAILS on any run of English words outside the markers.
//
// What is not looked at: the document itself and the braille (they are the user's content, not the interface), the language list (each language by its
// own name), and the short list of names below.
//
// Run: node Emboss/scripts/serve.mjs 8151 &   node Emboss/tests/test-ui-language-coverage.mjs 8151
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openSuite, openEditor, loadIntoEditor, URL_BASE } from './lib/suite.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const en = JSON.parse(readFileSync(path.join(here, '..', 'web', 'locales', 'en.json'), 'utf8'));
const wrapAll = (v) => (typeof v === 'string' ? `⟦${v}⟧` : Array.isArray(v) ? v.map(wrapAll) : (v && typeof v === 'object') ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === '_meta' ? x : wrapAll(x)])) : v);
const pseudo = JSON.stringify(wrapAll(en));

// Names and codes that are the same in every language. Matched as whole words, case-sensitive.
const NAMES = new Set(['Emboss', 'Paige', 'BANA', 'UKAAF', 'UEB', 'BRF', 'eBraille', 'NIMAS', 'DAISY', 'Nemeth', 'MathCAT', 'MathLive', 'LaTeX', 'MathML', 'Word', 'ODT', 'DOCX', 'EPUB', 'HTML', 'RTF',
  'PDF', 'TXT', 'XML', 'SVG', 'PNG', 'Monarch', 'DotPad', 'Dot', 'Pad', 'Perkins', 'ViewPlus', 'APH', 'Index', 'Braille', 'BRL', 'OK', 'Ctrl', 'Alt', 'Shift', 'Enter', 'Esc', 'Tab', 'px', 'pt', 'mm', 'cm', 'KB', 'MB',
  'Iconoir', 'Unicode', 'ASCII', 'G1', 'G2', 'g1', 'g2', 'vs', 'JSON', 'ZIP', 'CSV', 'MD', 'DOC', 'DOCM', 'bps']);

// Places that show English by design, each named with its reason (matched on the element's id).
const EXCEPTIONS = new Map([
  ['#dotpadBtnLP', 'Left Pan: the name printed on the Dot Pad\'s own button'],
  ['#dotpadBtnRP', 'Right Pan: the name printed on the Dot Pad\'s own button'],
  ['#monarchPanelSubtitle', 'a hidden placeholder, replaced by app.panels.monarch_subtitle when the Monarch picture is drawn'],
]);

const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Cover</title></head><body><h1>The bar</h1><p>Plain words for the bar to explain, such as another and together.</p><p>A second paragraph with more ordinary words in it.</p></body></html>';

const { page, ok, finish } = await openSuite('UI language coverage (pseudo-locale)', { settings: { simpleMode: true, mode: 'bana', grade: 'g2', uiLanguage: 'fr' }, viewport: { width: 1400, height: 900 }, context: { serviceWorkers: 'block' } });   // no service worker: its fetches would pass the route below and bring the real French (translated since 19 Nov 2026)
await page.route(/\/locales\/fr\.json/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: pseudo }));

// Everything the person can see or hear in the interface, outside the content areas. Returns [{where, text}].
const collect = (all = false) => page.evaluate((all) => {
  // #fileName: the name of the user's own file (F12-2, Paul 10 Dec 2026: the typed-text box, whose name was translated, is gone).
  const SKIP = '#fileName, #editor, .editor-root, [contenteditable="true"], #brailleOut, #braillePane, #brailleView, #previewPane, #previewContent, .braille-pane, .braille-out, .rich-preview, .doc-content, #outputText, #brlOut, .math-embed, math-field, .ML__keyboard, .MLK__backdrop, #set-uiLanguage, #typeText, svg, script, style, template, .help-content, .formula-item, [data-doc-content], .braille, .brl-row, .brl-sr-hint, .ri-seg, .ri-word, .ri-brl, .ri-rule, .ri-arrow, .print-doc, #printPane .print-page, #printTocList';
  const out = [];
  const blocks = new Map();
  const visible = (el) => {
    if (all) return true;   // the whole DOM, hidden dialogs and menus too
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      if (e.hidden) return false;
    }
    return el.getClientRects().length > 0;
  };
  const skipped = (el) => !!el.closest(SKIP);
  const root = document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (n.nodeType === 3) {
      const el = n.parentElement;
      const s = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (el && el.tagName === 'OPTION' && /Language|lang|Locale|voice/i.test(el.parentElement?.id || '')) continue;   // a language by its own name, or a speech voice's own name: the lists come from the language data and the computer
      if (!s || !el || skipped(el) || !visible(el)) continue;
      let blk = el; while (blk.parentElement && /^inline/.test(getComputedStyle(blk).display)) blk = blk.parentElement;
      if (!blocks.has(blk)) blocks.set(blk, blocks.size);
      out.push({ block: blocks.get(blk), where: (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : '')), text: s });
    } else {
      const el = n;
      if (skipped(el) || !visible(el)) continue;
      for (const a of ['aria-label', 'title', 'placeholder', 'alt', 'aria-valuetext', 'aria-description']) {
        const v = el.getAttribute(a);
        if (v && v.trim()) out.push({ where: (el.id ? '#' + el.id : el.tagName.toLowerCase()) + '[' + a + ']', text: v.replace(/\s+/g, ' ').trim() });
      }
      if (el.tagName === 'INPUT' && ['button', 'submit'].includes(el.type) && el.value) out.push({ where: (el.id ? '#' + el.id : 'input') + '[value]', text: el.value });
    }
  }
  return out;
}, all);

// The words outside the markers. A marker can be opened in one text node and closed in a later one (a <strong> inside a translated sentence splits it),
// and a translated sentence can hold translated pieces (⟦⟦5 cells⟧ for ⟦7 characters⟧⟧), so the markers are counted across the text nodes of one block.
const outside = (text, depth) => {
  let out = '';
  for (const ch of text) {
    if (ch === '⟦') depth++;
    else if (ch === '⟧') depth = Math.max(0, depth - 1);
    else out += depth === 0 ? ch : ' ';
  }
  return { out, depth };
};
const englishIn = (s) => (s.match(/(?<![.\w])[A-Za-z][A-Za-z'’]+/g) || []).filter((w) => !NAMES.has(w));
const found = new Map();   // scene -> Map(text -> where)
const scan = async (scene, all = false) => {
  const items = await collect(all);
  const m = found.get(scene) || new Map();
  const depth = new Map();   // block -> marker depth so far
  for (const { where, text, block } of items) {
    let d = block === undefined ? 0 : (depth.get(block) || 0);
    const r = outside(text, d);
    if (block !== undefined) depth.set(block, r.depth);
    if (englishIn(r.out).length && !EXCEPTIONS.has(where.replace(/\[.*$/, ''))) m.set(text, where);
  }
  found.set(scene, m);
  return items.length;
};
const settle = (ms = 400) => page.waitForTimeout(ms);

try {
  // ---------- Quick Mode
  await page.goto(`${URL_BASE}/web/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => (document.getElementById('status')?.textContent || '').trim().length > 0, null, { timeout: 60000 });
  await settle(1500);
  ok('the pseudo-locale is the one in use (the page says so)', await page.evaluate(() => /⟦/.test(document.body.innerText)), 'no ⟦ marker on the page');
  await page.setInputFiles('#fileInput', { name: 'Typed text.txt', mimeType: 'text/plain', buffer: Buffer.from('Plain words for the bar to explain.\n\nA second paragraph.') });
  await page.waitForFunction(() => !document.getElementById('result').hidden && document.querySelector('#preview .brl-row'), null, { timeout: 60000 });
  await settle(1500);
  const nQuick = await scan('Quick Mode');
  ok('Quick Mode: something was collected', nQuick > 10, nQuick);
  for (const sel of ['#downloadBtn']) {
    if (await page.$(sel)) { await page.click(sel).catch(() => {}); await settle(400); await scan('Quick Mode'); await page.keyboard.press('Escape'); await settle(200); }
  }
  // an export: the status line says what was made
  if (await page.$('#downloadBtn')) {
    await page.click('#downloadBtn').catch(() => {}); await settle(300);
    await page.click('#downloadBrfItem').catch(() => {}); await settle(800);
    await scan('Quick Mode: after an export');
  }
  await page.click('#helpBtn').catch(() => {}); await settle(500);
  await scan('Quick Mode: Help');
  await page.keyboard.press('Escape'); await settle(300);
  await scan('Quick Mode: everything in the page, hidden dialogs and menus too', true);
  if (await page.$('#settingsBtn')) {
    await page.click('#settingsBtn'); await settle(600);
    for (const tab of await page.$$eval('#settingsDialog .tab-btn', (bs) => bs.filter((b) => b.getClientRects().length).map((b) => b.dataset.tab))) {
      await page.click(`#settingsDialog .tab-btn[data-tab="${tab}"]`).catch(() => {}); await settle(300); await scan('Quick Mode: Settings');
    }
    await page.keyboard.press('Escape'); await settle(300);
  }

  // ---------- the editor
  for (const [scene, query] of [['Editor', ''], ['Editor (Transcriber tools)', '?tools=1']]) {
    await openEditor(page, `/web/editor/index.html${query}`);
    await settle(800);
    await loadIntoEditor(page, 'cover.html', html);
    const nEd = await scan(scene);
    ok(`${scene}: something was collected`, nEd > 20, nEd);

    // click a word so the explanation bar explains it (a contracted word and a spelt-out one)
    for (const word of ['another', 'together', 'ordinary', 'Plain']) {
      const box = await page.evaluate((w) => {
        const ps = [...document.querySelectorAll('#editor p')];
        for (const p of ps) {
          const tn = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          let n;
          while ((n = tn.nextNode())) {
            const i = n.nodeValue.indexOf(w);
            if (i >= 0) { const r = document.createRange(); r.setStart(n, i + 2); r.setEnd(n, i + 3); const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }
          }
        }
        return null;
      }, word);
      if (!box) continue;
      await page.mouse.click(box.x, box.y);
      await settle(1200);
      await scan(scene + ': explanation bar');
    }
    ok(`${scene}: the explanation bar shows an explanation of the clicked word`, await page.evaluate(() => /cell|⟦/.test(document.getElementById('statusBar')?.innerText || '') && /ri-brl|ri-note/.test(document.getElementById('statusBar')?.innerHTML || '')), await page.evaluate(() => document.getElementById('statusBar')?.innerText));

    // the menus
    for (const sel of ['#btnInsertMenu', '#btnStyleMenu', '#downloadBtn']   /* F12-12: no Layout menu */) {
      if (!(await page.$(sel)) || !(await page.isVisible(sel))) continue;
      await page.click(sel).catch(() => {}); await settle(500);
      await scan(scene + ': menus');
      await page.keyboard.press('Escape'); await settle(250);
    }
    await scan(scene + ': everything in the page, hidden dialogs and menus too', true);
    // an announcement for the screen reader (the script toggle), an export, Help, the equation list
    await page.keyboard.press('Control+Shift+S'); await settle(500);
    await scan(scene + ': announcements');
    if (await page.isVisible('#downloadBtn')) { await page.click('#downloadBtn').catch(() => {}); await settle(300); await page.click('#downloadBrfItem').catch(() => {}); await settle(1000); await scan(scene + ': after an export'); }
    for (const [opener, label] of [['#helpBtn', 'Help'], ['#btnFormula', 'the equation list']]) {
      if (opener === '#btnFormula') { await page.click('#btnInsertMenu').catch(() => {}); await settle(300); }
      if (!(await page.isVisible(opener))) { await page.keyboard.press('Escape'); continue; }
      await page.click(opener).catch(() => {}); await settle(700);
      await scan(`${scene}: ${label}`);
      await page.keyboard.press('Escape'); await settle(300);
    }
    // Settings, every tab
    await page.click('#settingsBtn'); await settle(700);
    const tabs = await page.$$eval('#settingsDialog .tab-btn', (bs) => bs.filter((b) => b.getClientRects().length).map((b) => b.dataset.tab));
    for (const tab of tabs) {
      await page.click(`#settingsDialog .tab-btn[data-tab="${tab}"]`).catch(() => {}); await settle(400);
      await page.evaluate(() => document.querySelectorAll('#settingsDialog details').forEach((d) => { d.open = true; }));
      await settle(200);
      await scan(scene + ': Settings');
    }
    await page.keyboard.press('Escape'); await settle(300);
  }

  for (const [scene, m] of found) {
    ok(`${scene}: no English outside the translation (${m.size} found)`, m.size === 0, [...m].slice(0, process.env.COVERAGE_ALL ? 1000 : 40).map(([text, where]) => `${where}: ${text.slice(0, 120)}`));
  }
} catch (e) {
  console.error(e);
  ok('suite ran to the end', false, String(e));
}
await finish();
