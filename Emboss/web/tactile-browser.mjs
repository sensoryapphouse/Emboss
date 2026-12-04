// The tactile graphics library dialog (R27; Paul, 14 Nov 2026: Sensory App House's own library, imported by scripts/import-tactile-library.mjs
// into web/tactile-library/, replaces the placeholder picture symbols of D-R5).
//
// What it shows comes from the library's index.json (one entry per MEANING: 898, each once; the frames of an adaptation sequence are not
// entries). It opens on school topics, not on the alphabet. Choosing a graphic shows it first - the picture made for the document's
// "Made for" answer, its size in millimetres, its teaching key, and that nothing in the library has yet been checked by touch - and only
// then inserts it. A graphic that is too detailed for one page (22 of them) is never shrunk: it is offered at its original size, in words
// that say so, and has to be chosen as that. For a pin display the picture is the meaning's own native frame; where the meaning has an
// adaptation sequence there, every frame can be stepped through here with its title and teaching key, and all of them go into the document.
//
// The document gets the SVG libraryGraphicSvg() makes (format/tactile-library.mjs): the swell drawing unchanged inside, plus the pins,
// frames and keys. Nothing here draws a device picture by resampling a paper drawing.
import { iconSvg } from '/web/icons.mjs';
import { getDevice } from '/format/devices.mjs';
import { TOPICS, topicOf, matchesLibrarySearch, libraryGraphicSvg, paperProfileOf, displayProfileOf, DISPLAY_PINS, pinsPreviewSvg } from '/format/tactile-library.mjs';
import { LIBRARY_BASE as BASE, loadLibraryIndex, loadLibraryRecord, loadLibraryPaper, loadLibraryLimitations, loadLibraryText } from '/web/tactile-library-store.mjs';
import { PAPER_PROFILES } from '/format/tactile-library.mjs';

// Interface text (A33): the editor's translations via window.embossT, English otherwise. The words that changed meaning with the new library
// have new keys (lib_title, lib_subtitle, ...): the other languages' files still hold translations of the old claims under the old keys.
const T = (key, fallback, params = {}) => (typeof window !== 'undefined' && window.embossT
  ? window.embossT(`app.symbols.${key}`, params, fallback)
  : fallback.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? ''));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TH = (key, fallback, params) => esc(T(key, fallback, params));

const PAGE_SIZE = 18;

let libraryIndex = null;        // the index in the order the list shows it, or false when it could not be loaded
let currentTopic = 'all';
let currentSearch = '';
let currentPage = 1;
// R2 (Paul, 11 Nov 2026, D-R3): the library has no device list of its own. It shows the document's "Made for" answer with a "Change…" link.
// currentTarget: 'monarch' | 'dotpad' | 'swell' | a graphics embosser model | null (text-only paper, where a graphic is a note in the braille).
let currentTarget = null;
let currentLabel = '';
let currentOnChange = null;
let opener = null;

/** Load the library's index (once). Resolves to the index, or null if it is not there. */
export async function initTactileBrowser() {
  if (libraryIndex) return libraryIndex;
  const idx = await loadLibraryIndex();
  if (!idx) { libraryIndex = false; return null; }
  // The list opens on school topics, not on the alphabet (R27): Maths first, everyday things last; by name within a topic.
  const order = new Map(TOPICS.map((t, i) => [t.id, i]));
  libraryIndex = { ...idx, meanings: [...idx.meanings].sort((x, y) => (order.get(topicOf(x.category)) - order.get(topicOf(y.category))) || x.label.localeCompare(y.label, 'en')) };
  return libraryIndex;
}

const mm = (n) => String(+Number(n).toFixed(1));
const isPaperGraphics = (target) => !!target && !displayProfileOf(target);   // swell paper or a graphics embosser

/**
 * Open the library. `onSelect(item, svg)` is called with the chosen meaning ({ id, name, label, exception, record }) and the SVG for the document.
 * opts: { target, label, onChange } - the document's graphics target, its "Made for" answer in words, and what "Change…" does.
 */
