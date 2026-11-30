// ---- Prototype patches on Lexical's own nodes: BANA / UKAAF style metadata, the optional formatter fields (fmt), the list-marker plan ----
// What the editor adds to Lexical's ParagraphNode, HeadingNode, ListNode, ListItemNode and QuoteNode: the BANA style and page-turn / note / poem / div / blockquote
// metadata (getBanaStyle ... setBlockquoteClass), their clone / DOM / JSON paths, the per-node `fmt` object (cleanFmt, installFmt, the FMT_*_KEYS buckets, fmtOf,
// fmtToBlock, fmtFromBlock), the print markers of a list (G8: listGroups, planListMarkers, listItemsForPlan), the "Computer code" Enter rule, and $createBanaParagraphNode.
// Moved out of editor.mjs unchanged apart from the changes named below (R33 step 22, docs/editor-split-plan.md section 26; Paul's decision D-R7, 29 Nov 2026).
// The patches run when this module is first imported, which is before editor.mjs's own body (they ran at old line 457 of its body): nothing in editor.mjs's body before that line created a node,
// called a patched method or read what they set (docs/editor-split-plan.md section 26), and editor.mjs imports this module before editor-nodes.mjs and before createEditor.
// R33 step 24 (section 28; D-R7, 30 Nov 2026) added the last of the patches to the end of this module: the ListItemNode.prototype ones (Enter in a list item, keepGroupFmtOnRemove, the remove / replace wrappers), unchanged. They use only
// $isListItemNode and fmtOf from this module, and nothing in editor.mjs's body before their old line created a ListItemNode or called one of the three methods (checked: no list item exists until a document is loaded).
// Needs nothing from editor.mjs: it imports Lexical, the NIMAS marker helpers and the field registry directly. Not here: refreshListMarkers (it reads `editor`), which stays in editor.mjs and imports
// the planning functions from here.
// Changed beyond the move: `export` in front of the names editor.mjs or editor-nodes.mjs use; the three one-line tests $isTextNode, $isListItemNode (old lines 20 and 23) and $isLineBreakNode (old 2548)
// moved here with their text unchanged, because the patches use them and editor.mjs imports them back.

import { ParagraphNode, HeadingNode, QuoteNode, ListNode, ListItemNode, TextNode, $createParagraphNode, $createHeadingNode, $createListNode, $createListItemNode, $isRangeSelection } from '/web/editor/vendor-lexical.mjs';
import { isBulletMarker, bulletName, synthesizeOrderedMarker } from '/input/nimas-export.mjs';
import { FMT_OFF as REGISTRY_FMT_OFF, fmtKeysFor, fmtOffKeys } from '/format/field-registry.mjs';

export const $isTextNode = (n) => n instanceof TextNode;
export const $isListItemNode = (n) => n instanceof ListItemNode;
export const $isLineBreakNode = (n) => !!n && typeof n.getType === 'function' && n.getType() === 'linebreak';

