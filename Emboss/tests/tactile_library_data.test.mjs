// The tactile graphics library the app ships (web/tactile-library/), as imported from the "emboss-tactile" package of 14 Nov 2026 by
// scripts/import-tactile-library.mjs (Paul, 14 Nov 2026: "The library contains 898 unique meanings, including 42 alternative display
// adaptations. Do not automatically shrink the 22 original-size paper exceptions."). The package itself is not in the repository; this test
// holds the library to what the package's own verifier reported, and to the rules of the import (tests/tactile_library_import.test.mjs).
// A new import of a new package changes the numbers here on purpose: change them with the package's README beside you.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unpackPins, raisedPins, paperSizeOfSvg, svgRootAttr, DISPLAY_PINS, PAPER_PROFILES, LIBRARY_SCHEMA, MEANING_SCHEMA } from '../format/tactile-library.mjs';

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'tactile-library');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(LIB, rel), 'utf8'));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const index = readJson('index.json');
const records = new Map(index.meanings.map((m) => [m.id, readJson(`meanings/${m.id}.json`)]));

// The package's own page-fit limit (README: "Paper meanings within 170 x 200 mm").
const PAGE_W = 170, PAGE_H = 200;

test('898 meanings, each once', () => {
  assert.equal(index.schema, LIBRARY_SCHEMA);
  assert.equal(index.source.schema, 'emboss-tactile-bundle-v1');
  assert.equal(index.source.packageDate, '2026-11-14');
  assert.equal(index.meanings.length, 898);
  assert.equal(new Set(index.meanings.map((m) => m.id.toLowerCase())).size, 898, 'no id twice, even ignoring capitals');
  assert.equal(index.counts.meanings, 898);
  assert.equal(fs.readdirSync(path.join(LIB, 'meanings')).length, 898, 'one record per meaning: the 281 adaptation frames are not meanings');
  for (const m of index.meanings) {
    const r = records.get(m.id);
    assert.equal(r.schema, MEANING_SCHEMA); assert.equal(r.id, m.id); assert.equal(r.label, m.label); assert.equal(r.category, m.category);
    assert.ok(m.label.trim(), `${m.id} has a label`);
  }
});

test('nothing is claimed to have been checked by touch, and the copyright notice is on everything', () => {
  assert.equal(index.physicalEvaluation, 'pending');
  assert.equal(index.copyrightNotice, 'Copyright Sensory App House Ltd, CC BY-NC 4.0');
  assert.equal(index.licence, 'CC-BY-NC-4.0');
  for (const [id, r] of records) {
    assert.equal(r.physicalEvaluation, 'pending', id);
    assert.equal(r.copyrightNotice, index.copyrightNotice, id);
    for (const d of Object.values(r.displays)) assert.equal(d.physicalEvaluation, 'pending', id);
  }
});

test('the paper drawings: three per meaning, as the import copied them, at their authored size', () => {
  let n = 0;
  for (const [id, r] of records) {
    const entry = index.meanings.find((m) => m.id === id);
    for (const [short, profile] of Object.entries(PAPER_PROFILES)) {
      const f = r.paper.files[short];
      assert.equal(f.file, `paper/${short}/${id}.svg`);
      const bytes = fs.readFileSync(path.join(LIB, f.file));
      assert.equal(sha(bytes), f.sha256, `${f.file}: the bytes the package's manifest names`);
      const text = bytes.toString('utf8');
      assert.equal(svgRootAttr(text, 'data-concept-id'), id);
      assert.equal(svgRootAttr(text, 'data-profile'), profile);
      assert.ok(text.includes('Copyright Sensory App House Ltd'), `${f.file}: the notice inside the drawing`);
      const size = paperSizeOfSvg(text);
      assert.deepEqual([size.widthMm, size.heightMm], [r.paper.widthMm, r.paper.heightMm], `${f.file}: the size on record`);
      assert.deepEqual([entry.w, entry.h], [size.widthMm, size.heightMm], `${id}: the size in the index`);
      n++;
    }
  }
  assert.equal(n, 2694);
  assert.equal(index.counts.paperFiles, 2694);
});

test('22 paper exceptions keep their original size and are marked never to be shrunk automatically; the other 876 fit 170 x 200 mm', () => {
  const exceptions = index.meanings.filter((m) => m.fit === 'exception');
  assert.equal(exceptions.length, 22);
  assert.equal(index.counts.paperExceptions, 22);
  assert.equal(index.counts.paperUnchanged + index.counts.paperRegenerated, 876);
  for (const m of index.meanings) {
    const r = records.get(m.id);
    if (m.fit === 'exception') {
      assert.equal(r.paper.fit, 'too-detailed-for-one-page', m.id);
      assert.equal(r.paper.autoFitAllowed, false, `${m.id}: must not be fitted automatically`);
      assert.ok(m.w > PAGE_W || m.h > PAGE_H, `${m.id}: ${m.w} x ${m.h} mm is larger than a page (its original size)`);
      assert.ok(r.paper.reason.trim(), `${m.id}: says why`);
    } else {
      assert.ok(['unchanged', 'regenerated'].includes(m.fit), m.id);
      assert.equal(r.paper.fit, m.fit);
      assert.equal(r.paper.autoFitAllowed, true, m.id);
      assert.ok(m.w <= PAGE_W + 1e-9 && m.h <= PAGE_H + 1e-9, `${m.id}: ${m.w} x ${m.h} mm fits a page`);
    }
  }
  // the largest is metres across: shrinking it to a page would be a 16-fold reduction
  assert.deepEqual(exceptions.map((m) => m.id).filter((id) => /gear-pair|united-states-flag|marco-polo/.test(id)).sort(),
    ['edu.external-spur-gear-pair-ratio-model', 'edu.marco-polo-route-map', 'edu.united-states-flag-layout-context']);
  assert.ok(Math.max(...exceptions.map((m) => m.w)) > 2000);
});