export async function openTactileSymbolBrowser(onSelect, opts = {}) {
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  await initTactileBrowser();
  currentTarget = opts.target || null;
  currentLabel = opts.label || '';
  currentOnChange = typeof opts.onChange === 'function' ? opts.onChange : null;
  currentPage = 1;

  document.getElementById('tactile-symbol-modal')?.remove();   // always a fresh dialog
  const modal = createModal();
  document.body.appendChild(modal);
  modal._onSelect = onSelect;
  modal.style.display = 'flex';
  renderList();
  (modal.querySelector('#tsb-search-input:not([hidden])') || modal.querySelector('#tsb-close-btn')).focus();
}

function closeModal() {
  const modal = document.getElementById('tactile-symbol-modal');
  if (!modal || modal.style.display === 'none') return;
  modal.style.display = 'none';
  if (opener && opener.isConnected && opener.offsetParent !== null) opener.focus();   // (a menu item that has closed is not there to take it: the caller puts the keyboard in the document)
}

const STYLE = `
#tactile-symbol-modal { position: fixed; inset: 0; background: rgba(0,0,0,.35); backdrop-filter: blur(4px); z-index: 99999; display: none; align-items: center; justify-content: center; padding: 16px; }
.tsb-panel { background: var(--head-bg); color: var(--ink); width: 100%; max-width: 980px; max-height: 92vh; border-radius: 16px; border: 1px solid var(--line); display: flex; flex-direction: column; overflow: hidden; }
.tsb-head { padding: 14px 20px; border-bottom: 1px solid var(--line); display: flex; align-items: center; justify-content: space-between; gap: 12px; background: var(--chip-bg); }
.tsb-head h2 { font-size: 16px; font-weight: 700; margin: 0; color: var(--ink); }
.tsb-head p { font-size: 12px; color: var(--muted); margin: 2px 0 0; }
.tsb-iconbtn { border: 0; background: transparent; cursor: pointer; padding: 6px 10px; color: var(--muted); border-radius: 6px; }
.tsb-bar { padding: 10px 20px; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 10px 12px; align-items: center; }
#tsb-search-input { flex: 1 1 220px; min-width: 0; padding: 8px 14px; border: 1px solid var(--line); border-radius: 8px; font: inherit; font-size: 13px; background: var(--head-bg); color: var(--ink); }
#tsb-made-for { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; color: var(--muted); }
.tsb-note { margin: 0; padding: 6px 20px; font-size: 12px; color: var(--muted); border-bottom: 1px solid var(--line); }
#tsb-cat-bar { padding: 8px 20px; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 6px 8px; background: var(--chip-bg); }
.tsb-cat-btn { padding: 4px 12px; border-radius: 8px; border: 1px solid var(--line); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; background: var(--head-bg); color: var(--muted); }
.tsb-cat-btn[aria-pressed="true"] { background: var(--sel); color: var(--accent-text); border-color: var(--accent); font-weight: 600; }
.tsb-body { flex: 1; min-height: 300px; overflow: auto; padding: 14px 20px; }
#tsb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 10px; align-content: start; }
.tsb-card { background: var(--chip-bg); border: 1px solid var(--line); border-radius: 8px; padding: 8px; display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; cursor: pointer; font: inherit; color: var(--ink); min-width: 0; }
.tsb-card:hover, .tsb-card:focus-visible { border-color: var(--accent); }
.tsb-thumb { width: 84px; height: 84px; background: #ffffff; border: 1px solid var(--line); border-radius: 6px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.tsb-thumb img { max-width: 76px; max-height: 76px; display: block; }
.tsb-name { font-size: 11.5px; font-weight: 600; line-height: 1.25; max-width: 100%; overflow-wrap: anywhere; }
.tsb-badge { font-size: 10.5px; line-height: 1.2; color: var(--muted); }
#tsb-empty-state { display: none; flex-direction: column; align-items: center; justify-content: center; padding: 60px 0; color: var(--muted); text-align: center; }
#tsb-empty-state p { font-size: 13px; font-weight: 500; margin: 8px 0 0; max-width: 46em; }
#tsb-footer { padding: 10px 20px; border-top: 1px solid var(--line); display: flex; align-items: center; justify-content: space-between; gap: 10px; background: var(--chip-bg); font-size: 12px; color: var(--muted); }
.tsb-pagebtn, .tsb-btn { padding: 6px 14px; border-radius: 8px; border: 1px solid var(--line); background: var(--head-bg); color: var(--ink); cursor: pointer; font: inherit; font-size: 12.5px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
.tsb-pagebtn:disabled, .tsb-btn:disabled { opacity: .45; cursor: default; }
.tsb-btn.tsb-primary { border-color: var(--accent); color: var(--accent-text); }
#tsb-detail { display: none; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 18px; }
@media (max-width: 720px) { #tsb-detail { grid-template-columns: 1fr; } }
.tsb-picture { background: #ffffff; color: #444444; border: 1px solid var(--line); border-radius: 8px; padding: 10px; display: flex; align-items: center; justify-content: center; min-height: 220px; }
.tsb-picture img { max-width: 100%; max-height: 340px; display: block; }
.tsb-picture .pins-preview { width: 100%; height: auto; display: block; }
.tsb-frames { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; font-size: 12.5px; }
.tsb-frames select { font: inherit; font-size: 12.5px; padding: 4px 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--head-bg); color: var(--ink); max-width: 100%; }
.tsb-detail-text h3 { margin: 0 0 6px; font-size: 16px; color: var(--ink); }
.tsb-detail-text h4 { margin: 12px 0 4px; font-size: 12.5px; color: var(--ink); }
.tsb-detail-text p, .tsb-detail-text li { font-size: 12.5px; line-height: 1.45; margin: 0 0 6px; }
.tsb-detail-text ul { margin: 0; padding-left: 18px; }
.tsb-key { font-size: 12.5px; line-height: 1.45; max-height: 150px; overflow: auto; border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; background: var(--chip-bg); }
.tsb-limits-body { max-height: 220px; margin-top: 6px; }
.tsb-limits-body ul { margin: 0; padding-left: 18px; }
.tsb-pre { white-space: pre-wrap; }
#tsb-limits { margin-top: 10px; font-size: 12.5px; }
#tsb-limits > summary { cursor: pointer; font-weight: 600; }
.tsb-warn { border: 1px solid var(--line); border-left: 4px solid var(--accent); border-radius: 8px; padding: 8px 10px; background: var(--chip-bg); }
.tsb-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.tsb-error { color: var(--ink); font-weight: 600; }
`;

