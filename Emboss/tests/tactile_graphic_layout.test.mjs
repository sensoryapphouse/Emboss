// R22 (fable-review-11nov.md): a tactile graphic in the braille, laid out as BANA says.
//
// Authority: BANA "Guidelines and Standards for Tactile Graphics", 2022 edition (references/bana-tactile-graphics/tg-2022.txt).
// The review's table quotes the 2010 web edition; the 2022 section numbers are the same except where noted below.
//   2.7        the graphic sits at the left margin, "rather than centered"; a blank line before and after it
//   5.3.1      the title of a graphic is a centred heading, blank lines before and after
//   5.4.1      a description instead of a graphic: a transcriber's note from cell 7, the label ("Picture", here "Tactile graphic")
//              and a colon, runovers in cell 5, no blank lines around it
//   5.6.1/.2   the explanation is a transcriber's note, cell 7 / runovers cell 5, opening and closing indicators; before the key
//   5.7.1      key order: area textures, line textures, point symbols, alphabetic key, numeric key
//   5.8.3/.3.1 the key is a transcriber's note below the title, the last item before the graphic; a blank line after the key
//   5.8.4.1    "Key:" from cell 7, a blank line, then the key listing; 5.8.4.6 the closing indicator after the last item
//   5.8.4.3    textures and point symbols in cell 1 (a point symbol centred in cells 1-4), explanation cell 6, runovers cell 8
//   5.8.4.5    letter and number keys in cell 1, one blank cell, the explanation after it, runovers cell 3
//   3.4.2.2    at most 25 lines, counting page number, running head, title, note and key
// UKAAF B004 says nothing about diagrams ("not intended to cover ... graphics"): UKAAF mode uses the same structure with
// UKAAF's own transcriber's-note margins (cell 1, runovers cell 3).
import test from 'node:test';
import assert from 'node:assert/strict';

const { formatDocument, formatBlock, traceBlock } = await import('../format/document.mjs');

const up = (s) => String(s || '').toUpperCase();
const translatePos = (s) => { const b = up(s); return { braille: b, inputPos: Array.from(b, (_, i) => i) }; };
const bana = (extra) => ({ mode: 'bana', standard: 'bana', width: 30, depth: 14, translate: up, suppressHeader: true, ...extra });
const ukaaf = (extra) => ({ mode: 'ukaaf', standard: 'ukaaf', width: 30, depth: 14, translate: up, suppressHeader: true, docEndMarker: false, ...extra });
const sp = (n) => ' '.repeat(n);
const lines = (b, o) => formatBlock(b, o, false);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';

test('BANA: title centred, description as a 7-5 transcriber note, dot rows at the left margin, blank lines around', () => {
  const g = { type: 'graphic', svg: SVG, title: 'Parts of a flower', alt: 'A flower with petals and a stem.', lines: ['⠿⠿⠿', '⠁⠃⠉'] };
  assert.deepEqual(lines(g, bana()), [
    '',
    sp(6) + 'PARTS OF A FLOWER',                      // 5.3.1: centred
    '',                                               // 5.3.1: blank after the centred heading
    sp(6) + '@.<A FLOWER WITH PETALS',                // 5.6.2: opening indicator in cell 7
    sp(4) + 'AND A STEM.@.>',                         // runover cell 5, closing indicator
    '',                                               // 2.7: blank before the graphic
    '===',                                            // 2.7: left margin, not centred
    'ABC',
    '',                                               // 2.7: blank after
  ]);
});

test('UKAAF: the same structure with UKAAF transcriber-note margins (B004 is silent on diagrams)', () => {
  const g = { type: 'graphic', svg: SVG, title: 'Parts of a flower', alt: 'A flower with petals and a stem.', lines: ['⠿⠿⠿'] };
  assert.deepEqual(lines(g, ukaaf()), [
    '',
    sp(6) + 'PARTS OF A FLOWER',
    '',
    '@.<A FLOWER WITH PETALS AND A',
    sp(2) + 'STEM.@.>',
    '',
    '===',
    '',
  ]);
});

test('a graphic whose drawing is not in the BRF (SVG only): the note says it is a tactile graphic (5.4.1 label and colon)', () => {
  const g = { type: 'graphic', svg: SVG, title: 'Map', alt: 'A map of the town.' };
  assert.deepEqual(lines(g, bana()), [
    '', sp(13) + 'MAP', '',
    sp(6) + '@.<TACTILE GRAPHIC: A',
    sp(4) + 'MAP OF THE TOWN.@.>',
    '',
  ]);
  assert.deepEqual(lines({ ...g, alt: '' }, bana()), ['', sp(13) + 'MAP', '', sp(6) + '@.<TACTILE GRAPHIC.@.>', '']);
  // the editor's default description, "Tactile graphic", is no description
  assert.deepEqual(lines({ ...g, alt: 'Tactile graphic' }, bana()), ['', sp(13) + 'MAP', '', sp(6) + '@.<TACTILE GRAPHIC.@.>', '']);
});

