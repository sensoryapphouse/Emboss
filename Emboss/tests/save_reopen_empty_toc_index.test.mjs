// M5 (random-action testing, 14 Nov 2026, Firefox, tests/nimas_samples/9780076996285NIMAS.xml; replay in
// fixtures/monkey-repro/2026-11-14-1274623784-firefox-s6-save-reopen): save and reopen lost an emptied block ("empty-content-not-saved":
// 3 blocks before, 2 after). The block was a Contents (toc) list whose only item the user had emptied to a space. Paul's rule
// (A89, "Empty paragraphs: yes"; save_reopen_empty_edge_tex.test.mjs part 6) is that an empty paragraph, list item or table row is saved
// as class="bana-empty" and read back as the same empty block. The writer did that for plain, numbered, bulleted and exercise lists,
// but not for the Contents and Index kinds: their items were written as <li class="bai-toc-entry"></li> / <li class="bai-index"></li>
// with no mark, which the reader treats as incidental filler and drops. (It showed in only about one run in two because the emptied
// item holds a space only when the user left one; with no space at all the editor has no item either.)
//
// Node only: the writer and the reader through the helpers' saveAndReopen.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { exportToNimasXml, brailleLines, upperOptions, firstDifference, saveAndReopen } from './helpers/nimas-braille.mjs';

const MODES = ['bana', 'ukaaf'];
async function sameBraille(model, label) {
  const { back, xml } = await saveAndReopen(model);
  for (const mode of MODES) {
    const d = firstDifference(brailleLines(model, upperOptions(mode)), brailleLines(back, upperOptions(mode)));
    assert.equal(d, null, `${label} (${mode}): ${d}`);
  }
  return { back, xml };
}

describe('M5: an emptied Contents or Index item is saved and read back (A89 empty blocks)', () => {
  for (const kind of ['toc', 'index']) {
    test(`a ${kind} list whose only item is empty keeps it`, async () => {
      const model = { title: null, blocks: [{ type: 'para', text: 'Before.' }, { type: 'pagenum', page: '1' }, { type: 'list', kind, style: kind, items: [{ text: '' }] }] };
      const { back, xml } = await sameBraille(model, `empty ${kind} item`);
      assert.match(xml, /<li class="[^"]*bana-empty[^"]*"><\/li>/);
      const list = back.blocks.find((b) => b.type === 'list');
      assert.ok(list, JSON.stringify(back.blocks));
      assert.equal(list.kind, kind);
      assert.deepEqual(list.items.map((i) => i.text), ['']);
      assert.ok(list.items[0].keptEmpty, 'marked keptEmpty, so the editor gives it back as an item holding a space');
      assert.equal(back.blocks.length, model.blocks.length);
    });
    test(`an empty ${kind} item between two others keeps its place`, async () => {
      const model = { title: null, blocks: [{ type: 'list', kind, style: kind, items: [{ text: 'One' }, { text: '' }, { text: 'Three' }] }] };
      const { back } = await sameBraille(model, `empty ${kind} item between two`);
      assert.deepEqual(back.blocks.find((b) => b.type === 'list').items.map((i) => i.text), ['One', '', 'Three']);
    });
  }
  test('a Contents entry with a page number and no text is not an empty item (no mark)', async () => {
    const xml = exportToNimasXml({ title: null, blocks: [{ type: 'list', kind: 'toc', style: 'toc', items: [{ text: '', page: '5' }] }] }, { title: 'T', mode: 'bana' });
    assert.doesNotMatch(xml, /bana-empty/);
  });
});