// BANA / UKAAF style metadata prototype extensions on core Lexical nodes
ParagraphNode.prototype.getBanaStyle = function() { return this.getLatest().__banaStyle || null; };
ParagraphNode.prototype.setBanaStyle = function(s) { this.getWritable().__banaStyle = s || null; return this; };
// A paragraph the source split around a print page turn: 'continued' = the page turn follows
// it, 'continuation' = it resumes after one (formatted from cell 1, BANA §1.11.3 / B004 §8).
// The NIMAS exporter rejoins the pieces into one <p> with the <pagenum> inline.
ParagraphNode.prototype.getPageTurn = function() { return this.getLatest().__pageTurn || null; };
ParagraphNode.prototype.setPageTurn = function(v) { this.getWritable().__pageTurn = v || null; return this; };
// F-39 — BANA Formats §1.9.3: a per-paragraph "blocked" (1-1 margins) flag, alongside the
// paragraph's own banaStyle (a plain body paragraph can be blocked; a quote/attribution/etc.
// paragraph ignores this flag entirely — see document.mjs formatPara's own comment). Toggled
// by the "Blocked Paragraph" toolbar button (btnBlockedPara), not the blockStyle dropdown.
ParagraphNode.prototype.getBlocked = function() { return !!this.getLatest().__blocked; };
ParagraphNode.prototype.setBlocked = function(v) { this.getWritable().__blocked = !!v; return this; };
// A footnote paragraph keeps its note id (the target of note references, A5) and kind.
ParagraphNode.prototype.getNote = function() { return this.getLatest().__note || null; };
ParagraphNode.prototype.setNote = function(v) { this.getWritable().__note = v && v.id ? { id: String(v.id), kind: v.kind || null } : null; return this; };
// A22 / A19-A21 Stage 9: an *imported* <prodnote render="required"> (A19/A21 Stage 7) keeps
// that value through the editor too — null means "not set", so the exporter's own D6 default
// ("optional") applies, exactly as for a transcriber's note block Emboss itself creates.
ParagraphNode.prototype.getRender = function() { return this.getLatest().__render || null; };
ParagraphNode.prototype.setRender = function(v) { this.getWritable().__render = v || null; return this; };
// F-5: a transcriber's note that belongs to a table (parse.mjs's parseTable pushes it as a
// standalone {type:'note', kind:'tabletn'} block right before the table). Both are the same
// "note" style in the editor, so without this flag the kind is lost on save and
// nimas-export.mjs's tableIndexForCaption can no longer see past the note to pair the table's
// caption with the table (the caption then saves as an orphan <imggroup><caption>) and the
// note loses class="tabletn". Only meaningful while the style is 'note'.
ParagraphNode.prototype.getTabletn = function() { return !!this.getLatest().__tabletn; };
ParagraphNode.prototype.setTabletn = function(v) { this.getWritable().__tabletn = !!v; return this; };
// A19/A21 Stage 2/9: a verse line's own <poem> provenance (parse.mjs's parsePoem/fromPoem) —
// only a line tagged fromPoem sweeps back into <poem>/<linegroup>/<line> on save; an untagged
// verse-styled paragraph (the bai-verse, verse drama, D5) is unaffected and
// keeps saving as <p class="bai-verse">.
ParagraphNode.prototype.getFromPoem = function() { return !!this.getLatest().__fromPoem; };
ParagraphNode.prototype.setFromPoem = function(v) { this.getWritable().__fromPoem = !!v; return this; };
// #49 (D14): which poem a line, stanza break, page turn, title or author belongs to (poemId, parse.mjs's parsePoem) and what a
// poem's own title / author / byline is (poemRole 'title' | 'author' | 'byline'), so a poem saved from the editor keeps its title and
// author inside its <poem> and two adjacent titled poems stay two, as when saved straight from the reader (nimas-export.mjs
// renderPoemRun). Carried on ParagraphNode, HeadingNode, BreakNode and PrintPageNode, the same way as bareLinegroupId.
ParagraphNode.prototype.getPoemId = function() { const n = this.getLatest().__poemId; return n != null ? n : null; };
ParagraphNode.prototype.setPoemId = function(v) { this.getWritable().__poemId = v != null ? v : null; return this; };
ParagraphNode.prototype.getPoemRole = function() { return this.getLatest().__poemRole || null; };
ParagraphNode.prototype.setPoemRole = function(v) { this.getWritable().__poemRole = v || null; return this; };
// A verse line of a play (D5: <p class="bai-verse">, block.playVerse): the formatter gives it BANA 14.6.1a's verse-play margins (runover
// in cell 5), not poetry's (cell 3). Dropped by the editor before 1 Oct 2026, so the editor brailled verse drama as poetry.
ParagraphNode.prototype.getPlayVerse = function() { return !!this.getLatest().__playVerse; };
ParagraphNode.prototype.setPlayVerse = function(v) { this.getWritable().__playVerse = !!v; return this; };
// A19/A21 Stage 5/9: a generic <div class="…"> parse.mjs could not attribute to a single block
// on its own — see parse.mjs's walk(), the "unknown container" branch's `tag === 'div' && cls`
// case. divId (a source-side sequence number, not shown or saved on its own) distinguishes two
// separate, adjacent, identically-classed <div>s from one <div>'s own contiguous content — see
// nimas-export.mjs's isDivClassBlock/renderDivRun.
ParagraphNode.prototype.getDivClass = function() { return this.getLatest().__divClass || null; };
ParagraphNode.prototype.setDivClass = function(v) { this.getWritable().__divClass = v || null; return this; };
ParagraphNode.prototype.getDivId = function() { const n = this.getLatest().__divId; return n != null ? n : null; };
ParagraphNode.prototype.setDivId = function(v) { this.getWritable().__divId = v != null ? v : null; return this; };
// A42: a verse line read from a bare <linegroup>/<stanza> (no <poem> wrapper in the source —
// see parse.mjs's parsePoem call sites and block.bareLinegroup) must save back without a
// newly-invented <poem> — see nimas-export.mjs's renderPoemRun's wrapInPoem flag. Same shape
// as divClass/divId: bareLinegroupId distinguishes two separate, adjacent bare linegroups
// (no stanza-break between them) from one linegroup's own contiguous content.
ParagraphNode.prototype.getBareLinegroup = function() { return !!this.getLatest().__bareLinegroup; };
ParagraphNode.prototype.setBareLinegroup = function(v) { this.getWritable().__bareLinegroup = !!v; return this; };
ParagraphNode.prototype.getBareLinegroupId = function() { const n = this.getLatest().__bareLinegroupId; return n != null ? n : null; };
ParagraphNode.prototype.setBareLinegroupId = function(v) { this.getWritable().__bareLinegroupId = v != null ? v : null; return this; };
// A35/A19-A21 Stage 9 shape: a verse line parsed from a genuine source <line> element (not
// D5's bare verse drama, <p class="bai-verse"> with no source <line> — see parse.mjs's
// fromLineTag note) must round-trip as <line>, not collapse to <p class="bai-verse">.
// blockquoteId (mirrors divClass/divId exactly) marks a run of blocks that came from one source
// <blockquote> that needed the run mechanism at all — either because its direct children mixed
// a <line> with other block content (A35, a quoted letter's salutation/signature lines alongside
// its body <p> — those blocks are additionally tagged fromBlockquoteLines) or simply because it
// had more than one block child (A40, e.g. a plain multi-paragraph quoted letter). The id (not
// either flag alone) distinguishes two separate, adjacent such blockquotes from one blockquote's
// own contiguous content; blockquoteClass (A40) is the source's own <blockquote class="…">, kept
// alongside — see nimas-export.mjs's isBlockquoteRunBlock/renderBlockquoteRun.
ParagraphNode.prototype.getFromLineTag = function() { return !!this.getLatest().__fromLineTag; };
ParagraphNode.prototype.setFromLineTag = function(v) { this.getWritable().__fromLineTag = !!v; return this; };
ParagraphNode.prototype.getFromBlockquoteLines = function() { return !!this.getLatest().__fromBlockquoteLines; };
ParagraphNode.prototype.setFromBlockquoteLines = function(v) { this.getWritable().__fromBlockquoteLines = !!v; return this; };
ParagraphNode.prototype.getBlockquoteId = function() { const n = this.getLatest().__blockquoteId; return n != null ? n : null; };
ParagraphNode.prototype.setBlockquoteId = function(v) { this.getWritable().__blockquoteId = v != null ? v : null; return this; };
// F-164 / BANA 3.2.1b: consecutive note paragraphs sharing a noteGroup are ONE transcriber's
// note (a <prodnote> with several <p>): one @.< ... @.> pair around the whole run, one
// <prodnote> on save (nimas-export.mjs's mergeNoteGroups). Same run idea as blockquoteId.
ParagraphNode.prototype.getNoteGroup = function() { const n = this.getLatest().__noteGroup; return n != null ? n : null; };
ParagraphNode.prototype.setNoteGroup = function(v) { this.getWritable().__noteGroup = v != null ? v : null; return this; };
ParagraphNode.prototype.getBlockquoteClass = function() { return this.getLatest().__blockquoteClass || null; };
ParagraphNode.prototype.setBlockquoteClass = function(v) { this.getWritable().__blockquoteClass = v || null; return this; };
const origParaClone = ParagraphNode.prototype.afterCloneFrom;
ParagraphNode.prototype.afterCloneFrom = function(prev) {
  if (origParaClone) origParaClone.call(this, prev);
  this.__banaStyle = prev.__banaStyle || null;
  this.__pageTurn = prev.__pageTurn || null;
  this.__note = prev.__note || null;
  this.__blocked = !!prev.__blocked;
  this.__render = prev.__render || null;
  this.__tabletn = !!prev.__tabletn;
  this.__fromPoem = !!prev.__fromPoem;
  this.__poemId = prev.__poemId != null ? prev.__poemId : null;
  this.__poemRole = prev.__poemRole || null;
  this.__playVerse = !!prev.__playVerse;
  this.__divClass = prev.__divClass || null;
  this.__divId = prev.__divId != null ? prev.__divId : null;
  this.__bareLinegroup = !!prev.__bareLinegroup;
  this.__bareLinegroupId = prev.__bareLinegroupId != null ? prev.__bareLinegroupId : null;
  this.__fromLineTag = !!prev.__fromLineTag;
  this.__fromBlockquoteLines = !!prev.__fromBlockquoteLines;
  this.__blockquoteId = prev.__blockquoteId != null ? prev.__blockquoteId : null;
  this.__blockquoteClass = prev.__blockquoteClass || null;
  this.__noteGroup = prev.__noteGroup != null ? prev.__noteGroup : null;
};
// #57c: Enter in a footnote paragraph that has a note id (at its end, or in the middle: Lexical then moves the rest into the new
// paragraph) makes a further paragraph of the SAME note, as Word does -- a footnote paragraph with the same id and kind -- rather than
// a body paragraph. buildModel marks it noteCont (markNoteParts), so it braille as the note's next paragraph and saves as its next
// <p>. The style menu still turns it into a body paragraph (a footnote with no id is not joined to the one above, so it stays apart).
const origParaInsertNewAfterNote = ParagraphNode.prototype.insertNewAfter;   // the "Computer code" Enter rule (#40) wraps this one in turn
ParagraphNode.prototype.insertNewAfter = function(...args) {
  const next = origParaInsertNewAfterNote.apply(this, args);
  const note = this.getNote();
  if (note && this.getBanaStyle() === 'footnote' && next && typeof next.setNote === 'function') next.setBanaStyle('footnote').setNote({ id: note.id, kind: note.kind });
  return next;
};
const origParaCreateDOM = ParagraphNode.prototype.createDOM;
ParagraphNode.prototype.createDOM = function(config) {
  const dom = origParaCreateDOM ? origParaCreateDOM.call(this, config) : document.createElement('p');
  const style = this.getBanaStyle();
  if (style && style !== 'body') {
    dom.classList.add(`bana-style-${style}`);
    dom.dataset.banaStyle = style;
  }
  const turn = this.getPageTurn();
  if (turn === 'continuation' || turn === 'both') dom.classList.add('bana-continuation');
  if (this.getBlocked()) dom.classList.add('bana-blocked');
  return dom;
};
const origParaUpdateDOM = ParagraphNode.prototype.updateDOM;
ParagraphNode.prototype.updateDOM = function(prevNode, dom, config) {
  let updated = origParaUpdateDOM ? origParaUpdateDOM.call(this, prevNode, dom, config) : false;
  const prevStyle = prevNode ? prevNode.getBanaStyle() : null;
  const nextStyle = this.getBanaStyle();
  if (prevStyle !== nextStyle) {
    if (prevStyle && prevStyle !== 'body') dom.classList.remove(`bana-style-${prevStyle}`);
    if (nextStyle && nextStyle !== 'body') {
      dom.classList.add(`bana-style-${nextStyle}`);
      dom.dataset.banaStyle = nextStyle;
    } else {
      delete dom.dataset.banaStyle;
    }
    updated = true;
  }
  const prevTurn = prevNode ? prevNode.getPageTurn() : null;
  const nextTurn = this.getPageTurn();
  if (prevTurn !== nextTurn) {
    dom.classList.toggle('bana-continuation', nextTurn === 'continuation' || nextTurn === 'both');
    updated = true;
  }
  const prevBlocked = prevNode ? prevNode.getBlocked() : false;
  const nextBlocked = this.getBlocked();
  if (prevBlocked !== nextBlocked) {
    dom.classList.toggle('bana-blocked', nextBlocked);
    updated = true;
  }
  return updated;
};
const origParaExportJSON = ParagraphNode.prototype.exportJSON;
ParagraphNode.prototype.exportJSON = function() {
  const json = origParaExportJSON ? origParaExportJSON.call(this) : {
    children: [],
    direction: this.getDirection(),
    format: this.getFormatType(),
    indent: this.getIndent(),
    type: 'paragraph',
    version: 1,
    textFormat: this.getTextFormat(),
    textStyle: this.getTextStyle(),
  };
  const style = this.getBanaStyle();
  if (style) json.banaStyle = style;
  const turn = this.getPageTurn();
  if (turn) json.pageTurn = turn;
  const note = this.getNote();
  if (note) json.note = note;
  if (this.getBlocked()) json.blocked = true;
  const render = this.getRender();
  if (render) json.render = render;
  if (this.getTabletn()) json.tabletn = true;
  if (this.getFromPoem()) json.fromPoem = true;
  if (this.getPoemId() != null) json.poemId = this.getPoemId();
  if (this.getPoemRole()) json.poemRole = this.getPoemRole();
  if (this.getPlayVerse()) json.playVerse = true;
  const divClass = this.getDivClass();
  if (divClass) { json.divClass = divClass; const divId = this.getDivId(); if (divId != null) json.divId = divId; }
  if (this.getBareLinegroup()) { json.bareLinegroup = true; const blgId = this.getBareLinegroupId(); if (blgId != null) json.bareLinegroupId = blgId; }
  if (this.getFromLineTag()) json.fromLineTag = true;
  if (this.getNoteGroup() != null) json.noteGroup = this.getNoteGroup();
  // A40: gate on blockquoteId (any run at all), not fromBlockquoteLines (only the A35 subset
  // that also had a <line>) — see the field comment above ParagraphNode's own getters.
  const bqId = this.getBlockquoteId();
  if (bqId != null) {
    json.blockquoteId = bqId;
    if (this.getFromBlockquoteLines()) json.fromBlockquoteLines = true;
    const bqClass = this.getBlockquoteClass();
    if (bqClass) json.blockquoteClass = bqClass;
  }
  return json;
};
const origParaUpdateFromJSON = ParagraphNode.prototype.updateFromJSON;
ParagraphNode.prototype.updateFromJSON = function(serializedNode) {
  const node = origParaUpdateFromJSON ? origParaUpdateFromJSON.call(this, serializedNode) : this;
  if (serializedNode?.banaStyle) node.setBanaStyle(serializedNode.banaStyle);
  if (serializedNode?.pageTurn) node.setPageTurn(serializedNode.pageTurn);
  if (serializedNode?.note) node.setNote(serializedNode.note);
  if (serializedNode?.blocked) node.setBlocked(true);
  if (serializedNode?.render) node.setRender(serializedNode.render);
  if (serializedNode?.tabletn) node.setTabletn(true);
  if (serializedNode?.fromPoem) node.setFromPoem(true);
  if (serializedNode?.poemId != null) node.setPoemId(serializedNode.poemId);
  if (serializedNode?.poemRole) node.setPoemRole(serializedNode.poemRole);
  if (serializedNode?.playVerse) node.setPlayVerse(true);
  if (serializedNode?.divClass) { node.setDivClass(serializedNode.divClass); node.setDivId(serializedNode.divId); }
  if (serializedNode?.bareLinegroup) { node.setBareLinegroup(true); node.setBareLinegroupId(serializedNode.bareLinegroupId); }
  if (serializedNode?.fromLineTag) node.setFromLineTag(true);
  if (serializedNode?.noteGroup != null) node.setNoteGroup(serializedNode.noteGroup);
  if (serializedNode?.blockquoteId != null) {
    node.setBlockquoteId(serializedNode.blockquoteId);
    if (serializedNode.fromBlockquoteLines) node.setFromBlockquoteLines(true);
    if (serializedNode.blockquoteClass) node.setBlockquoteClass(serializedNode.blockquoteClass);
  }
  return node;
};
// A node class's own static importJSON, or null. Lexical nodes declared with $config()
// inherit LexicalNode.importJSON, which always throws — calling that from a wrapper made
// every undo/redo drop the document from the first list onwards (G7).
const ownImportJSON = (Klass) => (Object.prototype.hasOwnProperty.call(Klass, 'importJSON') ? Klass.importJSON : null);
const origParaImportJSON = ownImportJSON(ParagraphNode);
ParagraphNode.importJSON = function(serializedNode) {
  const node = origParaImportJSON ? origParaImportJSON.call(this, serializedNode) : $createParagraphNode().updateFromJSON(serializedNode);
  if (serializedNode?.banaStyle) node.setBanaStyle(serializedNode.banaStyle);
  if (serializedNode?.pageTurn) node.setPageTurn(serializedNode.pageTurn);
  if (serializedNode?.note) node.setNote(serializedNode.note);
  if (serializedNode?.blocked) node.setBlocked(true);
  if (serializedNode?.render) node.setRender(serializedNode.render);
  if (serializedNode?.tabletn) node.setTabletn(true);
  if (serializedNode?.fromPoem) node.setFromPoem(true);
  if (serializedNode?.poemId != null) node.setPoemId(serializedNode.poemId);
  if (serializedNode?.poemRole) node.setPoemRole(serializedNode.poemRole);
  if (serializedNode?.playVerse) node.setPlayVerse(true);
  if (serializedNode?.divClass) { node.setDivClass(serializedNode.divClass); node.setDivId(serializedNode.divId); }
  if (serializedNode?.bareLinegroup) { node.setBareLinegroup(true); node.setBareLinegroupId(serializedNode.bareLinegroupId); }
  if (serializedNode?.fromLineTag) node.setFromLineTag(true);
  if (serializedNode?.noteGroup != null) node.setNoteGroup(serializedNode.noteGroup);
  if (serializedNode?.blockquoteId != null) {
    node.setBlockquoteId(serializedNode.blockquoteId);
    if (serializedNode.fromBlockquoteLines) node.setFromBlockquoteLines(true);
    if (serializedNode.blockquoteClass) node.setBlockquoteClass(serializedNode.blockquoteClass);
  }
  return node;
};

