// Found 11 Nov 2026 from a teacher's report (Statewide Vision Impairment Services, Queensland): the editor's own "Derivative
// (definition)" formula, f'(x) = lim_{h->0} (f(x+h) - f(x))/h, did not braille. MathLive (the editor's maths field, 0.111.1) treats f and
// g as function names and writes their function-application mark INSIDE a script: <msup><mi>f</mi><mo>&#x2061;</mo><mi>′</mi></msup>,
// three children where MathML allows two. MathCAT rejects that ("msup should have 2 children"), so the equation became the note
// "Equation could not be read" (and with an older build the prime came out as an apostrophe). The same happens to f'', f^2(x),
// f^{-1}(x), f^{(n)}(x) and f_1'(x), typed or chosen from the formula list. The mark is now dropped from inside the script.
//
// MathLive also writes f'' as one token <mi>′′</mi> (and f''' as <mi>′′</mi><mo>&#x2062;</mo><mi>′</mi>), which Nemeth brailled as a
// superscript (F^''") instead of the primes F''. A script of primes only is now one <mo> of plain primes (″ and ‴ spelled out), which
// MathCAT brailles as primes in both codes.
//
// The expected UEB braille for the derivative is the transcribers' own (Peter Cracknell's email of 11 Nov 2026, following the
// Guidelines for Technical Material 2014): f dash is ⠶ (dots 2356), not an apostrophe; the limit's h->0 is "directly below" ⠨⠢.
import test from 'node:test';
import assert from 'node:assert/strict';
import { repairMathLiveScripts, prepareLatexForMathLive } from '../input/omml.mjs';
import { createMathsEngine } from '../engine/maths-core.mjs';
import { createRequire } from 'node:module';
import { makeMathToBrf } from '../format/node-maths-helper.mjs';

// MathLive 0.111.1's own output (MathLive.convertLatexToMathMl in the editor), verbatim.
const ML = {
  derivative: '<mrow><msup><mi>f</mi><mo>&#x2061;</mo><mi>′</mi></msup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow><mo>=</mo><munder><mo>lim</mo><mrow><mi>h</mi><mo>→</mo><mn>0</mn></mrow></munder><mfrac><mrow><mi>f</mi><mo>&#x2061;</mo><mrow><mo>(</mo><mrow><mi>x</mi><mo>+</mo><mi>h</mi></mrow><mo>)</mo></mrow><mo>−</mo><mi>f</mi><mo>&#x2061;</mo><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow><mi>h</mi></mfrac></mrow>',
  fpp: '<mrow><msup><mi>f</mi><mo>&#x2061;</mo><mi>′′</mi></msup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow>',
  fppp: '<mrow><msup><mi>f</mi><mo>&#x2061;</mo><mrow><mi>′′</mi><mo>&#8290;</mo><mi>′</mi></mrow></msup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow>',
  f2: '<mrow><msup><mi>f</mi><mo>&#x2061;</mo><mn>2</mn></msup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow>',
  finv: '<mrow><msup><mi>f</mi><mo>&#x2061;</mo><mrow><mo>−</mo><mn>1</mn></mrow></msup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow>',
  fn: '<mrow><msup><mi>f</mi><mo>&#x2061;</mo><mrow><mo>(</mo><mi>n</mi><mo>)</mo></mrow></msup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow>',
  f1p: '<mrow><msubsup><mi>f</mi><mo>&#x2061;</mo><mn>1</mn><mi>′</mi></msubsup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow>',
  quotient: '<mfrac><mrow><msup><mi>f</mi><mo>&#x2061;</mo><mi>′</mi></msup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow><mrow><msup><mi>g</mi><mo>&#x2061;</mo><mi>′</mi></msup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow></mfrac>',
  ypp: '<msup><mi>y</mi><mi>′′</mi></msup>',
};
const ueb = makeMathToBrf('ukaaf'), nemeth = makeMathToBrf('bana');
const math = (m) => `<math>${m}</math>`;

test('every MathLive form of a scripted function letter brailles (none is rejected), in UEB and Nemeth', () => {
  for (const [name, m] of Object.entries(ML)) {
    for (const [code, t] of [['UEB', ueb], ['Nemeth', nemeth]]) {
      assert.doesNotThrow(() => t(math(m)), `${name} (${code})`);
    }
  }
});

