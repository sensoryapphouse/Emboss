// ---- The 19 Lexical node classes and their $createX / $isX helpers ----
// The equation, note reference, picture note, braille, line number, link, cite, six-key, break, print page, graphic, picture, table, box (sidebar), transcriber's-notes page, symbols page, title page
// and title-page field / segment nodes: their createDOM / updateDOM / exportDOM / importDOM / exportJSON / importJSON, the helpers that fill a symbols page and a title page, and the
// `fmt` helpers put on the box, page and table nodes.
// Moved out of editor.mjs unchanged apart from the changes named below (R33 step 22, docs/editor-split-plan.md section 26; Paul's decision D-R7, 29 Nov 2026).
// editor.mjs imports the classes and the helpers it uses, keeps createEditor({ nodes: [...] }) and its list in the same order, and registers the nodes there.
// What this module needs from outside: Lexical's TextNode, DecoratorNode, ElementNode, ParagraphNode and the $create helpers; collectSpecialSymbols and symbolMeaning (format/document.mjs); TP_FIELD_LABELS
// (field registry); cellFromEditableHtml; normalizePrint; t; settings and loadedDocInfo (editor-state.mjs, read live); tOr (labels.mjs); cleanFmt and installFmt (editor-node-patches.mjs). It never imports editor.mjs.
// The `installFmt` calls on the node classes run when this module is imported, before editor.mjs creates its editor, as before.
// Changed beyond the move: `export` in front of the classes and of the names editor.mjs uses (BRL_EMPTY, the heading defaults and the other names only the nodes use stay private).

import { ParagraphNode, $createParagraphNode, $createTextNode, DecoratorNode, ElementNode, TextNode } from '/web/editor/vendor-lexical.mjs';
import { collectSpecialSymbols, symbolMeaning } from '/format/document.mjs';
import { TP_FIELD_LABELS } from '/format/field-registry.mjs';
import { cellFromEditableHtml } from '/format/cell-dom.mjs';
import { cellCommentIds, withCellComments } from '/format/comment-marks.mjs';   // X7: proofreader comments on table cells
import { normalizePrint } from '/input/sixkey-runs.mjs';
import { t } from '/web/i18n.mjs';
import { tOr } from '/web/editor/labels.mjs';
import { settings, loadedDocInfo } from '/web/editor/editor-state.mjs';
import { installFmt } from '/web/editor/editor-node-patches.mjs';

// ---- custom nodes ----
// An equation. The editor edits LaTeX (MathLive), but an equation loaded from a document
// also keeps its original MathML: until the user changes it, that MathML is what is saved
// and brailled. Converting MathML → LaTeX → MathML on every save lost equations the
// converters could not round-trip (41 of 852 in a real textbook; matrices came back with
// "?" and invalid <munder>). `__srcLatex` is the LaTeX the node was created with, so
// "unchanged" is exact; any real edit makes getSourceMathml() return null.
// A note reference (DTBook <noteref>/<annoref>, A5): an atomic superscript mark that keeps
// its target note id, so braille superscripts it (BANA Formats §16.2.2) and the save
// writes <noteref idref="#…"> again.
export class NoteRefNode extends TextNode {
  static getType() { return 'emboss-noteref'; }
  static clone(n) { return new NoteRefNode(n.__text, n.__idref, n.__annoref, n.__key); }
  constructor(text = '', idref = null, annoref = false, key) {
    super(text, key);
    this.__idref = idref || null;
    this.__annoref = !!annoref;
  }
  getIdref() { return this.getLatest().__idref; }
  isAnnoref() { return this.getLatest().__annoref; }
  createDOM(config) {
    const dom = super.createDOM(config);
    dom.classList.add('ed-noteref');
    dom.style.verticalAlign = 'super';
    dom.style.fontSize = '0.75em';
    if (this.__idref) dom.dataset.noteref = this.__idref;
    return dom;
  }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-noteref', version: 1, idref: this.__idref, annoref: this.__annoref }; }
  static importJSON(j) { return new NoteRefNode(j.text || '', j.idref || null, !!j.annoref).updateFromJSON(j).setMode('token'); }
}
export const $createNoteRefNode = (text, idref = null, annoref = false) => new NoteRefNode(text, idref, annoref).setMode('token');
export const $isNoteRefNode = (n) => n instanceof NoteRefNode;
// An embedded picture transcriber's note inside exercise material (BANA Formats §10.11.1,
// F-229): an atomic run carrying the source <img>'s own alt text; braille wraps it in TN
// indicators (@.< … @.>) right where the picture sat, and the save writes <img src="…"
// alt="…"/> again (the src is kept only for that round trip, never shown or brailled).
export class ImgNoteNode extends TextNode {
  static getType() { return 'emboss-imgnote'; }
  static clone(n) { const c = new ImgNoteNode(n.__text, n.__src, n.__key); c.__extra = n.__extra ? { ...n.__extra } : null; return c; }
  constructor(text = '', src = null, key) {
    super(text, key);
    this.__src = src || null;
    this.__extra = null;     // { uncontracted, prodnote, render } of the source note (17.11.2b, F-S4-02), kept for the save
  }
  getSrc() { return this.getLatest().__src; }
  getExtra() { return this.getLatest().__extra || null; }
  setExtra(o) {
    const e = {};
    if (o && o.uncontracted) e.uncontracted = true;
    if (o && o.spanTypeform) e.spanTypeform = true;   // 18.3.3c
    if (o && o.prodnote) { e.prodnote = true; if (o.render) e.render = o.render; }
    this.getWritable().__extra = Object.keys(e).length ? e : null;
    return this;
  }
  createDOM(config) {
    const dom = super.createDOM(config);
    dom.classList.add('ed-imgnote');
    return dom;
  }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-imgnote', version: 1, src: this.__src, ...(this.__extra ? { extra: { ...this.__extra } } : {}) }; }
  static importJSON(j) { return new ImgNoteNode(j.text || '', j.src || null).updateFromJSON(j).setMode('token').setExtra(j.extra); }
}
export const $createImgNoteNode = (text, src = null, extra = null) => new ImgNoteNode(text, src).setMode('token').setExtra(extra);
export const $isImgNoteNode = (n) => n instanceof ImgNoteNode;
// Literal braille cells inside prose ({type:'brl'}: grouping indicators, transcriber-defined symbols, dot locators):
// an atomic run carrying the cells (title on the save's <span class="bana-brl">) and its print text (may be empty:
// a zero-width space keeps the run alive in the editor and is dropped again on save). Same token shape as ImgNoteNode.
const BRL_EMPTY = '\u200B';
export class BrlNode extends TextNode {
  static getType() { return 'emboss-brl'; }
  static clone(n) { return new BrlNode(n.__text, n.__brl, n.__key); }
  constructor(text = '', brl = '', key) {
    super(text || BRL_EMPTY, key);
    this.__brl = brl || '';
  }
  getBrl() { return this.getLatest().__brl; }
  createDOM(config) {
    const dom = super.createDOM(config);
    dom.classList.add('ed-brl');
    dom.title = this.__brl;
    return dom;
  }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-brl', version: 1, brl: this.__brl }; }
  static importJSON(j) { return new BrlNode(j.text || '', j.brl || '').updateFromJSON(j).setMode('token'); }
}
export const $createBrlNode = (text, brl) => new BrlNode(text, brl).setMode('token');
export const $isBrlNode = (n) => n instanceof BrlNode;
// A print line number in prose (A30): an atomic mark, shown small in the margin colour;
// braille puts it at the right margin (BANA Formats §15.3) and the save writes
// <span class="linenum"> again.
export class LineNumberNode extends TextNode {
  static getType() { return 'emboss-linenum'; }
  static clone(n) { return new LineNumberNode(n.__text, n.__key); }
  createDOM(config) {
    const dom = super.createDOM(config);
    dom.classList.add('ed-linenum');
    dom.style.fontSize = '0.75em';
    dom.style.opacity = '0.7';
    dom.title = t('app.editor.print_line_number');
    return dom;
  }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-linenum', version: 1 }; }
  static importJSON(j) { return new LineNumberNode(j.text || '').updateFromJSON(j).setMode('token'); }
}
export const $createLineNumberNode = (text) => new LineNumberNode(text).setMode('token');
export const $isLineNumberNode = (n) => n instanceof LineNumberNode;
// A hyperlink (DTBook <a href>, A19/A21 Stage 3): an atomic run carrying its target href,
// so a save round trip keeps the link instead of silently unwrapping it to plain text.
// Braille still renders the link text as ordinary text — BANA has no convention for print
// hyperlinks, so the href is carried for the save only, same as ImgNoteNode's @src.
// Same token-node shape as NoteRefNode/ImgNoteNode above (see those for why): the run is
// one atomic unit rather than per-character editable text.
export class LinkNode extends TextNode {
  static getType() { return 'emboss-link'; }
  static clone(n) { return new LinkNode(n.__text, n.__href, n.__key); }
  constructor(text = '', href = null, key) {
    super(text, key);
    this.__href = href || null;
  }
  getHref() { return this.getLatest().__href; }
  createDOM(config) {
    const dom = super.createDOM(config);
    dom.classList.add('ed-link');
    if (this.__href) dom.title = this.__href;
    return dom;
  }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-link', version: 1, href: this.__href }; }
  static importJSON(j) { return new LinkNode(j.text || '', j.href || null).updateFromJSON(j).setMode('token'); }
}
export const $createLinkNode = (text, href = null) => new LinkNode(text, href).setMode('token');
export const $isLinkNode = (n) => n instanceof LinkNode;
// An inline citation (DTBook <cite>, A19/A21 Stage 4): same shape as LinkNode — an atomic
// run marked so the save writes <cite> around it again. Braille renders it as ordinary text.
export class CiteNode extends TextNode {
  static getType() { return 'emboss-cite'; }
  static clone(n) { return new CiteNode(n.__text, n.__key); }
  createDOM(config) {
    const dom = super.createDOM(config);
    dom.classList.add('ed-cite');
    return dom;
  }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-cite', version: 1 }; }
  static importJSON(j) { return new CiteNode(j.text || '').updateFromJSON(j).setMode('token'); }
}
export const $createCiteNode = (text) => new CiteNode(text).setMode('token');
export const $isCiteNode = (n) => n instanceof CiteNode;

