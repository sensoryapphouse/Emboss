// X8 (Paul, 1 Nov 2026: yes; 5 Dec 2026: the list is kept on this computer; 9 Dec 2026: on the Braille page, called Template with Transcriber tools on):
// Settings > Braille > Acronyms brailled uncontracted.
// Checks, in the editor: a saved list brailles its acronyms uncontracted (RUEB 5.3.1, 5.8.1: ;;,,WHO); typing in the box changes the braille a moment
// later; leaving the box tidies it (one per line, no repeats); the list is saved in this computer's settings, not in a template or the saved document;
// with uncontracted UEB nothing changes. In Quick Mode: the same box, and the braille of a text file follows it.
// Chrome by default (EMBOSS_ENGINE=webkit|firefox for another). Usage: node Emboss/tests/test-acronym-list.mjs [port]
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const engine = LABELS[ENGINE];
const browser = await launchBrowser({}, ENGINE);
const errors = [];
const newPage = async (url, settings) => {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('x8init')) { sessionStorage.setItem('x8init', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ mode: 'bana', uiLanguage: 'en', ...s })); } } catch {} }, settings);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${PORT}${url}`, { waitUntil: 'load' });
  return page;
};
const flat = (brf) => String(brf || '').split(/\r?\n/).filter((l) => l.trim()).join(' ');
const DOC = [{ type: 'para', text: 'The WHO met at ST Andrews.' }];
const openComputerPane = async (page) => {
  if (!(await page.evaluate(() => document.getElementById('settingsDialog').open))) await page.click('#settingsBtn');
  await page.click('#settingsDialog .settings-nav .tab-btn[data-tab="tab-rules"]');   // the Braille page (Paul, 9 Dec 2026)
  await page.waitForSelector('#set-acronyms', { state: 'visible' });
};
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('emboss-settings') || '{}').acronyms);

try {
  // ---------------------------------------------------------------- the editor
  const page = await newPage('/web/editor/index.html', { simpleMode: false, acronyms: ['WHO'] });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.render === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
  let brf = flat(await page.evaluate(() => window.lastBrf));
  ok(`${engine} editor: a saved acronym is brailled uncontracted with the grade 1 word indicator`, brf.includes(';;,,WHO MET') && brf.includes(' ,,ST ,&REWS'), brf);

  await openComputerPane(page);
  const box = await page.evaluate(() => { const t = document.getElementById('set-acronyms'); const l = document.querySelector('label[for="set-acronyms"]'); return { value: t.value, label: l && l.textContent.trim(), help: (t.getAttribute('title') || l?.getAttribute('title') || '') }; });
  ok(`${engine} editor: the box is on the Braille page (Paul, 9 Dec 2026), labelled, with the list in it`, box.value === 'WHO' && /acronyms/i.test(box.label) && /this computer/i.test(box.help) && (await page.evaluate(() => !!document.querySelector('#tab-rules #set-acronyms') && !document.querySelector('#tab-display #set-acronyms'))), box);

  await page.click('#set-acronyms'); await page.keyboard.press('End'); await page.keyboard.type('\nST\nST\n  NASA  ');
  await page.waitForFunction(() => /;;,,ST/.test(window.lastBrf || ''), null, { timeout: 15000 }).catch(() => {});
  brf = flat(await page.evaluate(() => window.lastBrf));
  ok(`${engine} editor: typing an acronym changes the braille a moment later`, brf.includes(';;,,ST ,&REWS'), brf);
  await page.keyboard.press('Tab'); await page.waitForTimeout(300);
  ok(`${engine} editor: leaving the box tidies it (one per line, no repeats)`, (await page.evaluate(() => document.getElementById('set-acronyms').value)) === 'WHO\nST\nNASA');
  ok(`${engine} editor: the list is kept in this computer's settings`, JSON.stringify(await saved(page)) === '["WHO","ST","NASA"]', await saved(page));
  const tpl = await page.evaluate(async () => { const m = await import('/web/templates.mjs'); return { setting: m.TEMPLATE_SETTING_KEYS.includes('acronyms'), doc: m.TEMPLATE_DOC_KEYS.includes('acronyms') }; });
  ok(`${engine} editor: the list is not part of a template`, !tpl.setting && !tpl.doc, tpl);
  const xml = await page.evaluate(async () => { const m = await import('/input/nimas-export.mjs'); return String(await m.exportToNimasXml(window.lastModel)); }).catch((e) => 'ERROR ' + e);
  ok(`${engine} editor: the saved document does not carry the list`, /WHO met/.test(xml) && !/acronym|NASA/i.test(xml), xml.slice(0, 300));

  // clearing the box: back to the ordinary contracted braille
  await page.fill('#set-acronyms', ''); await page.keyboard.press('Tab');
  await page.waitForFunction(() => !/;;/.test(window.lastBrf || ''), null, { timeout: 15000 }).catch(() => {});
  brf = flat(await page.evaluate(() => window.lastBrf));
  ok(`${engine} editor: an empty list gives the ordinary contracted braille`, brf.includes(',! ,,:O MET') && !brf.includes(';;'), brf);
  await page.click('#settingsDialog .dialog-foot button').catch(() => {});
  await page.context().close();

  // uncontracted UEB: nothing to switch to, so nothing changes
  const g1 = await newPage('/web/editor/index.html', { simpleMode: false, acronyms: ['WHO'], brailleCode: 'en-ueb-g1', grade: 'g1' });
  await g1.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.render === 'function', null, { timeout: 60000 });
  await g1.waitForTimeout(1500);
  await g1.evaluate(async (b) => { window.markDocumentClean(); window.modelToLexical({ blocks: b }); await window.render(); }, DOC);
  brf = flat(await g1.evaluate(() => window.lastBrf));
  ok(`${engine} editor: with uncontracted UEB the list changes nothing`, brf.includes(',,WHO') && !brf.includes(';;'), brf);
  await g1.context().close();

  // ---------------------------------------------------------------- Quick Mode
  const q = await newPage('/web/index.html', { simpleMode: true, grade: 'g2', acronyms: ['WHO'] });
  // F12-4 (Paul, 10 Dec 2026): Quick Mode's "Ready" status line is gone; ready = the braille engine no longer loading.
  await q.waitForFunction(() => (() => { const s = document.getElementById('status'); return !!s && !s.querySelector('.engine-loading'); })(), null, { timeout: 60000 });
  // F12-2 (Paul, 10 Dec 2026): Quick Mode's Type or paste text box is gone, so the same text comes as a .txt file (the route it took anyway).
  await q.setInputFiles('#fileInput', { name: 'acronyms.txt', mimeType: 'text/plain', buffer: Buffer.from('The WHO met at ST Andrews.') });
  await q.waitForFunction(() => !document.getElementById('result').hidden && /;;,,WHO/.test(window.lastBrf || ''), null, { timeout: 60000 }).catch(() => {});
  brf = flat(await q.evaluate(() => window.lastBrf));
  ok(`${engine} Quick Mode: a saved acronym is brailled uncontracted`, brf.includes(';;,,WHO MET') && brf.includes(' ,,ST ,&REWS'), brf);
  await openComputerPane(q);
  ok(`${engine} Quick Mode: the same box shows the list`, (await q.evaluate(() => document.getElementById('set-acronyms').value)) === 'WHO');
  await q.click('#set-acronyms'); await q.keyboard.press('End'); await q.keyboard.type('\nST'); await q.keyboard.press('Tab');
  await q.waitForFunction(() => /;;,,ST/.test(window.lastBrf || ''), null, { timeout: 30000 }).catch(() => {});
  brf = flat(await q.evaluate(() => window.lastBrf));
  ok(`${engine} Quick Mode: adding an acronym brailles the text again`, brf.includes(';;,,ST ,&REWS'), brf);
  await q.context().close();

  ok(`${engine}: no page errors`, errors.length === 0, errors);
} catch (e) {
  failures.push(String(e)); console.error(e);
} finally {
  await browser.close();
}
console.log(`=== Acronym list [${engine}]: ${pass} passed, ${failures.length} failed ===`);
process.exit(failures.length ? 1 : 0);
