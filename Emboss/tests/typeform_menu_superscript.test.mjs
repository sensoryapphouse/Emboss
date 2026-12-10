// F12-9 (Paul's decision, 10 Dec 2026): the editor's typeform buttons become Bold, Italic, a "more formatting" menu and G1; the menu holds
// Underline, Script, Strikethrough and the NEW Superscript and Subscript, and (Transcriber tools only) the Third, Fourth and Fifth typeform.
// This file checks (1) the braille of a superscript / subscript run as the editor hands it to the formatter (the model's text carries the level
// markers, format/text-style.mjs SCRIPT_MARKS, which web/editor/import-file.mjs scriptMarked writes for a node with Lexical's 'superscript' /
// 'subscript' format), through formatDocument in UKAAF and BANA; (2) that a save writes <sup> / <sub> and a reopen reads them back; (3) that
// the page has the menu, its items and its words. Parts 1 and 2 were already true before F12-9 (the Word and HTML readers brailled script runs
// since 30 Sep); part 3 is what F12-9 adds, and fails against the pre-change index.html and en.json.
//
// Expected braille is worked out from the Rules of Unified English Braille 2024:
//   3.24.1  a level indicator (superscript dots 56-35 = ";9", subscript dots 56-26 = ";5" in BRF ASCII) is preceded by a grade 1 indicator
//           unless grade 1 mode is already on; it covers the next item (one symbol, or an entire number):
//             H2O -> ,H;5#B,O    3 yd^3 -> #C YD;9#C    America^3 -> ,AM]ICA;9#C    4m^2 -> #DM9#B (the number set grade 1 mode)
//   3.24.2 / 11.4.3  an item of more than one symbol is enclosed in the grouping indicators ⠣ ⠜ ("<" ">"), and the word goes into grade 1 with
//           the grade 1 word indicator ";;" (the level sign then has no ";" of its own): x^{2y} -> ;;X9<#BY>
//   hence "km" with superscript "-3" (a minus sign and a number: two symbols) -> KM;;9<-#C>  (the plainest reading, listed as a question
//           for a transcriber in the report), and a superscript "10" (an entire number, one item) -> x^{10} X;9#AJ.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';
import { styledTranslate, SCRIPT_MARKS as M } from '../format/text-style.mjs';
import { formatDocument } from '../format/document.mjs';
import { exportToNimasXml } from '../input/nimas-export.mjs';
import { parseDtbook } from '../input/parse.mjs';

globalThis.DOMParser = globalThis.DOMParser || DOMParser;
const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const g2 = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const g1 = (t, tf) => louis.translate(t, louis.TABLES.uebG1, tf || null);
const tr = styledTranslate(g2, 'faithful', g1);
const sup = (s) => M.supOpen + s + M.end;
const sub = (s) => M.subOpen + s + M.end;

// the braille line(s) of a one-paragraph document, whatever the page furniture
const brf = (text, mode) => formatDocument({ blocks: [{ type: 'para', text }] }, { mode, width: 38, depth: 25, translate: tr })
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^#[A-Z]+$/.test(l) && !/^"3+$/.test(l)).join(' ');

// BRF ASCII (North American computer braille) to Unicode cells: the position in this string is the cell's dot pattern
const BRF_ASCII = ' A1B\'K2L@CIF/MSP"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)=';
const asciiToCells = (s) => [...s].map((c) => String.fromCodePoint(0x2800 + BRF_ASCII.indexOf(c))).join('');

const CASES = [
  // [label, model text, UEB braille in BRF ASCII, the cells]
  ['x with superscript 2 (3.24.1)', `x${sup('2')}`, 'X;9#B', '⠭⠰⠔⠼⠃'],
  ['H, subscript 2, O (3.24.1: H2O)', `H${sub('2')}O`, ',H;5#B,O', '⠠⠓⠰⠢⠼⠃⠠⠕'],
  ['superscript 10, an entire number: one item (3.24.1)', `x${sup('10')}`, 'X;9#AJ', '⠭⠰⠔⠼⠁⠚'],
  ['km with superscript -3: two symbols, grouped (3.24.2, 11.4.3)', `km${sup('-3')}`, 'KM;;9<-#C>', '⠅⠍⠰⠰⠔⠣⠤⠼⠉⠜'],
  ['superscript after a number (3.24.1: 4m^2, the number sets grade 1)', `4m${sup('2')}`, '#DM9#B', '⠼⠙⠍⠔⠼⠃'],
  ['superscript after a word (3.24.1: America^3)', `America${sup('3')}`, ',AM]ICA;9#C', '⠠⠁⠍⠻⠊⠉⠁⠰⠔⠼⠉'],
  ['superscript after a spaced number and a unit (3.24.1: 3 yd^3)', `3 yd${sup('3')}`, '#C YD;9#C', '⠼⠉⠀⠽⠙⠰⠔⠼⠉'],
  ['subscript after a word (3.24.1: vitamin B12)', `vitamin B${sub('12')}`, 'VITAM9 ,B;5#AB', '⠧⠊⠞⠁⠍⠔⠀⠠⠃⠰⠢⠼⠁⠃'],
];