// X9 / W16 (Paul, 4 Nov 2026): braille typed with the six keys is a run of its own — ordinary editable text (so it can be typed into, deleted from
// and selected like any), marked so it shows a dotted underline and a small box, and carrying the print it REPLACED (`__print`: an array of
// strings and { latex, mathml } equations, input/sixkey-runs.mjs) when the writer typed over selected print or an equation. Typing more
// six-key braille at the end of the run extends it (skInsert); ordinary typing there starts plain text (canInsertText* are false), so the
// run stays the braille that was typed. The braille output reads the run as the text it is: nothing about the mark or the print reaches it.
export class SixKeyNode extends TextNode {
  static getType() { return 'emboss-sixkey'; }
  static clone(n) { return new SixKeyNode(n.__text, n.__print, n.__key); }
  constructor(text = '', print = null, key) {
    super(text, key);
    this.__print = normalizePrint(print);
  }
  getPrint() { return this.getLatest().__print; }
  setPrint(print) { this.getWritable().__print = normalizePrint(print); return this; }
  canInsertTextBefore() { return false; }
  canInsertTextAfter() { return false; }
  createDOM(config) {
    const dom = super.createDOM(config);
    dom.classList.add('ed-sixkey');
    dom.dataset.sixkey = this.__key;
    return dom;
  }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-sixkey', version: 1, print: this.__print }; }
  static importJSON(j) { return new SixKeyNode(j.text || '', j.print || null).updateFromJSON(j); }
}
export const $createSixKeyNode = (text, print = null) => new SixKeyNode(text, print);
export const $isSixKeyNode = (n) => n instanceof SixKeyNode;

export class MathNode extends DecoratorNode {
  static getType() { return 'emboss-math'; }
  static clone(n) { return new MathNode(n.__latex, n.__key, n.__mathml, n.__srcLatex); }
  constructor(latex = '', key, mathml = null, srcLatex = null) {
    super(key);
    this.__latex = latex;
    this.__mathml = mathml || null;
    this.__srcLatex = mathml ? (srcLatex ?? latex) : null;
  }
  createDOM() {
    const s = document.createElement('span');
    s.className = 'math-embed';
    if (this.__latex) s.setAttribute('data-latex', this.__latex);
    return s;
  }
  updateDOM() { return false; }
  setLatex(l) { if (l !== this.getLatest().__latex) this.getWritable().__latex = l; }
  getLatex() { return this.getLatest().__latex; }
  // The original MathML while the equation is unedited, else null.
  getSourceMathml() {
    const n = this.getLatest();
    return n.__mathml && n.__latex === n.__srcLatex ? n.__mathml : null;
  }
  decorate() { return this.getLatest().__latex; }
  isInline() { return true; }
  isKeyboardSelectable() { return true; }
  exportJSON() {
    const j = { type: 'emboss-math', version: 1, latex: this.__latex };
    if (this.__mathml) { j.mathml = this.__mathml; j.srcLatex = this.__srcLatex; }
    return j;
  }
  static importJSON(j) { return new MathNode(j.latex, undefined, j.mathml || null, j.srcLatex ?? null); }
}
// Placeholder shown in the maths field when MathML cannot be converted to LaTeX for
// editing; the original MathML is still what gets saved and brailled.
export const UNEDITABLE_MATH_LATEX = '\\text{[equation]}';
export const $createMathNode = (latex, mathml = null) => new MathNode(latex || (mathml ? UNEDITABLE_MATH_LATEX : ''), undefined, mathml);
export const $isMathNode = (n) => n instanceof MathNode;

export class BreakNode extends DecoratorNode {
  __kind = 'asterisks';
  static getType() { return 'emboss-break'; }
  static clone(n) {
    const c = new BreakNode(n.__kind || 'asterisks', n.__key);
    c.__fromPoem = !!n.__fromPoem;
    c.__poemId = n.__poemId != null ? n.__poemId : null;   // #49
    c.__divClass = n.__divClass || null;
    c.__divId = n.__divId != null ? n.__divId : null;
    c.__bareLinegroup = !!n.__bareLinegroup;
    c.__bareLinegroupId = n.__bareLinegroupId != null ? n.__bareLinegroupId : null;
    c.__fromBlockquoteLines = !!n.__fromBlockquoteLines;
    c.__blockquoteId = n.__blockquoteId != null ? n.__blockquoteId : null;
    c.__blockquoteClass = n.__blockquoteClass || null;
    return c;
  }
  constructor(kind = 'asterisks', key) {
    super(key);
    this.__kind = kind || 'asterisks';
    // A19/A21 Stage 2/9: a stanza-break indicator inside a poem (parse.mjs's parsePoem tags
    // it fromPoem, same as its verse lines) and/or a generic <div class="…"> wrapper
    // (Stage 5/9) — same shape as ParagraphNode's own fields, see there for why.
    this.__fromPoem = false;
    this.__poemId = null;       // #49
    this.__divClass = null;
    this.__divId = null;
    // A42: same shape as divClass/divId, for a stanza-break indicator that fell inside a bare
    // <linegroup>/<stanza> (no <poem> wrapper in the source).
    this.__bareLinegroup = false;
    this.__bareLinegroupId = null;
    // A35/A40: same shape as divClass/divId, for a break indicator that fell inside a
    // <blockquote> run (see ParagraphNode's own fromBlockquoteLines/blockquoteId/
    // blockquoteClass note).
    this.__fromBlockquoteLines = false;
    this.__blockquoteId = null;
    this.__blockquoteClass = null;
  }
  getKind() { return this.getLatest().__kind || 'asterisks'; }
  setKind(k) { this.getWritable().__kind = k || 'asterisks'; }
  getFromPoem() { return !!this.getLatest().__fromPoem; }
  setFromPoem(v) { this.getWritable().__fromPoem = !!v; return this; }
  getPoemId() { const n = this.getLatest().__poemId; return n != null ? n : null; }   // #49
  setPoemId(v) { this.getWritable().__poemId = v != null ? v : null; return this; }
  getDivClass() { return this.getLatest().__divClass || null; }
  setDivClass(v) { this.getWritable().__divClass = v || null; return this; }
  getDivId() { const n = this.getLatest().__divId; return n != null ? n : null; }
  setDivId(v) { this.getWritable().__divId = v != null ? v : null; return this; }
  getBareLinegroup() { return !!this.getLatest().__bareLinegroup; }
  setBareLinegroup(v) { this.getWritable().__bareLinegroup = !!v; return this; }
  getBareLinegroupId() { const n = this.getLatest().__bareLinegroupId; return n != null ? n : null; }
  setBareLinegroupId(v) { this.getWritable().__bareLinegroupId = v != null ? v : null; return this; }
  getFromBlockquoteLines() { return !!this.getLatest().__fromBlockquoteLines; }
  setFromBlockquoteLines(v) { this.getWritable().__fromBlockquoteLines = !!v; return this; }
  getBlockquoteId() { const n = this.getLatest().__blockquoteId; return n != null ? n : null; }
  setBlockquoteId(v) { this.getWritable().__blockquoteId = v != null ? v : null; return this; }
  getBlockquoteClass() { return this.getLatest().__blockquoteClass || null; }
  setBlockquoteClass(v) { this.getWritable().__blockquoteClass = v || null; return this; }
  createDOM() {
    const d = document.createElement('div');
    d.className = 'doc-break';
    d.textContent = this.__kind === 'line' ? '————————' : (this.__kind === 'asterism' ? '⁂ ⁂ ⁂' : '∗ ∗ ∗');
    return d;
  }
  updateDOM() { return false; }
  decorate() { return null; }              // static content — nothing to mount
  isInline() { return false; }
  exportJSON() {
    const j = { type: 'emboss-break', version: 1, kind: this.__kind };
    if (this.__fromPoem) j.fromPoem = true;
    if (this.__poemId != null) j.poemId = this.__poemId;   // #49
    if (this.__divClass) { j.divClass = this.__divClass; j.divId = this.__divId; }
    if (this.__bareLinegroup) { j.bareLinegroup = true; j.bareLinegroupId = this.__bareLinegroupId; }
    // A40: gate on blockquoteId (any run at all), not fromBlockquoteLines (only the A35 subset).
    if (this.__blockquoteId != null) {
      j.blockquoteId = this.__blockquoteId;
      if (this.__fromBlockquoteLines) j.fromBlockquoteLines = true;
      if (this.__blockquoteClass) j.blockquoteClass = this.__blockquoteClass;
    }
    return j;
  }
  static importJSON(j) {
    const n = new BreakNode(j?.kind || 'asterisks');
    if (j?.fromPoem) n.__fromPoem = true;
    if (j?.poemId != null) n.__poemId = j.poemId;   // #49
    if (j?.divClass) { n.__divClass = j.divClass; n.__divId = j.divId != null ? j.divId : null; }
    if (j?.bareLinegroup) { n.__bareLinegroup = true; n.__bareLinegroupId = j.bareLinegroupId != null ? j.bareLinegroupId : null; }
    if (j?.blockquoteId != null) {
      n.__blockquoteId = j.blockquoteId;
      if (j.fromBlockquoteLines) n.__fromBlockquoteLines = true;
      if (j.blockquoteClass) n.__blockquoteClass = j.blockquoteClass;
    }
    return n;
  }
}
export const $createBreakNode = (kind = 'asterisks') => new BreakNode(kind);
export const $isBreakNode = (n) => n instanceof BreakNode;

