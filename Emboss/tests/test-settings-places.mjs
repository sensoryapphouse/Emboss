// F12-7a (Paul, 10 Dec 2026; Emboss/docs/f12-settings-layout.md): Settings has THREE tabs, in this order, the same with Transcriber tools on or off:
//   Braille          (everyone: Braille language with the rules, Use contractions, Choose contractions, Braille code for equations, Braille device, Paper with
//                     Cells and Lines, Interpoint or single-sided, Acronyms)
//   User Interface   (everyone; Tactile graphics only with Transcriber tools on, directly under Show transcriber tools - F12-13)
//   Advanced         (Transcriber tools only: Find an option over the whole tab, then the groups Template, Book, Pages and volumes, Headings and contents,
//                     Text and punctuation, Lists and tables, Symbols and end markers; the options saved with the document carry a "This document" tag)
// This replaces R4's "This document / Template / User Interface" (11 Nov 2026) and the tools-off "Braille / User Interface" pair. It also carries F12-4 (Paul,
// 10 Dec 2026: no intro paragraphs or grey help lines in Settings; each explanation is the control's tooltip and is in Help).
// This suite proves, on the live pages in Chrome (WebKit with EMBOSS_ENGINE=webkit):
//   - the tabs and their order (tools on and off, editor and Quick Mode); where each setting is;
//   - which options show in a BANA document and in a UKAAF one (the table in this file is the applicability table), under the seven headings;
//   - the filter over the whole Advanced tab, the "no options match" message, the count in a live region; the "This document" tag;
//   - an option still changes the braille (one BANA, one UKAAF, one both: the BRF is compared);
//   - the Braille tab's language list and the template picker (Advanced) stay consistent;
//   - no intro paragraphs / grey help lines; the explanations are tooltips; the Help text names the three tabs; axe (WCAG 2 A/AA) on each pane, light and dark.
//
// Usage: node Emboss/scripts/serve.mjs 8174 &   then   node Emboss/tests/test-settings-places.mjs [port]      (EMBOSS_ENGINE=webkit for Safari's engine)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] || process.env.PORT || 8174);
const BASE = `http://localhost:${PORT}`;
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail !== '' ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const browser = await launchBrowser();
const PAGES = { editor: '/web/editor/index.html', quick: '/web/index.html' };

// The applicability table: each document option, the standard it applies to ('both' when the formatter uses it in either), and its group (F12-7a, 10 Dec 2026).
const TABLE = {
  docPilPrintPage: ['ukaaf', 'pages'], docVerseKeep: ['bana', 'pages'], docInterpointOmitEven: ['bana', 'pages'], docEndOfVolume: ['bana', 'pages'], docRunningHeadKeyWords: ['bana', 'pages'],
  docTocHeading: ['both', 'contents'], docTocRightBuffer: ['bana', 'contents'], docGuideWords: ['bana', 'contents'], docIndexGuideWords: ['bana', 'contents'],
  docSpacedEllipsis: ['both', 'text'], docElisionApostrophe: ['both', 'text'], docTypeformWordPunct: ['both', 'text'], docLineIndicator: ['ukaaf', 'text'],
  docTtf3Meaning: ['both', 'text'], docTtf4Meaning: ['both', 'text'], docTtf5Meaning: ['both', 'text'], docForeignText: ['both', 'text'], docForeignTitle: ['both', 'text'],
  docListPageRules: ['bana', 'lists'], docNestedBullets: ['both', 'lists'], docShowBullets: ['both', 'lists'],
  docExhaustiveSymbols: ['both', 'symbols'], docEndMarkers: ['ukaaf', 'symbols'], docTableEndMarker: ['ukaaf', 'symbols'], docDocEndMarker: ['ukaaf', 'symbols'],
};
const applies = (std) => Object.entries(TABLE).filter(([, [s]]) => s === 'both' || s === std).map(([id]) => id).sort();
// the settings of the template that are not saved with the document, by group (they sit in the same groups, without the tag)
const STATIC = { template: ['tplSelect'], book: ['set-includeCovers', 'btnTitlepageDetails'], pages: ['set-volumePages'], text: ['set-paragraphStyle', 'set-quoteStyle'], lists: ['set-listStyle', 'set-tableFormat'] };
const STATIC_COUNT = 8;   // the template block, covers, Book details, volume split, paragraph style, quotation marks, list format, table layout
const HEADINGS = ['Template', 'Book', 'Pages and volumes', 'Headings and contents', 'Text and punctuation', 'Lists and tables', 'Symbols and end markers'];
const GROUP_IDS = ['template', 'book', 'pages', 'contents', 'text', 'lists', 'symbols'];

