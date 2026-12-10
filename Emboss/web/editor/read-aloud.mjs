// Read aloud (with the karaoke highlight in the print and braille panes and over an equation's terms) and Proofread braille aloud,
// moved out of editor.mjs unchanged (R33 step 6, docs/editor-split-plan.md section 10; Paul's decision D-R7, 28 Nov 2026).
// ONE module, because the two share state and call each other: both use `reader` (startProofread stops it), `caretPos` and
// `moveCaretToKey`; startReading stops a proofread (`proof`, `stopProofread`).
// It reads the shared state - settings, transcriberTools, lastBrf, lastModel, lastFormatOpts, lastTrace - through editor-state.mjs
// (live imports, never assigned here), and imports the speech, back-translation and braille-table helpers itself. What editor.mjs hands to
// createReadAloud() (everything else in editor.mjs the moved code touches):
//   editor, editorEl, brailleEl                     the Lexical editor and the two panes (constants, defined before the call)
//   buildModel, mathSpeech                          the editor's model builder (hoisted) and the spoken-maths helper (a const left in editor.mjs, also used by the explanation bar)
//   getLastKeys, getCellText                        the CURRENT `lastKeys` and `cellText` (editor.mjs reassigns them, so getters)
//   getActiveWordHighlight, getActiveTable          the CURRENT `activeWordHighlight` and `activeTable`
//   getCurrentStatusText                            the CURRENT `currentStatusText`
//   printUnitEl, buildMathIn, charRangeInEl         print-pane lookups (hoisted function declarations)
//   setHl, delHl, scrollWithin, isElementVisibleIn  highlight and scrolling helpers (hoisted function declarations)
//   highlightWord, clearWordLink, linkByBlock, syncCaretWithBraille    the print <-> braille word link (hoisted function declarations)
//   renderPending, renderSettled                    the render's "is it still working" helpers (a const and a hoisted function)
//   setStatus, announce, tOr, pickVoice             status bar, screen-reader announcement, text-or-default, and the reading voice (pickVoice comes from
//                                                   createReadingVoice, made AFTER this, so it is passed as an arrow function)
// The Lexical helpers and `t` are imported here directly (the same module instances editor.mjs uses). createReadAloud is called once, where this
// code used to sit in editor.mjs, and registers the same listeners in the same order as before. It returns what editor.mjs still uses:
//   reader (the render code checks reader.speaking; createReadingVoice sets its rate and voice), getReadingBlock (for the render code),
//   getEqCtrl (for the equation-picture code), updateReadButtons (start-up), onReadClick (the Dot Pad F1 key), isProofreading (the test hook).
import { $getSelection, $isRangeSelection, $isListNode, $getNodeByKey } from '/web/editor/vendor-lexical.mjs';
import { Reader, buildSpokenItems, speechAvailable, sliceItemsFrom } from '/web/tts.mjs';
import { readbackWord, dotsPhrase, backTranslateWord, isRuleToken, DEFAULT_WORDS as READBACK_WORDS } from '/web/braille-readback.mjs';
import { makeTranslators } from '/web/braille-table.mjs';
import { expandRowCells } from '/web/braille-render.mjs';
import { iconSvg } from '/web/icons.mjs';
import { t } from '/web/i18n.mjs';
import * as louis from '/engine/louis-browser.mjs';
import { transcriberTools, settings, lastBrf, lastModel, lastFormatOpts, lastTrace } from '/web/editor/editor-state.mjs';

const $id = (id) => document.getElementById(id);