ListNode.prototype.getBanaStyle = function() { return this.getLatest().__banaStyle || null; };
ListNode.prototype.setBanaStyle = function(s) { this.getWritable().__banaStyle = s || null; return this; };
ListNode.prototype.getListKind = function() { return this.getLatest().__listKind || null; };
ListNode.prototype.setListKind = function(k) { this.getWritable().__listKind = k || null; return this; };
const origListClone = ListNode.prototype.afterCloneFrom;
ListNode.prototype.afterCloneFrom = function(prev) {
  if (origListClone) origListClone.call(this, prev);
  this.__banaStyle = prev.__banaStyle || null;
  this.__listKind = prev.__listKind || null;
};
const origListCreateDOM = ListNode.prototype.createDOM;
ListNode.prototype.createDOM = function(config) {
  const dom = origListCreateDOM ? origListCreateDOM.call(this, config) : document.createElement(this.getListType() === 'number' ? 'ol' : 'ul');
  const style = this.getListKind() || this.getBanaStyle();
  if (style) {
    dom.classList.add(`bana-style-${style}`);
    if (style === 'plain' || style === 'toc' || style === 'glossary') dom.classList.add('emboss-plain-list');
    dom.dataset.banaStyle = style;
  }
  return dom;
};
const origListUpdateDOM = ListNode.prototype.updateDOM;
ListNode.prototype.updateDOM = function(prevNode, dom, config) {
  let updated = origListUpdateDOM ? origListUpdateDOM.call(this, prevNode, dom, config) : false;
  const prevStyle = prevNode ? (prevNode.getListKind() || prevNode.getBanaStyle()) : null;
  const nextStyle = this.getListKind() || this.getBanaStyle();
  if (prevStyle !== nextStyle) {
    if (prevStyle) {
      dom.classList.remove(`bana-style-${prevStyle}`);
      dom.classList.remove('emboss-plain-list');
    }
    if (nextStyle) {
      dom.classList.add(`bana-style-${nextStyle}`);
      if (nextStyle === 'plain' || nextStyle === 'toc' || nextStyle === 'glossary') dom.classList.add('emboss-plain-list');
      dom.dataset.banaStyle = nextStyle;
    } else {
      delete dom.dataset.banaStyle;
    }
    updated = true;
  }
  return updated;
};
const origListExportJSON = ListNode.prototype.exportJSON;
ListNode.prototype.exportJSON = function() {
  const json = origListExportJSON ? origListExportJSON.call(this) : {
    children: [],
    direction: this.getDirection(),
    format: this.getFormatType(),
    indent: this.getIndent(),
    type: 'list',
    version: 1,
    listType: this.getListType(),
    start: this.getStart(),
    tag: this.getTag(),
  };
  const style = this.getBanaStyle();
  if (style) json.banaStyle = style;
  const kind = this.getListKind();
  if (kind) json.listKind = kind;
  return json;
};
const origListUpdateFromJSON = ListNode.prototype.updateFromJSON;
ListNode.prototype.updateFromJSON = function(serializedNode) {
  const node = origListUpdateFromJSON ? origListUpdateFromJSON.call(this, serializedNode) : this;
  if (serializedNode?.banaStyle) node.setBanaStyle(serializedNode.banaStyle);
  if (serializedNode?.listKind) node.setListKind(serializedNode.listKind);
  return node;
};
const origListImportJSON = ownImportJSON(ListNode);
ListNode.importJSON = function(serializedNode) {
  const node = origListImportJSON ? origListImportJSON.call(this, serializedNode) : $createListNode(serializedNode?.listType, serializedNode?.start).updateFromJSON(serializedNode);
  if (serializedNode?.banaStyle) node.setBanaStyle(serializedNode.banaStyle);
  if (serializedNode?.listKind) node.setListKind(serializedNode.listKind);
  return node;
};

