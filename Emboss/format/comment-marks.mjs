// X7 (Paul, 5 Dec 2026): proofreader comments. A comment is attached to a stretch of text; it is never part of the braille.
//
// In the document model a comment is two things:
//   - model.comments: [{ id: 'c3', text, author, date, done }]                      (the comments themselves)
//   - holder.comments: [{ id: 'c3', start, end }] on a block or list item           (where each one is attached)
// where start/end are offsets into the holder's plain text: its segments' texts joined, or its text when it has no segments.
// The braille formatter reads neither, so the braille is the same with or without comments.
//
// Saving and reading use marker characters, as sub/superscripts do (U+E000-U+E002): before a save the markers are put into the text
// at the comments' offsets, and the save turns each into an empty <span class="emboss-comment-start c3"/> (or -end); reading turns those
// spans back into markers, and stripCommentMarkers takes them out again and records the offsets. Each marker is one plane-15
// private-use character that names its comment and edge: U+F0000 + 2n for the start of comment cN, + 1 for its end.

import { cellSegments } from './cell-markup.mjs';

const BASE = 0xF0000;
const MAX_N = 32766;
export const COMMENT_MARKER_RE = /[\u{F0000}-\u{FFFFD}]/gu;

export function commentNumber(id) {
  const m = /^c(\d+)$/.exec(String(id || ''));
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_N ? n : null;
}
export function commentMarker(id, edge) {
  const n = commentNumber(id);
  return n == null ? '' : String.fromCodePoint(BASE + 2 * n + (edge === 'end' ? 1 : 0));
}
export function readCommentMarker(ch) {
  const cp = typeof ch === 'string' ? ch.codePointAt(0) : NaN;
  if (!(cp >= BASE + 2 && cp <= BASE + 2 * MAX_N + 1)) return null;
  const k = cp - BASE;
  return { id: `c${k >> 1}`, edge: (k & 1) ? 'end' : 'start' };
}
/** The marker for a saved span's class ("emboss-comment-start c3"), or '' when the class is not one. */
export function commentMarkerFromClass(cls) {
  const m = /(?:^|\s)emboss-comment-(start|end)(?:\s|$)/i.exec(cls || '');
  const id = /(?:^|\s)(c\d+)(?:\s|$)/i.exec(cls || '');
  return m && id ? commentMarker(id[1].toLowerCase(), m[1].toLowerCase()) : '';
}
/** The saved span for one marker. */
export function commentMarkerXml(ch) {
  const r = readCommentMarker(ch);
  return r ? `<span class="emboss-comment-${r.edge} ${r.id}"></span>` : '';
}

/** A holder's plain text, the text comment offsets count in. */
export function holderPlainText(h) {
  if (Array.isArray(h.segments)) return h.segments.map((g) => (g && typeof g.text === 'string' ? g.text : '')).join('');
  return typeof h.text === 'string' ? h.text : '';
}

// Takes the markers out of one string, returning the string and the markers found with their offsets in it.
function takeMarkers(s, base, found) {
  if (typeof s !== 'string' || !s) return s;
  let out = '';
  for (const ch of s) {
    const r = readCommentMarker(ch);
    if (r) found.push({ ...r, at: base + out.length });
    else out += ch;
  }
  return out;
}
function rangesFrom(found, len) {
  const ranges = [];
  const open = new Map();
  for (const f of found) {
    if (f.edge === 'start') { if (!open.has(f.id)) open.set(f.id, f.at); continue; }
    const s = open.has(f.id) ? open.get(f.id) : 0;            // an end with no start here: the comment began in an earlier paragraph
    open.delete(f.id);
    if (f.at > s) ranges.push({ id: f.id, start: s, end: f.at });
  }
  for (const [id, s] of open) if (len > s) ranges.push({ id, start: s, end: len });   // ... or goes on into the next one
  ranges.sort((a, b) => a.start - b.start || a.end - b.end);
  return ranges;
}
function stripString(s) { return typeof s === 'string' && s.search(COMMENT_MARKER_RE) >= 0 ? s.replace(COMMENT_MARKER_RE, '') : s; }

