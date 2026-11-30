#!/usr/bin/env node
// Import the tactile graphics library from an extracted "emboss-tactile" package (Paul, 14 Nov 2026).
//
//   node Emboss/scripts/import-tactile-library.mjs /path/to/emboss-tactile [--out DIR] [--replace] [--keep-home-paths]
//
// The package's manifest.json is the import manifest, and every path in it is resolved from that folder. The import checks every file against
// its SHA-256 first, copies the paper drawings byte for byte, keeps each display selection whole (single frame or adaptation sequence, with
// frame order, titles and teaching keys), and writes the app's library to Emboss/web/tactile-library/ (or --out). It never changes the
// package. --replace imports again over a library this script made earlier. See scripts/lib/tactile-library-import.mjs for the rules.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importTactileLibrary, ImportError } from './lib/tactile-library-import.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const out = flag('--out') || path.join(HERE, '..', 'web', 'tactile-library');
const replace = args.includes('--replace');
const keepHomePaths = args.includes('--keep-home-paths');
const root = args.find((a) => !a.startsWith('--'));
if (!root) { console.error('usage: import-tactile-library.mjs /path/to/emboss-tactile [--out DIR] [--replace] [--keep-home-paths]'); process.exit(2); }

try {
  const t0 = Date.now();
  const r = importTactileLibrary({ root, out, replace, keepHomePaths });
  const c = r.counts;
  console.log(`Tactile library imported from ${path.resolve(root)}`);
  console.log(`  package:  ${r.source.schema}, ${r.source.packageDate}, manifest SHA-256 ${r.source.manifestSha256}`);
  console.log(`  meanings: ${c.meanings} (each counted once; adaptation frames are not meanings)`);
  console.log(`  paper:    ${c.paperUnchanged} unchanged + ${c.paperRegenerated} remade to fit a page; ${c.paperExceptions} original-size exceptions (never shrunk automatically)`);
  console.log(`  displays: ${c.adaptedMeanings} meanings have an adaptation sequence (${c.adaptedMonarch} on Monarch, ${c.adaptedDotpad} on Dot Pad)`);
  console.log(`            Monarch ${c.frames.monarch} frames (${c.adaptationFrames.monarch} in sequences); Dot Pad ${c.frames.dotpad} frames (${c.adaptationFrames.dotpad} in sequences)`);
  console.log(`  files:    ${c.paperFiles} paper drawings copied byte for byte; ${c.teachingKeyFiles} teaching-key files kept (linked ${c.teachingKeyLinks} times)`);
  if (r.homePathsRemoved.length) console.log(`  note:     ${r.homePathsRemoved.length} text files named a folder on the author's computer; each such path is cut back to the part inside the work, under "[author's working files]" (listed in index.json; --keep-home-paths copies them unchanged). No artwork was touched.`);
  console.log(`  written:  ${r.out}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
} catch (e) {
  if (e instanceof ImportError) { console.error(`Import stopped, nothing written: ${e.message}`); process.exit(1); }
  throw e;
}
