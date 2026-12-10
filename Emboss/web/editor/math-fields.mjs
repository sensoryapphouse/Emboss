// ---- Equation fields: built a few at a time (R16a), equations as still pictures (R16b, R16c), and the MathLive field builder ----
// Moved out of editor.mjs unchanged apart from indentation and the changes named below (R33 step 23, docs/editor-split-plan.md section 27; Paul's decision D-R7, 29 Nov 2026).
// What moved: the whole of editor.mjs's "R16a ... equation fields are built a few at a time" region (MATH_DEFER_MIN, the chunk constants, pendingMath, the picture switch
// autoMathPics / mathPics, wokenMath, the Temml markup cache, the placeholder / picture builder registerPendingMath, the pump, the IntersectionObserver, the caret-near build,
// the revert of a woken picture, and the document `selectionchange` listener that drives them), and `makeMathBuild`, the MathLive <math-field> builder (field, Plot button,
// maths-keyboard button, move-out, Escape) that the equation branch of editor.registerDecoratorListener used to define inline. The listener stays in editor.mjs.
// What editor.mjs hands in (createMathFields({...})):
//   editor, editorEl                               the Lexical editor and its text field (both made before this is called)
//   handleMathFieldSelect, leaveMathHighlight, syncCaretWithBraille, getEqCtrl, openGraphDialog     consts made later in the file: wrappers (only called from events and timers)
//   moveCaretVertically, watchMathKeyboard, syncMathKeyboardButtons     hoisted function declarations in editor.mjs, handed in directly
// Imported here instead of handed in: settings (editor-state.mjs, a live binding), tOr (labels.mjs), $isMathNode (editor-nodes.mjs), $getNodeByKey, graphicsOn, isPlottableEquation, t, iconEl.
// What it returns: mathFieldIn, mathTargetFor, buildMathIn (the lookups the toolbars, the word linking, the read-aloud and the caret code call), startMathBatch, registerPendingMath and
// makeMathBuilder (the equation branch of the decorator listener). Every `let` and Map of the region (autoMathPics, pendingMath, wokenMath, visibleMath, ...) lives here only:
// editor.mjs never read or wrote any of them except as follows.
// Changed beyond indentation:
//   - the R16c batch counting at the top of the decorator listener (newMath, deferMath, and the total / fresh count that sets autoMathPics) is the function startMathBatch(decorators),
//     which returns deferMath; its lines are unchanged. editor.mjs no longer needs MATH_DEFER_MIN or autoMathPics.
//   - `makeMathBuild`, which closed over the listener's `el` and `key`, is makeMathBuilder(el, key), which returns that same `(val) => () => {...}` function; the listener stores it as
//     el.__mathMake and calls it with the latex (`makeMathBuild(val)` there).
//   - `export` and `return` are new; the handed-in wrappers are called exactly as the functions were.

import { $getNodeByKey } from '/web/editor/vendor-lexical.mjs';
import { settings } from '/web/editor/editor-state.mjs';
import { tOr } from '/web/editor/labels.mjs';
import { $isMathNode } from '/web/editor/editor-nodes.mjs';
import { graphicsOn } from '/web/settings.mjs';
import { isPlottableEquation } from '/format/math-plotter.mjs';
import { t } from '/web/i18n.mjs';
import { iconEl } from '/web/icons.mjs';
import { mathCatSpeech, cachedMathCatSpeech, pageSpeechLanguage, mathCatReady, mathCatReadyNow } from '/web/editor/math-speech.mjs';   // F12-5: equation speech through MathCAT

