// X7 (Paul, 5 Dec 2026): proofreader comments. A comment is attached to a stretch of text and is never part of the braille.
//   - The saved NIMAS file keeps each comment where it is (empty <span class="emboss-comment-start cN"/> / -end spans, which DTBook allows)
//     and the comments themselves in one emboss-comments meta; reading the file back gives the same comments on the same words.
//   - The braille is the same, byte for byte, with or without comments; and a document read back has exactly the model it would have had
//     without them, apart from the comments.
//   - Only comments attached somewhere in the text are written.
// The editor's side (adding, the panel, Done, Delete, Undo, the braille tint, adding from the braille) is tests/test-proofreader-comments.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';
globalThis.DOMParser = DOMParser;

const EMBOSS = process.env.X7_EMBOSS || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { exportToNimasXml } = await import(path.join(EMBOSS, 'input', 'nimas-export.mjs'));
const { parseDtbook } = await import(path.join(EMBOSS, 'input', 'parse.mjs'));
const { formatDocument } = await import(path.join(EMBOSS, 'format', 'document.mjs'));
const louis = await import(path.join(EMBOSS, 'engine', 'louis.mjs'));
await louis.init(path.join(EMBOSS, 'liblouis', 'tables'));
const translate = (t, tf) => louis.translate(t, louis.TABLES.uebG2, tf || null);
const translateG1 = (t, tf) => louis.translate(t, louis.TABLES.uebG1, tf || null);
const brfOf = (model, mode = 'bana') => formatDocument(model, { mode, standard: mode, width: 40, depth: 25, translate, translateG1 });
let cm = null;
try { cm = await import(path.join(EMBOSS, 'format', 'comment-marks.mjs')); } catch { /* before X7: no such module */ }

const COMMENTS = [
  { id: 'c1', text: 'Check this contraction', author: 'Pat', date: '2026-12-05' },
  { id: 'c2', text: 'Two & "quotes" <here>', author: 'Pat', date: '2026-12-05', done: true },
  { id: 'c3', text: 'Numbered?', author: '', date: '' },
  { id: 'c9', text: 'attached nowhere', author: 'Pat', date: '' },
];
const sample = () => ({
  title: 'Comment test',
  comments: COMMENTS.map((c) => ({ ...c })),
  blocks: [
    { type: 'heading', level: 1, text: 'Chapter One', comments: [{ id: 'c1', start: 0, end: 7 }] },
    { type: 'para', text: 'The cat sat on the mat.', comments: [{ id: 'c1', start: 4, end: 7 }, { id: 'c2', start: 4, end: 11 }] },
    { type: 'para', segments: [{ type: 'text', text: 'Bold ', tf: 1 }, { type: 'text', text: 'and plain words.' }], comments: [{ id: 'c2', start: 0, end: 9 }] },
    { type: 'list', items: [{ text: 'first item' }, { text: 'second item', comments: [{ id: 'c3', start: 0, end: 6 }] }] },
  ],
});
const withoutComments = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'comments' ? undefined : v)));
const commentsOf = (model) => {
  const out = [];
  (function walk(o, where) {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, `${where}/${i}`)); return; }
    if (Array.isArray(o.comments) && o.comments.length && o.comments[0].start != null) {
      const plain = Array.isArray(o.segments) ? o.segments.map((g) => g.text || '').join('') : o.text;
      for (const r of o.comments) out.push(`${r.id}:${plain.slice(r.start, r.end)}`);
    }
    for (const [k, v] of Object.entries(o)) if (k !== 'comments' && v && typeof v === 'object') walk(v, `${where}/${k}`);
  })(model.blocks, '');
  return out.sort();
};

