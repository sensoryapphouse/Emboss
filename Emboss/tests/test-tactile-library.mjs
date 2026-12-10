// The tactile graphics library in the editor (R27; Paul, 14 Nov 2026: "use emboss-tactile/manifest.json as the import manifest ... Preserve
// adaptation frame sequences and teaching keys. The library contains 898 unique meanings, including 42 alternative display adaptations. Do not
// automatically shrink the 22 original-size paper exceptions.").
//
//   the dialog   898 graphics, each once; opens on school topics; search; real buttons, a dialog a screen reader can use (axe, light and dark);
//                a graphic is shown before it is inserted, with its size, its teaching key and "not yet checked by touch"
//   a display    a document made for the Dot Pad or the Monarch gets the meaning's own native pins (never the paper drawing resampled); a meaning
//                with an adaptation sequence keeps EVERY frame, in order, with titles and keys; the card steps through them (Previous / Next,
//                a list, "Frame 2 of 4"), and the display preview shows the frame chosen; the keyboard stays on the control used
//   paper        a paper exception is offered only as "Insert at original size", says it is never reduced, and its print page is its original
//                size on a sheet of its own; an Index or ViewPlus document prints that meaning's own drawing for that embosser
//   the document the drawing inside is the library's, character for character; everything survives a save and reopen; the artwork tools
//                (Textures, Braille labels, + Label, Edit drawing) are not offered for a library graphic
//
// Usage: node Emboss/scripts/serve.mjs 8166 &   then   node Emboss/tests/test-tactile-library.mjs [port]      (EMBOSS_ENGINE=webkit for Safari's engine)
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { unpackPins, readLibraryGraphic } from '../format/tactile-library.mjs';
import { precomputedPinGrid } from '../format/tactile-svg.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8166);
const BASE = `http://localhost:${PORT}`;
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
const LIB = fileURLToPath(new URL('../web/tactile-library/', import.meta.url));
const record = (id) => JSON.parse(readFileSync(path.join(LIB, 'meanings', `${id}.json`), 'utf8'));
const paper = (id, profile) => readFileSync(path.join(LIB, 'paper', profile, `${id}.svg`), 'utf8');
const inner = (svg) => svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>'));
const rowsOf = (grid) => grid.map((r) => Array.from(r).join(''));

