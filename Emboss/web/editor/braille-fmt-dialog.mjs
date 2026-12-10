// ---- "Braille formatting…" dialog: the optional formatter fields (fmt) of the focused block ----
// One native <dialog> (#brailleFmtDialog) that shows only the fields the focused block type has.
// Applying writes them to the node's fmt (or, for a table, its subdivision fields) in ONE
// editor.update, so it is one undo step. Opened by #btnBrailleFmt, Ctrl/Cmd+Alt+B, the slash menu
// ("/braille") and the "Braille formatting" button on a table's context bar.
// The fieldsets and their controls are BUILT from format/field-registry.mjs (GROUPS + each field's `ui`): labels, help,
// control type, grouping, which block kinds show a fieldset, and the audience tag the "Transcriber tools" setting
// filters on. Reading and writing a control goes through the registry's CODECS; the few controls whose value does not
// live in the node's own fmt (list numbering / bullets / level symbols / item fonts, a table's subdivision fields and
// guide dots) are the explicit BF_SPECIAL code below.
// Moved out of editor.mjs unchanged (R33 step 17, docs/editor-split-plan.md section 21; Paul's decision D-R7, 28 Nov 2026).
// editor.mjs calls createBrailleFmtDialog() where this code stood, so the two IIFEs below (building the controls; wiring the dialog) run at the same point
// in start-up as before, and the `window.openBrailleFmtDialog` hook stays in editor.mjs, after the call. bfState (the open dialog's target) lives here.
// What editor.mjs hands in: editor, announce, tOr, transcriberToolsOn; audienceVisible and applyTranscriberTools (from createTranscriberTools); refreshToolbar
// (a hoisted function); clearTranslationCache and scheduleRender (made later, so wrappers); getLastActiveEditorSelection (the `let` the caret code assigns);
// the node tests $isTableNode, $isPrintPageNode, $isSidebarNode, $isListItemNode and fmtOf (the node classes stay in editor.mjs until they move last);
// and the list helpers (LIST_ENUMS, LIST_DEFAULT_GLYPHS, NO_MARKER, defaultEnumForLevel, listGroups, listItemsForPlan, planListMarkers).
// It returns what editor.mjs still calls: bfKindIsTranscriberOnly (the print-page bar), bfHasTarget (the toolbar button and the slash menu) and
// openBrailleFmtDialog (the context bars, Ctrl/Cmd+Alt+B and the window hook).
import { $getRoot, $getSelection, $getNodeByKey, $isRangeSelection, $isHeadingNode, $isListNode } from '/web/editor/vendor-lexical.mjs';
import { ALL_CONTROLS, GROUPS as FIELD_GROUPS, CODECS as FIELD_CODECS, fieldByKey, controlById, groupControlIds, groupsForKind } from '/format/field-registry.mjs';
import { bulletName } from '/input/nimas-export.mjs';
import { t } from '/web/i18n.mjs';

const $id = (id) => document.getElementById(id);
const FIELD_GROUPS_CONTROLS_BY_HELP = (helpId) => ALL_CONTROLS.find((c) => c.helpId === helpId && c.help != null) || null;