test('a save keeps every comment on its words, and reading it back gives them again', () => {
  const xml = exportToNimasXml(sample());
  assert.match(xml, /<h1><span class="emboss-comment-start c1"><\/span>Chapter<span class="emboss-comment-end c1"><\/span> One<\/h1>/);
  assert.match(xml, /<meta name="emboss-comments" content="[^"]*Check this contraction/);
  const back = parseDtbook(xml);
  assert.deepEqual(commentsOf(back), ['c1:Chapter', 'c1:cat', 'c2:Bold and ', 'c2:cat sat', 'c3:second']);
  assert.deepEqual(back.comments.map((c) => c.id), ['c1', 'c2', 'c3'], 'only comments attached somewhere are written');
  assert.equal(back.comments[1].text, 'Two & "quotes" <here>');
  assert.equal(back.comments[1].done, true);
  assert.equal(back.comments[0].author, 'Pat');
});

test('reading a file with comments gives the same model as without them (apart from the comments)', () => {
  const m = sample();
  const plain = parseDtbook(exportToNimasXml(withoutComments(m)));
  const back = parseDtbook(exportToNimasXml(m));
  assert.deepEqual(withoutComments(back.blocks), withoutComments(plain.blocks));
  assert.equal(back.title, plain.title);
});

test('the braille is byte for byte the same with and without comments (BANA and UKAAF)', () => {
  for (const mode of ['bana', 'ukaaf']) {
    assert.equal(brfOf(sample(), mode), brfOf(withoutComments(sample()), mode), `${mode}: the model`);
    assert.equal(brfOf(parseDtbook(exportToNimasXml(sample())), mode), brfOf(withoutComments(sample()), mode), `${mode}: saved and read back`);
  }
});

test('real books: comments on every tenth paragraph survive a save and reopen, and change nothing else', () => {
  const dir = path.join(EMBOSS, 'tests', 'nimas_samples');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.xml')).sort().slice(0, 4);
  assert.ok(files.length >= 2);
  for (const f of files) {
    const model = parseDtbook(fs.readFileSync(path.join(dir, f), 'utf8'));
    let n = 0;
    const want = [];
    model.comments = [];
    (function add(list) {
      for (const b of list || []) {
        if (!b || typeof b !== 'object' || b.type === 'table' || b.type === 'pagenum') continue;   // the editor shows neither as text: no comment can be on them
        const holders = b.type === 'list' ? (b.items || []) : [b];
        for (const h of holders) {
          const plain = Array.isArray(h.segments) ? h.segments.map((g) => g.text || '').join('') : (typeof h.text === 'string' ? h.text : '');
          if (Array.isArray(h.segments) && !(h.segments[0] && h.segments[0].type === 'text')) continue;   // a line number or equation first: not text in the editor
          if (!/^\S{3,}/.test(plain) || n++ % 10 !== 0) continue;
          const id = `c${model.comments.length + 1}`;
          const end = plain.search(/\s|$/);
          h.comments = [{ id, start: 0, end }];
          model.comments.push({ id, text: `note ${id}`, author: 'T', date: '2026-12-05' });
          want.push(`${id}:${plain.slice(0, end)}`);
        }
        if (Array.isArray(b.blocks)) add(b.blocks);
      }
    })(model.blocks);
    assert.ok(want.length >= 3, `${f}: some comments were placed`);
    const back = parseDtbook(exportToNimasXml(model));
    const got = commentsOf(back);
    const missing = want.filter((w) => !got.includes(w));
    assert.equal(missing.length, 0, `${f}: comments lost on save and reopen: ${missing.slice(0, 5).join(', ')} (${missing.length} of ${want.length})`);
    const plain = parseDtbook(exportToNimasXml(withoutComments(model)));
    delete back.comments;
    assert.deepEqual(withoutComments(back).blocks, withoutComments(plain).blocks, `${f}: the model read back is otherwise unchanged`);
  }
});