export class PrintPageNode extends DecoratorNode {
  static getType() { return 'emboss-print-page'; }
  static clone(n) {
    const c = new PrintPageNode(n.__page, n.__key);
    c.__pnId = n.__pnId || null;
    c.__pageType = n.__pageType || null;
    c.__fromPoem = !!n.__fromPoem;
    c.__poemId = n.__poemId != null ? n.__poemId : null;   // #49
    c.__divClass = n.__divClass || null;
    c.__divId = n.__divId != null ? n.__divId : null;
    c.__bareLinegroup = !!n.__bareLinegroup;
    c.__bareLinegroupId = n.__bareLinegroupId != null ? n.__bareLinegroupId : null;
    c.__fromBlockquoteLines = !!n.__fromBlockquoteLines;
    c.__blockquoteId = n.__blockquoteId != null ? n.__blockquoteId : null;
    c.__blockquoteClass = n.__blockquoteClass || null;
    return c;
  }
  constructor(page = '1', key) {
    super(key);
    this.__page = String(page);
    this.__pnId = null;          // the source <pagenum> id and page type, kept for the save (A26)
    this.__pageType = null;
    // Same shape as BreakNode above (A19/A21 Stage 2/5/9): a print page turn that fell inside
    // a <poem>, or inside a generic classed <div> — parse.mjs tags either onto a pagenum block.
    this.__fromPoem = false;
    this.__poemId = null;       // #49
    this.__divClass = null;
    this.__divId = null;
    // A42: same shape as divClass/divId, for a print-page turn that fell inside a bare
    // <linegroup>/<stanza> (no <poem> wrapper in the source).
    this.__bareLinegroup = false;
    this.__bareLinegroupId = null;
    // A35/A40: same shape as divClass/divId, for a pagenum that fell inside a <blockquote>
    // run (see ParagraphNode's own fromBlockquoteLines/blockquoteId/blockquoteClass note).
    this.__fromBlockquoteLines = false;
    this.__blockquoteId = null;
    this.__blockquoteClass = null;
  }
  createDOM() {
    const d = document.createElement('div');
    d.className = 'doc-print-page emboss-printpage-widget';
    return d;
  }
  updateDOM() { return false; }
  setPage(p) { this.getWritable().__page = String(p); }
  getPage() { return this.getLatest().__page; }
  getFromPoem() { return !!this.getLatest().__fromPoem; }
  setFromPoem(v) { this.getWritable().__fromPoem = !!v; return this; }
  getPoemId() { const n = this.getLatest().__poemId; return n != null ? n : null; }   // #49
  setPoemId(v) { this.getWritable().__poemId = v != null ? v : null; return this; }
  getDivClass() { return this.getLatest().__divClass || null; }
  setDivClass(v) { this.getWritable().__divClass = v || null; return this; }
  getDivId() { const n = this.getLatest().__divId; return n != null ? n : null; }
  setDivId(v) { this.getWritable().__divId = v != null ? v : null; return this; }
  getBareLinegroup() { return !!this.getLatest().__bareLinegroup; }
  setBareLinegroup(v) { this.getWritable().__bareLinegroup = !!v; return this; }
  getBareLinegroupId() { const n = this.getLatest().__bareLinegroupId; return n != null ? n : null; }
  setBareLinegroupId(v) { this.getWritable().__bareLinegroupId = v != null ? v : null; return this; }
  getFromBlockquoteLines() { return !!this.getLatest().__fromBlockquoteLines; }
  setFromBlockquoteLines(v) { this.getWritable().__fromBlockquoteLines = !!v; return this; }
  getBlockquoteId() { const n = this.getLatest().__blockquoteId; return n != null ? n : null; }
  setBlockquoteId(v) { this.getWritable().__blockquoteId = v != null ? v : null; return this; }
  getBlockquoteClass() { return this.getLatest().__blockquoteClass || null; }
  setBlockquoteClass(v) { this.getWritable().__blockquoteClass = v || null; return this; }
  decorate() { return { type: 'print-page', page: this.getPage() }; }
  isInline() { return false; }
  getSource() { const n = this.getLatest(); return { id: n.__pnId, pageType: n.__pageType }; }
  exportJSON() {
    return {
      type: 'emboss-print-page', version: 1, page: this.__page,
      ...(this.__pnId ? { id: this.__pnId } : {}),
      ...(this.__pageType ? { pageType: this.__pageType } : {}),
      ...(this.__fromPoem ? { fromPoem: true } : {}),
      ...(this.__poemId != null ? { poemId: this.__poemId } : {}),   // #49
      ...(this.__divClass ? { divClass: this.__divClass, divId: this.__divId } : {}),
      ...(this.__bareLinegroup ? { bareLinegroup: true, bareLinegroupId: this.__bareLinegroupId } : {}),
      // A40: gate on blockquoteId (any run at all), not fromBlockquoteLines (only the A35 subset).
      ...(this.__blockquoteId != null ? {
        blockquoteId: this.__blockquoteId,
        ...(this.__fromBlockquoteLines ? { fromBlockquoteLines: true } : {}),
        ...(this.__blockquoteClass ? { blockquoteClass: this.__blockquoteClass } : {}),
      } : {}),
    };
  }
  static importJSON(j) {
    const n = new PrintPageNode(j.page);
    n.__pnId = j.id || null;
    n.__pageType = j.pageType || null;
    if (j.fromPoem) n.__fromPoem = true;
    if (j.poemId != null) n.__poemId = j.poemId;   // #49
    if (j.divClass) { n.__divClass = j.divClass; n.__divId = j.divId != null ? j.divId : null; }
    if (j.bareLinegroup) { n.__bareLinegroup = true; n.__bareLinegroupId = j.bareLinegroupId != null ? j.bareLinegroupId : null; }
    if (j.blockquoteId != null) {
      n.__blockquoteId = j.blockquoteId;
      if (j.fromBlockquoteLines) n.__fromBlockquoteLines = true;
      if (j.blockquoteClass) n.__blockquoteClass = j.blockquoteClass;
    }
    return n;
  }
}
export const $createPrintPageNode = (page, src = null) => {
  const n = new PrintPageNode(page);
  if (src) {
    n.__pnId = src.id || null;
    n.__pageType = src.pageType || null;
    if (src.fromPoem) n.__fromPoem = true;
    if (src.poemId != null) n.__poemId = src.poemId;   // #49
    if (src.divClass) { n.__divClass = src.divClass; n.__divId = src.divId != null ? src.divId : null; }
    if (src.bareLinegroup) { n.__bareLinegroup = true; n.__bareLinegroupId = src.bareLinegroupId != null ? src.bareLinegroupId : null; }
    if (src.blockquoteId != null) {
      n.__blockquoteId = src.blockquoteId;
      if (src.fromBlockquoteLines) n.__fromBlockquoteLines = true;
      if (src.blockquoteClass) n.__blockquoteClass = src.blockquoteClass;
    }
  }
  return n;
};
export const $isPrintPageNode = (n) => n instanceof PrintPageNode;

export class GraphicNode extends DecoratorNode {
  __svg = '';
  __alt = '';
  __title = '';
  __textures = true;
  __brailleLabels = true;
  __size = 'half'; // 'compact' | 'half' | 'full'

