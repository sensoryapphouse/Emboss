// The "Suggested notes..." dialog of the Transcriber's Notes page, moved out of editor.mjs unchanged (R33 step 1, Paul's decision D-R7, 13 Nov 2026).
// createTnSuggest() only DEFINES the functions and the dialog's one `let` (tnsState); nothing touches the page until init() is called, which editor.mjs does
// where this code used to sit (so the click handlers, the Tab trap, the close handler and the update listener register in the same order as before).
// updateTnSuggestBtn is also called early, from applyTranscriberTools (editor.mjs ~5244) at start-up, so editor.mjs creates the instance BEFORE that point,
// as a plain `const`, with every dependency passed as a function that looks the name up when it is CALLED (a `const` such as scheduleRender is not yet
// initialised when the instance is created).
//   editor                             the Lexical editor (the dialog's own element ids are looked up here)
//   $getRoot, $getSelection, $isRangeSelection, $getNodeByKey, $isTnPageNode, ParagraphNode, $createParagraphNode, $createTextNode   Lexical and the Transcriber's Notes page node test
//   suggestTranscriberNotes            format/document.mjs
//   buildModel, currentFormatOpts, scheduleRender, transcriberToolsOn, announce, t   the editor's own helpers
const $id = (id) => document.getElementById(id);

