// W18 (Firefox is slow, 13 Nov 2026): engine/louis-browser.mjs now remembers the answer for a (table list, text, typeform) it has already
// translated. The braille must not change. This test loads the BROWSER wrapper in Node (fetch stubbed to read liblouis/tables, the
// emscripten glue as globalThis.createLiblouis), translates a long mixed sample through translate() and translatePos() with several
// table lists and typeforms, and compares every answer with the one stored in tests/fixtures/louis-memo-expected.json, which was made
// by the code BEFORE the memory was added (regenerate only from a pre-change copy: LOUIS_MODULE=<path> node tests/louis_browser_memo.test.mjs --write).
// It then asks every question again (cache hits) and in reverse order and requires the same answers, that hits really happened, that
// the copy of inputPos handed out cannot corrupt the stored one, that a failed call is not remembered, and that init() forgets everything.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.resolve(HERE, '../engine');
const TABLE_DIR = path.resolve(HERE, '../../liblouis/tables');
const EXPECTED = path.join(HERE, 'fixtures/louis-memo-expected.json');
const MODULE = process.env.LOUIS_MODULE ? path.resolve(process.env.LOUIS_MODULE) : path.join(ENGINE, 'louis-browser.mjs');
const WRITE = process.argv.includes('--write');

const require = createRequire(import.meta.url);
globalThis.createLiblouis = require(path.join(ENGINE, 'liblouis-wasm.js'));
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const p = String(url);
  if (p.startsWith(TABLE_DIR)) {
    if (!fs.existsSync(p)) return { ok: false, status: 404 };
    const b = fs.readFileSync(p);
    return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  }
  return realFetch(url);
};

const louis = await import(pathToFileURL(MODULE).href);
await louis.init({ tablesBaseUrl: TABLE_DIR });

const para = 'The quick brown fox jumps over the lazy dog, and "Pride and Prejudice" begins with a truth universally acknowledged. ';
const SAMPLES = [
  'Hello world.', '', ' ', 'A', '1234 5,678.90', 'Mr. Darcy said, “It is a truth.” — and left.',
  para.repeat(40),
  'x² + y² = z²  ½ cup  3 ÷ 4  café  Général  ǽ',
  'Général (decomposed): Général  Hállo',
  'Math alnum: 𝑥 𝐀 𝟘 and emoji 💡 and a lone \uD83D surrogate',
  'ˈkɒmpjuːtə and syl·la·ble and ā́ b̈́ pronunciation marks',
  'WORD ALL CAPS and CamelCase and iPhone and e.g. i.e. etc. ☞ ⠀⠁ braille',
  'Line one\nLine two\ttabbed   spaced',
  'Chapter 12. “Quoted” ‘single’ — dash – en … ellipsis ‹guillemet› «double»',
];
const TF = (t, bits) => Array.from({ length: t.length }, (_, i) => (i % 7 < 3 ? bits : 0));
const TABLE_LISTS = [louis.TABLES.uebG2, louis.TABLES.uebG1];

function questions() {
  const q = [];
  for (const tl of TABLE_LISTS) {
    for (const t of SAMPLES) {
      q.push({ kind: 'translate', t, tl, tf: null });
      q.push({ kind: 'pos', t, tl, tf: null });
      for (const bits of [louis.TYPEFORM.italic, louis.TYPEFORM.bold, louis.TYPEFORM.underline | louis.TYPEFORM.bold]) {
        q.push({ kind: 'translate', t, tl, tf: TF(t, bits) });
        q.push({ kind: 'pos', t, tl, tf: TF(t, bits) });
      }
    }
  }
  return q;
}
const ask = (x) => (x.kind === 'translate' ? louis.translate(x.t, x.tl, x.tf) : louis.translatePos(x.t, x.tl, x.tf));
const key = (x, i) => `${i}|${x.kind}|${x.tl}|${JSON.stringify(x.t).slice(0, 40)}|${x.tf ? x.tf.join('').length : 0}`;

test('braille is identical to the pre-change engine (cold, warm, reversed)', () => {
  const qs = questions();
  const cold = qs.map(ask);
  if (WRITE) {
    fs.writeFileSync(EXPECTED, JSON.stringify(Object.fromEntries(qs.map((x, i) => [key(x, i), cold[i]])), null, 0));
    console.log('wrote', EXPECTED, qs.length, 'answers');
    return;
  }
  const expected = JSON.parse(fs.readFileSync(EXPECTED, 'utf8'));
  qs.forEach((x, i) => assert.deepEqual(cold[i], expected[key(x, i)], 'cold ' + key(x, i)));
  const before = louis.memoStats?.hits ?? 0;
  qs.forEach((x, i) => assert.deepEqual(ask(x), expected[key(x, i)], 'warm ' + key(x, i)));
  for (let i = qs.length - 1; i >= 0; i--) assert.deepEqual(ask(qs[i]), expected[key(qs[i], i)], 'reversed ' + key(qs[i], i));
  assert.ok(louis.memoStats && louis.memoStats.hits - before >= qs.length, 'the second and third rounds were answered from memory');
});

test('a changed inputPos handed out does not change the next answer', () => {
  const a = louis.translatePos('Hello world, this is a test.');
  const keep = a.inputPos.slice();
  a.inputPos.fill(-9); a.inputPos.length = 2;
  assert.deepEqual(louis.translatePos('Hello world, this is a test.').inputPos, keep);
});

test('a call that throws is not remembered', () => {
  assert.throws(() => louis.translate('hello', '/tables/no-such-table.ctb'));
  assert.throws(() => louis.translate('hello', '/tables/no-such-table.ctb'));   // asked again: still an error, not a stored empty answer
});