test('no title (5.3.6 allows none): no heading, the description is the note', () => {
  const g = { type: 'graphic', svg: SVG, alt: 'A map of the town.' };
  assert.deepEqual(lines(g, bana()), ['', sp(6) + '@.<TACTILE GRAPHIC: A', sp(4) + 'MAP OF THE TOWN.@.>', '']);
});

test('a description equal to the title adds nothing when the dot rows are in the BRF', () => {
  const g = { type: 'graphic', svg: SVG, title: 'A ring', alt: 'A ring', lines: ['⠿'] };
  assert.deepEqual(lines(g, bana()), ['', sp(12) + 'A RING', '', '=', '']);
});

const KEYED = {
  type: 'graphic', svg: SVG, title: 'Rivers', alt: 'Rivers of the north.', lines: ['⠿⠿'],
  key: [   // deliberately out of order: the layout orders them (5.7.1)
    { kind: 'number', symbol: '1', text: 'Weir' },
    { kind: 'letter', symbol: 'bk', text: 'Bank' },
    { kind: 'point', sample: '⠁', text: 'Town with a very long name that runs over' },
    { kind: 'line', sample: '⠤⠤⠤⠤', text: 'River' },
    { kind: 'texture', sample: '⠿⠿⠿⠿', text: 'Marsh' },
  ],
};
const KEYED_BANA = [
  '',
  sp(12) + 'RIVERS',
  '',
  sp(6) + '@.<RIVERS OF THE',
  sp(4) + 'NORTH.@.>',
  sp(6) + '@.<KEY:',                   // 5.8.4.1: "Key:" in cell 7 with the opening indicator, after the note
  '',                                  // 5.8.4.1: blank line after "Key:"
  '==== MARSH',                        // 5.8.4.3: texture in cell 1, explanation cell 6
  '---- RIVER',
  ' A   TOWN WITH A VERY LONG',        // 5.8.4.3: point symbol centred in cells 1-4
  sp(7) + 'NAME THAT RUNS OVER',        // runover cell 8
  'BK BANK',                           // 5.8.4.5: 2-cell key, blank cell, explanation in cell 4
  '1 WEIR@.>',                         // closing indicator after the last item (5.8.4.6)
  '',                                  // 5.8.3.1: blank line after the key, before the graphic
  '==',
  '',
];

test('BANA: the key is a transcriber note, last before the graphic, in 5.7.1 order and 5.8.4 columns', () => {
  assert.deepEqual(lines(KEYED, bana({ depth: 25 })), KEYED_BANA);
});

test('BANA: a key straight after the title (no note) has the blank line of the centred title and none more (5.8.3.1)', () => {
  const g = { ...KEYED, alt: '', key: [{ kind: 'letter', symbol: 'af', text: 'Africa' }] };
  assert.deepEqual(lines(g, bana()), ['', sp(12) + 'RIVERS', '', sp(6) + '@.<KEY:', '', 'AF AFRICA@.>', '', '==', '']);
});

test('UKAAF: the key keeps the BANA cells (no UKAAF rule); the note uses UKAAF margins', () => {
  const l = lines(KEYED, ukaaf());
  assert.deepEqual(l.slice(0, 6), ['', sp(12) + 'RIVERS', '', '@.<RIVERS OF THE NORTH.@.>', '@.<KEY:', '']);
  assert.deepEqual(l.slice(6), KEYED_BANA.slice(7));
});

test('key symbols are translated in the document code: letter and number keys with the real translator', async () => {
  const path = await import('node:path');
  const louis = await import('../engine/louis.mjs');
  await louis.init(path.join(process.cwd(), 'liblouis', 'tables'));
  const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
  const g = { type: 'graphic', svg: SVG, title: 'Key test', key: [{ kind: 'number', symbol: '1', text: 'Weir' }, { kind: 'letter', symbol: 'bk', text: 'Bank' }] };
  const l = formatBlock(g, { ...bana(), translate }, false);
  const rows = l.filter((x) => /^(#A|BK) /.test(x));
  // letter key: 2 cells, one blank cell, explanation from cell 4; number key: numeric indicator + digit = 2 cells (5.8.4.5, 5.8.1.6)
  assert.equal(rows.length, 2, l.join('|'));
  assert.match(rows[0], /^BK \S/);
  assert.match(rows[1], /^#A \S/);
});

test('the 25-line limit (3.4.2.2): a graphic whose parts cannot fit a page warns in BANA, and says what to shorten', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ kind: 'letter', symbol: 'k' + (i % 9), text: 'Entry ' + i }));
  const g = { type: 'graphic', svg: SVG, title: 'Big', alt: 'A big one.', key: many };
  const o = bana({ depth: 25, _warnings: [] });
  const l = formatBlock(g, o, false);
  assert.ok(l.length > 25);
  const w = (o._warnings || []).filter((x) => x.kind === 'graphic-too-long');
  assert.equal(w.length, 1, 'one warning');
  assert.match(w[0].message, /25 lines/);
  assert.match(w[0].message, /3\.4\.2\.2/);
  // laid out again (the trace path): still one warning for this block
  traceBlock(g, o, false);
  assert.equal((o._warnings || []).filter((x) => x.kind === 'graphic-too-long').length, 1);
  // a small graphic does not warn
  const o2 = bana({ depth: 25, _warnings: [] });
  formatBlock(KEYED, o2, false);
  assert.equal((o2._warnings || []).filter((x) => x.kind === 'graphic-too-long').length, 0);
});