function createModal() {
  const modal = document.createElement('div');
  modal.id = 'tactile-symbol-modal';
  const total = libraryIndex ? libraryIndex.meanings.length : 0;
  const count = (id) => (libraryIndex ? libraryIndex.meanings.filter((m) => topicOf(m.category) === id).length : 0);
  modal.innerHTML = `
    <style>${STYLE}</style>
    <div class="tsb-panel" role="dialog" aria-modal="true" aria-labelledby="tsb-title" aria-describedby="tsb-subtitle">
      <div class="tsb-head">
        <div>
          <h2 id="tsb-title">${TH('lib_title', 'Tactile graphics library')}</h2>
          <p id="tsb-subtitle">${TH('lib_subtitle', '{total} graphics for teaching, each made for swell paper, embossers and pin displays. None has yet been checked by touch.', { total })}</p>
        </div>
        <button type="button" id="tsb-close-btn" class="tsb-iconbtn" aria-label="${TH('close', 'Close')}">${iconSvg('xmark')}</button>
      </div>
      <div class="tsb-bar">
        <input type="search" id="tsb-search-input" aria-label="${TH('search_label', 'Search the library')}" placeholder="${TH('lib_search_placeholder', 'Search, for example circle, heart, flag, fraction')}" autocomplete="off" />
        <div id="tsb-made-for">
          <span id="tsb-made-for-text"></span>
          <button type="button" id="tsb-change-made-for" class="pill-btn tsb-btn">${TH('change_made_for', 'Change…')}</button>
        </div>
      </div>
      <p id="tsb-made-for-note" class="tsb-note" style="display:none"></p>
      <div id="tsb-cat-bar" role="group" aria-label="${TH('topics_label', 'Topics')}">
        <button type="button" class="tsb-cat-btn" data-topic="all" aria-pressed="true">${TH('cat_all', 'All')} (${total})</button>
        ${TOPICS.map((t) => `<button type="button" class="tsb-cat-btn" data-topic="${t.id}" aria-pressed="false">${TH('topic_' + t.id.replace('-', '_'), t.name)} (${count(t.id)})</button>`).join('')}
      </div>
      <div class="tsb-body">
        <div id="tsb-grid" role="list" aria-label="${TH('grid_label', 'Graphics')}"></div>
        <div id="tsb-empty-state" role="status"><div>${iconSvg('search')}</div><p>${TH('lib_empty', 'No graphic matches the search or the topic.')}</p></div>
        <div id="tsb-detail" aria-live="polite"></div>
      </div>
      <div id="tsb-footer">
        <div id="tsb-count-label" role="status"></div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" id="tsb-prev-btn" class="tsb-pagebtn">${iconSvg('nav-arrow-left')} ${TH('previous', 'Previous')}</button>
          <span id="tsb-page-label" style="font-weight:600;min-width:90px;text-align:center;"></span>
          <button type="button" id="tsb-next-btn" class="tsb-pagebtn">${TH('next', 'Next')} ${iconSvg('nav-arrow-right')}</button>
        </div>
      </div>
    </div>`;

  modal.querySelector('#tsb-close-btn').addEventListener('click', closeModal);
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeModal(); return; }
    if (e.key !== 'Tab') return;   // the keyboard stays in the dialog while it is open
    const items = [...modal.querySelectorAll('button, input, select, [tabindex="0"]')].filter((el) => !el.disabled && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeModal(); });

  modal.querySelector('#tsb-search-input').addEventListener('input', (e) => { currentSearch = e.target.value; currentPage = 1; renderList(); });
  modal.querySelector('#tsb-change-made-for').addEventListener('click', () => { closeModal(); if (currentOnChange) currentOnChange(); });
  modal.querySelectorAll('.tsb-cat-btn').forEach((btn) => btn.addEventListener('click', () => {
    modal.querySelectorAll('.tsb-cat-btn').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    currentTopic = btn.dataset.topic; currentPage = 1; renderList();
  }));
  modal.querySelectorAll('.tsb-cat-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.topic === currentTopic)));
  modal.querySelector('#tsb-search-input').value = currentSearch;
  modal.querySelector('#tsb-prev-btn').addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderList(); } });
  modal.querySelector('#tsb-next-btn').addEventListener('click', () => { currentPage++; renderList(); });
  return modal;
}

