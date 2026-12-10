// R1 (one list of output devices) and R2 ("Made for" is the one output question), fable-review-11nov.md; Paul, 11 Nov 2026, D-R3.
// "Embosser model" folds into "Made for", and swell paper is added. One question, five answers:
//   paper (text only) | paper-graphics (then, and only then, the embosser model) | paper-swell | monarch | dotpad.
// These checks need no browser:
//   - every device in format/devices.mjs has one plain name, one kind and ONE "Made for" answer; no second device table or capability test is left;
//   - graphicsTargetOf(settings) answers "what is this document's graphics target?" for every answer and model;
//   - the migration of saved settings, templates and documents made by the old build (old 'paper' + a graphics-capable model -> 'paper-graphics');
//   - the built-in templates are text-only paper; the page sizes (Monarch 32 x 10, DotPad 20 x 10) behave as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EMBOSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const D = await import('../format/devices.mjs');
const S = await import('../web/settings.mjs');
const T = await import('../web/templates.mjs');
const read = (f) => fs.readFileSync(path.join(EMBOSS, f), 'utf8');

const ANSWERS = ['paper', 'paper-graphics', 'paper-swell', 'monarch', 'dotpad'];

test('every device has one plain name, one kind and one Made-for answer', () => {
  assert.deepEqual([...D.MADE_FOR], ANSWERS);
  for (const [id, d] of Object.entries(D.DEVICES)) {
    assert.ok(d.plain && typeof d.plain === 'string', `${id} has a plain name`);
    assert.ok(['display', 'graphics-embosser', 'text-embosser', 'swell'].includes(d.kind), `${id} has a kind`);
    assert.ok(ANSWERS.includes(d.madeFor), `${id} belongs to one answer`);
    assert.equal(D.madeForOf(id), d.madeFor);
    assert.equal(D.deviceHasGraphics(id), d.kind !== 'text-embosser', `${id}: graphics iff not a text embosser`);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(D.DEVICES).map(([k, d]) => [k, d.madeFor])), {
    monarch: 'monarch', dotpad: 'dotpad', viewplus: 'paper-graphics', aph: 'paper-graphics', index: 'paper-graphics', romeo: 'paper-graphics',
    braillo: 'paper', swell: 'paper-swell', generic: 'paper', custom: 'paper',
  });
  assert.deepEqual(D.DEVICES.monarch.fixedPage, { cells: 32, lines: 10 });
  assert.deepEqual(D.DEVICES.dotpad.fixedPage, { cells: 20, lines: 10 });
});

test('Romeo can do graphics; generic, custom and Braillo cannot', () => {
  assert.equal(D.deviceHasGraphics('romeo'), true);
  for (const id of ['generic', 'custom', 'braillo']) assert.equal(D.deviceHasGraphics(id), false, id);
  assert.deepEqual([...D.graphicsModels()].sort(), ['aph', 'index', 'romeo', 'viewplus']);
  assert.deepEqual([...D.paperModels()].sort(), ['aph', 'braillo', 'custom', 'generic', 'index', 'romeo', 'viewplus']);
});

test('graphicsTargetOf answers for every Made for value and model', () => {
  const g = D.graphicsTargetOf;
  assert.equal(g({ madeFor: 'monarch', embosser: 'viewplus' }), 'monarch');
  assert.equal(g({ madeFor: 'dotpad' }), 'dotpad');
  assert.equal(g({ madeFor: 'paper-swell', embosser: 'braillo' }), 'swell');
  for (const m of ['generic', 'viewplus', 'index', 'braillo', 'custom', 'aph', 'romeo']) assert.equal(g({ madeFor: 'paper', embosser: m }), null, `text only paper, model ${m}: nothing reads the model`);
  for (const m of D.graphicsModels()) assert.equal(g({ madeFor: 'paper-graphics', embosser: m }), m);
  for (const m of ['generic', 'custom', 'braillo']) assert.equal(g({ madeFor: 'paper-graphics', embosser: m }), null, `${m} is not a graphics model`);
  assert.equal(g({}), null);
  assert.equal(g(undefined), null);
});

// Paul, 28 Nov 2026 (replaces D-R3's "the model list appears only when the answer is paper with embossed graphics"): the Embosser model list is shown
// for every answer, Monarch and DotPad too, and holds every paper model. The model chosen is kept whatever the answer; only "Paper, with embossed
// graphics" reads it (graphicsTargetOf), and that answer needs a model that embosses graphics.
test('embosserForMadeFor keeps the model chosen in the list, for every answer (Paul, 28 Nov 2026)', () => {
  const f = D.embosserForMadeFor;
  assert.equal(f('paper-graphics', 'romeo', 'generic'), 'romeo', 'the model chosen in the list');
  assert.equal(f('paper-graphics', 'bogus', 'generic'), 'viewplus', 'a graphics answer needs a graphics model');
  assert.equal(f('paper-graphics', 'braillo', 'index'), 'index', 'a text-only model under embossed graphics: the stored graphics model');
  assert.equal(f('paper-graphics', 'braillo', 'generic'), 'viewplus');
  assert.equal(f('paper', 'index', 'generic'), 'index', 'text-only braille for an Index: the model is kept (nothing reads it)');
  assert.equal(f('paper', 'braillo', 'viewplus'), 'braillo');
  assert.equal(f('monarch', 'viewplus', 'index'), 'viewplus', 'the list shows for the Monarch too, and its choice is kept');
  assert.equal(f('dotpad', 'generic', 'index'), 'generic');
  assert.equal(f('paper-swell', 'viewplus', 'braillo'), 'viewplus');
  assert.equal(f('paper', 'bogus', 'braillo'), 'braillo', 'an unknown value keeps the stored model');
  assert.equal(f('paper', undefined, 'bogus'), 'generic');
});