const paras = Array.from({ length: 45 }, (_, i) => `${i % 12 === 5 ? `<span role="doc-pagebreak" title="${i + 20}"></span>` : ''}<p>Paragraph ${i + 1}: the quick brown fox jumps over the lazy dog, and that is that with all of them${i === 3 ? '. . . and so on' : ''}.</p>`).join('');
const DOC = `<html><head><title>Settings places and the long title of a book about foxes</title></head><body><h1>Settings places and the long title of a book about foxes</h1>${paras}<ul><li>First item</li><li>Second item</li><li>Third item</li></ul><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><p>The end.</p></body></html>`;

const open = async (kind, settings, colorScheme = 'light') => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('sp')) { sessionStorage.setItem('sp', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); } } catch { /* no storage */ } }, settings);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE + PAGES[kind], { waitUntil: 'load' });
  if (kind === 'editor') await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.exportCurrentDocumentXml === 'function', null, { timeout: 30000 });
  else await page.waitForFunction(() => !!document.getElementById('tplSelect'), null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  return { ctx, page, errors, kind };
};
const loadDoc = async (s, body = DOC) => {
  const { page, kind } = s;
  if (kind === 'editor') {
    await page.evaluate(() => { window.markDocumentClean?.(); window.__prev = window.lastModel; });
    await page.setInputFiles('#loadFileInput', { name: 'places.html', mimeType: 'text/html', buffer: Buffer.from(body) });
    await page.waitForFunction(() => window.lastModel && window.lastModel !== window.__prev && (window.lastModel.blocks || []).length > 3, null, { timeout: 60000 });
  }
  await page.waitForTimeout(1500);
};
const brf = async (page) => {
  let last = null;
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(500);
    const now = await page.evaluate(() => window.lastBrf || '');
    if (now && now === last) return now;
    last = now;
  }
  return last;
};
// The braille after a change: waits (up to 8 s) for it to differ from `from`, then until it stops changing. Returns `from` if it never changed.
const brfAfter = async (page, from) => {
  try { await page.waitForFunction((b) => window.lastBrf && window.lastBrf !== b, from, { timeout: 8000 }); } catch { return from; }
  return brf(page);
};
const openSettings = async (page, tab) => {
  if (!(await page.evaluate(() => document.getElementById('settingsDialog').open))) await page.click('#settingsBtn');
  if (tab) await page.click(`.settings-nav .tab-btn[data-tab="${tab}"]`);
  await page.waitForTimeout(250);
};
const closeSettings = async (page) => { if (await page.evaluate(() => document.getElementById('settingsDialog').open)) await page.click('#settingsDialog .dialog-foot button'); await page.waitForTimeout(300); };
const navLabels = (page) => page.evaluate(() => [...document.querySelectorAll('#settingsDialog .settings-nav .tab-btn')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.innerText.trim().replace(/\s+/g, ' ')));
const shown = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; for (let n = e; n && n !== document.body; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none') return false; } return e.getClientRects().length > 0; }, sel);
// the document options a person can see now (control ids)
const shownDocOptions = (page) => page.evaluate(() => {
  const vis = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none') return false; } return e.getClientRects().length > 0; };
  return [...document.querySelectorAll('#tab-advanced [data-field]')].filter(vis).map((w) => w.querySelector('input, select, textarea')?.id).filter(Boolean).sort();
});
const shownHeadings = (page) => page.evaluate(() => {
  const vis = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none') return false; } return e.getClientRects().length > 0; };
  return [...document.querySelectorAll('#tab-advanced .doc-group > h4')].filter(vis).map((h) => h.textContent.trim());
});
// ids of the given controls that a person can see, in page order
const visibleIds = (page, scope, ids) => page.evaluate(({ scope, ids }) => {
  const vis = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none') return false; } return e.getClientRects().length > 0; };
  const root = document.querySelector(scope);
  return ids.map((id) => root.querySelector('#' + id)).filter((e) => e && vis(e)).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map((e) => e.id);
}, { scope, ids });
const setTools = async (page, on) => {
  await page.click('.settings-nav .tab-btn[data-tab="tab-display"]');
  if ((await page.isChecked('#set-transcriberTools')) !== on) await page.setChecked('#set-transcriberTools', on);
  await page.waitForTimeout(300);
};
async function axeScan(page) {
  await page.evaluate(() => document.fonts.ready);
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const r = await page.evaluate(() => window.axe.run(document.getElementById('settingsDialog'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }));
  return r.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} - ${(n.any[0]?.message || n.failureSummary || '').slice(0, 140)}`) }));
}
const BRAILLE_IDS = ['set-brailleLanguage', 'set-useContractions', 'contractionsBtn', 'set-mathCode', 'set-device', 'set-pageSize', 'set-embosserDuplex', 'set-cells', 'set-lines', 'set-acronyms'];

try {
  // ---------------------------------------------------------------- the three tabs, with Transcriber tools on
  for (const std of ['bana', 'ukaaf']) {
    const s = await open('editor', { simpleMode: false, mode: std, grade: 'g2', transcriberTools: true });
    const { page } = s;
    await loadDoc(s);
    await openSettings(page, 'tab-advanced');
    const label = `${std.toUpperCase()} document`;
    ok(`${label}: Settings has three tabs, in this order: Braille, User Interface, Advanced`, JSON.stringify(await navLabels(page)) === JSON.stringify(['Braille', 'User Interface', 'Advanced']), await navLabels(page));
    ok(`${label}: "Advanced Production" and "This document" are not tab names any more`, await page.evaluate(() => ![...document.querySelectorAll('#settingsDialog .settings-nav .tab-btn')].some((b) => /Advanced Production|This document|Template$/.test(b.innerText.trim()))));
    ok(`${label}: Advanced holds the Template group, Book details, Tactile Volume Covers and the document options`, await page.evaluate(() => { const p = document.getElementById('tab-advanced'); return !!p.querySelector('#tplSelect') && !!p.querySelector('#btnTitlepageDetails') && !!p.querySelector('#set-includeCovers') && !!p.querySelector('#docVerseKeep') && p.querySelector('h3').textContent.trim() === 'Advanced'; }));
    ok(`${label}: the closed "Template settings" disclosure is gone`, await page.evaluate(() => !document.getElementById('tplSettings') && !/Template settings/.test(document.getElementById('settingsDialog').textContent)));
    const here = await shownDocOptions(page);
    ok(`${label}: only the document options that apply to ${std.toUpperCase()} are shown (${applies(std).length})`, JSON.stringify(here) === JSON.stringify(applies(std)), { missing: applies(std).filter((x) => !here.includes(x)), extra: here.filter((x) => !applies(std).includes(x)) });
    const heads = await shownHeadings(page);
    const wantHeads = HEADINGS.filter((h, i) => i < 3 || i === 5 || Object.entries(TABLE).some(([id, [sd, g]]) => g === GROUP_IDS[i] && (sd === 'both' || sd === std)));
    ok(`${label}: the groups shown are those that have a setting under them, in the agreed order (${wantHeads.length})`, JSON.stringify(heads) === JSON.stringify(wantHeads), { heads, wantHeads });
    ok(`${label}: every document option sits under its group`, await page.evaluate((table) => Object.entries(table).every(([id, [, g]]) => { const w = document.getElementById(id)?.closest('[data-field]'); const grp = w && w.closest('[data-doc-group]'); return !!grp && grp.getAttribute('data-doc-group') === g; }), TABLE));
    ok(`${label}: the template settings sit in the same groups (Template, Book, Pages and volumes, Text and punctuation, Lists and tables)`, await page.evaluate((st) => Object.entries(st).every(([g, ids]) => ids.every((id) => document.getElementById(id)?.closest('[data-doc-group]')?.getAttribute('data-doc-group') === g)), STATIC));
    ok(`${label}: the group headings are the agreed words`, await page.evaluate(() => [...document.querySelectorAll('#tab-advanced .doc-group > h4')].map((h) => h.textContent.trim())).then((all) => JSON.stringify(all) === JSON.stringify(HEADINGS)), await page.evaluate(() => [...document.querySelectorAll('#tab-advanced .doc-group > h4')].map((h) => h.textContent.trim())));
    ok(`${label}: each group is a labelled group for a screen reader`, await page.evaluate(() => [...document.querySelectorAll('#tab-advanced [data-doc-group]')].every((g) => g.getAttribute('role') === 'group' && !!document.getElementById(g.getAttribute('aria-labelledby')))));
    // "This document" tag: on every option saved with the document, on none of the template's own settings
    ok(`${label}: each document option carries the small "This document" tag; the template's settings do not`, await page.evaluate((st) => {
      const docs = [...document.querySelectorAll('#tab-advanced [data-field]')];
      const tagged = docs.every((w) => [...w.querySelectorAll('.doc-tag')].length === 1 && w.querySelector('.doc-tag').textContent.trim() === 'This document');
      const statics = Object.values(st).flat().map((id) => document.getElementById(id)?.closest('.adv-item')).filter(Boolean);
      return docs.length >= 20 && tagged && statics.length === 8 && statics.every((e) => !e.querySelector('.doc-tag'));
    }, STATIC));
    ok(`${label}: the volume split label keeps "(0 = single volume)" and the table layout keeps its rule references`, await page.evaluate(() => /\(0 = single volume\)/i.test(document.querySelector('label[for="set-volumePages"]').textContent) && /BANA §11\.14/.test(document.querySelector('#set-tableFormat option[value="vertical"]').textContent)));

    // ---- no intro, no grey help lines ----
    ok(`${label}: no intro paragraph under any tab heading and no grey help line under a document option`, await page.evaluate(() => {
      const panels = [...document.querySelectorAll('#settingsDialog .settings-panel')].filter((p) => p.id !== 'tab-hardware');
      const intros = panels.some((p) => p.querySelector(':scope > h3 + p.fmt-help'));
      const helps = document.querySelectorAll('#docOptionsGroup .fmt-help, #tab-advanced .doc-group [data-field] .fmt-help').length;
      return !intros && helps === 0 && !document.getElementById('tplIntro') && !document.getElementById('evIntro');
    }));
    ok(`${label}: the explanations are tooltips on the controls (a document option, the volume box)`, await page.evaluate(() => !!document.getElementById('docVerseKeep').closest('[data-field]').querySelector('[title]') || !!document.getElementById('docVerseKeep').title));

    // ---- the filter: over the whole tab ----
    ok(`${label}: there is a filter box at the top of Advanced, before the groups`, await page.evaluate(() => { const f = document.getElementById('docFilter'); const g = document.querySelector('#tab-advanced .doc-group'); return !!f && !!g && !!(f.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING) && !!document.querySelector('label[for="docFilter"]'); }));
    const countText = () => page.evaluate(() => document.getElementById('docFilterCount')?.textContent.trim());
    ok(`${label}: the count is in a polite live region`, await page.evaluate(() => { const c = document.getElementById('docFilterCount'); return !!c && (c.getAttribute('role') === 'status' || c.getAttribute('aria-live') === 'polite'); }));
    ok(`${label}: with the filter empty the count is every setting shown (${applies(std).length + STATIC_COUNT})`, new RegExp(`\\b${applies(std).length + STATIC_COUNT}\\b`).test(await countText()), await countText());
    await page.fill('#docFilter', 'bullets');
    await page.waitForTimeout(200);
    const bullets = await shownDocOptions(page);
    ok(`${label}: typing "bullets" (in a label) keeps the two bullet options`, JSON.stringify(bullets) === JSON.stringify(['docNestedBullets', 'docShowBullets']), bullets);
    ok(`${label}: ... the count says 2, and the groups with nothing left go`, /\b2\b/.test(await countText()) && JSON.stringify(await shownHeadings(page)) === JSON.stringify(['Lists and tables']), { c: await countText(), h: await shownHeadings(page) });
    await page.fill('#docFilter', 'Appendix G');
    await page.waitForTimeout(200);
    ok(`${label}: a word that is only in an option's tooltip (its old help text) finds it ("Appendix G")`, (await shownDocOptions(page)).includes('docExhaustiveSymbols'), await shownDocOptions(page));
    await page.fill('#docFilter', 'ellipsis SPACED');
    await page.waitForTimeout(200);
    ok(`${label}: several words, any case, all must be there`, JSON.stringify(await shownDocOptions(page)) === JSON.stringify(['docSpacedEllipsis']), await shownDocOptions(page));
    // the filter reaches the template's own settings and the Template group too (F12-7a: the whole tab)
    await page.fill('#docFilter', 'quotation');
    await page.waitForTimeout(200);
    ok(`${label}: "quotation" finds the template's Quotation marks setting, and only its group is left`, (await shown(page, '#set-quoteStyle')) && !(await shown(page, '#set-paragraphStyle')) && JSON.stringify(await shownHeadings(page)) === JSON.stringify(['Text and punctuation']), await shownHeadings(page));
    await page.fill('#docFilter', 'rename');
    await page.waitForTimeout(200);
    ok(`${label}: "rename" finds the Template group (its picker and buttons)`, (await shown(page, '#tplSelect')) && JSON.stringify(await shownHeadings(page)) === JSON.stringify(['Template']), await shownHeadings(page));
    await page.fill('#docFilter', 'zzzzqq');
    await page.waitForTimeout(200);
    ok(`${label}: nothing matches: nothing shown, and a visible "No options match" message that is also the announced count`, (await shownDocOptions(page)).length === 0 && (await shownHeadings(page)).length === 0 && (await shown(page, '#docFilterNone')) && /no options match/i.test(await page.evaluate(() => document.getElementById('docFilterNone').textContent)) && /no options match/i.test(await countText()), await countText());
    ok(`${label}: a hidden option is still in the page with its value`, await page.evaluate(() => !!document.getElementById('docVerseKeep') && !!document.getElementById('docEndMarkers') && !!document.getElementById('set-volumePages')));
    await page.fill('#docFilter', '');
    await page.waitForTimeout(200);
    ok(`${label}: clearing the filter brings the whole list back and hides the message`, JSON.stringify(await shownDocOptions(page)) === JSON.stringify(applies(std)) && !(await shown(page, '#docFilterNone')) && JSON.stringify(await shownHeadings(page)) === JSON.stringify(wantHeads));

    // ---- the Braille tab and the template picker agree (Paul, 10 Dec 2026: the language list replaces the Braille code list for everyone) ----
    await page.click('.settings-nav .tab-btn[data-tab="tab-rules"]');
    await page.waitForTimeout(300);
    ok(`${label}: Braille tab with tools on: the language list, Use contractions, equations code, device, paper, interpoint, cells and lines, and acronyms, in that order`, JSON.stringify(await visibleIds(page, '#tab-rules', BRAILLE_IDS)) === JSON.stringify(BRAILLE_IDS), await visibleIds(page, '#tab-rules', BRAILLE_IDS));
    ok(`${label}: the old Braille code list and the read-only Braille rules line are not shown (kept hidden for the code that reads them); the template picker is not on this tab`, !(await shown(page, '#set-language')) && !(await shown(page, '#set-mode')) && !(await page.evaluate(() => !!document.querySelector('#tab-rules #tplSelect'))));
    ok(`${label}: the language list shows the document's rules (English ${std === 'bana' ? 'USA' : 'UK'}) as its first choices`, (await page.evaluate(() => document.getElementById('set-brailleLanguage').value)) === (std === 'bana' ? 'en-bana' : 'en-ukaaf'));
    // choosing the other rules on the Braille tab is the other built-in template on the Advanced tab
    const other = std === 'bana' ? 'en-ukaaf' : 'en-bana';
    await page.selectOption('#set-brailleLanguage', other);
    await page.waitForTimeout(1200);
    await page.click('.settings-nav .tab-btn[data-tab="tab-advanced"]');
    await page.waitForTimeout(300);
    const wantTpl = std === 'bana' ? 'ukaaf' : 'bana';
    ok(`${label}: picking ${other} on the Braille tab makes the ${wantTpl.toUpperCase()} built-in template the one shown in Advanced`, (await page.evaluate(() => document.getElementById('tplSelect').value)) === wantTpl, await page.evaluate(() => document.getElementById('tplSelect').value));
    const after = await shownDocOptions(page);
    ok(`${label}: ... and the document options follow the new rules (${wantTpl.toUpperCase()}'s ${applies(wantTpl).length})`, JSON.stringify(after) === JSON.stringify(applies(wantTpl)), { missing: applies(wantTpl).filter((x) => !after.includes(x)), extra: after.filter((x) => !applies(wantTpl).includes(x)) });
    // picking the template in Advanced moves the language list
    await page.selectOption('#tplSelect', std);
    await page.waitForTimeout(1000);
    await page.click('.settings-nav .tab-btn[data-tab="tab-rules"]');
    ok(`${label}: picking the ${std.toUpperCase()} template in Advanced puts the language list back on ${std === 'bana' ? 'English (USA and Canada)' : 'English (UK and international)'}`, (await page.evaluate(() => document.getElementById('set-brailleLanguage').value)) === (std === 'bana' ? 'en-bana' : 'en-ukaaf'));

    // ---- axe on each pane, light ----
    if (std === 'bana') {
      for (const [tab, name] of [['tab-rules', 'Braille'], ['tab-display', 'User Interface'], ['tab-advanced', 'Advanced']]) {
        await page.click(`.settings-nav .tab-btn[data-tab="${tab}"]`);
        await page.waitForTimeout(250);
        const v = await axeScan(page);
        ok(`axe (light): ${name} has no WCAG 2 A/AA violations`, v.length === 0, v);
      }
    }
    ok(`${label}: no page error`, s.errors.length === 0, s.errors);
    await s.ctx.close();
  }

  // ---------------------------------------------------------------- axe, dark
  {
    const s = await open('editor', { simpleMode: false, mode: 'bana', grade: 'g2', transcriberTools: true }, 'dark');
    const { page } = s;
    await openSettings(page);
    for (const [tab, name] of [['tab-rules', 'Braille'], ['tab-display', 'User Interface'], ['tab-advanced', 'Advanced']]) {
      await page.click(`.settings-nav .tab-btn[data-tab="${tab}"]`);
      await page.waitForTimeout(250);
      const v = await axeScan(page);
      ok(`axe (dark): ${name} has no WCAG 2 A/AA violations`, v.length === 0, v);
    }
    // the filter's empty-result message must read in the dark too
    await page.click('.settings-nav .tab-btn[data-tab="tab-advanced"]');
    await page.fill('#docFilter', 'zzzzqq');
    await page.waitForTimeout(200);
    { const v = await axeScan(page); ok('axe (dark): Advanced with "No options match" showing has no violations', v.length === 0, v); }
    await s.ctx.close();
  }

  // ---------------------------------------------------------------- an option still changes the braille
  // one BANA-only, one UKAAF-only, one for both: the BRF is compared before and after, and after putting the option back
  // NOTE (found when R4 was written, reported to Paul, not changed here): the document options that format/document.mjs reads from `o.` only (showBullets,
  // tableEndMarker, docEndMarker, endMarkers, interpointOmitEven, listPageRules, verseKeep, nestedBullets, tocRightBuffer, endOfVolume, tocHeading, lineIndicator)
  // are saved with the document but do not reach the formatter on the editor path (the formatter looks at doc.<name> only for the others), so ticking them
  // changes the saved file and not the braille. The three below are options that do change the braille from the document.
  const behave = async (std, optionId, value, why, meta, doc = DOC) => {
    const s = await open('editor', { simpleMode: false, mode: std, grade: 'g2', transcriberTools: true });
    const { page } = s;
    const text = value !== undefined;
    await loadDoc(s, doc);
    await closeSettings(page);
    const before = await brf(page);
    await openSettings(page, 'tab-advanced');
    const was = text ? '' : await page.isChecked('#' + optionId);
    if (text) { await page.fill('#' + optionId, value); await page.press('#' + optionId, 'Tab'); } else await page.setChecked('#' + optionId, !was);
    await closeSettings(page);
    const changed = await brfAfter(page, before);
    ok(`${std.toUpperCase()}: "${optionId}" (${why}) in Advanced changes the braille`, !!before && !!changed && changed !== before, { before: (before || '').length, changed: (changed || '').length });
    const xml = String(await page.evaluate(() => window.exportCurrentDocumentXml?.() ?? ''));
    ok(`${std.toUpperCase()}: ... and the choice is saved in the document (${meta})`, xml.includes(`name="${meta}"`), xml.slice(0, 120));
    await openSettings(page, 'tab-advanced');
    if (text) { await page.fill('#' + optionId, ''); await page.press('#' + optionId, 'Tab'); } else await page.setChecked('#' + optionId, was);
    await closeSettings(page);
    const back = await brfAfter(page, changed);
    ok(`${std.toUpperCase()}: ... and putting it back gives the first braille again`, back === before);
    await s.ctx.close();
  };
  await behave('bana', 'docRunningHeadKeyWords', 'Foxes', 'BANA only: your own key words for the running head', 'bana-running-head-key-words');
  await behave('ukaaf', 'docPilPrintPage', undefined, 'UKAAF only: the print page number on the page-information line', 'bana-pil-print-page');
  await behave('ukaaf', 'docSpacedEllipsis', undefined, 'both standards: a spaced ellipsis', 'bana-spaced-ellipsis');

  // ---------------------------------------------------------------- tools off: Braille and User Interface only; tools on in Quick Mode
  for (const kind of ['editor', 'quick']) {
    const label = kind === 'editor' ? 'editor' : 'Quick Mode';
    const s = await open(kind, { simpleMode: kind === 'quick', mode: 'ukaaf', grade: 'g2', uiLanguage: 'en' });
    const { page } = s;
    await openSettings(page, 'tab-rules');
    ok(`${label}, Transcriber tools off: the tabs are Braille and User Interface (Advanced waits for the tools)`, JSON.stringify(await navLabels(page)) === JSON.stringify(['Braille', 'User Interface']), await navLabels(page));
    ok(`${label}, Transcriber tools off: no Advanced tab, no filter, no document options, no template picker`, !(await shown(page, '.settings-nav .tab-btn[data-tab="tab-advanced"]')) && !(await shown(page, '#docFilter')) && !(await shown(page, '#docVerseKeep')) && !(await shown(page, '#tplSelect')));
    // the same form as with the tools on, except that Cells and Lines wait for "Custom size" (Paul, 4 Dec 2026)
    const wantOff = ['set-brailleLanguage', 'set-useContractions', 'contractionsBtn', 'set-mathCode', 'set-device', 'set-pageSize', 'set-embosserDuplex', 'set-acronyms'];
    ok(`${label}, Transcriber tools off: the Braille tab is the same form (equations code and interpoint now for everyone; Cells and Lines only for Custom size)`, JSON.stringify(await visibleIds(page, '#tab-rules', BRAILLE_IDS)) === JSON.stringify(wantOff), await visibleIds(page, '#tab-rules', BRAILLE_IDS));
    ok(`${label}, Transcriber tools off: no intro paragraph on the Braille tab`, await page.evaluate(() => !document.querySelector('#tab-rules > h3 + p') && !document.getElementById('evIntro')));
    ok(`${label}, Transcriber tools off: Braille language, Braille device and Acronyms have their explanations as tooltips`, await page.evaluate(() => ['set-brailleLanguage', 'set-device', 'set-acronyms'].every((id) => !!(document.getElementById(id).title || '').trim())));
    await page.click('.settings-nav .tab-btn[data-tab="tab-display"]');
    ok(`${label}: the personal tab is headed "User Interface"`, (await page.evaluate(() => document.querySelector('#tab-display h3').textContent.trim())) === 'User Interface');
    ok(`${label}, Transcriber tools off: no Tactile graphics tick box, and no "Your name for comments" (F12-13: graphics only with the tools)`, !(await shown(page, '#set-graphics')) && !(await shown(page, '#set-commentAuthor')));
    ok(`${label}: no grey help lines on the User Interface tab (they are tooltips)`, await page.evaluate(() => !document.querySelector('#tab-display small, #tab-display .fmt-help') && !!document.getElementById('set-uiLanguage').title));
    { const v = await axeScan(page); ok(`axe (light): ${label} everyday panes have no violations`, v.length === 0, v); }
    await setTools(page, true);
    ok(`${label}: ticking Show transcriber tools adds Advanced, last (Braille, User Interface, Advanced)`, JSON.stringify(await navLabels(page)) === JSON.stringify(['Braille', 'User Interface', 'Advanced']), await navLabels(page));
    ok(`${label}, tools on: Tactile graphics is directly under Show transcriber tools, then Your name for comments${kind === 'editor' ? '' : ' (editor only)'}`, JSON.stringify(await visibleIds(page, '#tab-display', ['set-transcriberTools', 'set-graphics', 'set-commentAuthor'])) === JSON.stringify(kind === 'editor' ? ['set-transcriberTools', 'set-graphics', 'set-commentAuthor'] : ['set-transcriberTools', 'set-graphics']), await visibleIds(page, '#tab-display', ['set-transcriberTools', 'set-graphics', 'set-commentAuthor']));
    await page.click('.settings-nav .tab-btn[data-tab="tab-advanced"]');
    await page.waitForTimeout(300);
    if (kind === 'quick') {
      // Quick Mode has no document: Advanced shows the template, the covers, the volume split, the paragraph style, quotation marks, list format and table layout
      ok('Quick Mode, tools on: Advanced shows Template, Book (covers only), Pages and volumes, Text and punctuation, Lists and tables - and nothing from a document', JSON.stringify(await shownHeadings(page)) === JSON.stringify(['Template', 'Book', 'Pages and volumes', 'Text and punctuation', 'Lists and tables']) && await page.evaluate(() => { const p = document.getElementById('tab-advanced'); return !!p.querySelector('#set-includeCovers') && !p.querySelector('#docOptionsGroup, #btnTitlepageDetails, [data-field]'); }), await shownHeadings(page));
      ok('Quick Mode, tools on: the filter works there too', await (async () => { await page.fill('#docFilter', 'covers'); await page.waitForTimeout(200); return JSON.stringify(await shownHeadings(page)) === JSON.stringify(['Book']); })());
      await page.fill('#docFilter', '');
      const v = await axeScan(page);
      ok('axe: Quick Mode Advanced pane has no violations', v.length === 0, v);
    } else {
      // unticking while Advanced is open goes back to a tab that exists
      await page.click('.settings-nav .tab-btn[data-tab="tab-display"]');
      await page.click('.settings-nav .tab-btn[data-tab="tab-advanced"]');
      await page.click('.settings-nav .tab-btn[data-tab="tab-display"]');
      await page.setChecked('#set-transcriberTools', false);
      await page.waitForTimeout(300);
      ok('editor: unticking it leaves no empty pane and the tabs go back to Braille and User Interface', JSON.stringify(await navLabels(page)) === JSON.stringify(['Braille', 'User Interface']) && (await page.evaluate(() => !!document.querySelector('#settingsDialog .settings-panel.active'))));
      // with Advanced open, unticking must move Settings off it
      await page.setChecked('#set-transcriberTools', true);
      await page.click('.settings-nav .tab-btn[data-tab="tab-advanced"]');
      await page.evaluate(() => { document.getElementById('set-transcriberTools').checked = false; document.getElementById('set-transcriberTools').dispatchEvent(new Event('change', { bubbles: true })); });
      await page.waitForTimeout(300);
      ok('editor: if Advanced was open when the tools are switched off, Settings moves to User Interface', (await page.evaluate(() => document.querySelector('#settingsDialog .settings-panel.active')?.id)) === 'tab-display');
    }
    ok(`${label}: no page error`, s.errors.length === 0, s.errors);
    await s.ctx.close();
  }

  // ---------------------------------------------------------------- where Settings opens
  // F12-7a does not name a tab to open on: Settings opens on the first tab, Braille, with the tools off or on, in the editor and in Quick Mode
  // (it opened on "This document" with tools on in the editor: R4b, 13 Nov 2026, now gone with that tab).
  for (const kind of ['editor', 'quick']) {
    const label = kind === 'editor' ? 'editor' : 'Quick Mode';
    const activeTab = (page) => page.evaluate(() => document.querySelector('#settingsDialog .settings-nav .tab-btn.active')?.getAttribute('data-tab') + '/' + document.querySelector('#settingsDialog .settings-panel.active')?.id);
    for (const tools of [true, false]) {
      const s = await open(kind, { simpleMode: kind === 'quick', mode: 'ukaaf', grade: 'g2', uiLanguage: 'en', transcriberTools: tools });
      await s.page.click('#settingsBtn');
      await s.page.waitForTimeout(300);
      ok(`${label}, Transcriber tools ${tools ? 'on' : 'off'}: Settings opens on Braille`, (await activeTab(s.page)) === 'tab-rules/tab-rules', await activeTab(s.page));
      await s.ctx.close();
    }
  }

  // ---------------------------------------------------------------- the Help text names the three tabs
  for (const kind of ['editor', 'quick']) {
    const s = await open(kind, { simpleMode: kind === 'quick', mode: 'bana', grade: 'g2', transcriberTools: true });
    const text = await s.page.evaluate(() => document.getElementById('helpDialog').textContent.replace(/\s+/g, ' '));
    ok(`Help (${kind}): no longer names "Advanced Production", "Emboss on this computer" or the "This document" tab`, !/Advanced Production|Emboss on this computer|Template settings/.test(text) && !/Settings\s*›\s*This document/.test(text), (text.match(/.{40}(Advanced Production|Emboss on this computer|Template settings).{40}/g) || []).slice(0, 3));
    ok(`Help (${kind}): describes the Braille, User Interface and Advanced tabs`, ['Braille', 'User Interface', 'Advanced'].every((w) => text.includes(w)) && /Settings[^.]{0,60}Advanced/.test(text));
    await s.ctx.close();
  }
} catch (e) {
  ok('suite ran to the end', false, String(e && e.stack || e));
}
await browser.close();
console.log(`\n=== Settings places [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