test('42 meanings have an adaptation sequence (37 on the Monarch, all 42 on the Dot Pad); the rest have one native frame', () => {
  const adapted = index.meanings.filter((m) => m.adapted);
  assert.equal(adapted.length, 42);
  assert.equal(adapted.filter((m) => m.adapted.monarch).length, 37);
  assert.equal(adapted.filter((m) => m.adapted.dotpad).length, 42);
  assert.deepEqual(index.counts.frames, { monarch: 1126, dotpad: 1137 });
  assert.deepEqual(index.counts.adaptationFrames, { monarch: 265, dotpad: 281 });
  const total = { monarch: 0, dotpad: 0 };
  const frameIds = new Set();
  for (const m of index.meanings) {
    const r = records.get(m.id);
    for (const short of ['monarch', 'dotpad']) {
      const d = r.displays[short];
      const { across, down } = DISPLAY_PINS[short];
      const n = m.adapted && m.adapted[short];
      if (n) {
        assert.equal(d.representation, 'adaptation-sequence', `${m.id} ${short}`);
        assert.equal(d.frames.length, n, `${m.id} ${short}: every frame of the sequence is kept`);
        assert.ok(n >= 2);
        assert.equal(d.requiresExternalTeachingKey, true);
        assert.ok(d.reason.trim() && d.acceptanceRequirement.trim(), `${m.id} ${short}: the adaptation notes`);
        assert.equal(d.baseDesignFit, 'unsuitable', `${m.id} ${short}: the single frame is still recorded as unsuitable`);
      } else {
        assert.equal(d.representation, 'single-native-frame', `${m.id} ${short}`);
        assert.equal(d.frames.length, 1);
      }
      d.frames.forEach((f, i) => {
        assert.equal(f.frameNumber, i + 1, `${m.id} ${short}: frames in order`);
        if (n) {
          assert.ok(f.title && f.title.trim(), `${f.frameId}: a title`);
          assert.ok(f.teachingKey && f.teachingKey.trim(), `${f.frameId}: a teaching key`);
          assert.ok(f.frameId.startsWith(`${m.id}.display-adaptation.`), `${f.frameId} belongs to ${m.id}`);
          frameIds.add(`${short}:${f.frameId}`);
        } else assert.equal(f.frameId, m.id);
        const grid = unpackPins(f.pins, across, down);   // throws unless exactly across x down
        assert.equal(grid.length, down);
        assert.equal(raisedPins(f.pins), f.raised);
        assert.match(f.sha256, /^[0-9a-f]{64}$/);
        total[short]++;
      });
    }
  }
  assert.deepEqual(total, { monarch: 1126, dotpad: 1137 });
  assert.equal(frameIds.size, 265 + 281, 'every frame of every sequence has an id of its own');
  // sequences run from 2 to 20 frames
  const lengths = adapted.map((m) => m.adapted.dotpad);
  assert.equal(Math.min(...lengths), 2); assert.equal(Math.max(...lengths), 20);
});

test('teaching keys: the page-fit key where the catalogue has one, and every linked teaching-key file is there', () => {
  let withKey = 0, links = 0;
  const files = new Set();
  for (const [id, r] of records) {
    if (r.paper.teachingKey) { withKey++; assert.ok(typeof r.paper.teachingKey === 'object' && (r.paper.teachingKey.text || r.paper.teachingKey.limitation), `${id}: a key with words`); }
    for (const k of r.paper.teachingKeyFiles) {
      assert.ok(fs.existsSync(path.join(LIB, k.file)), `${id}: ${k.file}`);
      files.add(k.file); links++;
    }
  }
  assert.equal(withKey, 623);
  assert.equal(links, 159); assert.equal(files.size, 70);
  assert.equal(index.counts.teachingKeyFiles, 70);
  assert.equal(fs.readdirSync(path.join(LIB, 'teaching-keys')).length, 70);
});

test('limitations and notes are kept with the library', () => {
  assert.equal(fs.readdirSync(path.join(LIB, 'limitations')).length, 898);
  assert.ok(readJson('limitations-common.json').common.length >= 5);
  for (const n of index.notes) assert.ok(fs.existsSync(path.join(LIB, n)), n);
  assert.ok(index.notes.includes('notes/README.md') && index.notes.includes('notes/display-adaptations/KNOWN-LIMITATIONS.md') && index.notes.includes('notes/pagefit/VIEWPLUS-SHADING.txt'));
});

test('no file of the library names a folder on the author\'s computer', () => {
  const all = fs.readdirSync(LIB, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
  assert.ok(all.length > 4000);
  for (const e of all) {
    const p = path.join(e.parentPath ?? e.path, e.name);
    const text = fs.readFileSync(p, 'utf8');
    assert.ok(!/\/Users\/|~\/(Documents|Downloads|Desktop)|\/Codex\//.test(text), `${path.relative(LIB, p)}: a folder of the author's computer`);   // Paul, 14 Nov 2026: not even under ~/
  }
  assert.equal(index.homePathsRemoved.length, 9);
  assert.ok(index.homePathsRemoved.every((x) => !x.file.startsWith('paper/')), 'never a drawing');
});
