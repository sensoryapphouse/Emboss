// The round-trip proofreading badge ("words to check") and the transcription warnings badge, list and export notice, moved out of
// editor.mjs unchanged (R33 step 9, docs/editor-split-plan.md section 13; Paul's decision D-R7, 28 Nov 2026). ONE module: both are badges
// beside the panes, both are updated by render(), and the warnings' "go to the block" helper and the proofread badge share the same look.
// It reads `lastWarnings` through editor-state.mjs (a live import, never assigned here) and imports the translation and round-trip helpers
// itself. What editor.mjs hands to createProofWarnings() (everything else in editor.mjs the moved code touches):
//   editorEl                                   the print pane (a constant, defined before the call)
//   printUnitEl, charRangeInEl                 print-pane lookups (hoisted function declarations)
//   HL_API, setHl, delHl                       the CSS Custom Highlight helpers (a const and hoisted function declarations)
//   scrollWithin                               scrolling helper (hoisted function declaration)
//   proofreadCache                             the round-trip result cache (a Map, a constant; also read by buildModel's neighbours in editor.mjs)
//   announce, tOr                              screen-reader announcement and text-or-default (constants defined before the call)
// createProofWarnings is called once, where this code used to sit in editor.mjs. It returns what editor.mjs still uses:
//   runProofread, updateWarningsUI, maybeShowExportWarningNotice   called by render() and the exports
//   proofIssuesNow                             the proof badge's click handler (left in editor.mjs: it needs the render and highlight helpers)
//   isProofBusy                                for the window.proofreadBusy test hook (stays in editor.mjs)
//   wireWarnings                               registers the four click handlers of the warnings badge, panel and export notice, which stood
//                                              in editor.mjs's start-up block right after the proof badge's handler; called at that same point
import { t } from '/web/i18n.mjs';
import * as louis from '/engine/louis-browser.mjs';
import { makeTranslators, UEB_TABLES } from '/web/braille-table.mjs';
import { roundTrip, blockEntries, segmentsBraille, issueWordSkipped } from '/web/proofread.mjs';
import { normalizeTextAndTypeform } from '/format/text-style.mjs';
import { lastWarnings } from '/web/editor/editor-state.mjs';