test("the derivative's UEB braille is the transcribers' own: f dash is the prime, h->0 directly below lim", () => {
  assert.equal(ueb(math(ML.derivative)), ';;;F7"<X"> "7 LIM.5<H\\O#J>(F"<X"6H">"-F"<X">./H);\'');
});

test('primes are primes, not a superscript, in Nemeth; and in UEB', () => {
  assert.equal(nemeth(math(ML.derivative)).slice(0, 10), '_% F\'(X) .');
  assert.equal(nemeth(math(ML.fpp)), "_% F''(X) _:");
  // f''' as MathCAT brailles a proper ‴ (its Nemeth for a triple prime is F''. in every form; whether that is right is a question for a
  // Nemeth transcriber, not this repair) - and not as a superscript
  assert.equal(nemeth(math(ML.fppp)), nemeth(math('<msup><mi>f</mi><mo>‴</mo></msup><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow>')));
  assert.doesNotMatch(nemeth(math(ML.fppp)), /\^/);
  assert.equal(nemeth(math(ML.ypp)), "_% Y'' _:");
  assert.match(ueb(math(ML.fpp)), /F;?77"<X">/);
  assert.match(ueb(math(ML.fppp)), /F;?777"<X">/);
});

test('repairMathLiveScripts: drops the mark inside a script, joins primes, and leaves everything else alone', () => {
  assert.equal(repairMathLiveScripts('<msup><mi>f</mi><mo>&#x2061;</mo><mi>′</mi></msup>'), '<msup><mi>f</mi><mo>′</mo></msup>');
  assert.equal(repairMathLiveScripts('<msup><mi>f</mi><mo>⁡</mo><mn>2</mn></msup>'), '<msup><mi>f</mi><mn>2</mn></msup>');
  assert.equal(repairMathLiveScripts(ML.fppp).includes('<mo>′′′</mo>'), true);
  assert.equal(repairMathLiveScripts('<msup><mi>f</mi><mo>″</mo></msup>'), '<msup><mi>f</mi><mo>′′</mo></msup>');
  // function application in its proper place, between a function and its argument, is kept
  const fx = '<mrow><mi>f</mi><mo>&#x2061;</mo><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow>';
  assert.equal(repairMathLiveScripts(fx), fx);
  // a well-formed script with a prime is unchanged
  assert.equal(repairMathLiveScripts('<msup><mi>x</mi><mo>′</mo></msup>'), '<msup><mi>x</mi><mo>′</mo></msup>');
  // not a string, or no maths: returned as given
  assert.equal(repairMathLiveScripts(null), null);
  assert.equal(repairMathLiveScripts('plain'), 'plain');
});