ListItemNode.prototype.getPage = function() { return this.getLatest().__page || null; };
ListItemNode.prototype.setPage = function(p) { this.getWritable().__page = p || null; return this; };
// A36: a TOC/index page number that was itself a link (parse.mjs's pageColumnHref) — kept
// alongside the plain page number, same shape as getPage/setPage, so a save can put the href
// back around the visible number (see nimas-export.mjs's toc/index list-item cases).
ListItemNode.prototype.getPageHref = function() { return this.getLatest().__pageHref || null; };
ListItemNode.prototype.setPageHref = function(h) { this.getWritable().__pageHref = h || null; return this; };
// The print marker a loaded item had ("3.", "b)") — kept so braille and the save follow print
// (A26); items typed in the editor have none and are numbered by position.
export const NO_MARKER = '\u0000';                    // a loaded item that had no print marker
ListItemNode.prototype.getMarker = function() { return this.getLatest().__marker || null; };
// A literal bullet the print text starts with ("• ") is hidden in the editor (the list shows
// its own) but kept here and put back on save, so the text is not changed (A26).
ListItemNode.prototype.getBulletPrefix = function() { return this.getLatest().__bulletPrefix || null; };
ListItemNode.prototype.setBulletPrefix = function(p) { this.getWritable().__bulletPrefix = p ? (typeof p === 'string' ? { text: p, tf: 0 } : p) : null; return this; };
ListItemNode.prototype.setMarker = function(m) { this.getWritable().__marker = m || null; return this; };
ListItemNode.prototype.getLevel = function() {
  const latest = this.getLatest();
  if (latest.__level != null) return latest.__level;
  if (latest.__indent != null) return latest.__indent;
  return 0;
};
ListItemNode.prototype.setLevel = function(lvl) {
  const n = (lvl | 0) || 0;
  const w = this.getWritable();
  w.__level = n;
  w.__indent = n;
  return this;
};
ListItemNode.prototype.getBanaStyle = function() { return this.getLatest().__banaStyle || null; };
ListItemNode.prototype.setBanaStyle = function(s) { this.getWritable().__banaStyle = s || null; return this; };
const origItemClone = ListItemNode.prototype.afterCloneFrom;
ListItemNode.prototype.afterCloneFrom = function(prev) {
  if (origItemClone) origItemClone.call(this, prev);
  this.__banaStyle = prev.__banaStyle || null;
  this.__page = prev.__page || null;
  this.__pageHref = prev.__pageHref || null;
  this.__marker = prev.__marker || null;
  this.__bulletPrefix = prev.__bulletPrefix || null;
  this.__level = prev.__level != null ? prev.__level : (prev.__indent != null ? prev.__indent : null);
};
const origItemCreateDOM = ListItemNode.prototype.createDOM;
ListItemNode.prototype.createDOM = function(config) {
  const dom = origItemCreateDOM ? origItemCreateDOM.call(this, config) : document.createElement('li');
  const style = this.getBanaStyle();
  if (style) {
    dom.classList.add(`bana-style-${style}`);
    dom.dataset.banaStyle = style;
  }
  const page = this.getPage();
  if (page) dom.dataset.page = String(page);
  const pageHref = this.getPageHref();
  if (pageHref) dom.dataset.pageHref = String(pageHref);
  const lvl = this.getLevel();
  if (lvl) dom.dataset.level = String(lvl);
  return dom;
};
const origItemUpdateDOM = ListItemNode.prototype.updateDOM;
ListItemNode.prototype.updateDOM = function(prevNode, dom, config) {
  let updated = origItemUpdateDOM ? origItemUpdateDOM.call(this, prevNode, dom, config) : false;
  const prevStyle = prevNode ? prevNode.getBanaStyle() : null;
  const nextStyle = this.getBanaStyle();
  if (prevStyle !== nextStyle) {
    if (prevStyle) dom.classList.remove(`bana-style-${prevStyle}`);
    if (nextStyle) {
      dom.classList.add(`bana-style-${nextStyle}`);
      dom.dataset.banaStyle = nextStyle;
    } else {
      delete dom.dataset.banaStyle;
    }
    updated = true;
  }
  const prevPage = prevNode ? prevNode.getPage() : null;
  const nextPage = this.getPage();
  if (prevPage !== nextPage) {
    if (nextPage) dom.dataset.page = String(nextPage);
    else delete dom.dataset.page;
    updated = true;
  }
  const prevPageHref = prevNode ? prevNode.getPageHref() : null;
  const nextPageHref = this.getPageHref();
  if (prevPageHref !== nextPageHref) {
    if (nextPageHref) dom.dataset.pageHref = String(nextPageHref);
    else delete dom.dataset.pageHref;
    updated = true;
  }
  // prevNode.getLatest() is the new node, so compare with what the DOM shows (Tab / Shift+Tab changed only the level).
  const nextLvl = this.getLevel();
  if ((Number(dom.dataset.level) || 0) !== nextLvl) {
    if (nextLvl) dom.dataset.level = String(nextLvl);
    else delete dom.dataset.level;
  }
  return updated;
};
const origItemExportJSON = ListItemNode.prototype.exportJSON;
ListItemNode.prototype.exportJSON = function() {
  const json = origItemExportJSON ? origItemExportJSON.call(this) : {
    children: [],
    direction: this.getDirection(),
    format: this.getFormatType(),
    indent: this.getIndent(),
    type: 'listitem',
    version: 1,
    checked: this.getChecked(),
    value: this.getValue(),
  };
  const style = this.getBanaStyle();
  if (style) json.banaStyle = style;
  const page = this.getPage();
  if (page != null) json.page = page;
  const pageHref = this.getPageHref();
  if (pageHref != null) json.pageHref = pageHref;
  const marker = this.getMarker();
  if (marker) json.marker = marker;
  const bullet = this.getBulletPrefix();
  if (bullet) json.bulletPrefix = bullet;
  const level = this.getLevel();
  if (level != null && level !== 0) json.level = level;
  return json;
};
const origItemUpdateFromJSON = ListItemNode.prototype.updateFromJSON;
ListItemNode.prototype.updateFromJSON = function(serializedNode) {
  const node = origItemUpdateFromJSON ? origItemUpdateFromJSON.call(this, serializedNode) : this;
  if (serializedNode?.banaStyle) node.setBanaStyle(serializedNode.banaStyle);
  if (serializedNode?.page != null) node.setPage(serializedNode.page);
  if (serializedNode?.pageHref != null) node.setPageHref(serializedNode.pageHref);
  if (serializedNode?.marker) node.setMarker(serializedNode.marker);
  if (serializedNode?.bulletPrefix) node.setBulletPrefix(serializedNode.bulletPrefix);
  if (serializedNode?.level != null) node.setLevel(serializedNode.level);
  return node;
};
const origItemImportJSON = ownImportJSON(ListItemNode);
ListItemNode.importJSON = function(serializedNode) {
  const node = origItemImportJSON ? origItemImportJSON.call(this, serializedNode) : $createListItemNode(serializedNode?.checked).updateFromJSON(serializedNode);
  if (serializedNode?.banaStyle) node.setBanaStyle(serializedNode.banaStyle);
  if (serializedNode?.page != null) node.setPage(serializedNode.page);
  if (serializedNode?.pageHref != null) node.setPageHref(serializedNode.pageHref);
  if (serializedNode?.marker) node.setMarker(serializedNode.marker);
  if (serializedNode?.bulletPrefix) node.setBulletPrefix(serializedNode.bulletPrefix);
  if (serializedNode?.level != null) node.setLevel(serializedNode.level);
  return node;
};

