// Import of the tactile graphics library (Paul, 14 Nov 2026: "Extract the ZIP and use emboss-tactile/manifest.json as the import manifest.
// Resolve paths from the extracted emboss-tactile/ folder. Preserve adaptation frame sequences and teaching keys. The library contains 898
// unique meanings, including 42 alternative display adaptations. Do not automatically shrink the 22 original-size paper exceptions.").
//
// scripts/import-tactile-library.mjs is the command; this file does the work, and tests/tactile_library_import.test.mjs runs it on a small
// package made for the test. It follows the package's own README ("Import algorithm for Emboss") and repeats the checks of its verifier:
//
//   1. manifest.json is the one source of what to import: schema emboss-tactile-bundle-v1; meanings indexed by concept_id (never by file name).
//   2. Every path is resolved from the package root (the folder that holds manifest.json). A path that is absolute or climbs out ("..") stops
//      the import.
//   3. Every file read is checked against the SHA-256 the manifest (or the catalogue) gives for it BEFORE it is used. A mismatch stops the import.
//   4. Paper: the three drawings of each meaning (swell, Index, ViewPlus) are copied byte for byte - the artwork, its authored size in mm, its
//      shading and its copyright notice are not touched. paper_fit and paper_auto_fit_allowed are carried to the app, which never shrinks an
//      exception.
//   5. Displays: for each of Monarch and Dot Pad the meaning's selection is kept whole - its representation (single-native-frame or
//      adaptation-sequence), every frame in frame_number order with its stable frame_id, title and teaching_key, the reason and the
//      acceptance_requirement. A frame's pins are read from the SVG's data-pins (checked against the rectangles it draws) and kept packed
//      (format/tactile-library.mjs, exact); the picture is not resampled. Frames are never merged, and a sequence is never reduced to its first.
//   6. Teaching notes of a meaning come from tactile-pagefit/catalogue.json at pagefit_catalogue_meaning_pointer (a JSON Pointer, not an HTML
//      anchor): page_fit_teaching_key, the linked teaching-key text files (their text is read, hash-checked and kept), display_fit[profile]'s
//      screen observation. Limitations come from tactile-pagefit/known-limitations.json.
//   7. physical_evaluation ("pending") and the copyright notice are carried on the index, on every meaning and on every display selection.
//   8. The artwork is never altered. In TEXT that is copied (teaching-key files, limitation records, notes) a path into the author's home folder
//      is cut back to the part inside the work, under "[author's working files]" (withoutHomePaths): the library is published, and nine of the
//      package's text files record where they were made on the author's computer. Each such file is listed in index.json (homePathsRemoved) with the
//      SHA-256 of the original; { keepHomePaths: true } (--keep-home-paths) copies them unchanged instead.
//
// What is written (the app's library, web/tactile-library/):
//   index.json                 one line per meaning for the browser: id, label, category, size in mm, paper fit, which displays are adapted
//   meanings/<id>.json         everything about one meaning (above), read when it is chosen
//   teaching-keys/<name>       the teaching-key texts the page-fit catalogue links to a meaning (one file may serve several meanings)
//   limitations/<id>.json      the meaning's recorded limitations, read when asked for
//   limitations-common.json    the limitations that hold for the whole collection
//   paper/<profile>/<id>.svg   the paper drawings, byte for byte
//   notes/...                  the package's own instructions and limitation notes, byte for byte
// Not copied: the masters, the regeneration tools and recipes, the evidence, the galleries (HTML) and the display SVGs themselves (their pins,
// titles and keys are in meanings/<id>.json with the SHA-256 of the file each came from). The package stays the source; the import can be run
// again from it at any time and must give the same files.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  LIBRARY_SCHEMA, MEANING_SCHEMA, SOURCE_SCHEMA, PAPER_PROFILES, DISPLAY_PROFILES, DISPLAY_PINS, PAPER_EXCEPTION,
  packPins, raisedPins, pinsFromDisplaySvg, paperSizeOfSvg, svgRootAttr,
} from '../../format/tactile-library.mjs';

