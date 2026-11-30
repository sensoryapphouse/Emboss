// M5 (random-action testing, 14 Nov 2026, Firefox; replay in fixtures/monkey-repro/2026-11-14-1274623784-firefox-s6-save-reopen):
// a Contents (or Index) list whose only entry the user has emptied (a space left in it) was lost by Save -> reopen: the writer saved
// <li class="bai-toc-entry"></li> with no bana-empty mark (A89, Paul 2 Oct: empty blocks are kept) and the reader dropped it, so the
// reopened document had one block fewer. Now the entry is saved marked, read back keptEmpty, and the editor gives it back as an entry
// holding a space. Node-only part: tests/save_reopen_empty_toc_index.test.mjs.
//
// Usage: node Emboss/scripts/serve.mjs 8258 &   then   node Emboss/tests/test-editor-empty-toc-save.mjs [port]   (EMBOSS_ENGINE=chrome|webkit|firefox)
// run-all-tests.mjs lists this as "browser (not run)" (it imports './lib/launch-browser.mjs').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('ets')) { sessionStorage.setItem('ets', '1'); localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en' })); } } catch {} });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const wait = (ms) => page.waitForTimeout(ms);
const blocks = () => page.evaluate(() => (window.lastModel.blocks || []).map((b) => b.type + (b.kind ? ':' + b.kind : '') + (b.items ? `[${b.items.map((i) => JSON.stringify(i.text)).join(',')}]` : '')));
const settle = async () => { let prev = null; for (let k = 0; k < 20; k++) { await wait(300); const b = await page.evaluate(() => window.lastBrf || ''); if (b === prev) return b; prev = b; } return prev; };
try {
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.importFile === 'function', null, { timeout: 30000 });
  await wait(1500);
  for (const kind of ['toc', 'index']) {
    // the editor's own state: an entry emptied to a space, as the user leaves it
    await page.evaluate(async (k) => { window.markDocumentClean(); window.modelToLexical({ title: null, blocks: [{ type: 'para', text: 'Before.' }, { type: 'pagenum', page: '1' }, { type: 'list', kind: k, style: k, items: [{ text: '', keptEmpty: true }] }] }); await window.render(); }, kind);
    await settle();
    const first = await blocks();
    const xml = await page.evaluate(() => window.exportCurrentDocumentXml());
    ok(`${kind}: the editor holds the paragraph, the page number and the list with its empty entry`, first.length === 3 && first[2].startsWith('list:' + kind), first);
    ok(`${kind}: the saved file marks the empty entry class="bana-empty"`, /<li class="[^"]*bana-empty[^"]*"><\/li>/.test(xml), xml.slice(xml.indexOf('<bodymatter')));
    // reopen the saved file
    await page.evaluate(async (x) => { window.markDocumentClean(); await window.importFile(new File([x], 'saved.xml', { type: 'text/xml' })); }, xml);
    await settle();
    const second = await blocks();
    ok(`${kind}: the reopened document has the same blocks`, JSON.stringify(second) === JSON.stringify(first), { first, second });
    const xml2 = await page.evaluate(() => window.exportCurrentDocumentXml());
    ok(`${kind}: and saves the same body again`, xml2.slice(xml2.indexOf('<bodymatter')) === xml.slice(xml.indexOf('<bodymatter')));
  }
} catch (e) { failures.push({ name: 'suite', detail: String((e && e.stack) || e) }); console.error(e); }
await browser.close();
console.log(`\n=== Empty Contents / Index entry survives save and reopen [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