  static getType() { return 'emboss-graphic'; }
  static clone(n) { return new GraphicNode(n.__svg, n.__alt, n.__title, n.__textures, n.__brailleLabels, n.__size, n.__key); }
  constructor(svg = '', alt = 'Tactile graphic', title = '', textures = true, brailleLabels = true, size = 'half', key) {
    super(key);
    this.__svg = svg;
    this.__alt = alt;
    this.__title = title;
    this.__textures = textures;
    this.__brailleLabels = brailleLabels;
    this.__size = size || 'half';
  }
  createDOM() {
    const d = document.createElement('div');
    d.className = 'doc-graphic-block size-' + this.__size;
    d.setAttribute('role', 'figure');
    d.setAttribute('aria-label', this.__alt || t('app.editor.tactile_diagram_aria'));
    return d;
  }
  // Returning true makes Lexical recreate the element when the node changes, so the
  // decorator listener (which skips elements that already hold a widget) rebuilds the
  // preview. With false, "+ Label" changed the model but the drawing never redrew.
  updateDOM() { return true; }
  decorate() {
    return {
      svg: this.__svg,
      alt: this.__alt,
      title: this.__title,
      textures: this.__textures,
      brailleLabels: this.__brailleLabels,
      size: this.__size,
    };
  }
  isInline() { return false; }
  getSvg() { return this.__svg; }
  getAlt() { return this.__alt; }
  getTitle() { return this.__title; }
  getTextures() { return this.__textures; }
  getBrailleLabels() { return this.__brailleLabels; }
  getSize() { return this.__size || 'half'; }
  setSvg(s) { this.getWritable().__svg = s; }
  setTitle(s) { this.getWritable().__title = String(s ?? ''); }   // W14: the drawing tool saves the title and description with the drawing
  setAlt(s) { this.getWritable().__alt = String(s ?? ''); }
  setTextures(t) { this.getWritable().__textures = Boolean(t); }
  setBrailleLabels(b) { this.getWritable().__brailleLabels = Boolean(b); }
  setSize(s) { this.getWritable().__size = s; }
  exportJSON() {
    return {
      type: 'emboss-graphic',
      version: 1,
      svg: this.__svg,
      alt: this.__alt,
      title: this.__title,
      textures: this.__textures,
      brailleLabels: this.__brailleLabels,
      size: this.__size,
    };
  }
  static importJSON(j) {
    return new GraphicNode(j.svg, j.alt, j.title, j.textures, j.brailleLabels, j.size || 'half');
  }
}
export const $createGraphicNode = (svg, alt, title, textures, brailleLabels, size) => new GraphicNode(svg, alt, title, textures, brailleLabels, size);
export const $isGraphicNode = (n) => n instanceof GraphicNode;

// A print image (A26): keeps its source, alt text, print caption (with inline segments such
// as note references) and description, so the save writes <img>/<imggroup> back and braille
// follows BANA Formats §6. Shown as a card; the image itself only when its source can load.
export class ImageNode extends DecoratorNode {
  static getType() { return 'emboss-image'; }
  static clone(n) { return new ImageNode({ ...n.__image }, n.__key); }
  constructor(image = {}, key) {
    super(key);
    this.__image = {
      src: String(image.src || ''), alt: String(image.alt || ''),
      caption: image.caption ? String(image.caption) : '',
      captionSegments: Array.isArray(image.captionSegments) ? image.captionSegments : null,
      description: image.description ? String(image.description) : '',
      // A22 / A19-A21 Stage 9: an imported <prodnote render="required"> used as this image's
      // description (parse.mjs's parseImgGroup) keeps that value — null/absent means the
      // exporter's own D6 default ("optional") applies, same as ParagraphNode's getRender above.
      descriptionRender: image.descriptionRender === 'required' ? 'required' : null,
      // A34: several source <prodnote>s in one <imggroup> (parse.mjs's parseImgGroup) are kept
      // separately here too — null/absent (no source array at all, e.g. an Emboss-created
      // description) means the exporter falls back to the single description/descriptionRender
      // pair above, unchanged (D6). description/descriptionRender themselves are unaffected —
      // every other reader (the braille formatter, docx export, this node's own display above)
      // keeps working off the merged single field.
      descriptions: Array.isArray(image.descriptions) && image.descriptions.length
        ? image.descriptions.map((d) => ({
          text: String((d && d.text) || ''),
          ...(d && d.render === 'required' ? { render: 'required' } : {}),
          ...(d && d.id ? { id: String(d.id) } : {}),
        }))
        : null,
      // F-231 — BANA 6.2.2b: the transcriber's-note label word for an unidentified
      // illustration (e.g. "Photograph", "Picture") — document.mjs's traceOrFormatPrintImage
      // reads this straight from the block, defaulting to "Illustration" when unset.
      figureType: image.figureType ? String(image.figureType) : '',
      // BANA 6.2.2c source citation (block.citation), carried for the save and the formatter.
      citation: image.citation ? String(image.citation) : '',
      // A picture the document marks as decoration (Word's IMP-W12; HTML alt="", S5D-Q4): no "picture has no description" warning. It counts
      // only while the description is empty (imageBlock): typing one makes it an ordinary described picture (17 Oct 2026).
      decorative: !!image.decorative,
    };
  }
  getImage() { return this.getLatest().__image; }
  // F-231 / Stage 2 (23 Sep 2026): the picture-type control's read/write pair — the field
  // itself already round-trips through load/save/undo via __image (F-231's fix, above);
  // this just lets the Advanced Editor's dropdown (registerDecoratorListener, below) change it.
  // Feedback 30 Sep item 8 (Paul, 1 Oct): the picture's alt text — the description the braille reader is given, which the
  // formatter puts in a transcriber's note (BANA 6.2.2) — is edited on the picture card (registerDecoratorListener, below).
  getAlt() { return this.getLatest().__image.alt || ''; }
  setAlt(v) {
    const w = this.getWritable();
    w.__image = { ...w.__image, alt: String(v ?? '').replace(/\s+/g, ' ').trim() };
  }
  getFigureType() { return this.getLatest().__image.figureType || ''; }
  setFigureType(v) {
    const w = this.getWritable();
    w.__image = { ...w.__image, figureType: v ? String(v) : '' };
  }
  createDOM() {
    const img = this.__image;
    const d = document.createElement('figure');
    d.className = 'doc-image-block';
    d.contentEditable = 'false';
    const label = img.caption || img.alt || img.description || 'Image';
    d.setAttribute('aria-label', t('app.editor.image_aria', { label }));
    // A NIMAS package's own image (A3): src is the package-relative path (kept as-is so the
    // save writes it back), shown here via the object URL setLoadedDocInfo built for it.
    const packageUrl = loadedDocInfo.resourceUrls.get(img.src);
    const displaySrc = packageUrl || (/^(data:image\/|https?:|blob:)/i.test(img.src) ? img.src : null);
    if (displaySrc) {
      const el = document.createElement('img');
      el.src = displaySrc; el.alt = img.alt;
      el.onerror = () => el.remove();
      d.appendChild(el);
    }
    const meta = document.createElement('div');
    meta.className = 'doc-image-meta';
    const line = (cls, text) => { if (!text) return; const x = document.createElement('div'); x.className = cls; x.textContent = text; meta.appendChild(x); };
    line('doc-image-src', `${img.src ? img.src.replace(/^data:[^,]*,.*/, 'embedded image') : 'image'}`);
    line('doc-image-caption', img.caption);
    // The alt text is edited in its own box (the decorator, feedback item 8); a production note (img.description) stays shown here.
    line('doc-image-desc', img.description || '');
    d.appendChild(meta);
    return d;
  }
  updateDOM() { return true; }
  // Stage 2 (23 Sep 2026): decorate() used to return null (ImageNode had no interactive
  // control at all). It now carries figureType so registerDecoratorListener can mount the
  // picture-type dropdown into the meta area createDOM already built, the same way
  // GraphicNode/TableNode mount their own controls onto their static shells.
  decorate() { return { type: 'image', figureType: this.getLatest().__image.figureType || '', alt: this.getLatest().__image.alt || '' }; }
  isInline() { return false; }
  exportJSON() { return { type: 'emboss-image', version: 1, image: this.__image }; }
  static importJSON(j) { return new ImageNode(j?.image || {}); }
}
export const $createImageNode = (image) => new ImageNode(image);
export const $isImageNode = (n) => n instanceof ImageNode;

export class TableNode extends DecoratorNode {
  __headers = [];
  __rows = [];
  __format = 'spatial';
  // BANA §11.3.1a's HEADING (centred; `null` when this table has none, or only a plain
  // §11.2.8 CAPTION — carried as a separate sibling "Caption / Attribution" block instead,
  // unrelated to this node, F-4/F-5) — a string, or an array for a real hard print line
  // break (e.g. a sequence number on its own line, BANA Example 11-4). __titlePosition
  // ('in-box' | 'before-box') is BANA §11.3.1b's box-line placement; see document.mjs
  // formatBox/formatTable and parse.mjs parseTable for the same signal on the model/DTBook
  // side.
  __title = null;
  __titlePosition = 'in-box';
  // BANA §11.4.3's complex (two-tier) header, F-12: [{ text, from, to }] (0-based
  // inclusive column span) for the primary heading row; `__headers` stays the flat
  // sub-column/single-tier row (unchanged shape) — see document.mjs's
  // formatGroupedHeaderRows/computeTableColumns and parse.mjs's parseTable for the
  // same signal on the format/DTBook side. Data only, carried through save/load like
  // __title/__titlePosition above; there is no editor UI to author or edit it — a
  // table authored fresh in the editor simply has none, same as before this fix — and
  // addColumn/removeColumn below do not adjust it (no UI path exercises that
  // combination yet, so it is left rather than half-fixed).
  __headerGroups = null;
  // K3 (BANA §11.6.1d/§11.6.1c, transcriber KD): per-column place-value alignment.
  // __printAlign ('right'|'decimal'|undefined per column) is what a reader read from PRINT's
  // own column-alignment markup (parse.mjs's parseTable/DOCX/HTML/ODT/RTF readers, doc.mjs) —
  // read-only in the editor, same as __headerGroups above: data only, carried through
  // clone/JSON/undo/save/load so opening and re-saving a document never silently drops what
  // was read from its source file, but not user-editable here yet. __columnAlign
  // ('left'|'right' per column) is the transcriber's own override (F-7/standards-findings.md
  // — "a way to mark a column as 'don't align'"), which always wins over __printAlign
  // (document.mjs's numericAlignApplies); also data only for now — no dialog control exists
  // to set it yet (Emboss/format/field-registry.mjs, the Braille formatting dialog's own
  // data source, has no per-column entry — a per-column control is a UI design task of its
  // own, out of scope here). addColumn/removeColumn below do not adjust either array (no UI
  // path exercises that combination yet, so left rather than half-fixed, same as headerGroups).
  __printAlign = null;
  __columnAlign = null;
  // BANA §11.18.1j (stairstep only): 0-based body-row indexes shown as cell-5 subdivision
  // headings + the heading's own text. Data only, carried through clone/JSON/undo/save/load
  // like __headerGroups; there is no editor UI to author them yet.
  __subdivisionRows = null;
  __subdivisionHeading = null;
  // F-5: the table block's own caption / transcriber's note / note render, for a model that
  // carries them directly on the table (nimas-export.mjs and format/document.mjs both read
  // block.caption / block.tabletn / block.tabletnRender). The parser itself puts a table's
  // caption and note in separate sibling blocks instead (Caption / Note paragraphs, kept by
  // ParagraphNode's own fields); these are plain data carried through so a table that has
  // them is never silently stripped. No editor UI: the siblings are the visible way to edit.
  __caption = null;
  __tabletn = null;
  __tabletnRender = null;
  __noGuideDots = false;   // block.guideDots === false (BANA 10.9.1d matching columns), carried for the save and the formatter