export function createReadAloud({
  editor, editorEl, brailleEl, buildModel, mathSpeech, getLastKeys, getCellText, getActiveWordHighlight, getActiveTable, getCurrentStatusText,
  printUnitEl, buildMathIn, charRangeInEl, setHl, delHl, scrollWithin, isElementVisibleIn, highlightWord, clearWordLink, linkByBlock,
  syncCaretWithBraille, renderPending, renderSettled, setStatus, announce, tOr, pickVoice,
}) {
  const ttsHi = !!(globalThis.Highlight && globalThis.CSS && CSS.highlights);   // CSS Custom Highlight API

  // ---- in-place equation term highlighting during read-aloud ----
  // The editable <math-field>'s internal DOM is opaque to reliable per-atom
  // highlighting, so we overlay a MathLive render of the SAME equation exactly on
  // top of it. convertLatexToMarkup keeps SumIt's eq-atom/eq-grp id classes, and we
  // give the overlay MathLive's own compiled CSS — shared from the real field's
  // adoptedStyleSheets — so it looks pixel-identical (proper superscripts, fractions,
  // roots). A sequential word-boundary counter (SumIt's atomMap + word counter, NOT
  // charIndex) lights up each term in place. On stop the overlay is removed and the
  // untouched field shows through.
  let eqCtrl = null;
  let mlSheets = null;                                 // MathLive's compiled stylesheets (shared into the overlay shadow)
  let hlSheet = null;                                  // our .speaking-atom / .speaking-group rules
  function ensureEqSheets(mf) {
    if (!mlSheets) { try { mlSheets = mf.shadowRoot ? [...mf.shadowRoot.adoptedStyleSheets] : []; } catch { mlSheets = []; } }
    if (!hlSheet && globalThis.CSSStyleSheet) {
      try {
        hlSheet = new CSSStyleSheet();
        hlSheet.replaceSync(
          ':host{display:inline-flex;align-items:center;justify-content:center;width:100%;height:100%}' +
          '.eq-atom.speaking-atom{color:inherit;text-decoration:underline;text-decoration-color:var(--accent);text-decoration-thickness:2.5px;text-underline-offset:3px}' +
          '.eq-grp.speaking-group{background:var(--sel);border-radius:3px;box-shadow:0 0 0 1.5px var(--accent)}',
        );
      } catch { hlSheet = null; }
    }
  }
  function computeWordCharRanges(text) {
    const out = []; if (typeof text !== 'string' || !text) return out;
    const re = /\S+/g; let m; while ((m = re.exec(text))) out.push([m.index, m.index + m[0].length]);
    return out;
  }
  function startEqOverlay(item) {
    clearEqOverlay();                                   // defensive: never leave a previous overlay/hidden field behind
    const pe = printUnitEl(item.blockIdx, item.unit || 0) || editorEl.querySelector(`[data-block-idx="${item.blockIdx}"]`);
    buildMathIn(pe || editorEl.querySelector(`[data-block-idx="${item.blockIdx}"]`));   // R16a
    const mf = (pe ? pe.querySelectorAll('math-field') : editorEl.querySelectorAll(`[data-block-idx="${item.blockIdx}"] math-field`))[item.mathIndex || 0];
    if (mf && !item.wrappedLatex) {                       // F12-5: MathCAT's words carry no term map: the whole equation is marked while it is read (the term overlay is only for SumIt's words)
      const em = mf.closest('.math-embed') || mf.parentElement;
      if (em) { em.classList.add('math-speaking'); eqCtrl = { mf, embed: em, ovl: { remove() {} }, prevPos: undefined, atomMap: [], wordRanges: [], wordIdx: 0, activeGroups: new Set(), activeAtom: null }; }
      return;
    }
    if (!mf || !item.wrappedLatex || !globalThis.MathLive?.convertLatexToMarkup) return;
    const embed = mf.closest('.math-embed') || mf.parentElement;
    if (!embed) return;
    ensureEqSheets(mf);
    // Without MathLive's own compiled CSS the overlay would render as a degraded
    // baseline equation — so if we couldn't borrow it, skip the overlay entirely and
    // just mark the equation being read (it is still spoken). No ugly fallback.
    if (!mlSheets || !mlSheets.length) { embed.classList.add('math-speaking'); return; }
    let markup; try { markup = globalThis.MathLive.convertLatexToMarkup(item.wrappedLatex); } catch { return; }
    const ovl = document.createElement('span');
    ovl.className = 'eq-inplace-ovl';
    ovl.style.cssText = `position:absolute;left:0;top:0;width:100%;height:100%;font-size:${getComputedStyle(mf).fontSize};pointer-events:none;z-index:2`;
    const sh = ovl.attachShadow({ mode: 'open' });
    try { sh.adoptedStyleSheets = [...(mlSheets || []), ...(hlSheet ? [hlSheet] : [])]; } catch { /* overlay still renders, just unstyled */ }
    const box = document.createElement('span'); box.className = 'ML__latex'; box.innerHTML = markup;
    sh.appendChild(box);
    const prevPos = embed.style.position;
    if (getComputedStyle(embed).position === 'static') embed.style.position = 'relative';
    embed.appendChild(ovl);
    mf.style.visibility = 'hidden';                    // hide the real glyphs+keyboard icon; the overlay looks identical
    embed.classList.add('math-speaking');              // subtle ring marks the equation currently being read
    eqCtrl = { root: sh, mf, embed, ovl, prevPos, atomMap: item.atomMap || [], wordRanges: computeWordCharRanges(item.text || ''), wordIdx: 0, activeGroups: new Set(), activeAtom: null };
  }
  function eqOverlayBoundary() {                        // one increment per word boundary (NOT charIndex — SumIt's lesson)
    if (!eqCtrl) return;
    const range = eqCtrl.wordRanges[eqCtrl.wordIdx++]; if (!range) return;
    const [wStart, wEnd] = range;
    const containing = eqCtrl.atomMap.filter((e) => e.start <= wStart && e.end >= wEnd);
    if (!containing.length) return;                    // a prosody word with no atom → keep the current highlight
    let bestAtom = null;
    for (const e of containing) { if (e.kind !== 'atom') continue; if (!bestAtom || (e.end - e.start) < (bestAtom.end - bestAtom.start)) bestAtom = e; }
    const groupIds = new Set(containing.filter((e) => e.kind === 'group').map((e) => e.id));
    const wantAtom = bestAtom ? bestAtom.id : null;
    const root = eqCtrl.root;
    if (wantAtom !== eqCtrl.activeAtom) {
      root.querySelectorAll('.speaking-atom').forEach((el) => el.classList.remove('speaking-atom'));
      if (wantAtom) root.querySelector('.' + wantAtom)?.classList.add('speaking-atom');
      eqCtrl.activeAtom = wantAtom;
    }
    for (const id of eqCtrl.activeGroups) if (!groupIds.has(id)) root.querySelector('.' + id)?.classList.remove('speaking-group');
    for (const id of groupIds) if (!eqCtrl.activeGroups.has(id)) root.querySelector('.' + id)?.classList.add('speaking-group');
    eqCtrl.activeGroups = groupIds;
  }
  function clearEqOverlay() {
    if (eqCtrl) {
      try { eqCtrl.mf.style.visibility = ''; } catch { /* */ }
      try { eqCtrl.embed.classList.remove('math-speaking'); if (eqCtrl.prevPos !== undefined) eqCtrl.embed.style.position = eqCtrl.prevPos; } catch { /* */ }
      try { eqCtrl.ovl.remove(); } catch { /* */ }
    }
    eqCtrl = null;
  }
  function clearReading() {
    editorEl.querySelectorAll('.print-reading').forEach((e) => e.classList.remove('print-reading'));
    if (brailleEl._virtualBraille?.isVirtualized()) {
      brailleEl._virtualBraille.setReadingBlock(null);
    } else {
      brailleEl.querySelectorAll('.brl-reading').forEach((r) => r.classList.remove('brl-reading'));
    }
    brailleEl._virtualBraille?.setSpeakingWord?.(null);
    brailleEl.querySelectorAll('.cell-speaking').forEach((c) => c.classList.remove('cell-speaking'));
    editorEl.querySelectorAll('.math-speaking').forEach((e) => e.classList.remove('math-speaking'));
    clearEqOverlay();
    if (ttsHi) delHl('tts-word');
    clearTtsFallback();
  }
  function clearSpokenWord() {
    brailleEl._virtualBraille?.setSpeakingWord?.(null);
    brailleEl.querySelectorAll('.bcell.cell-speaking').forEach((c) => c.classList.remove('cell-speaking'));
    editorEl.querySelectorAll('.math-speaking').forEach((e) => e.classList.remove('math-speaking'));
    if (ttsHi) delHl('tts-word');
    clearTtsFallback();
  }
  // Where the CSS Highlight API is missing (Safari before 17.2), the spoken print word is marked by boxes laid over it, from its Range's
  // client rects: fixed-position, pointer-events none, outside the editor's own DOM (Lexical owns that). Re-laid when a pane scrolls.
  let ttsFbRange = null, ttsFbWord = '', ttsFbBoxes = null;
  function layTtsFallback() {
    if (ttsFbBoxes) { ttsFbBoxes.forEach((b) => b.remove()); ttsFbBoxes = null; }
    if (!ttsFbRange) return;
    let rects; try { rects = [...ttsFbRange.getClientRects()]; } catch { rects = []; }
    ttsFbBoxes = rects.filter((r) => r.width > 0 && r.height > 0).map((r) => {
      const b = document.createElement('div');
      b.setAttribute('data-tts-fallback', ''); b.setAttribute('data-word', ttsFbWord); b.setAttribute('aria-hidden', 'true');
      b.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;pointer-events:none;z-index:50;` +
        'background:var(--sel);border-bottom:2.5px solid var(--accent);border-radius:2px;box-sizing:border-box';
      document.body.appendChild(b);
      return b;
    });
  }
  function setTtsFallback(range) { ttsFbRange = range; ttsFbWord = range.toString(); layTtsFallback(); }
  function clearTtsFallback() { ttsFbRange = null; if (ttsFbBoxes) { ttsFbBoxes.forEach((b) => b.remove()); ttsFbBoxes = null; } }
  document.addEventListener('scroll', () => { if (ttsFbRange) layTtsFallback(); }, { capture: true, passive: true });
  window.addEventListener('resize', () => { if (ttsFbRange) layTtsFallback(); });
  // Keep the braille pane on what is being read (Paul, 4 Nov 2026, Safari: the pane never moved, so the line and word read were out of sight).
  // The two panes' scroll-sync is off while reading, so the reader moves the braille pane itself.
  function followBrailleBlock(block) {
    const vb = brailleEl._virtualBraille;
    if (vb?.isVirtualized()) {
      const top = vb.getBlockOffset(block);
      if (top == null) return;
      const h = vb.getBlockHeight(block) || 0;
      if (top < brailleEl.scrollTop || top + Math.min(h, brailleEl.clientHeight) > brailleEl.scrollTop + brailleEl.clientHeight) vb.scrollToBlock(block, 0);
      return;
    }
    const row = brailleEl.querySelector(`.brl-row[data-block="${block}"]`);
    if (row && !isElementVisibleIn(row, brailleEl, 4)) scrollWithin(brailleEl, row, { block: 'start' });
  }
  function speakingRowIdx(block, unit, s, e) {         // the braille row holding this word (virtualized pane: its rows may not be in the DOM)
    if (!lastTrace?.rowCells || !lastTrace?.rows) return -1;
    for (let r = 0; r < lastTrace.rowCells.length; r++) {
      if (lastTrace.rows[r] !== block) continue;
      const cells = lastTrace.rowCells[r];
      const list = Array.isArray(cells) ? cells : (Array.isArray(cells?.src) ? cells.src : null);
      if (list && list.some((c) => c && Number(c.u) === unit && c.c >= s && c.c < e)) return r;
    }
    return -1;
  }
  function markSpokenBraille(block, unit, fs, fe) {
    const vb = brailleEl._virtualBraille;
    let marked;
    if (vb?.isVirtualized()) {
      const rIdx = speakingRowIdx(block, unit, fs, fe);
      const sp = { block, unit, s: fs, e: fe };
      marked = vb.setSpeakingWord(sp);
      if (!marked.length && rIdx >= 0) { vb.scrollToRow(rIdx); marked = vb.setSpeakingWord(sp); }   // its row was not drawn: bring it into view
    } else {
      const rows = brailleEl.querySelectorAll(`.brl-row[data-block="${block}"]`);
      rows.forEach(expandRowCells);
      marked = [];
      rows.forEach((r) => {
        r.querySelectorAll('.bcell[data-char]').forEach((c) => {
          if (Number(c.dataset.unit) !== unit) return;
          const n = +c.dataset.char; if (n >= fs && n < fe) { c.classList.add('cell-speaking'); marked.push(c); }
        });
      });
    }
    if (marked.length) {                               // the whole word in view (a line cut by the pane's edge counts as out)
      const c = brailleEl.getBoundingClientRect(), q = marked[0].getBoundingClientRect();
      if (q.top < c.top || q.bottom > c.bottom) scrollWithin(brailleEl, marked[0], { block: 'center' });
    }
  }
  let readingBlock = 0, readingKey = null;              // the block currently being read (for stop→caret); key survives re-index
  const reader = new Reader({
    onBlock: (item) => {
      readingBlock = item.blockIdx;
      readingKey = getLastKeys()[item.blockIdx] || null;     // Lexical node key is stable even if block indices shift mid-read
      clearReading();
      const target = printUnitEl(item.blockIdx, item.unit || 0);      // the block, or the specific <li> for a list
      if (target) { target.classList.add('print-reading'); target.scrollIntoView({ block: 'nearest' }); }
      if (brailleEl._virtualBraille?.isVirtualized()) {
        brailleEl._virtualBraille.setReadingBlock(item.blockIdx);
      } else {
        brailleEl.querySelectorAll(`.brl-row[data-block="${item.blockIdx}"]`).forEach((r) => r.classList.add('brl-reading'));
      }
      followBrailleBlock(item.blockIdx);                // the braille pane follows the reading, as the print pane does
      if (item.kind === 'math') startEqOverlay(item);    // in-place term highlighting over the real equation
    },
    onBoundary: (item, charIndex, len) => {
      if (item.kind === 'math') { eqOverlayBoundary(); return; }      // equation term karaoke
      clearSpokenWord();
      if (!item.map || !item.map.length) return;
      const unit = item.unit || 0;
      const wend = charIndex + (len || (((item.text || '').slice(charIndex).match(/^\S+/) || [''])[0].length) || 1);
      // spoken word → source flat-char range (text) and/or maths
      let fs = Infinity, fe = -1, isMath = false;
      for (let i = charIndex; i < wend && i < item.map.length; i++) {
        const f = item.map[i];
        if (f >= 0) { if (f < fs) fs = f; if (f + 1 > fe) fe = f + 1; }
        else if (item.text[i] && !/\s/.test(item.text[i])) isMath = true;
      }
      if (fe > fs) {                                     // a text word: underline print + red braille (unit-aware)
        const pe = printUnitEl(item.blockIdx, unit);
        if (pe) {
          const r = charRangeInEl(pe, fs, fe, getCellText()[`${item.blockIdx}:${unit}`]);
          if (r) {
            const q = r.getBoundingClientRect(), eR = editorEl.getBoundingClientRect();
            if (q.height && (q.bottom > eR.bottom || q.top < eR.top)) {          // a long paragraph: keep the word itself in view
              const host = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
              if (host) host.scrollIntoView({ block: 'nearest' });
            }
            if (ttsHi) setHl('tts-word', new Highlight(r)); else setTtsFallback(r);
          }
        }
        markSpokenBraille(item.blockIdx, unit, fs, fe);
      } else if (isMath) {                               // a maths word ("pie", "squared"…): flag the equation
        buildMathIn(editorEl.querySelector(`[data-block-idx="${item.blockIdx}"]`));   // R16a
        editorEl.querySelector(`[data-block-idx="${item.blockIdx}"] math-field`)?.classList.add('math-speaking');
      }
    },
    onEnd: () => { clearReading(); updateReadButtons(); },
    onStuck: () => { announce(t('app.tts.stuck')); setStatus(t('app.tts.stuck_status')); },
  });
  // play / pause / resume + stop, with the play arrow, pause bars, and a stop square
  function updateReadButtons() {                       // one button: play (from caret) ⇄ stop
    const r = $id('btnRead'); if (!r) return;
    if (reader.speaking) {
      r.innerHTML = `${iconSvg('square', 'icon icon-inline')} <span class="btn-lbl" data-i18n="toolbar.stop_reading">${t('toolbar.stop_reading') || 'Stop'}</span>`;
      r.setAttribute('aria-pressed', 'true');
      r.title = t('toolbar.stop_reading') || 'Stop reading';
    } else {
      r.innerHTML = `${iconSvg('play', 'icon icon-inline')} <span class="btn-lbl" data-i18n="toolbar.read_aloud">${t('toolbar.read_aloud') || 'Read'}</span>`;
      r.setAttribute('aria-pressed', 'false');
      r.title = t('toolbar.read_aloud') || 'Read aloud, starting at the caret';
    }
  }
  // Where Play starts: the caret's block, its unit (list item), AND its char offset
  // in that unit's flat text — so reading begins at the clicked WORD, not the line.
  function caretPos() {
    const pos = { block: 0, unit: 0, offset: 0 };
    editor.getEditorState().read(() => {
      const sel = $getSelection();
      if (!$isRangeSelection(sel)) return;
      const anchor = sel.anchor;
      const anchorNode = anchor.getNode();
      const top = anchorNode.getTopLevelElement();
      if (!top) return;
      const bi = getLastKeys().indexOf(top.getKey());
      pos.block = bi < 0 ? 0 : bi;
      let container = top, unit = 0;
      if ($isListNode(top)) {                            // which list item (counting only non-empty ones, as buildModel does)
        let li = anchorNode;
        while (li && li.getParent && li.getParent().getKey() !== top.getKey()) li = li.getParent();
        if (li) {
          let cnt = 0;
          for (const k of top.getChildren()) {
            if (k.getKey() === li.getKey()) { unit = cnt; container = k; break; }
            if (k.getTextContent().replace(/\s+/g, ' ').trim()) cnt++;
          }
        }
      }
      pos.unit = unit;
      const leaves = container.getAllTextNodes ? container.getAllTextNodes() : [];
      let raw = '', found = false;
      for (const n of leaves) {
        if (n.getKey() === anchorNode.getKey()) { raw += (n.getTextContent() || '').slice(0, anchor.offset); found = true; break; }
        raw += n.getTextContent() || '';
      }
      pos.offset = found ? raw.replace(/\s+/g, ' ').length : 0;     // fall back to line start if the caret isn't in a text leaf
    });
    return pos;
  }
  function moveCaretToKey(key) {                      // so the next Play resumes from where we stopped
    if (key == null) return;
    editor.update(() => { const n = $getNodeByKey(key); if (n && n.selectStart) n.selectStart(); });
  }
  function startReading(fromBlock) {
    if (!speechAvailable()) { announce(t('app.tts.unavailable')); return; }
    if (proof) stopProofread(false);   // one voice at a time: Read replaces Proofread braille
    const model = editor.getEditorState().read(buildModel);
    const voiceLang = pickVoice(settings.ttsVoice)?.lang || undefined;           // F12-5: equations are spoken in the language of the voice that reads them (English if MathCAT lacks it)
    const all = buildSpokenItems(model, (latex) => mathSpeech(latex, voiceLang));
    // Play (no arg) → from the caret word; double-click a braille line → from that block.
    const pos = (fromBlock != null) ? { block: fromBlock, unit: 0, offset: 0 } : caretPos();
    let items = sliceItemsFrom(all, pos);
    // Caret past the last word (nothing after it) → read its block from the start, so Play
    // always does something instead of announcing "Nothing to read".
    if (!items.length && all.length) items = sliceItemsFrom(all, { block: pos.block, unit: 0, offset: 0 });
    if (!items.length) { announce(t('app.tts.nothing')); return; }
    reader.rate = Number(settings.ttsRate) || 1;
    reader.voice = pickVoice(settings.ttsVoice);
    announce(t('app.tts.reading'));
    reader.speak(items);
    updateReadButtons();
  }
  function onReadClick() {
    if (reader.speaking) { moveCaretToKey(readingKey); reader.stop(); return; }   // stop → caret at the read position
    startReading();
  }
  $id('btnRead')?.addEventListener('click', onReadClick);
  // double-click a braille line → read from that block
  brailleEl.addEventListener('dblclick', (e) => { const row = e.target.closest('.brl-row[data-block]'); if (row) startReading(Number(row.dataset.block)); });
  editorEl.addEventListener('beforeinput', () => { if (reader.speaking) reader.stop(); });   // editing stops the read (indices shift)

  // ---- Proofread the braille aloud (Paul, 4 Nov 2026; a Transcriber tool) ----
  // Reads the BRAILLE back from the caret, not the print: every braille word is back-translated with the braille code in use
  // (web/braille-table.mjs makeTranslators().backTranslate), so a mistake in the braille is heard; web/braille-readback.mjs decides the
  // words said ("cap" before each capital, punctuation named, dots for cells that do not back-translate). It reads on, across braille
  // pages, until the end, Escape, a click in either pane, an edit, or the command again. The braille word being read is marked in both
  // panes by highlightWord (the same link a click makes), which also keeps it in view. Running heads, braille page-number lines and the
  // contents pages (rows with no source block) are not read; crossing to a new braille page says "page N" once.
  // Reading is by braille LINE (one utterance a line, so the voice keeps its flow); the word marked follows the voice's word boundaries.
  const PROOF_CHUNK_ROWS = 40;                      // rows turned into speech at a time; the next chunk is made when these have been spoken
  let proof = null;                                 // while proofreading: { ctx, brf, current, statusText, prevStatus }
  let proofStarting = false;
  const proofWords = () => Object.fromEntries(Object.keys(READBACK_WORDS).map((k) => [k, tOr('app.readback.' + k, READBACK_WORDS[k])]));
  // The braille as the pane shows it: one entry a line (the same split render() makes), and the braille page of each line.
  function proofLayout(brf) {
    const lines = [], pageOf = [];
    String(brf || '').split('\f').forEach((page, p) => {
      const ls = page.split(/\r\n|\n/);
      if (ls.length && ls[ls.length - 1] === '') ls.pop();
      for (const l of ls) { lines.push(l); pageOf.push(p + 1); }
    });
    return { lines, pageOf };
  }
  // The [start, end) ranges of a (block, unit)'s flat text that are equations (the frame the cell trace uses: `$latex$`).
  function proofMathRanges(ctx, block, unit) {
    const key = `${block}:${unit}`;
    let r = ctx.mathMemo.get(key);
    if (r) return r;
    r = [];
    const b = ctx.model && ctx.model.blocks ? ctx.model.blocks[block] : null;
    let segs = b ? b.segments : null;
    if (b && b.type === 'list') segs = b.items && b.items[unit] ? b.items[unit].segments : null;
    else if (b && (b.type === 'box' || b.type === 'sidebar') && Array.isArray(b.blocks)) segs = b.blocks[unit] ? b.blocks[unit].segments : null;
    if (Array.isArray(segs)) {
      let pos = 0;
      for (const seg of segs) {
        if (!seg) continue;
        if (seg.type === 'math') { const len = (seg.latex ? `$${seg.latex}$` : '⟨equation⟩').length; r.push([pos, pos + len]); pos += len; }
        else pos += String(seg.text || '').replace(/\s+/g, ' ').length;
      }
    }
    ctx.mathMemo.set(key, r);
    return r;
  }
  // The braille words of one line, each with the print word it came from: { brf, block, unit, s, e, math }. A line with no source block
  // (running head, page number, contents page, blank) has none.
  function proofRowTokens(ctx, r) {
    const block = ctx.rows[r];
    if (block == null || block < 0) return [];
    const line = ctx.lines[r] || '';
    const cells = ctx.rowCells ? ctx.rowCells[r] : null;
    const cellList = Array.isArray(cells) ? cells : (cells && Array.isArray(cells.src) ? cells.src : null);
    const toks = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(line))) {
      let unit = null, s = Infinity, e = -1, math = false;
      if (cellList) {
        for (let c = m.index; c < m.index + m[0].length; c++) {
          const cell = cellList[c];
          if (!cell || typeof cell.c !== 'number') continue;
          if (unit == null) unit = Number(cell.u) || 0;
          if ((Number(cell.u) || 0) !== unit) continue;
          if (cell.c < s) s = cell.c;
          if (cell.c + 1 > e) e = cell.c + 1;
          if (!math && proofMathRanges(ctx, block, unit).some(([a, z]) => cell.c >= a && cell.c < z)) math = true;
        }
      }
      toks.push({ brf: m[0], block, unit, s: unit == null ? null : s, e: unit == null ? null : e, math, rule: unit == null && isRuleToken(m[0]) });
    }
    return toks;
  }
  // Turn the next rows into speech items (one a line, plus a "page N" item where the page changes).
  function proofBuild(ctx, maxRows) {
    const items = [];
    let n = 0;
    while (ctx.row < ctx.lines.length && n < maxRows) {
      const r = ctx.row++;
      n++;
      let toks = proofRowTokens(ctx, r);
      if (r === ctx.startRow && ctx.skipTokens) { toks = toks.slice(ctx.skipTokens); ctx.skipTokens = 0; }
      if (!toks.length) continue;
      const page = ctx.pageOf[r];
      if (ctx.page != null && page !== ctx.page) items.push({ kind: 'page', blockIdx: toks[0].block, unit: 0, text: `${ctx.opts.words.page} ${page}`, spans: [], page, row: r });
      ctx.page = page;
      let text = '', prevMath = false;
      const spans = [];
      for (const tk of toks) {
        const spoken = tk.rule ? ctx.opts.words.rule_line   // the line under a list or table: "line", not its cells
          : tk.math
          ? (prevMath ? '' : `${ctx.opts.words.equation}, `) + dotsPhrase(tk.brf, ctx.opts)   // no back-translation exists for an equation here: its dots
          : readbackWord(tk.brf, ctx.back(tk.brf), ctx.opts);
        prevMath = tk.math;
        if (!spoken) continue;
        if (text) text += ' ';
        spans.push({ start: text.length, end: text.length + spoken.length, tk });
        text += spoken;
      }
      if (text) items.push({ kind: 'brl', blockIdx: toks[0].block, unit: toks[0].unit || 0, text, spans, page, row: r });
    }
    return items;
  }
  function proofHighlight(item, idx) {
    const sp = item && item.spans ? item.spans[idx] : null;
    if (!sp || !proof) return;
    const tk = sp.tk;
    proof.current = tk;
    if (tk.unit != null && tk.s != null && tk.e > tk.s) highlightWord(tk.block, tk.unit, tk.s, tk.e, null, 'proofread');
    else { clearWordLink(); linkByBlock(tk.block, false); }
    setStatus(proof.statusText);
  }
  const proofReader = new Reader({
    onBlock: (item) => { if (proof) proofHighlight(item, 0); },
    onBoundary: (item, charIndex) => {
      if (!proof || !item.spans || !item.spans.length) return;
      let idx = 0;
      for (let i = 0; i < item.spans.length; i++) { if (item.spans[i].start <= charIndex) idx = i; else break; }
      if (item._shown !== idx) { item._shown = idx; proofHighlight(item, idx); }
    },
    onEnd: () => proofChunkEnded(),
    onStuck: () => { announce(t('app.tts.stuck')); setStatus(t('app.tts.stuck_status')); },
  });
  function updateProofButton() {
    const b = $id('btnProofread'); if (!b) return;
    const on = !!proof;
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    const label = on ? tOr('toolbar.stop_proofreading', 'Stop proofreading') : tOr('toolbar.proofread_braille', 'Proofread braille');
    const lbl = b.querySelector('.btn-lbl');
    if (lbl) { lbl.textContent = label; lbl.setAttribute('data-i18n', on ? 'toolbar.stop_proofreading' : 'toolbar.proofread_braille'); }
  }
  function proofChunkEnded() {
    if (!proof) return;                                                     // stopped by us: nothing more to do
    if (proof.brf !== lastBrf) { stopProofread(false); return; }            // the braille was remade under us (a setting changed): row numbers no longer fit
    let items = [];
    while (!items.length && proof.ctx.row < proof.ctx.lines.length) items = proofBuild(proof.ctx, PROOF_CHUNK_ROWS);
    if (items.length) { proofReader.speak(items); return; }
    stopProofread(false, tOr('app.readback.finished', 'Finished proofreading braille.'));
  }
  // Stop. `moveCaret`: Escape or the command put the caret at the block last read (as stopping Read does); a click or an edit leaves it where it is.
  function stopProofread(moveCaret, message) {
    if (!proof) return;
    const p = proof;
    proof = null;                                                           // first: the reader's own end-of-speech callback then does nothing
    proofReader.stop();
    clearWordLink();
    updateProofButton();
    setStatus(p.prevStatus || '');
    announce(message || tOr('app.readback.stopped', 'Stopped proofreading braille.'));
    if (moveCaret) {
      if (p.current != null) moveCaretToKey(getLastKeys()[p.current.block]);
      editor.focus();                                                       // the keyboard goes back to the text
    }
  }
  async function startProofread() {
    if (!transcriberTools) return;
    if (proof) { stopProofread(true); return; }
    if (proofStarting) return;
    if (!speechAvailable()) { announce(tOr('app.readback.unavailable', 'Text-to-speech is not available in this browser.')); return; }
    proofStarting = true;
    try {
      if (reader.speaking) reader.stop();
      if (renderPending()) await renderSettled(15000);                       // read the braille of the text as it is now
      if (proof || !lastBrf || !lastTrace || !lastTrace.rows) { announce(tOr('app.readback.nothing', 'There is no braille to read here.')); return; }
      try { syncCaretWithBraille(true); } catch { /* the caret's word is only a better start */ }
      let from = getActiveWordHighlight() ? { block: getActiveWordHighlight().block, unit: getActiveWordHighlight().unit, s: getActiveWordHighlight().s } : null;
      if (!from) { const c = caretPos(); from = { block: c.block, unit: c.unit, s: c.offset }; }
      const { lines, pageOf } = proofLayout(lastBrf);
      const tr = makeTranslators(louis, getActiveTable());
      const cache = new Map();
      const back = (brf) => {
        let v = cache.get(brf);
        if (v === undefined) { try { v = backTranslateWord(brf, tr.backTranslate, { ueb: /en-ueb/.test(getActiveTable()) }); } catch { v = ''; } cache.set(brf, v); }
        return v;
      };
      const ctx = {
        lines, pageOf, rows: lastTrace.rows, rowCells: lastTrace.rowCells, model: lastModel, mathMemo: new Map(), back,
        opts: { standard: ((lastFormatOpts && lastFormatOpts.mode) || settings.mode) === 'bana' ? 'bana' : 'ukaaf', words: proofWords() },
        row: 0, page: null, startRow: -1, skipTokens: 0,
      };
      // The first braille word at or after the caret's print word.
      const eligible = (tk) => tk.block > from.block || (tk.block === from.block && (tk.unit == null || tk.unit > from.unit || (tk.unit === from.unit && tk.e > from.s)));
      const findStart = (accept) => {
        for (let r = 0; r < lines.length; r++) {
          const b = ctx.rows[r];
          if (b == null || b < 0 || b < from.block) continue;
          const toks = proofRowTokens(ctx, r);
          const i = toks.findIndex(accept);
          if (i >= 0) return { r, i };
        }
        return null;
      };
      const start = findStart(eligible) || findStart((tk) => tk.block === from.block);   // the caret past the last word: its block from the top, as Read does
      if (!start) { announce(tOr('app.readback.nothing', 'There is no braille to read here.')); return; }
      ctx.row = ctx.startRow = start.r; ctx.skipTokens = start.i; ctx.page = pageOf[start.r];
      let items = [];
      while (!items.length && ctx.row < lines.length) items = proofBuild(ctx, PROOF_CHUNK_ROWS);
      if (!items.length) { announce(tOr('app.readback.nothing', 'There is no braille to read here.')); return; }
      proof = { ctx, brf: lastBrf, current: null, prevStatus: getCurrentStatusText(), statusText: tOr('app.readback.status', 'Proofreading braille from page {page} — Escape to stop').replace('{page}', String(pageOf[start.r])) };
      proofReader.rate = Number(settings.ttsRate) || 1;
      proofReader.voice = pickVoice(settings.ttsVoice);
      announce(tOr('app.readback.started', 'Proofreading braille aloud.'));
      setStatus(proof.statusText);
      proofReader.speak(items);
      updateProofButton();
    } finally { proofStarting = false; }
  }
  $id('btnProofread')?.addEventListener('click', () => { startProofread(); });
  // Escape stops it and puts the keyboard back in the text; a click in either pane or an edit stops it too (the caret stays where the click put it).
  document.addEventListener('keydown', (e) => {
    if (proof && e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); stopProofread(true); }
  }, true);
  editorEl.addEventListener('pointerdown', () => { if (proof) stopProofread(false); }, true);
  brailleEl.addEventListener('pointerdown', () => { if (proof) stopProofread(false); }, true);
  editorEl.addEventListener('beforeinput', () => { if (proof) stopProofread(false); });
  return { reader, getReadingBlock: () => readingBlock, getEqCtrl: () => eqCtrl, updateReadButtons, onReadClick, isProofreading: () => !!proof };
}
