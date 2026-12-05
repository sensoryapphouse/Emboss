// WL3 (Willow, via Greg; Paul, 4 Dec 2026): the grade 1 indicators of a marked (uncontracted) run in contracted UEB text, by the
// Rules of Unified English Braille, 3rd edition 2024, section 5 (references/_text/rueb-2024.txt):
//   5.2.1  a lone letter takes the grade 1 SYMBOL indicator (;B), none before a, i or o;
//   5.3    one word: the WORD indicator; two words: one before each (5.9.1: fewest indicators and cells - 4 against the passage form's 5);
//   5.4/5.5 three or more words: the PASSAGE indicator and the terminator;
//   5.8.1 and the 5.7.1 examples ("letter d" .2;D): after an opening typeform indicator, before the capitals indicator; 9.8.1 nesting;
//   5.3.1 / 5.10 part of a word: the rest of the word keeps its contractions (child + marked "ren" -> *ILDREN).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { formatDocument } = await import(path.join(EMBOSS, 'format', 'document.mjs'));
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const translateG1 = (t, tf) => louis.translate(t, louis.TABLES.uebG1, tf || null);
const seg = (text, unc, tf) => ({ type: 'text', text, ...(unc ? { uncontracted: true } : {}), ...(tf ? { tf } : {}) });
const brf = (segs, mode = 'bana') => formatDocument({ title: null, blocks: [{ type: 'para', segments: segs }] },
  { mode, standard: mode, width: 40, depth: 25, translate, translateG1, suppressHeader: true }).split('\x0c')[0].split('\r\n')[0].trim();

for (const mode of ['bana', 'ukaaf']) {
  test(`${mode}: one word - the grade 1 word indicator (5.3)`, () => assert.equal(brf([seg('Spell '), seg('the', true), seg(' again.')], mode), ',SPELL ;;THE AG4'));
  test(`${mode}: two words - the word indicator before each (5.3, 5.9.1)`, () => assert.equal(brf([seg('Say '), seg('and the', true), seg(' twice.')], mode), ',SAY ;;AND ;;THE TWICE4'));
  test(`${mode}: three words - the passage indicator and terminator (5.4, 5.5)`, () => assert.equal(brf([seg('Say '), seg('and the with', true), seg(' now.')], mode), ",SAY ;;;AND THE WITH;' N[4"));
  test(`${mode}: a lone letter - the symbol indicator (5.2.1); none before a, i, o`, () => {
    assert.equal(brf([seg('Letter '), seg('b', true), seg(' next.')], mode), ',LR ;B NEXT4');
    assert.equal(brf([seg('Letter '), seg('a', true), seg(' next.')], mode), ',LR A NEXT4');
  });
  test(`${mode}: after a typeform indicator, before the capitals indicator (5.8.1, 5.7.1, 9.8.1)`, () => {
    assert.equal(brf([seg('Say '), seg('and', true, 4), seg(' now.')], mode), ',SAY ^1;;AND N[4');
    assert.equal(brf([seg('Say '), seg('The', true), seg(' now.')], mode), ',SAY ;;,THE N[4');
    assert.equal(brf([seg('Say '), seg('and the with', true, 4), seg(' now.')], mode), ",SAY ^7;;;AND THE WITH;'^' N[4");
  });
  test(`${mode}: part of a word - the rest of the word keeps its contractions (5.3.1, 5.10)`, () => {
    assert.equal(brf([seg('child'), seg('ren', true), seg(' play.')], mode), '*ILDREN PLAY4');
  });
}