test('settings and templates saved by this build keep text-only braille for a graphics model; only older ones are migrated (Paul, 28 Nov 2026)', () => {
  const p = (o) => S.sanitizeSettings(o);
  const now = p({ madeFor: 'paper', embosser: 'index', madeForV2: true });
  assert.deepEqual([now.madeFor, now.embosser], ['paper', 'index'], 'text only on an Index stays text only');
  assert.deepEqual(p(now), now, 'and stays so when read again');
  assert.equal(p({}).madeForV2, true, 'every cleaned settings object carries the mark');
  assert.equal(p({ madeFor: 'paper', embosser: 'index' }).madeFor, 'paper-graphics', 'settings without the mark are the older build\'s: migrated as before');
  const tNow = T.cleanTemplateSettings({ mode: 'bana', madeFor: 'paper', embosser: 'index', madeForV2: true });
  assert.deepEqual([tNow.madeFor, tNow.embosser, tNow.madeForV2], ['paper', 'index', true], 'a template of this build');
  assert.deepEqual(T.cleanTemplateSettings(tNow), tNow, 'read again, unchanged');
  assert.equal(T.cleanTemplateSettings({ mode: 'bana', madeFor: 'paper', embosser: 'index' }).madeFor, 'paper-graphics', 'a template without the mark is the older build\'s');
  const inForce = p({ mode: 'bana', madeFor: 'paper', embosser: 'index', madeForV2: true });
  const store = T.migrateStore(null, inForce);
  const again = T.migrateStore(JSON.parse(JSON.stringify(store)), inForce);
  assert.deepEqual(again, store, 'a store of this build, stored and read again, is unchanged');
  const own = again.list.find((t) => t.id === again.active);
  assert.deepEqual([own.settings.madeFor, own.settings.embosser], ['paper', 'index'], '"My settings" keeps text only on an Index');
  assert.deepEqual(T.differences(again, { settings: inForce }), [], 'and is not "modified"');
  const rec = T.documentTemplate(again, { settings: inForce });
  const back = T.openedDocument(T.migrateStore(null, p({})), JSON.parse(JSON.stringify(rec)));
  assert.deepEqual([back.settings.madeFor, back.settings.embosser], ['paper', 'index'], 'a document saved now reopens as text only on an Index');
  const file = T.exportTemplate(own);
  const imp = T.importTemplate(again, JSON.stringify(file));
  assert.deepEqual([imp.template.settings.madeFor, imp.template.settings.embosser], ['paper', 'index'], 'an exported template imports unchanged');
});

test('sanitizeSettings migrates the old build: paper + graphics model -> paper-graphics', () => {
  const p = (o) => S.sanitizeSettings(o);
  for (const m of ['viewplus', 'aph', 'index', 'romeo']) { const s = p({ madeFor: 'paper', embosser: m }); assert.deepEqual([s.madeFor, s.embosser], ['paper-graphics', m], m); }
  for (const m of ['generic', 'braillo', 'custom']) { const s = p({ madeFor: 'paper', embosser: m }); assert.deepEqual([s.madeFor, s.embosser], ['paper', m], m); }
  assert.equal(p({ madeFor: 'monarch', embosser: 'viewplus' }).madeFor, 'monarch');
  assert.equal(p({ madeFor: 'dotpad' }).madeFor, 'dotpad');
  assert.equal(p({ embosser: 'monarch' }).madeFor, 'monarch', 'the oldest shape still works');
  assert.equal(p({}).madeFor, 'paper');
  assert.equal(p({ madeFor: 'abacus' }).madeFor, 'paper');
  assert.equal(p({ madeFor: 'paper-graphics', embosser: 'generic' }).embosser, 'viewplus');
  const once = p({ madeFor: 'paper', embosser: 'index' });
  assert.deepEqual(p(once), once, 'migrating again changes nothing');
  assert.equal(p({ madeFor: 'paper-swell', embosser: 'braillo' }).embosser, 'braillo');
  const sz = (o) => [p(o).cells, p(o).lines];
  assert.deepEqual(sz({ madeFor: 'monarch', cells: 40, lines: 25 }), [32, 10]);
  assert.deepEqual(sz({ madeFor: 'dotpad' }), [20, 10]);
  assert.deepEqual(sz({ madeFor: 'paper-swell', cells: 40, lines: 25 }), [40, 25]);
  assert.deepEqual(sz({ madeFor: 'paper-graphics', embosser: 'index', cells: 41, lines: 26 }), [41, 26]);
});

