// WL5 (Willow, via Greg; Paul, 4 Dec 2026: "yes" to the automatic parts): code switching between UEB and Nemeth, by BANA's Guidance for
// Transcription Using the Nemeth Code within UEB Contexts (rev. April 2018; references/bana-nemeth-guidance/):
//   rule 4  a single word between two expressions stays in Nemeth after the single-word switch indicator ,' (contracted UEB);
//           two or more words: Nemeth is terminated and opened again;
//   rule 3c a comma between two expressions is Nemeth, inside the switches;
//   rule 6  switching into Nemeth ends a UEB typeform: no typeform terminator;
//   Special Symbols page: _% and _: listed, and ,' where it is used, the last two "(Nemeth Code symbol)".
// UEB maths (UKAAF) is unchanged. Both layout paths (formatBlock and the cell trace, traceBlock) give the same lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatDocument, formatBlock, traceBlock, collectSpecialSymbols } from '../format/document.mjs';
import { makeMathToBrf } from '../format/node-maths-helper.mjs';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const translatePos = (t, tf) => louis.translatePos(t, louis.TABLES.uebG2, tf || null);
const M = (latex) => ({ type: 'math', latex });
const T = (text, tf) => ({ type: 'text', text, ...(tf ? { tf } : {}) });
const opts = (mode) => ({ mode, standard: mode, width: 40, depth: 25, translate, mathToBrf: makeMathToBrf(mode), suppressHeader: true });
const line = (segs, mode = 'bana') => formatDocument({ title: null, blocks: [{ type: 'para', segments: segs }] }, opts(mode)).split('\x0c')[0].split('\r\n').filter((l) => l.trim()).map((l) => l.trim()).join(' ');   // the whole paragraph, its lines joined
const count = (s, sub) => s.split(sub).length - 1;