test('the marker helpers: put in and taken out again exactly; spans only in text, never in a tag', () => {
  assert.ok(cm, 'format/comment-marks.mjs exists');
  const m = sample();
  const copy = structuredClone(m);
  cm.injectCommentMarkers(copy.blocks);
  cm.stripCommentMarkers(copy.blocks);
  assert.deepEqual(copy.blocks, m.blocks);
  const mk = cm.commentMarker('c3', 'start');
  assert.equal(cm.commentMarkersToXml(`<p title="a${mk}b">x${mk}y</p>`), '<p title="ab">x<span class="emboss-comment-start c3"></span>y</p>');
  assert.deepEqual(cm.readCommentMarker(cm.commentMarker('c12', 'end')), { id: 'c12', edge: 'end' });
});

test('the editor style: comment ids in --emboss-comment, beside the run\'s other marks', () => {
  assert.ok(cm, 'format/comment-marks.mjs exists');
  assert.equal(cm.withCommentIds('--bana-lang: fr;', ['c3', 'c1']), '--bana-lang: fr; --emboss-comment: .c1.c3.;');
  assert.deepEqual(cm.commentIdsOfStyle('--bana-lang: fr; --emboss-comment: .c1.c3.;'), ['c1', 'c3']);
  assert.equal(cm.withCommentIds('--emboss-comment: .c1.; --bana-ignore-font: 1;', []), '--bana-ignore-font: 1;');
  // a plain paragraph keeps its text with its spaces collapsed: the offsets move with it
  assert.deepEqual(cm.rangesThroughCollapse('  The  cat sat ', [{ id: 'c1', start: 7, end: 10 }]), [{ id: 'c1', start: 4, end: 7 }]);
});

test('comments read from a file are cleaned: numbered ids, no repeats, text kept as written', () => {
  assert.ok(cm, 'format/comment-marks.mjs exists');
  assert.deepEqual(cm.cleanComments([{ id: 'c1', text: 'a' }, { id: 'c1', text: 'again' }, { id: 'x', text: 'bad id' }, null, { id: 'c2', text: 'b', author: '  Pat  Smith ', done: 1 }]),
    [{ id: 'c1', text: 'a', author: '', date: '' }, { id: 'c2', text: 'b', author: 'Pat Smith', date: '', done: true }]);
});

// X7 in table cells (9 Dec 2026): a comment is on a whole cell, stored on the cell (an object cell { text | segments, comments }); a plain cell keeps
// its runs, so its braille. Saved as the same empty spans inside the <td>, read back onto the cell.
test('a comment on a table cell: saved and read back onto the cell, the braille unchanged', () => {
  const m = { title: 'T', comments: [{ id: 'c1', text: 'right size?', author: 'Pat', date: '2026-12-09' }, { id: 'c2', text: 'bold heading', author: 'Pat', date: '2026-12-09' }],
    blocks: [{ type: 'table', headers: ['Place', '**Size**'], rows: [['Africa', 'Big'], ['Europe', 'Small']] }] };
  assert.ok(cm, 'format/comment-marks.mjs exists');
  const withC = structuredClone(m);
  withC.blocks[0].rows[0][1] = cm.withCellComments('Big', ['c1']);
  withC.blocks[0].headers[1] = cm.withCellComments('**Size**', ['c2']);
  const xml = exportToNimasXml(withC);
  assert.match(xml, /<td><span class="emboss-comment-start c1"><\/span>Big<span class="emboss-comment-end c1"><\/span><\/td>/);
  const back = parseDtbook(xml);
  const tb = back.blocks.find((b) => b.type === 'table');
  assert.deepEqual(cm.cellCommentIds(tb.rows[0][1]), ['c1']);
  assert.deepEqual(cm.cellCommentIds(tb.headers[1]), ['c2']);
  assert.deepEqual(back.comments.map((c) => c.id), ['c1', 'c2']);
  for (const mode of ['bana', 'ukaaf']) {
    assert.equal(brfOf(withC, mode), brfOf(m, mode), `${mode}: the model with cell comments`);
    assert.equal(brfOf(back, mode), brfOf(m, mode), `${mode}: saved and read back`);
  }
});
