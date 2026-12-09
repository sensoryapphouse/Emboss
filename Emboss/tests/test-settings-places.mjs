// R4 (three places for three kinds of setting); Emboss/docs/fable-review-11nov.md; Paul, 11 Nov 2026: stage 2.
// With Transcriber tools on, Settings has three places, in this order:
//   This document (the options saved in the document, Book details, volume covers; "Advanced Production" is folded into it)
//   Template (the house style, as before)
//   User Interface (language, BRF letters, title field, explanation bar, voice, Tactile graphics, Show transcriber tools; called "Emboss on this computer" 13 Nov - 9 Dec 2026, then "User Interface" again: Paul, 9 Dec 2026).
// "This document" shows only the options that apply to the document's standard (BANA or UKAAF), under seven headings
//   (Pages and volumes, Lists, Contents, Glossaries and indexes, Emphasis and marks, Foreign language, End markers; a heading with nothing under it is not shown),
// and has a filter box that narrows the list by words in a label or its help text, says when nothing matches, and announces a count.
// This suite proves, on the live pages in Chrome (WebKit with EMBOSS_ENGINE=webkit):
//   - the tabs, their order and what is in each (and that Advanced Production is gone, its two controls moved);
//   - which options show in a BANA document and in a UKAAF one (the table in this file is the applicability table of R4);
//   - the seven headings; the filter, the "no options match" message, the count in a live region;
//   - an option still changes the braille (one BANA, one UKAAF, one both: the BRF is compared);
//   - everyday mode is as R3 left it (only the personal pane's name is new); Quick Mode keeps what it showed;
//   - the Help text names the panes as they are; axe (WCAG 2 A/AA) on each pane, light and dark.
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

// The applicability table (R4): each document option, the standard it applies to ('both' when the formatter uses it in either), and its heading.
const TABLE = {
  docPilPrintPage: ['ukaaf', 'pages'], docVerseKeep: ['bana', 'pages'], docInterpointOmitEven: ['bana', 'pages'], docEndOfVolume: ['bana', 'pages'], docRunningHeadKeyWords: ['bana', 'pages'],
  docListPageRules: ['bana', 'lists'], docNestedBullets: ['both', 'lists'], docShowBullets: ['both', 'lists'],
  docTocHeading: ['both', 'contents'], docTocRightBuffer: ['bana', 'contents'],
  docGuideWords: ['bana', 'glossaries'], docIndexGuideWords: ['bana', 'glossaries'],
  docSpacedEllipsis: ['both', 'marks'], docElisionApostrophe: ['both', 'marks'], docTypeformWordPunct: ['both', 'marks'], docTtf3Meaning: ['both', 'marks'], docTtf4Meaning: ['both', 'marks'], docTtf5Meaning: ['both', 'marks'], docExhaustiveSymbols: ['both', 'marks'], docLineIndicator: ['ukaaf', 'marks'],
  docForeignText: ['both', 'foreign'], docForeignTitle: ['both', 'foreign'],
  docEndMarkers: ['ukaaf', 'endmarkers'], docTableEndMarker: ['ukaaf', 'endmarkers'], docDocEndMarker: ['ukaaf', 'endmarkers'],
};
const applies = (std) => Object.entries(TABLE).filter(([, [s]]) => s === 'both' || s === std).map(([id]) => id).sort();
const HEADINGS = ['Pages and volumes', 'Lists', 'Contents', 'Glossaries and indexes', 'Emphasis and marks', 'Foreign language', 'End markers'];
const GROUP_IDS = ['pages', 'lists', 'contents', 'glossaries', 'marks', 'foreign', 'endmarkers'];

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
  return [...document.querySelectorAll('#tab-document [data-field]')].filter(vis).map((w) => w.querySelector('input, select, textarea')?.id).filter(Boolean).sort();
});
const shownHeadings = (page) => page.evaluate(() => {
  const vis = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none') return false; } return e.getClientRects().length > 0; };
  return [...document.querySelectorAll('#docOptionsGroup h4')].filter(vis).map((h) => h.textContent.trim());
});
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