test('rule 4: one word between two expressions stays in Nemeth after ,\'', () => {
  const l = line([T('The result is '), M('ac=12'), T(' and '), M('x=1'), T(' here.')]);
  assert.match(l, /_% AC \.K #12 ,'& X \.K/);
  assert.equal(count(l, '_%'), 1); assert.equal(count(l, '_:'), 1);
});
test('rule 4: two words between expressions leave Nemeth and open it again', () => {
  const l = line([T('So '), M('a=1'), T(' and then '), M('b=2'), T('.')]);
  assert.equal(count(l, '_%'), 2); assert.equal(count(l, '_:'), 2);
  assert.ok(!l.includes(",'"));
});
test('rule 3c: a comma between expressions is inside the switches; with a word after it, the word follows ,\'', () => {
  const l = line([T('So '), M('ac=12'), T(', '), M('x=1'), T(', where '), M('y=2'), T('.')]);
  assert.match(l, /_% AC \.K #12, X \.K .*#1, ,'": Y \.K .*#2 _:4/);
  assert.equal(count(l, '_%'), 1);
});
test('rule 6: no UEB typeform terminator before the switch into Nemeth', () => {
  const l = line([T('Look at this one ', 1), M('a=1'), T(' now.')]);
  assert.ok(l.startsWith('.7,LOOK AT ? "O _% '), l);
  assert.ok(!l.includes(".'"), l);
});
test('UEB maths (UKAAF) is unchanged: no single-word switch, the typeform terminator kept', () => {
  const l = line([T('Result '), M('a=1'), T(' and '), M('b=2'), T('.')], 'ukaaf');
  assert.ok(!l.includes(",'") && !l.includes('_%'), l);
  assert.ok(line([T('Look at this one ', 1), M('a=1'), T(' now.')], 'ukaaf').includes(".'"));
});
test('the Special Symbols page lists _%, _: and ,\' (the last two "(Nemeth Code symbol)"); none for UEB maths or no maths', () => {
  const blocks = [{ type: 'para', segments: [T('So '), M('a=1'), T(' and '), M('b=2'), T('.')] }];
  const d = Object.fromEntries(collectSpecialSymbols(blocks, { mode: 'bana' }).map((e) => [e.braille, e.description]));
  assert.equal(d['_%'], 'Opening Nemeth Code indicator');
  assert.equal(d['_:'], 'Nemeth Code terminator (Nemeth Code symbol)');
  assert.equal(d[",'"], 'Single-word switch indicator (Nemeth Code symbol)');
  assert.ok(!collectSpecialSymbols(blocks, { mode: 'ukaaf' }).some((e) => e.braille === '_%'));
  assert.ok(!collectSpecialSymbols(blocks, { mode: 'bana', mathCode: 'ueb' }).some((e) => e.braille === '_%'));
  assert.ok(!collectSpecialSymbols([{ type: 'para', text: 'No maths.' }], { mode: 'bana' }).some((e) => e.braille === '_%'));
});
test('both layout paths agree (formatBlock and the cell trace)', () => {
  for (const segs of [[T('The result is '), M('ac=12'), T(' and '), M('x=1'), T(' here, and the line goes on to wrap onto the next one.')],
    [T('So '), M('ac=12'), T(', '), M('x=1'), T(', where '), M('y=2'), T('.')], [T('Look at this one ', 1), M('a=1'), T(' now.')]]) {
    const o = { ...opts('bana'), translatePos };
    const block = { type: 'para', segments: segs };
    const real = formatBlock(block, o, false), traced = traceBlock(block, o, false);
    assert.deepEqual(traced.map((x) => x.s), real);
  }
});

// ---- part 2: "Keep Nemeth on through the list" (nemethList; guidance rules 8 and 9a; the guidance's own rule-10 example) ----
const listDoc = (flag, items) => ({ title: null, blocks: [
  { type: 'para', text: 'Find and simplify each of the following expressions.' },
  { type: 'list', kind: 'ordered', nemethList: flag, items: items || [{ marker: '8.', segments: [M('f(7)')] }, { marker: '9.', segments: [M('g(2)')] }, { marker: '10.', segments: [M('(f\\circ g)(2)')] }] }] });
const docLines = (d, o) => formatDocument(d, o).split('\x0c')[0].split('\r\n').filter((l) => l.trim());
test('a list kept in Nemeth: _% after the directions, Nemeth identifiers, no switches per item, _: after the last', () => {
  const o = opts('bana');
  assert.deepEqual(docLines(listDoc(true), o).slice(1), ['EXPRES.NS4 _%', '#8_4 F(7)', '#9_4 G(2)', '#10_4 (F.*G)(2) _:']);
  assert.ok(!(o.warnings || []).some((w) => w.kind === 'nemeth-list'));
});
test('off (the default), or UEB maths: each item keeps its own switches / its UEB form', () => {
  assert.deepEqual(docLines(listDoc(false), opts('bana')).slice(2), ['#H4 _% F(7) _:', '#I4 _% G(2) _:', '#AJ4 _% (F.*G)(2) _:']);
  assert.ok(!docLines(listDoc(true), opts('ukaaf')).join(' ').includes('_%'));
});
test('a list it cannot keep in Nemeth (an item with words) is left as it was, with a warning', () => {
  const o = opts('bana');
  const lines = docLines(listDoc(true, [{ marker: 'a.', segments: [M('x=1')] }, { marker: 'b.', segments: [T('Explain why')] }]), o);
  assert.ok(lines.some((l) => l.includes('_% X')), lines);
  assert.ok((o.warnings || []).some((w) => w.kind === 'nemeth-list'));
});
test('letters: a. -> ;A_4, A. -> ;,A_4', () => {
  const lines = docLines(listDoc(true, [{ marker: 'a.', segments: [M('x=1')] }, { marker: 'B.', segments: [M('y=2')] }]), opts('bana'));
  assert.ok(lines.some((l) => l.startsWith(';A_4 X')) && lines.some((l) => l.startsWith(';,B_4 Y')), lines);
});