// What the document's "Made for" answer means for a graphic chosen here (one line under the search box).
function madeForNote() {
  if (!currentTarget) return T('made_for_text_only', 'This braille is made for text-only paper, so a graphic you add becomes a note in the braille (and a picture in eBraille).');
  if (currentTarget === 'swell') return T('made_for_swell', 'The text is embossed; the graphics are made for swell paper.');
  if (displayProfileOf(currentTarget)) return T('made_for_display', 'Each graphic is shown as it was made for this display’s pins. Some need several frames, read in order.');
  return '';
}

// The words under a card's name: what a chooser must know before opening it.
function badgeOf(entry) {
  const parts = [];
  const display = displayProfileOf(currentTarget);
  if (display && entry.adapted && entry.adapted[display]) parts.push(T('badge_frames', '{n} frames', { n: entry.adapted[display] }));
  if (entry.fit === 'exception' && !display) parts.push(T('badge_exception', 'Larger than a page'));
  return parts.join(' · ');
}

function show(modal, view) {   // 'list' | 'detail' | 'empty'
  modal.querySelector('#tsb-grid').style.display = view === 'list' ? 'grid' : 'none';
  modal.querySelector('#tsb-empty-state').style.display = view === 'empty' ? 'flex' : 'none';
  modal.querySelector('#tsb-detail').style.display = view === 'detail' ? 'grid' : 'none';
  const listOnly = view === 'detail' ? 'none' : '';
  modal.querySelector('#tsb-cat-bar').style.display = view === 'detail' ? 'none' : 'flex';
  modal.querySelector('.tsb-bar').style.display = view === 'detail' ? 'none' : 'flex';
  modal.querySelector('#tsb-footer').style.display = view === 'detail' ? 'none' : 'flex';
  const note = modal.querySelector('#tsb-made-for-note');
  note.style.display = listOnly === 'none' || !note.textContent ? 'none' : 'block';
}

