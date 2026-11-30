// R3 (everyday Settings in plain words); Emboss/docs/fable-review-11nov.md; Paul, 11 Nov 2026, D-R2 ("hide the word Template and show four plain questions").
// With Transcriber tools off (the default) the first screen of Settings, on both pages, is five questions and nothing else:
//   Braille rules (UK and international | USA and Canada) - Braille language (English first, then each language by its own name; R3b, Paul, 13 Nov 2026) -
//   Contractions (contracted | uncontracted; said plainly when the language has only one) - Paper (the page size presets, or a custom size) - Made for.
// No "Template", no Save as / Export / Import, no list spacing, table layout, interpoint or equation code; those follow the braille rules.
// This suite proves, on the live pages in Chrome (WebKit with EMBOSS_ENGINE=webkit):
//   - what is shown, and which words are not; the same on the editor and Quick Mode;
//   - the Braille language answer gives the same settings and the same BRF as choosing that braille code with the Transcriber-tools control (R3b);
//   - each answer changes the braille exactly as the controls it replaces did (the reference braille is made with the old controls, Transcriber tools on);
//   - "USA and Canada" is the built-in BANA template, kept with the person's other answers (contractions, made for), and turning Transcriber tools on shows the true state;
//   - with Transcriber tools on the pane is the template pane again, the built-ins are named "UKAAF (UK and international)" / "BANA (USA and Canada)", and the standard
//     is shown once (read-only in Template settings; the template decides it);
//   - an own template saved before still works, and a document records the built-in under the name it always did ("BANA", "UKAAF");
//   - axe (WCAG 2 A/AA) on the everyday pane, light and dark.
//
// Usage: node Emboss/scripts/serve.mjs 8159 &   then   node Emboss/tests/test-everyday-settings.mjs [port]      (EMBOSS_ENGINE=webkit for Safari's engine)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] || process.env.PORT || 8159);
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
const FIRST = { simpleMode: false, mode: 'ukaaf', grade: 'g2', uiLanguage: 'en' };
const paras = Array.from({ length: 45 }, (_, i) => `<p>Paragraph ${i + 1}: the quick brown fox jumps over the lazy dog, and that is that with all of them.</p>`).join('');
const DOC = `<html><body><h1>Everyday settings</h1>${paras}<ul><li>First item</li><li>Second item</li><li>Third item</li></ul><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>`;

