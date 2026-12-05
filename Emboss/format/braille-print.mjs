// X6 (Paul, 1 Nov 2026; 5 Dec 2026: "Add Export > Print braille"): the braille printed in ink, for a sighted teacher, parent or proofreader -
// never for embossing. One braille page to a printed sheet, the braille as dots (Unicode braille), and, when asked, the print each braille
// line came from in small type above it (the braille pane's "Print above each line": web/editor/cell-text.mjs interlineRowTexts gives one
// text per BRF line, in the same order as the lines of `brf`).
// Pure and Node-testable (tests/braille_print.test.mjs): braillePrintHtml({ brf, title, lineTexts, interline, lang, labels }) -> a whole HTML page.
import { brfToUnicodeBraille } from '../engine/brf-ascii.mjs';

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The pages of a BRF, each a list of its lines (a final empty line dropped), with each line's index in the whole BRF. */
export function brfPages(brf) {
  const out = [];
  let at = 0;
  for (const page of String(brf || '').split('\f')) {
    const lines = page.split(/\r\n|\n/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    out.push(lines.map((l, k) => ({ brl: l, index: at + k })));
    at += lines.length;
  }
  while (out.length > 1 && !out[out.length - 1].some((l) => l.brl.trim())) out.pop();   // the BRF's trailing form feed
  return out;
}

export function braillePrintHtml({ brf, title = '', lineTexts = null, interline = false, lang = 'en', labels = {} } = {}) {
  const L = { page: 'Braille page {n} of {total}', ...labels };
  const pages = brfPages(brf);
  const withPrint = !!interline && Array.isArray(lineTexts);
  const body = pages.map((lines, p) => {
    const rows = lines.map(({ brl, index }) => {
      const print = withPrint ? String(lineTexts[index] || '') : '';
      const dots = brfToUnicodeBraille(brl).replace(/ /g, '⠀') || '⠀';
      return `<div class="line">${withPrint ? `<div class="print">${print ? esc(print) : '&nbsp;'}</div>` : ''}<div class="brl">${esc(dots)}</div></div>`;
    }).join('\n');
    const head = L.page.replace('{n}', String(p + 1)).replace('{total}', String(pages.length));
    return `<section class="sheet" aria-label="${esc(head)}"><p class="head">${esc(title ? `${title} - ${head}` : head)}</p>\n${rows}\n</section>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="${esc(lang)}"><head><meta charset="utf-8"><title>${esc(title || 'Braille')}</title>
<style>
  @page { margin: 15mm; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #000; background: #fff; }
  .sheet { break-after: page; page-break-after: always; padding: 0 0 4mm; }
  .sheet:last-child { break-after: auto; page-break-after: auto; }
  .head { margin: 0 0 4mm; font-size: 9pt; color: #444; }
  .line { break-inside: avoid; }
  .brl { font-family: "Apple Braille", "Segoe UI Symbol", "DejaVu Sans", monospace; font-size: ${withPrint ? 15 : 17}pt; line-height: 1.25; white-space: pre; letter-spacing: 0.02em; }
  .print { font-size: 8pt; line-height: 1.2; color: #333; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style></head>
<body>
${body}
</body></html>
`;
}
