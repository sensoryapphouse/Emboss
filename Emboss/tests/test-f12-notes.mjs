// F12-4 (Paul, 10 Dec 2026): "Remove the long notes all over the interface". One rule: no descriptions under menu items, buttons and settings, no explanations inside
// labels; warnings, errors, progress and words-to-check stay; each removed explanation is in Help and, where useful, in the control's tooltip. The agreed list is
// docs/f12-notes-list.md (full table docs/f12-notes-inventory.md). Settings and the Braille formatting dialog have their own suites (test-settings-places.mjs and the
// dialog's); this one covers the rest, on both pages:
//   Quick Mode: the Export items have no line under them (their tooltip says it), no "Ready. Drop..." and no "Braille ready below..." status line, Help holds both.
//   Editor: the Export items (Print braille included) the same; the Title field's label is just "Title" with the explanation as its tooltip, in BANA and in UKAAF, and no
//   running-head status line; the slash menu has no grey description (a margin code only with Transcriber tools) and its spoken form has none; Find and replace, Print
//   braille, comment, one-line text (Go to page), Graph, Book details and Suggested notes dialogs have no grey help line, and no aria-describedby pointing at one; Help holds
//   every moved explanation. The braille is unchanged. axe-core (tests/vendor/axe-core) on the open menus, the slash menu and Help, light and dark.
// Chrome by default (EMBOSS_ENGINE=webkit|firefox). Usage: node Emboss/tests/test-f12-notes.mjs [port]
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
const browser = await launchBrowser({}, ENGINE);
const DOC = [{ type: 'heading', level: 1, text: 'A title' }, { type: 'para', text: 'Some words to braille.' }];