  static getType() { return 'emboss-table'; }
  static clone(n) {
    const node = new TableNode([...(n.__headers || [])], (n.__rows || []).map(r => [...r]), n.__key);
    node.__format = n.__format || 'spatial';
    node.__title = Array.isArray(n.__title) ? [...n.__title] : (n.__title ?? null);
    node.__titlePosition = n.__titlePosition || 'in-box';
    node.__headerGroups = Array.isArray(n.__headerGroups) ? n.__headerGroups.map((g) => ({ ...g })) : null;
    node.__printAlign = Array.isArray(n.__printAlign) ? [...n.__printAlign] : null;
    node.__columnAlign = Array.isArray(n.__columnAlign) ? [...n.__columnAlign] : null;
    node.__subdivisionRows = Array.isArray(n.__subdivisionRows) ? [...n.__subdivisionRows] : null;
    node.__subdivisionHeading = n.__subdivisionHeading ?? null;
    node.__caption = n.__caption ?? null;
    node.__tabletn = n.__tabletn ?? null;
    node.__tabletnRender = n.__tabletnRender ?? null;
    node.__noGuideDots = !!n.__noGuideDots;
    return node;
  }
  constructor(headers = [], rows = [], key) {
    super(key);
    this.__headers = Array.isArray(headers) ? headers : [];
    this.__rows = Array.isArray(rows) ? rows : [];
    this.__format = 'spatial';
  }
  getTitle() { return this.getLatest().__title; }
  setTitle(t) { this.getWritable().__title = (t == null || t === '') ? null : t; }
  getTitlePosition() { return this.getLatest().__titlePosition || 'in-box'; }
  setTitlePosition(p) { this.getWritable().__titlePosition = p === 'before-box' ? 'before-box' : 'in-box'; }
  getHeaderGroups() { return this.getLatest().__headerGroups; }
  setHeaderGroups(g) { this.getWritable().__headerGroups = Array.isArray(g) && g.length ? g : null; }
  getPrintAlign() { return this.getLatest().__printAlign; }
  setPrintAlign(a) { this.getWritable().__printAlign = Array.isArray(a) && a.some(Boolean) ? [...a] : null; }
  getColumnAlign() { return this.getLatest().__columnAlign; }
  setColumnAlign(a) { this.getWritable().__columnAlign = Array.isArray(a) && a.some(Boolean) ? [...a] : null; }
  getSubdivisionRows() { return this.getLatest().__subdivisionRows; }
  setSubdivisionRows(r) { this.getWritable().__subdivisionRows = Array.isArray(r) && r.length ? [...r] : null; }
  getSubdivisionHeading() { return this.getLatest().__subdivisionHeading ?? null; }
  setSubdivisionHeading(h) { this.getWritable().__subdivisionHeading = (h == null || h === '') ? null : String(h); }
  getCaption() { return this.getLatest().__caption ?? null; }
  setCaption(c) { this.getWritable().__caption = (c == null || c === '') ? null : c; }
  getTabletn() { return this.getLatest().__tabletn ?? null; }
  setTabletn(t) { this.getWritable().__tabletn = (t == null || t === '') ? null : t; }
  getTabletnRender() { return this.getLatest().__tabletnRender ?? null; }
  setTabletnRender(r) { this.getWritable().__tabletnRender = r === 'required' || r === 'optional' ? r : null; }
  getNoGuideDots() { return !!this.getLatest().__noGuideDots; }
  setNoGuideDots(v) { this.getWritable().__noGuideDots = !!v; }
  getFormat() { return this.getLatest().__format || 'spatial'; }
  setFormat(f) { this.getWritable().__format = f || 'spatial'; }
  createDOM() {
    const d = document.createElement('div');
    d.className = 'doc-table-block';
    d.setAttribute('role', 'region');
    d.setAttribute('aria-label', t('app.editor.table_block_aria'));
    return d;
  }
  // Only recreate DOM when structural dimensions change (+Row / +Col / -Row / -Col).
  // In-cell text edits return false so the active input is never destroyed and cursor focus is preserved.
  updateDOM(prevNode) {
    if (!prevNode) return true;
    const prevHeaders = prevNode.__headers || [];
    const nextHeaders = this.__headers || [];
    const prevRows = prevNode.__rows || [];
    const nextRows = this.__rows || [];
    if (prevHeaders.length !== nextHeaders.length || prevRows.length !== nextRows.length) {
      return true;
    }
    for (let i = 0; i < prevRows.length; i++) {
      if ((prevRows[i] || []).length !== (nextRows[i] || []).length) return true;
    }
    if ((prevNode.__format || 'spatial') !== (this.__format || 'spatial')) return true;
    return false;
  }
  decorate() {
    return {
      type: 'table',
      headers: this.__headers,
      rows: this.__rows,
      format: this.__format || 'spatial',
      title: this.__title ?? null,
      titlePosition: this.__titlePosition || 'in-box',
      ...(this.__headerGroups ? { headerGroups: this.__headerGroups } : {}),
      ...(this.__printAlign ? { printAlign: this.__printAlign } : {}),
      ...(this.__columnAlign ? { columnAlign: this.__columnAlign } : {}),
      ...(this.__subdivisionRows ? { subdivisionRows: this.__subdivisionRows } : {}),
      ...(this.__subdivisionHeading != null ? { subdivisionHeading: this.__subdivisionHeading } : {}),
    };
  }
  isInline() { return false; }
  getHeaders() { return this.getLatest().__headers; }
  getRows() { return this.getLatest().__rows; }
  setHeaders(h) { this.getWritable().__headers = h; }
  setRows(r) { this.getWritable().__rows = r; }
  // `html` is the cell's contenteditable innerHTML (format/cell-dom.mjs, G15): a maths or
  // note-reference chip carries its own MathML/idref in data attributes, so it round-trips
  // exactly with no "was this cell edited?" comparison against the previous value needed.
  setCell(ri, ci, html) {
    const w = this.getWritable();
    // X7: a cell's proofreader comments (on the whole cell) stay with it while its text is edited
    const keep = (prev, next) => { const ids = cellCommentIds(prev); return ids.length ? withCellComments(next, ids) : next; };
    if (ri === -1) {
      const h = [...(w.__headers || [])];
      while (h.length <= ci) h.push('');
      h[ci] = keep(h[ci], cellFromEditableHtml(html));
      w.__headers = h;
    } else {
      const rows = (w.__rows || []).map(r => [...r]);
      while (rows.length <= ri) rows.push([]);
      while (rows[ri].length <= ci) rows[ri].push('');
      rows[ri][ci] = keep(rows[ri][ci], cellFromEditableHtml(html));
      w.__rows = rows;
    }
  }
  // X7 (9 Dec 2026): a proofreader comment on a whole cell (row -1: a heading cell); and taking a comment off every cell of the table
  setCellComments(ri, ci, ids) {
    const w = this.getWritable();
    if (ri === -1) { const h = [...(w.__headers || [])]; while (h.length <= ci) h.push(''); h[ci] = withCellComments(h[ci], ids); w.__headers = h; }
    else { const rows = (w.__rows || []).map(r => [...r]); while (rows.length <= ri) rows.push([]); while (rows[ri].length <= ci) rows[ri].push(''); rows[ri][ci] = withCellComments(rows[ri][ci], ids); w.__rows = rows; }
  }
  getCellCommentIds(ri, ci) {
    const cell = ri === -1 ? (this.__headers || [])[ci] : ((this.__rows || [])[ri] || [])[ci];
    return cellCommentIds(cell);
  }
  hasCellComment(id) {
    return [...(this.__headers || []), ...(this.__rows || []).flat()].some((c) => cellCommentIds(c).includes(id));
  }
  removeCellComment(id) {
    if (!this.hasCellComment(id)) return;
    const w = this.getWritable();
    const off = (c) => { const ids = cellCommentIds(c); return ids.includes(id) ? withCellComments(c, ids.filter((x) => x !== id)) : c; };
    w.__headers = (w.__headers || []).map(off);
    w.__rows = (w.__rows || []).map((r) => r.map(off));
  }
  addRow() {
    const w = this.getWritable();
    // A new row has as many cells as the table has columns (2 only for a table with no columns yet). A fixed minimum of 2 made
    // a ragged row in a one-column table, which Save wrote and the reader took for a spanning-title table (monkey 14 Nov 2026).
    const known = Math.max(w.__headers.length, ...(w.__rows.map(r => r.length)));
    const colCount = known > 0 ? known : 2;
    const newRow = Array(colCount).fill('');
    w.__rows = [...(w.__rows || []), newRow];
  }
  removeRow(ri) {
    const w = this.getWritable();
    if (w.__rows && w.__rows.length > 1) {
      w.__rows = w.__rows.filter((_, idx) => idx !== ri);
      if (Array.isArray(w.__subdivisionRows)) {
        const sr = w.__subdivisionRows.filter((i) => i !== ri).map((i) => (i > ri ? i - 1 : i));
        w.__subdivisionRows = sr.length ? sr : null;
      }
      // fmt row indexes (total rows, subheadings above a row) follow the rows they name.
      const fmt0 = w.getFmt();
      if (fmt0 && (fmt0.totalRows || fmt0.rowSubheadings)) {
        const f = { ...fmt0 };
        if (Array.isArray(f.totalRows)) f.totalRows = f.totalRows.filter((i) => i !== ri).map((i) => (i > ri ? i - 1 : i));
        if (Array.isArray(f.rowSubheadings)) f.rowSubheadings = f.rowSubheadings.filter((e) => e && e.row !== ri).map((e) => (e.row > ri ? { ...e, row: e.row - 1 } : e));
        w.setFmt(f);
      }
    }
  }
  addColumn() {
    const w = this.getWritable();
    if (w.__headers && w.__headers.length > 0) w.__headers = [...w.__headers, ''];
    w.__rows = (w.__rows || []).map(r => [...r, '']);
  }
  removeColumn(ci) {
    const w = this.getWritable();
    if (w.__headers && w.__headers.length > ci) w.__headers = w.__headers.filter((_, idx) => idx !== ci);
    if (w.__rows) w.__rows = w.__rows.map(r => r.filter((_, idx) => idx !== ci));
  }
  exportJSON() {
    return {
      type: 'emboss-table',
      version: 1,
      headers: this.__headers,
      rows: this.__rows,
      format: this.__format || 'spatial',
      ...(this.__title != null ? { title: this.__title, titlePosition: this.__titlePosition || 'in-box' } : {}),
      ...(this.__headerGroups ? { headerGroups: this.__headerGroups } : {}),
      ...(this.__printAlign ? { printAlign: this.__printAlign } : {}),
      ...(this.__columnAlign ? { columnAlign: this.__columnAlign } : {}),
      ...(this.__subdivisionRows ? { subdivisionRows: this.__subdivisionRows } : {}),
      ...(this.__subdivisionHeading != null ? { subdivisionHeading: this.__subdivisionHeading } : {}),
      ...(this.__caption != null ? { caption: this.__caption } : {}),
      ...(this.__tabletn != null ? { tabletn: this.__tabletn } : {}),
      ...(this.__tabletnRender != null ? { tabletnRender: this.__tabletnRender } : {}),
      ...(this.__noGuideDots ? { noGuideDots: true } : {}),
    };
  }
  static importJSON(j) {
    const n = new TableNode(j.headers || [], j.rows || []);
    if (j.format) n.__format = j.format;
    if (j.title != null) n.__title = j.title;
    if (j.titlePosition) n.__titlePosition = j.titlePosition === 'before-box' ? 'before-box' : 'in-box';
    if (Array.isArray(j.headerGroups) && j.headerGroups.length) n.__headerGroups = j.headerGroups;
    if (Array.isArray(j.printAlign) && j.printAlign.some(Boolean)) n.__printAlign = j.printAlign;
    if (Array.isArray(j.columnAlign) && j.columnAlign.some(Boolean)) n.__columnAlign = j.columnAlign;
    if (Array.isArray(j.subdivisionRows) && j.subdivisionRows.length) n.__subdivisionRows = j.subdivisionRows;
    if (j.subdivisionHeading != null) n.__subdivisionHeading = j.subdivisionHeading;
    if (j.caption != null) n.__caption = j.caption;
    if (j.tabletn != null) n.__tabletn = j.tabletn;
    if (j.tabletnRender === 'required' || j.tabletnRender === 'optional') n.__tabletnRender = j.tabletnRender;
    if (j.noGuideDots) n.__noGuideDots = true;
    return n;
  }
}
export const $createTableNode = (headers, rows, format = 'spatial', title = null, titlePosition = 'in-box', headerGroups = null) => {
  const t = new TableNode(headers, rows);
  if (format) t.setFormat(format);
  if (title != null) t.setTitle(title);
  t.setTitlePosition(titlePosition);
  if (headerGroups) t.setHeaderGroups(headerGroups);
  return t;
};
export const $isTableNode = (n) => n instanceof TableNode;