export function createMathFields({ editor, editorEl, handleMathFieldSelect, leaveMathHighlight, syncCaretWithBraille, getEqCtrl, openGraphDialog,
  moveCaretVertically, watchMathKeyboard, syncMathKeyboardButtons }) {
  // ---- R16a (Paul, 13 Nov 2026): equation fields are built a few at a time, not all in one pass ----
  // A <math-field> costs 23 ms (Chrome) to 80 ms (Firefox) to connect; the maths textbook has 825, which used to be built in one
  // stretch of 14 to 48 s in which the page could not answer (Emboss/docs/maths-heavy-performance.md). A document that brings
  // more than MATH_DEFER_MIN equations at once (opening a book) now shows each as a readable placeholder (its LaTeX, in a
  // `.math-pending` span inside the usual `.math-embed`) and builds the fields in chunks, those on or near the screen first, then on
  // from there in document order. A smaller batch (typing, inserting, pasting a few) is built at once, as before. A placeholder that
  // is clicked, focused, reached by the caret or arrow keys, or looked up by the code below (mathFieldIn / buildMathIn) is built at
  // once, so everything that looks for a `math-field` sees it. Once built, an equation is exactly what it always was.
  const MATH_DEFER_MIN = 30;        // a batch of at most this many equations is built at once
  const MATH_CHUNK = 25;            // equations built per animation frame, at most...
  const MATH_CHUNK_MS = 14;         // ...or until this many milliseconds are used (the first one is always built). Tried 400 and 800: WebKit then finishes sooner (52-59 s against 116 s) but keys wait 1.6-2 s, and in Chrome the page stopped answering for 6-8 s at a time; 14 keeps every stretch under about 1 s (WebKit's total is the price: its page layout costs about 0.5 s per frame with 800 live fields)
  const pendingMath = new Map();    // .math-embed element -> function that builds its field
  // ---- R16b (Paul, 13 Nov 2026): equations as still pictures, behind the setting `mathsAsPictures` (off unless a ?mathpics=1 link turned it on) ----
  // With the switch on an equation is drawn as browser MathML (Temml, already shipped) in a `.math-pic` inside the usual `.math-embed`, and its live MathLive field is
  // made only when needed: a click or a key (Enter, arrows, typing) on the picture, the arrow keys / caret reaching its paragraph or the next or previous one, read-aloud,
  // a new equation. These are the paths R16a already had for placeholders (mathFieldIn / buildMathIn); the pump that built every field in the background does not run.
  // A field made this way becomes a picture again once the caret is more than one paragraph away (revertFarMath), after its latex was saved to the document (each
  // keystroke does that already). Nothing else changes: the braille, saving, undo and copy all work from the document's nodes, not from these elements.
  // R16c (Paul, 13 Nov 2026): pictures are the default for a document that OPENS with many equations. The setting is true (?mathpics=1: every document), 'off' (?mathpics=0: never, the R16a chunked live
  // fields) or automatic (anything else): then a load decides for itself - a batch in which every equation is new and there are more than MATH_DEFER_MIN of them (a book opened) turns `autoMathPics` on,
  // and a batch in which every equation is new and there are no more than that (a small document opened, even after a big one) turns it off. A few equations typed, inserted or pasted into a document
  // already open (some equations there are not new) never change it, so they stay live fields in a small document, and are pictures (woken at once as ever) in a big one.
  let autoMathPics = false;
  const mathPics = () => settings.mathsAsPictures === true || (settings.mathsAsPictures !== 'off' && autoMathPics);
  const wokenMath = new Set();      // pictures turned live
  let mathSpeechWatched = false;
  const mathMlCache = new Map();
  // the words a screen reader says for a picture: MathCAT's speech for the equation (F12-5, Paul, 10 Dec 2026: the engine that brailles it, in the interface language, English where MathCAT has
  // no rules for that language; ~2 ms an equation, cached per LaTeX and language), else MathLive's speech (0.03 ms), else the LaTeX itself. A picture is named at once with the cheap words
  // (or MathCAT's, if cached) and then, a few at a time off the main stretch (a book has 800+ equations), with MathCAT's, so opening a book never waits for 800 speeches.
  function mathSpokenName(latex) {
    const cached = cachedMathCatSpeech(latex, pageSpeechLanguage());     // never speaks here: only a speech already made
    if (cached) return cached;
    try {
      const sp = globalThis.MathLive?.convertLatexToSpeakableText?.(latex);
      if (sp && String(sp).trim()) return String(sp).replace(/'([A-Za-z])'/g, '$1').replace(/\s+/g, ' ').trim();
    } catch { /* fall back to the LaTeX */ }
    return latex;
  }
  const mathNameQueue = new Set();          // pictures still waiting for MathCAT's words
  let mathNamePump = 0, mathNameReadyWatched = false;
  function pumpMathNames() {
    mathNamePump = 0;
    const lang = pageSpeechLanguage(), t0 = performance.now();
    for (const p of mathNameQueue) {
      mathNameQueue.delete(p);
      const l = p.__nameLatex;
      if (!l || !p.isConnected || p.parentElement?.getAttribute('data-latex') !== l) continue;       // the picture was replaced or became a live field
      const said = mathCatSpeech(l, lang);
      if (said) p.setAttribute('aria-label', `${tOr('app.editor.equation_aria', 'Equation')}: ${said}`);
      if (performance.now() - t0 > 8) break;
    }
    if (mathNameQueue.size) mathNamePump = setTimeout(pumpMathNames, 0);
  }
  function queueMathCatName(ph, latex) {
    if (!latex) return;
    ph.__nameLatex = latex;
    mathNameQueue.add(ph);
    if (mathNamePump) return;
    const start = () => { if (!mathNamePump) mathNamePump = setTimeout(pumpMathNames, 0); };
    if (mathCatReadyNow()) start();                                                      // MathCAT is loaded
    else if (!mathNameReadyWatched) { mathNameReadyWatched = true; mathCatReady().then(() => { mathNameReadyWatched = false; start(); }).catch(() => { mathNameReadyWatched = false; }); }
  }
  function mathPicMarkup(latex) {
    if (!latex || typeof globalThis.temml === 'undefined') return null;
    if (mathMlCache.has(latex)) return mathMlCache.get(latex);
    let out = null;
    try { const r = globalThis.temml.renderToString(latex, { displayMode: false }); out = r && !r.includes('temml-error') ? r : null; } catch { out = null; }
    if (mathMlCache.size > 5000) mathMlCache.clear();
    mathMlCache.set(latex, out);
    return out;
  }
  const visibleMath = new Set();    // pending equations near the visible area (IntersectionObserver)
  let mathPumpQueued = false, lastBuiltMath = null, mathObserver = null;
  function buildMathEl(el) {
    const build = pendingMath.get(el);
    if (!build) return;
    pendingMath.delete(el);
    visibleMath.delete(el);
    try { mathObserver?.unobserve(el); } catch { /* not observed */ }
    lastBuiltMath = el;
    build();
    if (mathPics() && el.querySelector('math-field')) wokenMath.add(el);   // R16b: a picture made live; it goes back to a picture when the caret has left (below)
  }
  // the field of an equation (.math-embed), building it first if it is still a placeholder
  function mathFieldIn(root) {
    if (!root) return null;
    if (root.tagName === 'MATH-FIELD') return root;
    if (pendingMath.size) { if (pendingMath.has(root)) buildMathEl(root); else buildMathIn(root); }
    return root.querySelector('math-field');
  }
  // R16b: for the explanation bar and the highlight, an equation that is a picture stands for itself (the keyboard on a picture does not make its field); otherwise as mathFieldIn
  function mathTargetFor(embed) {
    if (!embed) return null;
    if (mathPics() && pendingMath.has(embed)) return embed;
    return mathFieldIn(embed);
  }
  // build every pending equation inside `root` (an element), now
  function buildMathIn(root) {
    if (!root || !pendingMath.size || !root.querySelectorAll) return;
    if (pendingMath.has(root)) buildMathEl(root);
    for (const e of root.querySelectorAll('.math-embed')) if (pendingMath.has(e)) buildMathEl(e);
  }
  function nextPendingMath() {
    for (const e of visibleMath) if (pendingMath.has(e)) return e;   // on or near the screen first (in the order they came into view)
    let first = null;
    for (const e of pendingMath.keys()) {
      if (!first) first = e;
      if (!lastBuiltMath || !lastBuiltMath.isConnected || (lastBuiltMath.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)) return e;   // on from the last one built
    }
    return first;
  }
  function pumpMath() {
    mathPumpQueued = false;
    const t0 = performance.now();
    for (let n = 0; n < MATH_CHUNK && pendingMath.size; n++) {
      if (n > 0 && performance.now() - t0 > MATH_CHUNK_MS) break;
      const e = nextPendingMath();
      if (!e) break;
      if (!e.isConnected) { pendingMath.delete(e); visibleMath.delete(e); continue; }   // its paragraph was removed meanwhile
      buildMathEl(e);
    }
    if (pendingMath.size) queueMathPump();
  }
  function queueMathPump() {
    if (mathPumpQueued || mathPics()) return;   // R16b: pictures are not built in the background
    mathPumpQueued = true;
    if (document.hidden) setTimeout(pumpMath, 50); else requestAnimationFrame(pumpMath);   // a hidden tab gets no animation frames
  }
  // the caret is in (or beside) a paragraph with placeholders: its equations, and those of the paragraph before and after, are built
  // at once, so the keyboard never meets a placeholder (arrow keys past equations, Enter, typing next to one)
  // the paragraph the caret is in and the ones before and after (null: the caret is not in the text)
  function caretMathBlocks() {
    const sel = window.getSelection();
    if (!sel || !sel.anchorNode || !editorEl.contains(sel.anchorNode)) return null;
    let n = sel.anchorNode, blocks = [];
    if (n === editorEl) {
      const kids = editorEl.children, i = Math.min(sel.anchorOffset, kids.length - 1);
      blocks = [kids[i - 1], kids[i], kids[i + 1]];
    } else {
      const el = n.nodeType === 1 ? n : n.parentElement;
      const unit = el && el.closest('#editor > *');
      if (unit) blocks = [unit.previousElementSibling, unit, unit.nextElementSibling];
    }
    return blocks;
  }
  function buildMathNearCaret() {
    if (!pendingMath.size) return;
    const blocks = caretMathBlocks();
    if (!blocks) return;
    for (const b of blocks) if (b) buildMathIn(b);
  }
  // R16b: a live field made from a picture goes back to a picture once the caret is out of its paragraph and the two beside it, and nothing holds the field (focus, read-aloud)
  let mathRevertTimer = 0;
  function scheduleMathRevert() {
    if (mathRevertTimer) return;
    mathRevertTimer = setTimeout(() => { mathRevertTimer = 0; revertFarMath(); }, 700);
  }
  function revertFarMath() {
    if (!wokenMath.size || !mathPics()) return;
    const blocks = caretMathBlocks();
    if (!blocks) return;                                          // the caret is elsewhere (a dialog, the toolbar): leave everything as it is
    const active = document.activeElement;
    for (const el of [...wokenMath]) {
      if (!el.isConnected) { wokenMath.delete(el); continue; }
      const mf = el.querySelector('math-field');
      if (!mf) { wokenMath.delete(el); continue; }
      if (blocks.some((b) => b && b.contains(el))) continue;
      if (active && (active === mf || mf.contains(active) || el.contains(active))) continue;
      if (el.classList.contains('math-speaking') || (getEqCtrl() && getEqCtrl().embed === el)) continue;
      if (window.mathVirtualKeyboard?.visible && mf.matches(':focus-within')) continue;
      revertMathToPicture(el);
    }
  }
  function revertMathToPicture(el) {
    const make = el.__mathMake, key = el.__mathKey;
    wokenMath.delete(el);
    if (!make || key == null) return;
    let latex = null;
    editor.getEditorState().read(() => { const n = $getNodeByKey(key); if ($isMathNode(n)) latex = n.getLatex(); });
    if (latex == null) return;
    el.style.display = ''; el.style.alignItems = ''; el.style.gap = '';
    el.classList.remove('math-hl');
    registerPendingMath(el, make(latex), latex, true);
  }
  document.addEventListener('selectionchange', () => { buildMathNearCaret(); if (wokenMath.size) scheduleMathRevert(); });
  function registerPendingMath(el, build, val, defer) {
    const pics = mathPics();
    pendingMath.set(el, build);
    if (!defer && !pics) { buildMathEl(el); return; }
    const cls = pics ? 'math-pic' : 'math-pending';
    let ph = el.querySelector(':scope > .' + cls);
    if (!ph) {
      ph = document.createElement('span');
      ph.className = cls;
      ph.setAttribute('role', 'img');
      ph.tabIndex = 0;
      el.replaceChildren(ph);
      // pointer / key on a placeholder: the field is built now and takes the click or the key
      // R16b: a picture is not woken by the focus alone (Tab reaches it and a screen reader reads its name); Enter, Space, the arrow keys, typing and clicks wake it
      const wake = (e) => {
        if (!pendingMath.has(el)) return;
        if (e.type === 'keydown' && (e.key === 'Tab' || e.key === 'Shift' || e.key === 'Escape' || e.altKey || e.ctrlKey || e.metaKey || /^F\d+$/.test(e.key))) return;
        const mf = mathFieldIn(el);
        if (e.type !== 'focus') { e.stopPropagation(); }
        if (pics && e.type === 'keydown') e.preventDefault();   // R16b: the key was this picture's, not the new field's (Enter would otherwise go on to MathLive)
        if (mf) {
          try { mf.focus(); } catch { /* not ready */ }
          if (pics && e.type === 'keydown' && e.key.length === 1 && e.key !== ' ') { try { mf.insert(e.key); } catch { /* not ready */ } }   // typing at a picture: the letter goes into the field
          handleMathFieldSelect(mf);
          // a field only just connected may not take the focus in the same task: ask again, a few frames at most, and only while nothing else has it
          let tries = 0;
          const again = () => { if (mf.isConnected && (!document.activeElement || document.activeElement === document.body || (pics && document.activeElement === editorEl)) && ++tries < 20) {   // only while the focus is nowhere (the placeholder it was on is gone); R16b: or the page's rescue of a lost focus (after Enter) has put it back on the text
             try { mf.focus(); } catch { /* ignore */ } requestAnimationFrame(again); } };
          requestAnimationFrame(again);
        }
      };
      for (const type of (pics ? ['pointerdown', 'click', 'keydown'] : ['pointerdown', 'click', 'focus', 'keydown'])) el.addEventListener(type, wake, true);
      if (pics) ph.addEventListener('blur', () => { if (pendingMath.has(el)) leaveMathHighlight(el); });   // the explanation bar's highlight goes when the picture loses the keyboard
      if (!pics && typeof IntersectionObserver !== 'undefined' && !mathObserver) {
        mathObserver = new IntersectionObserver((entries) => {
          for (const en of entries) {
            if (en.isIntersecting && pendingMath.has(en.target)) visibleMath.add(en.target); else visibleMath.delete(en.target);
          }
          if (visibleMath.size) queueMathPump();
        }, { rootMargin: '300px 0px' });
      }
    }
    const latex = typeof val === 'string' ? val : '';
    const eqWord = tOr('app.editor.equation_aria', 'Equation');
    if (pics) {
      const ml = mathPicMarkup(latex);
      if (ml) { ph.innerHTML = ml; ph.classList.remove('math-pic-text'); } else { ph.textContent = latex; ph.classList.add('math-pic-text'); }   // MathML Temml cannot draw: the LaTeX itself, as a placeholder shows it
      ph.setAttribute('aria-label', `${eqWord}: ${mathSpokenName(latex)}`);
      queueMathCatName(ph, latex);
      if (!globalThis.MathLive?.convertLatexToSpeakableText && !mathSpeechWatched && globalThis.customElements) {   // MathLive is not loaded yet: the name is the LaTeX for now, and becomes its speech once it is
        mathSpeechWatched = true;
        customElements.whenDefined('math-field').then(() => {
          for (const p of document.querySelectorAll('#editor .math-pic')) { const l = p.parentElement?.getAttribute('data-latex'); if (l) p.setAttribute('aria-label', `${tOr('app.editor.equation_aria', 'Equation')}: ${mathSpokenName(l)}`); }
        }).catch(() => {});
      }
    } else {
      ph.textContent = latex;
      ph.setAttribute('aria-label', `${eqWord}: ${latex}`);
    }
    if (latex) el.setAttribute('data-latex', latex);
    try { mathObserver?.observe(el); } catch { /* ignore */ }
    queueMathPump();
  }

  // The R16c batch counting that opened the decorator listener (R33 step 23): how many equations this batch has to build, and whether the batch is a load. Returns deferMath.
  function startMathBatch(decorators) {
    let newMath = 0;                             // equations this batch has to build: a big batch (opening a book) is built in chunks
    for (const key of Object.keys(decorators)) {
      if (typeof decorators[key] !== 'string') continue;
      const e = editor.getElementByKey(key);
      if (e && !e.querySelector('math-field')) newMath++;
    }
    const deferMath = newMath > MATH_DEFER_MIN;
    {   // R16c: is this batch a load (every equation in it new), and how big?
      let total = 0, fresh = 0;
      for (const key of Object.keys(decorators)) {
        if (typeof decorators[key] !== 'string') continue;
        total++;
        const e = editor.getElementByKey(key);
        if (e && !e.querySelector('math-field, .math-pic, .math-pending')) fresh++;
      }
      if (fresh > 0 && fresh === total) autoMathPics = fresh > MATH_DEFER_MIN;
    }
    return deferMath;
  }

  // The MathLive math-field builder of the equation branch (R33 step 23): `el` is the equation's .math-embed element and `key` its node's key.
  function makeMathBuilder(el, key) {
    return (val) => () => {   // R16b: `val` is the latex the field is made with (a picture made live again takes the document's current latex)
      if (el.querySelector('math-field')) return;
      el.innerHTML = '';
      el.style.display = 'inline-flex';
      el.style.alignItems = 'center';
      el.style.gap = '4px';

      watchMathKeyboard();
      const mf = document.createElement('math-field');
      // Virtual keyboard only on request (its toggle is visible); the MathLive menu stays
      // hidden because its options are print styling that braille ignores (G11).
      mf.setAttribute('math-virtual-keyboard-policy', 'manual');
      mf.setAttribute('smart-mode', '');
      if (val) {
        mf.setAttribute('data-latex', val);
        el.setAttribute('data-latex', val);
      }
      mf.value = val;
      // A name for the equation's typing area (WCAG 4.1.2): MathLive's own keyboard sink, inside its shadow root, has none.
      const mfLabel = tOr('app.editor.equation_aria', 'Equation');
      mf.setAttribute('aria-label', mfLabel);
      let mfLabelTries = 0;
      const labelMathSink = () => {
        const sink = mf.shadowRoot?.querySelector('.ML__keyboard-sink');
        if (sink) sink.setAttribute('aria-label', mf.getAttribute('aria-label') || mfLabel);
        else if (++mfLabelTries < 60) requestAnimationFrame(labelMathSink);
      };
      requestAnimationFrame(labelMathSink);
      // F12-5 (Paul, 10 Dec 2026: "Yes" to naming a live equation too): the field's name carries MathCAT's words for it, as a picture's does
      // ("Equation: x over 3"). Made when the field is built and again when an edit is finished (change, blur) - never per keystroke, so
      // typing rewrites no attribute (test-editor-quiet-dom); the same name goes on MathLive's keyboard sink, which is what has the focus.
      const nameLiveField = () => {
        const said = mf.value ? mathCatSpeech(mf.value, pageSpeechLanguage()) : '';
        const name = said ? `${mfLabel}: ${said}` : mfLabel;
        if (mf.getAttribute('aria-label') !== name) mf.setAttribute('aria-label', name);
        const sink = mf.shadowRoot?.querySelector('.ML__keyboard-sink');
        if (sink && sink.getAttribute('aria-label') !== name) sink.setAttribute('aria-label', name);
      };
      if (val) { if (mathCatReadyNow()) requestAnimationFrame(nameLiveField); else mathCatReady().then(() => { if (mf.isConnected) nameLiveField(); }).catch(() => {}); }
      mf.addEventListener('change', nameLiveField);
      mf.addEventListener('blur', nameLiveField);

      const btnPlot = document.createElement('button');
      btnPlot.type = 'button';
      btnPlot.className = 'math-plot-btn';
      btnPlot.replaceChildren(iconEl('graph-up', 'icon icon-inline'), ` ${t('app.graphic.plot')}`);
      btnPlot.title = t('app.graphic.plot_title');
      btnPlot.style.cssText = 'display:none; padding:2px 6px; font-size:.75rem; font-weight:600; background:var(--pill-bg); color:var(--ink); border:1px solid var(--line); border-radius:4px; cursor:pointer; vertical-align:middle;';
      btnPlot.addEventListener('mousedown', (e) => e.preventDefault());
      btnPlot.addEventListener('click', (e) => {
        e.stopPropagation();
        const latex = mf.value || val;
        openGraphDialog({ functions: latex, targetNodeKey: key });   // R26: the Graph dialog, with this equation filled in (it used to plot straight away)
      });

      const updatePlotVisibility = () => {
        const canPlot = graphicsOn(settings) && isPlottableEquation(mf.value || val);   // Plot Tactile Graph: behind the graphics switch (Paul, 11 Nov 2026, R20), whether or not Transcriber tools are on
        btnPlot.style.display = canPlot ? 'inline-flex' : 'none';
      };

      mf.addEventListener('pointerdown', (e) => { e.stopPropagation(); handleMathFieldSelect(mf); });
      mf.addEventListener('click', (e) => { e.stopPropagation(); handleMathFieldSelect(mf); });
      mf.addEventListener('focus', () => { handleMathFieldSelect(mf); updatePlotVisibility(); });
      mf.addEventListener('focusin', () => { handleMathFieldSelect(mf); updatePlotVisibility(); });
      // The arrow keys out of an equation (A89, found by random-action testing, Chrome and WebKit): MathLive moves the caret inside
      // the equation itself and at its edge asks the page to take over ("move-out"); Right / Down at the end put the caret just
      // after the equation in the text, Left / Up at the start just before it.
      // Escape leaves the equation, the caret just after it (A89, random-action testing): MathLive's own Escape switched the
      // equation to its raw-LaTeX mode — invisible — where the arrow keys stopped moving. Caught before MathLive sees it.
      mf.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Escape' || ev.shiftKey || ev.metaKey || ev.ctrlKey || ev.altKey) return;
        ev.preventDefault();
        ev.stopPropagation();
        editorEl.focus({ preventScroll: true });
        editor.update(() => { const n = $getNodeByKey(key); if (n) n.selectNext(0, 0); }, { discrete: true });
      }, true);
      mf.addEventListener('move-out', (ev) => {
        const dir = ev.detail && ev.detail.direction;
        ev.preventDefault();
        leaveMathHighlight(mf);   // the caret has left the equation: its highlight goes with it (item 10)
        const after = dir === 'forward' || dir === 'downward';
        editorEl.focus({ preventScroll: true });
        editor.update(() => {
          const n = $getNodeByKey(key);
          if (!n) return;
          if (after) n.selectNext(0, 0); else n.selectPrevious();
        }, { discrete: true });
        // Up / Down go on to the line above (below), as from any text: stopping just beside the equation, on the same line,
        // took two presses for each equation-only paragraph, and looked stuck (A89, random-action testing).
        if (dir === 'upward' || dir === 'downward') moveCaretVertically(dir === 'downward');
      });
      el.addEventListener('pointerdown', (e) => { e.stopPropagation(); handleMathFieldSelect(mf); });
      el.addEventListener('click', (e) => { e.stopPropagation(); handleMathFieldSelect(mf); });
      el.addEventListener('mouseenter', () => { if (mf.value.trim()) updatePlotVisibility(); });
      el.addEventListener('mouseleave', () => { if (document.activeElement !== mf) btnPlot.style.display = 'none'; });

      mf.addEventListener('input', () => {
        editor.update(() => { const n = $getNodeByKey(key); if ($isMathNode(n)) n.setLatex(mf.value); });
        updatePlotVisibility();
      });
      mf.addEventListener('focusout', () => setTimeout(() => {
        if (document.activeElement !== mf && !mf.contains(document.activeElement)) { leaveMathHighlight(mf); if (document.activeElement === editorEl) syncCaretWithBraille(true); }
        if (!mf.value.trim() && document.activeElement !== mf) {
          editor.update(() => { const n = $getNodeByKey(key); if ($isMathNode(n)) n.remove(); });
        }
        if (document.activeElement !== mf) {
          btnPlot.style.display = 'none';
        }
      }, 160));

      // Emboss's own button for the on-screen maths keyboard, Iconoir's keypad icon in place of MathLive's built-in toggle (hidden in
      // style.css): the same thing MathLive's toggle does (its toggleVirtualKeyboard command), with the equation focused first so the
      // keys type into it. mousedown is not allowed to move the focus off the equation. aria-expanded follows the keyboard (watchMathKeyboard).
      const btnKb = document.createElement('button');
      btnKb.type = 'button';
      btnKb.className = 'math-kb-btn';
      btnKb.append(iconEl('dots-grid-3x3', 'icon'));
      const kbName = tOr('app.editor.math_keyboard_toggle', 'Maths keyboard');
      btnKb.setAttribute('aria-label', kbName);
      btnKb.title = kbName;
      btnKb.setAttribute('aria-expanded', String(!!(window.mathVirtualKeyboard && window.mathVirtualKeyboard.visible)));
      btnKb.addEventListener('mousedown', (e) => e.preventDefault());
      btnKb.addEventListener('pointerdown', (e) => e.stopPropagation());
      btnKb.addEventListener('click', (e) => {
        e.stopPropagation();
        try { mf.focus(); mf.executeCommand('toggleVirtualKeyboard'); } catch { /* MathLive not ready */ }
        setTimeout(() => syncMathKeyboardButtons(), 0);
      });

      el.appendChild(mf);
      el.appendChild(btnKb);
      el.appendChild(btnPlot);
    };
  }

  return { mathFieldIn, mathTargetFor, buildMathIn, startMathBatch, registerPendingMath, makeMathBuilder };
}
