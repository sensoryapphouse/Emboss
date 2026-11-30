// The import of the tactile graphics library (Paul, 14 Nov 2026: "Extract the ZIP and use emboss-tactile/manifest.json as the import manifest.
// Resolve paths from the extracted emboss-tactile/ folder. Preserve adaptation frame sequences and teaching keys. ... Do not automatically
// shrink the 22 original-size paper exceptions."). scripts/lib/tactile-library-import.mjs does the import; format/tactile-library.mjs holds
// the pin arithmetic the importer and the app share.
//
// The test builds a small package of the same shape as the real one (three meanings: a plain one, a paper exception, and one whose Dot Pad
// selection is an adaptation sequence of three frames), imports it, and then damages it in the ways an import must refuse.
// With EMBOSS_TACTILE_PACKAGE=/path/to/emboss-tactile it also imports the real package and compares every paper drawing and every frame
// with the package (it is not in the repository: 362 MB).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { importTactileLibrary, ImportError, jsonPointer, withoutHomePaths } from '../scripts/lib/tactile-library-import.mjs';
import { packPins, unpackPins, raisedPins, pinsFromDisplaySvg, paperSizeOfSvg, paperProfileOf, displayProfileOf, DISPLAY_PINS, PAPER_PROFILES, DISPLAY_PROFILES } from '../format/tactile-library.mjs';
import { precomputedPinGrid } from '../format/tactile-svg.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const NOTICE = '<metadata id="copyright-notice" data-license="CC-BY-NC-4.0">Copyright Sensory App House Ltd, CC BY-NC 4.0.</metadata>';

// ---- a small package ----
function pinRows(across, on) {   // on: [[x, y], ...]
  const rows = Array.from({ length: 40 }, () => Array(across).fill('0'));
  for (const [x, y] of on) rows[y][x] = '1';
  return rows.map((r) => r.join(''));
}
function displaySvg({ id, parent, profile, across, on }) {
  const rows = pinRows(across, on);
  const rects = on.map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="#000000" id="pin-${y}-${x}" />`).join('');
  return `<?xml version='1.0' encoding='utf-8'?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${across}" height="40" viewBox="0 0 ${across} 40" data-concept-id="${id}"${parent ? ` data-parent-concept-id="${parent}"` : ''} data-profile="${profile}" data-pins="${rows.join(' ')}">${rects}${NOTICE}</svg>`;
}
function paperSvg({ id, profile, w, h, origin = '0 0' }) {
  return `<?xml version='1.0' encoding='utf-8'?>\n<svg xmlns="http://www.w3.org/2000/svg" data-concept-id="${id}" width="${w}mm" height="${h}mm" viewBox="${origin} ${w} ${h}" data-profile="${profile}" data-physical-evaluation="pending"><rect width="${w}" height="${h}" fill="#ffffff"/><circle cx="50" cy="50" r="30" fill="none" stroke="#000000" stroke-width="1.4"/><!-- ${profile} -->${NOTICE}</svg>`;
}