test('the blank line after "Key:" is dropped, not the graphic, when that is what makes the parts fit (5.8.4.1)', () => {
  // title(1) + blank(1) + note(1) + Key(1) + 12 entries + blank(1) + rows must be <= 24 (25 less the page number line)
  const entries = Array.from({ length: 12 }, (_, i) => ({ kind: 'letter', symbol: 'a' + String.fromCharCode(98 + i), text: 'E' + i }));
  const g = { type: 'graphic', svg: SVG, title: 'T', alt: 'D.', lines: ['⠿', '⠿', '⠿'], key: entries };
  const o1 = bana({ depth: 25, _warnings: [] });
  const withBlank = lines(g, o1);
  assert.equal(withBlank[withBlank.indexOf(sp(6) + '@.<KEY:') + 1], '', 'fits, so the blank stays');
  assert.equal(o1._warnings.length, 0);
  const tight = { ...g, lines: ['⠿', '⠿', '⠿', '⠿', '⠿', '⠿', '⠿'] };   // 25 lines with the blank, 24 without
  const o = bana({ depth: 25, _warnings: [] });
  const t = lines(tight, o);
  const k = t.indexOf(sp(6) + '@.<KEY:');
  assert.notEqual(t[k + 1], '', 'no blank after Key: when it would not fit');
  assert.equal((o._warnings || []).filter((x) => x.kind === 'graphic-too-long').length, 0);
});

test('page keeping: title, note, key and dot rows move to the next page together (5.8.3.2, 2.7)', () => {
  const filler = Array.from({ length: 8 }, (_, i) => ({ type: 'para', text: 'Filler ' + i + '.' }));
  const sections = { title: null, blocks: [...filler, KEYED, { type: "para", text: "After." }] };
  const pages = formatDocument(sections, bana({ depth: 20 })).split('\f').map((p) => p.replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+$/, '')));
  const at = (re) => pages.findIndex((p) => p.some((l) => re.test(l)));
  const pTitle = at(/^\s+RIVERS$/), pKey = at(/@\.<KEY:/), pLast = at(/^1 WEIR/), pRows = at(/^==$/);
  assert.ok(pTitle >= 0);
  assert.equal(pKey, pTitle); assert.equal(pLast, pTitle); assert.equal(pRows, pTitle);
  assert.ok(pTitle > 0, 'it did not fit the rest of page 1, so it moved on whole');
});

test('formatBlock and traceBlock agree (A39) on every shape, in both modes, with and without a position map', () => {
  const shapes = [
    { type: 'graphic', svg: SVG, title: 'Parts of a flower', alt: 'A flower with petals and a stem.', lines: ['⠿⠿⠿', '⠁⠃⠉'] },
    { type: 'tactile', svg: SVG, title: 'Map', alt: 'A map of the town.' },
    { type: 'graphic', svg: SVG, alt: 'Only a description' },
    KEYED,
    { ...KEYED, alt: '', key: [{ kind: 'texture', text: 'Marsh' }] },
  ];
  for (const mk of [bana, ukaaf]) {
    for (const b of shapes) {
      const real = formatBlock(b, mk(), false);
      const traced = traceBlock(b, mk({ translatePos }), false);
      assert.deepEqual(traced.map((x) => x.s), real);
      const traced2 = traceBlock(b, mk(), false);
      assert.deepEqual(traced2.map((x) => x.s), real);
    }
  }
});