function renderList() {
  const modal = document.getElementById('tactile-symbol-modal');
  if (!modal) return;
  const grid = modal.querySelector('#tsb-grid');
  modal.querySelector('#tsb-made-for-text').textContent = T('device_line', 'Braille device: {device}', { device: currentLabel });
  modal.querySelector('#tsb-made-for-note').textContent = madeForNote();

  if (!libraryIndex) {   // the library's files are not there (or the first visit is offline): say so, and what still works
    show(modal, 'empty');
    for (const sel of ['#tsb-cat-bar', '#tsb-footer', '#tsb-search-input']) modal.querySelector(sel).style.display = 'none';
    modal.querySelector('#tsb-search-input').hidden = true;
    modal.querySelector('#tsb-empty-state p').textContent = T('library_missing', 'The tactile graphics library could not be loaded. It is fetched from the internet the first time it is used: check the connection and open it again. Meanwhile you can draw a tactile graphic, or make a graph of an equation.');
    return;
  }

  const filtered = libraryIndex.meanings.filter((m) => (currentTopic === 'all' || topicOf(m.category) === currentTopic) && matchesLibrarySearch(m, currentSearch));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (currentPage > pages) currentPage = pages;
  const from = filtered.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0, to = Math.min(filtered.length, currentPage * PAGE_SIZE);
  modal.querySelector('#tsb-count-label').textContent = T('lib_showing', 'Showing {from}–{to} of {total} graphics', { from, to, total: filtered.length });
  modal.querySelector('#tsb-page-label').textContent = T('page', 'Page {page} of {pages}', { page: currentPage, pages });
  modal.querySelector('#tsb-prev-btn').disabled = currentPage <= 1;
  modal.querySelector('#tsb-next-btn').disabled = currentPage >= pages;

  grid.replaceChildren();
  if (!filtered.length) { show(modal, 'empty'); modal.querySelector('#tsb-empty-state p').textContent = T('lib_empty', 'No graphic matches the search or the topic.'); return; }
  show(modal, 'list');
  for (const entry of filtered.slice(from - 1, to)) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'tsb-card';
    card.setAttribute('role', 'listitem');
    card.dataset.id = entry.id;
    const badge = badgeOf(entry);
    // The thumbnail is the swell drawing (plain line work), on a white ground in light and dark alike: it is a picture of paper.
    card.innerHTML = `<span class="tsb-thumb"><img src="${BASE}paper/swell/${encodeURIComponent(entry.id)}.svg" alt="" loading="lazy" decoding="async"></span>`
      + `<span class="tsb-name">${esc(entry.label)}</span>${badge ? `<span class="tsb-badge">${esc(badge)}</span>` : ''}`;
    card.addEventListener('click', () => openDetail(entry));
    grid.appendChild(card);
  }
}