HeadingNode.prototype.getBanaStyle = function() { return this.getLatest().__banaStyle || null; };
HeadingNode.prototype.setBanaStyle = function(s) { this.getWritable().__banaStyle = s || null; return this; };
// #49: a poem's own title (poemRole 'title', poemId), as on ParagraphNode
HeadingNode.prototype.getPoemId = function() { const n = this.getLatest().__poemId; return n != null ? n : null; };
HeadingNode.prototype.setPoemId = function(v) { this.getWritable().__poemId = v != null ? v : null; return this; };
HeadingNode.prototype.getPoemRole = function() { return this.getLatest().__poemRole || null; };
HeadingNode.prototype.setPoemRole = function(v) { this.getWritable().__poemRole = v || null; return this; };
// Import fix list #57b (Paul, 1 Oct 2026: "the editor should keep the title as its own type"): the document title (a Word/ODT/RTF Title
// with its Subtitle, Markdown's first heading) is a `title` block to the readers — formatTitle centres each line of it — so a heading
// that came from one carries this flag (always an h1). A new heading made by the style menu is a fresh node and so is not a title.
HeadingNode.prototype.getIsTitle = function() { return !!this.getLatest().__isTitle; };
HeadingNode.prototype.setIsTitle = function(v) { this.getWritable().__isTitle = !!v; return this; };
const origHeadingClone = HeadingNode.prototype.afterCloneFrom;
HeadingNode.prototype.afterCloneFrom = function(prev) {
  if (origHeadingClone) origHeadingClone.call(this, prev);
  this.__banaStyle = prev.__banaStyle || null;
  this.__poemId = prev.__poemId != null ? prev.__poemId : null;
  this.__poemRole = prev.__poemRole || null;
  this.__isTitle = !!prev.__isTitle;
};
const origHeadingCreateDOM = HeadingNode.prototype.createDOM;
HeadingNode.prototype.createDOM = function(config) {
  const dom = origHeadingCreateDOM ? origHeadingCreateDOM.call(this, config) : document.createElement(this.getTag());
  const style = this.getBanaStyle();
  if (style && style !== 'body') {
    dom.classList.add(`bana-style-${style}`);
    dom.dataset.banaStyle = style;
  }
  return dom;
};
const origHeadingUpdateDOM = HeadingNode.prototype.updateDOM;
HeadingNode.prototype.updateDOM = function(prevNode, dom, config) {
  let updated = origHeadingUpdateDOM ? origHeadingUpdateDOM.call(this, prevNode, dom, config) : false;
  const prevStyle = prevNode ? prevNode.getBanaStyle() : null;
  const nextStyle = this.getBanaStyle();
  if (prevStyle !== nextStyle) {
    if (prevStyle && prevStyle !== 'body') dom.classList.remove(`bana-style-${prevStyle}`);
    if (nextStyle && nextStyle !== 'body') {
      dom.classList.add(`bana-style-${nextStyle}`);
      dom.dataset.banaStyle = nextStyle;
    } else {
      delete dom.dataset.banaStyle;
    }
    updated = true;
  }
  return updated;
};
const origHeadingExportJSON = HeadingNode.prototype.exportJSON;
HeadingNode.prototype.exportJSON = function() {
  const json = origHeadingExportJSON ? origHeadingExportJSON.call(this) : {
    children: [],
    direction: this.getDirection(),
    format: this.getFormatType(),
    indent: this.getIndent(),
    type: 'heading',
    version: 1,
    tag: this.getTag(),
  };
  const style = this.getBanaStyle();
  if (style) json.banaStyle = style;
  if (this.getPoemId() != null) json.poemId = this.getPoemId();
  if (this.getPoemRole()) json.poemRole = this.getPoemRole();
  if (this.getIsTitle()) json.isTitle = true;
  return json;
};
const origHeadingUpdateFromJSON = HeadingNode.prototype.updateFromJSON;
HeadingNode.prototype.updateFromJSON = function(serializedNode) {
  const node = origHeadingUpdateFromJSON ? origHeadingUpdateFromJSON.call(this, serializedNode) : this;
  if (serializedNode?.banaStyle) node.setBanaStyle(serializedNode.banaStyle);
  if (serializedNode?.poemId != null) node.setPoemId(serializedNode.poemId);
  if (serializedNode?.poemRole) node.setPoemRole(serializedNode.poemRole);
  if (serializedNode?.isTitle) node.setIsTitle(true);
  return node;
};
const origHeadingImportJSON = ownImportJSON(HeadingNode);
HeadingNode.importJSON = function(serializedNode) {
  const node = origHeadingImportJSON ? origHeadingImportJSON.call(this, serializedNode) : $createHeadingNode(serializedNode?.tag || 'h1').updateFromJSON(serializedNode);
  if (serializedNode?.banaStyle) node.setBanaStyle(serializedNode.banaStyle);
  if (serializedNode?.poemId != null) node.setPoemId(serializedNode.poemId);
  if (serializedNode?.poemRole) node.setPoemRole(serializedNode.poemRole);
  if (serializedNode?.isTitle) node.setIsTitle(true);
  return node;
};

