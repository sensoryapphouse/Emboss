// Cleanup batch item 7 (fable-review-11nov.md, R34): writing to embossers is put aside, so the embosser spooler (format/spooler.mjs) is not loaded at start-up.
// The editor and Quick Mode already import it only where hardwareEnabled() (web/settings.mjs). The Word add-in page (web/word/, shipped by build-dist.mjs as
// dist/word/) imported it statically; it must now load it only when the hardware is on, and show no Emboss button otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const word = fs.readFileSync(new URL('../web/word/word.mjs', import.meta.url), 'utf8');
const build = fs.readFileSync(new URL('../scripts/build-dist.mjs', import.meta.url), 'utf8');

test('the Word add-in is part of the build (so the check below is needed)', () => {
  assert.match(build, /'web\/word\/word\.mjs'/);
});

test('word.mjs has no static import of the spooler', () => {
  assert.doesNotMatch(word, /^import\s[^;]*['"]\/format\/spooler\.mjs['"]/m);
});

test('word.mjs loads the spooler only when the hardware is enabled, and hides the Emboss button otherwise', () => {
  assert.match(word, /import\s*\{[^}]*\bhardwareEnabled\b[^}]*\}\s*from\s*['"]\/web\/settings\.mjs['"]/);
  const uses = [...word.matchAll(/import\(\s*['"]\/format\/spooler\.mjs['"]\s*\)/g)];
  assert.equal(uses.length, 1, 'one dynamic import');
  const before = word.slice(Math.max(0, uses[0].index - 400), uses[0].index);
  assert.match(before, /hardwareEnabled\(\)/, 'the dynamic import sits behind hardwareEnabled()');
  assert.match(word, /btnEmboss[^\n]*hidden\s*=\s*!hardwareEnabled\(\)|hidden\s*=\s*!hardwareEnabled\(\)[^\n]*btnEmboss/, 'the button is hidden unless the hardware is on');
});