// ---------------------------------------------------------------------------------------------------------------------------
// R12 (Fable review 11 Nov 2026): MathLive writes an invisible operator (U+2061 function application, U+2062 invisible times, U+2063,
// U+2064) as an EXTRA child of a script, fraction, root or accent element, or as a script's base, and MathCAT rejects the element ("msub
// should have 2 children"). Found by the formula test (tests/test-formula-list-braille.mjs). Every shape below is MathLive 0.111.1's own
// output; each is repaired to what a careful hand would write, and brailles exactly as that hand-written MathML does (UEB and Nemeth).
// ---------------------------------------------------------------------------------------------------------------------------
const SHAPES = [
  ['mfrac, mark after the denominator', '<mfrac><mi>L</mi><mi>g</mi><mo>&#x2061;</mo></mfrac>', '<mfrac><mi>L</mi><mi>g</mi></mfrac>'],
  ['mfrac, mark between numerator and denominator', '<mfrac><mi>f</mi><mo>&#x2061;</mo><mn>2</mn></mfrac>', '<mfrac><mi>f</mi><mn>2</mn></mfrac>'],
  ['mfrac, mark after a letter denominator', '<mfrac><mn>1</mn><mi>f</mi><mo>&#x2061;</mo></mfrac>', '<mfrac><mn>1</mn><mi>f</mi></mfrac>'],
  ['msub with the mark after the subscript', '<msub><mi>T</mi><mi>f</mi><mo>&#x2061;</mo></msub>', '<msub><mi>T</mi><mi>f</mi></msub>'],
  ['msubsup with the mark after the subscript', '<msubsup><mi>H</mi><mi>f</mi><mo>&#x2061;</mo><mo>∘</mo></msubsup>', '<msubsup><mi>H</mi><mi>f</mi><mo>∘</mo></msubsup>'],
  ['mover (accent) with the mark between', '<mover accent="true"><mi>f</mi><mo>&#x2061;</mo><mo>^</mo></mover>', '<mover accent="true"><mi>f</mi><mo>^</mo></mover>'],
  ['munder', '<munder><mi>f</mi><mo>&#x2061;</mo><mi>x</mi></munder>', '<munder><mi>f</mi><mi>x</mi></munder>'],
  ['munderover', '<munderover><mo>∑</mo><mo>&#8290;</mo><mi>i</mi><mi>n</mi></munderover>', '<munderover><mo>∑</mo><mi>i</mi><mi>n</mi></munderover>'],
  ['mroot', '<mroot><mi>x</mi><mo>&#x2061;</mo><mn>3</mn></mroot>', '<mroot><mi>x</mi><mn>3</mn></mroot>'],
  ['msup, mark as a literal character', '<msup><mi>g</mi><mo>⁡</mo><mn>2</mn></msup>', '<msup><mi>g</mi><mn>2</mn></msup>'],
  ['msup, mark as a named reference', '<msup><mi>g</mi><mo>&ApplyFunction;</mo><mn>2</mn></msup>', '<msup><mi>g</mi><mn>2</mn></msup>'],
  ['msup, mark after an mrow base', '<msup><mrow><mi>f</mi><mo>(</mo><mi>x</mi><mo>)</mo></mrow><mo>&#x2061;</mo><mn>2</mn></msup>', '<msup><mrow><mi>f</mi><mo>(</mo><mi>x</mi><mo>)</mo></mrow><mn>2</mn></msup>'],
  ['invisible separator and plus, too', '<msub><mi>a</mi><mo>&#x2063;</mo><mi>i</mi><mo>&#x2064;</mo></msub>', '<msub><mi>a</mi><mi>i</mi></msub>'],
  ['invisible times as the base of a superscript, 4 pi squared', '<mrow><mn>4</mn><msup><mo>&#8290;</mo><mi>&#x03c0;</mi><mn>2</mn></msup></mrow>', '<mrow><mn>4</mn><mo>&#8290;</mo><msup><mi>&#x03c0;</mi><mn>2</mn></msup></mrow>'],
  ['invisible times as the base of a subscript', '<mrow><mn>2</mn><msub><mo>&#x2062;</mo><mi>x</mi><mn>1</mn></msub></mrow>', '<mrow><mn>2</mn><mo>&#x2062;</mo><msub><mi>x</mi><mn>1</mn></msub></mrow>'],
  ['invisible-times base inside a fraction (wrapped, so the fraction keeps two children)', '<mfrac><msup><mo>&#8290;</mo><mi>x</mi><mn>2</mn></msup><mn>3</mn></mfrac>', '<mfrac><mrow><mo>&#8290;</mo><msup><mi>x</mi><mn>2</mn></msup></mrow><mn>3</mn></mfrac>'],
  ['a repair inside a repair (the mark in a fraction inside a script)', '<msup><mfrac><mi>L</mi><mi>g</mi><mo>&#x2061;</mo></mfrac><mo>&#x2061;</mo><mn>2</mn></msup>', '<msup><mfrac><mi>L</mi><mi>g</mi></mfrac><mn>2</mn></msup>'],
  ['a namespaced element', '<m:msub><m:mi>T</m:mi><m:mi>f</m:mi><m:mo>&#x2061;</m:mo></m:msub>', '<m:msub><m:mi>T</m:mi><m:mi>f</m:mi></m:msub>'],
];

test('R12: each MathLive shape with an invisible operator in the wrong place is repaired to the hand-written MathML', () => {
  for (const [name, bad, good] of SHAPES) {
    assert.equal(repairMathLiveScripts(bad), good, name);
  }
});