// R30/R21a, fable-review-11nov.md ("A graph's key text is the typed form ... so the BRF brailles the caret"): a key entry may carry the equation as
// maths (`math`: LaTeX, with `text` the words before it, e.g. 'y ='). The BRF brailles the maths part with the document's maths engine (o.mathToBrf,
// as an inline equation is), in Nemeth inside UEB for BANA and in UEB maths for UKAAF. A new rule, not a changed expectation: the plain-text form is
// unchanged (tested below), and `block.key` still wins over the SVG's own key.
const { makeMathToBrf } = await import('../format/node-maths-helper.mjs');
const strip = (a) => a.join('').replace(/\s+/g, '');
const MATH_KEY = (extra = {}) => ({ type: 'graphic', svg: SVG, title: 'Parabola', key: [{ kind: 'line', sample: '⠒⠒⠒', text: 'y =', math: 'x^{2}-4', ...extra }] });

for (const [name, mk, mode] of [['BANA (Nemeth inside UEB)', bana, 'bana'], ['UKAAF (UEB maths)', ukaaf, 'ukaaf']]) {
  test(`${name}: a key entry with maths brailles the equation with the maths engine, with no caret`, () => {
    const mathToBrf = makeMathToBrf(mode);
    const want = mathToBrf({ latex: 'x^{2}-4' });
    assert.ok(want && !/[{}]/.test(want), 'the engine gives braille for the equation: ' + want);   // (a '^' in a Nemeth BRF is a real cell, the superscript indicator)
    const out = lines(MATH_KEY(), mk({ width: 38, depth: 25, mathToBrf }));
    assert.ok(strip(out).includes(strip([want])), 'the key holds the maths braille ' + JSON.stringify(want) + ' in ' + JSON.stringify(out));
    assert.ok(!/[{}]/.test(out.join('\n')) && !/ - 4|X\^2 /.test(out.join('\n')), 'the typed form is not in the key: ' + JSON.stringify(out));
    if (mode === 'ukaaf') assert.ok(!out.join('\n').includes('^'), 'no caret in the key: ' + JSON.stringify(out));
    const traced = traceBlock(MATH_KEY(), mk({ width: 38, depth: 25, mathToBrf }), false).map((x) => x.s);
    assert.deepEqual(traced, out, 'formatBlock and traceBlock agree');
  });
}

test('the two codes give different braille for the same key equation (Nemeth is wrapped, UEB is not)', () => {
  const b = strip(lines(MATH_KEY(), bana({ width: 38, depth: 25, mathToBrf: makeMathToBrf('bana') })));
  const u = strip(lines(MATH_KEY(), ukaaf({ width: 38, depth: 25, mathToBrf: makeMathToBrf('ukaaf') })));
  assert.notEqual(b, u);
});

test('a key entry with plain text and no maths is unchanged (the typed form stays as it was)', () => {
  const g = { type: 'graphic', svg: SVG, title: 'Parabola', key: [{ kind: 'line', sample: '⠒⠒⠒', text: 'y = x^2 - 4' }] };
  const out = lines(g, bana({ width: 38, depth: 25, mathToBrf: makeMathToBrf('bana') }));
  assert.ok(out.join('\n').includes('Y = X^2 - 4'), JSON.stringify(out));
});

test('a key entry with maths but no maths engine falls back to the typed words and the LaTeX', () => {
  const out = lines(MATH_KEY(), bana({ width: 38, depth: 25 }));
  assert.ok(out.join('\n').includes('Y = X^{2}-4'), JSON.stringify(out));
});

test('the maths entry also comes from the SVG\'s own data-key, and block.key still wins over it', () => {
  const data = JSON.stringify([{ kind: 'line', sample: '⠒⠒⠒', text: 'y =', math: 'x^{2}-4' }]).replace(/"/g, '&quot;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" data-key="${data}"></svg>`;
  const mathToBrf = makeMathToBrf('ukaaf');
  const want = strip([mathToBrf({ latex: 'x^{2}-4' })]);
  const own = lines({ type: 'graphic', svg, title: 'G' }, ukaaf({ width: 38, depth: 25, mathToBrf }));
  assert.ok(strip(own).includes(want), JSON.stringify(own));
  const wins = lines({ type: 'graphic', svg, title: 'G', key: [{ kind: 'texture', text: 'Marsh' }] }, ukaaf({ width: 38, depth: 25, mathToBrf }));
  assert.ok(wins.join('\n').includes('MARSH') && !strip(wins).includes(want), JSON.stringify(wins));
});

test('plotTactileFunction writes the equation as maths in the key data, and the key text keeps the print form', async () => {
  const { plotTactileFunction } = await import('../format/math-plotter.mjs');
  const r = plotTactileFunction('x^2 - 4, 2x + 1', { targetDevice: 'index' });
  const m = r.svg.match(/\sdata-key="([^"]*)"/);
  assert.ok(m, 'two functions have a key');
  const data = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
  assert.equal(data.length, 2);
  assert.equal(data[0].text, 'y = ');
  assert.equal(data[0].math, 'x^{2}-4');
  assert.equal(data[1].math, '2x+1');
  assert.ok(r.keyData && r.keyData[0].math);
});