// Optional BANA formatter fields (see nimas-export.mjs's BANA_FLAG_FIELDS for the DTBook forms) live on
// the node as ONE plain object, `fmt` — only set (truthy) keys are stored, so a node without any is
// exactly as before. It follows the same paths as every other node field: clone, the DOM (data-bana-fmt,
// so a change re-renders), exportJSON/importJSON (undo history, editor-state snapshots) and the
// model <-> node conversion (fmtToBlock / fmtFromBlock below).
export const cleanFmt = (o) => {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) if (v !== undefined && v !== null && v !== false && v !== '' && !(Array.isArray(v) && !v.length)) out[k] = v;
  return Object.keys(out).length ? out : null;
};
export function installFmt(Klass) {
  const P = Klass.prototype;
  P.getFmt = function() { return this.getLatest().__fmt || null; };
  P.setFmt = function(o) { this.getWritable().__fmt = cleanFmt(o); return this; };
  const oc = P.afterCloneFrom;
  P.afterCloneFrom = function(prev) { if (oc) oc.call(this, prev); this.__fmt = prev.__fmt ? { ...prev.__fmt } : null; };
  const od = P.createDOM;
  P.createDOM = function(config) {
    const dom = od.call(this, config);
    const f = this.getFmt();
    if (f) dom.dataset.banaFmt = Object.keys(f).join(' ');
    return dom;
  };
  const ou = P.updateDOM;
  P.updateDOM = function(prevNode, dom, config) {
    let updated = ou.call(this, prevNode, dom, config);
    const a = prevNode ? prevNode.getFmt() : null, b = this.getFmt();
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      if (b) dom.dataset.banaFmt = Object.keys(b).join(' '); else delete dom.dataset.banaFmt;
      updated = true;
    }
    return updated;
  };
  const oe = P.exportJSON;
  P.exportJSON = function() { const json = oe.call(this); const f = this.getFmt(); if (f) json.fmt = { ...f }; return json; };
  const ouf = P.updateFromJSON;
  P.updateFromJSON = function(serializedNode) { const node = ouf.call(this, serializedNode); if (serializedNode?.fmt) node.setFmt(serializedNode.fmt); return node; };
  const oi = Klass.importJSON;
  Klass.importJSON = function(serializedNode) { const node = oi.call(this, serializedNode); if (serializedNode?.fmt) node.setFmt(serializedNode.fmt); return node; };
}
[ParagraphNode, HeadingNode, ListNode, ListItemNode].forEach(installFmt);
// Which optional formatter fields each kind of node keeps in its fmt: DERIVED from format/field-registry.mjs (each
// field's `carry` list), so the editor, the save format and the dialog cannot drift apart. Buckets: a heading, a list,
// a list item, any paragraph (body / verse / speaker / note / footnote / code), the note-level fields repeated on every
// paragraph of a note group, a print page change, a table, and the page-break-only nodes (box, picture, tactile graphic).
export const FMT_HEADING_KEYS = fmtKeysFor('heading');
export const FMT_CODE_KEYS = fmtKeysFor('code');             // dotLocator / keepSpaces / spaceLetters: the paragraph is a code block
export const FMT_LIST_KEYS = fmtKeysFor('list');
export const FMT_ITEM_KEYS = fmtKeysFor('item');
export const FMT_PARA_KEYS = fmtKeysFor('para');
export const FMT_NOTE_KEYS = fmtKeysFor('note');
export const FMT_PAGENUM_KEYS = fmtKeysFor('pagenum');
export const FMT_TABLE_KEYS = fmtKeysFor('table');
export const FMT_PBB_KEYS = fmtKeysFor('pbb');   // a box, a picture or a tactile graphic
// A field whose explicit "off" (false) matters (repeatHeadings, continuedNote: an opt-out of a default) is kept as a marker,
// because fmt drops false values; it is turned back into false on the way to the model (registry `offMarker`).
const FMT_OFF_KEYS = fmtOffKeys();
const FMT_OFF = REGISTRY_FMT_OFF;
export const fmtOf = (node) => (node && typeof node.getFmt === 'function' ? node.getFmt() : null);