export function createTnSuggest({ editor, $getRoot, $getSelection, $isRangeSelection, $getNodeByKey, $isTnPageNode, ParagraphNode, $createParagraphNode, $createTextNode, suggestTranscriberNotes, buildModel, currentFormatOpts, scheduleRender, transcriberToolsOn, announce, t }) {
  // ---- "Suggested notes…" dialog for the Transcriber's Notes page (plan §9 row 5, Paul 23 Sep 2026) ----
  // Emboss OFFERS the notes suggestTranscriberNotes (format/document.mjs) detected; the transcriber edits the text in place and
  // presses Add or Dismiss on each (or Add all). NOTHING reaches the page without an explicit Add. Added and dismissed ids are
  // kept on the page node (dismissed[]), so they are not offered again in this session and survive undo/redo; they are not
  // written to the saved file, so a reloaded document offers the still-detected notes again.
  let tnsState = null;   // { pageKey, opener, list: [{...suggestion, done}] }
  function tnPageTarget(state) {
    return state.read(() => {
      const pages = $getRoot().getChildren().filter($isTnPageNode);
      if (!pages.length) return null;
      let page = null;
      const sel = $getSelection();
      if ($isRangeSelection(sel)) { for (let n = sel.anchor.getNode(); n; n = n.getParent()) if ($isTnPageNode(n)) { page = n; break; } }
      return (page || pages[0]).getKey();
    });
  }
  function updateTnSuggestBtn() {
    const btn = $id('btnTnSuggest');
    // UK-8: suggestTranscriberNotes() itself already returns nothing in UKAAF (BANA's Appendix-A-style
    // heuristics are BANA-only) EXCEPT UK-3's already-shipped quote-exchange note, which stays available
    // in UKAAF too (see that function's own UK-8/UK-3 comment) — so the button is NOT hidden by mode here:
    // doing that would also hide the one legitimate UKAAF suggestion. In the ordinary case the dialog just
    // opens empty (tnsRender's own "nothing to add" state), same as a BANA page with nothing detected.
    if (btn) btn.hidden = !transcriberToolsOn() || !tnPageTarget(editor.getEditorState());   // a transcriber tool (see transcriberTools)
  }
  function tnSuggestions(pageKey) {
    return editor.getEditorState().read(() => {
      const page = $getNodeByKey(pageKey);
      if (!page) return [];
      const done = new Set(page.getDismissed());
      return suggestTranscriberNotes(buildModel().blocks, currentFormatOpts()).filter((sg) => !done.has(sg.id));
    });
  }
  function tnsRender() {
    const ul = $id('tnsList'); if (!ul) return;
    ul.textContent = '';
    const open = tnsState.list.filter((sg) => !sg.done);
    $id('tnsEmpty').hidden = open.length > 0;
    $id('tnsAddAll').hidden = open.length < 2;
    ul.hidden = !open.length;
    open.forEach((sg, i) => {
      const li = document.createElement('li'); li.className = 'tns-row'; li.dataset.id = sg.id;
      const lab = document.createElement('label'); lab.htmlFor = `tnsText${i}`; lab.textContent = t('app.tns.note_label', { n: i + 1 });
      const inp = document.createElement('input'); inp.type = 'text'; inp.id = `tnsText${i}`; inp.value = sg.text; inp.setAttribute('aria-describedby', `tnsReason${i}`);
      inp.addEventListener('input', () => { sg.edited = inp.value; });
      const why = document.createElement('p'); why.id = `tnsReason${i}`; why.className = 'fmt-help'; why.textContent = t('app.tns.why', { reason: sg.reason }) + (sg.provisional ? ' ' + t('app.tns.provisional') : '');
      const acts = document.createElement('div'); acts.className = 'tns-actions';
      const add = document.createElement('button'); add.type = 'button'; add.className = 'tns-add'; add.textContent = t('app.tns.add'); add.setAttribute('aria-label', t('app.tns.add_n', { n: i + 1 }));
      const dis = document.createElement('button'); dis.type = 'button'; dis.className = 'tns-dismiss'; dis.textContent = t('app.tns.dismiss'); dis.setAttribute('aria-label', t('app.tns.dismiss_n', { n: i + 1 }));
      add.addEventListener('click', () => tnsAct([sg], true, i));
      dis.addEventListener('click', () => tnsAct([sg], false, i));
      acts.append(add, dis);
      li.append(lab, inp, why, acts); ul.append(li);
    });
  }
  // Add (or only dismiss) the given suggestions in ONE undo step; then re-list and put focus on the row that took its place.
  function tnsAct(list, add, rowIndex) {
    const st = tnsState; if (!st || !list.length) return;
    editor.update(() => {
      const page = $getNodeByKey(st.pageKey);
      if (!page) return;
      if (add) {
        for (const sg of list) {
          const text = String(sg.edited != null ? sg.edited : sg.text).trim();
          if (!text) continue;
          const kids = page.getChildren();
          const last = kids[kids.length - 1];
          if (last instanceof ParagraphNode && !last.getTextContent().trim()) last.append($createTextNode(text));
          else { const p = $createParagraphNode(); p.append($createTextNode(text)); page.append(p); }
        }
      }
      page.setDismissed([...page.getDismissed(), ...list.map((sg) => sg.id)]);
    }, { tag: 'history-push', discrete: true });
    list.forEach((sg) => { sg.done = true; });
    scheduleRender();
    const left = st.list.filter((sg) => !sg.done).length;
    const msg = add ? t('app.tns.added', { count: list.length }) : t('app.tns.dismissed');
    $id('tnsStatus').textContent = '';
    setTimeout(() => { const el = $id('tnsStatus'); if (el) el.textContent = msg + (left ? '' : ' ' + t('app.tns.none_left')); }, 30);
    announce(msg);
    tnsRender();
    const inputs = [...document.querySelectorAll('#tnsList .tns-row input')];
    (inputs[Math.min(rowIndex ?? 0, inputs.length - 1)] || $id('tnsClose')).focus();
  }
  function openTnSuggestDialog(pageKey, toEditor, onlyIfAny) {
    const dlg = $id('tnsDialog'); if (!dlg || dlg.open) return;
    pageKey = pageKey || tnPageTarget(editor.getEditorState());
    if (!pageKey) { announce(t('app.tns.no_page')); return; }
    const list = tnSuggestions(pageKey);
    if (onlyIfAny && !list.length) return;   // a page just created with nothing detected: no dialog (the Notes… button still opens it, empty)
    tnsState = { pageKey, opener: toEditor === true ? null : document.activeElement,   // a just-inserted page: focus goes back to the new entry
       list };
    $id('tnsStatus').textContent = '';
    tnsRender();
    dlg.showModal();
    const first = document.querySelector('#tnsList .tns-row input');
    (first || $id('tnsClose')).focus();
    announce(tnsState.list.length ? t('app.tns.opened', { count: tnsState.list.length }) : t('app.tns.empty'));
  }
  function initTnSuggestDialog() {
    const dlg = $id('tnsDialog'); if (!dlg) return;
    $id('btnTnSuggest')?.addEventListener('click', () => openTnSuggestDialog());
    $id('tnsClose')?.addEventListener('click', () => dlg.close());
    $id('tnsDone')?.addEventListener('click', () => dlg.close());
    $id('tnsAddAll')?.addEventListener('click', () => { if (tnsState) tnsAct(tnsState.list.filter((sg) => !sg.done), true, 0); });
    dlg.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const f = [...dlg.querySelectorAll('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && el.getClientRects().length);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    dlg.addEventListener('close', () => {
      if (dlg.open) return;   // reopened before this (queued) close event ran: the new opening owns tnsState and focus
      const st = tnsState; tnsState = null;
      if (!st) return;
      const op = st.opener;
      if (op && document.contains(op) && /^(BUTTON|INPUT|SELECT|TEXTAREA|A)$/.test(op.tagName)) op.focus(); else editor.focus();
    });
    editor.registerUpdateListener(() => updateTnSuggestBtn());
  }
  window.openTnSuggestDialog = openTnSuggestDialog;

  function init() { initTnSuggestDialog(); }
  return { init, updateTnSuggestBtn, openTnSuggestDialog };
}
