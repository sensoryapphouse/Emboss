// R30/R21a (fable-review-11nov.md): the tactile graphic card's "Textures" and "Braille labels" tick boxes were stored and saved but nothing read them.
// applyGraphicOptions (format/tactile-svg.mjs) is the transform every consumer (the card, the previews, the BRF's block, the eBraille copy) applies to a
// graphic's SVG at render/export time; the stored SVG is never edited. A new rule: no existing expectation changes.
import test from 'node:test';
import assert from 'node:assert/strict';

const { applyGraphicOptions } = await import('../format/tactile-svg.mjs');

const DRAW = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60" viewBox="0 0 100 60" data-tactile-draw="1" data-units="mm" data-cells="38" data-lines="15">\n'
  + '  <defs>\n    <pattern id="tx-dots" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="0.8" fill="#000"/></pattern>\n  </defs>\n'
  + '  <rect x="5" y="5" width="30" height="20" fill="url(#tx-dots)" stroke="none" data-t-line="none" data-t-texture="dots"/>\n'
  + '  <circle cx="60" cy="20" r="8" fill="url(#tx-dots)" stroke="#000" stroke-width="1" data-t-line="solid" data-t-texture="dots"/>\n'
  + '  <line x1="0" y1="50" x2="40" y2="50" fill="none" stroke="#000" stroke-width="1"/>\n'
  + '  <g data-t-kind="label" data-print="Lake &amp; sea">\n    <rect class="halo" x="10" y="30" width="20" height="5" fill="#fff" stroke="none"/>\n'
  + '    <text x="11" y="33" font-size="3.2" textLength="14" lengthAdjust="spacingAndGlyphs" fill="#000">⠇⠁⠅⠑</text>\n  </g>\n</svg>\n';

const LIB = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">'
  + '<path d="M0 0H50V50H0Z" fill="url(#tactile-dots)" stroke="#000000" stroke-width="1"/>'
  + '<g class="tactile-braille-label" role="img" aria-label="⠁⠃" data-print="Ab"><rect x="70" y="40" width="12" height="9" fill="#ffffff" rx="1"/><circle cx="72" cy="42" r="0.7" fill="#000000"/></g>'
  + '<g class="tactile-braille-label" role="img" aria-label="⠉"><rect x="90" y="40" width="6" height="9" fill="#ffffff" rx="1"/></g></svg>';

test('textures on (the default) and braille labels on change nothing', () => {
  assert.equal(applyGraphicOptions(DRAW, { textures: true, brailleLabels: true }), DRAW);
  assert.equal(applyGraphicOptions(DRAW), DRAW);
  assert.equal(applyGraphicOptions(LIB, {}), LIB);
});

test('textures off: an area is a plain outline - no pattern fill on any shape, and an area without an outline gets one', () => {
  const out = applyGraphicOptions(DRAW, { textures: false });
  assert.ok(!/fill="url\(/.test(out), out);
  assert.match(out, /<rect x="5" y="5" width="30" height="20" fill="none" stroke="#000" stroke-width="1"/);
  assert.match(out, /<circle cx="60"[^>]*fill="none" stroke="#000" stroke-width="1"/);
  assert.ok(out.includes('data-t-texture="dots"'), 'the drawing\'s own data is left as it was');
  const lib = applyGraphicOptions(LIB, { textures: false });
  assert.ok(!/fill="url\(/.test(lib));
  assert.match(lib, /<path d="M0 0H50V50H0Z" fill="none" stroke="#000000"/);
  assert.equal(applyGraphicOptions(DRAW, { textures: false }), out, 'idempotent');
});

test('braille labels off: the braille text of a drawing label is its print text; a library label group becomes its print text', () => {
  const out = applyGraphicOptions(DRAW, { brailleLabels: false });
  assert.ok(!out.includes('⠇⠁⠅⠑'), out);
  assert.match(out, /<text [^>]*>Lake &amp; sea<\/text>/);
  assert.ok(!/textLength|lengthAdjust/.test(out));
  const lib = applyGraphicOptions(LIB, { brailleLabels: false });
  assert.match(lib, /<text class="tactile-print-label"[^>]*>Ab<\/text>/);
  assert.ok(!lib.includes('data-print="Ab"'));
  assert.ok(lib.includes('aria-label="⠉"'), 'a braille label with no print text of its own is kept, not lost');
});

test('the SVG\'s root (data-key and the other data-* attributes) is untouched, and non-SVG input is returned as it is', () => {
  const keyed = '<svg xmlns="http://www.w3.org/2000/svg" data-key="[]"><rect fill="url(#a)"/></svg>';
  assert.ok(applyGraphicOptions(keyed, { textures: false, brailleLabels: false }).startsWith('<svg xmlns="http://www.w3.org/2000/svg" data-key="[]">'));
  assert.equal(applyGraphicOptions('', { textures: false }), '');
  assert.equal(applyGraphicOptions(null, { textures: false }), null);
});

test('the boxes that are off are written on the saved copy\'s root and read back; both default on; a marker is replaced, not repeated', async () => {
  const { markGraphicOptions, readGraphicOptions } = await import('../format/tactile-svg.mjs');
  assert.deepEqual(readGraphicOptions(DRAW), { textures: true, brailleLabels: true });
  assert.equal(markGraphicOptions(DRAW, { textures: true, brailleLabels: true }), DRAW);
  const off = markGraphicOptions(DRAW, { textures: false, brailleLabels: true });
  assert.match(off, /^<svg [^>]*data-textures="off"[^>]*>/);
  assert.deepEqual(readGraphicOptions(off), { textures: false, brailleLabels: true });
  const both = markGraphicOptions(off, { textures: true, brailleLabels: false });
  assert.deepEqual(readGraphicOptions(both), { textures: true, brailleLabels: false });
  assert.equal((both.match(/data-textures|data-braille-labels/g) || []).length, 1);
  assert.equal(markGraphicOptions(both, { textures: true, brailleLabels: true }), DRAW);
  assert.equal(markGraphicOptions('<svg/>', { textures: false }), '<svg data-textures="off"/>');
});
