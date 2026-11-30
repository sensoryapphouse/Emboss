// M4 (random-action testing, 14 Nov 2026, WebKit, editor): a paragraph given the Poem / Verse style in the editor is a verse block of
// a play WITHOUT block.playVerse (it has the ordinary poetry margins). The save wrote it as <p class="bai-verse">, which the reader
// takes to be D5's verse drama and reads back WITH playVerse, so in BANA mode the reopened file had the verse-play margins
// (BANA 14.6.1a: cells 1-5/3-5) instead of the poetry ones: the braille changed on save + reopen. The save now tells the two apart:
// playVerse -> class "bai-verse" (as before, D5), an editor verse line marked plainVerse -> class "verse", which the reader reads back without playVerse.
// Rule: a save and reopen never changes the braille (A89). No existing expectation is changed (hand-built unflagged blocks still save as bai-verse).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import { parseDtbook } from '../input/parse.mjs';
import { exportToNimasXml } from '../input/nimas-export.mjs';
import { formatDocument } from '../format/document.mjs';

globalThis.DOMParser = DOMParser;
const up = (s) => String(s).toUpperCase();
const opts = (mode) => ({ mode, width: 40, depth: 25, translate: up, translatePos: (s) => ({ braille: up(s), inputPos: Array.from(s, (_, i) => i) }) });
const LONG = 'The quick brown fox jumps over the lazy dog while the band plays on and on and on again';
// plainVerse: what the editor's model builder sets on a verse line with no playVerse (editor.mjs, M4)
const verse = (extra = {}) => ({ type: 'play', subtype: 'verse', style: 'poem', plainVerse: true, text: LONG, ...extra });
const again = (blocks) => parseDtbook(exportToNimasXml({ blocks }));

for (const mode of ['bana', 'ukaaf']) {
  test(`${mode}: a Poem-style verse line (no playVerse) is brailled the same after save and reopen`, () => {
    const blocks = [{ type: 'para', text: 'Intro.' }, verse(), verse({ text: 'Short line.' }), { type: 'para', text: 'After.' }];
    const before = formatDocument({ blocks }, opts(mode));
    const d = again(blocks);
    assert.equal(formatDocument(d, opts(mode)), before);
    assert.ok(!d.blocks.some((b) => b.playVerse), 'no verse line gained playVerse');
  });
}

test('bana: verse drama (playVerse) still saves as bai-verse and keeps its margins', () => {
  const blocks = [verse({ playVerse: true, style: 'verse' })];
  const xml = exportToNimasXml({ blocks });
  assert.match(xml, /<p class="bai-verse">/);
  const d = parseDtbook(xml);
  assert.equal(d.blocks.find((b) => b.type === 'play').playVerse, true);
  assert.equal(formatDocument(d, opts('bana')), formatDocument({ blocks }, opts('bana')));
});

test('a verse line with a level keeps it', () => {
  const d = again([verse({ level: 2 })]);
  assert.equal(d.blocks.find((b) => b.type === 'play').level, 2);
});