// ---- one graphic, before it is inserted ----
async function openDetail(entry) {
  const modal = document.getElementById('tactile-symbol-modal');
  if (!modal) return;
  const detail = modal.querySelector('#tsb-detail');
  show(modal, 'detail');
  detail.innerHTML = `<p role="status">${TH('loading', 'Loading…')}</p>`;
  const back = () => { renderList(); modal.querySelector(`.tsb-card[data-id="${CSS.escape(entry.id)}"]`)?.focus(); };
  let rec;
  try { rec = await loadLibraryRecord(entry.id); } catch (err) {
    console.warn('tactile library record failed:', err);
    detail.innerHTML = `<div><p class="tsb-error" role="alert">${TH('load_failed', 'This graphic could not be loaded. Check the internet connection and try again.')}</p><div class="tsb-actions"><button type="button" class="tsb-btn" id="tsb-back">${iconSvg('arrow-left')} ${TH('back', 'Back to the list')}</button></div></div>`;
    detail.querySelector('#tsb-back').addEventListener('click', back);
    detail.querySelector('#tsb-back').focus();
    return;
  }
  if (!modal.isConnected) return;

  const display = displayProfileOf(currentTarget);
  const sel = display ? rec.displays[display] : null;
  const sequence = !!sel && sel.representation === 'adaptation-sequence';
  const exception = rec.paper.autoFitAllowed === false;
  const paperTarget = isPaperGraphics(currentTarget);
  const deviceName = display ? (getDevice(display)?.plain || display) : '';
  let frameNo = 1;

  const facts = [];
  facts.push(T('fact_topic', 'Topic: {topic}', { topic: T('topic_' + topicOf(rec.category).replace('-', '_'), TOPICS.find((t) => t.id === topicOf(rec.category)).name) }));
  if (display) {
    facts.push(sequence
      ? T('fact_frames', 'On the {device}: {n} frames, read in order. Each has its own title and teaching key; all {n} go into the document.', { device: deviceName, n: sel.frames.length })
      : T('fact_one_frame', 'On the {device}: one frame, made for its {across} × {down} pins.', { device: deviceName, across: DISPLAY_PINS[display].across, down: DISPLAY_PINS[display].down }));
  }
  facts.push(exception
    ? T('fact_size_original', 'On paper: original size {w} × {h} mm.', { w: mm(rec.paper.widthMm), h: mm(rec.paper.heightMm) })
    : T('fact_size', 'On paper: {w} × {h} mm, printed at that size.', { w: mm(rec.paper.widthMm), h: mm(rec.paper.heightMm) }));

  const key = rec.paper.teachingKey && typeof rec.paper.teachingKey === 'object' ? rec.paper.teachingKey : null;
  const keyText = [key && key.text, key && key.limitation].filter(Boolean).join('\n\n');
  const profile = paperProfileOf(currentTarget);
  const insertLabel = exception && paperTarget ? T('insert_original', 'Insert at original size') : T('insert', 'Insert');

  detail.innerHTML = `
    <div>
      <div class="tsb-picture" id="tsb-picture"></div>
      ${sequence ? `<div class="tsb-frames" role="group" aria-label="${TH('frames_label', 'Frames')}">
        <button type="button" class="tsb-pagebtn" id="tsb-frame-prev">${iconSvg('nav-arrow-left')} ${TH('frame_previous', 'Previous frame')}</button>
        <select id="tsb-frame-select" aria-label="${TH('frame_choose', 'Choose a frame')}">${sel.frames.map((f) => `<option value="${f.frameNumber}">${esc(T('frame_option', '{n}. {title}', { n: f.frameNumber, title: f.title }))}</option>`).join('')}</select>
        <button type="button" class="tsb-pagebtn" id="tsb-frame-next">${TH('frame_next', 'Next frame')} ${iconSvg('nav-arrow-right')}</button>
        <span id="tsb-frame-pos" role="status"></span>
      </div>` : ''}
    </div>
    <div class="tsb-detail-text">
      <h3 id="tsb-detail-title" tabindex="-1">${esc(rec.label)}</h3>
      <ul>${facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ${exception ? `<div class="tsb-warn" id="tsb-exception"><p><strong>${TH('exception_head', 'Larger than one page.')}</strong> ${TH(paperTarget ? 'exception_text_paper' : 'exception_text', paperTarget
        ? 'This graphic is too detailed for one page, and Emboss does not shrink it: shrinking would close up its lines and dots. It will be printed at its original size, {w} × {h} mm, on a sheet of its own, for a large printer or a fold-out.'
        : 'On paper this graphic is too detailed for one page, and Emboss does not shrink it: it is printed at its original size, {w} × {h} mm.', { w: mm(rec.paper.widthMm), h: mm(rec.paper.heightMm) })}</p></div>` : ''}
      ${sequence ? `<h4>${TH('frame_key_head', 'This frame')}</h4><div class="tsb-key" id="tsb-frame-key" tabindex="0"></div>
        <h4>${TH('adaptation_head', 'Why it is in frames')}</h4><p>${esc(sel.reason)}</p>${sel.acceptanceRequirement ? `<p><strong>${TH('adaptation_keep', 'What must be kept:')}</strong> ${esc(sel.acceptanceRequirement)}</p>` : ''}` : ''}
      ${keyText ? `<h4>${TH('key_head', 'Teaching key')}</h4><div class="tsb-key" tabindex="0">${esc(keyText).replace(/\n\n/g, '<br><br>')}</div>` : ''}
      <details id="tsb-limits"><summary>${TH('limits_head', 'Limitations and review notes')}</summary><div class="tsb-key tsb-limits-body" id="tsb-limits-body" tabindex="0"><p role="status">${TH('loading', 'Loading\u2026')}</p></div></details>
      <p style="margin-top:10px;">${iconSvg('info-circle', 'icon icon-inline')} ${TH('not_checked', 'Not yet checked by touch. Try it with the reader before relying on it. The graphic has no words or braille in it: give its title and key yourself.')}</p>
      <p class="tsb-error" id="tsb-insert-error" role="alert" hidden></p>
      <div class="tsb-actions">
        <button type="button" class="tsb-btn tsb-primary" id="tsb-insert">${esc(insertLabel)}</button>
        <button type="button" class="tsb-btn" id="tsb-back">${iconSvg('arrow-left')} ${TH('back', 'Back to the list')}</button>
      </div>
    </div>`;

  const picture = detail.querySelector('#tsb-picture');
  const drawFrame = () => {
    const f = sel.frames[frameNo - 1];
    const { across, down } = DISPLAY_PINS[display];
    const name = sequence ? T('frame_picture', '{label}, frame {n} of {total}: {title}', { label: rec.label, n: frameNo, total: sel.frames.length, title: f.title }) : T('pins_picture', '{label}, as raised pins on the {device}', { label: rec.label, device: deviceName });
    picture.innerHTML = pinsPreviewSvg(f.pins, across, down, { title: name });
    if (!sequence) return;
    detail.querySelector('#tsb-frame-select').value = String(frameNo);
    detail.querySelector('#tsb-frame-pos').textContent = T('frame_position', 'Frame {n} of {total}', { n: frameNo, total: sel.frames.length });
    detail.querySelector('#tsb-frame-prev').disabled = frameNo <= 1;
    detail.querySelector('#tsb-frame-next').disabled = frameNo >= sel.frames.length;
    detail.querySelector('#tsb-frame-key').innerHTML = `<strong>${esc(f.title)}</strong><br>${esc(f.teachingKey)}`;
  };
  if (display) drawFrame();
  else {
    const img = document.createElement('img');
    img.src = BASE + rec.paper.files[profile].file;
    img.alt = T('paper_picture', '{label}, the drawing for paper', { label: rec.label });
    picture.appendChild(img);
  }
  if (sequence) {
    detail.querySelector('#tsb-frame-prev').addEventListener('click', () => { if (frameNo > 1) { frameNo--; drawFrame(); } });
    detail.querySelector('#tsb-frame-next').addEventListener('click', () => { if (frameNo < sel.frames.length) { frameNo++; drawFrame(); } });
    detail.querySelector('#tsb-frame-select').addEventListener('change', (e) => { frameNo = Math.min(sel.frames.length, Math.max(1, Number(e.target.value) || 1)); drawFrame(); });
  }
  detail.querySelector('#tsb-back').addEventListener('click', back);
  // The library keeps what is recorded against each graphic - what holds for the whole collection, the notes made on this drawing, and any
  // teaching-key text linked to it. They are long, so they are fetched when this is opened, once.
  const limits = detail.querySelector('#tsb-limits');
  limits.addEventListener('toggle', async () => {
    if (!limits.open || limits.dataset.loaded) return;
    limits.dataset.loaded = '1';
    const body = detail.querySelector('#tsb-limits-body');
    try {
      const { common, notes } = await loadLibraryLimitations(rec.id);
      const want = PAPER_PROFILES[profile];
      const mine = notes.filter((n) => n && n.text && (n.profile === 'all' || String(n.profile || '').includes(want)));
      const keyTexts = [];
      for (const f of rec.paper.teachingKeyFiles || []) if (/\.txt$/.test(f.file)) { try { keyTexts.push(await loadLibraryText(f.file)); } catch (err) { console.warn('tactile library teaching-key text:', err); } }
      body.innerHTML = (keyTexts.length ? `<p><strong>${TH('limits_key_texts', 'Teaching-key text kept with this graphic')}</strong></p>${keyTexts.map((t) => `<p class="tsb-pre">${esc(t.trim())}</p>`).join('')}` : '')
        + `<p><strong>${TH('limits_this', 'Notes on this graphic')}</strong></p>`
        + (mine.length ? mine.map((n) => `<p>${n.topic ? `<em>${esc(n.topic)}.</em> ` : ''}${esc(n.text)}</p>`).join('') : `<p>${TH('limits_none', 'No notes are recorded for this graphic.')}</p>`)
        + `<p><strong>${TH('limits_common', 'For every graphic in the library')}</strong></p><ul>${common.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`;
    } catch (err) {
      console.warn('tactile library limitations failed:', err);
      delete limits.dataset.loaded;
      body.innerHTML = `<p role="alert">${TH('limits_failed', 'The notes could not be loaded. Check the internet connection and open this again.')}</p>`;
    }
  });
  const insertBtn = detail.querySelector('#tsb-insert');
  insertBtn.addEventListener('click', async () => {
    insertBtn.disabled = true;
    const errEl = detail.querySelector('#tsb-insert-error');
    errEl.hidden = true;
    try {
      // The document keeps the swell drawing (plain line work), and starts on frame 1 whichever frame was being looked at here: a sequence is read in order.
      const svg = libraryGraphicSvg(await loadLibraryPaper(rec, 'swell'), rec);
      const onSelect = modal._onSelect;
      closeModal();
      if (onSelect) onSelect({ id: rec.id, name: rec.label, label: rec.label, exception, record: rec }, svg);
    } catch (err) {
      console.warn('tactile library insert failed:', err);
      errEl.textContent = T('insert_failed', 'This graphic could not be inserted: its drawing could not be loaded whole. Check the internet connection and try again.');
      errEl.hidden = false;
      insertBtn.disabled = false;
    }
  });
  detail.querySelector('#tsb-detail-title').focus();
}
