// The live braille render (R33 step 15; Paul's decision D-R7, 28 Nov 2026): render() and scheduleRender() with their 200 ms timer and
// generation guard, the formatting options (currentFormatOpts), the one-paragraph-fails fallback (formatForRender), the braille code in
// force (activateTable), the "is this output current?" checks that downloads and the hand-over wait on (currentOutput, waitForCurrentOutput,
// settingsState), the braille caches and the relaxed-braille profile. Moved from editor.mjs unchanged apart from the handed-in values and
// the getters / setters below; created where the code stood. The registerUpdateListener that calls scheduleRender stays in editor.mjs.
// The window.* test hooks (window.lastModel, lastFormatOpts, lastTrace, lastBrf, lastWarnings, cellText inside render();
// window.clearTranslationCache and window.renderIsIdle when the factory runs) are set here, where the code that sets them runs.
import { settings, lastBrf, lastModel, lastFormatOpts, transcriberTools, setRenderOutput, lastTrace, lastWarnings, setPageLineStarts } from '/web/editor/editor-state.mjs';
import { activeRelaxedProfile, relaxedProfileKey, effectiveMathCode, graphicsOn } from '/web/settings.mjs';
import { resolveTable, makeTranslators, UEB_TABLES, registryName, codeLanguage, settingsForTable } from '/web/braille-table.mjs';
import * as louis from '/engine/louis-browser.mjs';
import { t } from '/web/i18n.mjs';
import { styledTranslate, styledTranslatePos } from '/format/text-style.mjs';
import * as maths from '/engine/maths.mjs';
import { graphicPagesMode } from '/format/graphic-pages.mjs';
import { withListNestLevel, formatDocumentAsync } from '/format/document.mjs';
import { recordProblem } from '/web/problem-report.mjs';
import { renderBraille } from '/web/braille-render.mjs';
import { flatCellTexts, interlineRowTexts } from '/web/editor/cell-text.mjs';   // X6: the print above each braille line
import { graphicsTargetOf } from '/format/devices.mjs';
import { tactileDisplay, rasterizeSvgToDotPadCells, rasterizeSvgToMonarchCells } from '/format/tactile-display.mjs';
import { defaultBrailleTranslator } from '/format/tactile-svg.mjs';