export class SidebarNode extends ElementNode {
  __title = '';
  __banaStyle = 'sidebar';

  static getType() { return 'emboss-sidebar'; }
  static clone(n) { return new SidebarNode(n.__title, n.__key); }
  constructor(title = '', key) {
    super(key);
    this.__title = title || '';
    this.__banaStyle = 'sidebar';
  }
  createDOM() {
    const aside = document.createElement('aside');
    aside.className = 'emboss-sidebar-card bana-style-sidebar';
    aside.dataset.banaStyle = 'sidebar';
    if (this.__title) aside.dataset.title = this.__title;
    return aside;
  }
  updateDOM(prevNode, dom) {
    if (prevNode.__title !== this.__title) {
      if (this.__title) dom.dataset.title = this.__title;
      else delete dom.dataset.title;
    }
    return false;
  }
  afterCloneFrom(prevNode) {
    if (super.afterCloneFrom) super.afterCloneFrom(prevNode);
    this.__title = prevNode.__title || '';
    this.__banaStyle = prevNode.__banaStyle || 'sidebar';
    this.__source = prevNode.__source || null;
  }
  // The source <sidebar> id and render value, kept for the save (A26).
  getSource() { return this.getLatest().__source || null; }
  setSource(src) { this.getWritable().__source = src && (src.id || src.render) ? { id: src.id || null, render: src.render || null } : null; return this; }
  getTitle() { return this.getLatest().__title || ''; }
  setTitle(t) { this.getWritable().__title = t || ''; return this; }
  getBanaStyle() { return 'sidebar'; }
  setBanaStyle() { return this; }
  exportJSON() {
    return {
      ...super.exportJSON(),
      type: 'emboss-sidebar',
      version: 1,
      title: this.__title,
      banaStyle: this.__banaStyle,
      ...(this.__source ? { source: this.__source } : {}),
    };
  }
  updateFromJSON(serializedNode) {
    if (super.updateFromJSON) super.updateFromJSON(serializedNode);
    this.__title = serializedNode.title || '';
    this.__source = serializedNode.source || null;
    return this;
  }
  static importJSON(j) {
    const node = new SidebarNode(j.title);
    node.updateFromJSON(j);
    return node;
  }
}
export const $createSidebarNode = (title) => new SidebarNode(title);
export const $isSidebarNode = (n) => n instanceof SidebarNode;
[PrintPageNode, TableNode, SidebarNode, ImageNode, GraphicNode].forEach(installFmt);   // same per-node `fmt` as paragraphs (page-turn flags, table extras, box lines, page break before a picture)