test('R12: each repaired shape brailles (is not rejected) and gives the braille of the hand-written MathML, in UEB and Nemeth', () => {
  for (const [name, bad, good] of SHAPES) {
    if (/<m:/.test(bad)) continue;     // the editor gives MathCAT unprefixed MathML; the prefix case is for the repair alone
    for (const [code, t] of [['UEB', ueb], ['Nemeth', nemeth]]) {
      let got;
      assert.doesNotThrow(() => { got = t(math(bad)); }, `${name} (${code}) is rejected`);
      assert.equal(got, t(math(good)), `${name} (${code})`);
      assert.ok(got.trim().length > 0, `${name} (${code}) is empty`);
    }
  }
});

test('R12: nothing else changes: correct elements, a function application in its place, and shapes that are not about invisible operators', () => {
  const same = [
    '<msubsup><mi>x</mi><mn>1</mn><mn>2</mn></msubsup>',
    '<msubsup><mi>H</mi><mi>f</mi><mo>∘</mo></msubsup>',
    '<mfrac><mi>a</mi><mi>b</mi></mfrac>',
    '<mrow><mi>f</mi><mo>&#x2061;</mo><mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow></mrow>',
    '<mrow><mn>2</mn><mo>&#8290;</mo><mi>x</mi></mrow>',
    '<munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover>',
    '<mover accent="true"><mi>v</mi><mo>&#x20d7;</mo></mover>',
    '<msup><mi>x</mi><mo>&#x2061;</mo></msup>',                               // a script that IS the mark (two children): not ours to judge
    '<msup><mi>x</mi><mi>a</mi><mi>b</mi><mi>c</mi></msup>',                  // too many children, none invisible: left for MathCAT to reject
    '<mover>→</mover>',                                                       // one child (MathLive's \\overrightarrow): the content is already lost
    '<mfrac><mi>a</mi></mfrac>',
    '<mo>&#x2061;</mo>',
    '<msup><mo>&#8290;</mo><mi>a</mi><mi>b</mi><mi>c</mi></msup>',            // moving the base out would still leave three children
    '<mrow><mn>1</mn>\n  <mo>+</mo> <mn>2</mn></mrow>',                       // whitespace is kept
    '<mi>a</mi><mo',                                                          // not well-formed: returned as given
  ];
  for (const s of same) assert.equal(repairMathLiveScripts(s), s, s);
});

test('R12: an element still wrong after the repair is rejected with MathCAT\'s own reason', () => {
  for (const bad of ['<msup><mi>x</mi><mi>a</mi><mi>b</mi><mi>c</mi></msup>', '<mover>→</mover>', '<mfrac><mi>a</mi></mfrac>']) {
    for (const t of [ueb, nemeth]) {
      assert.throws(() => t(math(bad)), (e) => e.mathRejected === true && /should have \d children/.test(e.message), bad);
    }
  }
});

test('R12: LaTeX MathLive converts badly is rewritten first: \\overrightarrow{AB} (an <mover> that lost AB) and \\dots (an <merror>)', () => {
  // MathLive 0.111.1: \overrightarrow{AB} -> <mover >→</mover> (AB gone); \vec{AB} keeps it. \dots, \dotsb, \dotsc, \dotsm, \hdots ->
  // <merror></merror>; \ldots and \cdots -> an ellipsis character.
  assert.equal(prepareLatexForMathLive('\\overrightarrow{AB}'), '\\vec{AB}');
  assert.equal(prepareLatexForMathLive('\\vec{v}=\\overrightarrow{AB}'), '\\vec{v}=\\vec{AB}');
  assert.equal(prepareLatexForMathLive('\\overleftarrow{AB}'), '\\overset{\\leftarrow}{AB}');
  assert.equal(prepareLatexForMathLive('a+\\dots+b'), 'a+\\ldots+b');
  assert.equal(prepareLatexForMathLive('a,\\dotsc,z'), 'a,\\ldots,z');
  assert.equal(prepareLatexForMathLive('a+\\dotsb+z'), 'a+\\cdots+z');
  assert.equal(prepareLatexForMathLive('a\\dotsm z'), 'a\\cdots z');
  assert.equal(prepareLatexForMathLive('\\hdots'), '\\ldots');
  // not a longer command, not a string
  assert.equal(prepareLatexForMathLive('\\dotsx'), '\\dotsx');
  assert.equal(prepareLatexForMathLive('\\ldots \\cdots \\dot{x}'), '\\ldots \\cdots \\dot{x}');
  assert.equal(prepareLatexForMathLive(null), null);
});

