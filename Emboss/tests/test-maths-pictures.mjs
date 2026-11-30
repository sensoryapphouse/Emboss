// R16b (fable-review-11nov.md; Paul, 13 Nov 2026): equations drawn as still pictures, the live MathLive field made only when needed.
// Behind a switch that is OFF unless asked: the setting `mathsAsPictures`, turned on by a ?mathpics=1 link (?mathpics=0 turns it off).
//
//   OFF   nothing changes: every equation is a live <math-field>, no picture anywhere.
//   ON    an equation is a `.math-pic` (browser MathML, role img, a name, focusable) inside its usual `.math-embed`; the maths textbook
//         (825 equations) opens with pictures, and its braille is byte-identical to the switch-off braille.
//         A click, Enter, or the arrow keys reaching a picture make the live field with the caret in it; typing changes the braille and
//         the picture; the field becomes a picture again once the caret has moved well away; saving, reopening, undo, copy and paste
//         keep every equation; the explanation bar explains a picture the keyboard is on; axe (light and dark) finds nothing.
//
// Usage: node Emboss/scripts/serve.mjs 8173 &   then   node Emboss/tests/test-maths-pictures.mjs 8173
// Chrome by default; EMBOSS_ENGINE=webkit|firefox for another engine. Needs a served build; run-all-tests.mjs lists it as "browser (not run)".
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const BASE = `http://localhost:${PORT}`;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOOK = path.resolve(HERE, '../web/test_samples/9781946636171NIMAS.xml');
const AXE = path.resolve(HERE, 'vendor/axe-core/axe.min.js');
const engine = LABELS[ENGINE];

let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail !== '' ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};

// six paragraphs; equations in the 1st, 2nd and 6th (the 6th is far from the 1st: more than one paragraph away from the caret)
const DOC = '<html><body>'
  + '<p>Alpha <math><mi>a</mi><mo>+</mo><mi>b</mi></math> omega.</p>'
  + '<p>Beta <math><msup><mi>x</mi><mn>2</mn></msup></math> psi.</p>'
  + '<p>Gamma text only.</p><p>Delta text only.</p><p>Epsilon text only.</p>'
  + '<p>Zeta <math><mfrac><mn>1</mn><mn>2</mn></mfrac></math> end.</p>'
  + '</body></html>';

const browser = await launchBrowser({}, ENGINE);
const errors = [];
async function openEditor(query, colorScheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme });
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('emboss-settings')) localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en' })); } catch {} });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/web/editor/index.html${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.importFile === 'function' && document.getElementById('editor'), null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  return { ctx, page };
}
const loadDoc = async (page, html = DOC) => {
  await page.evaluate(async (h) => { window.markDocumentClean(); await window.importFile(new File([h], 't.html')); }, html);
  await page.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length >= 3, null, { timeout: 30000 });
  await page.waitForTimeout(900);
};
const settle = async (page, ms = 1500) => { await page.waitForFunction(() => window.renderIsIdle?.() !== false, null, { timeout: 120000 }).catch(() => {}); await page.waitForTimeout(ms); };
const counts = (page) => page.evaluate(() => ({
  embeds: document.querySelectorAll('#editor .math-embed').length,
  fields: document.querySelectorAll('#editor math-field').length,
  pics: document.querySelectorAll('#editor .math-pic').length,
  pending: document.querySelectorAll('#editor .math-pending').length,
}));
const embedState = (page) => page.evaluate(() => [...document.querySelectorAll('#editor .math-embed')].map((e) => ({ field: !!e.querySelector('math-field'), pic: !!e.querySelector('.math-pic'), latex: e.getAttribute('data-latex') })));
const inMath = (page) => page.evaluate(() => { const a = document.activeElement; return !!(a && (a.tagName === 'MATH-FIELD' || a.closest?.('math-field'))); });
const caretToStartOfParagraph = (page, n) => page.evaluate((i) => {
  const p = document.querySelectorAll('#editor > p')[i];
  const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let t = w.nextNode();
  while (t && t.parentElement.closest('.math-embed')) t = w.nextNode();
  document.getElementById('editor').focus();
  const r = document.createRange(); r.setStart(t, 0); r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}, n);
const brf = (page) => page.evaluate(() => String(window.lastBrf || ''));