function makePackage(dir, tweak = () => {}) {
  const files = new Map();   // path -> bytes
  const put = (p, text) => { files.set(p, Buffer.from(text, 'utf8')); return { path: p, sha256: sha(Buffer.from(text, 'utf8')) }; };
  const meanings = [];
  const catMeanings = [];
  const adaptMeanings = [];
  const adaptFrames = [];
  const limitations = { common: ['An experimental collection.'], basis: 'Existing records.', pagefit_scope_note: 'Scope.', records: {} };
  const key = put('tactile-pagefit/companions/circle-teaching-key.txt', 'CIRCLE: one closed round line. Made at /Users/someone/work/circle on a Tuesday.');

  const add = ({ id, label, category, w, h, fit, adaptDotpad = 0, keys = [] }) => {
    const slug = id.split('.').slice(1).join('.');
    const master = put(`tactile-pagefit/masters/${category}/${slug}.svg`, `<svg xmlns="http://www.w3.org/2000/svg"><!-- master ${id} --></svg>`);
    const paper = {};
    for (const profile of Object.values(PAPER_PROFILES)) {
      const e = put(`tactile-pagefit/exports/${profile}/${category}/${slug}.svg`, paperSvg({ id, profile, w, h, origin: id === 'edu.circle' ? '14.3 14.3' : '0 0' }));
      paper[profile] = { path: e.path, sha256: e.sha256, master_path: master.path, master_sha256: master.sha256 };
    }
    const displays = {};
    for (const [short, profile] of Object.entries(DISPLAY_PROFILES)) {
      const across = DISPLAY_PINS[short].across;
      const dmaster = put(`tactile-pagefit/display-masters/${category}/${slug}-${short}.svg`, `<svg xmlns="http://www.w3.org/2000/svg"><!-- display master ${id} ${short} --></svg>`);
      if (short === 'dotpad' && adaptDotpad) {
        const frames = [];
        for (let n = 1; n <= adaptDotpad; n++) {
          const nn = String(n).padStart(2, '0');
          const fid = `${id}.display-adaptation.${nn}`;
          const fm = put(`tactile-display-adaptations/masters/${category}/${slug}/${nn}.svg`, `<svg xmlns="http://www.w3.org/2000/svg"><!-- frame master ${fid} --></svg>`);
          const e = put(`tactile-display-adaptations/exports/${profile}/${category}/${slug}/${nn}.svg`, displaySvg({ id: fid, parent: id, profile, across, on: [[n, n], [59, 39], [0, 0]] }));
          frames.push({ frame_id: fid, frame_number: n, title: `Layer ${n}`, teaching_key: `Key of layer ${n}: read it before layer ${n + 1}.`, path: e.path, sha256: e.sha256, master_path: fm.path, master_sha256: fm.sha256 });
          adaptFrames.push({ frame_id: fid, frame_number: n, parent_concept_id: id });
        }
        displays[profile] = { representation: 'adaptation-sequence', digital_fit: 'simplified', base_design_fit: 'unsuitable', reason: 'Layers replace one crowded frame.',
          acceptance_requirement: 'Keep every layer in register.', requires_external_teaching_key: true, physical_evaluation: 'pending', frames };
        adaptMeanings.push({ parent_concept_id: id, label, adaptation_note: 'Layers replace one crowded frame.', adaptation_kind: 'registered layers', frame_count: adaptDotpad });
      } else {
        const e = put(`tactile-pagefit/exports/${profile}/${category}/${slug}.svg`, displaySvg({ id, profile, across, on: [[1, 2], [across - 1, 39], [across - 2, 3]] }));
        displays[profile] = { representation: 'single-native-frame', digital_fit: 'good', reason: 'It fits.', physical_evaluation: 'pending',
          frames: [{ frame_id: id, frame_number: 1, path: e.path, sha256: e.sha256, master_path: dmaster.path, master_sha256: dmaster.sha256 }],
          teaching_key_source: `tactile-pagefit/catalogue.json#/meanings/${catMeanings.length}` };
      }
    }
    meanings.push({ concept_id: id, label, category, pagefit_catalogue_meaning_pointer: `/meanings/${catMeanings.length}`,
      paper_fit: fit, paper_fit_reason: `Reason for ${id}.`, paper_auto_fit_allowed: fit !== 'too-detailed-for-one-page', paper, displays });
    catMeanings.push({ concept_id: id, label, category, definition: '', review_basis: 'screen inspection; physical evaluation pending',
      teaching_keys: keys.map((k) => ({ path: k.path.replace('tactile-pagefit/', ''), sha256: k.sha256 })),
      page_fit: fit, page_fit_teaching_key: JSON.stringify({ text: `Teaching key of ${label}.`, limitation: 'Physical evaluation pending.' }),
      display_fit: JSON.stringify({ 'monarch-display-v1': { display_fit: 'good', reason: 'It fits.', physical_evaluation: 'pending', screen_observation: 'Seen whole on screen.', grid_checks: '{}' },
        'dotpad-display-v1': { display_fit: 'good', reason: 'It fits.', physical_evaluation: 'pending', screen_observation: 'Seen whole on screen.' } }) });
    limitations.records[id] = { label, basis: 'records', notes: [{ profile: 'swell-paper-v1', topic: 'Scope', text: `Made at /Users/someone/models/${slug}/data.json; not checked by touch.` }] };
  };
  add({ id: 'edu.circle', label: 'Circle', category: 'education/geometry/shapes', w: 100, h: 100, fit: 'unchanged', keys: [key] });
  add({ id: 'edu.Big-map', label: 'Big map', category: 'education/geography/maps', w: 1800, h: 2400, fit: 'too-detailed-for-one-page' });
  add({ id: 'aac.layered-flag', label: 'Layered flag', category: 'home/personal-care', w: 170, h: 120, fit: 'regenerated', adaptDotpad: 3, keys: [key] });

  const pagefit = { physical_evaluation: 'pending', copyright_notice: 'Copyright Sensory App House Ltd, CC BY-NC 4.0.', license: 'CC-BY-NC-4.0', license_uri: 'https://creativecommons.org/licenses/by-nc/4.0/', meanings: catMeanings };
  const adaptations = { physical_evaluation: 'pending', meanings: adaptMeanings, frames: adaptFrames };
  const manifest = { schema: 'emboss-tactile-bundle-v1', package_date: '2026-11-14', unique_meanings: meanings.length, physical_evaluation: 'pending',
    copyright_notice: 'Copyright Sensory App House Ltd, CC BY-NC 4.0', counts: { pagefit_meanings: 2, paper_original_size_exceptions: 1, adapted_meanings: 1, adaptation_exports: 3, total_exports: 9 + 2 + 2 + 1 + 3 },
    collections: {}, meanings };
  const ctx = { files, put, manifest, pagefit, adaptations, limitations };
  tweak(ctx);
  const pf = put('tactile-pagefit/catalogue.json', JSON.stringify(ctx.pagefit));
  const ad = put('tactile-display-adaptations/catalogue.json', JSON.stringify(ctx.adaptations));
  put('tactile-pagefit/known-limitations.json', JSON.stringify(ctx.limitations));
  put('README.md', '# A small package\n');
  put('tactile-display-adaptations/KNOWN-LIMITATIONS.md', 'Frames are not at one scale.\n');
  ctx.manifest.collections = ctx.manifest.collections.pagefit ? ctx.manifest.collections
    : { pagefit: { catalogue: pf.path, catalogue_sha256: pf.sha256 }, adaptations: { catalogue: ad.path, catalogue_sha256: ad.sha256 } };
  if (ctx.afterCatalogues) ctx.afterCatalogues(ctx);
  put('manifest.json', JSON.stringify(ctx.manifest));
  for (const [p, bytes] of files) { const full = path.join(dir, ...p.split('/')); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, bytes); }
  return ctx;
}

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emboss-tactile-import-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { pkg: path.join(dir, 'emboss-tactile'), out: path.join(dir, 'library') };
}
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const listFiles = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join('/')).sort();

