// Reading the tactile graphics library (web/tactile-library/, R27; Paul, 14 Nov 2026) from the page: its index, a meaning's record, and a
// paper drawing. One place, so the library dialog and the print pages fetch and check the same way. Files are fetched one at a time as they
// are needed (the service worker keeps what was fetched, so a graphic used once is there offline); nothing is precached.
import { LIBRARY_SCHEMA, MEANING_SCHEMA, PAPER_PROFILES } from '/format/tactile-library.mjs';

export const LIBRARY_BASE = '/web/tactile-library/';   // the built app serves it at /tactile-library/ (build-dist.mjs rewrites the quoted prefix)

let index = null;               // index.json, or false when it could not be loaded (asked again next time the dialog opens)
const records = new Map();      // id -> meanings/<id>.json

/** The library's index, or null if it is not there (not in this build, or the first use is offline). */
export async function loadLibraryIndex() {
  if (index) return index;
  try {
    const res = await fetch(`${LIBRARY_BASE}index.json`);
    const idx = res.ok ? await res.json() : null;
    index = idx && idx.schema === LIBRARY_SCHEMA && Array.isArray(idx.meanings) ? idx : false;
  } catch (err) {
    console.warn('The tactile graphics library could not be loaded:', err);
    index = false;
  }
  return index || null;
}

/** A meaning's record (meanings/<id>.json). Throws if it cannot be fetched or is not that meaning's record. */
export async function loadLibraryRecord(id) {
  if (records.has(id)) return records.get(id);
  const res = await fetch(`${LIBRARY_BASE}meanings/${encodeURIComponent(id)}.json`);
  if (!res.ok) throw new Error(`meanings/${id}.json: ${res.status}`);
  const rec = await res.json();
  if (!rec || rec.schema !== MEANING_SCHEMA || rec.id !== id) throw new Error(`meanings/${id}.json: not the record of ${id}`);
  records.set(id, rec);
  return rec;
}

/**
 * One of a meaning's paper drawings ('swell' | 'index' | 'viewplus'), as text, checked against the SHA-256 the library records for it: a copy
 * that was cut short or is stale is refused, never used.
 */
export async function loadLibraryPaper(rec, profile) {
  const f = rec && rec.paper && rec.paper.files && PAPER_PROFILES[profile] ? rec.paper.files[profile] : null;
  if (!f) throw new Error(`no ${profile} drawing for ${rec && rec.id}`);
  const res = await fetch(LIBRARY_BASE + f.file);
  if (!res.ok) throw new Error(`${f.file}: ${res.status}`);
  const bytes = await res.arrayBuffer();
  if (globalThis.crypto && crypto.subtle) {   // (not on an insecure origin; the app is served over https or from localhost)
    const got = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
    if (got !== f.sha256) throw new Error(`${f.file}: not the drawing the library records`);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

let common = null;              // limitations-common.json

/**
 * What is recorded against a meaning: the limitations that hold for the whole collection (`common`), and this meaning's own notes
 * ([{ profile, topic, text }], where profile is a paper profile's name, several of them, or "all"). Fetched when asked for: the notes are long.
 */
export async function loadLibraryLimitations(id) {
  if (!common) {
    const res = await fetch(`${LIBRARY_BASE}limitations-common.json`);
    common = res.ok ? await res.json() : { common: [] };
  }
  const res = await fetch(`${LIBRARY_BASE}limitations/${encodeURIComponent(id)}.json`);
  const own = res.ok ? await res.json() : { notes: [] };
  return { common: Array.isArray(common.common) ? common.common : [], notes: Array.isArray(own.notes) ? own.notes : [] };
}

/** The text of one of the library's own text files (a linked teaching key: `file` as a meaning's record names it, "teaching-keys/..."). */
export async function loadLibraryText(file) {
  if (!/^teaching-keys\/[A-Za-z0-9._-]+$/.test(String(file))) throw new Error(`not a library text file: ${file}`);
  const res = await fetch(LIBRARY_BASE + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.text();
}