/**
 * Takes every comment marker out of a document model (in place), recording each holder's comments (holder.comments) as offsets.
 * Text segments that held nothing but markers are dropped. Returns the model.
 */
export function stripCommentMarkers(model) {
  const seen = new Set();
  const emptied = new WeakSet();                             // text segments that held nothing but markers: dropped from their list
  const visit = (o) => {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o)) {
      for (let i = 0; i < o.length; i++) {
        if (typeof o[i] === 'string' && o[i].search(COMMENT_MARKER_RE) >= 0) {   // X7: a plain table cell read with a comment: an object cell keeps it
          const found = [];
          const text = takeMarkers(o[i], 0, found);
          const r = rangesFrom(found, text.length);
          o[i] = r.length ? { text, comments: r } : text;
        }
      }
      for (const x of o) visit(x);
      for (let i = o.length - 1; i >= 0; i--) if (o[i] && typeof o[i] === 'object' && emptied.has(o[i])) o.splice(i, 1);
      return;
    }
    if (Array.isArray(o.segments)) {
      const found = [];
      let pos = 0;
      for (const g of o.segments) {
        if (!g || typeof g !== 'object' || typeof g.text !== 'string') continue;
        const had = g.text;
        g.text = takeMarkers(had, pos, found);
        if (had !== g.text && g.text === '' && g.type === 'text') emptied.add(g);
        pos += g.text.length;
      }
      if (found.length) {
        const r = rangesFrom(found, pos);
        if (r.length) o.comments = r;
      }
    } else if (typeof o.text === 'string' && o.type !== 'text' && o.text.search(COMMENT_MARKER_RE) >= 0) {
      const found = [];
      o.text = takeMarkers(o.text, 0, found);
      const r = rangesFrom(found, o.text.length);
      if (r.length) o.comments = r;
    } else if (typeof o.text === 'string' && o.type === 'text') {   // a run outside a holder's own segments (a glossary term's, a caption's ...)
      const had = o.text;
      o.text = stripString(had);
      if (had !== o.text && o.text === '') emptied.add(o);
    }
    for (const k of Object.keys(o)) {
      if (k === 'comments') continue;
      const v = o[k];
      if (typeof v === 'string') o[k] = stripString(v);
      else if (v && typeof v === 'object') visit(v);
    }
  };
  visit(model);
  return model;
}

