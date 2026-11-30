// R10 (Fable review 11 Nov 2026): the Help section "Standards Emboss follows", on Quick Mode and the editor.
// The list is built from web/standards.json (one data file; EDITIONS TO BE CONFIRMED BY PAUL before it ships). Loaded by a
// <script type="module"> in both pages, so neither app.mjs nor editor.mjs needs to know about it. The heading and the sentence
// under it are translated (data-i18n in the pages, keys app.standards.*); a standard's own title, issuer and edition are names and
// stay as published, and what each governs is English.
import { t } from '/web/i18n.mjs';

// t() answers with the key itself for a key it does not know: fall back to the English given here.
const tr = (key, en) => { try { const s = t(key); return s && s !== key ? s : en; } catch { return en; } };

let cache = null;
export async function loadStandards() {
  if (cache) return cache;
  const res = await fetch('/web/standards.json');
  if (!res.ok) throw new Error(`standards.json: HTTP ${res.status}`);
  cache = (await res.json()).standards || [];
  return cache;
}

/** Fill the list in `root` (the page's #helpStandardsList) from the data file. */
export async function fillStandardsList(root = document.getElementById('helpStandardsList')) {
  if (!root) return 0;
  let list;
  try { list = await loadStandards(); } catch (e) { console.warn('standards list not loaded:', e); return 0; }
  root.textContent = '';
  for (const s of list) {
    const li = document.createElement('li');
    li.dataset.standard = s.id;
    const title = document.createElement('strong');
    title.textContent = s.title;
    li.append(title, document.createTextNode(` (${s.issuer}). ${tr('app.standards.edition', 'Edition')}: ${s.edition}. ${s.governs}`));
    root.append(li);
  }
  return list.length;
}

if (typeof document !== 'undefined') {
  const go = () => { fillStandardsList(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
}
