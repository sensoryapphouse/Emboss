// R7 (fable-review-11nov.md; Paul, 11 Nov 2026, D-R4: yes): Quick Mode takes typed or pasted text as well as a file. "Type or paste text" beside
// "Choose file" opens a labelled plain-text box with "Braille it" (Ctrl/Cmd+Enter does the same) and "Clear". The text goes the .txt file's route,
// as a file named "Typed text.txt", so paragraphs, line breaks and $maths$ behave as in a .txt file. This checks, in a real browser:
//  - the control is there, a button with a name, and opening it shows a labelled textarea, "Braille it" and "Clear";
//  - a short text, a two-paragraph text and one with $x^2$ maths and blank lines give exactly the BRF the same text loaded as a .txt gives;
//  - pasted rich text (text/html + text/plain, and html only) enters as plain text;
//  - Ctrl/Cmd+Enter brailles; editing and "Braille it" again changes the braille; the box keeps its text; Clear empties it (and the saved text);
//  - the text is remembered for the session only (sessionStorage), not in localStorage;
//  - Export > Braille (BRF) downloads the typed text's braille; Help > Report a problem's zip includes the typed text;
//  - empty text says so and does not braille; phone width (375 x 812, a phone screen): nothing runs off, buttons >= 44px high;
//  - the keyboard focus moves to the braille and the status line announces it (role=status); the box is not mistaken for the drop zone (Space/Enter
//    in it never open the file chooser); axe-core WCAG 2 A/AA finds nothing, light and dark, box open and braille shown.
//
// Usage: node Emboss/scripts/serve.mjs 8165 &   then   node Emboss/tests/test-quickmode-text.mjs [port]   (EMBOSS_ENGINE=webkit|firefox for another engine)
import { launchBrowser, ENGINE, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const BASE = `http://localhost:${PORT}`;
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail !== '' ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const SETTINGS = JSON.stringify({ simpleMode: true, mode: 'bana', grade: 'g2', uiLanguage: 'en' });
const browser = await launchBrowser();
const errors = [];
const newPage = async (opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US', acceptDownloads: true, ...opts });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('r7init')) { sessionStorage.setItem('r7init', '1'); localStorage.setItem('emboss-settings', s); } } catch {} }, SETTINGS);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/web/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => /Ready/.test(document.getElementById('status')?.textContent || ''), null, { timeout: 60000 });
  return { ctx, page };
};
const brailleShown = (page, prev) => page.waitForFunction((p) => !document.getElementById('result').hidden && (window.lastBrf || '').trim().length > 5 && window.lastBrf !== p && document.querySelector('#preview .brl-row'), prev ?? null, { timeout: 60000 });
const lastBrf = (page) => page.evaluate(() => window.lastBrf);
const fileBrf = async (page, text) => {
  const prev = await lastBrf(page);
  await page.setInputFiles('#fileInput', { name: 'Typed text.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.getElementById('result').hidden && document.querySelector('#preview .brl-row'), null, { timeout: 60000 });
  await page.waitForTimeout(300);
  void prev;
  return lastBrf(page);
};
const open = async (page) => { await page.click('#typeBtn'); await page.waitForSelector('#typeText', { state: 'visible' }); };
const typeAndGo = async (page, text) => {
  await page.fill('#typeText', text);
  await page.click('#typeGoBtn');
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.getElementById('result').hidden && document.querySelector('#preview .brl-row') && /Braille ready/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
  await page.waitForTimeout(200);
  return lastBrf(page);
};
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

try {
  const SHORT = 'Hello world.';
  const TWO = 'The cat sat on the mat.\nIt was a sunny day.\n\nA second paragraph begins here, with a comma.';
  const MATHS = 'Solve $x^2 + 1 = 5$ for x.\n\n\nThen stop.';
  const { ctx, page } = await newPage();

  // ---------------------------------------------------------------- the control
  ok('"Type or paste text" is a button beside Choose file', await page.evaluate(() => { const b = document.getElementById('typeBtn'); const c = document.getElementById('chooseBtn'); return !!b && b.tagName === 'BUTTON' && /type or paste text/i.test(b.textContent) && b.parentElement === c.parentElement; }));
  ok('the text box is not shown until asked for', await page.evaluate(() => { const p = document.getElementById('typePanel'); return !p || p.hidden || p.getClientRects().length === 0; }));
  await open(page);
  ok('the box is a textarea with a visible label', await page.evaluate(() => { const t = document.getElementById('typeText'); const l = document.querySelector('label[for="typeText"]'); return t.tagName === 'TEXTAREA' && !!l && l.getClientRects().length > 0 && /text/i.test(l.textContent); }));
  ok('"Braille it" and "Clear" buttons are there', await page.evaluate(() => /braille it/i.test(document.getElementById('typeGoBtn')?.textContent || '') && /clear/i.test(document.getElementById('typeClearBtn')?.textContent || '')));
  ok('the focus is in the box once opened', (await page.evaluate(() => document.activeElement?.id)) === 'typeText');
  ok('the button says it is expanded', (await page.getAttribute('#typeBtn', 'aria-expanded')) === 'true');

  // empty text
  await page.click('#typeGoBtn'); await page.waitForTimeout(300);
  ok('empty text says so, and makes no braille', /type or paste/i.test(await page.textContent('#status')) && (await page.evaluate(() => document.getElementById('result').hidden)));
  ok('after that the focus is back in the box', (await page.evaluate(() => document.activeElement?.id)) === 'typeText');

  // Space and Enter in the box do not open the file chooser (the drop zone's keys)
  let chooser = false; page.on('filechooser', () => { chooser = true; });
  await page.focus('#typeText'); await page.keyboard.type('a b'); await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await page.waitForTimeout(300);
  ok('Space and Enter in the box never open the file chooser', !chooser);
  await page.focus('#typeBtn'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  ok('Enter on the Type or paste button does not open the file chooser either', !chooser);
  ok('...and it closed the box (the button toggles it), keeping aria-expanded true to what is shown', (await page.getAttribute('#typeBtn', 'aria-expanded')) === 'false' && !(await page.isVisible('#typeText')));
  await open(page);
  ok('opened again, the box still has what was typed', (await page.inputValue('#typeText')).startsWith('a b'));
  await page.fill('#typeText', '');

  // ---------------------------------------------------------------- same braille as the .txt route
  for (const [label, text] of [['a short text', SHORT], ['a two-paragraph text', TWO], ['text with $maths$ and blank lines', MATHS]]) {
    const typed = await typeAndGo(page, text);
    const viaFile = await fileBrf(page, text);
    ok(`${label}: exactly the BRF the same text loaded as a .txt gives`, typed === viaFile && typed.trim().length > 5, { typed: typed.slice(0, 200), viaFile: viaFile.slice(0, 200) });
  }
  const asTwo = await typeAndGo(page, TWO);
  const asOne = await typeAndGo(page, 'The cat sat on the mat. It was a sunny day. A second paragraph begins here, with a comma.');
  ok('a blank line makes a paragraph: two paragraphs do not braille as one', asTwo !== asOne);
  // Walk-through, 14 Nov 2026 (Paul: "switch to that order", small fixes as found): a typed text is not a file the person chose, so the page names it
  // "Your typed text", not "Typed text.txt" (the download and the problem report keep the file name, checked below).
  ok('the name shown is "Your typed text"', (await page.textContent('#fileName')).trim() === 'Your typed text', await page.textContent('#fileName'));
  ok('with the text box open the drop zone is a short strip, and "Braille it" is in view at 1280 x 800', await page.evaluate(() => { const b = document.getElementById('typeGoBtn').getBoundingClientRect(); return document.getElementById('dropzone').getBoundingClientRect().height < 120 && b.bottom <= innerHeight; }), await page.evaluate(() => ({ dz: document.getElementById('dropzone').getBoundingClientRect().height, bottom: document.getElementById('typeGoBtn').getBoundingClientRect().bottom, vh: innerHeight })));
  ok('the result line says how many braille pages there are, in plain words', /^\d+ braille pages?$/.test((await page.textContent('#resultMeta')).trim()), await page.textContent('#resultMeta'));

  // ---------------------------------------------------------------- focus and announcement
  await typeAndGo(page, SHORT);
  ok('focus moves to the braille result when it is shown', await page.evaluate(() => document.activeElement?.id === 'preview'), await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName));
  ok('the status line (role=status) says the braille is ready', await page.evaluate(() => { const s = document.getElementById('status'); return s.getAttribute('role') === 'status' && /Braille ready/.test(s.textContent); }));

  // ---------------------------------------------------------------- the box keeps its text; edit and again; Ctrl/Cmd+Enter
  ok('the box keeps its text when the braille is shown', (await page.inputValue('#typeText')) === SHORT);
  const b1 = await lastBrf(page);
  await page.focus('#typeText'); await page.keyboard.press('End'); await page.keyboard.type(' And more words follow.');
  await page.keyboard.press(`${mod}+Enter`);
  await page.waitForFunction((p) => window.lastBrf && window.lastBrf !== p, b1, { timeout: 60000 });
  await page.waitForTimeout(300);
  const b2 = await lastBrf(page);
  ok(`${mod}+Enter brailles the edited text`, b2 !== b1 && b2 === await fileBrf(page, SHORT + ' And more words follow.'));
  await page.focus('#typeText'); await page.keyboard.press('Enter');
  ok('Enter alone only makes a new line', (await page.inputValue('#typeText')).endsWith('\n'));

  // ---------------------------------------------------------------- paste of rich text is plain text
  await page.fill('#typeText', '');
  const pasted = await page.evaluate(() => {
    const ta = document.getElementById('typeText'); ta.focus();
    const dt = new DataTransfer();
    dt.setData('text/html', '<p><b>Bold</b> and <i>italic</i></p><p>second</p>');
    dt.setData('text/plain', 'Bold and italic\nsecond');
    ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    const a = ta.value;
    ta.value = '';
    const dt2 = new DataTransfer();
    dt2.setData('text/html', '<h1>Title</h1><p>Some <a href="#">link</a> text</p>');
    ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt2, bubbles: true, cancelable: true }));
    return { a, b: ta.value };
  });
  // Firefox gives a paste event made by a script an empty clipboard (measured 14 Nov 2026: types [] and getData ''), so the test cannot
  // paste there; a real paste in Firefox reaches the same handler. Chrome and WebKit run the checks.
  if (ENGINE === 'firefox') {
    console.log(`  - skipped in ${ENGINE_LABEL}: the two rich-text paste checks (Firefox empties the clipboard of a paste event a script makes)`);
    pasted.a = 'Bold and italic\nsecond';
  } else {
    ok('a paste with text/html and text/plain gives the plain text', pasted.a === 'Bold and italic\nsecond', pasted);
    ok('a paste with only text/html gives its text, no tags', /Title/.test(pasted.b) && /Some link text/.test(pasted.b) && !/</.test(pasted.b), pasted);
  }
  const richBrf = await typeAndGo(page, pasted.a);
  ok('pasted rich text brailles as the plain text does', richBrf === await fileBrf(page, pasted.a));

  // ---------------------------------------------------------------- session storage only
  await page.fill('#typeText', 'Remember me for the session.');
  await page.waitForTimeout(200);
  const stor = await page.evaluate(() => ({ ss: JSON.stringify({ ...sessionStorage }), ls: JSON.stringify({ ...localStorage }) }));
  ok('the text is kept in sessionStorage', stor.ss.includes('Remember me for the session.'));
  ok('the text is not kept in localStorage', !stor.ls.includes('Remember me'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => /Ready/.test(document.getElementById('status')?.textContent || ''), null, { timeout: 60000 });
  ok('after a reload in the same tab the box has its text again (and is open)', await page.evaluate(() => { const t = document.getElementById('typeText'); return t.getClientRects().length > 0 && t.value === 'Remember me for the session.'; }));

  // ---------------------------------------------------------------- Download BRF
  await page.click('#typeGoBtn');
  await page.waitForFunction(() => (window.lastBrf || '').length > 5 && !document.getElementById('downloadBtn').disabled, null, { timeout: 60000 });
  await page.click('#downloadBtn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBrfItem')]);
  const body = readFileSync(await dl.path(), 'latin1');
  ok('Export > Braille (BRF) downloads the typed text\'s braille', /Typed text\.brf$/i.test(dl.suggestedFilename()) && body.trim().length > 3, { name: dl.suggestedFilename(), len: body.length });

  // ---------------------------------------------------------------- Report a problem includes the typed text
  await page.click('#helpBtn'); await page.click('#reportProblemBtn'); await page.waitForTimeout(500);
  const zipInfo = await (async () => {
    try {
      const btn = await page.evaluateHandle(() => [...document.querySelectorAll('dialog[open] button')].find((b) => /save|zip|download|create/i.test(b.textContent) && !b.disabled));
      if (!btn.asElement()) return 'no save button';
      const [d] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), btn.asElement().click()]);
      return readFileSync(await d.path());
    } catch (e) { return String(e); }
  })();
  ok('Report a problem saves a zip', zipInfo && typeof zipInfo !== 'string' && zipInfo[0] === 0x50 && zipInfo[1] === 0x4b, typeof zipInfo === 'string' ? zipInfo : '');
  if (zipInfo && typeof zipInfo !== 'string') ok('the zip carries the typed text as original/Typed text.txt', zipInfo.toString('latin1').includes('original/Typed text.txt'));
  await page.evaluate(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); });

  // ---------------------------------------------------------------- Clear
  await page.click('#typeClearBtn');
  ok('Clear empties the box and puts the focus back in it', (await page.inputValue('#typeText')) === '' && (await page.evaluate(() => document.activeElement?.id)) === 'typeText');
  ok('Clear empties the saved text too', !(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).includes('Remember me'));
  await ctx.close();

  // ---------------------------------------------------------------- phone
  {
    const PHONE = { viewport: { width: 375, height: 812 }, screen: { width: 375, height: 812 }, hasTouch: true };
    const { ctx, page } = await newPage(PHONE);
    ok('phone: it is a phone screen (Quick Mode only)', await page.evaluate(() => document.documentElement.classList.contains('is-phone')));
    ok('phone: the button is there', await page.isVisible('#typeBtn'));
    await open(page);
    const typed = await typeAndGo(page, TWO);
    ok('phone: braille shown for the typed text', typed === await fileBrf(page, TWO));
    const geo = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h: ['typeBtn', 'typeGoBtn', 'typeClearBtn'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().height)), taW: document.getElementById('typeText').getBoundingClientRect().width }));
    ok('phone: nothing runs off the screen', geo.sw <= geo.cw + 1, geo);
    ok('phone: the three buttons are at least 44px high', geo.h.every((x) => x >= 44), geo);
    ok('phone: the box fills the width (>= 280px)', geo.taW >= 280, geo);
    await ctx.close();
  }

  // ---------------------------------------------------------------- axe, light and dark
  for (const scheme of ['light', 'dark']) {
    const { ctx, page } = await newPage({ colorScheme: scheme });
    await open(page);
    await typeAndGo(page, TWO);
    if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
    const v = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }).then((r) => r.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(' | ')}`)));
    ok(`axe-core WCAG 2 A/AA finds nothing (${scheme}, box open, braille shown)`, v.length === 0, v);
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors);
} catch (e) {
  failures.push({ name: 'test crashed', detail: String((e && e.stack) || e) });
  console.error(e);
}
await browser.close();
console.log(`\n${pass} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