// ---- the pin arithmetic ----
test('pins pack and unpack exactly, at both display sizes, and agree with the reader the previews already use', () => {
  for (const [name, { across, down }] of Object.entries(DISPLAY_PINS)) {
    let seed = across * 7919;
    const rows = Array.from({ length: down }, () => Array.from({ length: across }, () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % 3 === 0 ? '1' : '0'; }).join(''));
    const hex = packPins(rows);
    assert.equal(hex.length, (across / 2) * (down / 4) * 2, `${name}: hex length`);
    const back = unpackPins(hex, across, down);
    assert.deepEqual(back.map((r) => Array.from(r).join('')), rows, `${name}: the same pins come back`);
    assert.equal(raisedPins(hex), rows.join('').split('1').length - 1, `${name}: raised pins counted`);
    // format/tactile-svg.mjs precomputedPinGrid reads data-<device>-matrix in this encoding (the graph plotter's): a library frame uses the same path
    const viaPreview = precomputedPinGrid(`<svg data-${name}-matrix="${hex}"></svg>`, name);
    assert.deepEqual(viaPreview.map((r) => Array.from(r).join('')), rows, `${name}: precomputedPinGrid reads the same pins`);
  }
});

test('a frame is never padded, cropped or stretched: wrong sizes are refused', () => {
  assert.throws(() => packPins(Array(39).fill('0'.repeat(96))), /multiple of 4/);
  assert.throws(() => packPins(Array(40).fill('0'.repeat(95))), /even number/);
  assert.throws(() => packPins([...Array(39).fill('0'.repeat(96)), '0'.repeat(94)]), /row 40 has 94/);
  assert.throws(() => packPins([...Array(39).fill('0'.repeat(96)), '0'.repeat(95) + '2']), /0 or 1/);
  assert.throws(() => unpackPins('00'.repeat(479), 96, 40), /960 needed/);
  assert.throws(() => unpackPins('00'.repeat(480), 60, 40), /600 needed/);   // a Monarch frame is not a Dot Pad frame
});