// Puts a holder's comment markers into its text (in place). At a boundary between two segments a start goes at the beginning of the
// next text segment and an end at the end of the previous one, so the markers never make a segment of their own where a text one is near.
function injectHolder(h) {
  const ranges = Array.isArray(h.comments) ? h.comments.filter((r) => r && commentNumber(r.id) != null && r.end > r.start) : [];
  delete h.comments;
  if (!ranges.length) return;
  const marks = [];
  for (const r of ranges) { marks.push({ at: r.start, ch: commentMarker(r.id, 'start'), end: false }); marks.push({ at: r.end, ch: commentMarker(r.id, 'end'), end: true }); }
  // ends before starts at one offset (one comment ends where the next begins), and the later-ending one inside
  marks.sort((a, b) => a.at - b.at || (a.end === b.end ? 0 : a.end ? -1 : 1));
  if (!Array.isArray(h.segments)) {
    if (typeof h.text !== 'string') return;
    let out = '', i = 0;
    for (const m of marks) { const at = Math.min(m.at, h.text.length); out += h.text.slice(i, at) + m.ch; i = Math.max(i, at); }
    h.text = out + h.text.slice(i);
    if (Array.isArray(h.sixkey)) {                         // six-key ranges count in the same text: move them past the markers before them
      const shift = (p) => marks.filter((m) => m.at < p || (m.at === p && m.end)).length * 2;
      h.sixkey = h.sixkey.map((k) => ({ ...k, start: k.start + shift(k.start), end: k.end + shift(k.end) }));
    }
    return;
  }
  const segs = h.segments;
  const spans = [];
  let pos = 0;
  for (const g of segs) { const len = g && typeof g.text === 'string' ? g.text.length : 0; spans.push({ s: pos, e: pos + len, text: !!(g && g.type === 'text' && typeof g.text === 'string') }); pos += len; }
  const extra = segs.map(() => []);                          // [offsetInSegment, ch] per segment
  const lead = [];                                           // markers that need a text segment of their own, by index to insert before
  for (const m of marks) {
    const at = Math.min(m.at, pos);
    let k = -1;
    const inside = spans.findIndex((sp) => sp.text && at > sp.s && at < sp.e);
    if (inside >= 0) k = inside;
    else if (m.end) { for (let j = spans.length - 1; j >= 0; j--) if (spans[j].text && spans[j].e === at) { k = j; break; } if (k < 0) k = spans.findIndex((sp) => sp.text && sp.s === at); }
    else { k = spans.findIndex((sp) => sp.text && sp.s === at); if (k < 0) for (let j = spans.length - 1; j >= 0; j--) if (spans[j].text && spans[j].e === at) { k = j; break; } }
    if (k >= 0) extra[k].push([at - spans[k].s, m.ch]);
    else { let before = spans.findIndex((sp) => sp.s >= at && sp.e > sp.s); if (before < 0) before = segs.length; lead.push([before, m.ch]); }
  }
  segs.forEach((g, k) => {
    if (!extra[k].length) return;
    let out = '', i = 0;
    for (const [off, ch] of extra[k]) { out += g.text.slice(i, off) + ch; i = Math.max(i, off); }
    g.text = out + g.text.slice(i);
  });
  for (let j = lead.length - 1; j >= 0; j--) segs.splice(lead[j][0], 0, { type: 'text', text: lead[j][1] });
}

/** Puts comment markers into a copy-to-be-saved document model (in place): every holder's `comments` becomes markers in its text. */
export function injectCommentMarkers(model, { skip = null } = {}) {
  const seen = new Set();
  const visit = (o) => {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    if (skip && !Array.isArray(o) && skip(o)) return;
    if (Array.isArray(o)) { for (const x of o) visit(x); return; }
    if (Array.isArray(o.comments) && (Array.isArray(o.segments) || typeof o.text === 'string')) injectHolder(o);
    for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object') visit(v); }
  };
  visit(model);
  return model;
}

/** True when any holder in the model has a comment attached. */
export function modelHasCommentRanges(model) {
  let any = false;
  const seen = new Set();
  const visit = (o) => {
    if (any || !o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o)) { for (const x of o) visit(x); return; }
    if (Array.isArray(o.comments) && o.comments.length && o.comments[0] && o.comments[0].start != null) { any = true; return; }
    for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object') visit(v); }
  };
  visit(model);
  return any;
}

/** Turns the markers in saved XML into spans (in text) and drops any that landed inside a tag (an attribute made from the text). */
export function commentMarkersToXml(xml) {
  if (!COMMENT_MARKER_RE.test(xml)) { COMMENT_MARKER_RE.lastIndex = 0; return xml; }
  COMMENT_MARKER_RE.lastIndex = 0;
  let out = '', inTag = false;
  for (const ch of xml) {
    if (ch === '<') inTag = true;
    else if (ch === '>') inTag = false;
    const r = readCommentMarker(ch);
    if (!r) { out += ch; continue; }
    if (!inTag) out += commentMarkerXml(ch);
  }
  return out;
}

/** Cleans the comments read from a file or kept by the editor: [{ id, text, author, date, done }]. */
export function cleanComments(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const ids = new Set();
  for (const c of list) {
    if (!c || typeof c !== 'object' || commentNumber(c.id) == null || ids.has(c.id)) continue;
    ids.add(c.id);
    out.push({
      id: c.id,
      text: String(c.text == null ? '' : c.text).slice(0, 5000),
      author: String(c.author == null ? '' : c.author).replace(/\s+/g, ' ').trim().slice(0, 100),
      date: String(c.date == null ? '' : c.date).slice(0, 40),
      ...(c.done ? { done: true } : {}),
    });
  }
  return out;
}
export const COMMENTS_META_NAME = 'emboss-comments';

