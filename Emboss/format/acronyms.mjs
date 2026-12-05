// X8 (Paul, 5 Dec 2026): the acronym list's one clean-up, shared by the saved settings (web/settings.mjs) and the formatter (format/document.mjs
// applyAcronyms). An entry is kept as it is written (capitals count), trimmed; no spaces inside; at least one letter; no repeats; at most 40 characters
// each and 500 entries. A string is split at new lines, commas and semicolons.
export const MAX_ACRONYMS = 500;
export function cleanAcronyms(list) {
  const seen = new Set(), out = [];
  for (const raw of Array.isArray(list) ? list : String(list ?? '').split(/[\n,;]+/)) {
    const a = String(raw ?? '').trim();
    if (!a || a.length > 40 || /\s/.test(a) || !/\p{L}/u.test(a) || seen.has(a)) continue;
    seen.add(a); out.push(a);
    if (out.length >= MAX_ACRONYMS) break;
  }
  return out;
}
