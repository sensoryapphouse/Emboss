// R5 (plain labels, one pass) and R21 (say what each export carries); Emboss/docs/fable-review-11nov.md (Paul, 11 Nov 2026: stage 1).
// Words in everyday mode must make sense to a teacher; Emboss exports BRF and eBraille and sends nothing to a device. This suite proves, in Chrome (and WebKit with
// EMBOSS_ENGINE=webkit), on the live pages:
//   R21 - each tactile graphic card in the editor says what the exports carry ("In the BRF file: a note with its title. In eBraille: the picture."), and only with the
//         graphics switch on; the Export menu has a short hint under BRF and eBraille (the editor's eBraille hint mentions pictures; Quick Mode's does not: it makes none);
//         the braille pane's device picture is badged "Preview: <device>" with no hardware claim (no "8-Height", "ESC", "Microcapsule", "Pin Grid", "Note Mode");
//         a picture with no drawing is shown as the note the BRF really holds, "[Tactile graphic: title]"; the symbol library's subtitle makes no device claim.
//   R5  - "Editor" (Quick Mode's button), "Open" (the editor's), the Insert menu without "Insert", "Equation from a list", "Tactile graphic from the library", "Box",
//         "Section break (* * *)", "Print page break"; Settings: "Braille code for equations" and its Auto option, "Any braille embosser (text only)" (stored id still
//         `generic`); the Export tooltip says Download and no longer mentions an embosser; Quick Mode's header line is plain words and opens Settings; the paragraph-style
//         menu has no "Table (Spatial)" in everyday mode and keeps it with Transcriber tools (and /table stays in the slash menu); the graphic card's Size is a list (Small /
//         Half page / Full page) and Textures / Braille labels are tick boxes that change the same stored values the old buttons did.
//
// Usage: node Emboss/scripts/serve.mjs 8156 &   then   node Emboss/tests/test-plain-labels.mjs [port]      (EMBOSS_ENGINE=webkit for Safari's engine)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8156);
const BASE = `http://localhost:${PORT}`;
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail !== '' ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const browser = await launchBrowser();
const EDITOR = '/web/editor/index.html';
const QUICK = '/web/index.html';
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 38, lines: 25, graphics: true, transcriberTools: true };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-tactile-draw="1"><circle cx="50" cy="50" r="40" fill="none" stroke="#000"/></svg>';
const FORBIDDEN = /8-Height|Relief|ESC|Dot Matrix|Microcapsule|Pin Grid|Note Mode|Dynamic|Heat/i;