// ---- G8 stage 3: print markers of a (flat, level-tagged) list, per LEVEL and per sibling group ----
// A sibling group = the run of items at one level between two items of a shallower level. Its first item carries the
// group's `enum` (1/a/A/i/I) and `start` in fmt (same place parse/export put them). One pure function is used by the
// print view (data-marker), by save (nodeToBlocks) and by the chooser, so they cannot disagree.
export const LIST_DEFAULT_GLYPHS = ['•', '◦', '▪'];
export const LIST_ENUMS = ['1', 'a', 'A', 'i', 'I'];
const BULLET_NAME_GLYPH = { dot: '•', 'hollow square': '□', 'solid square': '■', 'hollow circle': '○', triangle: '▲', checkmark: '√' };
export const defaultEnumForLevel = (lvl) => (lvl === 1 ? 'a' : lvl === 2 ? 'i' : lvl === 3 ? 'A' : '1');
// Group index of every item: gi[i] = index of the first item of i's group; pos[i] = 0-based place in the group.
// An `empty` item takes a place without using one (save drops empty items, so numbering must not count them).
export function listGroups(items) {
  const n = items.length, gi = new Array(n), pos = new Array(n), first = [], cnt = [];
  for (let i = 0; i < n; i++) {
    const L = Math.max(0, Math.min(9, items[i].level | 0));
    if (first[L] == null) { first[L] = i; cnt[L] = 0; }
    gi[i] = first[L];
    pos[i] = cnt[L];
    if (!items[i].empty) cnt[L]++;
    for (let l = L + 1; l < 10; l++) first[l] = null;
  }
  return { gi, pos };
}
// items: [{ level, kept (li.getMarker(): null | NO_MARKER | text), fmt, empty }]; listType 'number' | 'bullet'.
// Returns [{ kind: 'none'|'ordered'|'bullet', text (what the print view shows), marker (what save stores for a typed item) }].
export function planListMarkers(items, listType, symbols) {
  const { gi, pos } = listGroups(items);
  const seq = Array.isArray(symbols) && symbols.length ? symbols : LIST_DEFAULT_GLYPHS;
  const levelGlyph = (lvl) => seq[Math.min(lvl, seq.length - 1)];
  const groupKind = new Map();
  items.forEach((it, i) => { if (it.kept && it.kept !== NO_MARKER && !groupKind.has(gi[i])) groupKind.set(gi[i], isBulletMarker(it.kept) ? 'bullet' : 'ordered'); });
  return items.map((it, i) => {
    const lvl = Math.max(0, Math.min(9, it.level | 0));
    const f = it.fmt || {};
    const g = groupKind.get(gi[i]) || (listType === 'bullet' ? 'bullet' : 'ordered');
    let kind = g;
    if (it.kept === NO_MARKER) kind = 'none';
    else if (it.kept) kind = isBulletMarker(it.kept) ? 'bullet' : 'ordered';
    if (kind === 'none') return { kind, text: '', marker: null };
    const explicit = (f.bullet && BULLET_NAME_GLYPH[bulletName(f.bullet)]) || (f.bulletMarker && f.bulletMarker !== '•' ? f.bulletMarker : null) || (it.kept && it.kept !== '•' && isBulletMarker(it.kept) ? it.kept : null);
    const glyph = explicit || levelGlyph(lvl);
    if (kind === 'bullet') return { kind, text: glyph, marker: explicit ? null : '•' };
    let text = it.kept;
    if (!text) {
      const gf = items[gi[i]].fmt || {};
      const en = LIST_ENUMS.includes(gf.enum) ? gf.enum : defaultEnumForLevel(lvl);
      const st = Math.max(1, Math.floor(Number(gf.start)) || 1);
      const n = st + pos[i];
      text = (!LIST_ENUMS.includes(gf.enum) && lvl >= 4) ? `(${n})` : synthesizeOrderedMarker(n, en);
    }
    return { kind, text: f.bullet && BULLET_NAME_GLYPH[bulletName(f.bullet)] ? `${glyph} ${text}` : text, marker: it.kept ? null : text };
  });
}
// Lexical list -> planListMarkers input (runs in an editor read/update).
// A list item's further paragraph (model item.blocks, see document.mjs formatItemBlocks) is a list line of its own in the
// editor, flagged fmt.itemCont: it shows no marker and takes no place in the numbering (planned as an empty, unmarked item).
export const isItemContLi = (li) => !!(fmtOf(li) || {}).itemCont;
export const listItemsForPlan = (list, emptyOf) => list.getChildren().filter($isListItemNode).map((li) => ({
  node: li, level: li.getLevel() || 0, kept: isItemContLi(li) ? NO_MARKER : li.getMarker(), fmt: fmtOf(li),
  empty: isItemContLi(li) || (emptyOf ? emptyOf(li) : li.getTextContent().trim() === '' && !li.getChildren().some((c) => typeof c.getType === 'function' && !['text', 'linebreak'].includes(c.getType()))),
}));
export function fmtToBlock(block, node, keys) {
  const f = fmtOf(node);
  if (f) for (const k of keys) if (f[k] != null) block[k] = f[k] === FMT_OFF && FMT_OFF_KEYS.includes(k) ? false : f[k];
  return block;
}
export function fmtFromBlock(node, b, keys) {
  const o = {};
  for (const k of keys) {
    if (b[k] === false && FMT_OFF_KEYS.includes(k)) o[k] = FMT_OFF;
    else if (b[k] != null && b[k] !== false && b[k] !== '') o[k] = b[k];
  }
  if (Object.keys(o).length) node.setFmt({ ...(fmtOf(node) || {}), ...o });
  return node;
}