test('a display SVG is read from data-pins and checked against what it draws', () => {
  const ok = displaySvg({ id: 'x', profile: 'monarch-display-v1', across: 96, on: [[0, 0], [95, 39]] });
  const rows = pinsFromDisplaySvg(ok, 96);
  assert.equal(rows.length, 40); assert.equal(rows[0][0], '1'); assert.equal(rows[39][95], '1');
  assert.throws(() => pinsFromDisplaySvg(ok, 60), /viewBox/);
  assert.throws(() => pinsFromDisplaySvg(ok.replace('<rect x="0" y="0"', '<rect x="5" y="5"'), 96), /raised in data-pins but not drawn/);
  assert.throws(() => pinsFromDisplaySvg(ok.replace(/<rect x="95"[^>]*>/, ''), 96), /not drawn/);
  assert.throws(() => pinsFromDisplaySvg(ok.replace('width="1" height="1"', 'width="2" height="1"'), 96), /not one pin/);
});

test('a paper drawing keeps its authored size: millimetres on the root, whatever the viewBox origin', () => {
  assert.deepEqual(paperSizeOfSvg(paperSvg({ id: 'a', profile: 'swell-paper-v1', w: 170, h: 200 })), { widthMm: 170, heightMm: 200 });
  assert.deepEqual(paperSizeOfSvg(paperSvg({ id: 'a', profile: 'swell-paper-v1', w: 161.4, h: 101.4, origin: '14.3 14.3' })), { widthMm: 161.4, heightMm: 101.4 });
  assert.throws(() => paperSizeOfSvg('<svg width="170" height="200" viewBox="0 0 170 200"></svg>'), /mm/);
  assert.throws(() => paperSizeOfSvg('<svg width="170mm" height="200mm" viewBox="0 0 340 400"></svg>'), /viewBox/);
});

test('which drawing a target uses', () => {
  assert.equal(paperProfileOf('swell'), 'swell');
  assert.equal(paperProfileOf('viewplus'), 'viewplus'); assert.equal(paperProfileOf('aph'), 'viewplus');
  assert.equal(paperProfileOf('index'), 'index'); assert.equal(paperProfileOf('romeo'), 'index');
  assert.equal(paperProfileOf(null), 'swell'); assert.equal(paperProfileOf('monarch'), 'swell');
  assert.equal(displayProfileOf('monarch'), 'monarch'); assert.equal(displayProfileOf('dotpad'), 'dotpad'); assert.equal(displayProfileOf('swell'), null);
});

test('JSON Pointers resolve; home folders are taken out of paths, and nothing else is', () => {
  assert.equal(jsonPointer({ meanings: [{ a: 1 }, { a: 2 }] }, '/meanings/1').a, 2);
  assert.equal(jsonPointer({ 'a/b': { '~': 5 } }, '/a~1b/~0'), 5);
  assert.throws(() => jsonPointer({ meanings: [] }, '/meanings/3'), ImportError);
  // Paul, 14 Nov 2026 ("Fix home folder paths"): no folder of the author's computer is left, not even under ~/. A path is cut back to the part
  // inside the work (from the first work/, outputs/ or SVGs/ folder), or to its file name.
  const W = "[author's working files]";
  assert.equal(withoutHomePaths('made at /Users/someone/work/x.json'), `made at ${W}/work/x.json`);
  assert.equal(withoutHomePaths('/Users/someone/Documents/Codex/2026-10-22/a-project/work/parallel-tactile/403-author/prep.py'), `${W}/work/parallel-tactile/403-author/prep.py`);
  assert.equal(withoutHomePaths('"/Users/someone/Documents/Codex/2026-10-22/a-project/outputs/x/y.json"'), `"${W}/outputs/x/y.json"`);
  assert.equal(withoutHomePaths('see /Users/someone/Downloads/symbols/SVGs/tactile-pagefit/` now'), `see ${W}/SVGs/tactile-pagefit/\` now`);
  assert.equal(withoutHomePaths('/Users/someone/models/circle/data.json.'), `${W}/data.json.`);
  assert.equal(withoutHomePaths('C:\\Users\\someone\\Desktop\\work\\a.txt'), `${W}/work/a.txt`);
  assert.equal(withoutHomePaths('~/Documents/Codex/2026-10-22/a-project/work/b.json'), `${W}/work/b.json`, 'one the import already shortened to ~/ is cut back too');
  assert.ok(!/Users|Documents|Codex|Downloads|someone/.test(withoutHomePaths('/Users/someone/Documents/Codex/2026-10-22/a-project/work/b.json /Users/someone/Downloads/x.svg')));
  assert.equal(withoutHomePaths('tactile-pagefit/exports/swell-paper-v1/home/personal-care/comb.svg'), 'tactile-pagefit/exports/swell-paper-v1/home/personal-care/comb.svg');
  assert.equal(withoutHomePaths('runs first/home/third'), 'runs first/home/third');
});