export function createProofWarnings({ editorEl, printUnitEl, charRangeInEl, HL_API, setHl, delHl, scrollWithin, proofreadCache, announce, tOr }) {
  const $id = (id) => document.getElementById(id);
  // ---- round-trip proofread: badge + flag lines that don't read back ----
  function setProofBadge(kind, label, tip) {
    const b = $id('proofBadge'); if (!b) return;
    b.className = 'proof-badge ' + kind;
    b.textContent = label;
    b.title = tip || b.title;
    // The badge's name for a screen reader is its own words ("14 words to check"). It used to keep a fixed aria-label, "no word
    // discrepancies found", which is what was read out for a badge showing words to check (found 14 Nov 2026).
    b.removeAttribute('aria-label');
  }
  let proofreadTimer = null;
  let lastProofIssues = [];
  let proofBusy = false;                  // a pass over the document is running (tests read it: window.proofreadBusy)
  // F9 item A: while a pass runs (seconds, on a big book, after every edit) the badge still shows the last count. Its words are the
  // ones this pass has found so far plus the earlier pass's words in blocks this pass has not reached, and only those still in the text.
  let proofPass = null;                   // {issues, at()} while a pass runs
  function proofIssueStillThere(i) {
    try {
      const pe = printUnitEl(i.idx, i.itemIdx) || editorEl.querySelector(`[data-block-idx="${i.idx}"]`);
      const r = pe && charRangeInEl(pe, i.start, i.end, i.src);
      return !!r && r.toString().replace(/\s+/g, ' ') === String(i.word || '').replace(/\s+/g, ' ');
    } catch { return false; }
  }
  function proofIssuesNow() {
    if (!proofPass) return lastProofIssues;
    const at = proofPass.at();
    return proofPass.issues.concat(lastProofIssues.filter((i) => i.idx >= at && proofIssueStillThere(i)));   // already in document order: this pass's blocks come first
  }

  function clearProofHighlights() {
    if (HL_API) delHl('proof-warn-word');
    editorEl.querySelectorAll('.proof-warn').forEach((e) => { e.classList.remove('proof-warn'); e.removeAttribute('title'); });
  }

  function runProofread(model, table) {
    if (proofreadTimer) clearTimeout(proofreadTimer);
    clearProofHighlights();
    proofBusy = false;
    lastProofIssues = proofIssuesNow();     // what the pass that is being replaced knew: the badge's list until this pass has found its own
    proofPass = null;
    
    // Feedback 30 Sep item 7 (Paul, 1 Oct): an emptied document has nothing to check — hide the badge, which used to stay showing
    // the last document's count after Clear or select-all-and-delete.
    if (!model || !model.blocks || !model.blocks.length) { lastProofIssues = []; const badge = $id('proofBadge'); if (badge) badge.hidden = true; return; }
    
    proofBusy = true;
    const blocks = model.blocks;
    const total = blocks.length;
    const issues = [];
    let checked = 0;
    let currentIdx = 0;
    proofPass = { issues, at: () => currentIdx };
    const chunkSize = 60;
    const warnRanges = [];
    
    function processChunk() {
      const end = Math.min(total, currentIdx + chunkSize);
      for (let i = currentIdx; i < end; i++) {
        const b = blocks[i];
        if (!b) continue;
        const entries = blockEntries(b);
        for (const entry of entries) {
          if (!entry.text || !entry.text.trim()) continue;
          checked++;
          try {
            const hasSeg = entry.segments && entry.segments.some((seg) => seg.uncontracted || seg.tf);
            const cacheKey = `${entry.text}|${table}|${hasSeg ? 'seg:' + entry.segments.map((g) => `${g.tf || 0}.${g.uncontracted ? 1 : 0}.${String(g.text ?? '').length}`).join(',') : 'plain'}`;   // the runs' emphasis too: the braille depends on it
            let res = proofreadCache.get(cacheKey);
            if (!res) {
              // Relaxed braille (A91 task 3): the words-to-check round trip stays on fully contracted UEB on purpose. It checks that
              // Emboss's translation reads back as the print; a spelled-out word reads back as itself (measured on two real books:
              // no word reads back differently with the none, strong or group-sign profiles than with all), so the result is the same
              // and proofreadCache's key needs no profile.
              const tr = makeTranslators(louis, table);
              const trG1 = /en-ueb/.test(table) ? (s) => makeTranslators(louis, UEB_TABLES.g1).translate(s) : null;
              // A line's runs are brailled together, as the braille itself is (segmentsBraille; Paul, 31 Oct 2026).
              const translateEntry = (s) => (hasSeg ? segmentsBraille(entry.segments, tr.translate, trG1) : tr.translate(s));
              // The text as the real translator sees it (feedback 30 Sep item 7): invisible characters such as a soft hyphen
              // removed, no-break spaces as spaces — the check brailled them raw and flagged "soft­hyphen" though its braille was
              // right. Word positions are mapped back to the original text for highlighting.
              const norm = hasSeg ? null : normalizeTextAndTypeform(entry.text, null);
              // Emboss's script markers (U+E000-U+E002) are seen as spaces, one for one (positions unchanged): passed to liblouis raw
              // they garbled the read-back of the whole line ("script" in "…with script: Figure 1ᵃ" came back different).
              const checkText = (norm && norm.map ? norm.text : entry.text).replace(/[\uE000-\uE002]/g, ' ');
              res = roundTrip(checkText, translateEntry, (s) => tr.backTranslate(s));
              if (norm && norm.map && res.wordIssues) {
                const mp = norm.map;
                res = { ...res, wordIssues: res.wordIssues.map((w) => ({ ...w, word: entry.text.slice(mp[w.start] ?? w.start, (mp[w.end - 1] ?? w.end - 1) + 1), start: mp[w.start] ?? w.start, end: (mp[w.end - 1] ?? w.end - 1) + 1 })) };
              }
              proofreadCache.set(cacheKey, res);
            }
            if (!res.ok && res.wordIssues && res.wordIssues.length > 0) {
              for (const w of res.wordIssues) {
                // Words the check cannot judge (next to a sub/superscript, a note reference or a line number; a web or email
                // address): issueWordSkipped, web/proofread.mjs.
                if (issueWordSkipped(entry, w)) continue;
                issues.push({ idx: i, itemIdx: entry.itemIdx, word: w.word, start: w.start, end: w.end, src: entry.text, back: res.back });
                const pe = printUnitEl(i, entry.itemIdx) || editorEl.querySelector(`[data-block-idx="${i}"]`);
                if (pe) {
                  const r = charRangeInEl(pe, w.start, w.end, entry.text);
                  if (r) warnRanges.push(r);
                }
              }
            }
          } catch (e) { /* ignore single line errors */ }
        }
      }
      currentIdx = end;
      if (currentIdx < total) {
        proofreadTimer = setTimeout(processChunk, 16);
      } else {
        lastProofIssues = issues;
        proofPass = null;
        proofBusy = false;
        if (HL_API) {
          if (warnRanges.length > 0) {
            setHl('proof-warn-word', new Highlight(...warnRanges));
          } else {
            delHl('proof-warn-word');
          }
        }
        const badge = $id('proofBadge');
        if (issues.length === 0) {
          if (badge) badge.hidden = true;
        } else {
          if (badge) badge.hidden = false;
          // Plain words (feedback 30 Sep item 7, Paul, 1 Oct): what the badge is for, said where it is seen.
          const one = issues.length === 1;
          setProofBadge('warn', (one ? tOr('proofread.badge_warn_one', '1 word to check') : tOr('proofread.badge_warn', `${issues.length} words to check`).replace('{count}', issues.length)),
            tOr('proofread.badge_title', `Emboss checks its braille by reading it back into print. ${issues.length} word(s) did not come back the same. The braille is often still right (names and unusual words), but it is worth checking. Select to go to each one in turn.`).replace('{count}', issues.length));
        }
      }
    }

    proofreadTimer = setTimeout(processChunk, 50);
  }

  // The warnings shown to the user (badge, list, export notice). 'trace-fallback' is left out (feedback 30 Sep item 7, Paul, 1 Oct):
  // it says only that the editor could not link a block's cells to the print, the braille itself unchanged — a diagnostic, not
  // something a reader or transcriber can act on. It stays in lastWarnings (window.lastWarnings) for tests and debugging.
  const shownWarnings = () => lastWarnings.filter((w) => w && w.kind !== 'trace-fallback');
  // ---- transcription warnings (Fable review #5): a small badge near the braille pane, like
  // the proofreading one above, opening a list where each warning jumps to its block. Built from
  // `lastWarnings` (render()'s copy of opts.warnings — see format/document.mjs's pushWarning),
  // which never affects the braille itself; this is purely a "what changed" report on top of it.
  const WARN_KIND_LABEL_KEY = {
    'block-skipped': 'app.warnings.kind_block_skipped',
    'trace-fallback': 'app.warnings.kind_trace_fallback',
    'lou-undefined-char': 'app.warnings.kind_lou_undefined_char',
    'blanked-char': 'app.warnings.kind_blanked_char',
    'table-fallback': 'app.warnings.kind_table_fallback',
    'titlepage-overflow': 'app.warnings.kind_titlepage_overflow',   // K29 Stage 1b's pushWarning (format/document.mjs traceTitlePage); en.json strings already exist
  };
  // Kinds with no locale string yet (English only; a locale key can replace an entry here later).
  const WARN_KIND_PLAIN_LABEL = {
    'picture-no-description': 'Picture without a description',   // IMP-W12 (Paul, 30 Sep 2026)
    'math-unreadable': 'Equation Emboss could not read',   // A89 (Paul, 2 Oct 2026): TeX Temml could not convert
  };
  function warningKindLabel(kind) {
    const key = WARN_KIND_LABEL_KEY[kind];
    return (key && t(key)) || WARN_KIND_PLAIN_LABEL[kind] || kind || '';
  }
  function warningMessageFor(w) {
    if (!w) return '';
    const chars = Array.isArray(w.chars) ? w.chars.join(' ') : '';
    switch (w.kind) {
      case 'block-skipped': return t('app.warnings.message_block_skipped', { message: w.message || '' }) || w.message || '';
      case 'trace-fallback': return t('app.warnings.message_trace_fallback', { message: w.message || '' }) || w.message || '';
      case 'lou-undefined-char': return t('app.warnings.message_lou_undefined_char', { count: w.count || 0, chars }) || w.message || '';
      case 'blanked-char': return t('app.warnings.message_blanked_char', { count: w.count || 0, chars }) || w.message || '';
      case 'table-fallback': {
        const resolvedLayoutLabel = w.resolvedLayout === 'listed' ? 'a Listed table' : 'paragraph form';
        return t('app.warnings.message_table_fallback', { requestedMode: w.requestedMode || 'auto', resolvedLayoutLabel }) || w.message || '';
      }
      case 'titlepage-overflow': return t('app.warnings.message_titlepage_overflow') || w.message || '';
      default: return w.message || '';
    }
  }
  function jumpToWarningBlock(w) {
    if (!w || w.blockIndex == null || w.blockIndex < 0) return;
    const el = editorEl.querySelector(`[data-block-idx="${w.blockIndex}"]`);
    if (!el) return;
    scrollWithin(editorEl, el, { block: 'center', behavior: 'smooth' });
    // The print-pane block elements are plain <div>/<li>/etc. with no native tabindex, so a bare
    // .focus() is a silent no-op; give it one just long enough to take focus (the standard
    // "temporary tabindex" pattern for moving focus to non-interactive content), so a screen
    // reader / keyboard user actually lands there, not just sees it scroll.
    const hadTabIndex = el.hasAttribute('tabindex');
    if (!hadTabIndex) el.setAttribute('tabindex', '-1');
    try { el.focus({ preventScroll: true }); } catch { /* not focusable even with tabindex */ }
    if (!hadTabIndex) {
      const cleanup = () => { el.removeAttribute('tabindex'); el.removeEventListener('blur', cleanup); };
      el.addEventListener('blur', cleanup, { once: true });
    }
  }
  function renderWarningsPanel() {
    const list = $id('warnPanelList');
    if (!list) return;
    list.innerHTML = '';
    if (!shownWarnings().length) {
      const li = document.createElement('li');
      li.className = 'warn-panel-empty';
      li.textContent = t('app.warnings.panel_empty') || 'No transcription warnings.';
      list.appendChild(li);
      return;
    }
    shownWarnings().forEach((w, i) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'warn-item';
      const kindEl = document.createElement('span');
      kindEl.className = 'warn-item-kind';
      kindEl.textContent = warningKindLabel(w.kind);
      const msgEl = document.createElement('span');
      msgEl.className = 'warn-item-msg';
      msgEl.textContent = warningMessageFor(w);
      btn.appendChild(kindEl);
      btn.appendChild(msgEl);
      if (w.snippet) {
        const snEl = document.createElement('span');
        snEl.className = 'warn-item-snippet';
        snEl.textContent = w.snippet;
        btn.appendChild(snEl);
      }
      btn.setAttribute('aria-label', t('app.warnings.list_item_aria', { n: i + 1, total: shownWarnings().length, kind: warningKindLabel(w.kind), message: warningMessageFor(w) }) || `${warningKindLabel(w.kind)}: ${warningMessageFor(w)}`);
      btn.addEventListener('click', () => {
        jumpToWarningBlock(w);
        closeWarningsPanel();
        announce(t('app.warnings.jump_announce', { n: i + 1, total: shownWarnings().length, message: warningMessageFor(w) }));
      });
      li.appendChild(btn);
      list.appendChild(li);
    });
  }
  function openWarningsPanel() {
    const panel = $id('warnPanel'), badge = $id('warnBadge');
    if (!panel) return;
    renderWarningsPanel();
    panel.hidden = false;
    badge?.setAttribute('aria-expanded', 'true');
    panel.querySelector('.warn-item, #warnPanelClose')?.focus({ preventScroll: true });
    document.addEventListener('keydown', warnPanelKeydown, true);
    document.addEventListener('click', warnPanelOutsideClick, true);
  }
  function closeWarningsPanel() {
    const panel = $id('warnPanel'), badge = $id('warnBadge');
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    badge?.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', warnPanelKeydown, true);
    document.removeEventListener('click', warnPanelOutsideClick, true);
  }
  function warnPanelKeydown(e) {
    if (e.key === 'Escape') { e.stopPropagation(); closeWarningsPanel(); $id('warnBadge')?.focus({ preventScroll: true }); }
  }
  function warnPanelOutsideClick(e) {
    const panel = $id('warnPanel'), badge = $id('warnBadge');
    if (panel && !panel.contains(e.target) && e.target !== badge) closeWarningsPanel();
  }
  function updateWarningsUI() {
    const badge = $id('warnBadge');
    if (!badge) return;
    const n = shownWarnings().length;
    if (!n) {
      badge.hidden = true;
      closeWarningsPanel();
      return;
    }
    badge.hidden = false;
    const label = n === 1 ? (t('app.warnings.badge_one') || '1 transcription warning') : (t('app.warnings.badge_other', { count: n }) || `${n} transcription warnings`);
    badge.textContent = label;
    const title = t('app.warnings.badge_title', { count: n }) || `Emboss had to skip or change ${n} thing(s) while brailling this document.`;
    badge.title = title;
    badge.setAttribute('aria-label', title);
    if (!$id('warnPanel')?.hidden) renderWarningsPanel();   // keep an open panel in sync with a fresh render
  }
  // Shown once before a BRF/PEF/eBraille/NIMAS export whenever the last render produced any
  // transcription warnings — the download still proceeds; this only makes sure the transcriber
  // sees it, per Fable review #5 ("a short notice ... before download").
  let exportWarnDismissTimer = null;
  function maybeShowExportWarningNotice() {
    if (!shownWarnings().length) return;
    const notice = $id('exportWarnNotice'), textEl = $id('exportWarnNoticeText');
    if (!notice || !textEl) return;
    const msg = t('app.warnings.export_notice', { count: shownWarnings().length }) || `Emboss had to skip or change ${shownWarnings().length} thing(s) — see details`;
    textEl.textContent = msg;
    notice.hidden = false;
    announce(msg);
    if (exportWarnDismissTimer) clearTimeout(exportWarnDismissTimer);
    exportWarnDismissTimer = setTimeout(() => { notice.hidden = true; }, 12000);
  }

  // The click handlers of the warnings badge, its panel and the export notice (they stood in editor.mjs's start-up block).
  function wireWarnings() {
    $id('warnBadge')?.addEventListener('click', () => {
      const panel = $id('warnPanel');
      if (panel && !panel.hidden) closeWarningsPanel(); else openWarningsPanel();
    });
    $id('warnPanelClose')?.addEventListener('click', () => closeWarningsPanel());
    $id('exportWarnNoticeView')?.addEventListener('click', () => {
      $id('exportWarnNotice').hidden = true;
      if (exportWarnDismissTimer) clearTimeout(exportWarnDismissTimer);
      openWarningsPanel();
    });
    $id('exportWarnNoticeDismiss')?.addEventListener('click', () => {
      $id('exportWarnNotice').hidden = true;
      if (exportWarnDismissTimer) clearTimeout(exportWarnDismissTimer);
    });
  }

  return { runProofread, updateWarningsUI, maybeShowExportWarningNotice, proofIssuesNow, isProofBusy: () => proofBusy, wireWarnings };
}
