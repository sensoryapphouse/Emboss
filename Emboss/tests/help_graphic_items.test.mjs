// Cleanup batch item 6 (fable-review-11nov.md, R30): Insert > Graphic is one entry with a submenu (From the library, Draw, Graph of an equation), so the
// editor's Help must not describe "Tactile graphic from the library" as an Insert item of its own. Each of the three names appears in Help's graphics line,
// and each of them is a real item of the submenu.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../web/editor/index.html', import.meta.url), 'utf8');
const line = html.split('\n').find((l) => /<li class="fmt-graphics">/.test(l) && /Graph of an equation/.test(l)) || '';
const drawModule = fs.readFileSync(new URL('../web/tactile-draw/index.mjs', import.meta.url), 'utf8');   // the Draw item is added to the submenu by this module
const text = line.replace(/<[^>]+>/g, '').replace(/&gt;/g, '>');

test('Help describes Graphic as one Insert entry with its three choices', () => {
  assert.ok(line, 'the graphics line of Help is there');
  assert.doesNotMatch(text, /Tactile graphic from the library/);
  assert.match(text, /Insert menu, Graphic/);
  for (const name of ['From the library', 'Draw', 'Graph of an equation']) {
    assert.ok(text.includes(name), `Help names "${name}"`);
    assert.ok(html.includes(`>${name}</span>`) || (name === 'Draw' && />Draw</.test(drawModule)), `"${name}" is an item of the Graphic submenu`);
  }
});