// ---- the import ----
test('the import keeps every meaning once, the paper drawings byte for byte, and each display selection whole', (t) => {
  const { pkg, out } = scratch(t);
  const ctx = makePackage(pkg);
  const r = importTactileLibrary({ root: pkg, out });
  assert.deepEqual({ m: r.counts.meanings, ex: r.counts.paperExceptions, ad: r.counts.adaptedMeanings, adM: r.counts.adaptedMonarch, adD: r.counts.adaptedDotpad },
    { m: 3, ex: 1, ad: 1, adM: 0, adD: 1 }, 'three meanings: the three frames of the sequence are not meanings');
  assert.deepEqual(r.counts.frames, { monarch: 3, dotpad: 5 });

  const index = readJson(path.join(out, 'index.json'));
  assert.equal(index.schema, 'emboss-tactile-library-v1');
  assert.equal(index.physicalEvaluation, 'pending');
  assert.equal(index.copyrightNotice, 'Copyright Sensory App House Ltd, CC BY-NC 4.0');
  assert.deepEqual(index.meanings.map((m) => m.id), ['edu.circle', 'edu.Big-map', 'aac.layered-flag'], 'the manifest order, by concept_id');
  assert.deepEqual(index.meanings[1], { id: 'edu.Big-map', label: 'Big map', category: 'education/geography/maps', w: 1800, h: 2400, fit: 'exception' });
  assert.deepEqual(index.meanings[2].adapted, { dotpad: 3 });
  assert.equal(index.meanings[0].adapted, undefined);

  // paper: byte for byte, all three profiles, the notice still inside
  for (const m of ctx.manifest.meanings) {
    for (const [short, profile] of Object.entries(PAPER_PROFILES)) {
      const copied = fs.readFileSync(path.join(out, 'paper', short, `${m.concept_id}.svg`));
      assert.ok(copied.equals(ctx.files.get(m.paper[profile].path)), `${m.concept_id} ${short}: byte for byte`);
      assert.ok(copied.includes('Copyright Sensory App House Ltd'), 'the notice is kept');
    }
  }

  // the exception: its original size, and the flag that forbids shrinking it
  const big = readJson(path.join(out, 'meanings', 'edu.Big-map.json'));
  assert.equal(big.paper.fit, 'too-detailed-for-one-page');
  assert.equal(big.paper.autoFitAllowed, false);
  assert.deepEqual([big.paper.widthMm, big.paper.heightMm], [1800, 2400]);
  assert.equal(readJson(path.join(out, 'meanings', 'edu.circle.json')).paper.autoFitAllowed, true);

  // the adaptation sequence: every frame, in order, with its id, title and teaching key; the reason and the requirement
  const flag = readJson(path.join(out, 'meanings', 'aac.layered-flag.json'));
  const seq = flag.displays.dotpad;
  assert.equal(seq.representation, 'adaptation-sequence');
  assert.equal(seq.baseDesignFit, 'unsuitable');
  assert.equal(seq.reason, 'Layers replace one crowded frame.');
  assert.equal(seq.acceptanceRequirement, 'Keep every layer in register.');
  assert.equal(seq.requiresExternalTeachingKey, true);
  assert.equal(seq.adaptationKind, 'registered layers');
  assert.equal(seq.physicalEvaluation, 'pending');
  assert.deepEqual(seq.frames.map((f) => [f.frameId, f.frameNumber, f.title, f.teachingKey]), [
    ['aac.layered-flag.display-adaptation.01', 1, 'Layer 1', 'Key of layer 1: read it before layer 2.'],
    ['aac.layered-flag.display-adaptation.02', 2, 'Layer 2', 'Key of layer 2: read it before layer 3.'],
    ['aac.layered-flag.display-adaptation.03', 3, 'Layer 3', 'Key of layer 3: read it before layer 4.'],
  ]);
  seq.frames.forEach((f, i) => {
    const grid = unpackPins(f.pins, 60, 40);
    const on = []; grid.forEach((row, y) => row.forEach((v, x) => { if (v) on.push(`${x},${y}`); }));
    assert.deepEqual(on.sort(), [`${i + 1},${i + 1}`, '59,39', '0,0'].sort(), `frame ${i + 1}: exactly the pins of its own SVG (the layers are not merged)`);
    assert.equal(f.raised, 3);
    assert.equal(f.sha256, sha(ctx.files.get(f.sourcePath)), 'the hash of the SVG the pins came from');
  });
  // the same meaning on the Monarch is a single native frame, with the observation from the page-fit catalogue
  assert.equal(flag.displays.monarch.representation, 'single-native-frame');
  assert.equal(flag.displays.monarch.frames.length, 1);
  assert.equal(flag.displays.monarch.screenObservation, 'Seen whole on screen.');
  assert.equal(flag.displays.monarch.frames[0].title, undefined);

  // teaching keys: the page-fit key, and the linked text file kept once for the two meanings that share it
  assert.deepEqual(flag.paper.teachingKey, { text: 'Teaching key of Layered flag.', limitation: 'Physical evaluation pending.' });
  assert.deepEqual(flag.paper.teachingKeyFiles.map((k) => k.file), ['teaching-keys/circle-teaching-key.txt']);
  assert.equal(r.counts.teachingKeyFiles, 1); assert.equal(r.counts.teachingKeyLinks, 2);
  const keyText = fs.readFileSync(path.join(out, 'teaching-keys', 'circle-teaching-key.txt'), 'utf8');
  assert.equal(keyText, "CIRCLE: one closed round line. Made at [author's working files]/work/circle on a Tuesday.", 'no folder of the author\'s computer; the key is otherwise as written');
  assert.ok(r.homePathsRemoved.some((x) => x.file === 'teaching-keys/circle-teaching-key.txt'));
  assert.deepEqual(index.homePathsRemoved.map((x) => x.file).sort(), ['limitations/aac.layered-flag.json', 'limitations/edu.Big-map.json', 'limitations/edu.circle.json', 'teaching-keys/circle-teaching-key.txt']);
  assert.ok(!listFiles(out).some((f) => /\/Users\/|~\//.test(fs.readFileSync(path.join(out, f), 'utf8'))), 'no home folder, not even as ~/, in anything written');

  // limitations and notes
  assert.equal(readJson(path.join(out, 'limitations', 'edu.circle.json')).notes[0].topic, 'Scope');
  assert.deepEqual(readJson(path.join(out, 'limitations-common.json')).common, ['An experimental collection.']);
  assert.equal(fs.readFileSync(path.join(out, 'notes', 'README.md'), 'utf8'), '# A small package\n');

  // nothing but the library is written: no masters, no display SVGs
  const files = listFiles(out);
  assert.equal(files.filter((f) => f.startsWith('paper/')).length, 9);
  assert.ok(!files.some((f) => /master|exports|display-adaptations\/exports/.test(f)), files.join('\n'));
  // the package itself is untouched
  for (const [p, bytes] of ctx.files) assert.ok(fs.readFileSync(path.join(pkg, ...p.split('/'))).equals(bytes), `${p} unchanged`);
});

test('--keep-home-paths copies the text files unchanged', (t) => {
  const { pkg, out } = scratch(t);
  makePackage(pkg);
  const r = importTactileLibrary({ root: pkg, out, keepHomePaths: true });
  assert.deepEqual(r.homePathsRemoved, []);
  assert.ok(fs.readFileSync(path.join(out, 'teaching-keys', 'circle-teaching-key.txt'), 'utf8').includes('/Users/someone/work/circle'));
});

test('importing twice gives the same files; an existing folder is only replaced when asked, and only if this import made it', (t) => {
  const { pkg, out } = scratch(t);
  makePackage(pkg);
  importTactileLibrary({ root: pkg, out });
  const first = Object.fromEntries(listFiles(out).map((f) => [f, sha(fs.readFileSync(path.join(out, f)))]));
  assert.throws(() => importTactileLibrary({ root: pkg, out }), /--replace/);
  importTactileLibrary({ root: pkg, out, replace: true });
  assert.deepEqual(Object.fromEntries(listFiles(out).map((f) => [f, sha(fs.readFileSync(path.join(out, f)))])), first);
  const other = path.join(path.dirname(out), 'somebody-elses-folder');
  fs.mkdirSync(other); fs.writeFileSync(path.join(other, 'keep.txt'), 'mine');
  assert.throws(() => importTactileLibrary({ root: pkg, out: other, replace: true }), /not a tactile library made by this import/);
  assert.equal(fs.readFileSync(path.join(other, 'keep.txt'), 'utf8'), 'mine');
});

// ---- what an import must refuse (and leave nothing behind) ----
const refuses = (name, tweak, pattern, damage) => test(`refused: ${name}`, (t) => {
  const { pkg, out } = scratch(t);
  const ctx = makePackage(pkg, tweak || (() => {}));
  if (damage) damage(pkg, ctx);
  assert.throws(() => importTactileLibrary({ root: pkg, out }), (e) => e instanceof ImportError && pattern.test(e.message), `expected ${pattern}`);
  assert.ok(!fs.existsSync(out), 'nothing written');
  assert.ok(!fs.existsSync(`${out}.importing`), 'no half-made folder left');
});
const firstFrame = (c, id, profile) => c.manifest.meanings.find((m) => m.concept_id === id).displays[profile].frames[0];

refuses('a different schema', (c) => { c.manifest.schema = 'emboss-tactile-bundle-v2'; }, /schema/);
refuses('a paper drawing changed after the manifest was made', null, /SHA-256/, (pkg, c) => {
  const p = c.manifest.meanings[0].paper['index-embossed-v1'].path;
  fs.appendFileSync(path.join(pkg, ...p.split('/')), ' ');
});
refuses('a display frame changed after the manifest was made', null, /SHA-256/, (pkg, c) => {
  const p = firstFrame(c, 'aac.layered-flag', 'dotpad-display-v1').path;
  fs.appendFileSync(path.join(pkg, ...p.split('/')), '\n');
});
refuses('a missing file', null, /missing file/, (pkg, c) => { fs.rmSync(path.join(pkg, ...c.manifest.meanings[1].paper['swell-paper-v1'].path.split('/'))); });
refuses('a path that climbs out of the package', (c) => { c.manifest.meanings[0].paper['swell-paper-v1'].path = '../outside.svg'; }, /leaves the package/);
refuses('an absolute path', (c) => { c.manifest.meanings[0].paper['swell-paper-v1'].path = '/etc/hosts'; }, /leaves the package/);
refuses('the same concept_id twice', (c) => { c.manifest.meanings.push({ ...c.manifest.meanings[0] }); c.manifest.unique_meanings = 4; }, /appears twice/);
refuses('two concept_ids that differ only in capitals', (c) => { c.manifest.meanings.push({ ...c.manifest.meanings[1], concept_id: 'edu.big-map' }); c.manifest.unique_meanings = 4; }, /appears twice/);
refuses('a count of meanings that is not the number listed', (c) => { c.manifest.unique_meanings = 4; }, /unique_meanings/);
refuses('an exception that allows automatic fitting', (c) => { c.manifest.meanings[1].paper_auto_fit_allowed = true; }, /paper_auto_fit_allowed/);
refuses('an ordinary meaning that forbids automatic fitting', (c) => { c.manifest.meanings[0].paper_auto_fit_allowed = false; }, /paper_auto_fit_allowed/);
refuses('frames out of order', (c) => { const fr = c.manifest.meanings[2].displays['dotpad-display-v1'].frames; [fr[0], fr[1]] = [fr[1], fr[0]]; }, /listed in order/);
refuses('a frame of a sequence without its teaching key', (c) => { delete c.manifest.meanings[2].displays['dotpad-display-v1'].frames[1].teaching_key; }, /no title or no teaching key/);
refuses('a frame of a sequence without its title', (c) => { c.manifest.meanings[2].displays['dotpad-display-v1'].frames[2].title = ''; }, /no title or no teaching key/);
refuses('a single native frame with two frames', (c) => { const d = c.manifest.meanings[0].displays['monarch-display-v1']; d.frames.push({ ...d.frames[0], frame_number: 2, frame_id: 'x' }); }, /single native frame but lists 2/);
refuses('a sequence reduced to nothing', (c) => { c.manifest.meanings[2].displays['dotpad-display-v1'].frames = []; }, /no frames/);
refuses('a Monarch frame given as the Dot Pad frame', (c) => { c.manifest.meanings[0].displays['dotpad-display-v1'].frames[0] = { ...c.manifest.meanings[0].displays['monarch-display-v1'].frames[0] }; }, /made for monarch-display-v1/);
refuses('a drawing of another meaning', (c) => { c.manifest.meanings[0].paper['swell-paper-v1'] = { ...c.manifest.meanings[2].paper['swell-paper-v1'] }; }, /is the drawing of aac\.layered-flag/);
refuses('a paper drawing for the wrong profile', (c) => { c.manifest.meanings[0].paper['swell-paper-v1'] = { ...c.manifest.meanings[0].paper['index-embossed-v1'] }; }, /made for index-embossed-v1/);
refuses('a catalogue pointer that leads to another meaning', (c) => { c.manifest.meanings[0].pagefit_catalogue_meaning_pointer = '/meanings/1'; }, /leads to edu\.Big-map/);
refuses('a catalogue that is not the one the manifest names', (c) => { c.afterCatalogues = (x) => { x.manifest.collections.pagefit.catalogue_sha256 = '0'.repeat(64); }; }, /page-fit catalogue: SHA-256/);
refuses('counts that are not the manifest\'s own', (c) => { c.manifest.counts.paper_original_size_exceptions = 2; }, /manifest counts 2 paper original-size exceptions; the import found 1/);
refuses('a concept_id that cannot be a file name', (c) => { c.manifest.meanings[0].concept_id = '../x'; }, /cannot be a file name/);

// ---- the real package, when it is to hand ----
test('the real package imports whole: 898 meanings, 22 paper exceptions, 42 adapted (EMBOSS_TACTILE_PACKAGE)', { skip: !process.env.EMBOSS_TACTILE_PACKAGE && 'set EMBOSS_TACTILE_PACKAGE to the extracted emboss-tactile/ folder' }, (t) => {
  const pkg = process.env.EMBOSS_TACTILE_PACKAGE;
  const { out } = scratch(t);
  const r = importTactileLibrary({ root: pkg, out });
  assert.deepEqual({ m: r.counts.meanings, ex: r.counts.paperExceptions, ad: r.counts.adaptedMeanings, adM: r.counts.adaptedMonarch, adD: r.counts.adaptedDotpad, fM: r.counts.frames.monarch, fD: r.counts.frames.dotpad, paper: r.counts.paperFiles },
    { m: 898, ex: 22, ad: 42, adM: 37, adD: 42, fM: 1126, fD: 1137, paper: 2694 });
  const manifest = readJson(path.join(pkg, 'manifest.json'));
  for (const m of manifest.meanings) {
    const rec = readJson(path.join(out, 'meanings', `${m.concept_id}.json`));
    for (const [short, profile] of Object.entries(PAPER_PROFILES)) {
      assert.ok(fs.readFileSync(path.join(out, 'paper', short, `${m.concept_id}.svg`)).equals(fs.readFileSync(path.join(pkg, m.paper[profile].path))), `${m.concept_id} ${short}`);
    }
    for (const [short, profile] of Object.entries(DISPLAY_PROFILES)) {
      const sel = m.displays[profile];
      assert.equal(rec.displays[short].frames.length, sel.frames.length, `${m.concept_id} ${short}: every frame`);
      sel.frames.forEach((f, i) => {
        const g = rec.displays[short].frames[i];
        assert.equal(g.frameId, f.frame_id); assert.equal(g.frameNumber, f.frame_number); assert.equal(g.title, f.title); assert.equal(g.teachingKey, f.teaching_key);
        const svg = fs.readFileSync(path.join(pkg, f.path), 'utf8');
        const rows = /data-pins="([^"]*)"/.exec(svg)[1].split(' ');
        assert.deepEqual(unpackPins(g.pins, DISPLAY_PINS[short].across, 40).map((row) => Array.from(row).join('')), rows, `${f.frame_id} ${short}: the pins`);
      });
    }
  }
});
