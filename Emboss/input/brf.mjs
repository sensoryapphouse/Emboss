// X5 (Paul, 1 Nov 2026): open a BRF. A .brf (.brl) is formatted braille: pages (form feeds), lines, running heads and page numbers.
// parseBrf(text) -> a document model whose text is the file's own braille, cell for cell:
//   - model.sourceBrf: the file, normalised (upper-case BRF ASCII, CRLF lines, form feeds between pages). Quick Mode shows and downloads
//     exactly this ("re-emboss it exactly"); the editor ignores it and reflows the blocks below to the page size chosen.
//   - model.brfLayout: { cells, lines, pages } found in the file (the longest line, the longest page).
//   - blocks: paragraphs (a line indented two cells, or after a blank line, starts one; a line at the margin continues it), centred lines
//     as headings, and a print page change line ("------#BC") as a print page break. Each block's text is Unicode braille marked as typed
//     braille (segment.sixkey, X9), so it brailles exactly as it is and the editor shows what it reads as. Page furniture - the running head
//     and the page numbers on a page's first and last lines - and box lines are left out; the reflowed braille gets its own.
// Lists, tables and poetry come in as plain paragraphs (their layout is in the spaces, which reflowing cannot keep); a warning says so.
import { brfToUnicodeBraille } from '../engine/brf-ascii.mjs';