export function createRender({
  editor, brailleEl, $id, setStatus, tOr, announce, commitPendingCardDrafts, buildModel, getCurrentBrailleTab, drawMonarchEmulator, drawDotPadEmulator,
  titleFieldShown, refreshLibraryCardsIfTargetChanged, syncDocTitleField, syncSymPages, syncTitlePages, refreshAllTableBadges, annotateRows, updateCaretLocation,
  getCurrentStatusText, getTitleHintPending, setTitleHintPending, getReader, getReadingBlock,
  setLastKeys, linkCursor, tagPrintBlocks, getCellText, buildCellText, syncCaretWithBraille, updateWarningsUI, runProofread, updateSymbolNotice,
}) {
  // lastBrf, lastModel, lastFormatOpts, lastTrace, lastWarnings and lastPageLineStarts (what the last render made) live in
  // /web/editor/editor-state.mjs (R33 step 5b); render() sets them with setRenderOutput / setPageLineStarts.
  let timer = null;
  let isManualZoom = false;
  let brailleCellW = Number(settings.brailleCellW) || 18;   // dot-cell size (the legibility control)

  // Persistent paragraph / block-level caches to make long documents fast
  const blockTranslationCache = new Map();
  const proofreadCache = new Map();
  function clearTranslationCache() {
    blockTranslationCache.clear();
    proofreadCache.clear();
  }
  window.clearTranslationCache = clearTranslationCache;   // test hook: random-action testing compares a cached render with a fresh one

  // Relaxed braille (A91; always available since Paul, 19 Nov 2026; web/settings.mjs): the profile in force, a Set of the contractions the reader holds, or null =
  // All (no change). Every place the editor makes text braille takes it from here: the document (currentFormatOpts) and the status bar's
  // word explanation (alignWord, showRuleInfo). The braille caches above do not know the profile, so a different profile than
  // the one the cached braille was made with empties them first (today a profile changes only with a page load; Stage 2's Settings
  // will change it live). Diagram labels (translateDiagramText) and the proofreading round trip stay unrelaxed - see their comments.
  let relaxedKeyInUse = '';
  function relaxedProfileNow() {
    const relaxed = activeRelaxedProfile();
    const key = relaxedProfileKey(relaxed);
    if (key !== relaxedKeyInUse) { relaxedKeyInUse = key; clearTranslationCache(); }
    return relaxed;
  }

  function getEffectiveCellW() {
    const numCells = Math.max(10, (settings.cells | 0) || 38);
    const container = brailleEl || $id('braille');
    const width = container ? container.clientWidth : 500;
    // Calculate cell width so all numCells fit inside available pane width with padding
    const targetW = Math.max(9, Math.min(30, Math.floor((width - 36) / (numCells * 0.96))));
    return targetW || 16;
  }

  // The braille code in force. render() is synchronous, so the table it uses must already
  // be in the engine's filesystem: activateTable() fetches the selected code's tables
  // (and everything they include) and only then swaps it in; until it resolves — or if the
  // code cannot be loaded — the previous table stays active and the user is told.
  // Before this the language dropdown was saved and its tables fetched, but every render
  // still translated English UEB at the selected grade: the choice had no effect at all.
  let activeTable = UEB_TABLES.g2;
  // WL3 (Paul, 4 Dec 2026): the Grade 1 mark is offered only where the language has both grades and Emboss has the grade 1 table and its
  // indicators - contracted English UEB (translateG1 below). Elsewhere the button is hidden (an imported mark still brailles as before).
  const syncGrade1Mark = () => document.body?.classList.toggle('no-grade1-mark', !/en-ueb-g2/.test(activeTable));
  async function activateTable() {
    const want = resolveTable(settings);
    if (want === activeTable) { syncGrade1Mark(); return activeTable; }
    try {
      await louis.ensureTables(want);
      activeTable = want;
      syncGrade1Mark();
    } catch (e) {
      console.warn('braille code unavailable, keeping', activeTable, e);
      setStatus(t('app.render.table_failed', { code: settings.brailleCode }));
    }
    return activeTable;
  }
  function currentFormatOpts() {
    const table = activeTable;
    const tr = makeTranslators(louis, table, { relaxed: relaxedProfileNow() });   // UEB grade 2 only; translateG1 below is never relaxed
    // Grade-1 translator for segments marked `uncontracted` (UEB only — the formatter
    // falls back to bracketing the contracted text when this is absent).
    const translateG1 = /en-ueb/.test(table) ? (s, tf) => makeTranslators(louis, UEB_TABLES.g1).translate(s, tf) : undefined;
    // In contracted UEB a sub/superscript run longer than one item puts its word in grade 1 (text-style.mjs).
    const translate = styledTranslate((s, tf) => tr.translate(s, tf), settings.quoteStyle, /en-ueb-g2/.test(table) ? translateG1 : null);
    // Mirrors `translate` for the cell trace: the same quote exchange and whitespace/invisible-character
    // clean-up, with inputPos mapped back to the source text (A71).
    // ... and with the grade-1 translator, as `translate` has it, so a sub/superscript run of more than one item is traced too
    // (feedback 30 Sep item 7: those blocks fell back and showed "Editor link degraded" as a transcription warning).
    const translatePos = styledTranslatePos((s, tf) => tr.translatePos(s, tf || null), settings.quoteStyle, /en-ueb-g2/.test(table) ? translateG1 : null);
      // (P-K, Paul 4 Nov 2026: the embosser model no longer sets the page size; sanitizeSettings keeps Cells and Lines, a device's own for Monarch / DotPad)
      const defaultWidth = 38;
      const defaultDepth = 25;
      return {
        translateG1,
        mode: settings.mode,
        standard: settings.mode,
        width: Math.max(10, (settings.cells | 0) || defaultWidth),
        depth: Math.max(10, (settings.lines | 0) || defaultDepth),
        suppressHeader: settings.pageHeaders === false,
        paragraphStyle: settings.paragraphStyle || 'indented',
        tableFormat: settings.tableFormat || 'auto',
        interpoint: settings.embosserDuplex !== 'single',   // K15: a facing-pages table starts on an even (left-hand) page in interpoint
        listStyle: settings.listStyle, toc: settings.toc, translate, translatePos,
        titleInBraille: titleFieldShown(),   // F9 E2a (Paul, 9 Oct 2026): with the Title field hidden, no title is added to the braille (page 1, running heads); the field shown = as before
        quoteStyle: settings.quoteStyle,   // UK-3: so suggestTranscriberNotes(buildModel().blocks, currentFormatOpts()) can offer the RUEB 7.6.4 note
        mathToBrf: maths.isMathsReady() ? (seg) => maths.mathToBrf(seg, effectiveMathCode(settings)) : null,
        // What the eBraille export declares (S3b #17, #18): the braille system and language of the table this braille is made with, and the maths code.
        brailleSystem: registryName(settingsForTable(table)), brailleCode: settingsForTable(table).brailleCode, codeLanguage: codeLanguage(settingsForTable(table)), mathCode: effectiveMathCode(settings),
        blockCache: blockTranslationCache,
        acronyms: /en-ueb-g2/.test(table) ? settings.acronyms : undefined,   // X8: the acronym list (Settings > Emboss on this computer), brailled uncontracted; UEB grade 2 only, as the G1 mark
        graphicPages: graphicPagesMode(settings),   // R23: for swell paper and (stage 2) ViewPlus, APH and Index each graphic leaves a numbered blank braille page in the BRF (BANA Tactile Graphics 5.12.1); the sheet is printed from Export
      };
  }
  // Renders are async and may overlap (a keystroke lands while a large document is still
  // formatting). Each call takes a generation number; after every await a call that is no
  // longer the newest bails out, so lastModel/lastBrf/lastKeys and the braille pane always
  // reflect the most recent editor state and never a stale, slower render that finished last.
  // Optional timing marks (feedback item 11, measuring Chrome against Safari's engine): recorded only while a test has set
  // window.__embossPerf to an array; each mark is [label, performance.now()].
  const perfMark = (label) => { if (Array.isArray(window.__embossPerf)) window.__embossPerf.push([label, performance.now()]); };
  // One paragraph Emboss cannot braille must not take the whole braille pane with it (A89 step 3; Paul, 2 Oct: "it is vital that
  // Emboss is robust"). If brailling the document throws, each block is brailled on its own to find the ones that fail; those are
  // replaced in the braille by a marker ("[Emboss could not braille this paragraph]"), the rest is brailled as usual, the status
  // says so, and the error goes into Report a problem's log. If no single block fails on its own, the error stands as before.
  // window.__embossTestBreakBlock (tests only: a function of a block) makes chosen blocks fail.
  async function formatForRender(model, fo) {
    const attempt = async (m, opts) => {
      const slow = Number(window.__embossTestFormatDelay) || 0;   // tests only (S2a #2): makes the formatting take this many ms
      if (slow > 0) await new Promise((r) => setTimeout(r, slow));
      const breaker = window.__embossTestBreakBlock;
      if (typeof breaker === 'function' && (m.blocks || []).some((b) => breaker(b))) throw new Error('test: a block that cannot be brailled');
      // a block inside a list item, shown here as a block of its own: nested as the list nests it in the saved and exported document
      if ((m.blocks || []).some((b) => b && b._itemListLevel != null)) m = { ...m, blocks: m.blocks.map((b) => (b && b._itemListLevel != null ? withListNestLevel(b, b._itemListLevel, opts) : b)) };
      return formatDocumentAsync(m, opts);
    };
    try {
      return { brf: await attempt(model, fo), failed: [] };
    } catch (e) {
      recordProblem('render', `Brailling the document failed: ${e?.message || e}`, { stack: e?.stack || '' });
      const blocks = model.blocks || [];
      const failed = [];
      for (let i = 0; i < blocks.length; i++) {
        try { await attempt({ ...model, blocks: [blocks[i]], keys: [model.keys?.[i]] }, { ...fo, trace: {}, warnings: undefined }); }
        catch (e2) { failed.push(i); recordProblem('render', `Block ${i} (${blocks[i]?.type || 'para'}) could not be brailled: ${e2?.message || e2}`, { stack: e2?.stack || '' }); }
      }
      if (!failed.length || failed.length === blocks.length) throw e;
      const marker = `[${tOr('app.render.block_failed', 'Emboss could not braille this paragraph')}]`;
      model.blocks = blocks.map((b, i) => (failed.includes(i) ? { type: 'para', text: marker } : b));
      for (const k of Object.keys(fo.trace || {})) delete fo.trace[k];
      delete fo.warnings;
      return { brf: await attempt(model, fo), failed };
    }
  }
  let engineLoading = false;   // true from start-up until the braille engine is up: the loading message in the braille pane stays until the first real render (F9 item I)
  // F9 item A: a render is waiting for its 200 ms timer or running (several seconds on a 1,200-page book). Anything that jumps to a
  // place in the braille (the "words to check" badge) waits for it: the render's own clean-up clears word highlights, and its
  // proofreading pass replaces the list of words.
  let renderActive = 0;
  const renderPending = () => renderActive > 0 || !!timer;
  window.renderIsIdle = () => !renderPending();   // tests (timing checks)
  async function renderSettled(maxMs = 120000) {
    const t0 = performance.now();
    while (renderPending() && performance.now() - t0 < maxMs) await new Promise((r) => setTimeout(r, 40));
  }
  // S2a #2/#3: the current document's braille, or null (see the comment at outputGen). Synchronous, so a download or an emboss
  // of braille that is already current stays inside the click that asked for it (browsers allow a download, and a serial-port
  // request, only soon after a click).
  function currentOutput() {
    if (engineLoading || timer || renderFailure || outputGen === 0 || outputGen !== renderGen || renderedSettingsState !== settingsState()) return null;
    return { brf: lastBrf, model: lastModel, opts: lastFormatOpts };
  }
  // Waits (at most two minutes) for the braille of the current document: puts any picture description being typed into the
  // document, runs the render now instead of after the 200 ms wait, and waits for it. A render that fails, or a failure left by an
  // earlier one that a fresh try does not mend, gives { failed: message }. Shows "Preparing braille…" if the wait is noticeable.
  async function waitForCurrentOutput() {
    const prepMsg = tOr('ui.export_preparing', 'Preparing braille…');
    const prepTimer = setTimeout(() => { setStatus(prepMsg); announce(prepMsg); }, 400);
    const t0 = performance.now();
    let kicked = false, retried = false, kicks = 0;
    try {
      while (performance.now() - t0 < 120000) {
        commitPendingCardDrafts();
        const out = currentOutput();
        if (out) return { out };
        const idle = renderActive === 0 && !timer;
        if (renderFailure && renderFailure.gen === renderGen && idle && renderedSettingsState === settingsState()) {
          if (kicked || retried) return { failed: renderFailure.message };   // our own render failed, or the retry did
          retried = true; render();                                           // a failure left from before: try once more, the cause may have gone
        } else if (!engineLoading && (timer || renderedSettingsState !== settingsState() || (renderActive === 0 && outputGen !== renderGen))) {
          if (++kicks > 12) break;
          kicked = true; render();
        }
        await new Promise((r) => setTimeout(r, 25));
      }
      return { timedOut: true };
    } finally {
      clearTimeout(prepTimer);
      if (getCurrentStatusText() === prepMsg) setStatus('');
    }
  }
  function refuseOutput(action, res) {
    // four whole sentences (a translator sees each one entire): what was refused x why (the braille could not be made / is still being made)
    const failed = res && res.failed != null;
    const msg = t(`ui.refuse_${action === 'emboss' ? 'emboss' : 'download'}_${failed ? 'failed' : 'waiting'}`);
    setStatus(msg); announce(msg);
  }
  // The settings a render depends on, as one string: what the last render used, and what Settings holds now (F9 item D2, see the Settings dialog's close handler).
  const settingsState = () => JSON.stringify([settings, transcriberTools, titleFieldShown()]);
  // S2a #2/#3 (audit 15 Oct 2026): the braille in lastBrf / lastModel / lastFormatOpts belongs to ONE render. A download or an
  // emboss must use the braille of the document and settings as they are NOW, so it may use that output only if
  //   - the render that made it is the newest one asked for (outputGen === renderGen: nothing has asked for another since),
  //   - no render is waiting for its 200 ms timer, and the settings are the ones that render used, and
  //   - the newest render did not fail (renderFailure: a render that failed as a whole leaves the previous document's braille
  //     in lastBrf - the pane shows the error, but nothing may be downloaded or embossed from that old output).
  // Otherwise waitForCurrentOutput() flushes the timer / starts the render and waits for it, and refuses if it fails.
  // (A paragraph that fails ALONE is marked in the braille and the render succeeds, A89 - that output stays usable.)
  let outputGen = 0;          // the render (renderGen) whose output lastBrf / lastModel / lastFormatOpts hold; 0 = none yet
  let renderFailure = null;   // { gen, message } while the newest render failed as a whole
  let renderedSettingsState = null;
  let renderGen = 0;
  async function render() {
    if (engineLoading) return;   // not yet: the engine is still loading (F9 item I)
    perfMark('render:start');
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    refreshLibraryCardsIfTargetChanged();   // R27: a library graphic's card follows the document's "Made for" answer
    const gen = ++renderGen;
    renderedSettingsState = settingsState();
    renderActive++;
    let committed = false;   // lastBrf / lastModel / lastFormatOpts now hold THIS render's output
    try {
      const model = editor.getEditorState().read(buildModel);
      perfMark('render:buildModel');
      syncDocTitleField(model);
      syncSymPages(model);
      syncTitlePages(model);   // K29 Stage 1c: TP-6 "fields stay live" — see that function's own comment
      const table = activeTable;
      const o = currentFormatOpts();
      const trace = {};
      const fo = { ...o, trace };
      perfMark('render:before-format');
      const { brf, failed: failedBlocks } = await formatForRender(model, fo);
      perfMark('render:formatDocument');
      if (gen !== renderGen) return;                  // superseded by a newer render
      if (getTitleHintPending()) {
        setTitleHintPending(false);
        if (settings?.mode === 'ukaaf' && brf.split('\f').length < 2) {
          const hint = tOr('app.editor.doc_title_hint_ukaaf', 'The title will appear in the running head from braille page 2.');
          setStatus(hint); announce(hint);
        }
      }
      if (failedBlocks.length) {
        const msg = failedBlocks.length === 1 ? tOr('app.render.blocks_failed_one', 'Emboss could not braille 1 paragraph; it is marked in the braille.')
          : tOr('app.render.blocks_failed', 'Emboss could not braille {count} paragraphs; each is marked in the braille.').replace('{count}', failedBlocks.length);
        setStatus(msg); announce(msg);
      }
      refreshAllTableBadges();          // G15: covers a settings change (width/mode) too, not just a table edit
      // R33 step 5b: one call sets the five together (the model is for the volume-aware download; warnings is opts.warnings from this
      // format, the transcription-warnings channel of Fable review #5).
      setRenderOutput({ brf, model, formatOpts: o, trace, warnings: Array.isArray(fo.warnings) ? fo.warnings : [] });
      outputGen = gen; renderFailure = null; committed = true;   // S2a #2/#3: the output is this render's, and it did not fail
      setLastKeys(model.keys);
      updateWarningsUI();
      updateSymbolNotice(model, fo);
      window.lastModel = lastModel;
      window.lastFormatOpts = lastFormatOpts;
      window.lastTrace = lastTrace;
      window.lastBrf = lastBrf;
      window.lastWarnings = lastWarnings;
      window.cellText = getCellText();
      const getPrintTextForBlock = (b) => {
        if (!b) return '';
        if (typeof b.text === 'string' && b.text) return b.text;
        if (Array.isArray(b.segments)) return b.segments.map((s) => (s.text != null ? s.text : (s.latex != null ? s.latex : ''))).join('');
        if (typeof b.latex === 'string') return b.latex;
        return '';
      };
      const allBrfLines = [];
      const pageLineStarts = [];                     // index into allBrfLines where each braille page begins
      (brf.split('\f')).forEach((page) => {
        const lines = page.split(/\r\n|\n/);
        if (lines.length && lines[lines.length - 1] === '') lines.pop();
        pageLineStarts.push(allBrfLines.length);
        allBrfLines.push(...lines);
      });
      setPageLineStarts(pageLineStarts);
      const rowPrintText = new Array(allBrfLines.length).fill('');
      let prevBi = -1;
      let listItemIdx = 0;
      let assignedBlockBi = -1;
      for (let i = 0; i < allBrfLines.length; i++) {
        const bi = trace.rows ? trace.rows[i] : null;
        const rawLine = allBrfLines[i] || '';
        if (bi == null || bi < 0 || !model.blocks || !model.blocks[bi]) {
          prevBi = -1;
          listItemIdx = 0;
          assignedBlockBi = -1;
          continue;
        }
        const b = model.blocks[bi];
        if (b.type === 'list' && Array.isArray(b.items)) {
          if (bi !== prevBi) { listItemIdx = 0; } else if (rawLine.trim()) { listItemIdx++; }
          prevBi = bi;
          if (!rawLine.trim()) continue;
          const rCells = trace.rowCells ? trace.rowCells[i] : null;
          let itemIndex = listItemIdx;
          // Units count an item's further paragraphs (item.blocks) as list lines of their own (document.mjs traceItemBlocks).
          const unitLines = b.items.some((it) => it && Array.isArray(it.blocks))
            ? b.items.flatMap((it) => [it, ...(it && Array.isArray(it.blocks) ? it.blocks.filter((x) => x && (x.type === 'para' || x.type == null) && !x.style) : [])])
            : b.items;
          if (rCells && rCells[0] && typeof rCells[0].u === 'number' && rCells[0].u < unitLines.length) {
            itemIndex = rCells[0].u;
          }
          const item = unitLines[itemIndex];
          if (item) {
            let text = '';
            if (typeof item === 'string') text = item;
            else if (item.text) text = item.text;
            else if (Array.isArray(item.segments)) text = item.segments.map((s) => (s.text != null ? s.text : (s.latex != null ? s.latex : ''))).join('');
            const marker = item.marker ? `${item.marker} ` : '• ';
            rowPrintText[i] = marker + text;
          }
        } else {
          if (bi !== prevBi) {
            assignedBlockBi = -1;
            prevBi = bi;
          }
          if (rawLine.trim() && assignedBlockBi !== bi) {
            rowPrintText[i] = getPrintTextForBlock(b);
            assignedBlockBi = bi;
          }
          listItemIdx = 0;
        }
      }
      const prevBrailleScroll = brailleEl.scrollTop;
      perfMark('render:rowPrintText');
      renderBraille(brailleEl, brf, {
        rows: trace.rows, rowCells: trace.rowCells, cells: (settings.cells | 0) || 38,
        cellW: isManualZoom ? brailleCellW : undefined,   // Ctrl/⌘+Shift+= / − zoom; auto-fit otherwise
        textMode: false, asciiBraille: settings.asciiBraille,
        volumePages: Number(settings.volumePages) || 0,
        // X6 (Paul, 5 Dec 2026): the braille pane's "Print above each line" tick box (settings.interline; on screen only, never in the braille)
        interline: !!settings.interline, rowPrintText: settings.interline ? interlineRowTexts(trace, flatCellTexts(model), allBrfLines.length) : rowPrintText, blocks: model.blocks,
        graphicsTarget: graphicsTargetOf(settings),   // R1/R2: the one graphics target of this document (Monarch, Dot Pad, swell, a model, or null = text-only paper: a note)
        hardwarePreview: graphicsOn(settings),   // the tactile-graphic device preview: behind the graphics switch (feedback item 8; Paul, 11 Nov 2026, R20), whether or not Transcriber tools are on
      });
      if (!getReader() || !getReader().speaking) {
        brailleEl.scrollTop = prevBrailleScroll;
      }
      // A re-render mid-read (braille resize, settings, TOC toggle) rebuilds the braille
      // DOM and drops the karaoke classes. Keep playback going and re-tint the line being
      // read; the per-word dots re-apply on the next speech boundary.
      if (getReader() && getReader().speaking) {
        if (brailleEl._virtualBraille?.isVirtualized()) {
          brailleEl._virtualBraille.setReadingBlock(getReadingBlock());
        } else {
          brailleEl.querySelectorAll(`.brl-row[data-block="${getReadingBlock()}"]`).forEach((r) => r.classList.add('brl-reading'));
        }
      }
      perfMark('render:renderBraille');
      tagPrintBlocks(model.keys);                     // label print blocks so click-to-link can find them
      perfMark('render:tagPrintBlocks');
      linkCursor();                                   // re-apply the print↔braille highlight after the re-render
      annotateRows(model);                            // hover a braille line → see its source text
      perfMark('render:annotateRows');
      buildCellText(model);                           // per (block,unit) flat text for word lookup + rule info
      perfMark('render:buildCellText');
      syncCaretWithBraille();                         // re-apply word/math highlights on freshly rendered DOM
      runProofread(model, table);                     // round-trip check → badge + flag lines to review
      const pages = brf ? brf.split('\f').length : 0;
      updateCaretLocation();
      perfMark('render:caret+proofread-start');
      const graphicMap = new Map();
      if (model.blocks && trace.rows) {
        for (let bi = 0; bi < model.blocks.length; bi++) {
          const b = model.blocks[bi];
          if (b && (b.type === 'graphic' || b.type === 'tactile') && b.svg) {
            const lineIdx = trace.rows.findIndex(rBi => rBi === bi);
            const startLine = lineIdx >= 0 ? lineIdx : 0;
            const matrix = await rasterizeSvgToDotPadCells(b.svg);
            const monarchMatrix = await rasterizeSvgToMonarchCells(b.svg);
            if (gen !== renderGen) return;            // superseded while rasterising
            const m = String(b.svg).match(/data-braille-line=["']([^"']+)["']/);
            const title = (m && m[1]) || (b.title || b.alt || 'Graphic');
            const uebTitle = (m && m[1]) ? m[1] : (defaultBrailleTranslator ? defaultBrailleTranslator(title).slice(0, 20).padEnd(20, '⠀') : title.slice(0, 20));
            graphicMap.set(startLine, { matrix, monarchMatrix, title: uebTitle });
          }
        }
      }
      if (gen !== renderGen) return;                  // superseded before the device push
      await tactileDisplay.updateBraille(allBrfLines, null, graphicMap);
      perfMark('render:tactileDisplay');
      if (gen !== renderGen) return;
      if (getCurrentBrailleTab() === 'monarch' && typeof drawMonarchEmulator === 'function') {
        drawMonarchEmulator(tactileDisplay.getMonarchActiveFrame());
      } else if (getCurrentBrailleTab() === 'dotpad' && typeof drawDotPadEmulator === 'function') {
        drawDotPadEmulator(tactileDisplay.getDotPadActiveFrame());
      }
    } catch (e) {
      console.error(e);
      if (gen !== renderGen) return;                  // a newer render owns the pane now
      const msg = String((e && e.message) || e);       // tolerate a non-Error throw (no .message)
      if (!committed) renderFailure = { gen, message: msg };   // S2a #3: lastBrf is still the previous document's: not downloadable or embossable
      brailleEl.textContent = `${t('app.render.failed')}\n\n${msg}\n\n${t('app.render.failed_hint')}`;
      setStatus(t('app.render.error_status', { message: msg }));
    } finally {
      renderActive--;
    }
  }
  const scheduleRender = () => { clearTimeout(timer); timer = setTimeout(render, 200); };

  return {
    render, scheduleRender, renderPending, renderSettled, currentOutput, waitForCurrentOutput, refuseOutput, settingsState,
    currentFormatOpts, activateTable, clearTranslationCache, relaxedProfileNow, getEffectiveCellW, proofreadCache,
    getActiveTable: () => activeTable, getBrailleCellW: () => brailleCellW, setBrailleCellW: (v) => { brailleCellW = v; },
    getIsManualZoom: () => isManualZoom, setIsManualZoom: (v) => { isManualZoom = v; }, setEngineLoading: (v) => { engineLoading = v; },
    getRenderFailure: () => renderFailure, getRenderedSettingsState: () => renderedSettingsState,
    renderTimerPending: () => !!timer,
    clearRenderTimer: () => clearTimeout(timer),   // clears the timer without forgetting it, as the old clearTimeout(timer) did (the import-then-render path)
    // the window-resize listener (editor.mjs): a render 100 ms after the last resize, replacing a render still waiting
    renderSoon: (ms) => { if (timer) clearTimeout(timer); timer = setTimeout(() => render(), ms); },
  };
}