for (const [label, text, want, cells] of CASES) {
  test(`braille: ${label}`, () => {
    assert.equal(tr(text), want);
    for (const mode of ['ukaaf', 'bana']) assert.ok(brf(text, mode).includes(want), `${mode}: ${brf(text, mode)}`);
    // the same braille in Unicode cells, so the dots can be read against the rulebook
    assert.equal(asciiToCells(want), cells);
  });
}

test('save writes <sup> and <sub>, never the markers; reopening reads them back (F12-9)', () => {
  const doc = { title: 'T', blocks: [{ type: 'para', text: `x${sup('2')} and H${sub('2')}O` }, { type: 'para', segments: [{ text: 'km' }, { text: sup('-3') }] }] };
  const xml = exportToNimasXml(doc, { title: 'T' });
  assert.doesNotMatch(xml, /[-]/);
  assert.match(xml, /x<sup>2<\/sup> and H<sub>2<\/sub>O/);
  assert.match(xml, /km<sup>-3<\/sup>/);
  const back = parseDtbook(xml).blocks.map((b) => (b.segments ? b.segments.map((s) => s.text).join('') : b.text));
  assert.ok(back.includes(`x${sup('2')} and H${sub('2')}O`), JSON.stringify(back));
  assert.ok(back.includes(`km${sup('-3')}`), JSON.stringify(back));
});

// ---- part 3: the page (F12-9) ----
const html = fs.readFileSync(path.join(EMBOSS, 'web', 'editor', 'index.html'), 'utf8');
const en = JSON.parse(fs.readFileSync(path.join(EMBOSS, 'web', 'locales', 'en.json'), 'utf8'));
const idTag = (id) => (html.match(new RegExp(`<[a-z]+ [^>]*id="${id}"[^>]*>`)) || [''])[0];
const within = (outerId, id) => {
  const start = html.indexOf(`id="${outerId}"`); const end = html.indexOf('</div>\n            </div>', start);
  return start > 0 && html.slice(start, end > 0 ? end : undefined).includes(`id="${id}"`);
};

test('F12-9: the toolbar has Bold, Italic, the more-formatting menu and G1, in that order; no loose Underline/Strike/Script buttons', () => {
  const order = ['btnBold', 'btnItalic', 'btnTypeformMenu', 'btnGrade1'].map((id) => html.indexOf(`id="${id}"`));
  assert.ok(order.every((n, i) => n > 0 && (i === 0 || n > order[i - 1])), JSON.stringify(order));
  assert.match(idTag('btnTypeformMenu'), /aria-haspopup="menu"/);
  assert.match(idTag('btnTypeformMenu'), /aria-expanded="false"/);
  for (const id of ['btnUnderline', 'btnStrike', 'btnScript']) assert.match(idTag(id), /role="menuitemcheckbox"/, `${id} is a menu item now`);
});

test('F12-9: the menu holds Underline, Script, Strikethrough, Superscript, Subscript; the three typeforms (Transcriber tools only) follow a divider', () => {
  for (const id of ['btnUnderline', 'btnScript', 'btnStrike', 'btnSuperscript', 'btnSubscript', 'btnTtf3', 'btnTtf4', 'btnTtf5']) assert.ok(within('typeformDropdown', id), `${id} in #typeformDropdown`);
  for (const id of ['btnTtf3', 'btnTtf4', 'btnTtf5', 'typeformTtfDivider']) assert.match(idTag(id), /fmt-transcriber/, `${id} is a Transcriber tool`);
  for (const id of ['btnUnderline', 'btnScript', 'btnStrike', 'btnSuperscript', 'btnSubscript']) assert.doesNotMatch(idTag(id), /fmt-transcriber/, `${id} is always shown`);
  assert.ok(!within('layoutDropdown', 'btnTtf3'), 'the Layout menu no longer holds the typeforms');
  assert.match(idTag('btnSuperscript'), /aria-keyshortcuts="Control\+Period Meta\+Period"/);
  assert.match(idTag('btnSubscript'), /aria-keyshortcuts="Control\+Comma Meta\+Comma"/);
});

test('F12-9: the menu\'s words are in the language file', () => {
  for (const k of ['toolbar.more_formatting', 'toolbar.more_formatting_title', 'toolbar.menu_underline', 'toolbar.menu_script', 'toolbar.menu_strikethrough', 'toolbar.menu_superscript', 'toolbar.menu_subscript']) assert.ok(en[k] || k.split('.').reduce((o, p) => o?.[p], en), k);
});