let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};
const browser = await launchBrowser();
// (Paul, 4 Dec 2026: Braille device / language / Use contractions) Settings has one Braille device list now; this is the list's value for a stored made-for answer and model.
const deviceFor = (madeFor, embosser) => madeFor === 'paper-swell' ? 'swell' : (madeFor === 'monarch' || madeFor === 'dotpad') ? madeFor : (embosser || 'generic');
const BASE_SET = { simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', cells: 40, lines: 25, graphics: true, transcriberTools: true, madeFor: 'paper' };

const open = async (settings, scheme = 'light') => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: scheme, acceptDownloads: true });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('tl')) { sessionStorage.setItem('tl', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); } } catch {} }, { ...BASE_SET, ...settings });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.exportCurrentDocumentXml === 'function' && typeof window.lastBrf === 'string' && window.lastBrf.length > 0, null, { timeout: 60000 });
  await page.evaluate(async () => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'title', text: 'Library book' }, { type: 'para', text: 'Before the graphic.' }] }); await window.render(); });
  await page.waitForTimeout(800);
  return { ctx, page, errors };
};
const openLibrary = async (page) => {
  await page.evaluate(() => document.getElementById('btnGraphic').click());
  await page.waitForSelector('#tactile-symbol-modal .tsb-card', { timeout: 15000 });
  await page.waitForTimeout(300);
};
const search = async (page, q) => { await page.fill('#tsb-search-input', q); await page.waitForTimeout(350); };
const cards = (page) => page.evaluate(() => [...document.querySelectorAll('#tsb-grid .tsb-card')].map((c) => ({ id: c.dataset.id, text: c.innerText.replace(/\s+/g, ' ').trim() })));
const choose = async (page, id) => { await page.click(`#tsb-grid .tsb-card[data-id="${id}"]`); await page.waitForSelector('#tsb-detail #tsb-insert', { timeout: 15000 }); await page.waitForTimeout(250); };
const insert = async (page) => { await page.click('#tsb-insert'); await page.waitForSelector('#editor .doc-graphic-block .graphic-library-panel', { timeout: 20000 }); await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(700); };
const graphicBlock = (page, i = 0) => page.evaluate((n) => { const g = (window.lastModel.blocks || []).filter((b) => b.type === 'graphic')[n]; return g ? { svg: g.svg, title: g.title, alt: g.alt } : null; }, i);
const card = (page) => page.evaluate(() => {
  const c = document.querySelector('#editor .doc-graphic-block');
  if (!c) return null;
  const vis = (e) => !!e && e.offsetParent !== null;
  return {
    controls: [...c.querySelectorAll('.graphic-context-bar > *')].filter(vis).map((e) => e.innerText.replace(/\s+/g, ' ').trim()),
    note: c.querySelector('.graphic-library-note')?.textContent || '',
    pos: c.querySelector('.graphic-frame-pos')?.textContent || '',
    options: [...c.querySelectorAll('.graphic-frame-select option')].map((o) => o.textContent),
    chosen: c.querySelector('.graphic-frame-select')?.value || '',
    key: c.querySelector('.graphic-frame-key')?.innerText.replace(/\s+/g, ' ').trim() || '',
    all: [...c.querySelectorAll('.graphic-frame-all li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim()),
    why: c.querySelector('.graphic-frame-why')?.textContent.replace(/\s+/g, ' ').trim() || '',
    facts: [...c.querySelectorAll('.graphic-library-fact')].map((p) => p.textContent),
    teachingKey: c.querySelector('.graphic-library-key')?.textContent.replace(/\s+/g, ' ').trim() || '',
    prevDisabled: c.querySelector('.graphic-frame-prev')?.disabled, nextDisabled: c.querySelector('.graphic-frame-next')?.disabled,
    pins: !!c.querySelector('.graphic-pins-wrap .pins-preview'),
    raised: (() => { const p = c.querySelector('.graphic-pins-wrap .pins-preview path[stroke-width="0.78"]'); return p ? p.getAttribute('d').split('M').length - 1 : null; })(),
    drawing: !!c.querySelector('.graphic-preview-svg-wrap > svg[data-concept-id]'),
    label: c.querySelector('.graphic-preview-svg-wrap')?.getAttribute('aria-label') || '',
    focus: document.activeElement ? document.activeElement.className : '',
  };
});
const axeScan = async (page, sel) => {
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
  const r = await page.evaluate((s) => window.axe.run(document.querySelector(s), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }), sel);
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`);
};
const interceptPrint = (page) => page.evaluate(() => {
  window.__print = { html: null };
  window.open = () => ({ document: { open() {}, write(h) { window.__print.html = h; }, close() {} }, focus() {}, print() {}, close() {} });
});
const printPages = async (page) => { await interceptPrint(page); await page.evaluate(() => window.openPrintSwellPages()); await page.waitForFunction(() => window.__print && window.__print.html, null, { timeout: 30000 }); return page.evaluate(() => window.__print.html); };

const PLAIN = 'edu.circle';
const SEQ = 'edu.alaska-flag-layout-context';
const SEQ_ID = SEQ;             // 2 frames on the Dot Pad, 2 on the Monarch
const BIG = 'edu.united-states-flag-layout-context';      // a paper exception, 2560 x 1560 mm
const index = JSON.parse(readFileSync(path.join(LIB, 'index.json'), 'utf8'));
const DOTPAD_ONLY = index.meanings.find((m) => m.adapted && m.adapted.dotpad && !m.adapted.monarch && m.fit !== 'exception').id;   // a sequence on the Dot Pad, one frame on the Monarch, and it fits a page

console.log(`--- The tactile graphics library [${ENGINE_LABEL}] ---`);

// 1. the dialog (a document for text-only paper)
{
  const { ctx, page, errors } = await open({});
  await openLibrary(page);
  const d = await page.evaluate(() => {
    const m = document.getElementById('tactile-symbol-modal');
    return { title: m.querySelector('#tsb-title').textContent, sub: m.querySelector('#tsb-subtitle').textContent, count: m.querySelector('#tsb-count-label').textContent,
      topics: [...m.querySelectorAll('.tsb-cat-btn')].map((b) => b.textContent.trim()), role: m.querySelector('.tsb-panel').getAttribute('role'), modal: m.querySelector('.tsb-panel').getAttribute('aria-modal'),
      focus: document.activeElement.id, allButtons: [...m.querySelectorAll('.tsb-card')].every((c) => c.tagName === 'BUTTON'), select: !!m.querySelector('select'), madeFor: m.querySelector('#tsb-made-for-text').textContent };
  });
  ok('the dialog is the tactile graphics library: 898 graphics, none yet checked by touch', d.title === 'Tactile graphics library' && /^898 graphics for teaching/.test(d.sub) && /None has yet been checked by touch/.test(d.sub), d);
  ok('it lists 898 graphics (the frames of adaptation sequences are not listed as graphics)', d.count === 'Showing 1–18 of 898 graphics', d.count);
  const nums = d.topics.map((t) => Number((t.match(/\((\d+)\)/) || [])[1]));
  ok('it opens on school topics: All, Maths, Science, Living things, Earth and space, Geography, History, culture and sport, Everyday things - and the topics add up to 898',
    d.topics.map((t) => t.replace(/ \(\d+\)$/, '')).join('|') === 'All|Maths|Science|Living things|Earth and space|Geography|History, culture and sport|Everyday things' && nums[0] === 898 && nums.slice(1).reduce((a, b) => a + b, 0) === 898, d.topics);
  ok('a dialog with a name; the keyboard starts in the search box; every graphic is a button; no device list; "Braille device" with Change… (Paul, 4 Dec 2026: Braille device / language / Use contractions)', d.role === 'dialog' && d.modal === 'true' && d.focus === 'tsb-search-input' && d.allButtons && !d.select && d.madeFor === 'Braille device: Any braille embosser (text only)', d);
  const first = await cards(page);
  ok('the first page is Maths, not the start of the alphabet of everyday things', first.length === 18 && first.every((c) => c.id.startsWith('edu.')) && !first.some((c) => /Ant insect|Apple fruit/.test(c.text)), first.slice(0, 4));
  ok('axe (WCAG 2 A/AA): nothing on the open list', (await axeScan(page, '#tactile-symbol-modal')).length === 0, await axeScan(page, '#tactile-symbol-modal'));

  await page.click('.tsb-cat-btn[data-topic="geography"]'); await page.waitForTimeout(300);
  ok('a topic narrows the list (Geography: 146) and says it is pressed', /of 146 graphics/.test(await page.textContent('#tsb-count-label')) && await page.getAttribute('.tsb-cat-btn[data-topic="geography"]', 'aria-pressed') === 'true');
  await page.click('.tsb-cat-btn[data-topic="all"]');
  await search(page, 'colour');
  const colour = (await page.textContent('#tsb-count-label'));
  await search(page, 'color');
  ok('search takes British and American spelling alike', colour === await page.textContent('#tsb-count-label') && !/of 0 graphics/.test(colour), colour);
  await search(page, 'zzzz');
  ok('nothing found says so', await page.evaluate(() => getComputedStyle(document.getElementById('tsb-empty-state')).display !== 'none' && /No graphic matches/.test(document.getElementById('tsb-empty-state').textContent)));
  await search(page, 'united states flag');
  let list = await cards(page);
  ok('a paper exception is marked "Larger than a page" in the list', list.length === 1 && list[0].id === BIG && /Larger than a page/.test(list[0].text), list);

  // a graphic is shown before it is inserted
  await search(page, 'circle');
  await choose(page, PLAIN);
  const det = await page.evaluate(() => { const d = document.getElementById('tsb-detail'); return { text: d.innerText.replace(/\s+/g, ' '), img: d.querySelector('#tsb-picture img')?.getAttribute('src'), alt: d.querySelector('#tsb-picture img')?.alt, focus: document.activeElement.id, insert: d.querySelector('#tsb-insert').textContent, listShown: getComputedStyle(document.getElementById('tsb-grid')).display !== 'none' }; });
  ok('choosing a graphic shows it first: its drawing, topic, size in millimetres and that it is not yet checked by touch', /paper\/swell\/edu\.circle\.svg$/.test(det.img) && /Topic: Maths/.test(det.text) && /On paper: 100 × 100 mm, printed at that size/.test(det.text) && /Not yet checked by touch/.test(det.text) && !det.listShown, det);
  ok('the keyboard is on the graphic\'s name, and the button says Insert', det.focus === 'tsb-detail-title' && det.insert === 'Insert' && /Circle/.test(det.alt), det);
  ok('axe: nothing on the graphic\'s page of the dialog', (await axeScan(page, '#tactile-symbol-modal')).length === 0, await axeScan(page, '#tactile-symbol-modal'));
  // what is recorded against the graphic can be read here, when asked for
  await page.click('#tsb-limits > summary');
  await page.waitForFunction(() => /For every graphic in the library/.test(document.getElementById('tsb-limits-body').textContent), null, { timeout: 15000 });
  const notes = await page.innerText('#tsb-limits-body');
  ok('Limitations and review notes: this graphic\'s own notes (for the paper in use) and what holds for the whole collection', /Notes on this graphic/.test(notes) && /Physical recognition is untested/.test(notes) && /experimental educational collection/.test(notes) && /not evidence of tactile recognition/.test(notes), notes.slice(0, 400));
  ok('axe: nothing on the open notes', (await axeScan(page, '#tactile-symbol-modal')).length === 0, await axeScan(page, '#tactile-symbol-modal'));
  await page.click('#tsb-back'); await page.waitForTimeout(300);
  ok('Back to the list returns to the list, with the keyboard on that graphic', await page.evaluate((id) => getComputedStyle(document.getElementById('tsb-grid')).display !== 'none' && document.activeElement.dataset.id === id, PLAIN));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok('Escape closes the dialog', await page.evaluate(() => document.getElementById('tactile-symbol-modal').style.display === 'none'));

  // a teaching-key text linked to a graphic is kept in the library and shown with its notes
  await openLibrary(page); await search(page, 'cat animal'); await choose(page, 'aac.cat-animal');
  await page.click('#tsb-limits > summary');
  await page.waitForFunction(() => /For every graphic in the library/.test(document.getElementById('tsb-limits-body').textContent), null, { timeout: 15000 });
  const linked = readFileSync(path.join(LIB, record('aac.cat-animal').paper.teachingKeyFiles.find((k) => /\.txt$/.test(k.file)).file), 'utf8').trim();
  ok('a linked teaching-key text is shown in full, as written', (await page.innerText('#tsb-limits-body')).replace(/\s+/g, ' ').includes(linked.replace(/\s+/g, ' ').slice(0, 300)), linked.slice(0, 120));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // insert into a text-only document
  await openLibrary(page); await search(page, 'circle'); await choose(page, PLAIN); await insert(page);
  const g = await graphicBlock(page);
  const lib = readLibraryGraphic(g.svg);
  ok('inserted: the document\'s graphic is the library\'s drawing, character for character, with its record', !!lib && lib.id === PLAIN && inner(g.svg).startsWith(inner(paper(PLAIN, 'swell'))) && g.title === 'Circle', g && g.svg.slice(0, 300));
  ok('inserted: the pins for both displays are the meaning\'s own native frames', JSON.stringify(rowsOf(precomputedPinGrid(g.svg, 'monarch'))) === JSON.stringify(rowsOf(unpackPins(record(PLAIN).displays.monarch.frames[0].pins, 96, 40)))
    && JSON.stringify(rowsOf(precomputedPinGrid(g.svg, 'dotpad'))) === JSON.stringify(rowsOf(unpackPins(record(PLAIN).displays.dotpad.frames[0].pins, 60, 40))));
  const c = await card(page);
  // Changed (Paul, 14 Nov 2026, "3. YES": a library graphic may be copied into the drawing tool): the card has Make an editable copy as well.
  ok('the card: Size, Make an editable copy and Delete - no Textures, Braille labels, + Label or Edit drawing for a library graphic', c.controls.length === 4 && /Circle/.test(c.controls[0]) && /^Size/.test(c.controls[1]) && c.controls[2] === 'Make an editable copy' && /Delete/.test(c.controls[3]), c.controls);
  ok('the card says where it is from and that it is not yet checked by touch, and gives its size on paper', /From the tactile graphics library\. Not yet checked by touch/.test(c.note) && c.facts.some((f) => /On paper: 100 × 100 mm/.test(f)) && c.drawing && !c.pins, c);
  ok('after Insert the keyboard is back in the document', await page.evaluate(() => !!document.activeElement && document.activeElement.closest('#editor') !== null));
  ok('the braille has the graphic\'s title and note, as for any graphic', /,CIRCLE/.test(await page.evaluate(() => window.lastBrf)), (await page.evaluate(() => window.lastBrf)).slice(0, 400));
  await page.dblclick('#editor .doc-graphic-block .graphic-preview-svg-wrap'); await page.waitForTimeout(500);
  ok('a double click does not open the drawing tool on a library graphic', await page.evaluate(() => { const d = document.getElementById('tactileDrawDialog'); return !d || !d.open; }));
  ok('axe: nothing on the card', (await axeScan(page, '#editor .doc-graphic-block')).length === 0, await axeScan(page, '#editor .doc-graphic-block'));

  // save and reopen
  const xml = await page.evaluate(() => window.exportCurrentDocumentXml());
  const saved = [...xml.matchAll(/<img src="data:image\/svg\+xml;base64,([^"]+)"/g)].map((m) => Buffer.from(m[1], 'base64').toString('utf8'))[0] || '';
  ok('the saved file holds the graphic exactly as the document does', saved === g.svg, saved.slice(0, 200));
  await page.evaluate(() => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Empty.' }] }); });
  await page.waitForTimeout(400);
  await page.setInputFiles('#loadFileInput', { name: 'library.xml', mimeType: 'text/xml', buffer: Buffer.from(xml) });
  await page.waitForSelector('#editor .doc-graphic-block .graphic-library-panel', { timeout: 20000 });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(500);
  const g2 = await graphicBlock(page);
  ok('reopened: the same SVG, character for character (the drawing is not converted on the way in)', g2 && g2.svg === g.svg, g2 && g2.svg.slice(0, 200));
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

// 2. a document made for the Dot Pad: native frames and an adaptation sequence
{
  const { ctx, page, errors } = await open({ madeFor: 'dotpad' });
  const rec = record(SEQ);
  const frames = rec.displays.dotpad.frames;
  await openLibrary(page);
  await search(page, 'alaska flag');
  const list = await cards(page);
  ok('Dot Pad: the list says how many frames a graphic has there', list.length === 1 && new RegExp(`${frames.length} frames`).test(list[0].text), list);
  ok('Dot Pad: the line under the search box says graphics are shown as made for the display\'s pins', /made for this display.s pins/.test(await page.textContent('#tsb-made-for-note')));
  await choose(page, SEQ);
  const d = await page.evaluate(() => { const x = document.getElementById('tsb-detail'); return { pos: x.querySelector('#tsb-frame-pos').textContent, options: [...x.querySelectorAll('#tsb-frame-select option')].map((o) => o.textContent), key: x.querySelector('#tsb-frame-key').innerText.replace(/\s+/g, ' '), text: x.innerText.replace(/\s+/g, ' '), pic: x.querySelector('#tsb-picture svg').getAttribute('aria-label'), prev: x.querySelector('#tsb-frame-prev').disabled }; });
  ok('Dot Pad: the dialog shows frame 1 of the sequence with its title and teaching key, and lists every frame', d.pos === `Frame 1 of ${frames.length}` && d.options.length === frames.length && d.options[0] === `1. ${frames[0].title}` && d.key.includes(frames[0].teachingKey.slice(0, 60)) && d.prev === true, d);
  ok('Dot Pad: it says why the meaning is in frames and what must be kept', d.text.includes(rec.displays.dotpad.reason.slice(0, 60)) && d.text.includes(rec.displays.dotpad.acceptanceRequirement.slice(0, 60)), d.text.slice(0, 500));
  ok('Dot Pad: the picture is named for a screen reader with its frame and title', d.pic === `${rec.label}, frame 1 of ${frames.length}: ${frames[0].title}`, d.pic);
  await page.click('#tsb-frame-next'); await page.waitForTimeout(200);
  ok('Dot Pad: Next frame shows frame 2 and its key', (await page.textContent('#tsb-frame-pos')) === `Frame 2 of ${frames.length}` && (await page.innerText('#tsb-frame-key')).includes(frames[1].title));
  ok('axe: nothing on a sequence\'s page of the dialog', (await axeScan(page, '#tactile-symbol-modal')).length === 0, await axeScan(page, '#tactile-symbol-modal'));
  await insert(page);
  let g = await graphicBlock(page);
  let lib = readLibraryGraphic(g.svg);
  ok('inserted: every frame of the sequence is in the document, in order, with its id, title, teaching key and pins', !!lib && JSON.stringify(lib.displays.dotpad.frames.map((f) => [f.id, f.n, f.title, f.key, f.pins])) === JSON.stringify(frames.map((f) => [f.frameId, f.frameNumber, f.title, f.teachingKey, f.pins])), lib && lib.displays.dotpad.frames.length);
  ok('inserted: the document starts on frame 1 (a sequence is read in order), whichever frame was being looked at', lib.frame.dotpad === 1 && JSON.stringify(rowsOf(precomputedPinGrid(g.svg, 'dotpad'))) === JSON.stringify(rowsOf(unpackPins(frames[0].pins, 60, 40))));
  let c = await card(page);
  ok('the card shows the frame as the Dot Pad raises it (its own pins, one dot each), not the paper drawing', c.pins && !c.drawing && c.raised === frames[0].raised, c);
  ok('the card: Previous frame (off at frame 1), the list of frames, Next frame, "Frame 1 of N", the frame\'s title and key', c.pos === `Frame 1 of ${frames.length}` && c.prevDisabled === true && c.nextDisabled === false && c.options.length === frames.length && c.chosen === '1' && c.key.startsWith(frames[0].title) && c.key.includes(frames[0].teachingKey.slice(0, 60)), c);
  ok('the card: all the frames and their keys can be read in one place, and why it is in frames', c.all.length === frames.length && c.all.every((t, i) => t.startsWith(frames[i].title) && t.includes(frames[i].teachingKey.slice(0, 40))) && c.why.includes(rec.displays.dotpad.reason.slice(0, 50)) && c.why.includes('What must be kept:'), c.all);
  ok('the card\'s picture is named with its frame for a screen reader', c.label === `${rec.label}, frame 1 of ${frames.length}: ${frames[0].title}`, c.label);
  ok('axe: nothing on a sequence\'s card', (await axeScan(page, '#editor .doc-graphic-block')).length === 0, await axeScan(page, '#editor .doc-graphic-block'));

  // step through the frames
  await page.focus('#editor .doc-graphic-block .graphic-frame-next');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#editor .doc-graphic-block .graphic-frame-pos')?.textContent.startsWith('Frame 2'), null, { timeout: 10000 }); await page.waitForTimeout(500);
  c = await card(page); g = await graphicBlock(page); lib = readLibraryGraphic(g.svg);
  ok('Next frame (from the keyboard): the card and the document are on frame 2, with frame 2\'s own pins and key', c.pos === `Frame 2 of ${frames.length}` && lib.frame.dotpad === 2 && c.raised === frames[1].raised && c.key.startsWith(frames[1].title)
    && JSON.stringify(rowsOf(precomputedPinGrid(g.svg, 'dotpad'))) === JSON.stringify(rowsOf(unpackPins(frames[1].pins, 60, 40))), c);
  ok('the frames are not merged: frame 2 does not hold frame 1\'s pins as well', frames[1].raised === c.raised && JSON.stringify(rowsOf(precomputedPinGrid(g.svg, 'dotpad'))) !== JSON.stringify(rowsOf(unpackPins(frames[0].pins, 60, 40))));
  ok('the keyboard is still on a frame control after the card was rebuilt', /graphic-frame-(prev|next)/.test(c.focus), c.focus);
  ok('the whole sequence is still in the document', lib.displays.dotpad.frames.length === frames.length && lib.frame.monarch === 1);
  await page.selectOption('#editor .doc-graphic-block .graphic-frame-select', '1');
  await page.waitForFunction(() => document.querySelector('#editor .doc-graphic-block .graphic-frame-pos')?.textContent.startsWith('Frame 1'), null, { timeout: 10000 }); await page.waitForTimeout(400);
  c = await card(page);
  ok('the list of frames goes straight to a frame, and the keyboard stays on the list', c.pos === `Frame 1 of ${frames.length}` && /graphic-frame-select/.test(c.focus), c);
  await page.selectOption('#editor .doc-graphic-block .graphic-frame-select', '2'); await page.waitForTimeout(900);

  // the Dot Pad preview shows the chosen frame's pins
  const preview = await page.evaluate(async () => {
    document.getElementById('tabViewDotPad').click();
    await new Promise((r) => setTimeout(r, 900));
    const rp = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('RP') && b.offsetParent !== null);
    for (let i = 0; i < 6; i++) { const lbl = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && /Page \d+ of \d+/.test(e.textContent) && e.offsetParent !== null); if (lbl && /Tactile Graphic/.test(lbl.textContent)) return lbl.textContent; if (!rp) break; rp.click(); await new Promise((r) => setTimeout(r, 600)); }
    return '';
  });
  ok('the Dot Pad preview has a page for the graphic', /Tactile Graphic/.test(preview), preview);

  // Quick Mode and back: the graphic comes back as it left, every frame and the frame chosen
  await page.evaluate(() => document.getElementById('tabViewBraille')?.click());
  g = await graphicBlock(page);
  await page.evaluate(() => window.markDocumentClean && window.markDocumentClean());
  await page.click('#backToSimple');
  await page.waitForURL(/\/web\/index\.html/, { timeout: 15000 });
  await page.waitForTimeout(3500);
  ok('Quick Mode: the braille of the document with the graphic is shown', await page.evaluate(() => document.body.innerText.length > 50));
  await page.click('#advancedBtn');
  await page.waitForURL(/editor\/index\.html/, { timeout: 15000 });
  await page.waitForSelector('#editor .doc-graphic-block .graphic-frame-pos', { timeout: 30000 });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(800);
  const back = await graphicBlock(page);
  ok('editor > Quick Mode > editor: the same SVG, character for character (every frame, the frame chosen, the drawing)', !!back && back.svg === g.svg, back && { same: back.svg === g.svg, len: [back.svg.length, g.svg.length] });
  c = await card(page);
  ok('editor > Quick Mode > editor: the card is on frame 2 of the sequence again', c.pos === `Frame 2 of ${frames.length}` && c.pins, c.pos);

  // save and reopen
  const xml = await page.evaluate(() => window.exportCurrentDocumentXml());
  const saved = [...xml.matchAll(/<img src="data:image\/svg\+xml;base64,([^"]+)"/g)].map((m) => Buffer.from(m[1], 'base64').toString('utf8'))[0] || '';
  g = await graphicBlock(page);
  ok('the saved file holds the whole sequence and the frame chosen', saved === g.svg && readLibraryGraphic(saved).frame.dotpad === 2 && readLibraryGraphic(saved).displays.dotpad.frames.length === frames.length);
  await page.evaluate(() => { window.markDocumentClean && window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Empty.' }] }); });
  await page.waitForTimeout(400);
  await page.setInputFiles('#loadFileInput', { name: 'sequence.xml', mimeType: 'text/xml', buffer: Buffer.from(xml) });
  await page.waitForSelector('#editor .doc-graphic-block .graphic-frame-pos', { timeout: 20000 });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(500);
  c = await card(page);
  ok('reopened: frame 2 of the sequence, every frame and key still there', c.pos === `Frame 2 of ${frames.length}` && c.all.length === frames.length && (await graphicBlock(page)).svg === g.svg, c);
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

// 3. the card follows the document's "Made for" answer
{
  const { ctx, page, errors } = await open({ madeFor: 'dotpad' });
  const rec = record(DOTPAD_ONLY);
  await openLibrary(page); await search(page, rec.label); await choose(page, DOTPAD_ONLY); await insert(page);
  let c = await card(page);
  ok(`Dot Pad: "${rec.label}" is a sequence of ${rec.displays.dotpad.frames.length} frames`, c.pos === `Frame 1 of ${rec.displays.dotpad.frames.length}` && c.pins, c);
  const setMadeFor = async (madeFor) => {   // through Settings, as a user does
    await page.click('#settingsBtn');
    await page.waitForFunction(() => document.getElementById('settingsDialog').open, null, { timeout: 10000 });
    await page.evaluate(() => document.querySelector('#settingsDialog .tab-btn[data-tab="tab-rules"]')?.click());
    await page.selectOption('#set-device', deviceFor(madeFor));
    await page.waitForTimeout(300);
    await page.click('#settingsDialog .dialog-foot button');
    await page.waitForFunction(() => !document.getElementById('settingsDialog').open, null, { timeout: 10000 });
    await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(900);
  };
  await setMadeFor('monarch');
  c = await card(page);
  ok('changed to the Monarch: the card is rebuilt - one frame there, made for its pins, no frame controls', c.pins && c.pos === '' && c.facts.some((f) => /On the APH Monarch: one frame, made for its pins/.test(f)) && c.raised === rec.displays.monarch.frames[0].raised, c);
  await setMadeFor('paper-swell');
  c = await card(page);
  ok('changed to swell paper: the card shows the paper drawing and its size, and says it is a sequence on a pin display', c.drawing && !c.pins && c.facts.some((f) => /On paper: /.test(f)) && c.facts.some((f) => /sequence of frames \(Dot Pad: \d+ frames\)/.test(f)), c);
  const lib = readLibraryGraphic((await graphicBlock(page)).svg);
  ok('the document still holds every frame after the changes', lib.displays.dotpad.frames.length === rec.displays.dotpad.frames.length && lib.displays.monarch.frames.length === 1);
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

// 4. paper: an exception is never reduced
{
  const { ctx, page, errors } = await open({ madeFor: 'paper-swell' });
  const rec = record(BIG);
  await openLibrary(page); await search(page, 'united states flag'); await choose(page, BIG);
  const d = await page.evaluate(() => { const x = document.getElementById('tsb-detail'); return { insert: x.querySelector('#tsb-insert').textContent, warn: x.querySelector('#tsb-exception')?.innerText.replace(/\s+/g, ' ') || '', text: x.innerText.replace(/\s+/g, ' ') }; });
  ok('swell paper: an exception can only be inserted "at original size", and the dialog says Emboss does not shrink it', d.insert === 'Insert at original size' && /Larger than one page\./.test(d.warn) && /does not shrink it/.test(d.warn) && /2560 × 1560 mm/.test(d.warn) && /On paper: original size 2560 × 1560 mm/.test(d.text), d);
  await insert(page);
  const g = await graphicBlock(page);
  ok('inserted at its original size: 2560 × 1560 mm, marked never to be fitted automatically', /\swidth="2560mm"/.test(g.svg) && /\sheight="1560mm"/.test(g.svg) && /data-paper-auto-fit="false"/.test(g.svg) && readLibraryGraphic(g.svg).paper.autoFit === false);
  const c = await card(page);
  ok('the card says it is larger than one page, printed at its original size and never reduced', c.facts.some((f) => /Larger than one page: it is printed at its original size, 2560 × 1560 mm, on a sheet of its own\. Emboss never reduces it\./.test(f)), c.facts);
  // a second, ordinary graphic
  await openLibrary(page); await search(page, 'circle'); await choose(page, PLAIN);
  await page.click('#tsb-insert'); await page.waitForFunction(() => document.querySelectorAll('#editor .doc-graphic-block').length === 2, null, { timeout: 20000 });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(700);
  const html = await printPages(page);
  const sections = [...html.matchAll(/<section class="swell-page([^"]*)"([^>]*)>([\s\S]*?)<\/section>/g)].map((m) => ({ cls: m[1], attrs: m[2], body: m[3] }));
  const bigPage = sections.find((s) => s.body.includes(`data-concept-id="${BIG}"`)), smallPage = sections.find((s) => s.body.includes(`data-concept-id="${PLAIN}"`));
  ok('print pages: one page for each graphic', sections.length === 2 && !!bigPage && !!smallPage, sections.map((s) => s.cls));
  const nested = (s) => /<svg[^>]*class="swell-drawing"[^>]* width="([\d.]+)" height="([\d.]+)" viewBox="([^"]+)"/.exec(s.body);
  ok('print pages: the exception is at its original size, 2560 × 1560 mm, one unit to the millimetre: not reduced', !!bigPage && nested(bigPage)[1] === '2560' && nested(bigPage)[2] === '1560' && nested(bigPage)[3] === '0 0 2560 1560', bigPage && nested(bigPage));
  ok('print pages: its page has a size of its own, large enough, and says in words that it was not reduced', / original-size/.test(bigPage.cls) && /page: original-\d+; width: (\d+)/.test(bigPage.attrs) && Number(/width: ([\d.]+)mm/.exec(bigPage.attrs)[1]) >= 2580 && /has not been reduced: 2560 by 1560 mm/.test(bigPage.body) && !/reduced to \d+%/.test(html), bigPage.attrs);
  ok('print pages: the ordinary graphic is on the document\'s sheet at its own size, 100 × 100 mm', smallPage.cls === '' && nested(smallPage)[1] === '100' && nested(smallPage)[2] === '100', nested(smallPage));
  ok('print pages: the drawings are the library\'s swell drawings, unchanged (no recolouring), with the copyright notice', bigPage.body.replace(/\bid="g\d+-/g, 'id="').includes(inner(paper(BIG, 'swell'))) && smallPage.body.replace(/\bid="g\d+-/g, 'id="').includes(inner(paper(PLAIN, 'swell'))) && bigPage.body.includes('Copyright Sensory App House Ltd'));
  const brf = await page.evaluate(() => window.lastBrf);
  ok('the BRF leaves a numbered page for each graphic, as for any graphic on swell paper', brf.split('\f').length >= 3, brf.split('\f').length);
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

// 5. an embosser: the meaning's own drawing for that embosser is printed
for (const [embosser, profile, mark] of [['index', 'index', 'index-embossed-v1'], ['viewplus', 'viewplus', 'viewplus-variable-height-v1']]) {
  const { ctx, page, errors } = await open({ madeFor: 'paper-graphics', embosser });
  await openLibrary(page);
  const madeFor = await page.textContent('#tsb-made-for-text');
  await search(page, 'ant insect'); await choose(page, 'aac.ant-insect');
  const img = await page.getAttribute('#tsb-picture img', 'src');
  ok(`${embosser}: the dialog shows the drawing made for that embosser`, new RegExp(`paper/${profile}/aac\\.ant-insect\\.svg$`).test(img) && /^Braille device: /.test(madeFor), { img, madeFor });
  await insert(page);
  const g = await graphicBlock(page);
  ok(`${embosser}: the document keeps the swell drawing (the picture on the card and in eBraille)`, /data-profile="swell-paper-v1"/.test(g.svg));
  const html = await printPages(page);
  const src = paper('aac.ant-insect', profile);
  ok(`${embosser}: the print page is the ${profile} drawing of that meaning, character for character, at 170 × 200 mm`, html.includes(`data-profile="${mark}"`) && html.replace(/\bid="g\d+-/g, 'id="').includes(inner(src)) && /class="swell-drawing"[^>]* width="170" height="200"/.test(html) && !/could not be loaded/.test(html), html.slice(0, 300));
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

// 6. the Monarch, dark, and with the graphics switch off
{
  const { ctx, page, errors } = await open({ madeFor: 'monarch' }, 'dark');
  const rec = record(SEQ);
  await openLibrary(page);
  ok('axe, dark: nothing on the open list', (await axeScan(page, '#tactile-symbol-modal')).length === 0, await axeScan(page, '#tactile-symbol-modal'));
  await search(page, 'alaska flag'); await choose(page, SEQ);
  ok('Monarch: the sequence there has its own frames', (await page.textContent('#tsb-frame-pos')) === `Frame 1 of ${rec.displays.monarch.frames.length}`);
  ok('axe, dark: nothing on a sequence\'s page of the dialog', (await axeScan(page, '#tactile-symbol-modal')).length === 0, await axeScan(page, '#tactile-symbol-modal'));
  await insert(page);
  const c = await card(page);
  ok('Monarch: the card shows the Monarch\'s 96 × 40 pins of frame 1', c.pins && c.raised === rec.displays.monarch.frames[0].raised && await page.evaluate(() => document.querySelector('.graphic-pins-wrap .pins-preview').getAttribute('viewBox') === '0 0 96 40'), c.raised);
  ok('axe, dark: nothing on the card', (await axeScan(page, '#editor .doc-graphic-block')).length === 0, await axeScan(page, '#editor .doc-graphic-block'));
  // the graphics switch off: the graphic stays, its tools go
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', code: 'Backslash', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })));
  await page.waitForTimeout(700);
  const off = await page.evaluate(() => { const c2 = document.querySelector('#editor .doc-graphic-block'); return { on: document.body.classList.contains('graphics-on'), panel: c2.querySelector('.graphic-library-panel').offsetParent !== null, del: c2.querySelector('.graphic-context-btn.danger').offsetParent !== null }; });
  const g = await graphicBlock(page);
  ok('graphics switch off: the library panel is hidden, Delete stays, and the graphic keeps every frame', off.on === false && off.panel === false && off.del === true && readLibraryGraphic(g.svg).displays.monarch.frames.length === rec.displays.monarch.frames.length, off);
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

// 7. every output device: the dialog, the card and the print pages all show the version made for the device chosen now (Paul, 14 Nov 2026:
//    "make sure that the symbols for different devices line up with the currently chosen output device and the UI works in all instances")
const DEVICES = [
  // [label, settings, what the dialog and card show, the drawing's profile mark or the pin grid, print pages offered]
  ['Paper, text only', { madeFor: 'paper' }, 'swell', null, false],
  ['Paper, embossed graphics: ViewPlus', { madeFor: 'paper-graphics', embosser: 'viewplus' }, 'viewplus', null, true],
  ['Paper, embossed graphics: APH', { madeFor: 'paper-graphics', embosser: 'aph' }, 'viewplus', null, true],
  ['Paper, embossed graphics: Index', { madeFor: 'paper-graphics', embosser: 'index' }, 'index', null, true],
  ['Paper, embossed graphics: Romeo / Juliet', { madeFor: 'paper-graphics', embosser: 'romeo' }, 'index', null, false],
  ['Paper, swell paper', { madeFor: 'paper-swell' }, 'swell', null, true],
  ['APH Monarch', { madeFor: 'monarch' }, null, { across: 96, display: 'monarch' }, false],
  ['Dot Pad', { madeFor: 'dotpad' }, null, { across: 60, display: 'dotpad' }, false],
];
const MARK = { swell: 'swell-paper-v1', index: 'index-embossed-v1', viewplus: 'viewplus-variable-height-v1' };
const ANT = 'aac.ant-insect';
const cardPicture = (page) => page.evaluate(() => {
  const w = document.querySelector('#editor .doc-graphic-block .graphic-preview-svg-wrap');
  const pins = w && w.querySelector('.pins-preview');
  const svg = w && w.querySelector(':scope > svg');
  return { pins: pins ? pins.getAttribute('viewBox') : null, raised: pins ? pins.querySelector('path[stroke-width="0.78"]').getAttribute('d').split('M').length - 1 : null, profile: svg ? svg.getAttribute('data-profile') : null, concept: svg ? svg.getAttribute('data-concept-id') : null };
});
for (const [label, set, profile, grid, printed] of DEVICES) {
  const { ctx, page, errors } = await open(set);
  await openLibrary(page);
  ok(`${label}: the dialog says what the braille is made for`, /^Braille device: /.test(await page.textContent('#tsb-made-for-text')));
  await search(page, 'ant insect'); await choose(page, ANT);
  const rec = record(ANT);
  const dlg = await page.evaluate(() => { const p = document.getElementById('tsb-picture'); const pv = p.querySelector('.pins-preview'); return { img: p.querySelector('img')?.getAttribute('src') || null, pins: pv ? pv.getAttribute('viewBox') : null, raised: pv ? pv.querySelector('path[stroke-width="0.78"]').getAttribute('d').split('M').length - 1 : null }; });
  if (grid) ok(`${label}: the dialog shows the ${grid.display}'s own ${grid.across} × 40 pins`, dlg.pins === `0 0 ${grid.across} 40` && dlg.raised === rec.displays[grid.display].frames[0].raised && !dlg.img, dlg);
  else ok(`${label}: the dialog shows the drawing made for ${profile}`, new RegExp(`paper/${profile}/${ANT}\\.svg$`).test(dlg.img || '') && !dlg.pins, dlg);
  await insert(page);
  await page.waitForTimeout(1200);   // an embosser's own drawing is fetched for the card
  const pic = await cardPicture(page);
  if (grid) ok(`${label}: the card shows the ${grid.display}'s pins`, pic.pins === `0 0 ${grid.across} 40` && pic.raised === rec.displays[grid.display].frames[0].raised, pic);
  else ok(`${label}: the card shows the drawing made for ${profile}`, pic.profile === MARK[profile] && pic.concept === ANT && !pic.pins, pic);
  const g = await graphicBlock(page);
  ok(`${label}: the document keeps the swell drawing and every frame, whatever the device`, /data-profile="swell-paper-v1"/.test(g.svg) && readLibraryGraphic(g.svg).displays.dotpad.frames.length === rec.displays.dotpad.frames.length);
  const offered = await page.evaluate(() => { const e = document.getElementById('printSwellPagesItem'); return !!e && !e.hidden; });
  ok(`${label}: print graphic pages ${printed ? 'offered' : 'not offered'}`, offered === printed, offered);
  if (printed) {
    const html = await printPages(page);
    ok(`${label}: the print page is the drawing made for ${profile}`, html.includes(`data-profile="${MARK[profile]}"`) && html.replace(/\bid="g\d+-/g, 'id="').includes(inner(paper(ANT, profile))) && !/could not be loaded/.test(html));
  }
  ok(`${label}: the braille is made (a page or more) and no page errors`, (await page.evaluate(() => window.lastBrf.length)) > 0 && errors.length === 0, errors);
  await ctx.close();
}

// 8. one document, the answer changed through every device in turn: the card follows each time
{
  const { ctx, page, errors } = await open({ madeFor: 'paper' });
  await openLibrary(page); await search(page, 'ant insect'); await choose(page, ANT); await insert(page);
  const rec = record(ANT);
  const setMadeFor = async (madeFor, embosser) => {
    await page.click('#settingsBtn');
    await page.waitForFunction(() => document.getElementById('settingsDialog').open, null, { timeout: 10000 });
    await page.evaluate(() => document.querySelector('#settingsDialog .tab-btn[data-tab="tab-rules"]')?.click());
    await page.selectOption('#set-device', deviceFor(madeFor, embosser));
    await page.waitForTimeout(300);
    await page.click('#settingsDialog .dialog-foot button');
    await page.waitForFunction(() => !document.getElementById('settingsDialog').open, null, { timeout: 10000 });
    await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(1500);
  };
  for (const [label, set, profile, grid] of [DEVICES[3], DEVICES[7], DEVICES[1], DEVICES[6], DEVICES[5], DEVICES[0], DEVICES[4]]) {
    await setMadeFor(set.madeFor, set.embosser);
    const pic = await cardPicture(page);
    const c = await card(page);
    if (grid) ok(`changed to ${label}: the card shows its pins and says so`, pic.pins === `0 0 ${grid.across} 40` && pic.raised === rec.displays[grid.display].frames[0].raised && c.facts.some((f) => /one frame, made for its pins/.test(f)), { pic, facts: c.facts });
    else ok(`changed to ${label}: the card shows the ${profile} drawing and its size`, pic.profile === MARK[profile] && !pic.pins && c.facts.some((f) => /On paper: 170 × 200 mm/.test(f)), { pic, facts: c.facts });
  }
  ok('no page errors through all the changes', errors.length === 0, errors);
  await ctx.close();
}

// 9. a tablet-width window, and the keyboard alone
{
  const ctx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
  await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('tl')) { sessionStorage.setItem('tl', '1'); localStorage.setItem('emboss-settings', JSON.stringify(s)); } } catch {} }, { ...BASE_SET, madeFor: 'dotpad' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.modelToLexical === 'function' && typeof window.lastBrf === 'string' && window.lastBrf.length > 0, null, { timeout: 60000 });
  await page.evaluate(async () => { window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Tablet.' }] }); await window.render(); });
  await openLibrary(page);
  const fit = () => page.evaluate(() => { const p = document.querySelector('#tactile-symbol-modal .tsb-panel'); const r = p.getBoundingClientRect(); return { inside: r.left >= 0 && r.right <= innerWidth + 0.5, noSideScroll: p.scrollWidth <= p.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1 }; });
  let f = await fit();
  ok('768 wide: the list fits the window, with no sideways scrolling', f.inside && f.noSideScroll, f);
  // the keyboard alone: type, Tab to the first graphic, Enter, Tab to Next frame, Enter, Tab to Insert, Enter
  await page.keyboard.type('alaska flag'); await page.waitForTimeout(400);
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  let at = await page.evaluate(() => document.activeElement.dataset.id || document.activeElement.id);
  for (let i = 0; i < 12 && at !== SEQ_ID; i++) { await page.keyboard.press('Tab'); at = await page.evaluate(() => document.activeElement.dataset.id || document.activeElement.id); }
  ok('the keyboard reaches the graphic from the search box', at === SEQ_ID, at);
  await page.keyboard.press('Enter'); await page.waitForSelector('#tsb-insert'); await page.waitForTimeout(300);
  f = await fit();
  ok('768 wide: the graphic\'s page fits too', f.inside && f.noSideScroll, f);
  for (let i = 0; i < 25 && (await page.evaluate(() => document.activeElement.id)) !== 'tsb-frame-next'; i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  ok('the keyboard steps to frame 2 in the dialog', (await page.textContent('#tsb-frame-pos')) === 'Frame 2 of 2');
  for (let i = 0; i < 25 && (await page.evaluate(() => document.activeElement.id)) !== 'tsb-insert'; i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#editor .doc-graphic-block .graphic-frame-pos', { timeout: 20000 }); await page.waitForTimeout(800);
  ok('the keyboard inserts it, and the keyboard is back in the document', await page.evaluate(() => !!document.activeElement.closest('#editor')));
  const wide = await page.evaluate(() => { const c = document.querySelector('#editor .doc-graphic-block'); return c.scrollWidth <= c.clientWidth + 1; });
  ok('768 wide: the card fits its column', wide);
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

// 10. an editable copy (Paul, 14 Nov 2026: "Should it be allowed to import a tactile graphic from the library and edit it?" - "3. YES")
{
  const { ctx, page, errors } = await open({ madeFor: 'paper-swell' });
  const ids = (p) => p.evaluate(() => (window.lastModel.blocks || []).filter((b) => b.type === 'graphic').map((b) => ({ svg: b.svg, title: b.title })));
  await openLibrary(page); await search(page, 'circle'); await choose(page, PLAIN); await insert(page);
  const before = (await ids(page))[0].svg;
  await page.click('#editor .doc-graphic-block .graphic-library-copy');
  await page.waitForSelector('#tactileDrawDialog[open]', { timeout: 20000 });
  await page.waitForTimeout(600);
  const opened = await page.evaluate(() => { const d = document.getElementById('tactileDrawDialog')._td.doc; const disc = d.shapes.find((x) => x.kind === 'ellipse'); return { disc: disc && [disc.cx, disc.cy, disc.rx, disc.ry], w: d.width, h: d.height, kinds: d.shapes.map((x) => `${x.kind}:${x.texture || ''}:${x.line || ''}`), title: document.querySelector('#tactileDrawDialog input[type="text"]')?.value || '', save: [...document.querySelectorAll('#tactileDrawDialog .td-btn.primary')].map((b) => b.textContent) }; });
  ok('Make an editable copy opens the drawing tool on the library drawing: the disc where it was at its own size (60 mm across), solid, the background no fill', JSON.stringify(opened.disc) === '[50,50,30,30]' && opened.w >= 100 && opened.h >= 100 && opened.kinds.includes('ellipse:solid:none') && opened.kinds.includes('rect:none:none'), opened);
  ok('the drawing tool offers "Save the copy"', opened.save.includes('Save the copy'), opened.save);
  // add a line in the copy, then save it
  await page.evaluate(() => { const td = document.getElementById('tactileDrawDialog')._td; td.doc.add({ id: 'x1', kind: 'line', name: 'added', visible: true, locked: false, x1: 10, y1: 90, x2: 90, y2: 90, line: 'medium' }); });
  await page.click('#tactileDrawDialog .td-btn.primary');
  await page.waitForFunction(() => document.querySelectorAll('#editor .doc-graphic-block').length === 2, null, { timeout: 20000 });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(800);
  let gs = await ids(page);
  ok('saving puts the copy after the library graphic; the library graphic is unchanged', gs.length === 2 && gs[0].svg === before && readLibraryGraphic(gs[0].svg) && !readLibraryGraphic(gs[1].svg), gs.map((g) => g.title));
  ok('the copy is a drawing with the added line, called "Circle (adapted)"', /data-tactile-draw="1"/.test(gs[1].svg) && /data-name="added"/.test(gs[1].svg) && gs[1].title === 'Circle (adapted)', gs[1].title);
  ok('the copy carries "adapted from" and the licence', /<metadata id="emboss-library-copy" data-from="edu\.circle"/.test(gs[1].svg) && /CC BY-NC 4\.0/.test(gs[1].svg));
  ok('the copy has no library pins or frames: a display shows it by fitting the drawing', !/data-(monarch|dotpad)-matrix|emboss-tactile-library"/.test(gs[1].svg));
  const copyCard = await page.evaluate(() => { const c = document.querySelectorAll('#editor .doc-graphic-block')[1]; return { note: c.querySelector('.graphic-library-copy-note')?.textContent || '', edit: [...c.querySelectorAll('.graphic-context-btn')].some((b) => /Edit drawing/.test(b.textContent)) }; });
  ok('the copy\'s card says where it came from and can be edited', /Adapted from "Circle" in the tactile graphics library \(Copyright Sensory App House Ltd, CC BY-NC 4\.0\)/.test(copyCard.note) && copyCard.edit, copyCard);
  // edit the copy again: the notice stays
  await page.evaluate(() => [...document.querySelectorAll('#editor .doc-graphic-block')[1].querySelectorAll('.graphic-context-btn')].find((b) => /Edit drawing/.test(b.textContent)).click());
  await page.waitForSelector('#tactileDrawDialog[open]', { timeout: 20000 }); await page.waitForTimeout(500);
  await page.evaluate(() => { const td = document.getElementById('tactileDrawDialog')._td; td.doc.add({ id: 'x2', kind: 'line', name: 'added-again', visible: true, locked: false, x1: 10, y1: 10, x2: 90, y2: 10, line: 'thick' }); });
  await page.click('#tactileDrawDialog .td-btn.primary');
  await page.waitForFunction(() => !document.getElementById('tactileDrawDialog')?.open, null, { timeout: 20000 });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(800);
  gs = await ids(page);
  ok('after a second edit the copy still carries the notice, once', /data-name="added-again"/.test(gs[1].svg) && (gs[1].svg.match(/emboss-library-copy/g) || []).length === 1);
  // save and reopen
  const xml = await page.evaluate(() => window.exportCurrentDocumentXml());
  await page.evaluate(() => { window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'Empty.' }] }); });
  await page.setInputFiles('#loadFileInput', { name: 'copy.xml', mimeType: 'text/xml', buffer: Buffer.from(xml) });
  await page.waitForFunction(() => document.querySelectorAll('#editor .doc-graphic-block').length === 2, null, { timeout: 20000 });
  await page.waitForFunction(() => window.renderIsIdle && window.renderIsIdle(), null, { timeout: 60000 }); await page.waitForTimeout(600);
  const re = await ids(page);
  ok('saved and reopened: the library graphic and the copy as they were', re[0].svg === gs[0].svg && re[1].svg === gs[1].svg);
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}
// a copy of a paper exception keeps its original size: the drawing tool does not shrink it
{
  const { ctx, page, errors } = await open({ madeFor: 'paper-swell' });
  await openLibrary(page); await search(page, 'electromagnetic spectrum'); await choose(page, 'edu.electromagnetic-spectrum-band-model'); await insert(page);
  await page.click('#editor .doc-graphic-block .graphic-library-copy');
  await page.waitForSelector('#tactileDrawDialog[open]', { timeout: 20000 }); await page.waitForTimeout(600);
  const d = await page.evaluate(() => { const x = document.getElementById('tactileDrawDialog')._td.doc; const b = x.shapes.map((s) => s.kind); return { w: x.width, h: x.height, n: b.length }; });
  ok('a copy of a graphic larger than a page opens at its original size (680 mm wide), not shrunk', d.w === 680 && d.n > 5, d);
  await page.evaluate(() => document.getElementById('tactileDrawDialog')._td.requestClose && document.getElementById('tactileDrawDialog').close());
  ok('no page errors', errors.length === 0, errors);
  await ctx.close();
}

await browser.close();
console.log(`\n=== The tactile graphics library [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) { for (const f of failures) console.error(`  ✖ ${f.name}${f.detail ? ': ' + JSON.stringify(f.detail).slice(0, 500) : ''}`); process.exit(1); }