// Transcriber's Notes page (block `tnpage`, BANA 2.6.1; transcriber-pages-plan.md stage 3).
// A titled container of plain paragraphs: each paragraph is one entry, and paragraphs that share
// a noteGroup (ParagraphNode.getNoteGroup, the F-164 mechanism) are ONE entry's further
// paragraphs. The heading is NOT a child node: it is the fixed heading of the page (or the
// block's own `heading`, kept here for the save) and is shown by CSS from data-heading, so the
// braille pane's heading line has no print counterpart to link to (formatter's traceBlock gives
// it no source either) -- only the entries map to units (data-unit-idx = the k-th non-empty entry
// paragraph, tagPrintBlocks). Saves as <level1 class="bana-transcriber-notes"> (nimas-export.mjs).
export class TnPageNode extends ElementNode {
  __heading = '';
  __dismissed = [];   // ids of suggested notes the transcriber added or dismissed (kept in the undo snapshots; NOT in the saved file)
  static getType() { return 'emboss-tnpage'; }
  static clone(n) { return new TnPageNode(n.__heading, n.__key); }
  constructor(heading = '', key) {
    super(key);
    this.__heading = heading || '';
  }
  createDOM() {
    const aside = document.createElement('aside');
    aside.className = 'emboss-sidebar-card emboss-tnpage-card bana-style-tnpage';
    aside.dataset.banaStyle = 'tnpage';
    aside.dataset.heading = this.__heading || TNPAGE_DEFAULT_HEADING_UI();
    aside.setAttribute('role', 'group');
    aside.setAttribute('aria-label', aside.dataset.heading);
    return aside;
  }
  updateDOM(prevNode, dom) {
    if (prevNode.__heading !== this.__heading) {
      dom.dataset.heading = this.__heading || TNPAGE_DEFAULT_HEADING_UI();
      dom.setAttribute('aria-label', dom.dataset.heading);
    }
    return false;
  }
  afterCloneFrom(prevNode) {
    if (super.afterCloneFrom) super.afterCloneFrom(prevNode);
    this.__heading = prevNode.__heading || '';
    this.__dismissed = [...(prevNode.__dismissed || [])];
  }
  getDismissed() { return this.getLatest().__dismissed || []; }
  setDismissed(ids) { this.getWritable().__dismissed = [...ids]; return this; }
  getHeading() { return this.getLatest().__heading || ''; }
  setHeading(h) { this.getWritable().__heading = h || ''; return this; }
  getBanaStyle() { return 'tnpage'; }
  setBanaStyle() { return this; }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-tnpage', version: 1, heading: this.__heading, dismissed: this.__dismissed }; }
  updateFromJSON(j) {
    if (super.updateFromJSON) super.updateFromJSON(j);
    this.__heading = j.heading || '';
    this.__dismissed = Array.isArray(j.dismissed) ? [...j.dismissed] : [];
    return this;
  }
  static importJSON(j) { const node = new TnPageNode(j.heading); node.updateFromJSON(j); return node; }
}
export const $createTnPageNode = (heading) => new TnPageNode(heading);
export const $isTnPageNode = (n) => n instanceof TnPageNode;
// UK-8 (28 Sep, James via Paul): the UK equivalent of the Transcriber's Notes page is called "Note to
// Braille Edition" \u2014 its heading in the braille (document.mjs's tnpageHeading) AND its label here in
// the editor card, whenever the page's own heading has not been typed over.
function TNPAGE_DEFAULT_HEADING_UI() {
  return settings.mode === 'bana' ? tOr('app.editor.tnpage_heading', 'Transcriber\u2019s Notes')
    : tOr('app.editor.tnpage_heading_ukaaf', 'Note to Braille Edition');
}

// Special Symbols page (block `sympage`, BANA 2.5; G8 stage 5). Same shape as TnPageNode: a titled
// container whose heading is CSS (data-heading), not a child; each child paragraph is one entry: an
// atomic BrlNode (the symbol: braille cells in its title, print glyph as text) then the meaning as
// plain text. While `auto` is on the page is derived: syncSymPages rewrites the children from the
// document's symbols and the save writes only {auto:true}. Once the transcriber edits an entry the
// children no longer match the last sync (__sig), `auto` goes off and the entries are saved explicitly.
export class SymPageNode extends ElementNode {
  __heading = '';
  __auto = true;
  __sig = '[]';
  static getType() { return 'emboss-sympage'; }
  static clone(n) { const c = new SymPageNode(n.__heading, n.__auto, n.__sig, n.__key); return c; }
  constructor(heading = '', auto = true, sig = '[]', key) {
    super(key);
    this.__heading = heading || '';
    this.__auto = auto !== false;
    this.__sig = sig || '[]';
  }
  createDOM() {
    const aside = document.createElement('aside');
    aside.className = 'emboss-sidebar-card emboss-sympage-card bana-style-sympage';
    aside.dataset.banaStyle = 'sympage';
    aside.dataset.heading = this.__heading || SYMPAGE_DEFAULT_HEADING_UI();
    aside.dataset.auto = this.__auto ? '1' : '';
    // F12-4 (Paul, 10 Dec 2026): the note under an automatic Special Symbols page is the card's tooltip, not a line (and is in Help).
    if (this.__auto) aside.title = tOr('app.editor.sympage_auto_note', 'Listed automatically from the document. Edit an entry to fix the list.');
    aside.setAttribute('role', 'group');
    aside.setAttribute('aria-label', aside.dataset.heading);
    return aside;
  }
  updateDOM(prevNode, dom) {
    if (prevNode.__heading !== this.__heading) {
      dom.dataset.heading = this.__heading || SYMPAGE_DEFAULT_HEADING_UI();
      dom.setAttribute('aria-label', dom.dataset.heading);
    }
    if (prevNode.__auto !== this.__auto) dom.dataset.auto = this.__auto ? '1' : '';
    return false;
  }
  afterCloneFrom(prevNode) {
    if (super.afterCloneFrom) super.afterCloneFrom(prevNode);
    this.__heading = prevNode.__heading || '';
    this.__auto = prevNode.__auto;
    this.__sig = prevNode.__sig;
  }
  getHeading() { return this.getLatest().__heading || ''; }
  setHeading(h) { this.getWritable().__heading = h || ''; return this; }
  getAuto() { return this.getLatest().__auto; }
  setAuto(v) { this.getWritable().__auto = !!v; return this; }
  getSig() { return this.getLatest().__sig; }
  setSig(v) { this.getWritable().__sig = v; return this; }
  getBanaStyle() { return 'sympage'; }
  setBanaStyle() { return this; }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-sympage', version: 1, heading: this.__heading, auto: this.__auto, sig: this.__sig }; }
  updateFromJSON(j) {
    if (super.updateFromJSON) super.updateFromJSON(j);
    this.__heading = j.heading || '';
    this.__auto = j.auto !== false;
    this.__sig = j.sig || '[]';
    return this;
  }
  static importJSON(j) { const node = new SymPageNode(j.heading, j.auto, j.sig); node.updateFromJSON(j); return node; }
}
export const $createSymPageNode = (heading, auto) => new SymPageNode(heading, auto);
export const $isSymPageNode = (n) => n instanceof SymPageNode;
function SYMPAGE_DEFAULT_HEADING_UI() { return tOr('app.editor.sympage_heading', 'Special Symbols Used in This Volume'); }
// One entry paragraph <-> { braille, print?, description? } (the block's entry shape).
function $symEntryOfParagraph(p) {
  let braille = '', print = '', hasBrl = false, desc = '';
  for (const c of p.getChildren()) {
    if ($isBrlNode(c)) {
      if (!hasBrl) { hasBrl = true; braille = c.getBrl(); const tx = c.getTextContent().replace(/\u200B/g, ''); print = tx === braille ? '' : tx; }
    } else desc += c.getTextContent();
  }
  desc = desc.replace(/\s+/g, ' ').trim();
  if (!hasBrl && !desc) return null;
  const e = { braille };
  if (print) e.print = print;
  if (desc) e.description = desc;
  return e;
}
export function $symNodeEntries(node) {
  const out = [];
  for (const c of node.getChildren()) { if (c instanceof ParagraphNode) { const e = $symEntryOfParagraph(c); if (e) out.push(e); } }
  return out;
}
export function $fillSymPage(node, entries) {
  for (const c of node.getChildren()) c.remove();
  for (const e of entries) {
    const p = $createParagraphNode();
    if (e.braille || e.print) p.append($createBrlNode(e.print || e.braille, e.braille || ''));
    if (e.description) p.append($createTextNode(`${e.braille || e.print ? ' ' : ''}${e.description}`));
    node.append(p);
  }
  if (!entries.length) node.append($createParagraphNode());
}
// The automatic page's entries for a model: the dot locator, then the document's special symbols in
// braille order (collectSpecialSymbols), worded by the formatter's own symbolMeaning (format/document.mjs).
export function symDerivedEntries(blocks) {
  const found = collectSpecialSymbols(blocks.filter((b) => b && b.type !== 'sympage'), {});
  if (!found.length) return [];
  return [{ braille: '', print: '.=', description: 'Dot locator, precedes listed symbols' },
    ...found.map((d) => {
      const t = String(d.print ?? '').trim();
      const description = symbolMeaning({ print: d.print, name: d.name });
      return { braille: d.braille, ...(t ? { print: t } : {}), ...(description ? { description } : {}) };
    })];
}