const open = async (kind, settings, templates, colorScheme = 'light') => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme });
  await ctx.addInitScript(([s, t]) => { try { if (!sessionStorage.getItem('es')) { sessionStorage.setItem('es', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); if (t) localStorage.setItem('emboss-templates', JSON.stringify(t)); } } catch { /* */ } }, [{ ...FIRST, ...(kind === 'quick' ? { simpleMode: true } : {}), ...settings }, templates || null]);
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
const loadDoc = async (s) => {
  const { page, kind } = s;
  if (kind === 'editor') {
    await page.evaluate(() => { window.markDocumentClean?.(); window.__prev = window.lastModel; });
    await page.setInputFiles('#loadFileInput', { name: 'every.html', mimeType: 'text/html', buffer: Buffer.from(DOC) });
    await page.waitForFunction(() => window.lastModel && window.lastModel !== window.__prev && (window.lastModel.blocks || []).length > 3, null, { timeout: 60000 });
  } else {
    await page.setInputFiles('#fileInput', { name: 'every.html', mimeType: 'text/html', buffer: Buffer.from(DOC) });
    await page.waitForFunction(() => window.lastBrf && document.querySelector('#preview .brl-row'), null, { timeout: 60000 });
  }
  await page.waitForTimeout(1500);
};
// The braille once it has stopped changing.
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
const saved = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('emboss-settings') || 'null'); } catch { return null; } });
const store = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('emboss-templates') || 'null'); } catch { return null; } });
const openSettings = async (page) => { if (!(await page.evaluate(() => document.getElementById('settingsDialog').open))) await page.click('#settingsBtn'); await page.click('.settings-nav .tab-btn[data-tab="tab-rules"]'); await page.waitForTimeout(200); };
const closeSettings = async (page) => { if (await page.evaluate(() => document.getElementById('settingsDialog').open)) await page.click('#settingsDialog .dialog-foot button'); await page.waitForTimeout(300); };
const visible = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; for (let n = e; n && n !== document.body; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none') return false; } return e.getClientRects().length > 0; }, sel);
const setTools = async (page, on) => {
  await page.click('.settings-nav .tab-btn[data-tab="tab-display"]');
  if ((await page.isChecked('#set-transcriberTools')) !== on) await page.setChecked('#set-transcriberTools', on);
  await page.waitForTimeout(300);
  await page.click('.settings-nav .tab-btn[data-tab="tab-rules"]');
  await page.waitForTimeout(200);
};
const optionTexts = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s + ' option')].map((o) => o.textContent.trim()), sel);
const optionValues = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s + ' option')].map((o) => o.value), sel);
const panelText = (page) => page.evaluate(() => document.querySelector('#settingsDialog .settings-panel.active').innerText);
const navLabels = (page) => page.evaluate(() => [...document.querySelectorAll('#settingsDialog .settings-nav .tab-btn')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.innerText.trim()));
const shownControls = (page) => page.evaluate(() => [...document.querySelectorAll('#settingsDialog .settings-panel.active select, #settingsDialog .settings-panel.active input, #settingsDialog .settings-panel.active button, #settingsDialog .settings-panel.active summary')].filter((e) => { for (let n = e; n && n.id !== 'settingsDialog'; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none') return false; } return e.getClientRects().length > 0 && e.type !== 'hidden'; }).map((e) => e.id || e.tagName));
const widest = (b) => Math.max(...b.split(/\r?\n/).map((l) => l.replace(/\f/g, '').length));
async function axeScan(page) {
  await page.evaluate(() => document.fonts.ready);
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const r = await page.evaluate(() => window.axe.run(document.getElementById('settingsDialog'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }));
  return r.violations.map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} - ${(n.any[0]?.message || n.failureSummary || '').slice(0, 140)}`) }));
}
const FORBIDDEN = ['Template', 'Save as', 'Export', 'Import', 'Interpoint', 'List Spacing', 'Table Layout', 'Braille Standard', 'Braille code for equations'];

try {
  for (const kind of ['editor', 'quick']) {
    const label = kind === 'editor' ? 'editor' : 'Quick Mode';
    // ---------- what the first screen shows ----------
    {
      const s = await open(kind, {});
      const { page } = s;
      await openSettings(page);
      ok(`${label}: the tabs are Braille and Emboss on this computer (no "Template", no "This document"; R4, fable-review-11nov.md, Paul, 11 Nov 2026: stage 2 renamed User Interface and folded Advanced Production into This document)`, JSON.stringify(await navLabels(page)) === JSON.stringify(['Braille', 'Emboss on this computer']), await navLabels(page));
      const text = await panelText(page);
      const found = FORBIDDEN.filter((w) => text.includes(w));
      ok(`${label}: none of the transcriber words is on the first screen`, found.length === 0, found);
      ok(`${label}: the five questions, in order (Braille language second; R3b, Paul, 13 Nov 2026)`, JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('#settingsDialog .settings-panel.active label')].filter((l) => l.getClientRects().length && getComputedStyle(l).display !== 'none').map((l) => l.textContent.trim()).filter((x) => /^(Braille rules|Braille language|Contractions|Paper|What is this braille made for\?)$/.test(x))))
        === JSON.stringify(['Braille rules', 'Braille language', 'Contractions', 'Paper', 'What is this braille made for?']), await page.evaluate(() => [...document.querySelectorAll('#settingsDialog .settings-panel.active label')].map((l) => l.textContent.trim())));
      ok(`${label}: only the four questions' controls are on the screen (paper: the sizes and the custom cells and lines)`, JSON.stringify(await shownControls(page)) === JSON.stringify(['set-rules', 'set-brailleLanguage', 'set-contractions', 'contractionsBtn' /* Choose contractions, under Contractions with UEB contracted: no switch since Paul, 19 Nov 2026 (feedback of 14 Nov item 6) */, 'set-pageSize', 'set-cells', 'set-lines', 'set-madeFor', 'set-embosser' /* always shown: Paul, 28 Nov 2026, replacing D-R3 */]), await shownControls(page));
      {
        const texts = await optionTexts(page, '#set-brailleLanguage'), vals = await optionValues(page, '#set-brailleLanguage');
        const rest = texts.slice(1).map((x) => x.replace(/ \(needs internet first time\)$/, ''));
        ok(`${label}: Braille language lists English first, then every other language once, by its own name, in order`, texts[0] === 'English' && vals[0] === 'en' && vals.length > 100 && new Set(vals).size === vals.length && vals.includes('cy') && vals.includes('fr') && JSON.stringify(rest) === JSON.stringify([...rest].sort((a, b) => a.localeCompare(b))), { first: texts.slice(0, 4), n: vals.length });
        // 13 Nov 2026 (found by looking, not by a test): 109 of the 112 entries ended "(needs internet first time)" and two were bare codes ("Aw", "Ba").
        // The list is names only; the internet note is one line under the list, shown for the chosen language when it applies; a language the browser has no
        // name for takes liblouis's own (Awadhi, Khasi, Munda ...), and no entry is a bare code.
        ok(`${label}: no entry of Braille language carries the "needs internet" note`, !texts.some((x) => /internet/i.test(x)), texts.filter((x) => /internet/i.test(x)).slice(0, 3));
        ok(`${label}: no entry of Braille language is a bare code (every name is a word of four letters or more, or a known short name)`, texts.every((x) => x.length >= 4 || ['Lao'].includes(x)), texts.filter((x) => x.length < 4));
        ok(`${label}: the languages the browser has no name for take liblouis's names`, ['Awadhi', 'Khasi', 'Munda', 'Dravidian', 'Elfdalian', 'Sami', 'Cantonese'].every((n) => texts.some((x) => x.startsWith(n))), texts.filter((x) => /^(Aw|Kh|Mun|Dra|Ovd|Smi|Zh)/.test(x)));
        // ... and the names are the TRUE languages (liblouis's metadata): be-in-g1 is Bengali, not Belarusian; br-in-g1 Braj, not Breton; si-in-g1 Sindhi, not
        // Sinhala; se-se is a Swedish table, not Northern Sami (so there is no Northern Sami entry, and Swedish is there once).
        ok(`${label}: Bengali, Sindhi and Braj are listed by their own names; Swedish once; no Northern Sami, no Breton`, texts.some((x) => /^(Bengali|Bangla)$/.test(x)) && texts.includes('Sindhi') && texts.includes('Braj') && texts.filter((x) => x === 'Swedish').length === 1 && !texts.includes('Northern Sami') && !texts.includes('Breton') && texts.filter((x) => x === 'Belarusian').length === 1 && texts.filter((x) => x === 'Sinhala').length === 1 && texts.filter((x) => x === 'Nepali').length === 1, texts.filter((x) => /Beng|Bang|Sind|Braj|Swed|Sami|Bret|Belar|Sinh|Nepal/.test(x)));
        await page.selectOption('#set-brailleLanguage', 'bn');
        await page.waitForTimeout(700);
        ok(`${label}: choosing Bengali sets the Bengali table (be-in-g1)`, (await saved(page)).brailleCode === 'be-in-g1', (await saved(page)).brailleCode);
        await page.selectOption('#set-brailleLanguage', 'cy');
        await page.waitForTimeout(700);
        const help = (await page.textContent('#set-brailleLanguageHelp')).trim();
        ok(`${label}: choosing Welsh says under the list that its braille is fetched once from the internet`, /Welsh/.test(help) && /internet/i.test(help) && /first time/i.test(help), help);
        await page.selectOption('#set-brailleLanguage', 'en');
        await page.waitForTimeout(700);
        const help2 = (await page.textContent('#set-brailleLanguageHelp')).trim();
        ok(`${label}: ... and English says nothing about the internet`, !/internet/i.test(help2) && /Unified English Braille/.test(help2), help2);
        ok(`${label}: Braille language shows English (UEB), and Contractions can be chosen`, (await page.inputValue('#set-brailleLanguage')) === 'en' && !(await page.isDisabled('#set-contractions')) && !(await visible(page, '#set-contractionsNote')));
      }
      ok(`${label}: Braille rules reads "UK and international" / "USA and Canada"`, JSON.stringify(await optionTexts(page, '#set-rules')) === JSON.stringify(['UK and international', 'USA and Canada']) && JSON.stringify(await optionValues(page, '#set-rules')) === JSON.stringify(['ukaaf', 'bana']), await optionTexts(page, '#set-rules'));
      ok(`${label}: Contractions reads Contracted / Uncontracted`, JSON.stringify(await optionTexts(page, '#set-contractions')) === JSON.stringify(['Contracted', 'Uncontracted']), await optionTexts(page, '#set-contractions'));
      ok(`${label}: the questions show the settings in force (UK and international, contracted, UK 12in paper)`, (await page.inputValue('#set-rules')) === 'ukaaf' && (await page.inputValue('#set-contractions')) === 'contracted' && (await page.inputValue('#set-pageSize')) === 'uk-38x27');
      // Paul, 28 Nov 2026 (replaces D-R3, 11 Nov: "only for Paper, with embossed graphics"): the embosser model is always shown
      ok(`${label}: the embosser model is shown for "Paper, text only"`, (await visible(page, '#set-embosser')));
      await page.selectOption('#set-madeFor', 'paper-graphics');
      await page.waitForTimeout(400);
      ok(`${label}: ... and for "Paper, with embossed graphics"`, (await visible(page, '#set-embosser')));
      await page.selectOption('#set-madeFor', 'paper');
      await page.waitForTimeout(300);
      ok(`${label}: Emboss on this computer (was User Interface; R4) is as it was`, await (async () => { await page.click('.settings-nav .tab-btn[data-tab="tab-display"]'); const ids = await shownControls(page); await page.click('.settings-nav .tab-btn[data-tab="tab-rules"]'); return ['set-uiLanguage', 'set-asciiBraille', 'set-simpleMode', 'set-graphics', 'set-transcriberTools'].every((i) => ids.includes(i)); })());
      ok(`${label}: no page error`, s.errors.length === 0, s.errors);
      await s.ctx.close();
    }

    // ---------- each answer changes the braille as the old control did ----------
    // The reference is made with the old controls (Transcriber tools on): the template picker, the Braille code list, the page size list.
    const reference = async (settings, act) => {
      const r = await open(kind, { ...settings, transcriberTools: true });
      await loadDoc(r);
      await openSettings(r.page);
      if (!(await r.page.evaluate(() => document.getElementById('tplSettings').open))) await r.page.click('#tplSettings > summary');
      await act(r.page);
      await setTools(r.page, false);   // Transcriber tools change the braille (the title shows), so the reference is read with them off, like the everyday run
      await closeSettings(r.page);
      const b = await brf(r.page);
      await r.ctx.close();
      return b;
    };
    const everyday = async (settings, act) => {
      const r = await open(kind, settings);
      await loadDoc(r);
      await openSettings(r.page);
      await act(r.page);
      const st = await saved(r.page), tpl = await store(r.page);
      await closeSettings(r.page);
      const b = await brf(r.page);
      await r.ctx.close();
      return { b, st, tpl };
    };
    {
      const refBana = await reference({ mode: 'ukaaf' }, async (p) => { await p.selectOption('#tplSelect', 'bana'); await p.waitForTimeout(900); });
      const e = await everyday({ mode: 'ukaaf' }, async (p) => { await p.selectOption('#set-rules', 'bana'); await p.waitForTimeout(900); });
      ok(`${label}: "USA and Canada" brailles exactly as the BANA template did`, e.b.length > 500 && e.b === refBana, { len: e.b.length, ref: refBana.length });
      ok(`${label}: ... it is the built-in BANA template, with its page (38 x 25), and the store says so`, e.st.mode === 'bana' && e.st.cells === 38 && e.st.lines === 25 && e.st.listStyle === 'compact' && e.tpl && e.tpl.active === 'bana', { st: e.st && { mode: e.st.mode, cells: e.st.cells, lines: e.st.lines }, active: e.tpl && e.tpl.active });
      const refUk = await reference({ mode: 'bana', cells: 38, lines: 25 }, async (p) => { await p.selectOption('#tplSelect', 'ukaaf'); await p.waitForTimeout(900); });
      const e2 = await everyday({ mode: 'bana', cells: 38, lines: 25 }, async (p) => { await p.selectOption('#set-rules', 'ukaaf'); await p.waitForTimeout(900); });
      ok(`${label}: "UK and international" brailles exactly as the UKAAF template did (38 x 27)`, e2.b.length > 500 && e2.b === refUk && e2.st.mode === 'ukaaf' && e2.st.lines === 27 && e2.tpl.active === 'ukaaf', { st: e2.st && e2.st.mode, active: e2.tpl && e2.tpl.active });

      const refG1 = await reference({}, async (p) => { await p.selectOption('#set-language', 'en-ueb-g1'); await p.waitForTimeout(900); });
      const e3 = await everyday({}, async (p) => { await p.selectOption('#set-contractions', 'uncontracted'); await p.waitForTimeout(900); });
      ok(`${label}: "Uncontracted" brailles exactly as UEB Grade 1 did, and is saved as that code`, e3.b.length > 500 && e3.b === refG1 && e3.st.brailleCode === 'en-ueb-g1' && e3.st.grade === 'g1', { code: e3.st && e3.st.brailleCode });
      ok(`${label}: ... and contracted brailles differently (the choice does something)`, e3.b !== e.b);

      const refA4 = await reference({}, async (p) => { await p.selectOption('#set-pageSize', 'uk-28x27'); await p.waitForTimeout(900); });
      const e4 = await everyday({}, async (p) => { await p.selectOption('#set-pageSize', 'uk-28x27'); await p.waitForTimeout(900); });
      ok(`${label}: Paper (UK A4, 28 x 27) brailles as the page size list did, within 28 cells`, e4.b === refA4 && widest(e4.b) <= 28 && e4.st.cells === 28 && e4.st.lines === 27, { w: widest(e4.b) });
      const e5 = await everyday({}, async (p) => { await p.fill('#set-cells', '33'); await p.press('#set-cells', 'Tab'); await p.waitForTimeout(900); });
      ok(`${label}: a custom size is still free (33 cells; the list says "Custom size")`, e5.st.cells === 33 && widest(e5.b) <= 33, e5.st && e5.st.cells);

      const e6 = await everyday({}, async (p) => { await p.selectOption('#set-madeFor', 'monarch'); await p.waitForTimeout(900); });
      ok(`${label}: Made for the Monarch fixes the page at 32 x 10`, e6.st.madeFor === 'monarch' && e6.st.cells === 32 && e6.st.lines === 10, e6.st);

      // R3b (Paul, 13 Nov 2026): Braille language gives exactly what choosing that braille code with the Transcriber-tools control gives (same settings stored, same BRF)
      // the Braille code list shows only the recent and system-language codes at first; "... more languages" opens the full list, as a transcriber would
      const moreCode = async (p, id) => { if (!(await p.$(`#set-language option[value="${id}"]`))) { await p.selectOption('#set-language', '__more__'); await p.waitForTimeout(500); } await p.selectOption('#set-language', id); await p.waitForTimeout(1500); };
      const refCy = await reference({}, (p) => moreCode(p, 'cy-cy-g2'));
      const e8 = await everyday({}, async (p) => { await p.selectOption('#set-brailleLanguage', 'cy'); await p.waitForTimeout(1500); });
      ok(`${label}: "Welsh" brailles exactly as the Braille code list's Welsh (contracted) did, and stores the same code, language and grade`, e8.b.length > 500 && e8.b === refCy && e8.st.brailleCode === 'cy-cy-g2' && e8.st.grade === 'g2', { code: e8.st && e8.st.brailleCode, g: e8.st && e8.st.grade });
      ok(`${label}: ... and that is not the English braille (the choice does something)`, e8.b !== e.b && e8.b !== refG1);
      const refCy1 = await reference({ brailleCode: 'en-ueb-g1', language: 'ueb', grade: 'g1' }, async (p) => { await moreCode(p, 'cy-cy-g1'); });
      const e9 = await everyday({ brailleCode: 'en-ueb-g1', language: 'ueb', grade: 'g1' }, async (p) => { await p.selectOption('#set-brailleLanguage', 'cy'); await p.waitForTimeout(1500); });
      ok(`${label}: changing the language keeps the Contractions answer (uncontracted English -> uncontracted Welsh, as the code list's Welsh Grade 1)`, e9.b === refCy1 && e9.st.brailleCode === 'cy-cy-g1' && e9.st.grade === 'g1', e9.st && e9.st.brailleCode);
      const e10 = await everyday({}, async (p) => {
        await p.selectOption('#set-brailleLanguage', 'cy'); await p.waitForTimeout(800);
        await p.selectOption('#set-contractions', 'uncontracted'); await p.waitForTimeout(800);
        await p.selectOption('#set-brailleLanguage', 'en'); await p.waitForTimeout(1000);
      });
      ok(`${label}: Contractions keeps working in a language with both (Welsh uncontracted), and back to English it is UEB uncontracted, the same braille as UEB Grade 1`, e10.st.brailleCode === 'en-ueb-g1' && e10.b === refG1, e10.st && e10.st.brailleCode);
      // a language with one level only: the choice is not offered, and the page says so
      {
        const r = await open(kind, {});
        await openSettings(r.page);
        await r.page.selectOption('#set-brailleLanguage', 'bg');
        await r.page.waitForTimeout(800);
        const noteText = (await r.page.textContent('#set-contractionsNote')).trim();
        ok(`${label}: a language with only one braille code (Bulgarian) disables Contractions and says so plainly beside it`, (await r.page.isDisabled('#set-contractions')) && (await visible(r.page, '#set-contractionsNote')) && /Bulgarian/.test(noteText) && /one braille code only/.test(noteText) && (await saved(r.page)).brailleCode === 'bg', { noteText, code: (await saved(r.page)).brailleCode });
        // Paul, 13 Nov 2026 ("look at liblouis for clarity"): where liblouis's table metadata says whether a one-code language is contracted, the answer shows it -
        // Greek's table is fully contracted (#+contraction: full), Belarusian's uncontracted (#+contraction: no). Bulgarian's says nothing: the general note above.
        for (const [lang, name, want, word] of [['el', 'Greek', 'contracted', /and it is contracted/], ['be', 'Belarusian', 'uncontracted', /and it is uncontracted/]]) {
          await r.page.selectOption('#set-brailleLanguage', lang);
          await r.page.waitForTimeout(800);
          const t = (await r.page.textContent('#set-contractionsNote')).trim();
          ok(`${label}: ${name} (one braille code; liblouis says ${want}) shows Contractions as ${want}, disabled, and says so`, (await r.page.isDisabled('#set-contractions')) && (await r.page.inputValue('#set-contractions')) === want && word.test(t) && new RegExp(name).test(t), { t, v: await r.page.inputValue('#set-contractions') });
        }
        await r.page.selectOption('#set-brailleLanguage', 'en');
        await r.page.waitForTimeout(800);
        ok(`${label}: ... and back to English the choice and the note are as before`, !(await r.page.isDisabled('#set-contractions')) && !(await visible(r.page, '#set-contractionsNote')) && (await saved(r.page)).brailleCode === 'en-ueb-g2');
        // a Transcriber-tools choice of the code shows in the plain list too
        await setTools(r.page, true);
        if (!(await r.page.evaluate(() => document.getElementById('tplSettings').open))) await r.page.click('#tplSettings > summary');
        await r.page.selectOption('#set-language', '__more__');
        await r.page.waitForTimeout(500);
        await r.page.selectOption('#set-language', 'fr-bfu-g2');
        await r.page.waitForTimeout(800);
        await setTools(r.page, false);
        ok(`${label}: a code chosen with the Transcriber-tools control shows as that language in the plain list`, (await r.page.inputValue('#set-brailleLanguage')) === 'fr');
        ok(`${label}: no page error`, r.errors.length === 0, r.errors);
        await r.ctx.close();
      }

      // the other answers survive a change of rules; the things that follow the rules do follow them
      const e7 = await everyday({ mode: 'ukaaf', listStyle: 'spaced', tableFormat: 'linear', embosserDuplex: 'single' }, async (p) => {
        await p.selectOption('#set-contractions', 'uncontracted'); await p.waitForTimeout(500);
        await p.selectOption('#set-madeFor', 'paper-swell'); await p.waitForTimeout(500);
        await p.selectOption('#set-rules', 'bana'); await p.waitForTimeout(900);
      });
      ok(`${label}: changing the rules keeps the contractions and the made-for answers`, e7.st.brailleCode === 'en-ueb-g1' && e7.st.madeFor === 'paper-swell' && e7.st.mode === 'bana', e7.st);
      ok(`${label}: ... and what follows the rules (lists, tables, interpoint, equations) is the rules' own`, e7.st.listStyle === 'compact' && e7.st.tableFormat === 'auto' && e7.st.embosserDuplex === 'double' && e7.st.mathCode === 'auto', e7.st);
    }

    // ---------- turning Transcriber tools on shows the true state ----------
    {
      const s = await open(kind, {});
      const { page } = s;
      await openSettings(page);
      await page.selectOption('#set-contractions', 'uncontracted');
      await page.waitForTimeout(600);
      await page.selectOption('#set-rules', 'bana');
      await page.waitForTimeout(800);
      await setTools(page, true);
      ok(`${label}: with Transcriber tools on the tabs are This document, Template, Emboss on this computer (R4, fable-review-11nov.md, Paul, 11 Nov 2026: stage 2; Template is no longer the first)`, JSON.stringify(await navLabels(page)) === JSON.stringify(['This document', 'Template', 'Emboss on this computer']), await navLabels(page));
      ok(`${label}: the built-ins are named "UKAAF (UK and international)" and "BANA (USA and Canada)"`, JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('#tplSelect option')].map((o) => o.textContent.replace(/ \(modified\)$/, '')))) === JSON.stringify(['BANA (USA and Canada)', 'UKAAF (UK and international)']), await optionTexts(page, '#tplSelect'));
      const picked = await page.evaluate(() => { const sel = document.getElementById('tplSelect'); return sel.options[sel.selectedIndex].textContent; });
      ok(`${label}: the everyday answers are the built-in template, shown as modified (the true state)`, picked === 'BANA (USA and Canada) (modified)', picked);
      ok(`${label}: Save as, Export and Import are back`, (await visible(page, '#tplSaveAs')) && (await visible(page, '#tplExport')) && (await visible(page, '#tplImport')));
      ok(`${label}: the four questions are not asked twice (no Braille rules question beside the picker)`, !(await visible(page, '#set-rules')) && !(await visible(page, '#set-contractions')));
      if (!(await page.evaluate(() => document.getElementById('tplSettings').open))) await page.click('#tplSettings > summary');
      ok(`${label}: the standard is shown once, read-only in Template settings, and says what the template says`, (await visible(page, '#set-mode')) && (await page.isDisabled('#set-mode')) && (await page.inputValue('#set-mode')) === 'bana');
      ok(`${label}: the detailed settings are all there (braille code, equations, lists, tables, interpoint)`, (await Promise.all(['set-language', 'set-mathCode', 'set-listStyle', 'set-tableFormat', 'set-embosserDuplex'].map((i) => visible(page, '#' + i)))).every(Boolean));
      await page.selectOption('#tplSelect', 'ukaaf');
      await page.waitForTimeout(900);
      ok(`${label}: choosing the UKAAF template changes the standard shown (38 x 27)`, (await page.inputValue('#set-mode')) === 'ukaaf' && (await saved(page)).lines === 27);
      await closeSettings(page);
      await openSettings(page);
      await setTools(page, false);
      ok(`${label}: switching tools off brings the four questions back, and they show the UK rules`, (await visible(page, '#set-rules')) && (await page.inputValue('#set-rules')) === 'ukaaf' && !(await visible(page, '#tplSelect')));
      ok(`${label}: no page error`, s.errors.length === 0, s.errors);
      await s.ctx.close();
    }

    // ---------- templates saved before, and documents ----------
    {
      const own = { version: 1, active: 'u-sam', list: [{ id: 'u-sam', name: 'Sam - Year 2', settings: { mode: 'bana', brailleCode: 'en-ueb-g1', mathCode: 'auto', cells: 30, lines: 25, quoteStyle: 'faithful', listStyle: 'spaced', paragraphStyle: 'indented', tableFormat: 'auto', volumePages: 0, toc: false, madeFor: 'paper', embosser: 'generic', embosserDuplex: 'double' }, doc: {}, producer: {}, contractions: null }], docTemplate: null };
      const s = await open(kind, { mode: 'bana', brailleCode: 'en-ueb-g1', language: 'ueb', grade: 'g1', cells: 30, lines: 25, listStyle: 'spaced' }, own);
      const { page } = s;
      await openSettings(page);
      ok(`${label}: a template saved before still drives the questions (USA and Canada, uncontracted, 30 x 25)`, (await page.inputValue('#set-rules')) === 'bana' && (await page.inputValue('#set-contractions')) === 'uncontracted' && (await page.inputValue('#set-cells')) === '30');
      await setTools(page, true);
      const picked = await page.evaluate(() => { const sel = document.getElementById('tplSelect'); return { shown: sel.options[sel.selectedIndex].textContent, options: [...sel.options].map((o) => o.textContent) }; });
      ok(`${label}: ... and with tools on it is still "Sam - Year 2", not modified`, picked.shown === 'Sam - Year 2' && picked.options.includes('Sam - Year 2') && picked.options.includes('BANA (USA and Canada)'), picked);
      await setTools(page, false);
      await page.selectOption('#set-rules', 'ukaaf');
      await page.waitForTimeout(900);
      const t = await store(page);
      ok(`${label}: choosing "UK and international" makes the built-in UKAAF template the active one, and the own template stays in the list`, t.active === 'ukaaf' && t.list.some((x) => x.id === 'u-sam'), t);
      if (kind === 'editor') {
        const rec = await page.evaluate(() => { const x = window.exportCurrentDocumentXml(); const m = /name="emboss-template"\s+content="([^"]*)"/.exec(x) || /content="([^"]*)"\s+name="emboss-template"/.exec(x); return m ? m[1] : null; });
        ok('editor: a saved document records the built-in under the name it always did ("UKAAF"), so old and new documents agree', rec === 'UKAAF', rec);
      }
      ok(`${label}: no page error`, s.errors.length === 0, s.errors);
      await s.ctx.close();
    }

    // ---------- chosen contractions (relaxed braille, ?relaxed=1) stay under the Contractions question ----------
    {
      const s = await open(kind, {});
      await s.page.evaluate(() => localStorage.setItem('emboss-relaxed', '1'));
      await s.page.reload({ waitUntil: 'load' });
      await s.page.waitForTimeout(1500);
      await openSettings(s.page);
      ok(`${label}: with relaxed braille on (?relaxed=1) and contracted UEB, the chosen-contractions line and its button show under Contractions`, (await visible(s.page, '#contractionsLine')) && (await visible(s.page, '#contractionsBtn')) && (await s.page.textContent('#contractionsLine')).trim() === 'Contractions: All');
      await s.page.selectOption('#set-contractions', 'uncontracted');
      await s.page.waitForTimeout(600);
      ok(`${label}: ... and goes when the braille is uncontracted`, !(await visible(s.page, '#contractionsBtn')));
      await s.ctx.close();
    }

    // ---------- axe on the everyday pane ----------
    for (const scheme of ['light', 'dark']) {
      const s = await open(kind, {}, null, scheme);
      await openSettings(s.page);
      const v = await axeScan(s.page);
      ok(`${label} [${scheme}]: axe finds nothing to fix on the everyday pane`, v.length === 0, v);
      await s.ctx.close();
    }
  }
} catch (e) {
  failures.push({ name: 'suite crashed', detail: String(e && e.stack || e) });
  console.error(e);
}
await browser.close();
console.log(`\n=== Everyday settings [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
