// The Lexical document -> Emboss block model conversion, moved out of editor.mjs unchanged (R33 step 14, docs/editor-split-plan.md section 18; Paul's
// decision D-R7, 28 Nov 2026). This is what every render, save, autosave, export and the hand-over to Quick Mode read the document through: it walks the
// editor's top-level nodes into the block model (paragraphs, headings, lists, tables, boxes, pictures, graphics, poems, notes, six-key runs ...) that
// format/document.mjs brailles and input/nimas-export.mjs saves. In order of the code:
//   - the run marks a text node carries in its Lexical style (ignore-font, hyperlink, transcriber typeform, language, script) and convertLatexCached;
//   - svgToDataUri, glossaryItem, markNoteParts, mergeListItemBlocks (a table inside a list item, put back as one list for the save) and the control-
//     character clean-up (withoutControlChars, dropControlChars);
//   - inside createBuildModel(): nodeToRuns, paraBlock, imageBlock, nodeToBlocks and buildModel itself.
// What needs nothing from editor.mjs is a top-level export (editor.mjs still uses convertLatexCached, IGNORE_FONT_STYLE, HYPERLINK_STYLE,
// transcriberTfStyle, langStyle, TF_SCRIPT, SCRIPT_STYLE, hasScript, TYPED_BRAILLE_TEXT_RE and mergeListItemBlocks). The rest needs the Lexical node classes,
// which stay in editor.mjs until they move last, and the paragraph-format helpers, so editor.mjs calls createBuildModel() where the code stood and hands it:
//   $isMathNode, $isLineNumberNode, $isNoteRefNode, $isBrlNode, $isImgNoteNode, $isLinkNode, $isCiteNode, $isLineBreakNode, $isSixKeyNode, $isBreakNode,
//   $isPrintPageNode, $isTnPageNode, $isSymPageNode, $isTitlePageNode, $isSidebarNode, $isTableNode, $isImageNode, $isGraphicNode,
//   $symNodeEntries, $titlePageSegments                    the node-class tests and two node readers (consts and functions made before the call)
//   UNEDITABLE_MATH_LATEX, NO_MARKER                       two constants made before the call
//   scriptMarked, flushPendingDocTitle                     hoisted function declarations in editor.mjs (the Title field's pending-title flush stays there, with its timer)
//   fmtOf, fmtToBlock, FMT_PARA_KEYS, FMT_CODE_KEYS, FMT_PAGENUM_KEYS, FMT_PBB_KEYS, FMT_TABLE_KEYS, FMT_HEADING_KEYS, FMT_ITEM_KEYS, FMT_LIST_KEYS,
//   listItemsForPlan, listGroups, planListMarkers, isItemContLi   the paragraph / list format helpers, shared with the loader, made before the call
//   pendingAltDrafts                                       the picture-description drafts Map from createDirtyTracking (a Map: a constant)
// Imported by the module itself: the maths-repair helpers, the six-key text helpers, the graphic-option and bullet helpers, the Lexical helpers
// ($getRoot, $isHeadingNode, $isListNode, DecoratorNode, ParagraphNode), liblouis' TYPEFORM, and `settings` and `loadedDocInfo` from editor-state.mjs (read
// live, never assigned here). It never imports editor.mjs. It returns { buildModel }; editor.mjs's own `buildModel` is that function.
import * as louis from '/engine/louis-browser.mjs';
import { htmlNamedCharsToText, repairMathLiveScripts, prepareLatexForMathLive, texToPresentationMathML } from '/input/omml.mjs';
import { normalizePrint, sixkeyForText } from '/input/sixkey-runs.mjs';
import { commentIdsOfStyle, rangesThroughCollapse } from '/format/comment-marks.mjs';   // X7: proofreader comments
import { applyGraphicOptions, markGraphicOptions } from '/format/tactile-svg.mjs';
import { isBulletMarker } from '/input/nimas-export.mjs';
import { $getRoot, $isHeadingNode, $isListNode, DecoratorNode, ParagraphNode } from '/web/editor/vendor-lexical.mjs';
import { settings, loadedDocInfo } from '/web/editor/editor-state.mjs';

const TF = louis.TYPEFORM;   // single source of truth (italic=1, underline=2, bold=4)

// Walk a paragraph / list-item's children into runs: text runs carry their liblouis
// emphasis bits (tf = bold/italic/underline), MathNodes become inline-maths runs.
const latexToMathMlCache = new Map();
export function convertLatexCached(latex) {
  if (!latex) return '';
  if (latexToMathMlCache.has(latex)) return latexToMathMlCache.get(latex);
  if (globalThis.MathLive?.convertLatexToMathMl) {
    try {
      // MathLive writes some symbols as HTML named characters (&ne;, &alpha;): the characters themselves, which a saved file can hold (A89);
      // and f'(x), f^2(x) with its function-application mark inside the script (three children in a <msup>), repaired so a saved file holds
      // valid MathML (11 Nov 2026; the braille is repaired anyway, engine/maths-core.mjs)
      // R12: prepareLatexForMathLive rewrites the few commands MathLive converts wrongly (\dots, \overrightarrow); the field keeps the original
      const mathml = repairMathLiveScripts(htmlNamedCharsToText(globalThis.MathLive.convertLatexToMathMl(prepareLatexForMathLive(latex))));
      latexToMathMlCache.set(latex, mathml);
      return mathml;
    } catch (e) {
      console.warn('equation skipped (could not convert):', e);
      return '';
    }
  }
  return '';
}

// Ignore-font run mark (batch A, F-145 …): a text node carries it as a CSS custom property in its Lexical `style`, which
// Lexical already copies on clone, keeps in the JSON of undo history / editor-state snapshots, and never merges across
// (adjacent text nodes join only when format AND style match), so editing the text beside it cannot swallow or spread it.
export const IGNORE_FONT_STYLE = '--bana-ignore-font: 1;';
const hasIgnoreFont = (n) => typeof n.getStyle === 'function' && /--bana-ignore-font\s*:\s*1/.test(n.getStyle() || '');
// F-233 / BANA 6.12.3b(3): a hyperlinked run's braille indicator, carried the same way (its own CSS custom property,
// independent of --bana-ignore-font so a run can carry either, both or neither without one overwriting the other).
export const HYPERLINK_STYLE = '--bana-hyperlink: 1;';
const hasHyperlink = (n) => typeof n.getStyle === 'function' && /--bana-hyperlink\s*:\s*1/.test(n.getStyle() || '');
// UEB 9.5.1 transcriber-defined typeform. 'strike' IS the editor's own strikethrough control
// (Lexical's built-in 'strikethrough' text format — the btnStrike toolbar button / Ctrl+Shift+X,
// the SECOND transcriber-defined typeform in format/document.mjs's segTf, kept off the first
// slot on purpose: that one is the hyperlink indicator, F-233). The bai-trans1..bai-trans5 import numbers
// (the `<bai-transN>` elements some braille editors write;  (parse.mjs A24) have no editor control (they only ever arrive already
// on a segment from that import) but must still round-trip a save, so — like ignoreFont/
// hyperlink above — they ride a CSS custom property in the node's own Lexical style,
// independent of the format bitmask.
const TRANSCRIBER_TF_STYLE_RE = /--bana-ttf\s*:\s*([a-z0-9-]+)/;
export const transcriberTfOf = (n) => { const m = typeof n.getStyle === 'function' && TRANSCRIBER_TF_STYLE_RE.exec(n.getStyle() || ''); return m ? m[1] : null; };
export const transcriberTfStyle = (ttf) => (ttf ? `--bana-ttf: ${ttf};` : '');
// A foreign-language run (seg.lang, a BCP-47 primary subtag — input/lang.mjs) rides the same channel, its own custom
// property, so it survives typing, undo and save. No control sets it yet; it arrives from an imported document.
const LANG_STYLE_RE = /--bana-lang\s*:\s*([a-z]{2,3})\b/;
const langOfNode = (n) => { const m = typeof n.getStyle === 'function' && LANG_STYLE_RE.exec(n.getStyle() || ''); return m ? m[1] : null; };
export const langStyle = (lang) => (typeof lang === 'string' && /^[a-z]{2,3}$/.test(lang) ? `--bana-lang: ${lang};` : '');

