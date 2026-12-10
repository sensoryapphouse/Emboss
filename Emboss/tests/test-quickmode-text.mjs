// F12-2 (Paul, 10 Dec 2026, the feedback of 9 Dec): Quick Mode has no "Type or paste text" box any more (R7's box is removed everywhere,
// phones included). This replaces R7's test of that box. Checked, on a computer window and a phone screen (375 x 812):
//  - there is no Type or paste text button and no text box; Choose file is there;
//  - a .txt file still brailles (the route the typed text used to take);
//  - a text kept by the old box in the tab's session is not shown or used.
// Chrome and WebKit (EMBOSS_ENGINE for one). Usage: node Emboss/scripts/serve.mjs 8137 &   then   node Emboss/tests/test-quickmode-text.mjs [port]
import { launchBrowser, ENGINE, ENGINE_SET, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0; const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push(name); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const engines = ENGINE_SET ? [ENGINE] : ['chrome', 'webkit'];
for (const key of engines) {
  const engine = LABELS[key];
  const browser = await launchBrowser({}, key);
  for (const [where, viewport] of [['computer', { width: 1280, height: 800 }], ['phone', { width: 375, height: 812 }]]) {
    const ctx = await browser.newContext({ viewport, ...(where === 'phone' ? { isMobile: key !== 'firefox', hasTouch: true } : {}) });
    await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: true, mode: 'ukaaf', grade: 'g2', uiLanguage: 'en' })); sessionStorage.setItem('emboss-typed-text', 'Old typed words.'); } catch {} });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    try {
      await page.goto(`http://localhost:${PORT}/web/index.html`, { waitUntil: 'load' });
      await page.waitForFunction(() => /Ready|braille/i.test(document.getElementById('status')?.textContent || ''), null, { timeout: 60000 });
      const ui = await page.evaluate(() => ({
        typeBtn: !!document.getElementById('typeBtn'),
        typeBox: !!document.querySelector('#typePanel, #typeText') || [...document.querySelectorAll('textarea')].some((t) => !t.closest('dialog')),   // the Settings dialog's acronym list is not it
        typeWords: /Type or paste/i.test(document.body.innerText),
        choose: !!document.getElementById('chooseBtn') && getComputedStyle(document.getElementById('chooseBtn')).display !== 'none',
        oldText: document.body.innerText.includes('Old typed words.'),
      }));
      ok(`${engine} ${where}: no Type or paste text button`, !ui.typeBtn && !ui.typeWords, ui);
      ok(`${engine} ${where}: no text box`, !ui.typeBox, ui);
      ok(`${engine} ${where}: Choose file is there`, ui.choose, ui);
      ok(`${engine} ${where}: text kept by the old box is not shown`, !ui.oldText, ui);
      await page.setInputFiles('#fileInput', { name: 'words.txt', mimeType: 'text/plain', buffer: Buffer.from('Plain words.\n\nA second paragraph.') });
      await page.waitForFunction(() => !document.getElementById('result')?.hidden && (window.lastBrf || '').length > 0, null, { timeout: 60000 }).catch(() => {});
      const brf = await page.evaluate(() => window.lastBrf || '');
      ok(`${engine} ${where}: a .txt file still brailles`, /,PLA9 _WS4/.test(brf.replace(/\s+/g, ' ')) || /PLA9/.test(brf), brf.slice(0, 200));
      ok(`${engine} ${where}: no page errors`, errors.length === 0, errors);
    } catch (e) { failures.push(`${engine} ${where}: exception`); console.error(e); }
    await ctx.close();
  }
  await browser.close();
}
console.log(`\nQuick Mode, no typed text [${engines.map((k) => LABELS[k]).join(', ')}]: ${pass} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