try {
  // ---------- switch OFF: nothing changes
  {
    const { ctx, page } = await openEditor('');
    await loadDoc(page);
    await page.waitForFunction(() => document.querySelectorAll('#editor math-field').length === 3, null, { timeout: 30000 }).catch(() => {});
    const c = await counts(page);
    ok(`${engine}: switch off - every equation is a live field, no picture`, c.embeds === 3 && c.fields === 3 && c.pics === 0, c);
    ok(`${engine}: switch off - the setting is false`, await page.evaluate(() => JSON.parse(localStorage.getItem('emboss-settings') || '{}').mathsAsPictures !== true));
    await ctx.close();
  }

  // ---------- switch ON, a small document
  let briefOff = '';
  {
    const { ctx, page } = await openEditor('');
    await loadDoc(page);
    await settle(page);
    briefOff = await brf(page);
    await ctx.close();
  }
  {
    const { ctx, page } = await openEditor('?mathpics=1');
    ok(`${engine}: ?mathpics=1 turns the setting on (and keeps it)`, await page.evaluate(() => JSON.parse(localStorage.getItem('emboss-settings') || '{}').mathsAsPictures === true));
    await loadDoc(page);
    await settle(page);
    let c = await counts(page);
    ok(`${engine}: switch on - each equation is a picture and nothing is a live field`, c.embeds === 3 && c.pics === 3 && c.fields === 0, c);
    const info = await page.evaluate(() => [...document.querySelectorAll('#editor .math-embed')].map((e) => {
      const p = e.querySelector('.math-pic');
      return { role: p?.getAttribute('role'), tab: p?.tabIndex, name: p?.getAttribute('aria-label') || '', mathml: !!p?.querySelector('math'), latex: e.getAttribute('data-latex'), inEmbed: p?.parentElement === e };
    }));
    ok(`${engine}: a picture is MathML drawn by the browser, in its .math-embed, with data-latex`, info.every((i) => i.mathml && i.inEmbed && i.latex), info);
    ok(`${engine}: a picture has role img, is focusable, and has a name starting "Equation"`, info.every((i) => i.role === 'img' && i.tab === 0 && /^Equation/.test(i.name) && i.name.length > 10), info);
    ok(`${engine}: a picture is named with MathLive's speech for the equation ("squared", "half"), not the LaTeX`, /squared/.test(info[1].name) && /half|over/.test(info[2].name) && !/\\/.test(info.map((i) => i.name).join(' ')), info.map((i) => i.name));
    ok(`${engine}: the braille is identical with pictures`, (await brf(page)) === briefOff && briefOff.length > 20, { off: briefOff.slice(0, 80), on: (await brf(page)).slice(0, 80) });
    // the picture is the same size as the field, near enough
    const picBox = await page.evaluate(() => { const r = document.querySelector('#editor .math-pic').getBoundingClientRect(); return { w: r.width, h: r.height }; });
    {
      const { ctx: c2, page: p2 } = await openEditor('');
      await loadDoc(p2);
      await p2.waitForFunction(() => document.querySelectorAll('#editor math-field').length === 3);
      await p2.waitForTimeout(800);
      const fBox = await p2.evaluate(() => { const r = document.querySelector('#editor math-field').getBoundingClientRect(); return { w: r.width, h: r.height }; });
      console.log(`  ${engine}: first equation: picture ${Math.round(picBox.w)} x ${Math.round(picBox.h)}, live field ${Math.round(fBox.w)} x ${Math.round(fBox.h)}`);
      ok(`${engine}: a picture is about as big as the live field (within 40 % of the width and 12 px of the height)`, Math.abs(picBox.w - fBox.w) < 0.4 * fBox.w && Math.abs(picBox.h - fBox.h) < 12, { picBox, fBox });
      await c2.close();
    }

    // click -> live field, caret in it
    await page.click('#editor .math-embed >> nth=0');
    await page.waitForTimeout(500);
    c = await counts(page);
    ok(`${engine}: a click on a picture makes its field, with the caret in it`, (await inMath(page)) && (await embedState(page))[0].field && !(await embedState(page))[0].pic, c);
    ok(`${engine}: ...and the explanation bar explains the equation`, await page.evaluate(() => { const t = document.getElementById('ruleInfoBody').textContent; return t.length > 3 && !/Click a word in either panel/.test(t); }), await page.evaluate(() => document.getElementById('ruleInfoBody').textContent.slice(0, 120)));

    // type in it: the braille and (after it is left) the picture change
    await page.keyboard.press('End');
    await page.keyboard.type('c');
    await page.waitForTimeout(1500);
    await settle(page);
    const brfEdited = await brf(page);
    ok(`${engine}: typing in the live field changes the braille`, brfEdited !== briefOff, brfEdited.slice(0, 80));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    // the caret goes far away: paragraph 5 (Epsilon); the first equation becomes a picture again, showing the edited equation
    await caretToStartOfParagraph(page, 4);
    await page.waitForFunction(() => !!document.querySelector('#editor .math-embed .math-pic') && !document.querySelector('#editor .math-embed:first-of-type math-field'), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(800);
    const st = await embedState(page);
    ok(`${engine}: once the caret is well away the edited equation is a picture again`, st[0].pic && !st[0].field, st);
    ok(`${engine}: ...and it shows the edited equation (data-latex and picture)`, await page.evaluate(() => { const e = document.querySelector('#editor .math-embed'); return /c/.test(e.getAttribute('data-latex') || '') && /c/.test(e.querySelector('.math-pic')?.textContent || ''); }), await embedState(page));

    // the arrow keys move through and past equations exactly as with live fields (the same caret trace, Right x 14 then Down x 6, switch off and on)
    const trace = async (pg) => {
      await caretToStartOfParagraph(pg, 0);
      await pg.waitForTimeout(900);
      const out = [];
      const at = () => pg.evaluate(() => { const s = getSelection(); const a = s.anchorNode; const ps = [...document.querySelectorAll('#editor > p')]; const pi = ps.findIndex((p) => p.contains(a)); const m = document.activeElement && (document.activeElement.tagName === 'MATH-FIELD'); return `${pi}:${a && a.nodeType === 3 ? a.textContent.slice(0, 5) : a && a.nodeName}:${s.anchorOffset}${m ? ':M' : ''}`; });
      for (let i = 0; i < 14; i++) { await pg.keyboard.press('ArrowRight'); await pg.waitForTimeout(60); out.push(await at()); }
      for (let i = 0; i < 6; i++) { await pg.keyboard.press('ArrowDown'); await pg.waitForTimeout(80); out.push(await at()); }
      return out;
    };
    const traceOn = await trace(page);
    {
      const { ctx: c3, page: p3 } = await openEditor('?mathpics=0');
      await loadDoc(p3);
      await settle(p3);
      const traceOff = await trace(p3);
      ok(`${engine}: the arrow keys (Right x 14, Down x 6) move the caret exactly as with live fields`, JSON.stringify(traceOn) === JSON.stringify(traceOff), { on: traceOn.join(' '), off: traceOff.join(' ') });
      await c3.close();
    }
    await page.waitForTimeout(1200);
    const st2 = await embedState(page);
    ok(`${engine}: after the walk (caret near the end) the first equation, far away, is a picture and the last, beside the caret, is live`, st2[0].pic && !st2[0].field && st2[2].field, st2);

    // Enter on a focused picture (Tab/focus alone must not build the field)
    await caretToStartOfParagraph(page, 4);
    await page.waitForTimeout(1500);
    const far = await page.evaluate(() => { const p = document.querySelectorAll('#editor .math-embed .math-pic')[0]; if (!p) return false; p.focus(); return document.activeElement === p; });
    await page.waitForTimeout(400);
    ok(`${engine}: a picture can be given the keyboard focus, and stays a picture (reachable by Tab)`, far && (await page.evaluate(() => document.activeElement?.classList.contains('math-pic'))), await counts(page));
    ok(`${engine}: ...and the explanation bar explains the picture the keyboard is on`, await page.evaluate(() => { const t = document.getElementById('ruleInfoBody').textContent; return t.length > 3 && !/Click a word in either panel/.test(t); }), await page.evaluate(() => document.getElementById('ruleInfoBody').textContent.slice(0, 120)));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => { const a = document.activeElement; return !!(a && (a.tagName === 'MATH-FIELD' || a.closest?.('math-field'))); }, null, { timeout: 4000 }).catch(() => {});
    ok(`${engine}: Enter on a picture makes the live field with the caret in it`, await inMath(page), await counts(page));
    await page.keyboard.press('Escape');

    // save: every equation is in the saved file; reopen keeps them
    await caretToStartOfParagraph(page, 4);
    await page.waitForTimeout(500);
    const xml = await page.evaluate(() => window.exportCurrentDocumentXml());
    const nMath = (xml.match(/<m:math\b|<math\b/g) || []).length;
    ok(`${engine}: saving keeps every equation (3 in the file)`, nMath === 3, nMath);
    ok(`${engine}: ...with the edit`, /<m:mi>c<\/m:mi>|<mi>c<\/mi>/.test(xml), xml.slice(xml.indexOf('<m:math'), xml.indexOf('<m:math') + 200));
    await page.evaluate(async (x) => { window.markDocumentClean(); await window.importFile(new File([x], 'back.xml')); }, xml);
    await page.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length === 3, null, { timeout: 20000 });
    await page.waitForTimeout(800);
    c = await counts(page);
    ok(`${engine}: reopening the saved file gives the three equations (pictures, but those beside the caret, which are live)`, c.embeds === 3 && c.pics >= 1 && c.pics + c.fields === 3, c);
    ok(`${engine}: ...with the same braille as before saving`, (await brf(page)) === brfEdited || (await page.evaluate(() => String(window.lastBrf || ''))).replace(/\s+/g, '') === brfEdited.replace(/\s+/g, ''), { a: (await brf(page)).slice(0, 80), b: brfEdited.slice(0, 80) });

    // undo: type in the second equation, leave it (picture again), undo -> the picture goes back
    await page.click('#editor .math-embed >> nth=1');
    await page.waitForTimeout(400);
    await page.keyboard.press('End');
    await page.keyboard.type('7');
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await caretToStartOfParagraph(page, 4);
    await page.waitForTimeout(1500);
    const edited = await page.evaluate(() => document.querySelectorAll('#editor .math-embed')[1].getAttribute('data-latex'));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await page.waitForTimeout(800);
    const undone = await page.evaluate(() => { const e = document.querySelectorAll('#editor .math-embed')[1]; return { latex: e.getAttribute('data-latex'), pic: !!e.querySelector('.math-pic'), text: e.querySelector('.math-pic')?.textContent }; });
    ok(`${engine}: undo takes the typed digit out again, in the picture too`, /7/.test(edited) && !/7/.test(undone.latex || '') && (!undone.pic || !/7/.test(undone.text || '')), { edited, undone });

    // copy and paste of an equation: select everything, copy, paste at the end -> the equations are doubled
    await page.evaluate(() => document.getElementById('editor').focus());
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
    await page.waitForTimeout(500);
    const cp = await page.evaluate(async () => {
      const ed = document.getElementById('editor');
      const dt = new DataTransfer();
      const evc = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true });
      if (!evc.clipboardData || !evc.clipboardData.types.length) Object.defineProperty(evc, 'clipboardData', { value: dt });
      ed.dispatchEvent(evc);
      const types = [...dt.types];
      const last = ed.lastElementChild; const r = document.createRange(); r.selectNodeContents(last); r.collapse(false);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      const evp = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      if (!evp.clipboardData || !evp.clipboardData.types.length) Object.defineProperty(evp, 'clipboardData', { value: dt });
      ed.dispatchEvent(evp);
      await new Promise((res) => setTimeout(res, 1200));
      return { types, embeds: document.querySelectorAll('#editor .math-embed').length, pics: document.querySelectorAll('#editor .math-pic').length };
    });
    ok(`${engine}: copy and paste of equations doubles them (3 -> 6), the copies being pictures`, cp.embeds === 6 && cp.pics >= 3, cp);
    await ctx.close();
  }

  // ---------- the maths textbook with pictures
  {
    const { ctx, page } = await openEditor('?mathpics=1');
    const t0 = Date.now();
    await page.setInputFiles('#loadFileInput', BOOK);
    await page.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length >= 800, null, { timeout: 180000 });
    await settle(page, 2500);
    const brfOn = await brf(page);
    const c = await counts(page);
    console.log(`  ${engine}: the textbook with pictures: ${c.embeds} equations, ${c.pics} pictures, ${c.fields} fields, braille ${brfOn.length} bytes, ${Math.round((Date.now() - t0) / 1000)} s`);
    ok(`${engine}: the textbook opens with 825 equations, all pictures, no live field`, c.embeds >= 800 && c.pics === c.embeds && c.fields === 0, c);
    const names = await page.evaluate(() => [...document.querySelectorAll('#editor .math-pic')].filter((p) => !/^Equation/.test(p.getAttribute('aria-label') || '') || p.tabIndex !== 0 || p.getAttribute('role') !== 'img').length);
    ok(`${engine}: every picture of the textbook has a name, role img and is focusable`, names === 0, names);
    // axe, light and dark
    await page.addScriptTag({ path: AXE });
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(500);
      const v = await page.evaluate(async () => {
        const r = await window.axe.run(document.getElementById('editor'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
        return r.violations.map((x) => ({ id: x.id, n: x.nodes.length, first: x.nodes[0] && x.nodes[0].target.join(' ') + ' - ' + (x.nodes[0].any[0]?.message || x.nodes[0].failureSummary || '').slice(0, 120) }));
      });
      ok(`${engine}: axe finds nothing to fix in a page of pictures [${scheme}]`, v.length === 0, v);
    }
    await ctx.close();
    // the same book with the switch off: the same braille
    const off = await openEditor('?mathpics=0');
    await off.page.setInputFiles('#loadFileInput', BOOK);
    await off.page.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length >= 800, null, { timeout: 300000 });
    await settle(off.page, 3000);
    const brfOff = await brf(off.page);
    ok(`${engine}: the textbook's braille is byte-identical with the switch off and on (${brfOff.length} bytes)`, brfOff === brfOn && brfOn.length > 10000, { off: brfOff.length, on: brfOn.length });
    await off.ctx.close();

    // R16c (Paul, 13 Nov 2026): no link at all - the book still opens with pictures (more than 30 equations at once), the braille is the same, a small document opened after it
    // has live fields, and the big book again has pictures (each load decides for itself). ?mathpics=0 holds a book to live fields; ?mathpics=auto clears a forced choice.
    const auto = await openEditor('');
    ok(`${engine}: R16c - no link: the setting is automatic (not forced on)`, await auto.page.evaluate(() => JSON.parse(localStorage.getItem('emboss-settings') || '{}').mathsAsPictures !== true));
    await auto.page.setInputFiles('#loadFileInput', BOOK);
    await auto.page.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length >= 800, null, { timeout: 180000 });
    await settle(auto.page, 2500);
    const ca = await counts(auto.page);
    ok(`${engine}: R16c - the textbook opens with pictures by default (${ca.pics} pictures, ${ca.fields} fields)`, ca.embeds >= 800 && ca.pics === ca.embeds && ca.fields === 0, ca);
    const brfAuto = await brf(auto.page);
    ok(`${engine}: R16c - the textbook's braille is byte-identical in the automatic case (${brfAuto.length} bytes)`, brfAuto === brfOff, { auto: brfAuto.length, off: brfOff.length });
    await loadDoc(auto.page);
    await auto.page.waitForFunction(() => document.querySelectorAll('#editor math-field').length === 3, null, { timeout: 30000 }).catch(() => {});
    const cs = await counts(auto.page);
    ok(`${engine}: R16c - a small document opened after the book has live fields, no pictures`, cs.embeds === 3 && cs.fields === 3 && cs.pics === 0, cs);
    await auto.page.evaluate(async () => { window.markDocumentClean(); });
    await auto.page.setInputFiles('#loadFileInput', BOOK);
    await auto.page.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length >= 800, null, { timeout: 180000 });
    await settle(auto.page, 2500);
    const cb = await counts(auto.page);
    ok(`${engine}: R16c - the book opened again after the small document has pictures again`, cb.pics === cb.embeds && cb.fields === 0, cb);
    await auto.ctx.close();
    const hold = await openEditor('?mathpics=0');
    await hold.page.setInputFiles('#loadFileInput', BOOK);
    await hold.page.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length >= 800, null, { timeout: 180000 });
    await settle(hold.page, 3000);
    const ch = await counts(hold.page);
    ok(`${engine}: R16c - ?mathpics=0 keeps the book to live fields (R16a's chunks), no picture`, ch.pics === 0 && ch.embeds >= 800, ch);
    await hold.ctx.close();
  }

  ok(`${engine}: no page errors`, errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(`\n=== Maths as pictures [${engine}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