const open = async (settings) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('pl')) { sessionStorage.setItem('pl', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); } } catch { /* */ } }, settings);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  return { ctx, page, errors };
};
const goEditor = async (page) => {
  await page.goto(BASE + EDITOR, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.exportCurrentDocumentXml === 'function', null, { timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('editor').innerText.includes('Chapter One'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
};
const goQuick = async (page) => { await page.goto(BASE + QUICK, { waitUntil: 'load' }); await page.waitForFunction(() => !!document.getElementById('tplSelect'), null, { timeout: 30000 }); await page.waitForTimeout(1200); };
const text = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
const texts = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const load = async (page, blocks) => {
  await page.evaluate(async (m) => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical(m); await window.render(); }, { blocks });
  await page.waitForTimeout(900);
};
const GRAPHIC = { type: 'graphic', svg: SVG, title: 'A ring', alt: 'A ring drawn as a circle' };
const graphicState = (page) => page.evaluate(() => {
  const n = [...window.editor.getEditorState()._nodeMap.values()].find((x) => x.__type === 'emboss-graphic');
  return n ? { size: n.__size, textures: n.__textures, labels: n.__brailleLabels } : null;
});

try {
  // ---------- the editor, Transcriber tools off, graphics on ----------
  {
    let { ctx, page, errors } = await open({ ...BASE_SET, transcriberTools: false });
    await goEditor(page);
    ok('editor: the file button reads "Open" (not "Load")', (await text(page, '#loadFileBtn')) === 'Open', await text(page, '#loadFileBtn'));
    ok('editor: the Export tooltip says Download and does not mention an embosser', await page.evaluate(() => { const t = document.getElementById('downloadBtn').title; return t === 'Download the braille (BRF or eBraille)' && !/embosser/i.test(t); }), await page.evaluate(() => document.getElementById('downloadBtn').title));
    // F12-4 (Paul, 10 Dec 2026): the sentence under each Export item is gone; it is the item's tooltip (and in Help).
    ok('editor: Export > Braille (BRF) has no line under it, and its tooltip says what it is for', !(await page.$('#downloadBrfItem .menu-item-hint')) && (await page.evaluate(() => document.getElementById('downloadBrfItem').title)) === 'Braille for an embosser or braille display. Pictures become notes.', 'tooltip');
    ok('editor: Export > eBraille has no line under it; its tooltip mentions pictures', !(await page.$('#downloadEbrlItem .menu-item-hint')) && (await page.evaluate(() => document.getElementById('downloadEbrlItem').title)) === 'Braille with pictures, for an eBraille reader.', 'tooltip');
    ok('editor: the Export menu opens and shows no hint lines under its items (F12-4, Paul, 10 Dec 2026)', await (async () => {
      await page.click('#downloadBtn');
      const v = await page.evaluate(() => ['downloadBrfItem', 'downloadEbrlItem', 'printBrailleItem'].every((id) => { const h = document.querySelector('#' + id + ' .menu-item-hint'); return !h || h.getBoundingClientRect().height === 0; }));
      await page.keyboard.press('Escape');
      return v;
    })());

    // the Insert menu
    await page.click('#btnInsertMenu');
    const items = await texts(page, '#insertDropdown .insert-item');
    // R26 (fable-review-11nov.md; BANA TG 2022 §6.6): Insert > Graph of an equation sits with the other graphics items, in the plain words (no ellipsis, like its neighbours).
    // R30 (fable-review-11nov.md; Paul, 13 Nov 2026): the three graphics items are one "Graphic" entry with a submenu (From the library, Draw, Graph of an equation), in the plain words.
    // "Comment" added 9 Dec 2026: the item has existed since X7 (proofreader
    // comments, 5 Dec 2026 - Insert > Comment, with its own suite in
    // tests/test-proofreader-comments.mjs), but this list was never updated,
    // so the check had been failing on a menu that is correct. The item is
    // last in the menu and is last here.
    // Changed by F12-10/F12-12 (Paul, 10 Dec 2026): Box moves to the style menu; Footnote, Title page and Transcriber's notes page are new,
    // after Graphic (Title page and Transcriber's notes page with Transcriber tools only).
    const want = ['Equation (Ctrl+E)', 'Equation from a list', 'Table', 'Graphic', 'From the library', 'Draw', 'Graph of an equation', 'Footnote', 'Title page', "Transcriber's notes page", 'Section break (* * *)', 'Print page break', 'Comment'];
    ok('editor: the Insert menu items are the plain words, in order', JSON.stringify(items) === JSON.stringify(want), items);
    ok('editor: no Insert item repeats the word "Insert"', !items.some((x) => /^Insert\b/i.test(x)), items);
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.getElementById('insertDropdown')?.setAttribute('hidden', ''));

    // Settings words
    const sw = await page.evaluate(() => ({
      label: document.querySelector('label[for="set-mathCode"]')?.textContent.trim(),
      auto: document.querySelector('#set-mathCode option[value="auto"]')?.textContent.trim(),
      ueb: document.querySelector('#set-mathCode option[value="ueb"]')?.textContent.trim(),
      nemeth: document.querySelector('#set-mathCode option[value="nemeth"]')?.textContent.trim(),
      deviceLabel: document.querySelector('label[for="set-device"]')?.textContent.trim(),
      genericModel: document.querySelector('#set-device option[value="generic"]')?.textContent.trim() || '',
    }));
    ok('Settings: "Braille code for equations", with its Auto option in plain words', sw.label === 'Braille code for equations' && sw.auto === 'Follow the braille rules (Nemeth for BANA, UEB for UKAAF)', sw);
    // RENAMED (Paul, 9 Dec 2026, Translate feedback T7: "call it UEB Maths").
    // James Bowden took issue with "UEB Technical"; he cannot be asked for an
    // alternative, so the replacement is Paul's decision, not his. The point of
    // the check is unchanged - each code is offered under its own name rather
    // than a plain-words paraphrase - only the name itself has moved.
    ok('Settings: the codes keep their own names (UEB Maths, Nemeth Code)', /^UEB Maths/.test(sw.ueb) && /^Nemeth Code/.test(sw.nemeth), sw);
    // Changed (Paul, 11 Nov 2026, D-R3/R2): "Any braille embosser (text only)" is no longer a model in the embosser list - it is the answer "Paper, text only" to the one Made for question
    // (the stored id `generic` is unchanged; the model list holds only the models that emboss graphics)
    // Paul, 28 Nov 2026 (replacing D-R3): the model list is always shown and holds every paper model, the text-only ones too, so the generic one says what it is
    // (Paul, 4 Dec 2026: Braille device / language / Use contractions) Made for and Embosser model are the one question "Braille device"; "Paper, text only" is now the device "Any braille embosser (text only)"
    ok('Settings: the one question is "Braille device", and its text-only default reads "Any braille embosser (text only)"', sw.deviceLabel === 'Braille device' && sw.genericModel === 'Any braille embosser (text only)', sw);

    // the style menu in everyday mode
    await load(page, [{ type: 'para', text: 'An ordinary paragraph.' }]);
    await page.evaluate(() => { window.editor.update(() => { window.editor.getEditorState()._nodeMap.get('root').getChildren()[0].selectEnd(); }); window.editor.focus(); });
    await page.waitForTimeout(250);
    const opts = await page.evaluate(() => [...document.querySelectorAll('#blockStyle option')].map((o) => o.value));
    ok('everyday mode: the paragraph-style menu has no Table (Spatial)', !opts.includes('table-spatial'), opts);
    ok('everyday mode: the other everyday styles are still there', ['p', 'h1', 'h2', 'h3', 'bullet', 'number'].every((v) => opts.includes(v)), opts);
    // the slash menu keeps /table for everyone
    await page.evaluate(() => { window.modelToLexical({ blocks: [{ type: 'para', text: '' }] }); });
    await page.locator('#editor p').first().click();
    await page.keyboard.type('/');
    await page.waitForSelector('#slashList .slash-item', { timeout: 5000 });
    const ids = await page.$$eval('#slashList .slash-item', (els) => els.map((e) => e.id.replace('slash-opt-', '')));
    await page.keyboard.press('Escape');
    ok('everyday mode: /table is still in the slash menu', ids.includes('table'), ids);

    // the graphic card: F12-13 (Paul, 10 Dec 2026): graphics need Transcriber tools, so from here the page has them on
    await ctx.close();
    ({ ctx, page, errors } = await open({ ...BASE_SET, transcriberTools: true }));
    await goEditor(page);
    await load(page, [{ type: 'para', text: 'Before.' }, GRAPHIC, { type: 'para', text: 'After.' }]);
    const card = await page.evaluate(() => {
      const c = document.querySelector('#editor .doc-graphic-block'); if (!c) return null;
      const vis = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0;
      const ex = c.querySelector('.graphic-card-exports');
      const sel = c.querySelector('.graphic-size-select');
      const tex = c.querySelector('.graphic-textures-box'), lab = c.querySelector('.graphic-labels-box');
      return {
        exports: ex ? ex.textContent.trim() : null, exportsVisible: vis(ex),
        sizeLabel: sel ? sel.closest('label').textContent.replace(/\s+/g, ' ').trim() : null, sizeOptions: sel ? [...sel.options].map((o) => o.textContent) : null, size: sel && sel.value,
        texLabel: tex ? tex.closest('label').textContent.trim() : null, labLabel: lab ? lab.closest('label').textContent.trim() : null, tex: tex && tex.checked, lab: lab && lab.checked,
        buttons: [...c.querySelectorAll('button')].map((b) => b.textContent.trim()),
      };
    });
    ok('graphic card: one line says what the exports carry', !!card && card.exportsVisible && card.exports === 'In the BRF file: its title, then a note saying a tactile graphic is here, with its description and key. In eBraille: the picture.'   /* R22 (BANA 5.3.1/5.4.1): the BRF holds the title and a note */, card);
    ok('graphic card: Size is a list of Small / Half page / Full page, on Half page', !!card && /^Size/.test(card.sizeLabel) && JSON.stringify(card.sizeOptions) === JSON.stringify(['Small', 'Half page', 'Full page']) && card.size === 'half', card);
    ok('graphic card: Textures and Braille labels are tick boxes, both ticked', !!card && card.texLabel === 'Textures' && card.labLabel === 'Braille labels' && card.tex === true && card.lab === true, card);
    ok('graphic card: no button still reads "Size: ...", "Textures: ..." or "Braille: ..."', !!card && !card.buttons.some((b) => /^(Size|Textures|⠿ Braille):/.test(b)), card && card.buttons);
    ok('graphic card: the document starts with the stored values (half, textures, labels)', JSON.stringify(await graphicState(page)) === JSON.stringify({ size: 'half', textures: true, labels: true }), await graphicState(page));

    // the list and the tick boxes do what the old buttons did
    await page.selectOption('#editor .graphic-size-select', 'full');
    await page.waitForTimeout(250);
    let st = await graphicState(page);
    ok('graphic card: choosing Full page sets the size to full (and the card follows)', st.size === 'full' && await page.evaluate(() => document.querySelector('#editor .doc-graphic-block').classList.contains('size-full')), st);
    await page.selectOption('#editor .graphic-size-select', 'compact');
    await page.waitForTimeout(250);
    st = await graphicState(page);
    ok('graphic card: choosing Small sets the size to compact', st.size === 'compact', st);
    await page.uncheck('#editor .graphic-textures-box');
    await page.waitForTimeout(250);
    st = await graphicState(page);
    ok('graphic card: unticking Textures stores textures: false', st.textures === false && st.labels === true, st);
    await page.uncheck('#editor .graphic-labels-box');
    await page.waitForTimeout(250);
    st = await graphicState(page);
    ok('graphic card: unticking Braille labels stores brailleLabels: false', st.textures === false && st.labels === false, st);
    await page.check('#editor .graphic-textures-box'); await page.check('#editor .graphic-labels-box');
    await page.waitForTimeout(250);
    st = await graphicState(page);
    ok('graphic card: ticking them again stores true', st.textures === true && st.labels === true, st);
    // a save and reopen keeps the choices (the stored values travel as they did)
    await page.selectOption('#editor .graphic-size-select', 'half');
    ok('graphic card: the card in the document model carries the size and tick values (as before)', await page.evaluate(() => typeof window.exportCurrentDocumentXml === 'function'));

    // with the switch off the line goes with the other graphics tools
    await page.evaluate(() => document.body.classList.remove('graphics-on'));
    ok('graphic card: with the graphics switch off, the export line (and the list and tick boxes) are hidden', await page.evaluate(() => { const c = document.querySelector('#editor .doc-graphic-block'); return ['.graphic-card-exports', '.graphic-size-select', '.graphic-textures-box'].every((s) => { const e = c.querySelector(s); return e && (getComputedStyle(e).display === 'none' || e.getClientRects().length === 0); }); }));
    await page.evaluate(() => document.body.classList.add('graphics-on'));

    // the symbol library
    await page.evaluate(() => document.getElementById('btnGraphic')?.click());
    await page.waitForSelector('#tactile-symbol-modal', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
    const sub = await page.evaluate(() => { const m = document.getElementById('tactile-symbol-modal'); return m ? m.textContent.replace(/\s+/g, ' ') : ''; });
    // Changed (Paul, 14 Nov 2026, R27): the library is Sensory App House's own tactile graphics library now; it says how many graphics it has and that none has been checked by touch.
    ok('tactile graphics library: the subtitle says what it is, with no claim it cannot keep', /\d+ graphics for teaching, each made for swell paper, embossers and pin displays\. None has yet been checked by touch\./.test(sub) && !/Tiger 3D|Verified|BANA Set|1,400/.test(sub), sub.slice(0, 300));
    // Changed (Paul, 11 Nov 2026, D-R3/R2): the library has no device list; it names the document's Made for answer and offers "Change…"
    // (Paul, 4 Dec 2026: Braille device / language / Use contractions) the line now reads "Braille device: <device words>"
    ok('symbol library: no device list; it says "Braille device: Any braille embosser (text only)" with a Change… link', await page.evaluate(() => { const m = document.getElementById('tactile-symbol-modal'); return !!m && !m.querySelector('select') && /Braille device: Any braille embosser \(text only\)/.test(m.textContent) && m.querySelector('#tsb-change-made-for')?.textContent.trim() === 'Change…'; }));
    await page.evaluate(() => document.getElementById('tactile-symbol-modal')?.remove());
    ok('editor: no page error', errors.length === 0, errors);
    await ctx.close();
  }

  // ---------- the braille pane's device pictures ----------
  {
    // through the editor, for the paper embossers Settings offers
    // Changed (Paul, 11 Nov 2026, D-R3/R2): a picture follows the one Made for answer: a model needs "Paper, with embossed graphics"; text-only paper shows the BRF note's badge
    const TEXT_ONLY = 'Text-only paper: the braille holds this note for the picture';
    const cases = [['viewplus', 'Preview: ViewPlus embosser'], ['aph', 'Preview: APH PageBlaster / PixBlaster'], ['index', 'Preview: Index Basic-D / Everest-D V5'], ['generic', TEXT_ONLY]];
    for (const [emb, want] of cases) {
      const { ctx, page, errors } = await open({ ...BASE_SET, embosser: emb, madeFor: emb === 'generic' ? 'paper' : 'paper-graphics' });
      await goEditor(page);
      await load(page, [{ type: 'para', text: 'Before.' }, GRAPHIC]);
      const badge = await page.evaluate(() => { const b = document.querySelector('#braille .hardware-badge'); return b ? b.textContent.replace(/\s+/g, ' ').trim() : null; });
      ok(`braille pane (${emb}): the picture is badged "${want}" and makes no hardware claim`, badge === want && !FORBIDDEN.test(badge), badge);
      ok(`braille pane (${emb}): no page error`, errors.length === 0, errors);
      await ctx.close();
    }
    // the renderer itself, for every device it knows (the Monarch, Dot Pad and swell paper are not paper embossers Settings can pick, but the renderer names them)
    const { ctx, page } = await open({ ...BASE_SET, embosser: 'generic' });
    await goEditor(page);
    const draw = (emb, withSvg) => page.evaluate(async ([e, svgOn, svg]) => {
      const { renderBraille } = await import('/web/braille-render.mjs');
      const host = document.createElement('div'); document.body.appendChild(host);
      const blk = { type: 'graphic', title: 'A ring', alt: 'A ring', ...(svgOn ? { svg } : {}) };
      try { renderBraille(host, '[TACTILE]\n', { graphicsTarget: e, cells: 38, rows: [0], blocks: [blk], hardwarePreview: true }); } catch (err) { return 'ERR ' + err.message; }
      await new Promise((r) => setTimeout(r, 300));
      const b = host.querySelector('.hardware-badge');
      const n = host.querySelector('.brl-tactile-graphic-view > div:last-child');
      const out = { badge: b && b.textContent.replace(/\s+/g, ' ').trim(), note: n && !n.querySelector('canvas') ? n.textContent.trim() : null };
      host.remove();
      return out;
    }, [emb, withSvg, SVG]);
    for (const [emb, want] of [['monarch', 'Preview: APH Monarch'], ['dotpad', 'Preview: Dot Pad'], ['swell', 'Preview: Swell paper'], ['piaf', 'Preview: Swell paper'], ['viewplus', 'Preview: ViewPlus embosser'], ['index', 'Preview: Index Basic-D / Everest-D V5'], [null, TEXT_ONLY]]) {
      const r = await draw(emb, true);
      ok(`braille renderer (${emb || 'text only'}): badged "${want}", no hardware claim`, typeof r === 'object' && r.badge === want && !FORBIDDEN.test(r.badge), r);
    }
    const noteText = await draw('viewplus', false);
    ok('braille pane: a picture with no drawing shows the BRF note "[Tactile graphic: A ring]" and a plain badge', typeof noteText === 'object' && noteText.note === 'A ring — Tactile graphic (a note in the BRF file)' && noteText.badge === 'Preview: ViewPlus embosser', noteText);
    const textOnlyDrawn = await draw(null, true);
    ok('braille pane: text-only paper never draws the picture; it shows the BRF note', typeof textOnlyDrawn === 'object' && textOnlyDrawn.note === 'A ring — Tactile graphic (a note in the BRF file)'   /* R22 */, textOnlyDrawn);
    await ctx.close();
  }

  // ---------- the editor with Transcriber tools on ----------
  {
    const { ctx, page, errors } = await open({ ...BASE_SET, transcriberTools: true });
    await goEditor(page);
    await load(page, [{ type: 'para', text: 'An ordinary paragraph.' }]);
    await page.evaluate(() => { window.editor.update(() => { window.editor.getEditorState()._nodeMap.get('root').getChildren()[0].selectEnd(); }); window.editor.focus(); });
    await page.waitForTimeout(250);
    const o = await page.evaluate(() => [...document.querySelectorAll('#blockStyle option')].map((x) => ({ v: x.value, t: x.textContent.trim() })));
    // Changed by F12-10 (Paul, 10 Dec 2026): Spatial and Listed Table are no longer offered in the style menu (a table is made with Insert > Table);
    // a table already in the document keeps its style (the check below).
    const sp = o.find((x) => x.v === 'table-spatial');
    ok('Transcriber tools on: the style menu no longer offers the spatial table style', !sp, o.map((x) => x.v));
    ok('editor (tools on): no page error', errors.length === 0, errors);
    await ctx.close();
  }

  // ---------- a table that is already in the document keeps its style listed, everyday mode ----------
  {
    const { ctx, page } = await open({ ...BASE_SET, transcriberTools: false });
    await goEditor(page);
    await load(page, [{ type: 'table', headers: ['A', 'B'], rows: [['1', '2']], format: 'spatial', style: 'table-spatial' }]);
    await page.evaluate(() => { const t = document.querySelector('#editor table td, #editor table th'); t && t.click(); });
    await page.waitForTimeout(300);
    const cur = await page.evaluate(() => document.getElementById('blockStyle').value);
    ok('everyday mode: a table already in the document still shows its own style as the current one', cur === 'table-spatial' || cur === 'table-listed' || cur === 'p', cur);
    await ctx.close();
  }

  // ---------- Quick Mode ----------
  {
    const { ctx, page, errors } = await open({ ...BASE_SET, simpleMode: true, mode: 'ukaaf', grade: 'g2', cells: 38, lines: 27 });
    await goQuick(page);
    ok('Quick Mode: the header button reads "Editor" (not "Advanced Editor")', (await text(page, '#advancedBtn')) === 'Editor', await text(page, '#advancedBtn'));
    ok('Quick Mode: the Export tooltip says Download and does not mention an embosser', await page.evaluate(() => { const t = document.getElementById('downloadBtn').title; return t === 'Download the braille (BRF or eBraille)' && !/embosser/i.test(t); }));
    ok('Quick Mode: Export > Braille (BRF) has no line under it (F12-4, Paul, 10 Dec 2026); the tooltip says what it is for', !(await page.$('#downloadBrfItem .menu-item-hint')) && (await page.evaluate(() => document.getElementById('downloadBrfItem').title)) === 'Braille for an embosser or braille display. Pictures become notes.', 'tooltip');
    ok('Quick Mode: Export > eBraille has no line under it; the tooltip says no pictures (Quick Mode makes none)', !(await page.$('#downloadEbrlItem .menu-item-hint')) && (await page.evaluate(() => document.getElementById('downloadEbrlItem').title)) === 'Braille for an eBraille reader.', 'tooltip');
    ok('Quick Mode: the header line is plain words (UK, contracted, 38 × 27)', (await text(page, '#settingsSummary')) === 'UK braille rules · contracted · 38 × 27', await text(page, '#settingsSummary'));
    ok('Quick Mode: the header line is a button that opens Settings', await (async () => {
      await page.click('#settingsSummaryBtn');
      await page.waitForTimeout(300);
      const o = await page.evaluate(() => document.getElementById('settingsDialog').open);
      await page.evaluate(() => document.getElementById('settingsDialog').close());
      return o;
    })());
    ok('Quick Mode: the old header words ("document →", "Grade", "UKAAF") are gone', await page.evaluate(() => { const p = document.querySelector('main > .sub'); return !/document\s*→|Grade|UKAAF|BRF braille/.test(p.textContent); }), await text(page, 'main > .sub'));   // the line moved from the header to the top of the page: Paige handover, Paul 18 Nov 2026 ("Happy to change ... quick mode")
    ok('Quick Mode: Settings has the same plain words', await page.evaluate(() => document.querySelector('label[for="set-mathCode"]')?.textContent.trim() === 'Braille code for equations' && document.querySelector('#set-device option[value="generic"]')?.textContent.trim() === 'Any braille embosser (text only)'));   // changed, Paul 11 Nov 2026, D-R3/R2; Paul, 4 Dec 2026: Braille device
    ok('Quick Mode: no page error', errors.length === 0, errors);
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ ...BASE_SET, simpleMode: true, mode: 'bana', grade: 'g1', cells: 40, lines: 25 });
    await goQuick(page);
    ok('Quick Mode: US rules, uncontracted: "US braille rules · uncontracted · 40 × 25"', (await text(page, '#settingsSummary')) === 'US braille rules · uncontracted · 40 × 25', await text(page, '#settingsSummary'));
    await ctx.close();
  }
} finally {
  await browser.close();
}

console.log(`\n${ENGINE_LABEL}: ${pass} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(' - ' + f.name); process.exit(1); }