test('a template saved by the old build opens as the right new answer', () => {
  const old = T.cleanTemplateSettings({ mode: 'bana', madeFor: 'paper', embosser: 'viewplus', cells: 40, lines: 25 });
  assert.deepEqual([old.madeFor, old.embosser, old.cells, old.lines], ['paper-graphics', 'viewplus', 40, 25]);
  assert.equal(T.cleanTemplateSettings({ madeFor: 'paper', embosser: 'braillo' }).madeFor, 'paper');
  assert.equal(T.cleanTemplateSettings({ madeFor: 'monarch' }).madeFor, 'monarch');
  assert.equal(T.cleanTemplateSettings({ madeFor: 'paper-swell' }).madeFor, 'paper-swell');
  const stored = { version: 1, active: 'u-a', list: [
    { id: 'u-a', name: 'Maths', settings: { mode: 'bana', madeFor: 'paper', embosser: 'index' }, doc: {}, producer: {}, contractions: null },
    { id: 'u-b', name: 'Novels', settings: { mode: 'ukaaf', madeFor: 'paper', embosser: 'generic' }, doc: {}, producer: {}, contractions: null },
  ], docTemplate: { name: 'From a file', settings: { mode: 'ukaaf', madeFor: 'paper', embosser: 'romeo' }, doc: null, contractions: null } };
  const inForce = S.sanitizeSettings({ mode: 'bana', madeFor: 'paper', embosser: 'index' });
  const store = T.migrateStore(stored, inForce);
  assert.equal(store.list[0].settings.madeFor, 'paper-graphics');
  assert.equal(store.list[1].settings.madeFor, 'paper');
  assert.equal(store.docTemplate.settings.madeFor, 'paper-graphics');
  assert.deepEqual(T.differences(store, { settings: inForce }), [], 'the settings in force are not "modified" against the migrated active template');
});

test('the built-in templates are text-only paper', () => {
  for (const b of T.BUILTIN_TEMPLATES) assert.equal(b.settings.madeFor, 'paper', b.id);
  assert.equal(D.graphicsTargetOf(T.BUILTIN_TEMPLATES[0].settings), null);
});

test('no second device table or capability test is left in the pages', () => {
  assert.ok(!/export function isGraphicsSupported/.test(read('web/settings.mjs')), 'isGraphicsSupported is gone');
  assert.ok(!/PAPER_EMBOSSERS\s*=/.test(read('web/settings.mjs')), 'PAPER_EMBOSSERS is gone (devices.mjs paperModels)');
  assert.ok(!/EMBOSSER_NAMES\s*=/.test(read('web/settings.mjs')), 'EMBOSSER_NAMES is gone (devices.mjs plain names)');
  assert.ok(!/tsb-target-select/.test(read('web/tactile-browser.mjs')), 'the library has no device list of its own');
  assert.ok(!/isGraphicsSupported/.test(read('web/editor/editor.mjs')), 'the Plot button is gated by the graphics switch alone');
  assert.ok(/graphicsTargetOf/.test(read('web/editor/editor.mjs')) && /opts\.graphicsTarget/.test(read('web/braille-render.mjs')), 'the editor passes the one target to the braille pane');
  assert.ok(!/opts\.embosser/.test(read('web/braille-render.mjs')), 'the braille pane no longer picks a preview from the embosser model alone');
});

test('the Settings markup has the five answers, and the model list holds every paper model (Paul, 28 Nov 2026)', () => {
  const html = read('web/settings-panes.mjs');
  const sel = html.match(/<select id="set-madeFor"[\s\S]*?<\/select>/)[0];
  assert.deepEqual([...sel.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), ANSWERS);
  // Paul, 4 Dec 2026: Braille device / language / Use contractions: the user chooses in #set-device (grouped); #set-madeFor and #set-embosser are hidden data controls that keep these values.
  // F12-7a (Paul, 10 Dec 2026): the hidden div now also holds the Braille code list and the rules line, so #set-madeFor is not its first child.
  assert.ok(/<div hidden>(?:(?!<\/div>)[\s\S])*<select id="set-madeFor"/.test(html), 'set-madeFor is hidden data');
  const dev = html.match(/<select id="set-device"[\s\S]*?<\/select>/)[0];
  assert.deepEqual([...dev.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), ['generic', 'braillo', 'custom', 'aph', 'viewplus', 'index', 'romeo', 'swell', 'monarch', 'dotpad']);
  assert.equal([...dev.matchAll(/<optgroup label="([^"]+)"/g)].map((m) => m[1]).join('|'), 'Embossers, text only|Embossers, text and graphics|Swell paper and braille displays');
  const emb = html.match(/<select id="set-embosser"[\s\S]*?<\/select>/)[0];
  assert.deepEqual([...emb.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]).sort(), [...D.paperModels()].sort());
});
