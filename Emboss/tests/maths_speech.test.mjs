// Equation speech through MathCAT (F12-5 a and b, Paul, 10 Dec 2026).
// Emboss speaks an equation with MathCAT's own speech (the same embedded rules as its braille), in the language of the voice that is speaking,
// English when MathCAT has no speech rules for that language (as Translate does: Translate/verify.mjs SPOKEN_LANGUAGES), and speaking never
// changes the braille. Run from Emboss/:  node --test tests/maths_speech.test.mjs
// The product's browser module engine/maths.mjs shares engine/maths-core.mjs with the Node wrapper tested here (format/node-maths-helper.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { speakLatex, speakMathml, resolveSpeechLanguage, SPOKEN_LANGUAGES, makeMathToBrf } from '../format/node-maths-helper.mjs';

const SQRT = '\\sqrt{9}';
const FRAC = '\\frac{x^2}{3}+\\sqrt{9}';

test('English speech is MathCAT\'s', () => {
  // Changed by F12-5 (Paul, 10 Dec 2026: "Yes, short"): SimpleSpeak at Terse, so "fraction, x squared, over 3 ... square root, 9", not ClearSpeak's long form.
  assert.match(speakLatex(FRAC, 'en'), /fraction, x squared, over 3.*square root, 9/);
});

test('a voice language gives that language when MathCAT has it', () => {
  assert.match(speakLatex(SQRT, 'fr'), /racine carrée/);
  assert.match(speakLatex(SQRT, 'de'), /quadratwurzel/i);
  assert.match(speakLatex(SQRT, 'es'), /raíz cuadrada/);
  assert.match(speakLatex(SQRT, 'sv'), /kvadratrot/);
});

test('a full voice tag is reduced to its language, case and separator do not matter', () => {
  assert.equal(speakLatex(SQRT, 'fr-CA'), speakLatex(SQRT, 'fr'));
  assert.equal(speakLatex(SQRT, 'DE_at'), speakLatex(SQRT, 'de'));
  assert.equal(resolveSpeechLanguage('en-GB'), 'en');
});

test('a language MathCAT lacks (or the speech of a language it only pretends to have) is English', () => {
  const en = speakLatex(SQRT, 'en');
  for (const lang of ['nl', 'ga-IE', 'ja', 'xx', 'id', '', undefined, null, 'Auto']) {
    assert.equal(speakLatex(SQRT, lang), en, `language ${JSON.stringify(lang)}`);
    assert.equal(resolveSpeechLanguage(lang), 'en');
  }
  // the list is the one Translate uses
  assert.deepEqual([...SPOKEN_LANGUAGES].sort(), ['de', 'el', 'en', 'es', 'fi', 'fr', 'hu', 'nb', 'pl', 'ru', 'sv', 'vi', 'zh']);
});

test('every supported language speaks words of its own, not English', () => {
  const en = speakLatex(SQRT, 'en');
  for (const lang of SPOKEN_LANGUAGES) {
    if (lang === 'en') continue;
    const said = speakLatex(SQRT, lang);
    assert.ok(said && said !== en, `${lang}: ${said}`);
  }
});

test('speech goes back and forth between languages without leaking (cache and live language agree)', () => {
  const fr = speakLatex(FRAC, 'fr'), en = speakLatex(FRAC, 'en'), de = speakLatex(FRAC, 'de');
  assert.notEqual(fr, en); assert.notEqual(de, en); assert.notEqual(fr, de);
  assert.equal(speakLatex(FRAC, 'fr'), fr);
  assert.equal(speakLatex('a^2+b^2=c^2', 'en'), speakLatex('a^2+b^2=c^2', 'en'));
  assert.doesNotMatch(speakLatex('a^2+b^2=c^2', 'en'), /au carré|quadrat/);   // after French and German, English is English
});

test('results are cached per LaTeX and language', () => {
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) speakLatex(FRAC, 'fr');
  assert.ok(performance.now() - t0 < 200, 'two thousand repeats are cache hits');
});

test('what cannot be spoken is \'\' (the caller falls back), never an error string or a throw', () => {
  assert.equal(speakLatex('', 'en'), '');
  assert.equal(speakLatex('   ', 'en'), '');
  assert.equal(speakLatex('\\frac{', 'en'), '');                  // Temml cannot read it
  assert.equal(speakMathml('<math><merror><mtext>x</mtext></merror></math>', 'en'), '');
  assert.equal(speakMathml('<math></math>', 'en'), '');
  assert.equal(speakMathml('not mathml', 'en'), '');
});

test('speaking never changes the braille, UEB or Nemeth, in any language, before or after', () => {
  const eqs = [FRAC, '\\int_0^1 x^2\\,dx', '\\sum_{i=1}^{n} i=\\frac{n(n+1)}{2}', 'a^2+b^2=c^2', '\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', 'x_1^{2}\\geq\\pi', '\\sin\\theta=\\frac{1}{2}'];
  for (const mode of ['ukaaf', 'bana']) {
    const toBrf = makeMathToBrf(mode);
    const before = eqs.map((l) => toBrf({ latex: l }));
    for (const lang of ['fr', 'de', 'zh', 'sv', 'ru', 'el', 'en', 'fr']) {
      for (const l of eqs) speakLatex(l, lang);
      // braille taken straight after speaking in this language (MathCAT's Language is still set to it)
      const after = eqs.map((l) => toBrf({ latex: l }));
      assert.deepEqual(after, before, `${mode} braille after speaking ${lang}`);
    }
    assert.ok(before.every((b) => b.length > 0));
  }
});

test('braille between two speeches does not disturb the speech', () => {
  const toBrf = makeMathToBrf('bana');
  const fr = speakLatex(SQRT, 'fr');
  toBrf({ latex: FRAC }); makeMathToBrf('ukaaf')({ latex: FRAC });
  assert.equal(speakLatex('\\sqrt{16}', 'fr').includes('racine'), true);
  assert.equal(speakLatex(SQRT, 'fr'), fr);
});

// F12-5 (Paul, 10 Dec 2026: "Yes, short"): equations are spoken in MathCAT's short style, SimpleSpeak at Terse, as Translate speaks them
// (Translate/verify.mjs), not ClearSpeak at medium ("the fraction with numerator ... and denominator ...").
test('the short style: SimpleSpeak at Terse, as Translate', () => {
  const said = speakLatex('\\frac{x}{3}', 'en');
  assert.ok(said && !/numerator|denominator/.test(said), said);
  assert.match(said, /x over 3/, said);
  assert.ok(!/the square root of/.test(speakLatex('\\sqrt{9}', 'en')), speakLatex('\\sqrt{9}', 'en'));
  assert.ok(speakLatex('\\frac{x}{3}', 'fr') && !/numérateur/.test(speakLatex('\\frac{x}{3}', 'fr')), speakLatex('\\frac{x}{3}', 'fr'));
});