// ---------------------------------------------------------------------------------------------------------------------------
// R12 fault 2: one MathCAT panic must not stop all maths. MathCAT's Nemeth rules panic ("unreachable", a WebAssembly trap) on an <merror/>;
// the instance is dead afterwards and every later call - UEB too - traps. The engine now starts a fresh instance after a trap. And an
// equation holding an <merror> is rejected before MathCAT (UEB braille used to hold the words "UNKNOWN MATH ML ELEMENT").
// ---------------------------------------------------------------------------------------------------------------------------
test('R12: an <merror> equation is rejected in UEB and Nemeth, and the NEXT equation brailles correctly', () => {
  const good = { ueb: ueb(math('<mi>x</mi>')), nemeth: nemeth(math('<mi>x</mi>')) };
  assert.ok(good.ueb && good.nemeth);
  for (const bad of ['<merror/>', '<merror></merror>', '<mrow><mi>a</mi><mo>+</mo><merror></merror><mo>+</mo><mi>b</mi></mrow>', '<merror><mtext>x^</mtext></merror>']) {
    assert.throws(() => nemeth(math(bad)), (e) => e.mathRejected === true, `Nemeth ${bad}`);
    assert.equal(nemeth(math('<mi>x</mi>')), good.nemeth, `Nemeth after ${bad}`);
    assert.throws(() => ueb(math(bad)), (e) => e.mathRejected === true, `UEB ${bad}`);
    assert.equal(ueb(math('<mi>x</mi>')), good.ueb, `UEB after ${bad}`);
  }
});

test('R12: after a real MathCAT trap (one that gets past every check) the engine starts afresh: the next equation works, in either code', () => {
  const req = createRequire(import.meta.url);
  const file = req.resolve('../engine/mathcat/pkg-nodejs/emboss_mathcat.js');
  const load = () => { delete req.cache[file]; return req(file); };
  let mc = load();
  // the raw instance really is dead after the trap (this is the fault)
  assert.throws(() => mc.mathml_to_braille('<math><merror/></math>', 'Nemeth'), /unreachable/);
  assert.throws(() => mc.mathml_to_braille('<math><mi>x</mi></math>', 'UEB'), /unreachable/, 'a raw instance stays dead after a trap');
  mc = load();
  const expected = { bana: createMathsEngine({ callMathCat: (m, c) => mc.mathml_to_braille(m, c), isReady: () => true }).mathmlToBrf('<math><mi>x</mi></math>', 'bana'),
                     ukaaf: createMathsEngine({ callMathCat: (m, c) => mc.mathml_to_braille(m, c), isReady: () => true }).mathmlToBrf('<math><mi>x</mi></math>', 'ukaaf') };
  // an engine whose first MathCAT call traps, with the reset the product wrappers give it
  let n = 0, resets = 0;
  const engine = createMathsEngine({
    callMathCat: (m, c) => (n++ === 0 ? mc.mathml_to_braille('<math><merror/></math>', 'Nemeth') : mc.mathml_to_braille(m, c)),
    isReady: () => true, getTemml: () => null, resetEngine: () => { resets++; mc = load(); },
  });
  assert.throws(() => engine.mathmlToBrf('<math><mi>x</mi></math>', 'bana'), (e) => e.mathRejected === true && /unreachable/i.test(e.message));
  assert.equal(resets, 1);
  assert.equal(engine.mathmlToBrf('<math><mi>x</mi></math>', 'bana'), expected.bana);
  assert.equal(engine.mathmlToBrf('<math><mi>x</mi></math>', 'ukaaf'), expected.ukaaf);
  assert.equal(resets, 1, 'no reset without a trap');
  // an ordinary MathCAT refusal ("should have 2 children") is not a trap: no reset
  assert.throws(() => engine.mathmlToBrf('<math><mfrac><mi>a</mi></mfrac></math>', 'ukaaf'), (e) => e.mathRejected === true);
  assert.equal(resets, 1);
});

