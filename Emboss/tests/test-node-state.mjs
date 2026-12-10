// F12-11 step 2 (Paul, 10 Dec 2026): the paragraph / heading / list / list-item / quote metadata the editor keeps on Lexical's own nodes
// (BANA style, page turn, note id, poem / div / blockquote runs, list marker, level, page, the per-node `fmt` ...) lives in Lexical's
// NodeState (createState / $getState / $setState), not in private `__fields` patched onto the classes, and the private `editor._nodes`
// map is no longer used. What must stay true, checked here in the real editor:
//   1. the metadata is in each node's NodeState and not in `__banaStyle`-style fields (the "structural" checks);
//   2. a save, reopen and save gives the same XML (the metadata survived load -> editor -> save);
//   3. undo and redo of an edit and of a style change keep every node's metadata;
//   4. a copy and paste of metadata-bearing blocks keeps their metadata on the pasted blocks;
//   5. exportJSON / importJSON (the flat keys the editor has always used) round-trips every field, and an OLD JSON, with only the flat keys, loads.
// Runs in Chrome and WebKit (EMBOSS_ENGINE=chrome|webkit for one). Usage: node Emboss/scripts/serve.mjs 8651 &   then   node Emboss/tests/test-node-state.mjs [port]
// run-all-tests.mjs lists this as "browser (not run)" (it imports 'playwright').
import { launchBrowser, ENGINE, ENGINE_SET, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<dtbook version="2005-3" xmlns="http://www.daisy.org/z3986/2005/dtbook/">
  <book>
    <bodymatter>
      <level1>
        <h1>Chapter heading</h1>
        <p>An ordinary paragraph with a note.<noteref idref="n1">1</noteref></p>
        <poem><linegroup><line>First line here</line><line>Second line here</line></linegroup></poem>
        <linegroup><line>A bare linegroup line one</line><line>A bare linegroup line two</line></linegroup>
        <div class="special"><p>Inside a classed div.</p></div>
        <prodnote render="required">Required note text.</prodnote>
        <blockquote>
          <line>To the KING OF FRANCE</line>
          <p>THE Protection with which your Majesty honours distinguished Talents.</p>
        </blockquote>
        <list type="ol" enum="a" start="3"><li>Alpha item</li><li>Beta item<list type="ul"><li>Nested bullet</li></list></li></list>
        <list type="pl">
          <li class="toc-entry">Chapter One</li><li class="toc-page"><a href="#p2">2</a></li>
        </list>
        <pagenum id="p2" page="normal">2</pagenum>
        <note id="n1"><p>The footnote text.</p></note>
      </level1>
    </bodymatter>
  </book>
</dtbook>`;

// In the page: one signature per node of the kinds the patches cover (everything its getters return), keyed by type and text.
const SIGNATURE = () => {
  const state = window.editor.getEditorState();
  const out = [];
  state.read(() => {
    for (const node of state._nodeMap.values()) {
      const t = node.getType();
      if (!['paragraph', 'heading', 'list', 'listitem', 'quote'].includes(t)) continue;
      const g = {};
      for (const name of ['getBanaStyle', 'getPageTurn', 'getBlocked', 'getNote', 'getRender', 'getTabletn', 'getFromPoem', 'getPoemId', 'getPoemRole', 'getPlayVerse',
        'getDivClass', 'getDivId', 'getBareLinegroup', 'getBareLinegroupId', 'getFromLineTag', 'getFromBlockquoteLines', 'getBlockquoteId', 'getBlockquoteClass', 'getNoteGroup',
        'getListKind', 'getPage', 'getPageHref', 'getMarker', 'getBulletPrefix', 'getLevel', 'getIsTitle', 'getFmt']) {
        if (typeof node[name] === 'function') { const v = node[name](); if (v !== null && v !== false && v !== 0 && v !== undefined) g[name] = v; }
      }
      out.push({ type: t, text: node.getTextContent().slice(0, 80), g });
    }
  });
  out.sort((a, b) => (a.type + a.text + JSON.stringify(a.g)).localeCompare(b.type + b.text + JSON.stringify(b.g)));
  return out;
};

for (const key of (ENGINE_SET ? [ENGINE] : ['chrome', 'webkit'])) {
  const engine = LABELS[key];
  const browser = await launchBrowser({}, key);
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', transcriberTools: true })); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  const sig = () => page.evaluate(SIGNATURE);
  try {
    await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.importFile === 'function' && typeof window.exportCurrentDocumentXml === 'function', null, { timeout: 60000 });
    await page.waitForFunction(() => typeof window.lastBrf === 'string' && window.lastBrf.length > 0, null, { timeout: 60000 });
    const load = async (xml, name = 'ns.xml') => { await page.evaluate(async ({ xml, name }) => { window.markDocumentClean(); await window.importFile(new File([xml], name, { type: 'text/xml' })); }, { xml, name }); await page.waitForTimeout(1500); };
    await load(SAMPLE_XML);

    // ---- 1. structural: the metadata is in NodeState, and the private patched fields and editor._nodes are gone
    const s0 = await sig();
    const withStyle = s0.filter((n) => n.g.getBanaStyle).length;
    ok(`${engine}: the sample loads with styled blocks, a poem, a note, list levels`, withStyle >= 5 && s0.some((n) => n.g.getFromPoem) && s0.some((n) => n.g.getNote) && s0.some((n) => n.g.getLevel >= 1), s0.slice(0, 6));
    const struct = await page.evaluate(() => {
      const state = window.editor.getEditorState();
      const old = ['__banaStyle', '__pageTurn', '__blocked', '__note', '__render', '__tabletn', '__fromPoem', '__poemId', '__poemRole', '__playVerse', '__divClass', '__divId', '__bareLinegroup',
        '__bareLinegroupId', '__fromLineTag', '__fromBlockquoteLines', '__blockquoteId', '__blockquoteClass', '__noteGroup', '__listKind', '__page', '__pageHref', '__marker', '__bulletPrefix', '__level', '__isTitle', '__fmt'];
      let withMeta = 0, inState = 0; const oldFields = [];
      for (const node of state._nodeMap.values()) {
        if (!['paragraph', 'heading', 'list', 'listitem', 'quote'].includes(node.getType())) continue;
        for (const f of old) if (Object.prototype.hasOwnProperty.call(node, f)) oldFields.push(node.getType() + '.' + f);
        const st = node.__state ? node.__state.toJSON() : null;
        let has = false;
        state.read(() => { has = !!(node.getBanaStyle && node.getBanaStyle()) || !!(node.getFromPoem && node.getFromPoem()) || !!(node.getNote && node.getNote()); });
        if (has) { withMeta++; if (st && st.$ && Object.keys(st.$).length) inState++; }
      }
      return { withMeta, inState, oldFields: [...new Set(oldFields)] };
    });
    ok(`${engine}: every block that carries metadata keeps it in its NodeState`, struct.withMeta > 3 && struct.inState === struct.withMeta, struct);
    ok(`${engine}: no block has a private __banaStyle / __fmt / ... field any more`, struct.oldFields.length === 0, struct.oldFields);
    const src = await page.evaluate(async () => (await fetch('/web/editor/editor.mjs')).text());
    ok(`${engine}: editor.mjs does not use the private editor._nodes`, !/editor\._nodes\b/.test(src));

    // ---- 2. save, reopen, save
    const xml1 = await page.evaluate(() => window.exportCurrentDocumentXml());
    await load(xml1, 'reopen.xml');
    const xml2 = await page.evaluate(() => window.exportCurrentDocumentXml());
    const norm = (x) => x.replace(/emboss-\d{9,}/g, 'emboss-TS').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, 'DATE');
    ok(`${engine}: save, reopen, save gives the same XML`, norm(xml1) === norm(xml2));
    ok(`${engine}: …and the poem, the classed div, the blockquote and the note are still in it`, xml2.includes('<poem>') && xml2.includes('<div class="special">') && xml2.includes('<blockquote>') && /<note id="n1"/.test(xml2), xml2.slice(0, 200));

    // ---- 3. undo / redo of an edit and of a style change
    await load(SAMPLE_XML);
    const before = await sig();
    await page.click('#editor p:has-text("An ordinary paragraph")');
    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    await page.waitForTimeout(400);
    await page.evaluate(() => {   // a style change on an existing node (the style menu does this), in the same history
      const ed = window.editor;
      ed.update(() => { for (const node of ed.getEditorState()._nodeMap.values()) if (node.getType() === 'listitem' && node.getTextContent().startsWith('Alpha')) node.setBanaStyle('toc'); });
    });
    await page.waitForTimeout(400);
    const changed = await sig();
    ok(`${engine}: the typed text and the style change are in the document`, changed.some((n) => n.text.includes('typed')) && changed.some((n) => n.text.startsWith('Alpha') && n.g.getBanaStyle === 'toc'));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await page.waitForTimeout(500);
    const undone = await sig();
    ok(`${engine}: undo puts every block's metadata back exactly`, JSON.stringify(undone) === JSON.stringify(before), { undone: undone.filter((n, i) => JSON.stringify(n) !== JSON.stringify(before[i])).slice(0, 3) });
    for (let i = 0; i < 3; i++) await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z');
    await page.waitForTimeout(500);
    const redone = await sig();
    ok(`${engine}: redo puts the changed metadata back`, JSON.stringify(redone) === JSON.stringify(changed), { redone: redone.filter((n, i) => JSON.stringify(n) !== JSON.stringify(changed[i])).slice(0, 3) });

    // ---- 4. copy and paste of metadata-bearing blocks
    await load(SAMPLE_XML);
    const pasted = await page.evaluate(async () => {
      const ed = window.editor, el = document.getElementById('editor');
      const reads = (fn) => ed.getEditorState().read(fn);
      // select from the start of "First line here" to the end of "A bare linegroup line one": three blocks, of which the middle one ("Second line here")
      // comes out of a paste as a block of its own (the first and last merge into the paragraph the caret is in)
      ed.update(() => {
        const find = (re) => [...ed.getEditorState()._nodeMap.values()].find((n) => n.getType() === 'paragraph' && re.test(n.getTextContent()));
        const first = find(/^First line here/), last = find(/^A bare linegroup line one/);
        const a = first.getFirstChild(), b = last.getLastChild();
        const sel = first.select(0, 0);
        sel.anchor.set(a.getKey(), 0, 'text'); sel.focus.set(b.getKey(), b.getTextContentSize(), 'text');
      });
      el.focus();
      const dt = new DataTransfer();
      const copyEv = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true });
      if (!copyEv.clipboardData || !copyEv.clipboardData.types.length) Object.defineProperty(copyEv, 'clipboardData', { value: dt });
      el.dispatchEvent(copyEv);
      const types = [...dt.types];
      // caret in the middle of "Inside a classed div.", then paste
      ed.update(() => {
        const p = [...ed.getEditorState()._nodeMap.values()].find((n) => n.getType() === 'paragraph' && /Inside a classed div/.test(n.getTextContent()));
        p.select(6, 6);
      });
      const pasteEv = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      if (!pasteEv.clipboardData || !pasteEv.clipboardData.types.length) Object.defineProperty(pasteEv, 'clipboardData', { value: dt });
      el.dispatchEvent(pasteEv);
      return { types };
    });
    await page.waitForTimeout(800);
    const afterPaste = await sig();
    const lines = afterPaste.filter((n) => /^Second line here/.test(n.text));
    ok(`${engine}: copy and paste made a second copy of the middle poem line`, lines.length === 2, { types: pasted.types, lines });
    ok(`${engine}: …the pasted line keeps its poem metadata and style, exactly as the original`, lines.length === 2 && !!lines[0].g.getFromPoem && JSON.stringify(lines[0].g) === JSON.stringify(lines[1].g), lines);

    // ---- 5. JSON round trip, and an old (flat-keys-only) JSON
    const json = await page.evaluate(() => {
      const ed = window.editor;
      const out = {};
      ed.getEditorState().read(() => {
        for (const node of ed.getEditorState()._nodeMap.values()) {
          const t = node.getType();
          if (!['paragraph', 'listitem', 'list', 'heading'].includes(t)) continue;
          const j = node.exportJSON();
          if (j.$) out.hasDollar = true;
          if (t === 'paragraph' && node.getFromPoem()) out.poem = j;
          if (t === 'listitem' && node.getLevel() >= 1) out.item = j;
          if (t === 'list' && node.getBanaStyle()) out.list = j;
        }
      });
      return out;
    });
    ok(`${engine}: exportJSON keeps the flat keys (fromPoem, banaStyle, level) and adds no "$" block`, json.poem && json.poem.fromPoem === true && json.poem.banaStyle && json.item && json.item.level >= 1 && !json.hasDollar, json);
    const old = await page.evaluate(() => {
      const ed = window.editor;
      let r = null;
      ed.update(() => {
        const para = { type: 'paragraph', version: 1, children: [], direction: null, format: '', indent: 0, textFormat: 0, textStyle: '', banaStyle: 'footnote', note: { id: 'z9', kind: 'footnote' }, poemId: 4, poemRole: 'title', divClass: 'k', divId: 2, blockquoteId: 7, fromBlockquoteLines: true, blockquoteClass: 'letter' };
        const klass = [...ed.getEditorState()._nodeMap.values()].find((n) => n.getType() === 'paragraph').constructor;
        const node = klass.importJSON(para);
        r = { style: node.getBanaStyle(), note: node.getNote(), poemId: node.getPoemId(), poemRole: node.getPoemRole(), divClass: node.getDivClass(), divId: node.getDivId(), bq: node.getBlockquoteId(), bql: node.getFromBlockquoteLines(), bqc: node.getBlockquoteClass() };
      });
      return r;
    });
    ok(`${engine}: an old JSON with only the flat keys loads with every field`, old && old.style === 'footnote' && old.note && old.note.id === 'z9' && old.poemId === 4 && old.poemRole === 'title' && old.divClass === 'k' && old.divId === 2 && old.bq === 7 && old.bql === true && old.bqc === 'letter', old);
    ok(`${engine}: no uncaught page error`, errors.length === 0, errors);
  } finally {
    await browser.close();
  }
}
console.log(`\n=== NodeState metadata [${ENGINE_SET ? LABELS[ENGINE] : 'Chrome + WebKit'}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
