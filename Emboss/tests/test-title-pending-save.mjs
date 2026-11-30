// M1 (random-action testing, 14 Nov 2026; replay in fixtures/monkey-repro/2026-11-14-1274623784-chrome-s1-recovery-differs):
// the Title field applies what is typed in it half a second after the last key (or when the field is left). A save, the transfer to
// Quick Mode or the backup taken inside that half second missed the typed title ("Teacher mountain" saved, "Teacher mountain2"
// recovered). Now every reading of the live document puts a pending title into the document first, so the saved XML, the backup
// and the document after a recovery all agree.
//
// Usage: node Emboss/scripts/serve.mjs 8258 &   then   node Emboss/tests/test-title-pending-save.mjs [port]
// run-all-tests.mjs lists this as "browser (not run)" (it imports './lib/launch-browser.mjs').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('tps')) { sessionStorage.setItem('tps', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', showTitleField: true })); } } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const wait = (ms) => page.waitForTimeout(ms);
const titleOf = (xml) => (/<meta name="dc:Title" content="([^"]*)"/.exec(xml) || [])[1];
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 20000 });
  await wait(1500);
  await page.evaluate(async () => { const txt = await (await fetch('/web/test_samples/nimas_comprehensive_structures_sample.xml')).text(); window.markDocumentClean(); await window.importFile(new File([txt], 'sample.xml', { type: 'text/xml' })); });
  await wait(1500);
  const base = await page.evaluate(() => window.exportCurrentDocumentXml());
  const t0 = titleOf(base);
  ok('the sample has a title', !!t0, t0);
  // type "2" at the end of the title and save at once, inside the half second the field waits
  await page.click('#docTitleInput');
  await page.evaluate(() => { const f = document.getElementById('docTitleInput'); f.setSelectionRange(f.value.length, f.value.length); });
  await page.keyboard.type('2', { delay: 0 });
  const xml = await page.evaluate(() => window.exportCurrentDocumentXml());
  ok('a save straight after typing in the Title field has the typed title', titleOf(xml) === t0 + '2', { saved: titleOf(xml), expected: t0 + '2' });
  const second = await page.evaluate(() => window.exportCurrentDocumentXml());
  ok('and so does the next one', titleOf(second) === t0 + '2', titleOf(second));
  await page.keyboard.type('3', { delay: 0 });
  await wait(700);
  const after = await page.evaluate(() => window.exportCurrentDocumentXml());
  ok('the title typed and applied is saved', titleOf(after) === t0 + '23', titleOf(after));
  // the backup built straight after typing has the typed title too
  await page.keyboard.type('4', { delay: 0 });
  await page.evaluate(() => window.__forceAutosaveTick());
  const backups = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('emboss_autosave_db');
    req.onerror = () => resolve([]);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('autosave_store')) { resolve([]); return; }
      const all = db.transaction('autosave_store', 'readonly').objectStore('autosave_store').getAll();
      all.onsuccess = () => resolve((all.result || []).flatMap((r) => (r?.snapshots || (r?.xml ? [r] : [])).map((s) => s.xml || '')));
      all.onerror = () => resolve([]);
    };
  }));
  ok('a backup taken straight after typing in the Title field has the typed title', backups.some((x) => titleOf(x) === t0 + '234'), backups.map(titleOf));
} catch (e) { failures.push({ name: 'suite', detail: String((e && e.stack) || e) }); console.error(e); }
await browser.close();
console.log(`\n=== Title field pending edit is saved [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