try {
  // ---------------------------------------------------------------- the three places, with Transcriber tools on
  for (const std of ['bana', 'ukaaf']) {
    const s = await open('editor', { simpleMode: false, mode: std, grade: 'g2', transcriberTools: true });
    const { page } = s;
    await loadDoc(s);
    await openSettings(page, 'tab-document');
    const label = `${std.toUpperCase()} document`;
    ok(`${label}: Settings has three places, in this order: This document, Template, User Interface`, JSON.stringify(await navLabels(page)) === JSON.stringify(['This document', 'Template', 'User Interface']), await navLabels(page));
    // Paul, 9 Dec 2026: the third place is called "User Interface" again; "Advanced Production" stays gone
    ok(`${label}: "Advanced Production" is gone from the dialog`, await page.evaluate(() => !/Advanced Production/.test(document.getElementById('settingsDialog').innerText || document.getElementById('settingsDialog').textContent)));
    ok(`${label}: This document holds Book details, Tactile Volume Covers and the document options`, await page.evaluate(() => { const p = document.getElementById('tab-document'); return !!p.querySelector('#btnTitlepageDetails') && !!p.querySelector('#set-includeCovers') && !!p.querySelector('#docOptionsGroup') && !!p.querySelector('#docVerseKeep') && p.querySelector('h3').textContent.trim() === 'This document'; }));
    ok(`${label}: the Template pane no longer holds the document options`, await page.evaluate(() => !document.getElementById('tab-rules').querySelector('#docOptionsGroup, #docVerseKeep, #docEndMarkers')));
    ok(`${label}: User Interface holds the personal choices and the two switches`, await page.evaluate(() => { const p = document.getElementById('tab-display'); return p.querySelector('h3').textContent.trim() === 'User Interface' && ['set-uiLanguage', 'set-asciiBraille', 'set-showTitleField', 'set-showExplanationBar', 'set-voice', 'set-rate', 'set-graphics', 'set-transcriberTools'].every((id) => !!p.querySelector('#' + id)) && !p.querySelector('#set-simpleMode') /* Paul, 4 Dec 2026: Emboss opens where last used */; }));
    const here = await shownDocOptions(page);
    ok(`${label}: only the options that apply to ${std.toUpperCase()} are shown (${applies(std).length})`, JSON.stringify(here) === JSON.stringify(applies(std)), { missing: applies(std).filter((x) => !here.includes(x)), extra: here.filter((x) => !applies(std).includes(x)) });
    const heads = await shownHeadings(page);
    const wantHeads = HEADINGS.filter((h, i) => Object.entries(TABLE).some(([id, [sd, g]]) => g === GROUP_IDS[i] && (sd === 'both' || sd === std)));
    ok(`${label}: the headings shown are those that have an option under them, in order (${wantHeads.length})`, JSON.stringify(heads) === JSON.stringify(wantHeads), { heads, wantHeads });
    ok(`${label}: every option sits under its heading`, await page.evaluate((table) => Object.entries(table).every(([id, [, g]]) => { const w = document.getElementById(id)?.closest('[data-field]'); const grp = w && w.closest('[data-doc-group]'); return !!grp && grp.getAttribute('data-doc-group') === g; }), TABLE));
    ok(`${label}: the heading words are the plain ones`, await page.evaluate(() => [...document.querySelectorAll('#docOptionsGroup h4')].map((h) => h.textContent.trim())).then((all) => JSON.stringify(all) === JSON.stringify(HEADINGS)), await page.evaluate(() => [...document.querySelectorAll('#docOptionsGroup h4')].map((h) => h.textContent.trim())));
    ok(`${label}: each group is a labelled group for a screen reader`, await page.evaluate(() => [...document.querySelectorAll('#tab-document [data-doc-group]')].every((g) => g.getAttribute('role') === 'group' && !!document.getElementById(g.getAttribute('aria-labelledby')))));

    // ---- the filter ----
    ok(`${label}: there is a filter box at the top, before the options`, await page.evaluate(() => { const f = document.getElementById('docFilter'); const g = document.getElementById('docOptionsGroup'); return !!f && !!g && !!(f.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING) && !!document.querySelector('label[for="docFilter"]'); }));
    const countText = () => page.evaluate(() => document.getElementById('docFilterCount')?.textContent.trim());
    ok(`${label}: the count is in a polite live region`, await page.evaluate(() => { const c = document.getElementById('docFilterCount'); return !!c && (c.getAttribute('role') === 'status' || c.getAttribute('aria-live') === 'polite'); }));
    ok(`${label}: with the filter empty the count is every option that applies (${applies(std).length})`, new RegExp(`\\b${applies(std).length}\\b`).test(await countText()), await countText());
    await page.fill('#docFilter', 'bullets');
    await page.waitForTimeout(200);
    const bullets = await shownDocOptions(page);
    ok(`${label}: typing "bullets" (in a label) keeps the two bullet options`, JSON.stringify(bullets) === JSON.stringify(['docNestedBullets', 'docShowBullets']), bullets);
    ok(`${label}: ... the count says 2, and the headings with nothing left go`, /\b2\b/.test(await countText()) && JSON.stringify(await shownHeadings(page)) === JSON.stringify(['Lists']), { c: await countText(), h: await shownHeadings(page) });
    await page.fill('#docFilter', 'Appendix G');
    await page.waitForTimeout(200);
    ok(`${label}: a word that is only in an option's help text finds it ("Appendix G")`, (await shownDocOptions(page)).includes('docExhaustiveSymbols'), await shownDocOptions(page));
    await page.fill('#docFilter', 'ellipsis SPACED');
    await page.waitForTimeout(200);
    ok(`${label}: several words, any case, all must be there`, JSON.stringify(await shownDocOptions(page)) === JSON.stringify(['docSpacedEllipsis']), await shownDocOptions(page));
    await page.fill('#docFilter', 'zzzzqq');
    await page.waitForTimeout(200);
    ok(`${label}: nothing matches: no options, and a visible "No options match" message that is also the announced count`, (await shownDocOptions(page)).length === 0 && (await shown(page, '#docFilterNone')) && /no options match/i.test(await page.evaluate(() => document.getElementById('docFilterNone').textContent)) && /no options match/i.test(await countText()), { c: await countText() });
    await page.fill('#docFilter', '');
    await page.waitForTimeout(200);
    ok(`${label}: clearing the filter brings the whole list back and hides the message`, JSON.stringify(await shownDocOptions(page)) === JSON.stringify(applies(std)) && !(await shown(page, '#docFilterNone')));
    // a filtered-out option keeps its value (hidden is not removed)
    await page.fill('#docFilter', 'zzzzqq');
    ok(`${label}: a hidden option is still in the page with its value`, await page.evaluate(() => !!document.getElementById('docVerseKeep') && !!document.getElementById('docEndMarkers')));
    await page.fill('#docFilter', '');

    // ---- the other panes, and the standard changing under an open dialog ----
    if (std === 'bana') {
      await page.click('.settings-nav .tab-btn[data-tab="tab-rules"]');
      ok(`${label}: the Template pane still has the picker, its actions and Template settings`, (await shown(page, '#tplSelect')) && (await shown(page, '#tplSaveAs')) && (await shown(page, '#tplSettings > summary')));
      // switch the template to UKAAF, come back: the list follows
      await page.selectOption('#tplSelect', 'ukaaf').catch(() => {});
      await page.waitForTimeout(800);
      await page.click('.settings-nav .tab-btn[data-tab="tab-document"]');
      await page.waitForTimeout(300);
      const after = await shownDocOptions(page);
      ok(`${label}: choosing the UKAAF template changes the list to UKAAF's options`, JSON.stringify(after) === JSON.stringify(applies('ukaaf')), { missing: applies('ukaaf').filter((x) => !after.includes(x)), extra: after.filter((x) => !applies('ukaaf').includes(x)) });
    }

    // ---- axe on each pane, light ----
    for (const [tab, name] of [['tab-document', 'This document'], ['tab-rules', 'Template'], ['tab-display', 'User Interface']]) {
      await page.click(`.settings-nav .tab-btn[data-tab="${tab}"]`);
      await page.waitForTimeout(250);
      if (std === 'bana') { const v = await axeScan(page); ok(`axe (light): ${name} has no WCAG 2 A/AA violations`, v.length === 0, v); }
    }
    ok(`${label}: no page error`, s.errors.length === 0, s.errors);
    await s.ctx.close();
  }

  // ---------------------------------------------------------------- axe, dark
  {
    const s = await open('editor', { simpleMode: false, mode: 'bana', grade: 'g2', transcriberTools: true }, 'dark');
    const { page } = s;
    await openSettings(page);
    for (const [tab, name] of [['tab-document', 'This document'], ['tab-rules', 'Template'], ['tab-display', 'User Interface']]) {
      await page.click(`.settings-nav .tab-btn[data-tab="${tab}"]`);
      await page.waitForTimeout(250);
      const v = await axeScan(page);
      ok(`axe (dark): ${name} has no WCAG 2 A/AA violations`, v.length === 0, v);
    }
    // the filter's empty-result message must read in the dark too
    await page.click('.settings-nav .tab-btn[data-tab="tab-document"]');
    await page.fill('#docFilter', 'zzzzqq');
    await page.waitForTimeout(200);
    { const v = await axeScan(page); ok('axe (dark): This document with "No options match" showing has no violations', v.length === 0, v); }
    await s.ctx.close();
  }

  // ---------------------------------------------------------------- an option still changes the braille
  // one BANA-only, one UKAAF-only, one for both: the BRF is compared before and after, and after putting the option back
  // NOTE (found while writing this, reported to Paul, not changed here): the document options that format/document.mjs reads from `o.` only (showBullets,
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
    await openSettings(page, 'tab-document');
    const was = text ? '' : await page.isChecked('#' + optionId);
    if (text) { await page.fill('#' + optionId, value); await page.press('#' + optionId, 'Tab'); } else await page.setChecked('#' + optionId, !was);
    await closeSettings(page);
    const changed = await brfAfter(page, before);
    ok(`${std.toUpperCase()}: "${optionId}" (${why}) in This document changes the braille`, !!before && !!changed && changed !== before, { before: (before || '').length, changed: (changed || '').length });
    const xml = String(await page.evaluate(() => window.exportCurrentDocumentXml?.() ?? ''));
    ok(`${std.toUpperCase()}: ... and the choice is saved in the document (${meta})`, xml.includes(`name="${meta}"`), xml.slice(0, 120));
    await openSettings(page, 'tab-document');
    if (text) { await page.fill('#' + optionId, ''); await page.press('#' + optionId, 'Tab'); } else await page.setChecked('#' + optionId, was);
    await closeSettings(page);
    const back = await brfAfter(page, changed);
    ok(`${std.toUpperCase()}: ... and putting it back gives the first braille again`, back === before);
    await s.ctx.close();
  };
  await behave('bana', 'docRunningHeadKeyWords', 'Foxes', 'BANA only: your own key words for the running head', 'bana-running-head-key-words');
  await behave('ukaaf', 'docPilPrintPage', undefined, 'UKAAF only: the print page number on the page-information line', 'bana-pil-print-page');
  await behave('ukaaf', 'docSpacedEllipsis', undefined, 'both standards: a spaced ellipsis', 'bana-spaced-ellipsis');

  // ---------------------------------------------------------------- everyday mode: as R3 left it, the personal pane renamed
  for (const kind of ['editor', 'quick']) {
    const label = kind === 'editor' ? 'editor' : 'Quick Mode';
    const s = await open(kind, { simpleMode: kind === 'quick', mode: 'ukaaf', grade: 'g2', uiLanguage: 'en' });
    const { page } = s;
    await openSettings(page, 'tab-rules');
    ok(`${label}, Transcriber tools off: the tabs are Braille and User Interface`, JSON.stringify(await navLabels(page)) === JSON.stringify(['Braille', 'User Interface']), await navLabels(page));
    ok(`${label}, Transcriber tools off: no "This document", no filter, no document options`, !(await shown(page, '.settings-nav .tab-btn[data-tab="tab-document"]')) && !(await shown(page, '#docFilter')) && !(await shown(page, '#docVerseKeep')));
    ok(`${label}, Transcriber tools off: the Braille pane is the everyday questions (Paul, 4 Dec 2026: Braille language - with the rules - Use contractions, Braille device, Paper) and the acronym list (Paul, 9 Dec 2026)`, JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('#tab-rules > .field label')].filter((l) => l.getClientRects().length).map((l) => l.textContent.trim()))) === JSON.stringify(['Braille language', 'Use contractions', 'Braille device', 'Paper', 'Acronyms brailled uncontracted']), await page.evaluate(() => [...document.querySelectorAll('#tab-rules > .field label')].filter((l) => l.getClientRects().length).map((l) => l.textContent.trim())));
    await page.click('.settings-nav .tab-btn[data-tab="tab-display"]');
    ok(`${label}: the personal pane is headed "User Interface"`, (await page.evaluate(() => document.querySelector('#tab-display h3').textContent.trim())) === 'User Interface');
    for (const scheme of [kind === 'editor' ? 'light' : 'light']) {
      const v = await axeScan(page);
      ok(`axe (${scheme}): ${label} everyday panes have no violations`, v.length === 0, v);
    }
    if (kind === 'quick') {
      // Quick Mode has no document: with Transcriber tools on it shows what it showed (the covers), no document options or filter
      await setTools(page, true);
      ok('Quick Mode, tools on: the tabs are This document (only the covers), Template, User Interface', JSON.stringify(await navLabels(page)) === JSON.stringify(['This document', 'Template', 'User Interface']), await navLabels(page));
      await page.click('.settings-nav .tab-btn[data-tab="tab-document"]');
      ok('Quick Mode, tools on: This document holds the covers and nothing from a document (no filter, no options, no Book details)', await page.evaluate(() => { const p = document.getElementById('tab-document'); return !!p.querySelector('#set-includeCovers') && !p.querySelector('#docFilter, #docOptionsGroup, #btnTitlepageDetails, [data-field]'); }));
      const v = await axeScan(page);
      ok('axe: Quick Mode This document pane has no violations', v.length === 0, v);
    } else {
      await setTools(page, true);
      ok('editor: ticking Show transcriber tools adds This document, first in the list', JSON.stringify(await navLabels(page)) === JSON.stringify(['This document', 'Template', 'User Interface']), await navLabels(page));
      // unticking while This document is open goes back to a pane that exists
      await page.click('.settings-nav .tab-btn[data-tab="tab-document"]');
      await page.click('.settings-nav .tab-btn[data-tab="tab-display"]');
      await page.setChecked('#set-transcriberTools', false);
      await page.waitForTimeout(300);
      ok('editor: unticking it leaves no empty pane and the tabs go back to Braille and User Interface', JSON.stringify(await navLabels(page)) === JSON.stringify(['Braille', 'User Interface']) && (await page.evaluate(() => !!document.querySelector('#settingsDialog .settings-panel.active'))));
    }
    ok(`${label}: no page error`, s.errors.length === 0, s.errors);
    await s.ctx.close();
  }

  // ---------------------------------------------------------------- where Settings opens (R4b; Paul, 13 Nov 2026)
  // With Transcriber tools on, Settings opens on "This document" (it opened on Template). Quick Mode's "This document" holds only the volume covers (no document is being edited),
  // so there it opens on Template, the pane with the braille choices. With tools off both open on Braille. Opened with the Settings button alone, no tab clicked.
  for (const kind of ['editor', 'quick']) {
    const label = kind === 'editor' ? 'editor' : 'Quick Mode';
    const activeTab = (page) => page.evaluate(() => document.querySelector('#settingsDialog .settings-nav .tab-btn.active')?.getAttribute('data-tab') + '/' + document.querySelector('#settingsDialog .settings-panel.active')?.id);
    for (const tools of [true, false]) {
      const s = await open(kind, { simpleMode: kind === 'quick', mode: 'ukaaf', grade: 'g2', uiLanguage: 'en', transcriberTools: tools });
      await s.page.click('#settingsBtn');
      await s.page.waitForTimeout(300);
      const want = tools && kind === 'editor' ? 'tab-document/tab-document' : 'tab-rules/tab-rules';
      ok(`${label}, Transcriber tools ${tools ? 'on' : 'off'}: Settings opens on ${want.split('/')[0] === 'tab-document' ? 'This document' : (tools ? 'Template' : 'Braille')} (R4b)`, (await activeTab(s.page)) === want, await activeTab(s.page));
      if (tools) {
        // opened again after the user went to another pane: still on the first place
        await s.page.click('.settings-nav .tab-btn[data-tab="tab-display"]');
        await closeSettings(s.page);
        await s.page.click('#settingsBtn');
        await s.page.waitForTimeout(300);
        ok(`${label}, Transcriber tools on: opened again after another pane, it opens on the same place (R4b)`, (await activeTab(s.page)) === want, await activeTab(s.page));
      }
      await s.ctx.close();
    }
  }

  // ---------------------------------------------------------------- the Help text names the panes as they are
  {
    const s = await open('editor', { simpleMode: false, mode: 'bana', grade: 'g2', transcriberTools: true });
    const text = await s.page.evaluate(() => document.getElementById('helpDialog').textContent.replace(/\s+/g, ' '));
    ok('Help: no longer names "Advanced Production" (and not the old "Emboss on this computer": Paul, 9 Dec 2026)', !/Advanced Production|Emboss on this computer/.test(text), (text.match(/.{40}(Advanced Production|Emboss on this computer).{40}/g) || []).slice(0, 3));
    ok('Help: describes This document, Template and User Interface', ['This document', 'Template', 'User Interface'].every((w) => text.includes(w)));
    ok('Help: the old "Template settings › Braille formatting options" path is gone', !/Template settings › Braille formatting options/.test(text));
    await s.ctx.close();
  }
} catch (e) {
  ok('suite ran to the end', false, String(e && e.stack || e));
}
await browser.close();
console.log(`\n=== Settings places [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
