// Importing a document into the editor, moved out of editor.mjs unchanged (R33 step 16, docs/editor-split-plan.md section 20; Paul's decision D-R7,
// 28 Nov 2026). importFile() reads a dropped or chosen file (with the loading overlay and its progress steps), parses it with the converter's own reader
// (parseFile -> the block model the formatter eats), loads that model into the Lexical editor (modelToLexical: appendBlock and fillFromBlock rebuild the
// model's blocks as nodes), applies the template the file was saved under, renders, and marks the document clean. Structure and inline maths from LaTeX
// sources import fully; docx/OMML equations (MathML, no LaTeX) come in as a marker.
// What needs nothing from editor.mjs is top-level (the script-run helpers, applyEmphasis, the list-bullet strip, getBlockBanaStyle); editor.mjs still uses
// scriptMarked (buildModel is handed it) and re-exports getBlockBanaStyle. The rest needs the Lexical node classes, which stay in editor.mjs until they
// move last, so editor.mjs calls createImportFile() where the code stood and hands it their $create... functions, the paragraph-format helpers (fmtFromBlock
// and the FMT_* key lists) and the few editor functions it calls. The drag/drop and file-chooser listeners stay in editor.mjs (their registration order).
// Shared state: `importing` lives here; editor.mjs reads it through getImporting() (the Title field's update listener and the autosave's isLoading).
// The window hooks: window.modelToLexical is set inside modelToLexical() as before; window.importFile, window.render and window.modelToLexical stay in editor.mjs.
import { $getRoot, $createParagraphNode, $createTextNode, $createHeadingNode, $isListNode, $createListNode, $createListItemNode } from '/web/editor/vendor-lexical.mjs';
import { SCRIPT_MARKS } from '/format/text-style.mjs';
import { IGNORE_FONT_STYLE, HYPERLINK_STYLE, TF_SCRIPT, SCRIPT_STYLE, transcriberTfStyle, langStyle, TYPED_BRAILLE_TEXT_RE } from '/web/editor/build-model.mjs';
import { mathmlToLatex } from '/engine/mathml-to-latex.mjs';
import { piecesOfText } from '/input/sixkey-runs.mjs';
import { injectCommentMarkers, modelHasCommentRanges, readCommentMarker, COMMENT_MARKER_RE, commentIdsOfStyle, withCommentIds } from '/format/comment-marks.mjs';   // X7
import { isBulletMarker, bulletName } from '/input/nimas-export.mjs';
import { isLibraryGraphic } from '/format/tactile-library.mjs';
import { transpileTactileSvg, readGraphicOptions } from '/format/tactile-svg.mjs';
import { titlePageStructureSig } from '/format/field-registry.mjs';
import { settings } from '/web/editor/editor-state.mjs';
import { t } from '/web/i18n.mjs';
import { largeFileWarning, largeFileQuestion } from '/web/settings.mjs';
import { parseFile, BINARY_EXTS } from '/input/parse.mjs';
import { clearSnapshot as clearAutosaveSnapshot } from '/web/editor/autosave.mjs';
import * as louis from '/engine/louis-browser.mjs';

const TF = louis.TYPEFORM;   // single source of truth (italic=1, underline=2, bold=4)

// Reuses the converter's parsers (parseFile → the same block model the formatter
// eats) and rebuilds it as Lexical nodes. Structure + inline maths from LaTeX
// sources import fully; docx/OMML equations (MathML, no LaTeX) come in as a marker.
// Subscript/superscript: the readers bracket a sub/superscript run with private-use markers inside the text
// (format/text-style.mjs SCRIPT_MARKS). The editor shows such a run as Lexical's own subscript/superscript format
// (and nodeToRuns turns the format back into markers), instead of showing the markers as boxes (Paul, 30 Sep).
// `make(text)` builds one text node (with its emphasis); this appends one node per run between markers.
function $appendScriptAware(parent, text, make) {
  const { subOpen, supOpen, end } = SCRIPT_MARKS;
  if (!/[\ue000-\ue002]/.test(text)) { parent.append(make(text)); return; }
  let level = null, buf = '';
  const flush = () => {
    if (!buf) return;
    const node = make(buf);
    if (level) node.toggleFormat(level);
    parent.append(node);
    buf = '';
  };
  for (const c of text) {
    if (c === subOpen || c === supOpen) { flush(); level = c === subOpen ? 'subscript' : 'superscript'; }
    else if (c === end) { flush(); level = null; }
    else buf += c;
  }
  flush();
}
// The reverse, for nodeToRuns: a subscript/superscript text node's text bracketed by the markers again.
export function scriptMarked(node, text) {
  if (typeof node.hasFormat !== 'function' || !text) return text;
  if (node.hasFormat('subscript')) return SCRIPT_MARKS.subOpen + text + SCRIPT_MARKS.end;
  if (node.hasFormat('superscript')) return SCRIPT_MARKS.supOpen + text + SCRIPT_MARKS.end;
  return text;
}
function applyEmphasis(node, tf, uncontracted = false, ignoreFont = false, hyperlink = false, transcriberTypeform = null, lang = null) {
  if (ignoreFont || hyperlink) node.setStyle([ignoreFont ? IGNORE_FONT_STYLE : '', hyperlink ? HYPERLINK_STYLE : ''].filter(Boolean).join(' '));
  if (tf & TF.bold) node.toggleFormat('bold');
  if (tf & TF.italic) node.toggleFormat('italic');
  if (tf & TF.underline) node.toggleFormat('underline');
  // K5: script has no Lexical format bit (see SCRIPT_STYLE/hasScript above) — its own CSS
  // custom property, appended onto whatever ignoreFont/hyperlink already set.
  if (tf & TF_SCRIPT) node.setStyle([node.getStyle ? node.getStyle() || '' : '', SCRIPT_STYLE].filter(Boolean).join(' '));
  if (uncontracted) node.toggleFormat('code');           // uncontracted (grade 1) run, e.g. a pronunciation (A26)
  // UEB 9.5.1: 'strike' is the editor's own strikethrough control (Lexical format bit); any
  // other transcriber-defined typeform slot (a bai-transN, parse.mjs A24)
  // has no editor control, so it rides the CSS-custom-property style channel instead — same
  // mechanism as ignoreFont/hyperlink above, so it round-trips a save.
  if (transcriberTypeform === 'strike') node.toggleFormat('strikethrough');
  else if (transcriberTypeform) node.setStyle([node.getStyle ? node.getStyle() || '' : '', transcriberTfStyle(transcriberTypeform)].filter(Boolean).join(' '));
  if (langStyle(lang)) node.setStyle([node.getStyle ? node.getStyle() || '' : '', langStyle(lang)].filter(Boolean).join(' '));   // foreign-language run (input/lang.mjs)
  return node;
}
function safeMathmlToLatex(mathml) {
  try { return mathmlToLatex(mathml) || ''; }
  catch (e) { console.warn('[maths] MathML could not be converted to LaTeX for editing; original kept:', (e && e.message) || e); return ''; }
}
// Mirrors input/parse.mjs LEADING_BULLET_RE: the glyph must be FOLLOWED BY WHITESPACE,
// so "-3 is negative" and "*Note* this" keep their first character.
const LEADING_BULLET_RE = /^\s*[•\-\*\u2022\u2023\u25E6\u2043\u2219\u25AA\u25AB\u25CF\u25CB\uF0B7\uF0A7\u00B7\u25A1\u25A0\u25B2\u2713\u2714\u221A]+\s+/;
function stripLeadingListBullet(it) {
  if (!it) return it;
  if (typeof it === 'string') return it.replace(LEADING_BULLET_RE, '');
  // Segments are what the editor shows, so strip them too (an item carries both).
  const out = { ...it };
  if (typeof out.text === 'string') out.text = out.text.replace(LEADING_BULLET_RE, '');
  if (out.segments && out.segments.length > 0 && out.segments[0].text) {
    out.segments = [{ ...out.segments[0], text: out.segments[0].text.replace(LEADING_BULLET_RE, '') }, ...out.segments.slice(1)];
  }
  return out;
}

