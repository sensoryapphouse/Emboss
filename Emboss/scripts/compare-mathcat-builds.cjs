// F12-5c (10 Dec 2026): compare two builds of Emboss's MathCAT engine (wasm-pack nodejs packages) on every built-in formula and every
// equation in tests/nimas_samples, tests/real_samples and tests/fixtures, in UEB and Nemeth. Run from Emboss/:
//   node scripts/compare-mathcat-builds.cjs <old pkg-nodejs dir> <new pkg-nodejs dir> <out.json>
const fs = require('fs'), path = require('path');
const [oldDir, newDir, out] = process.argv.slice(2);
const A = require(oldDir + '/emboss_mathcat.js'), B = require(newDir + '/emboss_mathcat.js');
const items = [];
for (const f of JSON.parse(fs.readFileSync('tests/fixtures/formula-list-braille.json', 'utf8'))) if (f.mathml) items.push({ src: 'formula: ' + f.name, mml: f.mathml.startsWith('<math') ? f.mathml : `<math>${f.mathml}</math>` });
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
for (const f of ['tests/nimas_samples', 'tests/real_samples', 'tests/fixtures'].flatMap((d) => fs.existsSync(d) ? walk(d) : [])) {
  if (!/\.(xml|html|xhtml|htm)$/i.test(f)) continue;
  const t = fs.readFileSync(f, 'utf8'); const re = /<(m:)?math\b[\s\S]*?<\/(m:)?math>/g; let m, i = 0;
  while ((m = re.exec(t)) && i < 400) { i++; items.push({ src: f + '#' + i, mml: m[0].replace(/<(\/?)m:/g, '<$1') }); }
}
const codes = ['UEB', 'Nemeth'];
let same = 0, diff = 0; const diffs = [];
for (const it of items) for (const c of codes) {
  const a = A.mathml_to_braille(it.mml, c), b = B.mathml_to_braille(it.mml, c);
  if (a === b) same++; else { diff++; diffs.push({ code: c, src: it.src, old: a, new: b }); }
}
fs.writeFileSync(out, JSON.stringify(diffs, null, 1));
console.log(`items ${items.length}, comparisons ${same + diff}, same ${same}, different ${diff}`);
const by = {}; for (const d of diffs) by[d.code] = (by[d.code] || 0) + 1; console.log(by);