// K5 / UEB §9 (rueb-2024.txt §9.1.2's "script does not need a transcriber-defined typeform"):
// Lexical ships a fixed format bitmask (bold/italic/underline/strikethrough/code/highlight/
// sub/superscript) with no 'script' slot to add to, so — like ignoreFont/hyperlink above — a
// script run rides its own CSS custom property on the node's Lexical `style`, independent of
// the format bitmask. UNLIKE ignoreFont/hyperlink (separate boolean segment fields), script
// folds into the numeric `tf` bitmask itself (TF_SCRIPT) once read off the node, because that
// is what format/document.mjs's segTf/groupSegments/stripEmphasis already read for italic/
// underline/bold — treating it the same way means every rule that inspects `seg.tf` (heading
// emphasis-drop, list emphasis-strip, the "all one typeform" checks, forceBold, …) works for
// script with no separate code path. TF_SCRIPT is liblouis's own `emphclass script` bit (8), named
// by TYPEFORM in Emboss/engine/louis-browser.mjs — the copy this editor loads as /engine/louis-browser.mjs
// (the dev server and dist both serve Emboss/engine/, not the repo-root engine/) — and matching
// format/cell-markup.mjs's TF_SCRIPT (confirmed against the compiled en-ueb-g1.ctb; see
// Emboss/engine/louis.mjs's TYPEFORM comment).
export const TF_SCRIPT = TF.script;
export const SCRIPT_STYLE = '--bana-script: 1;';
export const hasScript = (n) => typeof n.getStyle === 'function' && /--bana-script\s*:\s*1/.test(n.getStyle() || '');

export const TYPED_BRAILLE_TEXT_RE = /^[⠀-⣿ \n]*[⠁-⣿][⠀-⣿ \n]*$/;   // as format/document.mjs's TYPED_BRAILLE_RE

// SVG markup → `data:image/svg+xml;base64,…` (UTF-8 safe: braille cells / non-ASCII labels).
function svgToDataUri(svg) {
  if (!svg) return '';
  try {
    let b64;
    if (typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(String(svg));
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      b64 = btoa(bin);
    } else {
      b64 = btoa(unescape(encodeURIComponent(String(svg))));
    }
    return 'data:image/svg+xml;base64,' + b64;
  } catch { return ''; }
}

// A glossary entry is shown as "term — definition" (the parser's form): split it back so the
// save writes <dt>/<dd> again (A26). Returns null when the entry has no separator.
const GLOSSARY_SEP = ' — ';
function glossaryItem(runs) {
  const i = runs.findIndex((r) => r.type === 'text' && r.text.includes(GLOSSARY_SEP));
  if (i < 0) return null;
  const at = runs[i].text.indexOf(GLOSSARY_SEP);
  const before = runs[i].text.slice(0, at), after = runs[i].text.slice(at + GLOSSARY_SEP.length);
  const termSegs = [...runs.slice(0, i), ...(before ? [{ ...runs[i], text: before }] : [])];
  const defSegs = [...(after ? [{ ...runs[i], text: after }] : []), ...runs.slice(i + 1)];
  const plain = (segs) => segs.map((g) => (g.type === 'math' ? (g.latex || '') : (g.text || ''))).join('').replace(/\s+/g, ' ').trim();
  const rich = (segs) => segs.some((g) => g.tf || g.uncontracted || g.type !== 'text' || g.text.includes('\n'));
  const term = plain(termSegs), def = plain(defSegs);
  const item = { term, def, text: `${term}${GLOSSARY_SEP}${def}` };
  if (rich(termSegs) || rich(defSegs)) {
    const norm = (segs) => segs.map((g) => (g.type === 'text' && !g.tf ? (({ tf, ...rest }) => rest)(g) : g));
    item.termSegments = norm(termSegs);
    item.defSegments = norm(defSegs);
    item.segments = [...item.termSegments, { type: 'text', text: GLOSSARY_SEP }, ...item.defSegments];
  }
  return item;
}

// F-164: tell the formatter where a multi-paragraph note (a run of note blocks sharing a
// noteGroup) begins and ends, so @.< opens only the first and @.> closes only the last
// (formatTranscriberNote reads block.tnPart). Blocks/keys stay one-per-editor-paragraph.
function markNoteParts(blocks) {
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b) continue;
    if (Array.isArray(b.blocks)) markNoteParts(b.blocks);
    // #57c: a footnote (or endnote) of several paragraphs is one footnote paragraph per paragraph, all with the note's id; a footnote
    // paragraph straight after one of the same id and kind is a further paragraph of that note (formatFootnote lays it out at 5-3,
    // noteLayout keeps it with the note, nimas-export's mergeNoteGroups folds it back into the note's <p> list).
    if (b.type === 'footnote' && b.id != null && b.id !== '') {
      const p = blocks[i - 1];
      if (p && p.type === 'footnote' && p.id === b.id && (p.kind || null) === (b.kind || null)) b.noteCont = true;
      continue;
    }
    if (b.type !== 'note' || b.noteGroup == null) continue;
    const same = (x) => x && x.type === 'note' && x.noteGroup === b.noteGroup;
    const prev = same(blocks[i - 1]), next = same(blocks[i + 1]);
    if (prev && next) b.tnPart = 'mid'; else if (next) b.tnPart = 'first'; else if (prev) b.tnPart = 'last';
  }
}

// Save: a table (or other block) inside a list item is shown in the editor as the list, the block (fmt.inItem) and the
// list going on (fmt.listResume) -- a Lexical list item cannot hold a table. The saved model has them as they were: one
// list whose item carries the block in item.blocks (document.mjs formatItemBlocks / nimas-export itemBlocksXml). The live
// braille keeps the three blocks, which format the same way (the table at cell 1 between blank lines, BANA 11.2.5).
export function mergeListItemBlocks(model) {
  if (!model || !Array.isArray(model.blocks) || !model.blocks.some((b) => b && (b._inItem || b._listResume))) return model;
  const out = [];
  let open = null;
  let afterInItem = false;   // a list goes on only straight after a block inside an item: a stale mark (the block above it since
                             // deleted or changed) would join two lists the braille shows apart (A89, random-action testing)
  const lastItem = () => open.items[open.items.length - 1];
  for (const b of model.blocks) {
    if (b && b._inItem && open && open.items.length) { const { _key, ...rest } = b; (lastItem().blocks ||= []).push(rest); afterInItem = true; continue; }
    const resumes = afterInItem;
    afterInItem = false;
    if (b && b.type === 'list' && b._listResume && resumes && open && open.items.length) {
      for (const it of b.items || []) {
        if (it && it._itemCont) (lastItem().blocks ||= []).push(it.segments ? { type: 'para', segments: it.segments } : { type: 'para', text: it.text });
        else open.items.push(it);
      }
      continue;
    }
    open = b && b.type === 'list' ? { ...b, items: (b.items || []).map((it) => (it && typeof it === 'object' ? { ...it } : it)) } : null;
    out.push(open || b);
  }
  return { ...model, blocks: out, keys: undefined };
}

// Invisible control characters (codes 0-8, 11, 12, 14-31, from a paste) are left out of the document the editor brailles, as a
// save leaves them out (a file cannot hold them; nimas-export.mjs stripXmlIllegalChars): in a table cell they made the column
// wider until the document was saved and reopened (A89, random-action testing). Copy on write: a block or a table's rows can be
// the editor's own data, which is never changed here — only what holds such a character is copied (with its hidden fields).
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F]/;
function withoutControlChars(x, depth = 0) {
  if (typeof x === 'string') return CONTROL_CHARS_RE.test(x) ? x.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '') : x;
  if (!x || typeof x !== 'object' || depth > 60) return x;
  let copy = null;
  for (const k of Object.keys(x)) {
    const v = withoutControlChars(x[k], depth + 1);
    if (v !== x[k]) { copy ||= Object.defineProperties(Array.isArray(x) ? [] : {}, Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(x)).map(([n, d]) => [n, 'value' in d && n !== 'length' ? { ...d, writable: true, configurable: true } : d]))); copy[k] = v; }
  }
  return copy || x;
}
function dropControlChars(blocks) { for (let i = 0; i < blocks.length; i++) blocks[i] = withoutControlChars(blocks[i]); }