async function openPage(path, settings, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, colorScheme: scheme });
  await ctx.addInitScript((s) => { try { localStorage.setItem('emboss-settings', JSON.stringify(s)); } catch {} }, { mode: 'bana', uiLanguage: 'en', ...settings });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}${path}`, { waitUntil: 'load' });
  return { ctx, page };
}
const openEditor = async (settings, scheme) => {
  const r = await openPage('/web/editor/index.html', { simpleMode: false, ...settings }, scheme);
  await r.page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 60000 });
  await r.page.waitForTimeout(1500);
  await r.page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
  return r;
};
const helpText = async (page) => { await page.click('#helpBtn'); await page.waitForTimeout(300); const t = await page.evaluate(() => document.querySelector('#helpDialog .help-content').textContent.replace(/\s+/g, ' ')); return t; };
const closeHelp = (page) => page.evaluate(() => document.getElementById('helpDialog').close());
const axeIn = async (page, sel) => {
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  return page.evaluate((sel) => window.axe.run(document.querySelector(sel), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'best-practice'] }, rules: { region: { enabled: false } } }).then((r) => r.violations.map((v) => v.id + ': ' + v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | '))), sel);
};
const has = (text, ...phrases) => phrases.every((p) => text.toLowerCase().includes(p.toLowerCase()));   // Help may begin a sentence with a capital the old line did not

try {
  // ======================= Quick Mode =======================
  for (const scheme of ['light', 'dark']) {
    const { ctx, page } = await openPage('/web/index.html', {}, scheme);
    await page.waitForFunction(() => document.getElementById('status') && !document.getElementById('status').querySelector('.engine-loading') && /ready|offline/i.test(document.getElementById('status').textContent), null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(800);
    const idle = await page.evaluate(() => document.getElementById('status').textContent.trim());
    ok(`${engine} Quick Mode (${scheme}): no "Ready. Drop or choose a document to begin." line`, !/Ready\. Drop/.test(idle), idle);
    await page.setInputFiles('#fileInput', { name: 'words.txt', mimeType: 'text/plain', buffer: Buffer.from('Plain words.\n\nA second paragraph.') });
    await page.waitForFunction(() => !document.getElementById('downloadBtn').disabled, null, { timeout: 60000 });
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => document.getElementById('status').textContent.trim());
    ok(`${engine} Quick Mode (${scheme}): no "Braille ready below..." line once the braille is made`, !/Braille ready below/.test(after), after);
    await page.click('#downloadBtn');
    const menu = await page.evaluate(() => ({ hints: document.querySelectorAll('#downloadMenu .menu-item-hint').length, brf: document.getElementById('downloadBrfItem').title, ebrl: document.getElementById('downloadEbrlItem').title }));
    ok(`${engine} Quick Mode (${scheme}): the Export items have no line under them; the tooltips say what they are for`, menu.hints === 0 && /embosser or braille display\. Pictures become notes/.test(menu.brf) && /eBraille reader/.test(menu.ebrl), menu);
    const v = await axeIn(page, '#downloadMenu');
    ok(`${engine} Quick Mode (${scheme}): axe: nothing to fix in the open Export menu`, v.length === 0, v);
    await page.keyboard.press('Escape');
    const help = await helpText(page);
    ok(`${engine} Quick Mode (${scheme}): Help holds the Export explanations, Choose contractions and Report a problem`, has(help, 'Braille for an embosser or braille display. Pictures become notes', 'Braille for an eBraille reader', 'Tick the contractions this reader has learned', 'it lets us see the problem'), help.slice(0, 200));
    const vh = await axeIn(page, '#helpDialog');
    ok(`${engine} Quick Mode (${scheme}): axe: nothing to fix in Help`, vh.length === 0, vh);
    await closeHelp(page);
    ok(`${engine} Quick Mode (${scheme}): no page errors`, page.errors.length === 0, page.errors);
    await ctx.close();
  }

  // ======================= Editor, Transcriber tools off =======================
  for (const scheme of ['light', 'dark']) {
    const { ctx, page } = await openEditor({ transcriberTools: false }, scheme);
    await page.click('#downloadBtn');
    const m = await page.evaluate(() => ({
      visibleHints: [...document.querySelectorAll('#downloadMenu .menu-item-hint')].filter((h) => h.getClientRects().length && h.textContent.trim() && !/Not yet tested/.test(h.textContent)).length,
      brf: document.getElementById('downloadBrfItem').title, ebrl: document.getElementById('downloadEbrlItem').title, print: document.getElementById('printBrailleItem').title,
    }));
    ok(`${engine} editor (${scheme}): the Export items have no line under them; the tooltips carry the sentences (Print braille included)`, m.visibleHints === 0 && /Pictures become notes/.test(m.brf) && /pictures, for an eBraille reader/.test(m.ebrl) && /Not for embossing/.test(m.print), m);
    const v = await axeIn(page, '#downloadMenu');
    ok(`${engine} editor (${scheme}): axe: nothing to fix in the open Export menu`, v.length === 0, v);
    await page.keyboard.press('Escape');

    // The Title field
    const title = await page.evaluate(() => { const f = document.getElementById('docTitleInput'); const l = document.querySelector('label[for="docTitleInput"]'); return { label: l.textContent, tip: f.title, labelTip: l.title, describedby: f.getAttribute('aria-describedby') }; });
    ok(`${engine} editor (${scheme}): the Title label is just "Title"; the tooltip says what the title does (BANA)`, title.label === 'Title' && /shown at the top of the braille/.test(title.tip) && title.labelTip === title.tip, title);
    const v2 = await axeIn(page, '#docTitleRow');
    ok(`${engine} editor (${scheme}): axe: nothing to fix in the Title field`, v2.length === 0, v2);

    // The slash menu: no grey description; no margin code without Transcriber tools
    await page.click('#editor');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/heading');
    await page.waitForTimeout(400);
    const sl = await page.evaluate(() => ({ items: document.querySelectorAll('#slashList .slash-item').length, desc: document.querySelectorAll('#slashList .slash-desc').length, codes: document.querySelectorAll('#slashList .slash-code').length, text: document.getElementById('slashList').textContent.trim() }));
    ok(`${engine} editor (${scheme}): the slash menu lists commands with no grey description and, with Transcriber tools off, no margin code`, sl.items >= 1 && sl.desc === 0 && sl.codes === 0 && !/centered|section heading/i.test(sl.text), sl);
    const spoken = await page.evaluate(() => document.getElementById('announce')?.textContent || '');
    ok(`${engine} editor (${scheme}): the spoken form of a slash option has no description`, /Heading 1 \(1 of \d+\)/.test(spoken) && !/centered/i.test(spoken), spoken);
    const v3 = await axeIn(page, '#slashMenu');
    ok(`${engine} editor (${scheme}): axe: nothing to fix in the slash menu`, v3.length === 0, v3);
    await page.keyboard.press('Escape');

    // Dialogs: no grey help lines, no aria-describedby pointing at one, tooltips instead
    const dlg = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const helpLines = (d) => [...document.querySelectorAll(d + ' .fmt-help')].filter((e) => e.id !== 'findStatus' && e.textContent.trim()).map((e) => e.id || e.textContent.slice(0, 30));
      return {
        find: helpLines('#findDialog'), findTip: q('#findRestyle').title,
        printHint: !!q('#printBrailleHint'), printDesc: q('#printBrailleDialog').getAttribute('aria-describedby'), printTip: q('#printBrailleOk').title,
        commentHint: !!q('#commentEntryHint'), commentTip: q('#commentEntryText').title,
        askHint: !!q('#askTextHint'), askDesc: q('#askTextDialog').getAttribute('aria-describedby'),
        graph: { hint: !!q('#graphHint'), fnHint: !!q('#graphFunctionsHint'), desc: q('#graphDialog').getAttribute('aria-describedby'), fnLabel: q('label[for="graphFunctions"]').textContent, fnTip: q('#graphFunctions').title, range: q('#graphDialog legend').textContent, rangeTip: q('#graphDialog legend').title },
        book: { helps: helpLines('#titlepageDetailsDialog'), desc: q('#titlepageDetailsDialog').getAttribute('aria-describedby'), country: q('label[for="tpCountry"]').textContent, countryTip: q('label[for="tpCountry"]').title, isbnTip: q('#tpIsbn').title, titleTip: q('#tpTitle').title, introTip: q('#titlepageDetailsTitle').title },
        tns: { hint: !!q('#tnsHint'), desc: q('#tnsDialog').getAttribute('aria-describedby'), tip: q('#tnsTitle').title },
      };
    });
    ok(`${engine} editor (${scheme}): Find and replace has no help line; "Change them all" carries it as a tooltip`, dlg.find.length === 0 && /Lists, tables and boxes are changed one at a time/.test(dlg.findTip), dlg);
    ok(`${engine} editor (${scheme}): Print braille has no help line and nothing described by one; the Print button carries it`, !dlg.printHint && !dlg.printDesc && /one braille page to a sheet/.test(dlg.printTip), dlg);
    ok(`${engine} editor (${scheme}): the comment box has no help line; the field carries it`, !dlg.commentHint && /Shift\+Enter starts a new line/.test(dlg.commentTip), dlg);
    ok(`${engine} editor (${scheme}): the one-line text dialog has no hint line and nothing described by one`, !dlg.askHint && !dlg.askDesc, dlg);
    ok(`${engine} editor (${scheme}): the Graph dialog: no intro or example lines; the labels are "Functions of x" and "Range"; the tooltips carry the rest`,
      !dlg.graph.hint && !dlg.graph.fnHint && !dlg.graph.desc && dlg.graph.fnLabel === 'Functions of x' && /one on each line/.test(dlg.graph.fnTip) && dlg.graph.range === 'Range' && /leave blank for automatic/.test(dlg.graph.rangeTip), dlg.graph);
    ok(`${engine} editor (${scheme}): Book details has no grey help line; the label is "Country"; the tooltips carry the explanations`,
      dlg.book.helps.length === 0 && !dlg.book.desc && dlg.book.country === 'Country' && /reproduction notice/.test(dlg.book.countryTip) && /Transcription of ISBN/.test(dlg.book.isbnTip) && /running head/.test(dlg.book.titleTip) && /A field left empty is not brailled/.test(dlg.book.introTip), dlg.book);
    ok(`${engine} editor (${scheme}): Suggested notes has no intro line; the heading carries it`, !dlg.tns.hint && !dlg.tns.desc && /Nothing is added to the page until you press Add/.test(dlg.tns.tip), dlg.tns);

    // Go to page: the hint is the field's tooltip
    await page.click('#editor');
    const MOD = (await page.evaluate(() => /Mac|iPod|iPhone|iPad/.test(navigator.platform))) ? 'Meta' : 'Control';
    await page.keyboard.press(MOD + '+g');
    await page.waitForTimeout(400);
    const gt = await page.evaluate(() => ({ open: document.getElementById('askTextDialog').open, tip: document.getElementById('askTextInput').title, hintLine: !!document.getElementById('askTextHint') }));
    ok(`${engine} editor (${scheme}): Go to page shows no hint line; the field's tooltip gives the forms`, gt.open && !gt.hintLine && /braille page number \(12\), a print page \(p 45 or p xii\), or a volume \(v 2\)/.test(gt.tip), gt);
    await page.keyboard.press('Escape');

    // Help holds every moved explanation
    const help = await helpText(page);
    ok(`${engine} editor (${scheme}): Help holds the Export, Title, slash, Find, comment, Go to page, graph, Book details, notes and contractions explanations`, has(help,
      'Braille for an embosser or braille display. Pictures become notes', 'Not for embossing', 'One page per graphic, at true size, black on white', 'the running head at the top of each braille page, from page 2'.replace('the running head at the top of each braille page, from page 2', 'running head at the top of each braille page, from page 2'),
      'major centered heading (1-1)', 'stage direction indented (7-7)', 'type a literal slash character', 'Lists, tables and boxes are changed one at a time', 'Shift+Enter starts a new line',
      'a volume (v 2)', 'axes with arrowheads, numbers on the ticks', 'x^2 - 4', 'Leave empty to omit the "Transcription of ISBN" line', 'Nothing is added to the page until you press Add',
      'Tick the contractions this reader has learned', 'Listed automatically from the document'.replace('Listed automatically from the document', 'listed automatically from the document'), 'it lets us see the problem'), help.slice(0, 200));
    const vh = await axeIn(page, '#helpDialog');
    ok(`${engine} editor (${scheme}): axe: nothing to fix in Help`, vh.length === 0, vh);
    await closeHelp(page);
    ok(`${engine} editor (${scheme}): no page errors`, page.errors.length === 0, page.errors);
    await ctx.close();
  }

  // ======================= Editor, Transcriber tools on, UKAAF =======================
  {
    const { ctx, page } = await openEditor({ transcriberTools: true, mode: 'ukaaf' });
    const title = await page.evaluate(() => { const f = document.getElementById('docTitleInput'); return { label: document.querySelector('label[for="docTitleInput"]').textContent, tip: f.title }; });
    ok(`${engine} UKAAF: the Title label is just "Title"; the tooltip says it is the running head from braille page 2`, title.label === 'Title' && /running head/.test(title.tip) && /page 2/.test(title.tip), title);
    await page.click('#editor');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/stage');
    await page.waitForTimeout(400);
    const sl = await page.evaluate(() => ({ desc: document.querySelectorAll('#slashList .slash-desc').length, codes: [...document.querySelectorAll('#slashList .slash-code')].map((c) => c.textContent) }));
    ok(`${engine} Transcriber tools on: the slash menu has no description and shows the style's margin code quietly beside its name`, sl.desc === 0 && sl.codes.length >= 1 && sl.codes.some((c) => /7-7/.test(c)), sl);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    // Paul, 10 Dec 2026 ("margin codes is fine"): each style's margin code as its badge shows it for the document's standard
    // (Body Text 3-1, a centred heading Centered), not only the codes some menu labels carried.
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await page.keyboard.type('/p');
    await page.waitForTimeout(400);
    const codes = await page.evaluate(() => [...document.querySelectorAll('#slashList .slash-code')].map((c) => c.textContent.trim()));
    ok(`${engine} Transcriber tools on: the slash menu shows the margin code for Body Text (3-1)`, codes.includes('3-1'), codes);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await page.keyboard.type('/h1');
    await page.waitForTimeout(400);
    const h1 = await page.evaluate(() => [...document.querySelectorAll('#slashList .slash-code')].map((c) => c.textContent.trim()));
    ok(`${engine} Transcriber tools on: a centred heading shows Centered`, h1.includes('Centered'), h1);
    // ... for the document's standard (this page is UKAAF): a transcriber's note is the house 1-3 (BANA's is 7-5, Formats 3.2.2), displayed text 7-5 (B004 App. B)
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await page.keyboard.type('/note');
    await page.waitForTimeout(400);
    const tn = await page.evaluate(() => document.querySelector('#slash-opt-note .slash-code')?.textContent.trim() || '');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await page.keyboard.type('/quote');
    await page.waitForTimeout(400);
    const dq = await page.evaluate(() => document.querySelector('#slash-opt-quote .slash-code')?.textContent.trim() || '');
    ok(`${engine} Transcriber tools on: the margin code follows the standard (UKAAF: a transcriber's note 1-3, displayed text 7-5)`, tn === '1-3' && dq === '7-5', { tn, dq });
    await page.keyboard.press('Escape');
    ok(`${engine} Transcriber tools on: no page errors`, page.errors.length === 0, page.errors);
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`\n=== F12-4 notes [${engine}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) { for (const f of failures) console.error('  - ' + f); process.exit(1); }