export class ImportError extends Error {}
const fail = (msg) => { throw new ImportError(msg); };

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const ID_OK = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;   // a concept_id becomes a file name: letters, digits, dot, hyphen only

/** The text files of the package that are kept with the library, byte for byte (README, "Instructions and limitations to retain in Emboss"). */
export const NOTE_FILES = Object.freeze([
  ['README.md', 'notes/README.md'],
  ['tactile-pagefit/PAGEFIT-README.md', 'notes/pagefit/PAGEFIT-README.md'],
  ['tactile-pagefit/instructions/VIEWPLUS-SHADING.txt', 'notes/pagefit/VIEWPLUS-SHADING.txt'],
  ['tactile-display-adaptations/README.md', 'notes/display-adaptations/README.md'],
  ['tactile-display-adaptations/KNOWN-LIMITATIONS.md', 'notes/display-adaptations/KNOWN-LIMITATIONS.md'],
  ['instructions/original-pagefit-design-brief.md', 'notes/original-pagefit-design-brief.md'],
]);

/** Resolve a JSON Pointer (RFC 6901) in `doc`. */
export function jsonPointer(doc, pointer) {
  if (pointer === '') return doc;
  if (typeof pointer !== 'string' || pointer[0] !== '/') fail(`not a JSON Pointer: ${JSON.stringify(pointer)}`);
  let at = doc;
  for (const raw of pointer.slice(1).split('/')) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (at == null || typeof at !== 'object' || !(key in at)) fail(`JSON Pointer ${pointer} does not resolve (at "${key}")`);
    at = at[key];
  }
  return at;
}

// A path into somebody's home folder (macOS "/Users/<name>/...", Windows "C:\\Users\\<name>\\...", or one already written "~/..."), in text that will
// be published. Paul, 14 Nov 2026 ("Fix home folder paths"): no folder of the author's computer is left at all. The path is cut back to the part
// inside the work - from its first "work", "outputs" or "SVGs" folder on - and the rest becomes "[author's working files]"; a path with none of
// those folders keeps only its file name. Not "/home/<name>/": the library's own category paths contain "/home/personal-care/".
export const AUTHOR_FILES = "[author's working files]";
const HOME_PATH = /(?:\/Users\/|[A-Za-z]:\\{1,2}Users\\{1,2}|(?<![\w.\/~])~\/)[^"'\s<>`,;()]*/g;
const KEEP_FROM = new Set(['work', 'outputs', 'SVGs']);
export function withoutHomePaths(text) {
  return String(text).replace(HOME_PATH, (whole) => {
    const trail = /[.:]+$/.exec(whole);   // a full stop or colon after the path is the sentence's, not the path's
    const p = trail ? whole.slice(0, -trail[0].length) : whole;
    const parts = p.replace(/^~\//, '').split(/[\/\\]+/).filter(Boolean);
    const rest = p.startsWith('~/') ? parts : parts.slice(2);   // Users, <name>
    const at = rest.findIndex((x) => KEEP_FROM.has(x));
    const kept = at >= 0 ? rest.slice(at) : rest.slice(-1);
    const slash = /[\/\\]$/.test(p) ? '/' : '';
    return `${AUTHOR_FILES}${kept.length ? '/' + kept.join('/') : ''}${slash}${trail ? trail[0] : ''}`;
  });
}

// Some catalogue fields hold JSON as text ("{\"text\": ...}"); a few hold a Python literal ("{'date': ...}"), which is kept as the text it is.
const maybeJson = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return v; } };

/**
 * Import the package at `root` into `out`. Returns a summary; throws ImportError on anything wrong, having written nothing to `out`
 * (the library is built in `out + '.importing'` and moved into place at the end).
 * @param {{ root: string, out: string, replace?: boolean, keepHomePaths?: boolean, log?: (s: string) => void }} o
 */