export function createBrailleFmtDialog({ editor, announce, tOr, transcriberToolsOn, audienceVisible, applyTranscriberTools, refreshToolbar, clearTranslationCache, scheduleRender,
  getLastActiveEditorSelection, $isTableNode, $isPrintPageNode, $isSidebarNode, $isListItemNode, fmtOf, frontMatterRead, frontMatterWrite, isUkaaf,
  LIST_ENUMS, LIST_DEFAULT_GLYPHS, NO_MARKER, defaultEnumForLevel, listGroups, listItemsForPlan, planListMarkers }) {
  // Build one control from its registry entry (the markup the hand-written dialog used, so styles and tests still apply).
  // `quiet` (F12-4, Paul, 10 Dec 2026): neither the Settings > Advanced options nor this dialog have a grey help line under a control; the explanation is the control's tooltip (title, translated by data-i18n-title).
  // Every control is built quiet now (see buildFmtGroupControls); the help sentences stay in the language files as the tooltips.
  function buildFmtControl(ctl, quiet = false) {
    const mk = (tag, attrs = {}, text) => {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
      if (text != null) el.textContent = text;
      return el;
    };
    const helpId = ctl.help != null && !quiet ? (ctl.helpId || `${ctl.id}Help`) : null;
    const describedBy = ctl.describedBy || helpId;
    // A control that shares another's help line (describedBy, e.g. the bullet for level 1 and 2) takes that one's sentence as its tooltip.
    const tipSrc = ctl.help != null ? ctl : (ctl.describedBy ? FIELD_GROUPS_CONTROLS_BY_HELP(ctl.describedBy) : null);
    const tipAttrs = quiet && tipSrc ? { title: tipSrc.help, 'data-i18n-title': tipSrc.helpKey } : {};
    const helpEl = () => mk('span', { id: helpId, class: 'fmt-help', 'data-i18n': ctl.helpKey }, ctl.help);
    let wrap;
    if (ctl.control === 'check') {
      wrap = mk('div', { class: 'fmt-check' });
      wrap.append(mk('input', { type: 'checkbox', id: ctl.id, 'aria-describedby': describedBy, ...tipAttrs }));
      if (helpId) {
        const label = mk('label', { for: ctl.id });
        label.append(mk('span', { 'data-i18n': ctl.labelKey }, ctl.label), mk('br'), helpEl());
        wrap.append(label);
      } else wrap.append(mk('label', { for: ctl.id, 'data-i18n': ctl.labelKey, ...tipAttrs }, ctl.label));
    } else {
      wrap = mk('div', { class: 'fmt-field' });
      let label;
      if (ctl.labelExtraId) {
        label = mk('label', { for: ctl.id });
        label.append(mk('span', { 'data-i18n': ctl.labelKey }, ctl.label), document.createTextNode(' '), mk('span', { id: ctl.labelExtraId }));
      } else label = mk('label', { for: ctl.id, 'data-i18n': ctl.labelKey, ...tipAttrs }, ctl.label);
      let input;
      if (ctl.control === 'select') {
        input = mk('select', { id: ctl.id, 'aria-describedby': describedBy, ...tipAttrs });
        for (const o of ctl.options) input.append(mk('option', { value: o.value, 'data-i18n': o.key }, o.text));
      } else if (ctl.control === 'textarea') {
        input = mk('textarea', { id: ctl.id, ...(ctl.attrs || {}), 'aria-describedby': describedBy, ...tipAttrs });
      } else {
        input = mk('input', { type: ctl.control === 'number' ? 'number' : 'text', id: ctl.id, ...(ctl.attrs || {}), ...(ctl.control === 'text' ? { autocomplete: 'off' } : {}), 'aria-describedby': describedBy, ...tipAttrs });
      }
      wrap.append(label, input);
      if (helpId) wrap.append(helpEl());
      if (ctl.statusId) wrap.append(mk('span', { id: ctl.statusId, role: 'alert', style: 'color:var(--danger);' }));
    }
    wrap.dataset.field = ctl.field;
    if (ctl.audience === 'transcriber') wrap.classList.add('fmt-transcriber');
    return wrap;
  }
  function buildFmtGroupControls(g, host) {
    for (const item of g.controls) {
      if (typeof item === 'string') { const ctl = controlById(item); if (ctl) host.append(buildFmtControl(ctl, true)); continue; }
      if (item.note) {
        const p = document.createElement('p');
        p.id = item.note; p.className = 'fmt-help'; p.hidden = true; p.dataset.i18n = item.key; p.textContent = item.text;
        if (item.audience === 'transcriber') p.classList.add('fmt-transcriber');
        host.append(p);
      } else if (item.wrap) {
        const div = document.createElement('div');
        div.id = item.wrap; div.hidden = true;
        for (const id of item.controls) { const ctl = controlById(id); if (ctl) div.append(buildFmtControl(ctl, true)); }
        host.append(div);
      }
    }
  }
  // The dialog's fieldsets (into #brailleFmtGroups) and the Settings "Braille formatting options" group (into
  // #docOptionsGroup, after its legend and intro). Runs once at start-up, before initI18n translates the page.
  (function buildFieldControls() {
    const box = $id('brailleFmtGroups');
    for (const g of FIELD_GROUPS) {
      if (g.settings) { const fs = $id(g.id); if (fs && !fs.querySelector('input, select, textarea')) buildFmtGroupControls(g, fs); continue; }
      if (!box || $id(g.id)) continue;
      const fs = document.createElement('fieldset');
      fs.id = g.id; fs.hidden = true;
      const lg = document.createElement('legend');
      lg.dataset.i18n = g.legendKey; lg.textContent = g.legend;
      fs.append(lg);
      buildFmtGroupControls(g, fs);
      box.append(fs);
    }
    applyTranscriberTools();
  })();

  // Which block the caret is in, its fmt, and the values that do not live in fmt (`special`, keyed by control id).
  // Runs in a read; null = nothing to set.
  function bfResolveTarget(tableKey) {
    let out = null;
    editor.getEditorState().read(() => {
      const up = (n, pred) => { while (n && n !== $getRoot()) { if (pred(n)) return n; n = n.getParent ? n.getParent() : null; } return null; };
      let tk = tableKey || null;
      if (!tk && document.activeElement) {
        const hit = $getRoot().getChildren().find((tn) => { if (!$isTableNode(tn)) return false; const el = editor.getElementByKey(tn.getKey()); return el && el.contains(document.activeElement); });
        if (hit) tk = hit.getKey();
      }
      if (tk) {
        const tn = $getNodeByKey(tk);
        if ($isPrintPageNode(tn)) { out = { kind: 'pagenum', key: tk, fmt: fmtOf(tn) || {}, special: {} }; return; }
        if (!$isTableNode(tn)) return;
        const rows = tn.getSubdivisionRows();
        const tblRows = tn.getRows() || [];
        const colCount = Math.max((tn.getHeaders() || []).length, ...tblRows.map((r) => r.length), 1);
        // K35: block.columnAlign (TableNode.getColumnAlign, K3), shown one non-follow column per line.
        const colAlign = typeof tn.getColumnAlign === 'function' ? tn.getColumnAlign() : null;
        const fmtColumnAlign = Array.isArray(colAlign) ? colAlign.map((v, i) => (v ? `${i + 1}: ${v}` : null)).filter(Boolean).join('\n') : '';
        out = { kind: 'table', key: tk, fmt: fmtOf(tn) || {}, rowCount: tblRows.length, colCount, special: {
          fmtSubRows: rows ? rows.map((i) => i + 1).join(', ') : '', fmtSubHeading: tn.getSubdivisionHeading() || '',
          fmtGuideDots: !(typeof tn.getNoGuideDots === 'function' && tn.getNoGuideDots()), stairstep: tn.getFormat() === 'stairstep',
          fmtColumnAlign,
        } };
        return;
      }
      const sel = $getSelection();
      let nodes = [];
      let anchor = null;
      if ($isRangeSelection(sel)) { nodes = sel.getNodes(); anchor = sel.anchor.getNode(); }
      if (!anchor && getLastActiveEditorSelection()?.anchorKey) { anchor = $getNodeByKey(getLastActiveEditorSelection().anchorKey); if (anchor) nodes = [anchor]; }   // R33 step 17: editor.mjs's lastActiveEditorSelection (a let), read through a getter
      if (!anchor) return;
      const li = up(anchor, $isListItemNode);
      if (li) {
        let top = li;
        while (top.getParent() && ($isListNode(top.getParent()) || $isListItemNode(top.getParent()))) top = top.getParent();
        const items = new Map();
        for (const n of nodes.length ? nodes : [li]) { const x = up(n, $isListItemNode); if (x && !x.getChildren().some((c) => $isListNode(c))) items.set(x.getKey(), x); }
        if (!items.size) items.set(li.getKey(), li);
        const names = new Set([...items.values()].map((x) => { const f = fmtOf(x) || {}; return bulletName(f.bullet || f.bulletMarker) || ''; }));
        const lf = $isListNode(top) ? (fmtOf(top) || {}) : {};
        // G8 stage 3: numbering of the caret's level (its sibling group) and the list's bullet glyphs by level
        let enumVal = '', startVal = '', level = 0;
        if ($isListNode(top)) {
          const its = listItemsForPlan(top);
          const idx = its.findIndex((x) => x.node.getKey() === li.getKey());
          if (idx >= 0) {
            const { gi } = listGroups(its);
            const g = its[gi[idx]], gf = g.fmt || {};
            level = its[idx].level;
            const kind = planListMarkers(its, top.getListType() === 'bullet' ? 'bullet' : 'number', lf.symbols)[idx].kind;
            if (kind === 'bullet') enumVal = 'bullet';
            else if (LIST_ENUMS.includes(gf.enum)) enumVal = gf.enum;
            else if (g.kept && g.kept !== NO_MARKER) enumVal = /^\d+\./.test(g.kept) ? '1' : /^[a-z]\./.test(g.kept) ? 'a' : /^[A-Z]\./.test(g.kept) ? 'A' : '';
            startVal = gf.start || '';
          }
        }
        const symSeq = Array.isArray(lf.symbols) && lf.symbols.length ? lf.symbols : null;
        const sym = [0, 1, 2].map((i) => (symSeq ? symSeq[Math.min(i, symSeq.length - 1)] : ''));
        const listKind = (typeof top.getListKind === 'function' ? top.getListKind() : null) || (typeof top.getBanaStyle === 'function' ? top.getBanaStyle() : null);
        const itemIgnoreFontNames = new Set([...items.values()].map((x) => !!(fmtOf(x) || {}).ignoreFont));
        out = { kind: 'list', key: top.getKey(), liKey: li.getKey(), itemKeys: [...items.keys()], fmt: lf, level, special: {
          fmtBullet: names.size === 1 ? [...names][0] : '', fmtEnum: enumVal, fmtStart: startVal, fmtSym0: sym[0], fmtSym1: sym[1], fmtSym2: sym[2],
          fmtItemIgnoreFont: itemIgnoreFontNames.size === 1 && [...itemIgnoreFontNames][0], isGlossary: listKind === 'glossary',
        } };
        return;
      }
      const h = up(anchor, $isHeadingNode);
      if (h && $isSidebarNode(h.getParent())) {
        // The box's own title heading: braille formatting here means the box itself (box lines /
        // page break), not the heading fields (a box title is never "not connected"/"accompanies a box").
        const box = h.getParent();
        out = { kind: 'box', key: box.getKey(), fmt: fmtOf(box) || {}, special: {} };
        return;
      }
      if (h) { out = { kind: 'heading', key: h.getKey(), fmt: fmtOf(h) || {}, special: {} }; return; }
      const p = up(anchor, (n) => typeof n.getBlocked === 'function' && typeof n.setBlocked === 'function');
      if (!p) return;
      const f = fmtOf(p) || {};
      const style = typeof p.getBanaStyle === 'function' ? p.getBanaStyle() : null;
      let kind = null;
      if (style === 'note' || f.xref) kind = 'note';
      else if (style === 'footnote') kind = 'footnote';
      else if (style === 'dialogue' || style === 'play-speaker' || style === 'speaker') kind = 'speaker';
      else if (style === 'poem' || style === 'verse' || style === 'play-verse' || style === 'exercise') kind = 'verse';
      else if (style === 'caption') kind = 'caption';   // F-4: identifier before the caption (BANA 11.2.8b)
      else if (f.directions) kind = 'directions';
      // A genuinely empty, untyped paragraph has nothing to format yet (matches the pre-existing "no extra braille
      // formatting" message for a fresh paragraph); one with text, or one that already carries a fmt field, gets the
      // dialog. A slash query in progress ("/braillefo…") is stripped first, so it does not itself count as "text"
      // (this is evaluated live, including whatever the user has typed into the slash box so far).
      else if ((!style || style === 'body') && (p.getTextContent().replace(/\/[a-zA-Z]*$/, '').trim() !== '' || fmtOf(p))) kind = 'para';
      if (kind) out = { kind, key: p.getKey(), fmt: f, special: {} };
    });
    return out;
  }
  // A kind has something to offer when one of its controls is for this audience (Transcriber tools off hides the rest).
  const bfKindIsTranscriberOnly = (kind) => groupsForKind(kind).every((g) => groupControlIds(g).every((id) => (controlById(id) || {}).audience === 'transcriber'));
  const bfKindHasVisibleControls = (kind) => groupsForKind(kind).some((g) => groupControlIds(g).some((id) => audienceVisible((controlById(id) || {}).audience)));
  const bfHasTarget = () => { try { const r = bfResolveTarget(null); return !!r && bfKindHasVisibleControls(r.kind); } catch (err) { console.warn('bfHasTarget', err); return false; } };

  // The fmt key a control's value lives under (boxLines is kept as fmt.noBoxLines on the box node).
  const bfFmtKey = (ctl) => (fieldByKey(ctl.field) || {}).fmtKey || ctl.field;
  const bfIsComposite = (ctl) => ctl.part != null;
  // Value to show in a control for this target.
  function bfReadControl(ctl, target) {
    if (ctl.codec === 'special') return target.special[ctl.id];
    const codec = FIELD_CODECS[ctl.codec];
    const v = codec.read(target.fmt[bfFmtKey(ctl)], ctl);
    return bfIsComposite(ctl) ? v[ctl.part] : v;
  }
  // The wrap / note of a group that is shown for this target (the glossary options only for a glossary list; the
  // stairstep note only when the table is NOT stairstep).
  const bfWrapShown = (id, target) => (id === 'fmtListGlossaryWrap' ? !!target.special.isGlossary : true);
  const bfNoteShown = (id, target) => (id === 'fmtTableNote' ? !target.special.stairstep : true);

  function openBrailleFmtDialog(tableKey) {
    const dlg = $id('brailleFmtDialog');
    if (!dlg || dlg.open) return;
    // The Layout dialog is a transcriber tool (Paul, 25 Sep; feedback item 5, 1 Oct): whichever way it is reached, it stays shut while
    // Transcriber tools is off (its buttons are hidden then; this is the guard behind them).
    if (!transcriberToolsOn()) { announce(tOr('app.braille_fmt.transcriber_only', 'The formatting options for this block are transcriber tools. Turn on Transcriber tools in Settings to see them.')); return; }
    const target = bfResolveTarget(tableKey || null);
    if (!target) { announce(t('app.braille_fmt.none')); return; }
    if (!bfKindHasVisibleControls(target.kind)) { announce(tOr('app.braille_fmt.transcriber_only', 'The formatting options for this block are transcriber tools. Turn on Transcriber tools in Settings to see them.')); return; }
    const set = (id, val) => { const el = $id(id); if (!el) return; if (el.type === 'checkbox') el.checked = !!val; else el.value = val == null ? '' : String(val); };
    const shown = groupsForKind(target.kind);
    for (const g of FIELD_GROUPS) { if (g.settings) continue; const el = $id(g.id); if (el) el.hidden = !shown.includes(g); }
    for (const g of shown) {
      for (const item of g.controls) {
        if (item && item.wrap) { const w = $id(item.wrap); if (w) w.hidden = !bfWrapShown(item.wrap, target); }
        if (item && item.note) { const n = $id(item.note); if (n) n.hidden = !bfNoteShown(item.note, target); }
      }
      for (const id of groupControlIds(g)) set(id, bfReadControl(controlById(id), target));
      // A fieldset whose every control is hidden for this audience is not shown either.
      const fsEl = $id(g.id);
      if (fsEl && !groupControlIds(g).some((id) => audienceVisible((controlById(id) || {}).audience))) fsEl.hidden = true;
    }
    // F12-12 (Paul, 10 Dec 2026): Print front matter is a tick here (it was a Layout menu item). Not offered in UKAAF (B004 section 7 has no p-pages) or for a table, a box or a print page change.
    const fmRow = $id('fmtFrontMatterRow');
    if (fmRow) {
      const offer = !isUkaaf() && ['para', 'heading', 'list', 'note', 'footnote', 'speaker', 'verse', 'caption', 'directions'].includes(target.kind);
      fmRow.hidden = !offer;
      const fmBox = $id('fmtFrontMatter'); if (fmBox) fmBox.checked = offer ? frontMatterRead() : false;
      target.frontMatter = offer ? !!fmBox?.checked : null;
    }
    if (target.kind === 'list') { const lv = $id('fmtEnumLevel'); if (lv) lv.textContent = t('app.braille_fmt.enum_level', { level: target.level + 1 }); }
    const hint = tOr(`app.braille_fmt.hint_${target.kind}`, '');
    const titleEl = $id('brailleFmtTitle'); if (titleEl) { if (hint) titleEl.title = hint; else titleEl.removeAttribute('title'); }   // F12-4: the line under the title is the title's tooltip
    const st = $id('brailleFmtStatus'); if (st) st.textContent = '';
    bfState = { target, opener: document.activeElement };
    dlg.showModal();
    // Focus the group's first field (the list's numbering), or the first one this audience can see.
    const g0 = shown[0];
    const want = g0 && (g0.first || groupControlIds(g0)[0]);
    const visible = (el) => el && !el.disabled && el.getClientRects().length;
    const first = visible($id(want)) ? $id(want) : [...dlg.querySelectorAll('fieldset:not([hidden]) input, fieldset:not([hidden]) select, fieldset:not([hidden]) textarea')].find(visible);
    if (first) first.focus();
  }
  let bfState = null;

  function closeBrailleFmtDialog() {
    const dlg = $id('brailleFmtDialog');
    if (dlg && dlg.open) dlg.close();
  }

  // G8 stage 3: numbering style + start for the sibling group of the item `liKey` (call inside editor.update).
  // Every item of the group loses its kept print marker so the print view, braille and save all follow enum/start.
  function applyGroupNumbering(list, liKey, en, start) {
    if (!$isListNode(list)) return;
    const its = listItemsForPlan(list);
    const idx = its.findIndex((x) => x.node.getKey() === liKey);
    if (idx < 0) return;
    const { gi } = listGroups(its);
    const members = its.filter((_, i) => gi[i] === gi[idx]);
    const lvl = its[idx].level;
    const put = (node, o) => node.setFmt({ ...(fmtOf(node) || {}), ...o });
    if (en !== 'bullet' && list.getListType() === 'bullet') {     // a numbered group inside a bulleted list: the list becomes numbered, its other bullets keep their bullet
      list.setListType('number');
      for (const it of its) if (!members.includes(it) && !it.kept) it.node.setMarker('•');
    }
    const numbered = list.getListType() !== 'bullet';
    members.forEach((m, i) => {
      m.node.setMarker(en === 'bullet' && numbered ? '•' : null);
      const first = i === 0 && en !== 'bullet';
      const enumV = first ? (en || (start > 1 ? defaultEnumForLevel(lvl) : null)) : null;
      put(m.node, { enum: enumV, start: first && start > 1 ? start : null });
    });
  }

  // Controls whose value does not live in the focused node's own fmt: validate(ctx) -> error key or null (in control order,
  // like every other field), apply(ctx) inside the one editor.update. ctx: { target, n (node), val, chk, put, data }.
  const BF_SPECIAL = {
    fmtStart: {
      validate: (c) => {
        const sraw = c.val('fmtStart');
        c.data.startN = 0;
        if (sraw) { c.data.startN = Number(sraw); if (!/^\d+$/.test(sraw) || c.data.startN < 1 || c.data.startN > 9999) return 'app.braille_fmt.err_start'; }
        return null;
      },
    },
    fmtSym0: {
      apply: (c) => {
        const sv = c.target.special;
        const symVals = [0, 1, 2].map((i) => $id(`fmtSym${i}`).value);
        if (symVals.some((g, i) => g !== sv[`fmtSym${i}`])) c.put(c.n, { symbols: symVals.every((g) => !g) ? null : symVals.map((g, i) => g || LIST_DEFAULT_GLYPHS[i]) });
      },
    },
    fmtEnum: {
      apply: (c) => {
        const sv = c.target.special;
        const enVal = $id('fmtEnum').value;
        if (enVal !== sv.fmtEnum || String(c.data.startN || '') !== String(sv.fmtStart || '')) applyGroupNumbering(c.n, c.target.liKey, enVal, c.data.startN);
      },
    },
    fmtBullet: {
      apply: (c) => {   // Only touch the bullet when the user picked something different from what was shown.
        const b = $id('fmtBullet').value;
        if (b !== c.target.special.fmtBullet) for (const k of c.target.itemKeys) c.put($getNodeByKey(k), { bullet: b || null, bulletMarker: null });
      },
    },
    fmtItemIgnoreFont: {
      apply: (c) => {
        const itemIgnore = c.chk('fmtItemIgnoreFont');
        if (itemIgnore !== !!c.target.special.fmtItemIgnoreFont) for (const k of c.target.itemKeys) c.put($getNodeByKey(k), { ignoreFont: itemIgnore });
      },
    },
    fmtSubRows: {
      validate: (c) => {
        const raw = c.val('fmtSubRows');
        c.data.subRows = [];
        if (raw) {
          const parts = raw.split(/[,\s]+/).filter(Boolean);
          if (!parts.every((x) => /^\d+$/.test(x) && Number(x) >= 1)) return 'app.braille_fmt.err_rows';
          c.data.subRows = [...new Set(parts.map((x) => Number(x) - 1))].sort((a, b) => a - b);
        }
        return null;
      },
      apply: (c) => { if ($isTableNode(c.n)) c.n.setSubdivisionRows(c.data.subRows); },
    },
    fmtSubHeading: { apply: (c) => { if ($isTableNode(c.n)) c.n.setSubdivisionHeading(c.val('fmtSubHeading')); } },
    fmtGuideDots: { apply: (c) => { if ($isTableNode(c.n)) c.n.setNoGuideDots(!c.chk('fmtGuideDots')); } },
    // K35: block.columnAlign (TableNode.getColumnAlign/setColumnAlign, K3) — one line per
    // column that is not simply following print, "N: left"/"N: right"/"N: decimal" (N counts
    // from 1). A column left out of the text keeps following print (numericAlignApplies).
    fmtColumnAlign: {
      validate: (c) => {
        const raw = c.val('fmtColumnAlign');
        c.data.columnAlign = null;
        if (!raw) return null;
        const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const out = [];
        const seen = new Set();
        for (const line of lines) {
          const m = /^(\d+)\s*:\s*(left|right|decimal)\s*$/i.exec(line);
          const n = m && Number(m[1]);
          if (!m || n < 1 || n > c.colCount || seen.has(n)) return 'app.braille_fmt.err_column_align';
          seen.add(n);
          out[n - 1] = m[2].toLowerCase();
        }
        c.data.columnAlign = out.length ? out : null;
        return null;
      },
      apply: (c) => { if ($isTableNode(c.n)) c.n.setColumnAlign(c.data.columnAlign); },
    },
  };

  const BF_SPECIAL_ORDER = ['fmtSubRows', 'fmtSubHeading', 'fmtGuideDots', 'fmtColumnAlign', 'fmtSym0', 'fmtEnum', 'fmtBullet', 'fmtItemIgnoreFont'].map((id) => BF_SPECIAL[id]);

  function applyBrailleFmt() {
    const st = bfState;
    if (!st) return;
    const { target } = st;
    const { kind, key } = target;
    const val = (id) => { const el = $id(id); return el ? el.value.trim() : ''; };
    const chk = (id) => !!$id(id)?.checked;
    const fail = (msg, id) => { const s = $id('brailleFmtStatus'); if (s) s.textContent = msg; const el = id && $id(id); if (el) el.focus(); };
    const ctx = { target, val, chk, data: {}, rowCount: target.rowCount || 0, colCount: target.colCount || 0 };
    // Pass 1: read and check every shown control, in dialog order; nothing is written until all are valid.
    const patch = {};
    const specials = [];
    const doneComposite = new Set();
    for (const g of groupsForKind(kind)) {
      for (const item of g.controls) {
        const ids = typeof item === 'string' ? [item] : (item.wrap && bfWrapShown(item.wrap, target) ? item.controls : []);
        for (const id of ids) {
          const ctl = controlById(id);
          if (!ctl) continue;
          if (ctl.codec === 'special') {
            const sp = BF_SPECIAL[id];
            if (sp && sp.validate) { const err = sp.validate(ctx); if (err) return fail(t(err), id); }
            if (sp && sp.apply) specials.push(sp);
            continue;
          }
          const codec = FIELD_CODECS[ctl.codec];
          let res;
          if (bfIsComposite(ctl)) {
            const ck = `${g.id}:${ctl.field}`;
            if (doneComposite.has(ck)) continue;
            doneComposite.add(ck);
            const partCtls = groupControlIds(g).map(controlById).filter((c) => c && c.field === ctl.field);
            const parts = Object.fromEntries(partCtls.map((c) => [c.part, c.control === 'check' ? chk(c.id) : val(c.id)]));
            res = codec.write(parts, ctl, ctx);
            if (res.err) return fail(t(res.err, res.params), (partCtls.find((c) => c.part === res.part) || ctl).id);
          } else {
            res = codec.write(ctl.control === 'check' ? chk(id) : val(id), ctl, ctx);
            if (res.err) return fail(t(res.err, res.params), id);
            if (ctl.requires && !chk(ctl.requires)) res = { value: null };
          }
          patch[bfFmtKey(ctl)] = res.value;
        }
      }
    }
    const put = (node, o) => { if (node && typeof node.setFmt === 'function') node.setFmt({ ...(fmtOf(node) || {}), ...o }); };
    specials.sort((a, b) => BF_SPECIAL_ORDER.indexOf(a) - BF_SPECIAL_ORDER.indexOf(b));   // the order the hand-written dialog applied them in
    const wantFront = $id('fmtFrontMatterRow') && !$id('fmtFrontMatterRow').hidden && target.frontMatter != null ? chk('fmtFrontMatter') : null;
    editor.update(() => {
      const n = $getNodeByKey(key);
      if (!n) return;
      if (kind === 'table' && !$isTableNode(n)) return;
      if (wantFront != null && wantFront !== target.frontMatter) frontMatterWrite(wantFront);   // the selected blocks, as the old Layout item did
      put(n, patch);
      const c = { ...ctx, n, put };
      for (const sp of specials) sp.apply(c);
    });
    clearTranslationCache();
    scheduleRender();
    refreshToolbar();
    st.applied = true;
    closeBrailleFmtDialog();
  }

  (function initBrailleFmtDialog() {
    const dlg = $id('brailleFmtDialog');
    if (!dlg) return;
    $id('btnBrailleFmt')?.addEventListener('click', () => openBrailleFmtDialog());
    $id('brailleFmtForm')?.addEventListener('submit', (e) => { e.preventDefault(); applyBrailleFmt(); });
    $id('brailleFmtCancel')?.addEventListener('click', closeBrailleFmtDialog);
    $id('brailleFmtClose')?.addEventListener('click', closeBrailleFmtDialog);
    // Escape (the native "cancel") and every other close end here: put focus back where it was
    // (the editor, with the caret on the block, when the dialog was opened from the keyboard).
    // Native showModal keeps focus inside the page but lets Tab step out to the browser; wrap it.
    dlg.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const f = [...dlg.querySelectorAll('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && el.getClientRects().length);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    dlg.addEventListener('close', () => {
      if (dlg.open) return;   // reopened before this (queued) close event ran: the new opening owns bfState and focus
      const st = bfState; bfState = null;
      if (!st) return;
      const op = st.opener;
      if (op && document.contains(op) && /^(BUTTON|INPUT|SELECT|TEXTAREA|A)$/.test(op.tagName)) op.focus();
      else editor.focus();
      if (st.applied) announce(t('app.braille_fmt.applied'));
    });
  })();
  return { bfKindIsTranscriberOnly, bfHasTarget, openBrailleFmtDialog };
}