const LOWER_TO_UPPER = { '`': '@', '{': '[', '|': '\\', '}': ']', '~': '^' };
const normaliseBrf = (s) => String(s).replace(/[a-z`{|}~]/g, (c) => LOWER_TO_UPPER[c] || c.toUpperCase());
// a braille page or print page number: optional series/continuation letters, then a number sign and digits a-j (#BC, T#A, P#A, A#BC)
const PAGE_NUM_RE = /^[A-Z]{0,2}#[A-J]+$/;
const PRINT_CHANGE_RE = /^-{4,}([A-Z]{0,2}#[A-J]+|[A-Z]+)$/;   // BANA 1.11.4: a full line of dashes ending in the new print page number
const BOX_LINE_RE = /^(7{6,}|G{6,}|3{6,}|_{6,})$/;
const brlDigits = (s) => String(s).replace(/^#/, '').replace(/[A-J]/g, (c) => String('ABCDEFGHIJ'.indexOf(c) + 1).replace('10', '0'));
// "#BC" -> "23"; "A#BC" (a continuation page) -> "a23"; "T#A" -> "t1"; letters only (roman numbers in braille letters) kept as they are
function pageNumberPrint(tok) {
  const m = /^([A-Z]{0,2})#([A-J]+)$/.exec(tok);
  return m ? m[1].toLowerCase() + brlDigits(m[2]) : tok.toLowerCase();
}
// The page furniture on a page's first or last line: the line ends in a page number, set off by three or more spaces, and the rest is
// empty or centred-looking (a running head). Returns the number token or null.
function furnitureNumber(line, cells) {
  const m = /^(.*?)\s{3,}(\S+)$/.exec(line) || /^(\s*)(\S+)$/.exec(line);
  if (!m || !PAGE_NUM_RE.test(m[2])) return null;
  const rest = m[1];
  if (!rest.trim()) return m[2];
  const lead = rest.length - rest.trimStart().length;
  return lead >= 2 || rest.trim().length < cells / 2 ? m[2] : null;
}

export function looksLikeBrf(text) {
  const s = String(text || '');
  if (!s.trim()) return false;
  // BRF ASCII is printable ASCII, line breaks and form feeds only
  return /^[\x20-\x7e\r\n\f]*$/.test(s);
}

export function parseBrf(text) {
  const src = normaliseBrf(String(text || '').replace(/\r\n?/g, '\n'));
  const pages = src.split('\f').map((p) => p.replace(/\n+$/, '').split('\n'));
  if (pages.length > 1 && pages[pages.length - 1].every((l) => !l.trim())) pages.pop();
  const cells = Math.max(1, ...pages.flat().map((l) => l.replace(/\s+$/, '').length));
  const lines = Math.max(1, ...pages.map((p) => p.length));
  const sourceBrf = pages.map((p) => p.map((l) => l.replace(/\s+$/, '')).join('\r\n')).join('\r\n\f');
  const blocks = [];
  const warnings = [];
  let para = null, heading = null, laidOut = false;
  const flush = () => {
    for (const b of [heading, para]) {
      if (!b) continue;
      const brf = b.lines.join(' ').replace(/ {2,}/g, ' ').trim();
      if (!brf) continue;
      const uni = brf.split(' ').map(brfToUnicodeBraille).join(' ');   // word spaces stay spaces: the reflow breaks lines there
      blocks.push(b.kind === 'heading'
        ? { type: 'heading', level: 1, text: uni, segments: [{ type: 'text', text: uni, sixkey: {} }] }
        : { type: 'para', brailleText: true, text: uni, segments: [{ type: 'text', text: uni, sixkey: {} }] });
    }
    para = null; heading = null;
  };
  let firstPrint = null, titleLeftOut = false;
  const headText = (l) => String(l || '').trim().replace(/\s{3,}\S+$/, '').trim();
  if (pages.length > 1 && pages[0][0] && /^\s{3,}\S/.test(pages[0][0]) && pages.slice(1).some((p) => headText(p[0]) === headText(pages[0][0]))) {
    pages[0] = pages[0].slice(1); titleLeftOut = true;          // BANA 1.8: the title on page 1 is the running head of the pages after
  }
  pages.forEach((page, pi) => {
    let body = page.slice();
    // first line: a running head and/or the print page number (BANA), or the braille page number (UKAAF)
    if (body.length && furnitureNumber(body[0], cells)) {
      const tok = furnitureNumber(body[0], cells);
      if (pi === 0 && firstPrint == null && !/^[TP]#/.test(tok)) firstPrint = tok;
      body = body.slice(1);
    } else if (body.length && body[0].trim() && /^\s{3,}\S/.test(body[0]) && pi > 0 && body[0].trim().length <= cells - 6) {
      // a running head with no number on this page: centred and repeated from the page before
      const prevHead = pages[pi - 1][0] ? pages[pi - 1][0].trim().replace(/\s{3,}\S+$/, '') : '';
      if (prevHead && body[0].trim().replace(/\s{3,}\S+$/, '') === prevHead) body = body.slice(1);
    }
    // last non-blank line: the braille page number (BANA, bottom right)
    let last = body.length - 1; while (last >= 0 && !body[last].trim()) last--;
    if (last >= 0 && furnitureNumber(body[last], cells) && body[last].trim().split(/\s+/).length <= 2 && /^\s{3,}/.test(body[last].replace(/^(\S+)?/, ''))) body = body.slice(0, last);
    for (const raw of body) {
      const line = raw.replace(/\s+$/, '');
      if (!line.trim()) { flush(); continue; }
      const ch = PRINT_CHANGE_RE.exec(line.trim());
      if (ch && line.trim().length >= Math.min(cells, 12)) { flush(); blocks.push({ type: 'pagenum', page: pageNumberPrint(ch[1]), text: pageNumberPrint(ch[1]) }); continue; }
      if (BOX_LINE_RE.test(line.trim())) { flush(); laidOut = true; continue; }
      const lead = line.length - line.trimStart().length;
      const trail = cells - line.length;
      const centred = lead >= 4 && Math.abs(lead - trail) <= 2;
      if (centred) { if (para) flush(); (heading || (heading = { kind: 'heading', lines: [] })).lines.push(line.trim()); continue; }
      if (heading) flush();
      if (lead >= 4) laidOut = true;                     // a list, a table column or a poem's runover: brought in as a paragraph
      if (!para || lead >= 2) { flush(); para = { kind: 'para', lines: [] }; }
      para.lines.push(line.trim());
    }
    // a paragraph runs on across a page break when the next page's first text line is at the margin
  });
  flush();
  if (firstPrint && !blocks.some((b) => b.type === 'pagenum')) blocks.unshift({ type: 'pagenum', page: pageNumberPrint(firstPrint), text: pageNumberPrint(firstPrint) });
  else if (firstPrint && blocks[0] && blocks[0].type !== 'pagenum') blocks.unshift({ type: 'pagenum', page: pageNumberPrint(firstPrint), text: pageNumberPrint(firstPrint) });
  if (titleLeftOut) warnings.push('The running head (the book\'s title) was left out of the text. Type the title in the Title field and Emboss puts it back on every page.');
  if (laidOut) warnings.push('This braille file has lists, tables, boxes or poetry laid out with spaces. In the editor they come in as plain paragraphs; Quick Mode shows the file exactly as it is.');
  return { title: null, blocks, warnings, sourceBrf, brfLayout: { cells, lines, pages: pages.length }, sourceKind: 'brf' };
}