export function getBlockBanaStyle(b) {
  if (!b) return null;
  if (b.style) {
    if (b.style === 'play-speaker' || b.style === 'speaker' || b.style === 'play' || b.style === 'dialogue' || b.style === 'play-dialogue') return 'dialogue';
    if (b.style === 'play-stage') return 'stage';
    if (b.style === 'play-verse' || b.style === 'verse' || b.style === 'poem' || b.style === 'poetry') return 'poem';
    return b.style;
  }
  if (b.type === 'note' || b.kind === 'tabletn' || b.kind === 'image') return 'note';
  if (b.type === 'code') return 'code';   // import fix list #40: a code block (a Markdown fence, <pre>, Word Source Code) is the "Computer code" paragraph style
  if (b.type === 'caption') return 'caption';
  if (b.type === 'footnote') return 'footnote';
  if (b.type === 'attribution') return 'attribution';
  if (b.type === 'stage') return 'stage';
  if (b.type === 'verse' || b.type === 'poem' || b.type === 'poetry') return 'poem';
  if (b.type === 'dialogue' || b.type === 'speaker' || b.type === 'play-dialogue') return 'dialogue';
  if (b.type === 'play') return b.subtype === 'verse' ? 'poem' : 'dialogue';
  return null;
}

export function createImportFile({
  editor, editorEl, $id, setStatus, announce, isDocumentDirty, markDocumentClean, reader, render, clearRenderTimer, clearTranslationCache,
  setLoadedDocInfo, insertGraphicDiagram, showParseWarning, hideParseWarning, applyOpenedTemplate, resetUndoHistory,
  fmtFromBlock, fmtOf, FMT_HEADING_KEYS, FMT_LIST_KEYS, FMT_ITEM_KEYS, FMT_PAGENUM_KEYS, FMT_PBB_KEYS, FMT_TABLE_KEYS, FMT_NOTE_KEYS, FMT_PARA_KEYS, NO_MARKER,
  $createMathNode, $createLineBreakNode, $createNoteRefNode, $createLineNumberNode, $createImgNoteNode, $createBrlNode, $createSixKeyNode, $createLinkNode,
  $createCiteNode, $createBreakNode, $createPrintPageNode, $createGraphicNode, $createImageNode, $createTitlePageNode, $createTnPageNode, $createSymPageNode,
  $createSidebarNode, $createTableNode, $createBanaParagraphNode, $fillTitlePage, $fillSymPage, $titlePageSegments, $symNodeEntries,
  onModelLoaded = null,   // X7: (model) => the editor takes the document's proofreader comments (web/editor/comments.mjs loadFromModel)
}) {
  let noteGroupSeq = 0;
  function fillFromBlock(parent, b) {
    if (!b) return;
    if (b.type === 'math' && !b.segments) {
      // A display equation inside a container (sidebar) — previously dropped here.
      const latex = b.latex || (b.mathml ? safeMathmlToLatex(b.mathml) : '');
      if (latex || b.mathml) parent.append($createMathNode(latex, b.mathml || null));
      return;
    }
    // F-113: a multi-paragraph note (parse.mjs's pushNote) keeps its paragraphs as
    // b.blocks — but a footnote is one editor ParagraphNode, with no multi-paragraph
    // authoring UI yet (a separate gap from this data-loss fix). Join them with a forced
    // line break so the text survives visibly instead of being silently dropped (fillFromBlock
    // otherwise finds no b.segments/b.lines/b.text on a blocks-only footnote block).
    if (Array.isArray(b.blocks) && b.blocks.length && !b.segments && !(Array.isArray(b.lines) && b.lines.length)) {
      b.blocks.forEach((cb, i) => {
        if (i > 0) parent.append($createLineBreakNode());
        fillFromBlock(parent, cb);
      });
      return;
    }
    if (b.segments) {
      for (const s of b.segments) {
        if (s.type === 'math') {
          const latex = s.latex || (s.mathml ? safeMathmlToLatex(s.mathml) : '');
          if (latex || s.mathml) parent.append($createMathNode(latex, s.mathml || null));
          else parent.append($createTextNode('⟨equation⟩'));
        }
        else if (s.type === 'noteref') { if (s.text) parent.append($createNoteRefNode(s.text, s.idref || null, !!s.annoref)); }
        else if (s.type === 'linenum') { if (s.text) parent.append($createLineNumberNode(s.text)); }
        else if (s.type === 'imgnote') { if (s.text) parent.append($createImgNoteNode(s.text, s.src || null, s)); }
        else if (s.type === 'brl') { if (s.brl || s.text) parent.append($createBrlNode(s.text || '', s.brl || '')); }
        else if (s.sixkey) {
          // X9 / W16: braille typed with the six keys, with the print it replaced (parse.mjs stamps `.sixkey` on the run's text segment).
          // A forced line break inside it stays a line break; the cells are not touched.
          String(s.text ?? '').split('\n').forEach((part, k) => {
            if (k > 0) parent.append($createLineBreakNode());
            if (part) $appendScriptAware(parent, part, (x) => applyEmphasis($createSixKeyNode(x, s.sixkey.print), s.tf || 0, !!s.uncontracted, !!s.ignoreFont, !!s.hyperlink, s.transcriberTypeform, s.lang));
          });
        }
        else if (s.href) {
          // A19/A21 Stage 3: keep the href through the editor, not just a direct parse->export
          // round trip (parse.mjs's walkInline stamps `.href` on an ordinary text segment —
          // see there — so this must be checked before the plain-text branch below).
          if (s.text) $appendScriptAware(parent, s.text, (x) => applyEmphasis($createLinkNode(x, s.href), s.tf || 0, !!s.uncontracted, !!s.ignoreFont, !!s.hyperlink, s.transcriberTypeform, s.lang));
        }
        else if (s.cite) {
          // A19/A21 Stage 4: same shape as the link case above.
          if (s.text) $appendScriptAware(parent, s.text, (x) => applyEmphasis($createCiteNode(x), s.tf || 0, !!s.uncontracted, !!s.ignoreFont, !!s.hyperlink, s.transcriberTypeform, s.lang));
        }
        else if (s.text) {
          // A forced line break (<br/>, '\n') stays a line break (A26); other space runs collapse.
          String(s.text).split('\n').forEach((part, k) => {
            if (k > 0) parent.append($createLineBreakNode());
            const t = part.replace(/\s+/g, ' ');
            if (t) $appendScriptAware(parent, t, (x) => applyEmphasis($createTextNode(x), s.tf || 0, !!s.uncontracted, !!s.ignoreFont, !!s.hyperlink, s.transcriberTypeform, s.lang));
          });
        }
      }
    } else if (Array.isArray(b.lines) && b.lines.length > 0) {
      b.lines.forEach((l, idx) => {
        if (idx > 0) parent.append($createLineBreakNode());
        $appendScriptAware(parent, String(l), (x) => $createTextNode(x));
      });
    } else if (b.speaker || b.speech) {
      const speakerText = b.speaker ? `${b.speaker}: ` : '';
      const speechText = b.speech || '';
      if (speakerText) {
        const strong = applyEmphasis($createTextNode(speakerText), 4);
        parent.append(strong);
      }
      if (speechText) {
        parent.append($createTextNode(speechText));
      }
    } else if ((b.text ?? '').trim()) {
      // A forced line break ('\n': Shift+Enter, <br/>, an RTF \line) stays a line break, as in the segments path above (A26); other
      // space runs collapse. (1 Oct 2026: a plain-text paragraph's line break was collapsed to a space, so the editor's braille ran the
      // two lines together where the reader's broke them — tests/test-editor-reader-parity.mjs, r01-inline.rtf.)
      const typedBraille = TYPED_BRAILLE_TEXT_RE.test(String(b.text));   // feedback item 3: typed braille keeps its spaces as typed
      if (Array.isArray(b.sixkey) && b.sixkey.length && !b.text.includes('\n')) {
        // X9 / W16: a paragraph of plain text with six-key runs beside it (what paraBlock makes; an undo or a reload of it). The text is already in
        // its final form (spaces collapsed, ends trimmed), so it is cut at the runs as it stands.
        for (const pc of piecesOfText(typedBraille ? String(b.text).replace(/\s+$/, '') : String(b.text), b.sixkey)) {
          if (!pc.text) continue;
          if (pc.run) parent.append($createSixKeyNode(pc.text, pc.run.print)); else parent.append($createTextNode(pc.text));
        }
        return;
      }
      (typedBraille ? String(b.text).replace(/\s+$/, '') : String(b.text).trim()).split('\n').forEach((part, k) => {
        if (k > 0) parent.append($createLineBreakNode());
        const t = typedBraille ? part : part.replace(/\s+/g, ' ').trim();
        if (t) $appendScriptAware(parent, t, (x) => $createTextNode(x));
      });
    }
  }
  // One model block → editor node(s) appended to `parent` (the root or a sidebar).
  function appendBlock(parent, b) {
    if (!b) return;
    if (b.type === 'heading' || b.type === 'title') {
      const lvl = b.type === 'title' ? 1 : Math.min(6, b.level || 1);
      const h = $createHeadingNode('h' + lvl);
      if (b.type === 'title') h.setIsTitle(true);   // #57b: kept as its own type (see HeadingNode.setIsTitle)
      fillFromBlock(h, b);
      fmtFromBlock(h, b, FMT_HEADING_KEYS);
      if (b.poemRole === 'title') { h.setPoemRole('title'); if (b.poemId != null) h.setPoemId(b.poemId); }   // #49: a poem's own title
      parent.append(h);
    } else if (b.type === 'list') {
      const listKind = b.kind || b.style || (b.ordered ? 'number' : null);
      const isPlain = listKind === 'toc' || listKind === 'index' || listKind === 'plain' || b.kind === 'plain';
      // A bullet glyph as an item's marker ('•', '▲' …) is a bulleted list, not a numbered one.
      const isOrdered = b.ordered || listKind === 'number' || (b.items && b.items.some((it) => it.marker && !isBulletMarker(it.marker)));
      const listType = isPlain ? 'plain' : (isOrdered ? 'number' : 'bullet');
      const effectiveKind = listKind || (isPlain ? 'plain' : null);   // plain stays plain (its own style)
      const makeList = () => {
        const l = $createListNode(listType);
        fmtFromBlock(l, b, FMT_LIST_KEYS);
        if (effectiveKind) {
          l.setListKind(effectiveKind);
          l.setBanaStyle(effectiveKind);
        }
        return l;
      };
      // Lexical joins neighbouring lists of the same type: keep separate source lists apart
      // with an empty paragraph (buildModel skips it), or numbering would run on (A26).
      const attachList = (l) => {
        if (!l.getChildrenSize()) return;
        const prev = parent.getLastChild();
        if (prev && $isListNode(prev)) parent.append($createParagraphNode());
        parent.append(l);
      };
      let list = makeList();
      for (const it of (b.items || [])) {
        const li = $createListItemNode();
        const cleanItem = stripLeadingListBullet(it);
        const firstSeg = typeof it === 'object' && it.segments ? it.segments[0] : null;
        const rawFirst = typeof it === 'string' ? it : (it.segments ? ((firstSeg && firstSeg.text) || '') : (it.text || ''));
        const bullet = String(rawFirst).match(LEADING_BULLET_RE);
        if (bullet) li.setBulletPrefix({ text: bullet[0], tf: (firstSeg && firstSeg.tf) || 0 });
        fillFromBlock(li, cleanItem && typeof cleanItem === 'object' && cleanItem.blocks ? { ...cleanItem, blocks: undefined } : cleanItem);   // the item's own paragraph (its blocks follow below)
        if (it.page) li.setPage(it.page);
        if (it.page && it.pageHref) li.setPageHref(it.pageHref);   // A36
        if (isOrdered && !isPlain) li.setMarker(it.marker || NO_MARKER);
        // A plain list holding a numbered or lettered list (<list type="pl"> with an <list type="ol"> inside, 4 Nov 2026): the inner items keep their
        // print numbers as their marker, as in a numbered list, else the editor's braille and the saved file lost the inner level's numbering.
        else if (isPlain && listKind === 'plain' && it.marker && !isBulletMarker(it.marker)) li.setMarker(it.marker);
        else if (it.marker && isBulletMarker(it.marker)) li.setFmt({ ...(li.getFmt() || {}), bulletMarker: it.marker });   // kept for save (the list itself is a bullet list)
        // An item with no print marker in a bulleted list (text straight inside an HTML <ul>, an ODT legal label written into the text):
        // no bullet on screen, in the braille or in the saved file, as the reader has it (it was given "•" on the way back to the model).
        // Every reader gives a bulleted item its marker ("•", or the print glyph); an item without one has no bullet in print (a Word list
        // paragraph numbered "none", an ODT legal label written into the text), and the formatter gives it none (no marker, no bullet).
        else if (!isPlain && !it.marker && !it.bullet && typeof it === 'object') li.setMarker(NO_MARKER);
        if (it.bullet && bulletName(it.bullet)) li.setFmt({ ...(li.getFmt() || {}), bullet: bulletName(it.bullet) });
        fmtFromBlock(li, it, FMT_ITEM_KEYS.filter((k) => k !== 'bullet'));   // enum / start / example / label / labelSegments / lead / termSup / ignoreFont (bullet: above)
        if (it.level != null) li.setLevel(it.level);
        if (effectiveKind) li.setBanaStyle(effectiveKind);
        // A89: an empty item saved on purpose (<li class="bana-empty"/>, read with keptEmpty; Paul 2 Oct 2026) comes back as one, holding only a space as when typed, so buildModel keeps it. Not any empty item: an emptied box must still go.
        if (!li.getChildrenSize() && it && typeof it === 'object' && it.keptEmpty && !it.blocks && !it.page) li.append($createTextNode(' '));
        // An item whose only content is a picture or another block (an HTML <li><img alt="…"></li>, 17 Oct 2026) is kept as an item of its own,
        // as the reader and Quick Mode have it (a bullet, then the picture's note), not dropped so that its picture joined the item before.
        else if (!li.getChildrenSize() && it && typeof it === 'object' && Array.isArray(it.blocks) && it.blocks.length && !it.page) li.append($createTextNode(' '));
        if (li.getChildrenSize()) list.append(li);
        // The item's further content (item.blocks, document.mjs formatItemBlocks). A further paragraph is a list line of
        // its own, flagged fmt.itemCont (no marker, no number; saved back into the item's blocks). A table or any other
        // block cannot sit inside a Lexical list item: the list stops, the block follows it (fmt.inItem) and the list goes
        // on after it (fmt.listResume); the save joins them back into one list (mergeListItemBlocks).
        for (const cb of (typeof it === 'object' && Array.isArray(it.blocks) ? it.blocks : [])) {
          if (!cb || typeof cb !== 'object') continue;
          if ((cb.type === 'para' || cb.type == null) && !cb.style && (cb.text != null || Array.isArray(cb.segments))) {
            const cli = $createListItemNode();
            fillFromBlock(cli, cb);
            cli.setFmt({ ...(cli.getFmt() || {}), itemCont: true });
            if (it.level != null) cli.setLevel(it.level);
            if (effectiveKind) cli.setBanaStyle(effectiveKind);
            if (cli.getChildrenSize()) list.append(cli);
            continue;
          }
          attachList(list);
          const before = parent.getChildrenSize();
          appendBlock(parent, cb);
          for (const n of parent.getChildren().slice(before)) if (typeof n.setFmt === 'function') n.setFmt({ ...(n.getFmt() || {}), inItem: true });
          list = makeList();
          list.setFmt({ ...(list.getFmt() || {}), listResume: true });
        }
      }
      attachList(list);
    } else if (b.type === 'indicator' || b.type === 'break') {
      const brk = $createBreakNode(b.kind || 'asterisks');
      // A19/A21 Stage 2/9: a stanza-break indicator inside a poem (parse.mjs's parsePoem tags it
      // fromPoem, same as its verse lines) keeps that tag through the editor too.
      if (b.fromPoem) brk.setFromPoem(true);
      if (b.fromPoem && b.poemId != null) brk.setPoemId(b.poemId);   // #49
      if (b.divClass) { brk.setDivClass(b.divClass); brk.setDivId(b.divId != null ? b.divId : null); }
      // A42: a stanza-break indicator inside a bare <linegroup>/<stanza> (no <poem> wrapper).
      if (b.bareLinegroup) brk.setBareLinegroup(true).setBareLinegroupId(b.bareLinegroupId != null ? b.bareLinegroupId : null);
      // A35/A40: a break indicator that fell inside a <blockquote> run (see parse.mjs's
      // tag==='blockquote' branch). Gate on blockquoteId (any run), not fromBlockquoteLines
      // (only the A35 subset that also had a <line>).
      if (b.blockquoteId != null) {
        brk.setBlockquoteId(b.blockquoteId);
        if (b.fromBlockquoteLines) brk.setFromBlockquoteLines(true);
        if (b.blockquoteClass) brk.setBlockquoteClass(b.blockquoteClass);
      }
      parent.append(brk);
    } else if (b.type === 'pagenum') {
      const pn = $createPrintPageNode(b.page || b.text || (b.implied ? '' : '1'), b);   // an implied page turn may have no number
      fmtFromBlock(pn, b, FMT_PAGENUM_KEYS);
      parent.append(pn);
    } else if (b.type === 'graphic') {
      if (b.svg) {
        const transpiled = /data-tactile-draw=["']1["']/.test(b.svg) || isLibraryGraphic(b.svg) ? { svg: b.svg } : transpileTactileSvg(b.svg, { brailleCode: settings.brailleCode });   // R27: a library graphic is kept exactly as saved, like a drawing   // W14: a drawing from the drawing tool is kept exactly as drawn
        parent.append(fmtFromBlock($createGraphicNode(transpiled.svg || b.svg, b.alt || 'Tactile diagram', b.title || b.alt || 'Tactile diagram', readGraphicOptions(b.svg).textures, readGraphicOptions(b.svg).brailleLabels), b, FMT_PBB_KEYS));
      } else {
        parent.append(fmtFromBlock($createImageNode(b), b, FMT_PBB_KEYS));
      }
    } else if (b.type === 'titlepage') {
      // K29 Stage 1c: an auto page is left EMPTY here (no fields to compute yet in this generic
      // loader — Book details live on the document, not passed into appendBlock); syncTitlePages
      // (render(), called right after every modelToLexical caller) fills it from the live document
      // on the very next render pass, same as how an auto SymPageNode starts life via $createSymPageNode
      // with no entries and is filled by syncSymPages moments later.
      const auto = b.auto === true || !Array.isArray(b.segments);
      const tpNode = $createTitlePageNode(auto, '[]');
      if (!auto) { $fillTitlePage(tpNode, b.segments); tpNode.setSig(titlePageStructureSig($titlePageSegments(tpNode))); }
      parent.append(tpNode);
    } else if (b.type === 'tnpage') {
      const page = $createTnPageNode(b.heading || '');
      for (const e of (Array.isArray(b.entries) ? b.entries : [])) {
        if (!e || typeof e !== 'object') continue;
        const extra = (Array.isArray(e.paragraphs) ? e.paragraphs : []).filter((x) => x && typeof x === 'object');
        const gid = extra.length ? ++noteGroupSeq : null;
        for (const one of [e, ...extra]) {
          const p = $createParagraphNode();
          fillFromBlock(p, one.segments ? { type: 'para', segments: one.segments } : { type: 'para', text: one.text });
          if (gid != null) p.setNoteGroup(gid);
          if (p.getChildrenSize()) page.append(p);
        }
      }
      if (!page.getChildrenSize()) page.append($createParagraphNode());   // an entry-less page keeps one empty entry to type in
      parent.append(page);
    } else if (b.type === 'sympage') {
      const auto = b.auto === true && !(Array.isArray(b.entries) && b.entries.length);
      const page = $createSymPageNode(b.heading || '', auto);
      const entries = (Array.isArray(b.entries) ? b.entries : []).filter((e) => e && typeof e === 'object');
      $fillSymPage(page, auto ? [] : entries);
      page.setSig(JSON.stringify(auto ? [] : $symNodeEntries(page)));
      parent.append(page);
    } else if (b.type === 'box' || b.type === 'sidebar') {
      const sidebar = $createSidebarNode(b.title || '');
      if (b.id || b.render) sidebar.setSource(b);
      if (b.boxLines === false) sidebar.setFmt({ ...(fmtOf(sidebar) || {}), noBoxLines: true });
      if (b.boxColor) sidebar.setFmt({ ...(fmtOf(sidebar) || {}), boxColor: b.boxColor });   // K7
      fmtFromBlock(sidebar, b, FMT_PBB_KEYS);
      if (Array.isArray(b.blocks) && b.blocks.length) {
        for (const cb of b.blocks) appendBlock(sidebar, cb);         // same rules inside a sidebar, nested sidebars too (A26)
      } else if (b.text) {
        const p = $createParagraphNode();
        fillFromBlock(p, b);
        if (p.getChildrenSize()) sidebar.append(p);
      }
      if (sidebar.getChildrenSize()) parent.append(sidebar);
    } else if (b.type === 'table') {
      // A table the source did not mark keeps 'auto' (columns when they fit, else the
      // listed / paragraph fallback) — it was forced to spatial on load (A26).
      const tableNode = $createTableNode(b.headers || [], b.rows || [], b.format || 'auto', b.title ?? null, b.titlePosition || 'in-box', b.headerGroups || null);
      // K3: printAlign (read from the source file) and columnAlign (the transcriber's own
      // override) both carried straight through — see document.mjs's numericAlignApplies.
      if (Array.isArray(b.printAlign) && b.printAlign.some(Boolean)) tableNode.setPrintAlign(b.printAlign);
      if (Array.isArray(b.columnAlign) && b.columnAlign.some(Boolean)) tableNode.setColumnAlign(b.columnAlign);
      // F-5: a caption / transcriber's note the model carries on the table itself.
      if (Array.isArray(b.subdivisionRows) && b.subdivisionRows.length) tableNode.setSubdivisionRows(b.subdivisionRows);
      if (b.subdivisionHeading != null && b.subdivisionHeading !== '') tableNode.setSubdivisionHeading(b.subdivisionHeading);
      if (b.caption != null && b.caption !== '') tableNode.setCaption(b.caption);
      if (b.guideDots === false) tableNode.setNoGuideDots(true);
      fmtFromBlock(tableNode, b, FMT_TABLE_KEYS);
      if (b.tabletn != null && b.tabletn !== '') {
        tableNode.setTabletn(b.tabletn);
        tableNode.setTabletnRender(b.tabletnRender);
      }
      parent.append(tableNode);
    } else if (b.type === 'math') {
      const latex = b.latex || (b.mathml ? safeMathmlToLatex(b.mathml) : '');
      const p = $createParagraphNode();
      if (latex || b.mathml) p.append($createMathNode(latex, b.mathml || null));
      else p.append($createTextNode('⟨equation⟩'));
      parent.append(p);
    } else if ((b.type === 'verse' || b.style === 'verse' || b.style === 'poem' || b.type === 'poem' || b.type === 'poetry') && Array.isArray(b.lines) && b.lines.length > 0) {
      for (const line of b.lines) {
        const p = $createBanaParagraphNode('poem');
        p.append($createTextNode(String(line)));
        parent.append(p);
      }
    } else if (b.type === 'footnote' && Array.isArray(b.blocks) && b.blocks.length > 1 && !b.segments && !(Array.isArray(b.lines) && b.lines.length)) {
      // #57c: a footnote of several paragraphs -> one footnote paragraph per paragraph, each carrying the note's id and kind (the
      // F-113 line-break join below, in fillFromBlock, gave the second paragraph no indent of its own and saved one <p> with <br/>).
      // buildModel marks the second and later ones `noteCont`, so the formatter lays the run out as ONE note and the save writes
      // one <note> with several <p> again (nimas-export.mjs's mergeNoteGroups).
      const paras = b.blocks.filter((cb) => cb && typeof cb === 'object');
      paras.forEach((cb, i) => {
        const one = { ...b, text: cb.text, segments: cb.segments };
        delete one.blocks;
        if (one.segments === undefined) delete one.segments;
        if (i > 0) delete one.continuation;
        if (i < paras.length - 1) delete one.continued;
        appendBlock(parent, one);
      });
    } else if (b.type === 'note' && Array.isArray(b.blocks) && b.blocks.length > 1) {
      // F-164: a multi-paragraph transcriber's note -> one note paragraph per source <p>, all
      // sharing a noteGroup so save/format treat them as one note again.
      const gid = ++noteGroupSeq;
      for (const cb of b.blocks) {
        const p = $createBanaParagraphNode('note');
        p.setNoteGroup(gid);
        fillFromBlock(p, cb);
        fmtFromBlock(p, b, FMT_NOTE_KEYS);   // note-level fields ride on every paragraph of the group
        if (b.render === 'required') p.setRender('required');
        if (b.kind === 'tabletn') p.setTabletn(true);
        if (p.getChildrenSize()) parent.append(p);
      }
    } else {
      const style = getBlockBanaStyle(b);
      const p = $createBanaParagraphNode(style);
      if (b.type === 'footnote' && b.id) p.setNote({ id: b.id, kind: b.kind });
      if (b.type === 'code' && !b.segments && b.text != null) {
        // keep the spaces and line breaks of a code block (fillFromBlock would collapse them)
        String(b.text).split('\n').forEach((part, k) => { if (k > 0) p.append($createLineBreakNode()); if (part) p.append($createTextNode(part)); });
      } else fillFromBlock(p, b);
      // A89: an empty paragraph saved on purpose (<p class="bana-empty"/>, read with keptEmpty; Paul 2 Oct 2026) comes back as one, holding only a space as when typed, so buildModel keeps it. Not any empty paragraph: a new box's empty paragraph must stay empty, or emptying the box no longer removes it (test-empty-containers).
      if (b.type === 'para' && b.keptEmpty && !b.style && !p.getChildrenSize()) p.append($createTextNode(' '));
      fmtFromBlock(p, b, FMT_PARA_KEYS);
      if (b.type === 'xref') p.setFmt({ ...(p.getFmt() || {}), xref: true, xrefHeading: b.heading || null });   // F-104 cross-reference note
      if (b.continued || b.continuation) p.setPageTurn(b.continued && b.continuation ? 'both' : (b.continued ? 'continued' : 'continuation'));
      if (b.blocked) p.setBlocked(true);   // F-39 — BANA §1.9.3
      // A22 / A19-A21 Stage 7/9: an imported <prodnote render="required"> note block.
      if (b.type === 'note' && b.render === 'required') p.setRender('required');
      // F-5: a table's transcriber's note keeps its kind through the editor.
      if (b.type === 'note' && b.kind === 'tabletn') p.setTabletn(true);
      // A19/A21 Stage 2/9: a verse line read from a genuine <poem> (D5).
      if (b.fromPoem) p.setFromPoem(true);
      if (b.playVerse) p.setPlayVerse(true);   // verse drama (D5)
      if (b.poemId != null && (b.fromPoem || b.type === 'attribution')) p.setPoemId(b.poemId);   // #49: its poem
      if (b.poemRole && b.type === 'attribution') p.setPoemRole(b.poemRole);   // #49: a poem's author / byline
      // A42: a verse line read from a bare <linegroup>/<stanza> (no <poem> wrapper) must save
      // back without inventing one — see nimas-export.mjs's renderPoemRun's wrapInPoem flag.
      if (b.bareLinegroup) p.setBareLinegroup(true).setBareLinegroupId(b.bareLinegroupId != null ? b.bareLinegroupId : null);
      // A35: a verse line read from a genuine source <line> element (not D5's bare verse drama).
      if (b.fromLineTag) p.setFromLineTag(true);
      // A19/A21 Stage 5/9: a generic <div class="…"> wrapper (see parse.mjs's walk()).
      if (b.divClass) { p.setDivClass(b.divClass); p.setDivId(b.divId != null ? b.divId : null); }
      // A35/A40: a run of blocks from one source <blockquote> that needed the run mechanism (see
      // parse.mjs's tag==='blockquote' branch). Gate on blockquoteId (any run), not
      // fromBlockquoteLines (only the A35 subset that also had a <line>).
      if (b.blockquoteId != null) {
        p.setBlockquoteId(b.blockquoteId);
        if (b.fromBlockquoteLines) p.setFromBlockquoteLines(true);
        if (b.blockquoteClass) p.setBlockquoteClass(b.blockquoteClass);
      }
      parent.append(p);
    }
  }

  // X7 (Paul, 5 Dec 2026): proofreader comments. A copy of the model gets each block's comments as marker characters in its text
  // (format/comment-marks.mjs); the nodes are built from that copy as ever, and then each marker comes out of its text node again, the text
  // between a comment's start and end carrying it in its style (--emboss-comment). Tables keep none: their cells are not text nodes.
  function withCommentMarkers(model) {
    if (!model || !modelHasCommentRanges(model)) return model;
    let copy;
    try { copy = structuredClone(model); } catch { return model; }
    (function dropInTables(o) {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(dropInTables); return; }
      if (o.type === 'table') { (function strip(x) { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(strip); return; } delete x.comments; Object.values(x).forEach(strip); })(o); return; }
      Object.values(o).forEach(dropInTables);
    })(copy.blocks);
    injectCommentMarkers(copy.blocks);
    return copy;
  }
  function $applyCommentMarkers(root) {
    let open = new Set(), parentKey = null;
    for (const node of root.getAllTextNodes()) {
      const pk = node.getParent() ? node.getParent().getKey() : null;
      if (pk !== parentKey) { open = new Set(); parentKey = pk; }
      const text = node.getTextContent();
      COMMENT_MARKER_RE.lastIndex = 0;
      if (!COMMENT_MARKER_RE.test(text)) {
        COMMENT_MARKER_RE.lastIndex = 0;
        if (open.size) node.setStyle(withCommentIds(node.getStyle(), [...commentIdsOfStyle(node.getStyle()), ...open]));
        continue;
      }
      COMMENT_MARKER_RE.lastIndex = 0;
      // split the node at every marker (each marker its own piece), then drop the marker pieces
      const cuts = [];
      let i = 0;
      for (const ch of text) { if (readCommentMarker(ch)) cuts.push(i, i + ch.length); i += ch.length; }
      const pieces = node.splitText(...cuts.filter((c) => c > 0 && c < text.length));
      for (const p of pieces) {
        const pt = p.getTextContent();
        const r = pt.length <= 2 && [...pt].length === 1 ? readCommentMarker(pt) : null;
        if (r) { if (r.edge === 'start') open.add(r.id); else open.delete(r.id); p.remove(); continue; }
        if (open.size) p.setStyle(withCommentIds(p.getStyle(), [...commentIdsOfStyle(p.getStyle()), ...open]));
      }
    }
  }
  function modelToLexical(model) {
    window.modelToLexical = modelToLexical;
    clearTranslationCache();
    const built = withCommentMarkers(model);
    editor.update(() => {
      const root = $getRoot();
      root.clear();
      for (const b of (built.blocks || [])) appendBlock(root, b);
      if (built !== model) $applyCommentMarkers(root);   // X7
      if (!root.getFirstChild()) root.append($createParagraphNode());
    }, { discrete: true });
    if (typeof onModelLoaded === 'function') { try { onModelLoaded(model); } catch (err) { console.warn('[comments] load:', err); } }
  }
  function setLoadingProgress(pct, msg, title) {
    const pctEl = $id('loadingPercent');
    const msgEl = $id('loadingMsg');
    const titleEl = $id('loadingTitle');
    const rounded = Math.min(100, Math.max(0, Math.round(pct)));
    if (pctEl) pctEl.textContent = `${rounded}%`;
    if (msg && msgEl) msgEl.textContent = msg;
    if (title && titleEl) titleEl.textContent = title;
  }

  function showLoading(title, msg) {
    const ov = $id('loadingOverlay');
    if (ov) {
      setLoadingProgress(10, msg || 'Reading document file…', title || 'Loading document…');
      ov.hidden = false;
    }
    if (editorEl) editorEl.setAttribute('aria-busy', 'true');
  }

  function hideLoading() {
    const ov = $id('loadingOverlay');
    if (ov) ov.hidden = true;
    if (editorEl) editorEl.removeAttribute('aria-busy');
  }

  let importing = false;
  async function importFile(file) {
    if (!file || importing) return;                             // a second drop while one is still parsing would clobber it
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext !== 'svg' && isDocumentDirty()) {
      const ok = window.confirm(t('messages.unsaved_load', 'You have unsaved changes. Loading a new file will replace your current document. Continue?'));
      if (!ok) return;
    }
    const big = ext !== 'svg' ? largeFileWarning(file.name, file.size) : null;   // a very large book asks first (A89 / A90)
    if (big && !window.confirm(largeFileQuestion(t, big))) return;
    importing = true;
    
    // Calculate equal step duration based on file size:
    // e.g. 50KB -> 500ms total (~50ms/step), 1.5MB -> 2000ms total (~200ms/step)
    const fileSize = (file && file.size) || 50000;
    const stepMs = Math.max(50, Math.min(220, Math.round(fileSize / 7000)));
    
    showLoading(t('loading.title') || `Loading ${file.name}…`, t('loading.reading_file') || 'Reading document file…');
    setLoadingProgress(10, t('loading.reading_file') || 'Reading document file…', t('loading.title') || `Loading ${file.name}…`);
    
    let currentPct = 10;
    let active = true;
    
    // Steady periodic timer that ticks in exact equal intervals:
    const timerId = setInterval(() => {
      if (!active) return;
      if (currentPct < 90) {
        currentPct += 10;
        let msg = t('loading.processing_elements') || 'Processing document…';
        if (currentPct <= 20) msg = t('loading.reading_payload') || 'Reading file payload…';
        else if (currentPct <= 40) msg = t('loading.parsing_structure') || 'Parsing document structure…';
        else if (currentPct <= 60) msg = t('loading.building_editor') || 'Building editor document…';
        else if (currentPct <= 80) msg = t('loading.translating_braille') || 'Translating & formatting braille…';
        else if (currentPct <= 90) msg = t('loading.finalizing') || 'Finalizing braille pages…';
        setLoadingProgress(currentPct, msg);
      }
    }, stepMs);

    try {
      if (reader.speaking) reader.stop();
      hideParseWarning();
      setStatus(t('app.import.importing', { name: file.name }));
      
      if (ext === 'svg') {
        const svgText = await file.text();
        insertGraphicDiagram(svgText, { title: file.name.replace(/\.svg$/i, '') });
        active = false;
        clearInterval(timerId);
        setLoadingProgress(100, t('common.done') || 'Done');
        announce(t('app.import.svg_done', { name: file.name }));
        await new Promise((r) => setTimeout(r, 200));
        return;
      }
      
      // Read file payload
      const payload = BINARY_EXTS.has(ext) ? await file.arrayBuffer() : await file.text();
      await new Promise((r) => setTimeout(r, 10));
      
      // Parse file
      const model = await parseFile(file.name, payload);
      // A document Emboss saved empty (after Clear, say) opens as an empty document; any other file with nothing readable is an
      // error, as before (A89, the nightly random-action run: the reopened tab had kept its starting document instead).
      const embossSavedEmpty = model && !(model.blocks || []).length && typeof payload === 'string' && /<meta name="dc:Publisher" content="Emboss Braille Editor"/.test(payload);
      if (!model || (!(model.blocks || []).length && !embossSavedEmpty)) throw new Error('No readable content found in this file');
      await new Promise((r) => setTimeout(r, 10));
      
      // Build Lexical editor model
      setLoadedDocInfo(model);
      modelToLexical(model);
      const templateNote = await applyOpenedTemplate(model);   // X1: a document saved under a template reopens with its settings; an import starts with the active template's document options (before the braille is made, below)
      await new Promise((r) => setTimeout(r, 10));
      
      // Format to braille and render
      clearRenderTimer();
      await render();
      
      // Stop the timer and complete cleanly
      active = false;
      clearInterval(timerId);
      setLoadingProgress(100, t('loading.complete') || 'Formatting complete!');
      clearAutosaveSnapshot();   // loading a new document replaces whatever the old one's autosave backup held
      markDocumentClean();
      resetUndoHistory();
      announce(t('app.import.done', { name: file.name }));
      if (templateNote) announce(`${t('app.import.done', { name: file.name })} ${templateNote}`);   // X1: the same tick, so it replaces the line above and is read once
      if (model.warnings && model.warnings.length) {
        showParseWarning(t('app.import.notice', { message: model.warnings.join('; ') }));
      }
      // Hold at 100% for 200ms so user clearly sees 100% complete
      await new Promise((resolve) => setTimeout(resolve, 200));
    } catch (err) {
      active = false;
      clearInterval(timerId);
      console.error(err);
      const msg = String((err && err.message) || err);
      if (err && err.userFacing) {
        // A hard failure (password-protected, damaged, Word 6/95, not a Word file — see
        // parseDocxSniffed/doc.mjs's userError): the file could not be read at all, so nothing
        // was parsed and the current document is untouched. Show the reader's own plain message
        // as an error, not the "partial parse, continue editing" wording — that would wrongly
        // suggest the file was partly loaded.
        setStatus(t('app.import.failed_status', { message: msg }));
        showParseWarning(msg, true);
        announce(t('app.import.failed', { name: file.name, message: msg }));
      } else {
        setStatus(t('app.import.notice_status', { message: msg }));
        showParseWarning(t('app.import.partial', { name: file.name, message: msg.replace(/\.\s*$/, '') }));
        announce(t('app.import.notice_status', { message: msg }));
      }
    } finally {
      active = false;
      clearInterval(timerId);
      importing = false;
      hideLoading();
    }
  }
  return { importFile, modelToLexical, appendBlock, getImporting: () => importing };   // appendBlock: WL2 (a table turned into a list) builds its nodes the way a loaded document does
}