// ---- Title Page (block `titlepage`, BANA Formats 2016 §2.3, K29 Stage 1c; design doc
// transcriber-pages-customisation-design.md §4). Three node types, nested like ListNode/ListItemNode:
//   TitlePageNode (the card, an <aside role="group">) -> TpSegmentNode (one per segment, a labelled
//   <div role="group">, design §4 "labelled segment groups") -> ordinary ParagraphNode lines, each a
//   mix of plain TextNode runs and TpFieldNode chips (atomic, like BrlNode — design §4 "Fields are
//   atomic chips, like the existing BrlNode").
// `auto`/`sig` on TitlePageNode is the SAME pattern as SymPageNode's own auto/sig (see that class's
// comment): while auto, the WHOLE card is regenerated from the document's live fields on every render
// (syncTitlePages, called from render()); the transcriber typing on the page (adding/deleting/retyping
// a line) flips auto off (the update listener below), same trigger as SymPageNode's. Unlike SymPageNode,
// `sig` here is a STRUCTURAL signature ONLY (titlePageStructureSig, field-registry.mjs) — which lines,
// fields and (for a list field) indices exist, with field VALUES stripped out — because TP-6
// (decisions.md) requires field values to keep updating even on an edited page ("fields are always
// live... typing over a field's value turns that field into plain text on that page only"); only a
// change to the STRUCTURE (a line added/removed/retyped) counts as an edit. syncTitlePages refreshes
// an edited page's existing chips' VALUES in place (never touching line structure) using
// field-registry.mjs's refreshTitlePageValues — the SAME function format/document.mjs's traceTitlePage
// now uses for the braille, so the card and the braille can never show two different current values.
// K29 Stage 1c rework (Fable review): a chip's `idx` (only set for a LIST field — authors, isbn —
// design §3.1) identifies WHICH entry it stands for, so refreshTitlePageValues can find the right
// value again even if the list has since grown or shrunk, rather than assuming chips stay lined up
// by position (this stage's ORIGINAL, since-removed limitation).
export const TP_FIELD_EMPTY = '​';   // keeps an empty chip's TextNode alive, same technique as BrlNode's BRL_EMPTY
function tpFieldAriaLabel(field, rawText) {
  const label = TP_FIELD_LABELS[field] || field || '';
  const value = String(rawText || '').replace(/​/g, '');
  // design §4: "A screen reader announces a chip as, for example, 'Print pages, field, i-x and 1-44';
  // an empty field says 'empty, line not brailled'."
  return value ? (t('app.titlepage_card.field_aria', { label, value }) || `${label}, field, ${value}`)
    : (t('app.titlepage_card.field_empty_aria', { label }) || `${label}, empty, line not brailled`);
}
export class TpFieldNode extends TextNode {
  static getType() { return 'emboss-tpfield'; }
  static clone(n) { return new TpFieldNode(n.__text, n.__field, n.__idx, n.__key); }
  constructor(value = '', field = '', idx = null, key) {
    super(value || TP_FIELD_EMPTY, key);
    this.__field = field || '';
    this.__idx = idx == null ? null : Number(idx);
  }
  getField() { return this.getLatest().__field; }
  getIdx() { return this.getLatest().__idx; }
  getFieldValue() { return this.getTextContent().replace(/​/g, ''); }
  createDOM(config) {
    const dom = super.createDOM(config);
    dom.classList.add('tp-field-chip');
    dom.title = this.__field;
    dom.setAttribute('aria-label', tpFieldAriaLabel(this.__field, this.getTextContent()));
    return dom;
  }
  updateDOM(prevNode, dom, config) {
    const changed = super.updateDOM(prevNode, dom, config) || false;
    if (prevNode.__field !== this.__field || prevNode.getTextContent() !== this.getTextContent()) {
      dom.title = this.__field;
      dom.setAttribute('aria-label', tpFieldAriaLabel(this.__field, this.getTextContent()));
    }
    return changed;
  }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-tpfield', version: 1, field: this.__field, idx: this.__idx }; }
  static importJSON(j) { return new TpFieldNode(j.text || '', j.field || '', j.idx ?? null).updateFromJSON(j).setMode('token'); }
}
export const $createTpFieldNode = (value, field, idx) => new TpFieldNode(value, field, idx).setMode('token');
export const $isTpFieldNode = (n) => n instanceof TpFieldNode;

export class TpSegmentNode extends ElementNode {
  __name = '';
  static getType() { return 'emboss-tpsegment'; }
  static clone(n) { return new TpSegmentNode(n.__name, n.__key); }
  constructor(name = '', key) { super(key); this.__name = name || ''; }
  createDOM() {
    const div = document.createElement('div');
    div.className = 'tp-segment';
    div.setAttribute('role', 'group');
    div.setAttribute('aria-label', this.__name);
    div.dataset.segment = this.__name;
    return div;
  }
  updateDOM(prevNode, dom) {
    if (prevNode.__name !== this.__name) { dom.setAttribute('aria-label', this.__name); dom.dataset.segment = this.__name; }
    return false;
  }
  afterCloneFrom(prevNode) { if (super.afterCloneFrom) super.afterCloneFrom(prevNode); this.__name = prevNode.__name || ''; }
  getName() { return this.getLatest().__name; }
  setName(n) { this.getWritable().__name = n || ''; return this; }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-tpsegment', version: 1, name: this.__name }; }
  updateFromJSON(j) { if (super.updateFromJSON) super.updateFromJSON(j); this.__name = j.name || ''; return this; }
  static importJSON(j) { const node = new TpSegmentNode(j.name); node.updateFromJSON(j); return node; }
}
const $createTpSegmentNode = (name) => new TpSegmentNode(name);
export const $isTpSegmentNode = (n) => n instanceof TpSegmentNode;

function TITLEPAGE_HEADING_UI() { return tOr('app.editor.titlepage_heading', 'Title Page'); }
export class TitlePageNode extends ElementNode {
  __auto = true;
  __sig = '[]';
  static getType() { return 'emboss-titlepage'; }
  static clone(n) { return new TitlePageNode(n.__auto, n.__sig, n.__key); }
  constructor(auto = true, sig = '[]', key) {
    super(key);
    this.__auto = auto !== false;
    this.__sig = sig || '[]';
  }
  createDOM() {
    const aside = document.createElement('aside');
    aside.className = 'emboss-sidebar-card emboss-titlepage-card bana-style-titlepage';
    aside.dataset.banaStyle = 'titlepage';
    aside.dataset.heading = TITLEPAGE_HEADING_UI();
    aside.dataset.auto = this.__auto ? '1' : '';
    aside.dataset.editedNote = tOr('app.editor.titlepage_edited_note', 'The template changed since you edited this page.');
    aside.setAttribute('role', 'group');
    aside.setAttribute('aria-label', aside.dataset.heading);
    return aside;
  }
  updateDOM(prevNode, dom) {
    if (prevNode.__auto !== this.__auto) dom.dataset.auto = this.__auto ? '1' : '';
    return false;
  }
  afterCloneFrom(prevNode) { if (super.afterCloneFrom) super.afterCloneFrom(prevNode); this.__auto = prevNode.__auto; this.__sig = prevNode.__sig; }
  getAuto() { return this.getLatest().__auto; }
  setAuto(v) { this.getWritable().__auto = !!v; return this; }
  getSig() { return this.getLatest().__sig; }
  setSig(v) { this.getWritable().__sig = v; return this; }
  getBanaStyle() { return 'titlepage'; }
  setBanaStyle() { return this; }
  exportJSON() { return { ...super.exportJSON(), type: 'emboss-titlepage', version: 1, auto: this.__auto, sig: this.__sig }; }
  updateFromJSON(j) { if (super.updateFromJSON) super.updateFromJSON(j); this.__auto = j.auto !== false; this.__sig = j.sig || '[]'; return this; }
  static importJSON(j) { const node = new TitlePageNode(j.auto, j.sig); node.updateFromJSON(j); return node; }
}
export const $createTitlePageNode = (auto = true, sig = '[]') => new TitlePageNode(auto, sig);
export const $isTitlePageNode = (n) => n instanceof TitlePageNode;

// Build/replace a TitlePageNode's full content from a titlePageTemplateSegments()-shaped array (used for a
// fresh auto page, Regenerate, and restoring an edited page's saved segments on load — all three just
// hand this a segments array; only WHERE the array comes from differs).
export function $fillTitlePage(node, segments) {
  for (const c of node.getChildren()) c.remove();
  for (const seg of Array.isArray(segments) ? segments : []) {
    if (!seg || !Array.isArray(seg.lines) || !seg.lines.length) continue;
    const segNode = $createTpSegmentNode(seg.name);
    for (const l of seg.lines) {
      const p = $createParagraphNode();
      for (const part of (l.parts || [])) {
        if (part && 'fld' in part) p.append($createTpFieldNode(part.value, part.fld, part.idx));
        else if (part && part.lit) p.append($createTextNode(part.lit));
      }
      // K29 Stage 1c rework: etAl/cell3 are LAYOUT hints the shared template still decides
      // (field-registry.mjs's titlePageTemplateSegments) — kept on the paragraph's own `fmt` (the
      // same per-node mechanism BANA margins/page-turn flags already use, installFmt above) so an
      // edited page's braille (format/document.mjs's traceTitlePage) can still apply the "et al."
      // uncontracted tail / cell-3 indent even after a save/reload — see nimas-export.mjs/parse.mjs
      // for the DTBook form (bana-tp-etal/bana-tp-cell3 class tokens on the <p>).
      if (l.etAl || l.cell3) p.setFmt({ ...(l.etAl ? { etAl: true } : {}), ...(l.cell3 ? { cell3: true } : {}) });
      if (p.getChildrenSize()) segNode.append(p);
    }
    if (segNode.getChildrenSize()) node.append(segNode);
  }
}
// Read a TitlePageNode's current content back into the same titlePageTemplateSegments() shape (for
// saving to the block model, and for computing its structural signature) — the inverse of $fillTitlePage.
export function $titlePageSegments(node) {
  const segs = [];
  for (const c of node.getChildren()) {
    if (!$isTpSegmentNode(c)) continue;
    const lines = [];
    for (const p of c.getChildren()) {
      if (!(p instanceof ParagraphNode)) continue;
      const parts = [];
      for (const ch of p.getChildren()) {
        if ($isTpFieldNode(ch)) parts.push({ fld: ch.getField(), ...(ch.getIdx() != null ? { idx: ch.getIdx() } : {}), value: ch.getFieldValue() });
        else { const txt = ch.getTextContent(); if (txt) parts.push({ lit: txt }); }
      }
      if (parts.length) {
        const f = typeof p.getFmt === 'function' ? p.getFmt() : null;
        lines.push({ parts, ...(f?.etAl ? { etAl: true } : {}), ...(f?.cell3 ? { cell3: true } : {}) });
      }
    }
    segs.push({ name: c.getName(), lines });
  }
  return segs;
}