export function createBuildModel({
  $isMathNode, $isLineNumberNode, $isNoteRefNode, $isBrlNode, $isImgNoteNode, $isLinkNode, $isCiteNode, $isLineBreakNode, $isSixKeyNode, $isBreakNode,
  $isPrintPageNode, $isTnPageNode, $isSymPageNode, $isTitlePageNode, $isSidebarNode, $isTableNode, $isImageNode, $isGraphicNode,
  $symNodeEntries, $titlePageSegments, UNEDITABLE_MATH_LATEX, NO_MARKER, scriptMarked, flushPendingDocTitle,
  fmtOf, fmtToBlock, FMT_PARA_KEYS, FMT_CODE_KEYS, FMT_PAGENUM_KEYS, FMT_PBB_KEYS, FMT_TABLE_KEYS, FMT_HEADING_KEYS, FMT_ITEM_KEYS, FMT_LIST_KEYS,
  listItemsForPlan, listGroups, planListMarkers, isItemContLi, pendingAltDrafts,
  getComments = null,   // X7: () => the document's proofreader comments ([{ id, text, author, date, done }], web/editor/comments.mjs)
}) {
  // Used for BOTH paragraphs and list items so emphasis + inline maths survive in lists
  // too (previously list items were flattened to plain text, dropping both).
  function nodeToRuns(node, opts = {}) {
    const runs = [];
    let hasEmph = false, hasMath = false;
    // X7 (Paul, 5 Dec 2026): proofreader comments ride each run's style (--emboss-comment, format/comment-marks.mjs). They never change the
    // runs (so never the braille): only where each starts and ends is noted, as offsets in the runs' text (commentRanges).
    const commentRanges = [];
    const openComments = new Map();
    const runsTextLength = () => runs.reduce((n, r) => n + (typeof r.text === 'string' ? r.text.length : 0), 0);
    const syncComments = (ids) => {
      if (!ids.length && !openComments.size) return;
      const at = runsTextLength();
      for (const [id, start] of openComments) if (!ids.includes(id)) { if (at > start) commentRanges.push({ id, start, end: at }); openComments.delete(id); }
      for (const id of ids) if (!openComments.has(id)) openComments.set(id, at);
    };
    for (const child of node.getChildren()) {
      syncComments(typeof child.getStyle === 'function' ? commentIdsOfStyle(child.getStyle()) : []);
      if ($isMathNode(child)) {
        const latex = (child.getLatex() || '').trim();
        const source = child.getSourceMathml();
        if (source) {
          // Unedited equation from the loaded document: keep its MathML exactly.
          const run = { type: 'math', mathml: source };
          if (latex && latex !== UNEDITABLE_MATH_LATEX) run.latex = latex;
          runs.push(run);
          hasMath = true;
        } else if (latex) {
          const mathml = convertLatexCached(latex);
          // If LaTeX → MathML fails (MathLive gives nothing, e.g. \ce{..}, or throws), keep the equation as LaTeX (braille uses latexToBrf via
          // Temml, the exporter writes it with a TeX annotation) when Temml can convert it; when it cannot either, make it an <merror>
          // equation with its LaTeX, so the braille has the transcriber's note "Equation could not be read" and the transcriber gets a
          // warning (R12; the equation used to vanish with no word)
          runs.push(mathml ? { type: 'math', mathml, latex }
            : texToPresentationMathML(latex) ? { type: 'math', latex }
            : { type: 'math', mathml: `<math><merror><mtext>${latex.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</mtext></merror></math>`, latex });
          hasMath = true;
        }
        continue;
      }
      if ($isLineNumberNode(child)) {
        const num = child.getTextContent().trim();
        if (num) { runs.push({ type: 'linenum', text: num }); hasEmph = true; }   // keep segments so the number survives
        continue;
      }
      if ($isNoteRefNode(child)) {
        const mark = child.getTextContent().trim();
        if (mark) {
          const run = { type: 'noteref', text: mark };
          if (child.getIdref()) run.idref = child.getIdref();
          if (child.isAnnoref()) run.annoref = true;
          runs.push(run);
          hasEmph = true;                                  // keep segments so the reference survives
        }
        continue;
      }
      if ($isBrlNode(child)) {
        runs.push({ type: 'brl', brl: child.getBrl(), text: child.getTextContent().replace(/\u200B/g, '') });
        hasEmph = true;                                    // keep segments so the literal cells survive
        continue;
      }
      if ($isImgNoteNode(child)) {
        const desc = child.getTextContent().trim();
        if (desc) {
          const run = { type: 'imgnote', text: desc };
          if (child.getSrc()) run.src = child.getSrc();
          const ex = child.getExtra();
          if (ex) Object.assign(run, ex);
          runs.push(run);
          hasEmph = true;                                  // keep segments so the embedded note survives (F-229)
        }
        continue;
      }
      if ($isLinkNode(child)) {
        // A19/A21 Stage 3: reconstruct the `.href`-tagged plain-text segment parse.mjs's
        // walkInline produces (nimas-export's serializeInlineSegments re-wraps a contiguous
        // run sharing the same href in one <a href="…">) — kept as its own run, not merged
        // with a neighbour, so the href boundary is never blurred.
        const linkText = child.getTextContent();
        if (linkText) {
          let tf = 0, unc = false, ttf = null;
          if (typeof child.hasFormat === 'function') {
            if (child.hasFormat('bold')) tf |= TF.bold;
            if (child.hasFormat('italic')) tf |= TF.italic;
            if (child.hasFormat('underline')) tf |= TF.underline;
            unc = child.hasFormat('code');
            ttf = child.hasFormat('strikethrough') ? 'strike' : transcriberTfOf(child);
          }
          if (hasScript(child)) tf |= TF_SCRIPT;   // K5
          const run = { type: 'text', text: scriptMarked(child, linkText.replace(/\s+/g, ' ')), href: child.getHref() || undefined };
          if (tf) run.tf = tf;
          if (unc) run.uncontracted = true;
          if (ttf) run.transcriberTypeform = ttf;
          if (hasIgnoreFont(child)) run.ignoreFont = true;
          if (hasHyperlink(child)) run.hyperlink = true;
          if (langOfNode(child)) run.lang = langOfNode(child);
          runs.push(run);
          hasEmph = true;                                   // keep segments so the href survives
        }
        continue;
      }
      if ($isCiteNode(child)) {
        // A19/A21 Stage 4: same shape as the link case above.
        const citeText = child.getTextContent();
        if (citeText) {
          let tf = 0, unc = false, ttf = null;
          if (typeof child.hasFormat === 'function') {
            if (child.hasFormat('bold')) tf |= TF.bold;
            if (child.hasFormat('italic')) tf |= TF.italic;
            if (child.hasFormat('underline')) tf |= TF.underline;
            unc = child.hasFormat('code');
            ttf = child.hasFormat('strikethrough') ? 'strike' : transcriberTfOf(child);
          }
          if (hasScript(child)) tf |= TF_SCRIPT;   // K5
          const run = { type: 'text', text: scriptMarked(child, citeText.replace(/\s+/g, ' ')), cite: true };
          if (tf) run.tf = tf;
          if (unc) run.uncontracted = true;
          if (ttf) run.transcriberTypeform = ttf;
          if (hasIgnoreFont(child)) run.ignoreFont = true;
          if (hasHyperlink(child)) run.hyperlink = true;
          if (langOfNode(child)) run.lang = langOfNode(child);
          runs.push(run);
          hasEmph = true;                                   // keep segments so the cite marking survives
        }
        continue;
      }
      if ($isLineBreakNode(child)) {
        // A break inside emphasised text belongs to it ("EXPLAIN / THE PHENOMENON" is one bold run).
        const prev = runs[runs.length - 1];
        runs.push({ type: 'text', text: '\n', tf: prev && prev.type === 'text' ? prev.tf || 0 : 0 });
        hasEmph = true;                                    // keep segments so the break survives
        continue;
      }
      const rawText = child.getTextContent();
      if (!rawText) continue;
      const text = scriptMarked(child, rawText.replace(/\s+/g, ' '));
      if (!text) continue;
      let tf = 0;
      let unc = false;
      let ttf = null;
      if (typeof child.hasFormat === 'function') {
        if (child.hasFormat('bold')) tf |= TF.bold;
        if (child.hasFormat('italic')) tf |= TF.italic;
        if (child.hasFormat('underline')) tf |= TF.underline;
        unc = child.hasFormat('code');
        ttf = child.hasFormat('strikethrough') ? 'strike' : transcriberTfOf(child);
      }
      if (hasScript(child)) tf |= TF_SCRIPT;   // K5
      const ign = hasIgnoreFont(child);
      const hyp = hasHyperlink(child);
      const lg = langOfNode(child);                        // foreign-language run (input/lang.mjs)
      if (tf || unc || ign || hyp || ttf || lg || text !== rawText.replace(/\s+/g, ' ')) hasEmph = true;   // a sub/superscript run keeps segments too
      const last = runs[runs.length - 1];
      // X9 / W16: a six-key run is a run of its own (never merged with its neighbours, nor they with it); it carries the print it replaced. In a
      // paragraph kept as plain text (opts.sidecar: paraBlock) it does not by itself make the paragraph a segment one: paraBlock lists the runs beside the text.
      if ($isSixKeyNode(child)) {
        const pr = normalizePrint(child.getPrint());
        runs.push({ type: 'text', text, tf, ...(unc ? { uncontracted: true } : {}), ...(ttf ? { transcriberTypeform: ttf } : {}), ...(ign ? { ignoreFont: true } : {}), ...(hyp ? { hyperlink: true } : {}), ...(lg ? { lang: lg } : {}), sixkey: pr ? { print: pr } : {} });
        if (!opts.sidecar) hasEmph = true;
        continue;
      }
      // A19/A21 Stage 9: a run tagged .href (LinkNode) or .cite (CiteNode) must never absorb the
      // plain text that follows it — that text was never part of the link/citation. Before this
      // check, an ordinary TextNode right after a LinkNode/CiteNode run (same tf/uncontracted,
      // the only two fields compared here) merged straight into it, silently pulling unrelated
      // words inside the <a>/<cite> on save.
      if (last && last.type === 'text' && !last.href && !last.cite && !last.sixkey && (last.tf || 0) === tf && !!last.uncontracted === unc && !!last.ignoreFont === ign && !!last.hyperlink === hyp && (last.transcriberTypeform || null) === ttf && (last.lang || null) === lg) last.text += text;   // one run per form
      else runs.push({ type: 'text', text, tf, ...(unc ? { uncontracted: true } : {}), ...(ttf ? { transcriberTypeform: ttf } : {}), ...(ign ? { ignoreFont: true } : {}), ...(hyp ? { hyperlink: true } : {}), ...(lg ? { lang: lg } : {}) });
    }
    syncComments([]);
    commentRanges.sort((a, b) => a.start - b.start || a.end - b.end);
    return { runs, hasEmph, hasMath, commentRanges };
  }
  // X7: a block's (or list item's) comments, as offsets in its own text: its segments when they are the runs, else its text (the runs'
  // text with its spaces collapsed, as the block keeps it). Nothing is attached when the two do not match.
  function attachComments(h, rr) {
    const ranges = rr && rr.commentRanges;
    if (!h || !ranges || !ranges.length) return h;
    if (Array.isArray(h.segments)) { if (h.segments === rr.runs) h.comments = ranges; return h; }
    if (typeof h.text === 'string') {
      const all = rr.runs.map((r) => (typeof r.text === 'string' ? r.text : '')).join('');
      if (all.replace(/\s+/g, ' ').trim() === h.text) { const m = rangesThroughCollapse(all, ranges); if (m.length) h.comments = m; }
    }
    return h;
  }
  function paraBlock(node) {
    const rr = nodeToRuns(node, { sidecar: true });
    const { runs, hasEmph, hasMath } = rr;
    if (!runs.length) return null;
    const banaStyle = typeof node.getBanaStyle === 'function' ? node.getBanaStyle() : null;
    // A plain paragraph holding one equation and nothing else is displayed maths (A26): the
    // parser reads such a <p> as a math block, so save it as one (display="block").
    const solid = runs.filter((r) => r.type !== 'text' || r.text.trim());
    if ((!banaStyle || banaStyle === 'body') && solid.length === 1 && solid[0].type === 'math' && !node.getPageTurn?.()) {
      const m = { type: 'math' };
      if (solid[0].mathml) m.mathml = solid[0].mathml;
      if (solid[0].latex) m.latex = solid[0].latex;
      return m;
    }
    // Feedback 30 Sep, item 3 (Paul, 1 Oct): a paragraph of typed braille (six-key entry) keeps its spaces and line breaks as typed —
    // the formatter lays it out exactly as typed (format/document.mjs typedBrailleRuns); only trailing blanks are dropped.
    const raw = node.getTextContent();
    const typedBraille = !hasMath && !hasEmph && TYPED_BRAILLE_TEXT_RE.test(raw);
    const block = (hasMath || hasEmph) ? { type: 'para', segments: runs }
      : { type: 'para', text: typedBraille ? raw.replace(/\s+$/, '') : raw.replace(/\s+/g, ' ').trim() };
    if (!typedBraille) attachComments(block, rr);                 // X7
    if (!hasMath && !hasEmph) {                           // X9 / W16: six-key runs ride beside the text (the text, so the braille, is exactly as before)
      const ranges = [];
      let at = 0;
      for (const ch of node.getChildren()) {
        const len = ch.getTextContent().length;
        if ($isSixKeyNode(ch) && len) ranges.push({ start: at, end: at + len, print: ch.getPrint() });
        at += len;
      }
      if (ranges.length && at === raw.length) {
        const k = sixkeyForText(raw, ranges, typedBraille);
        if (k.sixkey.length && k.text === block.text) block.sixkey = k.sixkey;
      }
    }
    const turn = typeof node.getPageTurn === 'function' ? node.getPageTurn() : null;
    if (turn === 'continued' || turn === 'both') block.continued = true;
    if (turn === 'continuation' || turn === 'both') block.continuation = true;
    // F-39 — BANA §1.9.3: only meaningful on a plain body paragraph (formatPara ignores it
    // once a styled path — quote, attribution, ... — takes over the block's own margins).
    if (typeof node.getBlocked === 'function' && node.getBlocked()) block.blocked = true;
    if (banaStyle && banaStyle !== 'body') {
      block.style = banaStyle;
      if (banaStyle === 'note') {
        block.type = 'note';
        // A22 / A19-A21 Stage 7/9: keep an imported render="required" through the editor too.
        const render = typeof node.getRender === 'function' ? node.getRender() : null;
        if (render === 'required') block.render = 'required';
        // F-5: keep it a table's transcriber's note (see ParagraphNode's getTabletn).
        if (typeof node.getTabletn === 'function' && node.getTabletn()) block.kind = 'tabletn';
        // F-164: paragraph of a multi-paragraph note (see ParagraphNode's getNoteGroup).
        const ng = typeof node.getNoteGroup === 'function' ? node.getNoteGroup() : null;
        if (ng != null) block.noteGroup = ng;
      }
      else if (banaStyle === 'caption') block.type = 'caption';
      else if (banaStyle === 'footnote') {
        block.type = 'footnote';
        const note = typeof node.getNote === 'function' ? node.getNote() : null;
        if (note) { block.id = note.id; if (note.kind) block.kind = note.kind; }
      }
      else if (banaStyle === 'attribution') block.type = 'attribution';
      else if (banaStyle === 'stage' || banaStyle === 'play-stage') block.type = 'stage';
      else if (banaStyle === 'dialogue' || banaStyle === 'play-speaker' || banaStyle === 'speaker') { block.type = 'play'; block.subtype = 'prose'; }
      else if (banaStyle === 'verse' || banaStyle === 'poem' || banaStyle === 'play-verse') {
        block.type = 'play'; block.subtype = 'verse';
        // A19/A21 Stage 2/9: only a line read from a genuine <poem> sweeps back into
        // <poem>/<linegroup>/<line> on save (D5) — see nimas-export.mjs's isPoemLineBlock.
        if (typeof node.getFromPoem === 'function' && node.getFromPoem()) block.fromPoem = true;
        if (typeof node.getPlayVerse === 'function' && node.getPlayVerse()) block.playVerse = true;   // verse drama keeps its BANA 14.6.1a margins
        // M4: a verse line with neither playVerse nor a source <poem>/<line> (the Poem style given in the editor) has poetry margins; saved as bai-verse it
        // reopened as verse drama with the verse-play margins, so the save writes it as <p class="verse"> (nimas-export.mjs's verseClass).
        else if (!block.fromPoem && !(typeof node.getFromLineTag === 'function' && node.getFromLineTag())) block.plainVerse = true;
        // A42: a line read from a bare <linegroup>/<stanza> (no <poem> wrapper) must save back
        // without inventing one — see nimas-export.mjs's renderPoemRun's wrapInPoem flag.
        if (typeof node.getBareLinegroup === 'function' && node.getBareLinegroup()) {
          block.bareLinegroup = true;
          if (typeof node.getBareLinegroupId === 'function') block.bareLinegroupId = node.getBareLinegroupId();
        }
        // A35/A19-A21 Stage 9: a line read from a genuine source <line> element (not D5's bare
        // verse drama) must round-trip as <line> — see nimas-export.mjs's fromLineTag check.
        if (typeof node.getFromLineTag === 'function' && node.getFromLineTag()) block.fromLineTag = true;
      }
      else if (banaStyle === 'quote') { block.type = 'para'; block.style = 'quote'; }
    }
    // A19/A21 Stage 5/9: a generic <div class="…"> wrapper, independent of banaStyle — any
    // paragraph-shaped block can have come from inside one (see parse.mjs's walk()).
    const divClass = typeof node.getDivClass === 'function' ? node.getDivClass() : null;
    if (divClass) {
      block.divClass = divClass;
      const divId = typeof node.getDivId === 'function' ? node.getDivId() : null;
      if (divId != null) block.divId = divId;
    }
    // A35/A40/A19-A21 Stage 9: a run of blocks from one source <blockquote> that needed the run
    // mechanism (see ParagraphNode's own fromBlockquoteLines/blockquoteId/blockquoteClass note) —
    // independent of banaStyle, same shape as divClass above (a quote paragraph inside the run
    // carries this too, so nimas-export.mjs's renderBlockquoteRun can rebuild one <blockquote>
    // around them all instead of each paragraph self-wrapping its own). Gate on blockquoteId (any
    // run at all), not fromBlockquoteLines (only the A35 subset that also had a <line>).
    const bqId = typeof node.getBlockquoteId === 'function' ? node.getBlockquoteId() : null;
    if (bqId != null) {
      block.blockquoteId = bqId;
      if (typeof node.getFromBlockquoteLines === 'function' && node.getFromBlockquoteLines()) block.fromBlockquoteLines = true;
      const bqClass = typeof node.getBlockquoteClass === 'function' ? node.getBlockquoteClass() : null;
      if (bqClass) block.blockquoteClass = bqClass;
    }
    // Optional formatter fields (see installFmt): directions (BANA 10.3.2), speaker gap, line-number
    // note text / off / margin, enclosed note prefix; a cross-reference note is a paragraph with fmt.xref.
    fmtToBlock(block, node, FMT_PARA_KEYS);
    const pf = fmtOf(node);
    if (pf && pf.xref) {
      block.type = 'xref'; delete block.style;
      if (pf.xrefHeading) block.heading = pf.xrefHeading;
    }
    // A code block (dotLocator / keepSpaces / spaceLetters) is a plain paragraph carrying those flags: its text keeps its
    // spaces and line breaks (the formatter reads block.text), so it is not collapsed like body text.
    // The "Computer code" style (#40) makes the paragraph a code block too, flags or not: the formatter's grade-1 passage and the
    // save's <p class="bana-code">. A line break in it is a line of the code; a trailing empty line (the caret waiting there) is not.
    const codeStyle = banaStyle === 'code';
    if (block.type === 'para' && !hasMath && (codeStyle || (pf && FMT_CODE_KEYS.some((k) => pf[k])))) {
      block.type = 'code';
      block.text = codeStyle ? node.getTextContent().replace(/\n+$/, '') : node.getTextContent();
      delete block.segments;
      delete block.comments;                              // X7: not kept on computer code (its text keeps its spaces)
      if (codeStyle) delete block.style;                  // 'code' is the block's type now
      if (codeStyle && !block.text.trim()) return null;   // only blanks: nothing to braille (an empty paragraph)
    } else if (codeStyle) delete block.style;   // an equation in a code paragraph: not a code block
    // #49: which poem the line / author belongs to, and an author's or byline's role in its poem (the reader's poemId / poemRole)
    const poemId = typeof node.getPoemId === 'function' ? node.getPoemId() : null;
    if (poemId != null && (block.fromPoem || block.type === 'attribution')) block.poemId = poemId;
    const poemRole = typeof node.getPoemRole === 'function' ? node.getPoemRole() : null;
    if (poemRole && block.type === 'attribution') block.poemRole = poemRole;
    return block;
  }

  function imageBlock(node) {
    const img = node.getImage();
    const draft = pendingAltDrafts.get(node.getKey());   // S2a #5: a description still being typed counts
    const g = { type: 'graphic', src: img.src, alt: draft !== undefined ? String(draft).replace(/\s+/g, ' ').trim() : img.alt };
    if (img.caption) { g.caption = img.caption; if (img.captionSegments) g.captionSegments = img.captionSegments; }
    if (img.description) {
      g.description = img.description;
      if (img.descriptionRender === 'required') g.descriptionRender = 'required';
      // A34: several source <prodnote>s, kept separately — see ImageNode's own descriptions note.
      if (Array.isArray(img.descriptions) && img.descriptions.length) g.descriptions = img.descriptions;
    }
    if (img.figureType) g.figureType = img.figureType;   // F-231
    if (img.citation) g.citation = img.citation;         // 6.2.2c
    if (img.decorative && !g.alt) g.decorative = true;   // decoration, while it has no description (the reader's mark, kept through the editor)
    return g;
  }

  // One editor node → model block(s) appended to `blocks` (the document or a sidebar's blocks).
  function nodeToBlocks(node, blocks) {
    const nodeKey = node.getKey();
    if (typeof node.getChildren !== 'function' && !(node instanceof DecoratorNode && !node.isInline())) {
      // Loose text where a block belongs ($wrapLooseInlines normally gathers it into a paragraph first): braille it as a
      // paragraph of its text rather than fail (A89).
      const text = node.getTextContent();
      if (text.trim()) blocks.push({ type: 'para', text: text.replace(/\s+/g, ' ').trim(), _key: nodeKey });
      return;
    }
    if ($isBreakNode(node)) {
      // A19/A21 Stage 2/5/9: fromPoem (stanza break inside a <poem>) and divClass/divId (a
      // generic classed <div> wrapper) — see BreakNode's own fields, above.
      const fromPoem = typeof node.getFromPoem === 'function' && node.getFromPoem();
      const divClass = typeof node.getDivClass === 'function' ? node.getDivClass() : null;
      // A42: same shape as divClass/divId, for a stanza-break indicator inside a bare linegroup.
      const bareLinegroup = typeof node.getBareLinegroup === 'function' && node.getBareLinegroup();
      // A40: gate on blockquoteId (any run at all), not fromBlockquoteLines (only the A35 subset).
      const bqId = typeof node.getBlockquoteId === 'function' ? node.getBlockquoteId() : null;
      const fromBlockquoteLines = bqId != null && typeof node.getFromBlockquoteLines === 'function' && node.getFromBlockquoteLines();
      const bqClass = bqId != null && typeof node.getBlockquoteClass === 'function' ? node.getBlockquoteClass() : null;
      blocks.push({
        type: 'indicator', kind: typeof node.getKind === 'function' ? node.getKind() : 'asterisks',
        ...(fromPoem ? { fromPoem: true } : {}),
        ...(fromPoem && node.getLatest().__poemId != null ? { poemId: node.getLatest().__poemId } : {}),   // #49
        ...(divClass ? { divClass, divId: node.getDivId() } : {}),
        ...(bareLinegroup ? { bareLinegroup: true, bareLinegroupId: node.getBareLinegroupId() } : {}),
        ...(bqId != null ? { blockquoteId: bqId, ...(fromBlockquoteLines ? { fromBlockquoteLines: true } : {}), ...(bqClass ? { blockquoteClass: bqClass } : {}) } : {}),
        _key: nodeKey
      });
    } else if ($isPrintPageNode(node)) {
      const src = node.getSource();
      const fromPoem = typeof node.getFromPoem === 'function' && node.getFromPoem();
      const divClass = typeof node.getDivClass === 'function' ? node.getDivClass() : null;
      // A42: same shape as divClass/divId, for a print-page turn inside a bare linegroup.
      const bareLinegroup = typeof node.getBareLinegroup === 'function' && node.getBareLinegroup();
      // A40: gate on blockquoteId (any run at all), not fromBlockquoteLines (only the A35 subset).
      const bqId = typeof node.getBlockquoteId === 'function' ? node.getBlockquoteId() : null;
      const fromBlockquoteLines = bqId != null && typeof node.getFromBlockquoteLines === 'function' && node.getFromBlockquoteLines();
      const bqClass = bqId != null && typeof node.getBlockquoteClass === 'function' ? node.getBlockquoteClass() : null;
      blocks.push({
        type: 'pagenum', ...(node.getPage() !== '' ? { page: node.getPage() } : {}), ...(src.id ? { id: src.id } : {}), ...(src.pageType ? { pageType: src.pageType } : {}),
        ...(fromPoem ? { fromPoem: true } : {}),
        ...(fromPoem && node.getLatest().__poemId != null ? { poemId: node.getLatest().__poemId } : {}),   // #49
        ...(divClass ? { divClass, divId: node.getDivId() } : {}),
        ...(bareLinegroup ? { bareLinegroup: true, bareLinegroupId: node.getBareLinegroupId() } : {}),
        ...(bqId != null ? { blockquoteId: bqId, ...(fromBlockquoteLines ? { fromBlockquoteLines: true } : {}), ...(bqClass ? { blockquoteClass: bqClass } : {}) } : {}),
        _key: nodeKey
      });
      fmtToBlock(blocks[blocks.length - 1], node, FMT_PAGENUM_KEYS);
    } else if ($isTnPageNode(node)) {
      // One entry per paragraph; paragraphs sharing a noteGroup are one entry's further paragraphs.
      const entries = [];
      let lastGroup = null;
      for (const child of node.getChildren()) {
        if (!(child instanceof ParagraphNode)) continue;
        const pb = paraBlock(child);
        if (!pb) continue;
        const one = pb.type === 'math' ? { segments: [{ type: 'math', ...(pb.mathml ? { mathml: pb.mathml } : {}), ...(pb.latex ? { latex: pb.latex } : {}) }] }
          : (pb.segments ? { segments: pb.segments } : { text: pb.text });
        if (!one.segments && !String(one.text || '').trim()) continue;
        const ng = typeof child.getNoteGroup === 'function' ? child.getNoteGroup() : null;
        if (ng != null && ng === lastGroup && entries.length) (entries[entries.length - 1].paragraphs ||= []).push(one);
        else entries.push(one);
        lastGroup = ng;
      }
      const heading = node.getHeading();
      // Belt-and-braces (Paul's 26 Sep "empty sidebar" bug report, checked across all three page/box
      // containers): the editor now removes one of these the instant it is emptied by keyboard
      // (see the auto-remove update listener above), but buildModel must never itself save one that
      // is empty either way it got that way — a heading-less page with no entries has nothing for a
      // reader, and would otherwise round-trip into an empty <level1 class="bana-transcriber-notes">.
      if (!heading && !entries.length) return;
      blocks.push({ type: 'tnpage', matter: 'transcriber', ...(heading ? { heading } : {}), entries, _key: nodeKey });
    } else if ($isSymPageNode(node)) {
      const heading = node.getHeading();
      const shown = $symNodeEntries(node);
      // An automatic page saves as the marker only (the formatter derives the entries); an edited one saves them.
      // A non-automatic (explicitly edited) page with no heading and no entries left is empty — drop it (see the
      // tnpage comment just above); an automatic page is kept even with no entries yet (nothing found to list is
      // still a legitimate, non-empty-looking page once syncSymPages runs).
      if (!node.getAuto() && !heading && !shown.length) return;
      blocks.push({ type: 'sympage', matter: 'transcriber', ...(heading ? { heading } : {}), ...(node.getAuto() ? { auto: true } : { entries: shown }),
        _shown: shown.map((e) => e.description || e.print || ''), _key: nodeKey });
    } else if ($isTitlePageNode(node)) {
      // K29 Stage 1c: same auto/edited shape as sympage just above — an untouched page saves as the
      // marker only (design §3.2: the formatter/exporter derive fresh content from the document's own
      // fields, never from this block); an edited page saves its own segments/lines/chips exactly.
      blocks.push(node.getAuto() ? { type: 'titlepage', matter: 'transcriber', auto: true, _key: nodeKey }
        : { type: 'titlepage', matter: 'transcriber', segments: $titlePageSegments(node), _key: nodeKey });
    } else if ($isSidebarNode(node)) {
      const innerBlocks = [];
      for (const child of node.getChildren()) nodeToBlocks(child, innerBlocks);   // same rules inside a sidebar, nested sidebars too (A26)
      // A box's title IS its first heading, when it has one — the heading the user sees and edits; the title the box was loaded
      // with is kept only for a box without one. The braille showed the old title beside an edited (or split) one, while a save
      // writes the first heading as the title (A89, random-action testing; tests/test-box-title.mjs).
      const head = $isHeadingNode(node.getFirstChild()) && innerBlocks[0] && innerBlocks[0].type === 'heading' ? innerBlocks[0] : null;
      const boxTitle = head ? String(head.text ?? '').trim() : node.getTitle();
      // See the tnpage comment above: never save a box with no title and nothing inside it.
      if (!boxTitle && !innerBlocks.length) return;
      const boxSrc = node.getSource();
      blocks.push({
        type: 'box',
        ...(boxSrc && boxSrc.id ? { id: boxSrc.id } : {}),
        ...(boxSrc && boxSrc.render ? { render: boxSrc.render } : {}),
        title: boxTitle || undefined,
        blocks: innerBlocks.length ? innerBlocks : undefined,
        ...((fmtOf(node) || {}).noBoxLines ? { boxLines: false } : {}),   // F-230
        ...((fmtOf(node) || {}).boxColor ? { boxColor: (fmtOf(node) || {}).boxColor } : {}),   // K7
        _key: nodeKey
      });
      fmtToBlock(blocks[blocks.length - 1], node, FMT_PBB_KEYS);
    } else if ($isTableNode(node)) {
      const format = typeof node.getFormat === 'function' ? node.getFormat() : 'spatial';
      const tblBlock = {
        type: 'table',
        headers: node.getHeaders(),
        rows: node.getRows(),
        _key: nodeKey
      };
      if (format && format !== 'auto') {
        tblBlock.format = format;
        tblBlock.style = `table-${format}`;
      }
      const nodeTitle = typeof node.getTitle === 'function' ? node.getTitle() : null;
      if (nodeTitle != null) {
        tblBlock.title = nodeTitle;
        tblBlock.titlePosition = (typeof node.getTitlePosition === 'function' ? node.getTitlePosition() : 'in-box');
      }
      const headerGroups = typeof node.getHeaderGroups === 'function' ? node.getHeaderGroups() : null;
      if (headerGroups) tblBlock.headerGroups = headerGroups;
      // K3: printAlign (read from the source file) and columnAlign (the transcriber's own
      // override) both carried straight through — see document.mjs's numericAlignApplies.
      const printAlign = typeof node.getPrintAlign === 'function' ? node.getPrintAlign() : null;
      if (printAlign) tblBlock.printAlign = printAlign;
      const columnAlign = typeof node.getColumnAlign === 'function' ? node.getColumnAlign() : null;
      if (columnAlign) tblBlock.columnAlign = columnAlign;
      const subRows = typeof node.getSubdivisionRows === 'function' ? node.getSubdivisionRows() : null;
      if (subRows) tblBlock.subdivisionRows = subRows;
      const subHeading = typeof node.getSubdivisionHeading === 'function' ? node.getSubdivisionHeading() : null;
      if (subHeading != null) tblBlock.subdivisionHeading = subHeading;
      // F-5: a caption / transcriber's note carried on the table itself.
      const nodeCaption = typeof node.getCaption === 'function' ? node.getCaption() : null;
      // The formatter no longer renders table.caption (F-4: a caption is a separate `caption` block, BANA 11.2.8a, as the
      // parser emits it), so the node's caption becomes a caption block right before the table; TableNode's own JSON is unchanged.
      if (nodeCaption != null && String(nodeCaption).trim() !== '') blocks.push({ type: 'caption', text: String(nodeCaption), _key: nodeKey });
      const nodeTabletn = typeof node.getTabletn === 'function' ? node.getTabletn() : null;
      if (nodeTabletn != null) {
        tblBlock.tabletn = nodeTabletn;
        const tnRender = typeof node.getTabletnRender === 'function' ? node.getTabletnRender() : null;
        if (tnRender) tblBlock.tabletnRender = tnRender;
      }
      if (typeof node.getNoGuideDots === 'function' && node.getNoGuideDots()) tblBlock.guideDots = false;
      fmtToBlock(tblBlock, node, FMT_TABLE_KEYS);   // citation, total rows, subheadings
      blocks.push(tblBlock);
    } else if ($isImageNode(node)) {
      blocks.push(fmtToBlock({ ...imageBlock(node), _key: nodeKey }, node, FMT_PBB_KEYS));
    } else if ($isGraphicNode(node)) {
      const sz = node.getSize();
      const hLines = sz === 'compact' ? 8 : (sz === 'full' ? Math.min(24, (settings.lines || 25) - 1) : 15);
      const storedSvg = node.getSvg();
      const gOpts = { textures: node.getTextures(), brailleLabels: node.getBrailleLabels() };
      const svg = applyGraphicOptions(storedSvg, gOpts);   // R21a: the tick boxes reach the BRF's block, the previews and the eBraille copy; `src` below is the stored SVG (a save keeps the drawing)
      blocks.push({
        type: 'graphic',
        svg,   // R21a: the tick boxes reach the BRF's block, the previews and the eBraille copy; `src` below stays the stored SVG (a save keeps the drawing)
        // The NIMAS exporter writes `<img src="${block.src}">`; without a src the tactile
        // graphic silently vanished on Save. Embed the SVG as a data URI so it round-trips.
        src: svgToDataUri(markGraphicOptions(storedSvg, gOpts)),   // R21a: a box that is off is written on the saved copy's root, so it survives a save and reopen
        alt: node.getAlt(),
        title: node.getTitle(),
        textures: node.getTextures(),
        brailleLabels: node.getBrailleLabels(),
        size: sz,
        widthCells: settings.cells || 38,
        heightLines: hLines,
        _key: nodeKey
      });
      fmtToBlock(blocks[blocks.length - 1], node, FMT_PBB_KEYS);
    } else if ($isHeadingNode(node)) {
      const hrr = nodeToRuns(node);
      const { runs, hasEmph, hasMath } = hrr;
      const text = node.getTextContent().replace(/\s+/g, ' ').trim();
      // #49: a poem's own title keeps its role and its poem
      const poemHead = node.getPoemRole && node.getPoemRole() === 'title' ? { poemRole: 'title', ...(node.getPoemId() != null ? { poemId: node.getPoemId() } : {}) } : {};
      if (node.getIsTitle() && node.getTag() === 'h1' && !poemHead.poemRole) {
        // #57b: the document title stays a `title` block. Its lines (Title, Subtitle) are joined by '\n', as the readers give them;
        // segments ride along only when something other than plain text (emphasis, maths, a link …) must survive the save.
        const tText = node.getTextContent().split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/^\n+|\n+$/g, '');
        if (tText.trim()) {
          const plainRun = (r) => r.type === 'text' && Object.keys(r).every((k) => k === 'type' || k === 'text' || (k === 'tf' && !r.tf));
          const keepSegs = runs.length && (hasMath || !runs.every(plainRun));
          blocks.push(fmtToBlock({ type: 'title', ...(keepSegs ? { segments: runs } : {}), text: tText, _key: nodeKey }, node, FMT_HEADING_KEYS));
        }
      } else if (runs.length && (hasEmph || hasMath)) {
        blocks.push(fmtToBlock(attachComments({ type: 'heading', level: Number(node.getTag().slice(1)) || 1, segments: runs, text, ...poemHead, _key: nodeKey }, hrr), node, FMT_HEADING_KEYS));
      } else if (text) {
        blocks.push(fmtToBlock(attachComments({ type: 'heading', level: Number(node.getTag().slice(1)) || 1, text, ...poemHead, _key: nodeKey }, hrr), node, FMT_HEADING_KEYS));
      }
    } else if ($isListNode(node)) {
      const listType = typeof node.getListType === 'function' ? node.getListType() : null;
      const listKind = (typeof node.getListKind === 'function' ? node.getListKind() : null) ||
                       (typeof node.getBanaStyle === 'function' ? node.getBanaStyle() : null);
      const isPlain = listType === 'plain' || listKind === 'toc' || listKind === 'index' || listKind === 'plain';
      const isExercise = listKind === 'exercise' || (typeof node.getBanaStyle === 'function' && node.getBanaStyle() === 'exercise');
      const ordered = listType === 'number' || (isExercise && !isPlain);
      const items = [];
      const symbolsOn = Array.isArray((fmtOf(node) || {}).symbols) && (fmtOf(node) || {}).symbols.length > 0;
      // G8 stage 3: the marker of an item typed in the editor comes from its sibling group's enum/start (planListMarkers);
      // a loaded item keeps its own marker (below), so an unedited document saves byte for byte as before.
      const runsOf = new Map();
      for (const li of node.getChildren()) runsOf.set(li.getKey(), nodeToRuns(li));   // keep list-item emphasis + inline maths
      const allPlan = listItemsForPlan(node, (li) => !(runsOf.get(li.getKey())?.runs.length));
      // An empty item (dropped on save) that opens a sibling group hands the group's enum/start to the next kept item of that group.
      { const gg = listGroups(allPlan);
        allPlan.forEach((x, i) => {
          if (!x.empty || gg.gi[i] !== i || !x.fmt || (x.fmt.enum == null && x.fmt.start == null)) return;
          for (let j = i + 1; j < allPlan.length; j++) {
            if (allPlan[j].level < x.level) break;
            if (allPlan[j].level !== x.level || allPlan[j].empty) continue;
            const nf = allPlan[j].fmt || {};
            if (nf.enum == null && nf.start == null) allPlan[j].fmt = { ...nf, enum: x.fmt.enum, start: x.fmt.start };
            break;
          }
        });
      }
      const planItems = allPlan.filter((x) => !x.empty);
      const fmtCarry = new Map(planItems.map((x) => [x.node.getKey(), x.fmt]));
      const plan = ordered && !isPlain ? planListMarkers(planItems, 'number', null) : null;
      const planOf = new Map(planItems.map((x, i) => [x.node.getKey(), plan ? plan[i] : null]));
      for (const li of node.getChildren()) {
        const lrr = runsOf.get(li.getKey());
        const { runs, hasEmph, hasMath } = lrr;
        if (!runs.length) continue;
        if (isItemContLi(li)) {                          // an item's further paragraph: back into that item's blocks
          const para = attachComments((hasEmph || hasMath) ? { type: 'para', segments: runs } : { type: 'para', text: li.getTextContent().replace(/\s+/g, ' ').trim() }, lrr);
          if (items.length) { (items[items.length - 1].blocks ||= []).push(para); continue; }
          // First line of a list that goes on after a table inside an item (fmt.listResume): the save joins it to the
          // item before the table (mergeListItemBlocks). Until then it is an unmarked line of this list.
          const lead = para.segments ? { segments: para.segments } : { text: para.text };
          Object.defineProperty(lead, '_itemCont', { value: true });
          items.push(lead);
          continue;
        }
        const lvl = Math.max(0, Math.min(9, typeof li.getLevel === 'function' ? (li.getLevel() || 0) : 0));   // sources nest deeper than 4 (A28)
        const pl = planOf.get(li.getKey());
        const marker = pl ? pl.marker : null;
        let item = attachComments((hasEmph || hasMath) ? { segments: runs } : { text: li.getTextContent().replace(/\s+/g, ' ').trim() }, lrr);
        const bullet = typeof li.getBulletPrefix === 'function' ? li.getBulletPrefix() : null;
        if (bullet && item.comments) item.comments = item.comments.map((r) => ({ ...r, start: r.start + bullet.text.length, end: r.end + bullet.text.length }));   // X7: after the bullet put back
        if (bullet) {                                    // put the print bullet back, in its own form
          const first = item.segments && item.segments[0];
          if (item.text != null && !bullet.tf) item.text = bullet.text + item.text;
          else if (item.text != null) item.segments = [{ type: 'text', text: bullet.text, tf: bullet.tf }, { type: 'text', text: item.text, tf: 0 }];
          else if (first && first.type === 'text' && (first.tf || 0) === bullet.tf && !first.uncontracted) item.segments = [{ ...first, text: bullet.text + first.text }, ...item.segments.slice(1)];
          else item.segments = [{ type: 'text', text: bullet.text, tf: bullet.tf }, ...item.segments];
        }
        if (listKind === 'glossary') item = glossaryItem(runs) || item;   // (X7: a glossary entry made here keeps no comments)
        const kept = !isPlain && typeof li.getMarker === 'function' && (ordered || li.getMarker() === NO_MARKER) ? li.getMarker() : null;   // (a bullet list keeps only "no marker")
        const plainKept = isPlain && listKind === 'plain' && typeof li.getMarker === 'function' && li.getMarker() && li.getMarker() !== NO_MARKER && !isBulletMarker(li.getMarker()) ? li.getMarker() : null;   // a plain list's numbered inner item (see appendBlock)
        if (kept !== NO_MARKER && (kept || marker)) item.marker = kept || marker;
        else if (plainKept) item.marker = plainKept;
        // Bullets (BANA §8.6.2a): item.bullet beside an ordinal, and the glyph of a bullet-only item.
        fmtToBlock(item, li, FMT_ITEM_KEYS);
        { const cf = fmtCarry.get(li.getKey()); if (cf) { if (cf.enum != null && item.enum == null) item.enum = cf.enum; if (cf.start != null && item.start == null) item.start = cf.start; } }
        const lf = fmtOf(li);
        if (lf && lf.bulletMarker && item.marker == null) item.marker = lf.bulletMarker;
        // A bulleted list item always carries the dot marker: braille keeps the print bullet (BANA 8.6.2, primary bullet `_4`),
        // and with per-level `symbols` (G8 stage 3) the formatter uses the level glyphs. Without a marker an item has no bullet in braille.
        if (!ordered && !isPlain && listKind !== 'glossary' && item.marker == null && item.bullet == null && kept !== NO_MARKER) item.marker = '•';
        const page = typeof li.getPage === 'function' ? li.getPage() : null;
        if (page) item.page = page;
        // A36: the page number's own link, if it had one (see ListItemNode's getPageHref).
        const pageHref = typeof li.getPageHref === 'function' ? li.getPageHref() : null;
        if (page && pageHref) item.pageHref = pageHref;
        if (lvl > 0) item.level = lvl;
        items.push(item);
      }
      if (items.length) {
        const blk = { type: 'list', items, _key: nodeKey };
        fmtToBlock(blk, node, FMT_LIST_KEYS);
        if ((fmtOf(node) || {}).listResume) Object.defineProperty(blk, '_listResume', { value: true });   // goes on after a table inside an item (mergeListItemBlocks)
        // A bullet top item over a numbered sub-list: the list is a bullet list whose top items keep their print bullet as
        // `marker` (the exporter then writes <list type="ul"> and the sub-list's own enum/start), not a numbered list with a literal "• ".
        const rootItems = items.filter((it) => !it.level);
        const bulletOverNumbers = ordered && !isPlain && rootItems.length > 0 && rootItems.every((it) => it.marker != null && isBulletMarker(it.marker)) && items.some((it) => it.level && it.marker && !isBulletMarker(it.marker));
        if (ordered && !isPlain && !bulletOverNumbers) blk.ordered = true;
        if (listKind && listKind !== 'number') { blk.kind = listKind; blk.style = listKind; }   // 'number' is the list type, not a style
        else if (isPlain) { blk.kind = 'toc'; blk.style = 'toc'; }
        blocks.push(blk);
      }
    } else {
      const b = paraBlock(node);
      if (b) {
        b._key = nodeKey;
        blocks.push(b);
      }
    }
  }

  function buildModel() {
    flushPendingDocTitle();   // M1: a title typed in the Title field this half second is in the document before anything reads it
    const blocks = [];
    const keys = [];                                     // parallel: the Lexical node key that produced blocks[i]
    for (const node of $getRoot().getChildren()) {
      const before = blocks.length;
      nodeToBlocks(node, blocks);
      if (blocks.length > before) keys.push(node.getKey());
      if ((fmtOf(node) || {}).inItem) for (let i = before; i < blocks.length; i++) Object.defineProperty(blocks[i], '_inItem', { value: true });   // inside the list item before it (mergeListItemBlocks)
    }
    // A list shown in parts around a table inside one of its items: every part takes the whole list's deepest level (its
    // shared runover, BANA 8.1.5), so the live braille is the saved list's braille.
    for (let i = 0; i < blocks.length; i++) {
      if (!blocks[i] || blocks[i].type !== 'list' || blocks[i]._listResume) continue;
      const chain = [blocks[i]];
      let j = i + 1;
      for (; j < blocks.length && blocks[j] && (blocks[j]._inItem || (blocks[j].type === 'list' && blocks[j]._listResume)); j++) if (blocks[j].type === 'list' && blocks[j]._listResume) chain.push(blocks[j]);
      const deepest = Math.max(0, ...chain.flatMap((l) => (l.items || []).map((it) => (it && it.level) || 0)));
      if (chain.length > 1 && deepest > 0) for (const l of chain) l.maxLevel = Math.max(Number(l.maxLevel) || 0, deepest);
      // a block inside an item is nested as the list nests it when the list is saved and exported (format/document.mjs withListNestLevel, BANA 9.2.2,
      // Q-28): the live braille takes it from the list's deepest level (APH feedback 17 Oct 2026: a quotation in a list item was 2 cells left of the export's)
      for (let k = i + 1; k < j; k++) if (blocks[k] && blocks[k]._inItem) Object.defineProperty(blocks[k], '_itemListLevel', { value: deepest, configurable: true });
      i = j - 1;
    }
    markNoteParts(blocks);
    dropControlChars(blocks);
    const firstHeading = blocks.find((b) => b.type === 'heading');   // fallback title for a new document (a `title` block's reader already set loadedDocInfo.title)
    const model = { title: loadedDocInfo.title || (firstHeading ? firstHeading.text : null), blocks, keys };
    if (loadedDocInfo.metadata) model.metadata = loadedDocInfo.metadata;
    Object.assign(model, loadedDocInfo.options || {});
    // A NIMAS package's own images/PDF (A3), so a save can package them back out (A4).
    if (loadedDocInfo.resources.length) model.resources = loadedDocInfo.resources;
    if (typeof getComments === 'function') { const c = getComments(); if (Array.isArray(c) && c.length) model.comments = c; }   // X7
    return model;
  }

  return { buildModel };
}