// In the editor a commented run of text carries its comments in its Lexical style, as the editor's other run marks do (build-model.mjs's
// --bana-ignore-font and --bana-lang): "--emboss-comment: .c1.c3.;". Lexical keeps a style through typing, undo and copying, and never
// joins two runs whose styles differ. The dots let CSS find one comment's text: [style*=".c3."].
const COMMENT_STYLE_RE = /--emboss-comment\s*:\s*([^;]*);?\s*/;
export function commentIdsOfStyle(style) {
  const m = COMMENT_STYLE_RE.exec(style || '');
  return m ? m[1].split('.').map((x) => x.trim()).filter((x) => commentNumber(x) != null) : [];
}
export function withCommentIds(style, ids) {
  const rest = String(style || '').replace(COMMENT_STYLE_RE, '').trim();
  const list = [...new Set((ids || []).filter((x) => commentNumber(x) != null))].sort((a, b) => commentNumber(a) - commentNumber(b));
  return [rest, list.length ? `--emboss-comment: .${list.join('.')}.;` : ''].filter(Boolean).join(' ');
}

/**
 * Maps offsets in `raw` to offsets in raw.replace(/\s+/g, ' ').trim(), the text a plain paragraph keeps. Returns the ranges moved
 * (empty ones dropped).
 */
export function rangesThroughCollapse(raw, ranges) {
  const map = new Array(raw.length + 1);
  let out = 0, lead = true, inSpace = false;
  for (let i = 0; i < raw.length; i++) {
    map[i] = out;
    const sp = /\s/.test(raw[i]);
    if (sp) { if (!lead && !inSpace) { out++; } inSpace = true; }
    else { lead = false; inSpace = false; out++; }
  }
  map[raw.length] = out;
  const len = raw.replace(/\s+/g, ' ').trim().length;
  return ranges.map((r) => ({ id: r.id, start: Math.min(map[r.start] ?? len, len), end: Math.min(map[r.end] ?? len, len) })).filter((r) => r.end > r.start);
}

// X7 in table cells (9 Dec 2026): a comment is on a whole cell - its comments are { id, start: 0, end: the cell's length } on an object cell, so the
// save and the reader treat a cell like any other holder. A plain (string) cell becomes { text, segments } (the same runs, so the same braille).
export function cellCommentIds(cell) {
  return cell && typeof cell === 'object' && Array.isArray(cell.comments) ? [...new Set(cell.comments.map((r) => r && r.id).filter((x) => commentNumber(x) != null))] : [];
}
export function withCellComments(cell, ids) {
  const list = [...new Set((ids || []).filter((x) => commentNumber(x) != null))];
  const isObj = cell != null && typeof cell === 'object' && !Array.isArray(cell);
  if (!list.length) {
    if (!isObj || !cell.comments) return cell;
    const { comments, ...rest } = cell;
    return rest;
  }
  const segs = cellSegments(cell).map((g) => ({ ...g }));
  const base = isObj ? { ...cell } : { text: segs.map((g) => (g.type === 'math' ? (g.latex || '') : (g.text || ''))).join('') };
  if (!isObj && (segs.length > 1 || (segs[0] && Object.keys(segs[0]).some((k) => k !== 'type' && k !== 'text')))) base.segments = segs;
  const len = Array.isArray(base.segments) ? base.segments.reduce((n, g) => n + (g && typeof g.text === 'string' ? g.text.length : 0), 0) : String(base.text || '').length;
  base.comments = list.sort((a, b) => commentNumber(a) - commentNumber(b)).map((id) => ({ id, start: 0, end: Math.max(1, len) }));
  return base;
}