QuoteNode.prototype.getBanaStyle = function() { return this.getLatest().__banaStyle || null; };
QuoteNode.prototype.setBanaStyle = function(s) { this.getWritable().__banaStyle = s || null; return this; };
const origQuoteClone = QuoteNode.prototype.afterCloneFrom;
QuoteNode.prototype.afterCloneFrom = function(prev) {
  if (origQuoteClone) origQuoteClone.call(this, prev);
  this.__banaStyle = prev.__banaStyle || null;
};
const origQuoteCreateDOM = QuoteNode.prototype.createDOM;
QuoteNode.prototype.createDOM = function(config) {
  const dom = origQuoteCreateDOM ? origQuoteCreateDOM.call(this, config) : document.createElement('blockquote');
  const style = this.getBanaStyle();
  if (style && style !== 'body') {
    dom.classList.add(`bana-style-${style}`);
    dom.dataset.banaStyle = style;
  }
  return dom;
};
const origQuoteUpdateDOM = QuoteNode.prototype.updateDOM;
QuoteNode.prototype.updateDOM = function(prevNode, dom, config) {
  let updated = origQuoteUpdateDOM ? origQuoteUpdateDOM.call(this, prevNode, dom, config) : false;
  const prevStyle = prevNode ? prevNode.getBanaStyle() : null;
  const nextStyle = this.getBanaStyle();
  if (prevStyle !== nextStyle) {
    if (prevStyle && prevStyle !== 'body') dom.classList.remove(`bana-style-${prevStyle}`);
    if (nextStyle && nextStyle !== 'body') {
      dom.classList.add(`bana-style-${nextStyle}`);
      dom.dataset.banaStyle = nextStyle;
    } else {
      delete dom.dataset.banaStyle;
    }
    updated = true;
  }
  return updated;
};
const origQuoteExportJSON = QuoteNode.prototype.exportJSON;
QuoteNode.prototype.exportJSON = function() {
  const json = origQuoteExportJSON ? origQuoteExportJSON.call(this) : {
    children: [],
    direction: this.getDirection(),
    format: this.getFormatType(),
    indent: this.getIndent(),
    type: 'quote',
    version: 1,
  };
  const style = this.getBanaStyle();
  if (style) json.banaStyle = style;
  return json;
};
const origQuoteUpdateFromJSON = QuoteNode.prototype.updateFromJSON;
QuoteNode.prototype.updateFromJSON = function(serializedNode) {
  const node = origQuoteUpdateFromJSON ? origQuoteUpdateFromJSON.call(this, serializedNode) : this;
  if (serializedNode?.banaStyle) node.setBanaStyle(serializedNode.banaStyle);
  return node;
};

export const $createBanaParagraphNode = (style) => {
  const p = $createParagraphNode();
  if (style) p.setBanaStyle(style);
  return p;
};

// Enter in a "Computer code" paragraph (#40) is a new LINE of the same block, as Shift+Enter: a listing is one block (one grade-1
// passage in the braille, one <p class="bana-code"> in the save), not a paragraph per line, which would braille as many
// passages. Pasted lines (Lexical's paste calls insertParagraph for each newline) stay in the block the same way. Enter on an
// empty last line (a second Enter at the end) leaves the block: the empty line goes and an ordinary paragraph follows; Enter in
// an empty code paragraph turns it into an ordinary one. (Lexical's insertParagraph asks the paragraph for the node to continue
// in; answering null after the line break is inserted leaves it nothing else to do.)
const origParaInsertNewAfter = ParagraphNode.prototype.insertNewAfter;
ParagraphNode.prototype.insertNewAfter = function(selection, restoreSelection) {
  if (this.getBanaStyle() !== 'code' || !$isRangeSelection(selection)) return origParaInsertNewAfter.call(this, selection, restoreSelection);
  const last = this.getLastChild();
  const a = selection.anchor, at = a.getNode();
  const atEnd = selection.isCollapsed() && (at.is(this) ? a.offset >= this.getChildrenSize() : ($isTextNode(at) && this.isParentOf(at) && a.offset >= at.getTextContentSize() && !at.getNextSibling()));
  if (!last) {                                              // an empty code paragraph: Enter makes it an ordinary one
    const plain = $createParagraphNode();
    this.replace(plain);
    return plain;
  }
  if (atEnd && $isLineBreakNode(last)) {                    // on the empty last line: leave the block
    last.remove();
    const plain = $createParagraphNode();
    this.insertAfter(plain, restoreSelection);
    return plain;
  }
  selection.insertLineBreak();
  return null;
};

// ---- R33 step 24: the ListItemNode.prototype patches that stayed in editor.mjs after step 22 (old lines 1387-1427 of editor.mjs, the end of step 23's file; unchanged, nothing outside this module is used: $isListItemNode and fmtOf are above) ----
// Enter makes a new item that copies the old one's marker and enum/start: the new item is numbered by position, not by copy.
const origItemInsertNewAfter = ListItemNode.prototype.insertNewAfter;
ListItemNode.prototype.insertNewAfter = function(...args) {
  const r = origItemInsertNewAfter.apply(this, args);
  if ($isListItemNode(r) && r !== this) {
    if (r.getMarker()) r.setMarker(null);
    const f = fmtOf(r);
    if (f && (f.enum != null || f.start != null || f.itemCont)) r.setFmt({ ...f, enum: null, start: null, itemCont: null });   // Enter after an item's further paragraph starts a new item
  }
  return r;
};
// Deleting the first item of a sibling group must not lose the group's enum/start: they move to the group's new first item
// (unless that item has its own). Done inside remove()/replace(), i.e. in the same update, so one undo restores everything.
function keepGroupFmtOnRemove(item) {
  try {
    const f = fmtOf(item);
    if (!f || (f.enum == null && f.start == null)) return;
    const lvl = item.getLevel() || 0;
    for (let p = item.getPreviousSibling(); p; p = p.getPreviousSibling()) {
      if (!$isListItemNode(p)) continue;
      const pl = p.getLevel() || 0;
      if (pl === lvl) return;                           // not the first item of its group
      if (pl < lvl) break;                              // a shallower item opens the group: this is its first
    }
    for (let n = item.getNextSibling(); n; n = n.getNextSibling()) {
      if (!$isListItemNode(n)) continue;
      const nl = n.getLevel() || 0;
      if (nl > lvl) continue;
      if (nl < lvl) return;                             // the group ended with it
      const nf = fmtOf(n) || {};
      if (nf.enum == null && nf.start == null) n.setFmt({ ...nf, enum: f.enum != null ? f.enum : null, start: f.start != null ? f.start : null });
      return;
    }
  } catch (err) { console.warn('keepGroupFmtOnRemove', err); }
}
for (const method of ['remove', 'replace']) {
  const orig = ListItemNode.prototype[method];
  ListItemNode.prototype[method] = function(...args) {
    if (this.isAttached()) keepGroupFmtOnRemove(this);
    return orig.apply(this, args);
  };
}
