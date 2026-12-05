// WL4 (Willow, via Greg; Paul, 4 Dec 2026): the transcriber's own transcriber-defined typeforms, UEB 9.5.1. Slots 1 and 2 are Emboss's own
// (hyperlink, F-233; crossed-out text); 3 to 5 (segment.transcriberTypeform 'trans3'..'trans5') are marked from the editor's Layout menu and
// their print meaning is the document's ttf3Meaning..ttf5Meaning (Settings > This document). Checked: the braille indicators (UEB 9.5 examples:
// third ⠸⠼ `_#`, fourth ⠐⠼ `"#`, fifth ⠨⠼ `.#`), the Special Symbols page entry with the meaning ("List the transcriber-defined typeform
// indicator on the special symbols page ... giving the print typeform it represents"), and a NIMAS save and reopen keeping the marks and meanings.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
globalThis.DOMParser = DOMParser;
globalThis.XMLSerializer = XMLSerializer;
import { parseDtbook } from '../input/parse.mjs';
import { formatDocument, collectSpecialSymbols, docOptionsFromDocument } from '../format/document.mjs';
import { exportToNimasXml } from '../input/nimas-export.mjs';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const O = { mode: 'bana', standard: 'bana', width: 40, depth: 25, translate, suppressHeader: true };
const seg = (text, ttf) => ({ type: 'text', text, ...(ttf ? { transcriberTypeform: ttf } : {}) });
const model = () => ({
  title: null, ttf3Meaning: 'red text', ttf5Meaning: 'small capitals',
  blocks: [{ type: 'para', text: 'The red word and SMALL here.', segments: [seg('The '), seg('red', 'trans3'), seg(' word and '), seg('SMALL', 'trans5'), seg(' here.')] }],
});

test('the third and fifth transcriber-defined typeforms braille with their own indicators (UEB 9.5)', () => {
  const brf = formatDocument(model(), O).split('\x0c')[0].split('\r\n')[0].trim();
  assert.equal(brf, ',! _#1R$ ^W & .#1,,SMALL "H4');
});

test('the Special Symbols page lists each with the meaning the transcriber gave (UEB 9.5.1)', () => {
  const m = model();
  const found = collectSpecialSymbols(m.blocks, docOptionsFromDocument(m, { ...O })).filter((s) => s.kind === 'typeform');
  const d = Object.fromEntries(found.map((s) => [s.braille, s.description]));
  assert.equal(d['_#1'], 'Third transcriber-defined typeform: red text');
  assert.equal(d['.#1'], 'Fifth transcriber-defined typeform: small capitals');
});

test('an unnamed slot is still listed, without a meaning', () => {
  const m = model(); delete m.ttf3Meaning;
  const found = collectSpecialSymbols(m.blocks, docOptionsFromDocument(m, { ...O })).filter((s) => s.kind === 'typeform');
  assert.equal(found.find((s) => s.braille === '_#1').description, 'Third transcriber-defined typeform');
});

test('a NIMAS save and reopen keeps the marks, the meanings and the braille', () => {
  const xml = exportToNimasXml(model(), { uid: 'ttf-roundtrip', date: '2026-12-04' });
  assert.match(xml, /<span class="bana-ttf-3">red<\/span>/);
  assert.match(xml, /<span class="bana-ttf-5">SMALL<\/span>/);
  const back = parseDtbook(xml);
  const p = back.blocks.find((b) => b.type === 'para');
  assert.deepEqual(p.segments.filter((g) => g.transcriberTypeform).map((g) => [g.text, g.transcriberTypeform]), [['red', 'trans3'], ['SMALL', 'trans5']]);
  assert.equal(back.ttf3Meaning, 'red text');
  assert.equal(back.ttf5Meaning, 'small capitals');
  const a = formatDocument(model(), O).split('\x0c')[0];
  const b = formatDocument(back, O).split('\x0c')[0];
  assert.equal(b, a);
});

test('a template neither carries nor wipes the typeform meanings (they belong to the document)', async () => {
  const T = await import('../web/templates.mjs');
  assert.ok(!T.TEMPLATE_DOC_KEYS.some((k) => /^ttf\dMeaning$/.test(k)));
  assert.deepEqual(T.cleanDoc({ ttf3Meaning: 'red text', verseKeep: false }), { verseKeep: false });
  assert.equal(T.docPatch({ verseKeep: false }, { ttf3Meaning: 'red text', verseKeep: true }).ttf3Meaning, 'red text');
});