export function importTactileLibrary({ root, out, replace = false, keepHomePaths = false, log = () => {} }) {
  root = path.resolve(root); out = path.resolve(out);
  if (!fs.existsSync(path.join(root, 'manifest.json'))) fail(`no manifest.json in ${root} (give the extracted emboss-tactile/ folder)`);
  if (fs.existsSync(out)) {
    const ours = (() => { try { return JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8')).schema === LIBRARY_SCHEMA; } catch { return false; } })();
    if (!replace) fail(`${out} exists (use --replace to import again)`);
    if (!ours && fs.readdirSync(out).length) fail(`${out} exists and is not a tactile library made by this import; not replacing it`);
  }

  // ---- reading, always inside the package and always hash-checked ----
  const inside = (rel) => {
    if (typeof rel !== 'string' || !rel || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) fail(`path leaves the package: ${JSON.stringify(rel)}`);
    return path.join(root, ...rel.split('/'));
  };
  const read = (rel) => { const p = inside(rel); if (!fs.existsSync(p)) fail(`missing file: ${rel}`); return fs.readFileSync(p); };
  const readChecked = (rel, expected, what) => {
    const bytes = read(rel);
    if (!/^[0-9a-f]{64}$/.test(String(expected))) fail(`${what}: no SHA-256 given for ${rel}`);
    const got = sha256(bytes);
    if (got !== expected) fail(`${what}: SHA-256 of ${rel} is ${got}, the manifest says ${expected}`);
    return bytes;
  };
  const existsChecked = (rel, expected, what) => { readChecked(rel, expected, what); };

  // ---- the manifest ----
  const manifestBytes = read('manifest.json');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  if (manifest.schema !== SOURCE_SCHEMA) fail(`manifest.json: schema is ${JSON.stringify(manifest.schema)}, ${SOURCE_SCHEMA} needed`);
  const meanings = manifest.meanings;
  if (!Array.isArray(meanings) || !meanings.length) fail('manifest.json: no meanings');
  if (manifest.unique_meanings !== meanings.length) fail(`manifest.json: unique_meanings is ${manifest.unique_meanings} but ${meanings.length} meanings are listed`);
  const seen = new Set();
  for (const m of meanings) {
    if (!ID_OK.test(String(m.concept_id))) fail(`concept_id ${JSON.stringify(m.concept_id)} cannot be a file name`);
    const k = m.concept_id.toLowerCase();   // file names must stay distinct on a disk that ignores case
    if (seen.has(k)) fail(`concept_id ${m.concept_id} appears twice`);
    seen.add(k);
  }

  // ---- the two source catalogues (hash-checked against the manifest) ----
  const col = manifest.collections || {};
  if (!col.pagefit || !col.adaptations) fail('manifest.json: collections.pagefit and collections.adaptations are needed');
  const pagefit = JSON.parse(readChecked(col.pagefit.catalogue, col.pagefit.catalogue_sha256, 'page-fit catalogue').toString('utf8'));
  const adaptations = JSON.parse(readChecked(col.adaptations.catalogue, col.adaptations.catalogue_sha256, 'adaptation catalogue').toString('utf8'));
  const pagefitDir = path.posix.dirname(col.pagefit.catalogue);
  const adaptationOf = new Map((adaptations.meanings || []).map((a) => [a.parent_concept_id, a]));
  const limitationsPath = `${pagefitDir}/known-limitations.json`;
  const limitations = fs.existsSync(inside(limitationsPath)) ? JSON.parse(read(limitationsPath).toString('utf8')) : null;

  const tmp = `${out}.importing`;
  fs.rmSync(tmp, { recursive: true, force: true });
  const write = (rel, data) => { const p = path.join(tmp, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); };
  const json = (v) => JSON.stringify(v) + '\n';
  // Text that is copied: the author's home folder is taken out of any path in it (rule 8), and the file is listed.
  const homePathsRemoved = [];
  const writeText = (rel, text, sourcePath, sourceSha256) => {
    const clean = keepHomePaths ? String(text) : withoutHomePaths(text);
    if (clean !== String(text)) homePathsRemoved.push({ file: rel, sourcePath, ...(sourceSha256 ? { sourceSha256 } : {}) });
    write(rel, clean);
  };
  const keyFiles = new Map();   // source path of a linked teaching-key file -> its file in the library
  const keyNames = new Set();

  const counts = { meanings: meanings.length, paperUnchanged: 0, paperRegenerated: 0, paperExceptions: 0, adaptedMeanings: 0, adaptedMonarch: 0, adaptedDotpad: 0,
    frames: { monarch: 0, dotpad: 0 }, adaptationFrames: { monarch: 0, dotpad: 0 }, paperFiles: 0, teachingKeyFiles: 0, teachingKeyLinks: 0 };
  const index = [];
  try {
    for (const m of meanings) {
      const id = m.concept_id;
      const at = `meaning ${id}`;
      if (typeof m.label !== 'string' || !m.label.trim()) fail(`${at}: no label`);
      const cat = jsonPointer(pagefit, m.pagefit_catalogue_meaning_pointer);
      if (cat.concept_id !== id) fail(`${at}: pagefit_catalogue_meaning_pointer leads to ${cat.concept_id}`);

      // -- paper --
      const exception = m.paper_fit === PAPER_EXCEPTION;
      if (!['unchanged', 'regenerated', PAPER_EXCEPTION].includes(m.paper_fit)) fail(`${at}: paper_fit is ${JSON.stringify(m.paper_fit)}`);
      if (m.paper_auto_fit_allowed !== !exception) fail(`${at}: paper_auto_fit_allowed is ${m.paper_auto_fit_allowed} but paper_fit is ${m.paper_fit}`);
      counts[exception ? 'paperExceptions' : m.paper_fit === 'unchanged' ? 'paperUnchanged' : 'paperRegenerated']++;
      const files = {};
      let size = null;
      for (const [short, profile] of Object.entries(PAPER_PROFILES)) {
        const e = m.paper && m.paper[profile];
        if (!e) fail(`${at}: no paper drawing for ${profile}`);
        const bytes = readChecked(e.path, e.sha256, at);
        existsChecked(e.master_path, e.master_sha256, `${at} (master)`);
        const text = bytes.toString('utf8');
        if (svgRootAttr(text, 'data-concept-id') !== id) fail(`${at}: ${e.path} is the drawing of ${svgRootAttr(text, 'data-concept-id')}`);
        if (svgRootAttr(text, 'data-profile') !== profile) fail(`${at}: ${e.path} is made for ${svgRootAttr(text, 'data-profile')}, not ${profile}`);
        const s = paperSizeOfSvg(text);
        if (size && (size.widthMm !== s.widthMm || size.heightMm !== s.heightMm)) fail(`${at}: the paper drawings differ in size (${size.widthMm} x ${size.heightMm} mm and ${s.widthMm} x ${s.heightMm} mm)`);
        size = s;
        const file = `paper/${short}/${id}.svg`;
        write(file, bytes);   // byte for byte
        counts.paperFiles++;
        files[short] = { file, sha256: e.sha256, sourcePath: e.path, masterPath: e.master_path, masterSha256: e.master_sha256 };
      }
      const teachingKeyFiles = (Array.isArray(cat.teaching_keys) ? cat.teaching_keys : []).map((k) => {
        const rel = `${pagefitDir}/${k.path}`;
        const bytes = readChecked(rel, k.sha256, `${at} (teaching key)`);
        if (!keyFiles.has(rel)) {
          const name = path.posix.basename(rel);
          if (keyNames.has(name.toLowerCase())) fail(`${at}: two different teaching-key files are both called ${name}`);
          keyNames.add(name.toLowerCase());
          keyFiles.set(rel, `teaching-keys/${name}`);
          writeText(`teaching-keys/${name}`, bytes.toString('utf8'), rel, k.sha256);
          counts.teachingKeyFiles++;
        }
        counts.teachingKeyLinks++;
        return { file: keyFiles.get(rel), sourcePath: rel, sha256: k.sha256 };
      });
      const paper = {
        fit: m.paper_fit, autoFitAllowed: m.paper_auto_fit_allowed, reason: m.paper_fit_reason || '',
        widthMm: size.widthMm, heightMm: size.heightMm, files,
        teachingKey: 'page_fit_teaching_key' in cat ? maybeJson(cat.page_fit_teaching_key) : null,
        teachingKeyFiles,
        reviewBasis: cat.review_basis || '',
        ...('viewplus_shading_revision' in cat ? { viewplusShadingRevision: maybeJson(cat.viewplus_shading_revision) } : {}),
      };

      // -- displays --
      const displays = {};
      const adapted = {};
      const catFit = maybeJson(cat.display_fit) || {};
      for (const [short, profile] of Object.entries(DISPLAY_PROFILES)) {
        const sel = m.displays && m.displays[profile];
        if (!sel) fail(`${at}: no ${profile} selection`);
        const { across, down } = DISPLAY_PINS[short];
        const sequence = sel.representation === 'adaptation-sequence';
        if (!sequence && sel.representation !== 'single-native-frame') fail(`${at}: ${profile} representation is ${JSON.stringify(sel.representation)}`);
        const fs_ = sel.frames;
        if (!Array.isArray(fs_) || !fs_.length) fail(`${at}: ${profile} has no frames`);
        if (!sequence && fs_.length !== 1) fail(`${at}: ${profile} is a single native frame but lists ${fs_.length} frames`);
        if (sequence && !sel.requires_external_teaching_key) fail(`${at}: ${profile} is an adaptation sequence that does not ask for its teaching key`);
        const ids = new Set();
        const frames = fs_.map((f, i) => {
          if (f.frame_number !== i + 1) fail(`${at}: ${profile} frame ${i + 1} is numbered ${f.frame_number} (frames must be listed in order, 1, 2, 3...)`);
          if (typeof f.frame_id !== 'string' || !f.frame_id || ids.has(f.frame_id)) fail(`${at}: ${profile} frame ${i + 1} has no frame_id of its own`);
          ids.add(f.frame_id);
          if (sequence && !(typeof f.title === 'string' && f.title.trim() && typeof f.teaching_key === 'string' && f.teaching_key.trim())) fail(`${at}: ${profile} frame ${i + 1} of an adaptation sequence has no title or no teaching key`);
          const text = readChecked(f.path, f.sha256, `${at} (${profile} frame ${i + 1})`).toString('utf8');
          existsChecked(f.master_path, f.master_sha256, `${at} (${profile} frame ${i + 1} master)`);
          if (svgRootAttr(text, 'data-profile') !== profile) fail(`${at}: ${f.path} is made for ${svgRootAttr(text, 'data-profile')}, not ${profile}`);
          const owner = svgRootAttr(text, 'data-parent-concept-id') || svgRootAttr(text, 'data-concept-id');
          if (owner !== id) fail(`${at}: ${f.path} belongs to ${owner}`);
          let rows;
          try { rows = pinsFromDisplaySvg(text, across, down); } catch (e) { fail(`${at}: ${f.path}: ${e.message}`); }
          const pins = packPins(rows);
          counts.frames[short]++;
          if (sequence) counts.adaptationFrames[short]++;
          return {
            frameId: f.frame_id, frameNumber: f.frame_number,
            ...(f.title != null ? { title: f.title } : {}),
            ...(f.teaching_key != null ? { teachingKey: f.teaching_key } : {}),
            pins, raised: raisedPins(pins),
            sourcePath: f.path, sha256: f.sha256, masterPath: f.master_path, masterSha256: f.master_sha256,
          };
        });
        const a = sequence ? adaptationOf.get(id) : null;
        if (sequence && !a) fail(`${at}: ${profile} is an adaptation sequence but the adaptation catalogue has no entry for it`);
        const cf = catFit[profile] || {};
        displays[short] = {
          representation: sel.representation,
          digitalFit: sel.digital_fit || null,
          ...(sel.base_design_fit != null ? { baseDesignFit: sel.base_design_fit } : {}),
          reason: sel.reason || '',
          ...(sel.acceptance_requirement != null ? { acceptanceRequirement: sel.acceptance_requirement } : {}),
          ...(sel.requires_external_teaching_key != null ? { requiresExternalTeachingKey: !!sel.requires_external_teaching_key } : {}),
          ...(a && a.adaptation_kind ? { adaptationKind: a.adaptation_kind } : {}),
          ...(a && a.adaptation_note ? { adaptationNote: a.adaptation_note } : {}),
          ...(!sequence && cf.screen_observation ? { screenObservation: cf.screen_observation } : {}),
          physicalEvaluation: sel.physical_evaluation || manifest.physical_evaluation || 'pending',
          frames,
        };
        if (sequence) { adapted[short] = frames.length; counts[short === 'monarch' ? 'adaptedMonarch' : 'adaptedDotpad']++; }
      }
      if (Object.keys(adapted).length) counts.adaptedMeanings++;

      writeText(`meanings/${id}.json`, json({
        schema: MEANING_SCHEMA, id, label: m.label, category: m.category || '',
        physicalEvaluation: manifest.physical_evaluation || 'pending', copyrightNotice: manifest.copyright_notice || '',
        paper, displays,
      }), `${col.pagefit.catalogue}#${m.pagefit_catalogue_meaning_pointer}`);
      if (limitations && limitations.records && limitations.records[id]) writeText(`limitations/${id}.json`, json(limitations.records[id]), `${limitationsPath}#/records/${id}`);
      index.push({ id, label: m.label, category: m.category || '', w: size.widthMm, h: size.heightMm,
        fit: exception ? 'exception' : m.paper_fit, ...(Object.keys(adapted).length ? { adapted } : {}) });
    }

    // ---- the counts must be the manifest's own ----
    const mc = manifest.counts || {};
    const same = (name, got, want) => { if (want !== undefined && got !== want) fail(`the manifest counts ${want} ${name}; the import found ${got}`); };
    same('paper original-size exceptions', counts.paperExceptions, mc.paper_original_size_exceptions);
    same('adapted meanings', counts.adaptedMeanings, mc.adapted_meanings);
    same('page-fit meanings', counts.paperUnchanged + counts.paperRegenerated, mc.pagefit_meanings);
    same('adaptation exports', counts.adaptationFrames.monarch + counts.adaptationFrames.dotpad, mc.adaptation_exports);
    same('exports', counts.paperFiles + counts.frames.monarch + counts.frames.dotpad, mc.total_exports);

    if (limitations) write('limitations-common.json', json({ common: limitations.common || [], basis: limitations.basis || '', pagefitScopeNote: limitations.pagefit_scope_note || '' }));
    const notes = [];
    for (const [from, to] of NOTE_FILES) if (fs.existsSync(inside(from))) { const b = read(from); writeText(to, b.toString('utf8'), from, sha256(b)); notes.push(to); }

    write('index.json', `{\n${[
      `"schema": ${JSON.stringify(LIBRARY_SCHEMA)}`,
      `"source": ${JSON.stringify({ schema: manifest.schema, packageDate: manifest.package_date || '', manifestSha256: sha256(manifestBytes) })}`,
      `"copyrightNotice": ${JSON.stringify(manifest.copyright_notice || '')}`,
      `"licence": ${JSON.stringify(pagefit.license || '')}`,
      `"licenceUri": ${JSON.stringify(pagefit.license_uri || '')}`,
      `"physicalEvaluation": ${JSON.stringify(manifest.physical_evaluation || 'pending')}`,
      `"counts": ${JSON.stringify(counts)}`,
      `"notes": ${JSON.stringify(notes)}`,
      `"homePathsRemoved": ${JSON.stringify(homePathsRemoved)}`,
      `"meanings": [\n${index.map((e) => JSON.stringify(e)).join(',\n')}\n]`,
    ].join(',\n')}\n}\n`);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  fs.rmSync(out, { recursive: true, force: true });
  fs.renameSync(tmp, out);
  log(`imported ${counts.meanings} meanings into ${out}`);
  return { out, counts, homePathsRemoved, source: { schema: manifest.schema, packageDate: manifest.package_date, manifestSha256: sha256(manifestBytes) } };
}