// ---------------------------------------------------------------------------------------------------------------------------
// R12a (Fable review 11 Nov 2026): MathLive 0.111.1 turns \widehat{AB} and \widetilde{AB} into <mover accent="true">AB<mo>undefined</mo></mover>
// (which brailles the word "undefined"), and gives NO MathML for \overline{x} and \underline{x} (the editor fell back to Temml). They are
// rewritten before MathLive sees them: \widehat -> \hat, \widetilde -> \tilde, \overline -> \bar (a macron accent over the whole argument:
// MathCAT brailles it as the overline), \underline{X} -> \underset{\_}{X} (a low line under X). And an equation holding a token that is
// exactly the text "undefined" is rejected, whatever made it.
// ---------------------------------------------------------------------------------------------------------------------------
test('R12a: \\widehat, \\widetilde, \\overline and \\underline are rewritten to forms MathLive converts', () => {
  assert.equal(prepareLatexForMathLive('\\widehat{AB}'), '\\hat{AB}');
  assert.equal(prepareLatexForMathLive('\\widetilde{AB}+1'), '\\tilde{AB}+1');
  assert.equal(prepareLatexForMathLive('\\overline{x+y}'), '\\bar{x+y}');
  assert.equal(prepareLatexForMathLive('\\overline x'), '\\bar x');
  assert.equal(prepareLatexForMathLive('\\underline{x}'), '\\underset{\\_}{x}');
  assert.equal(prepareLatexForMathLive('\\underline{a{b}c}+\\underline d'), '\\underset{\\_}{a{b}c}+\\underset{\\_}{d}');
  assert.equal(prepareLatexForMathLive('\\underline{\\overline{x}}'), '\\underset{\\_}{\\bar{x}}');
  // not a longer command; an unbalanced group is left alone
  assert.equal(prepareLatexForMathLive('\\widehatx \\overlinex \\underlinex'), '\\widehatx \\overlinex \\underlinex');
  assert.equal(prepareLatexForMathLive('\\underline{x'), '\\underline{x');
});

test('R12a: the rewritten forms (as MathLive writes them) bralle as four different, non-empty forms in UEB and Nemeth', () => {
  const AB = '<mrow><mi>A</mi><mo>&#8290;</mo><mi>B</mi></mrow>';
  const forms = [`<mover accent="true">${AB}<mo>&#x005e;</mo></mover>`, `<mover accent="true">${AB}<mo>&#x007e;</mo></mover>`,
                 `<mover accent="true">${AB}<mo>&#x00af;</mo></mover>`, `<munder >${AB}<mi>_</mi></munder>`];
  for (const [code, t] of [['UEB', ueb], ['Nemeth', nemeth]]) {
    const out = forms.map((m) => t(math(m)));
    for (const o of out) assert.ok(o.trim().length > 0 && !/undefined/i.test(o), code);
    assert.equal(new Set(out).size, 4, `${code}: four different braille forms`);
  }
});

test('R12a: an equation holding a token that is the text "undefined" is rejected, never brailled as a word', () => {
  const bads = ['<mover accent="true"><mrow><mi>A</mi><mo>&#8290;</mo><mi>B</mi></mrow><mo>undefined</mo></mover>',
                '<mi>undefined</mi>', '<mrow><mn>1</mn><mo>+</mo><mtext> undefined </mtext></mrow>'];
  for (const bad of bads) {
    for (const [code, t] of [['UEB', ueb], ['Nemeth', nemeth]]) {
      assert.throws(() => t(math(bad)), (e) => e.mathRejected === true && /undefined/.test(e.message), `${code} ${bad}`);
    }
  }
  // the word inside a longer token is real text and still brailles
  for (const [code, t] of [['UEB', ueb], ['Nemeth', nemeth]]) {
    assert.doesNotThrow(() => t(math('<mtext>an undefined term</mtext>')), code);
    assert.doesNotThrow(() => t(math('<mi>undefinedx</mi>')), code);
  }
});
