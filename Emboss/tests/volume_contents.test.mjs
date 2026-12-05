// A10 (BANA Formats 2.10.9, 2.10.10; built 5 Dec 2026): a multi-volume book's contents, volume by volume. Braille pages start again at 1 in
// each volume, so an entry cites its heading's page in its own volume (the number printed on that page). Volume 1 has the whole contents with
// "Volume 1" centred under the heading and each later volume's entries after a blank line and its own centred identifier, in transcriber's
// note indicators (2.10.9a, b, d). Each later volume has only its own entries (2.10.10); a volume that begins in the middle of a chapter lists
// that chapter first with "(cont.)" at the volume's first page (2.10.10a). UKAAF and one-volume books unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatVolumes } from '../format/document.mjs';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const NAMES = ['Robins', 'Wrens', 'Owls', 'Larks'];
const doc = () => ({ title: 'Birds', blocks: NAMES.flatMap((n, c) => [
  { type: 'heading', level: 1, text: `Chapter ${c + 1} ${n}` },
  ...Array.from({ length: 14 }, (_, i) => ({ type: 'para', text: `The ${n.toLowerCase()} sing in the garden on morning number ${i + 1} of the long summer.` })),
]) });
const opts = (mode, extra = {}) => ({ mode, standard: mode, width: 32, depth: 12, translate, toc: true, volumePages: 6, ...extra });
const pages = (brf) => brf.split('\f').filter((p) => p.trim()).map((p) => p.split('\r\n'));
const lastNum = (pg) => { const l = pg.filter((x) => x.trim()); return l[l.length - 1].trim().split(/\s+/).pop(); };
const isToc = (pg) => pg.some((l) => /,3T5TS/.test(l));
const chapterOf = (i) => new RegExp(`,\\*APT] #${'ABCD'[i]}`);

test('volume 1: the whole contents, by volume, each entry at its page in its own volume', () => {
  const vols = formatVolumes(doc(), opts('bana'));
  assert.ok(vols.length >= 3, `volumes: ${vols.length}`);
  const P = pages(vols[0].brf);
  const toc = P.filter(isToc).flat();
  assert.ok(toc.some((l) => /^\s*@\.<,VOLUME #A@\.>$/.test(l)), 'Volume 1 centred, in TN indicators');
  assert.ok(toc.some((l) => /^\s*@\.<,VOLUME #B@\.>$/.test(l)), 'Volume 2 before its entries');
  const v2 = toc.findIndex((l) => /,VOLUME #B/.test(l));
  assert.equal(toc[v2 - 1].trim(), '', 'a blank line before Volume 2');
  assert.notEqual(toc[v2 + 1].trim(), '', 'no blank line after it');
  // every entry cites the number printed on its chapter's page in its volume
  vols.forEach((v, vi) => {
    const VP = pages(v.brf);
    NAMES.forEach((_, ci) => {
      const at = VP.findIndex((pg) => !isToc(pg) && pg.some((l) => chapterOf(ci).test(l) && !/"""/.test(l)));
      if (at < 0) return;
      const entry = toc.find((l) => chapterOf(ci).test(l) && /"/.test(l));
      assert.ok(entry, `contents entry for chapter ${ci + 1}`);
      assert.equal(entry.trim().split(/\s+/).pop(), lastNum(VP[at]), `chapter ${ci + 1} in volume ${vi + 1}`);
    });
  });
});
test('a later volume: only its own entries; begun inside a chapter, that chapter first with (cont.) at page 1', () => {
  const vols = formatVolumes(doc(), opts('bana'));
  for (let vi = 1; vi < vols.length; vi++) {
    const P = pages(vols[vi].brf);
    const toc = P.filter(isToc).flat();
    assert.ok(toc.length, `volume ${vi + 1} has its contents`);
    assert.ok(!toc.some((l) => /,VOLUME/.test(l)), 'no volume identifiers outside volume 1 (2.10.10b)');
    const own = NAMES.map((_, ci) => ci).filter((ci) => P.some((pg) => !isToc(pg) && pg.some((l) => chapterOf(ci).test(l) && !/"/.test(l))));
    for (const ci of own) assert.ok(toc.some((l) => chapterOf(ci).test(l)), `volume ${vi + 1} lists chapter ${ci + 1}`);
    const cont = toc.find((l) => /"<3T4">/.test(l));
    if (cont) assert.match(cont, /#A$/, 'the continued chapter at the volume\'s first page');
    const listed = NAMES.map((_, ci) => ci).filter((ci) => toc.some((l) => chapterOf(ci).test(l)));
    assert.ok(listed.every((ci) => own.includes(ci) || (cont && chapterOf(ci).test(cont))), `volume ${vi + 1} lists only its own chapters: ${listed}`);
  }
  assert.ok(vols.slice(1).some((v) => /"<3T4">/.test(v.brf)), 'some volume begins inside a chapter');
});
test('UKAAF: unchanged (the contents in volume 1 only)', () => {
  const vols = formatVolumes(doc(), opts('ukaaf'));
  assert.ok(vols.length >= 2);
  assert.ok(vols.slice(1).every((v) => !/,3T5TS/.test(v.brf)));
});
