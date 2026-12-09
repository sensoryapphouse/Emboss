// Found 9 Dec 2026 (after WL7 / A10): in a BANA book of several volumes with print front matter (p-pages), the volume split looked each body page's
// old number up by its position among all the pages, front pages included, so after the front matter every page kept its whole-book number:
// volume 2's text went on from 5 instead of starting again at 1 (BANA 1.15.1d: braille pages start at 1 in each volume). Volume 1's text was
// right only by chance. Now the front pages keep their p numbers and the text of every volume starts at 1.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatVolumes } from '../format/document.mjs';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const doc = (front = true) => ({ title: 'Birds', blocks: [
  { type: 'heading', level: 1, text: 'Dedication', frontMatter: front }, { type: 'para', text: 'For my mother.', frontMatter: front },
  { type: 'heading', level: 1, text: 'Preface', frontMatter: front }, { type: 'para', text: 'This book is about birds.', frontMatter: front },
  ...['Robins', 'Wrens', 'Owls'].flatMap((n, c) => [{ type: 'heading', level: 1, text: `Chapter ${c + 1} ${n}` },
    ...Array.from({ length: 14 }, (_, i) => ({ type: 'para', text: `The ${n.toLowerCase()} sing in the garden on morning number ${i + 1} of the long summer.` }))]),
] });
const nums = (brf) => brf.split('\f').filter((p) => p.trim()).map((p) => { const l = p.split('\r\n').filter((x) => x.trim()); return l[l.length - 1].trim().split(/\s+/).pop(); });
const body = (brf) => nums(brf).filter((n) => /^#/.test(n));

for (const toc of [false, true]) {
  test(`BANA volumes with front matter${toc ? ' and a contents' : ''}: the front pages keep their p numbers, every volume's text starts at 1`, () => {
    const vols = formatVolumes(doc(), { mode: 'bana', standard: 'bana', width: 32, depth: 12, translate, toc, volumePages: 6 });
    assert.ok(vols.length >= 2);
    const n1 = nums(vols[0].brf);
    assert.deepEqual(n1.filter((n) => /^P/.test(n)), toc ? ['P#A', 'P#B', 'P#C'] : ['P#A', 'P#B'], JSON.stringify(n1));
    vols.forEach((v, i) => {
      const b = body(v.brf);
      assert.deepEqual(b, b.map((_, k) => `#${'ABCDEFGHIJ'[k]}`), `volume ${i + 1}: ${JSON.stringify(nums(v.brf))}`);
    });
  });
}
test('without front matter: as before', () => {
  const vols = formatVolumes(doc(false), { mode: 'bana', standard: 'bana', width: 32, depth: 12, translate, volumePages: 6 });
  vols.forEach((v) => { const b = body(v.brf); assert.deepEqual(b, b.map((_, k) => `#${'ABCDEFGHIJ'[k]}`)); });
});
// A10 with front matter (9 Dec 2026): the per-volume contents now covers a book with print front matter too - the front headings at their p pages in
// volume 1's contents, the chapters at their pages in their own volume, and a later volume its own contents (unless the contents would change length,
// which the front pages' numbers depend on: then the contents stays as before, in volume 1).
test('BANA volumes with front matter and a contents: each volume has its own contents, citing the pages printed', () => {
  const vols = formatVolumes(doc(), { mode: 'bana', standard: 'bana', width: 32, depth: 12, translate, toc: true, volumePages: 6 });
  const pagesOf = (brf) => brf.split('\f').filter((p) => p.trim()).map((p) => p.split('\r\n').filter((x) => x.trim()).map((x) => x.trim()));
  const v1 = pagesOf(vols[0].brf), toc1 = v1.filter((p) => p.some((l) => /,3T5TS/.test(l))).flat();
  assert.ok(toc1.some((l) => /D\$ICA;N .*P#B$/.test(l)) && toc1.some((l) => /PREFACE .*P#C$/.test(l)), 'front headings at their p pages');
  vols.forEach((v, i) => {
    const P = pagesOf(v.brf);
    const toc = P.filter((p) => p.some((l) => /,3T5TS/.test(l))).flat();
    assert.ok(toc.length, `volume ${i + 1} has a contents`);
    for (const pg of P.filter((p) => !p.some((l) => /,3T5TS/.test(l)))) {
      const head = pg.find((l) => /^,\*APT\] #\w ,\w+$/.test(l));
      if (!head) continue;
      const entry = toc.find((l) => l.startsWith(head) && /"""/.test(l));
      assert.ok(entry, `volume ${i + 1} lists ${head}`);
      assert.equal(entry.split(/\s+/).pop(), pg[pg.length - 1].split(/\s+/).pop(), `volume ${i + 1}: ${head}`);
    }
  });
});
