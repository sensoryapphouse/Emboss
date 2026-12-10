// The Settings dialog's wiring, moved out of editor.mjs unchanged (R33 step 12, docs/editor-split-plan.md section 16; Paul's decision D-R7, 28 Nov 2026):
// the four embosser connection choices (syncConnectionControls), putting the saved settings on the dialog's controls (applySettingsToUI), applying a
// document's template when it is opened (applyOpenedTemplate), and the document's own "Braille formatting options" (DOC_OPT_CONTROLS,
// applyDocOptionsToUI, saveDocOptionFromUI). The graphics switch, wireControls and start-up stay in editor.mjs.
// createSettingsUi is called once, where this code used to sit in editor.mjs, so the i18n and hardware listeners and the document-options change
// listeners (and bindDocumentPane) register in the same order as before; they register while the factory runs.
// What editor.mjs hands to createSettingsUi() (everything else in editor.mjs the moved code touches; all are defined before the call):
//   tOr, uiText                                     the interface text (a const and a hoisted function; `t` is imported from i18n.mjs)
//   onHardware, getSpooler                          the hardware loader's callback, and a getter for `spooler` (a `let` that is null until the modules arrive)
//   activateTable, clearTranslationCache,
//   scheduleRender                                  the table loader, the translation-cache reset and the debounced render
//   populateUiLanguageDropdown, populateLanguageDropdown,
//   syncPageSizeSelect, applyExplanationBarVisibility,
//   applyTitleFieldVisibility, applySixKeyInput,
//   updateGraphicsSupportUI, updateBrailleTabsVisibility   the controls applySettingsToUI brings up to date (hoisted functions, or consts made before the call)
// `settings`, `transcriberTools`, `loadedDocInfo` and their setters come from editor-state.mjs (live bindings); the module never imports editor.mjs.
// It returns what editor.mjs still calls: syncConnectionControls, applySettingsToUI, applyOpenedTemplate, applyDocOptionsToUI.
import { t } from '/web/i18n.mjs';
import { saveSettings } from '/web/settings.mjs';
import { paperModels } from '/format/devices.mjs';
import { syncMadeForControls, bindDocumentPane } from '/web/settings-panes.mjs';
import { adoptDocumentTemplate, activeDocPart, activeProducer, settingsPatch, docPatch, producerPatch } from '/web/templates.mjs';
import { GROUPS as FIELD_GROUPS, CODECS as FIELD_CODECS, controlById, groupControlIds } from '/format/field-registry.mjs';
import { settings, setSettings, transcriberTools, loadedDocInfo, replaceLoadedDocInfo, setContentChangedSinceClean } from '/web/editor/editor-state.mjs';

const $id = (id) => document.getElementById(id);

export function createSettingsUi({ tOr, uiText, onHardware, getSpooler, activateTable, clearTranslationCache, scheduleRender,
  populateUiLanguageDropdown, populateLanguageDropdown, syncPageSizeSelect, applyExplanationBarVisibility, applyTitleFieldVisibility,
  applySixKeyInput, updateGraphicsSupportUI, updateBrailleTabsVisibility }) {
  // ---- Settings > Embosser: the four connection choices (S3c, audit 15 Oct #22) ----
  // A choice the browser cannot use (Safari and Firefox have no WebSerial, WebHID or Web Bluetooth) is shown but disabled, with the
  // reason beside it; if the saved choice is one of those, a line under the list says so. Nothing is lost: the saved value stays.
  function syncConnectionControls(type) {
    const spooler = getSpooler();   // R33 step 12: editor.mjs's `let spooler`, read through a getter (null until the hardware modules arrive)
    if (!spooler) return;   // hardware off (R34): the connection controls are never shown, and the spooler that judges them is not loaded
    const connectionSupport = spooler.connectionSupport;
    type = ['serial', 'hid', 'ble', 'network'].includes(type) ? type : 'serial';
    const sel = $id('set-connectionType');
    if (sel) {
      for (const opt of sel.options) {
        const prev = opt.dataset.unavailSuffix;
        if (prev && opt.textContent.endsWith(prev)) opt.textContent = opt.textContent.slice(0, -prev.length);
        delete opt.dataset.unavailSuffix;
        const sup = connectionSupport(opt.value, { text: uiText });
        opt.disabled = !sup.ok;
        if (!sup.ok) { const suffix = ` (${sup.short})`; opt.textContent += suffix; opt.dataset.unavailSuffix = suffix; }
      }
      if (sel.value !== type) sel.value = type;
    }
    const show = (id, on) => { if ($id(id)) $id(id).style.display = on ? 'block' : 'none'; };
    show('networkSettingsGroup', type === 'network');
    show('serialBaudGroup', type === 'serial');
    show('hidSettingsGroup', type === 'hid');
    show('bleSettingsGroup', type === 'ble');
    const hint = $id('connectionUnavailableHint');
    if (hint) {
      const sup = connectionSupport(type, { text: uiText });
      hint.textContent = sup.ok ? '' : tOr('ui.connection_unavailable', 'This connection is not available in this browser, so Emboss cannot send to the embosser. Use Chrome or Edge, or choose another connection.');
      hint.style.display = sup.ok ? 'none' : 'block';
    }
  }
  window.addEventListener('i18n:localechange', () => syncConnectionControls(settings.connectionType));
  onHardware(() => syncConnectionControls(settings.connectionType));   // the spooler has arrived: judge the four choices

  // ---- settings dialog, Simple-mode switch, BRF download (shared settings) ----
  function applySettingsToUI(autoSwitch = false) {
    if ($id('tocToggle')) $id('tocToggle').checked = !!settings.toc;
    for (const k of ['embosser', 'tableFormat', 'quoteStyle', 'listStyle', 'paragraphStyle', 'connectionType']) if ($id('set-' + k)) $id('set-' + k).value = settings[k] || (k === 'embosser' ? 'generic' : (k === 'tableFormat' ? 'auto' : (k === 'paragraphStyle' ? 'indented' : (k === 'connectionType' ? 'serial' : ''))));
    if ($id('set-madeFor')) $id('set-madeFor').value = settings.madeFor || 'paper';
    if ($id('set-embosser')) $id('set-embosser').value = paperModels().includes(settings.embosser) ? settings.embosser : 'generic';   // every paper model (Paul, 28 Nov 2026)
    syncMadeForControls(document, settings.madeFor);   // a Monarch / DotPad fixes the page size (P-J); the model list is always shown (Paul, 28 Nov 2026, replacing D-R3)
    populateUiLanguageDropdown();
    populateLanguageDropdown();
    if ($id('set-mathCode')) $id('set-mathCode').value = settings.mathCode || 'auto';
    if ($id('set-mode')) $id('set-mode').value = settings.mode || 'ukaaf';
    if ($id('set-embosserDuplex')) $id('set-embosserDuplex').value = settings.embosserDuplex || 'double';
    if ($id('set-baudRate')) $id('set-baudRate').value = String(settings.baudRate || 9600);
    if ($id('set-networkHost')) $id('set-networkHost').value = settings.networkHost || '192.168.1.150';
    if ($id('set-networkPort')) $id('set-networkPort').value = settings.networkPort || 9100;
    if ($id('set-cells')) $id('set-cells').value = settings.cells;
    if ($id('set-lines')) $id('set-lines').value = settings.lines;
    syncPageSizeSelect();   // feedback item 6: the preset list shows the size in use
    if ($id('set-volumePages')) $id('set-volumePages').value = settings.volumePages || 0;
    if ($id('set-includeCovers')) $id('set-includeCovers').checked = !!settings.includeCovers;
    if ($id('set-transcriberTools')) $id('set-transcriberTools').checked = transcriberTools;
    if ($id('set-asciiBraille')) $id('set-asciiBraille').checked = !!settings.asciiBraille;
    if ($id('set-showExplanationBar')) $id('set-showExplanationBar').checked = settings.showExplanationBar !== false;
    applyExplanationBarVisibility();
    applyTitleFieldVisibility();
    if ($id('set-graphics')) $id('set-graphics').checked = settings.graphics === true;   // the stored choice (F12-13: kept while the tools are off)
    if ($id('set-acronyms') && document.activeElement !== $id('set-acronyms')) $id('set-acronyms').value = (settings.acronyms || []).join('\n');   // X8
    if ($id('set-commentAuthor') && document.activeElement !== $id('set-commentAuthor')) $id('set-commentAuthor').value = settings.commentAuthor || '';   // X7
    applySixKeyInput(true);   // the Settings checkbox is gone (F9 E1, Paul 9 Oct): the toolbar's six-key button is the one control, so an old saved "sixKeyInput: false" no longer hides it

    syncConnectionControls(settings.connectionType);
    updateGraphicsSupportUI();
    updateBrailleTabsVisibility(autoSwitch);
    applyDocOptionsToUI();
  }

  // ---- Templates (X1; Paul, 1 Nov 2026; web/templates.mjs holds the rules, web/settings-panes.mjs the controls) ----
  // A document is opened (or the page starts). A document Emboss saved under a template (model.template) reopens with the settings it was saved with:
  // the template of that name becomes the active one ("(modified)" if the values differ), or "NAME (from document)" when nobody here has that name. The
  // document's own Braille formatting options are in the file already and are authoritative, even when there are none. A document with no template
  // and no options of its own - an import, a new document - starts with the active template's document part. Returns a sentence to announce (or '').
  async function applyOpenedTemplate(model) {
    try {
      if (model && model.template) {
        const r = adoptDocumentTemplate(model.template, loadedDocInfo.options || {}, settings);
        if (!r) return '';
        if (r.settings) {
          const patch = settingsPatch({ settings: r.settings, contractions: r.contractions }, settings);
          patch.recentCodes = [patch.brailleCode, ...(Array.isArray(settings.recentCodes) ? settings.recentCodes : []).filter((id) => id !== patch.brailleCode)].slice(0, 5);
          setSettings(saveSettings(patch));
          clearTranslationCache();
          applySettingsToUI();
          await activateTable();
        }
        return r.status === 'known'
          ? tOr('templates.opened_known', 'This document was made with the template “{name}”; its settings are in force.').replace('{name}', r.template.name)
          : tOr('templates.opened_from_document', 'This document was made with the template “{name}”, which is not on this computer. Its settings are in force; Settings, Advanced, Template, Save as keeps them.').replace('{name}', r.template.name);
      }
      if (!Object.keys(loadedDocInfo.options || {}).length) {
        const part = activeDocPart(settings);
        if (Object.keys(part).length) { replaceLoadedDocInfo({ ...loadedDocInfo, options: docPatch(part, loadedDocInfo.options) }); applyDocOptionsToUI(); }
      }
      // A NEW document (the page starting with no document) is given the active template's producer fields (agency, place, ...); opening a document
      // never changes its producer fields (Paul, 2 Nov 2026).
      if (!model) {
        const options = producerPatch(activeProducer(settings), loadedDocInfo.options);
        if (JSON.stringify(options) !== JSON.stringify(loadedDocInfo.options || {})) replaceLoadedDocInfo({ ...loadedDocInfo, options });
      }
    } catch (e) { console.warn('the document\'s template could not be applied:', e); }
    return '';
  }

  // ---- Settings dialog: "Braille formatting options" (document-level BANA_DOC_OPTIONS, nimas-export.mjs) ----
  // Unlike the rest of the Settings dialog (persisted to localStorage as `settings`), these ride on
  // loadedDocInfo.options — the current DOCUMENT's own options, read by getLexicalModel's
  // `Object.assign(model, loadedDocInfo.options)` and so carried through save/reload like any other field.
  // The controls are built from format/field-registry.mjs (buildFieldControls) and read / written through its CODECS:
  // docBool (on = true), docOff (a default-on rule: only an explicit false is kept), docText (trimmed text, optional pattern).
  const DOC_OPT_CONTROLS = groupControlIds(FIELD_GROUPS.find((g) => g.id === 'docOptionsGroup')).map(controlById).filter(Boolean);
  function applyDocOptionsToUI() {
    const o = loadedDocInfo.options || {};
    for (const ctl of DOC_OPT_CONTROLS) {
      const el = $id(ctl.id);
      if (!el) continue;
      const v = FIELD_CODECS[ctl.codec].read(o[ctl.field], ctl);
      if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
    }
  }
  // Called live on every control's change: mutates loadedDocInfo.options in place (so a document loaded moments ago,
  // or one about to be saved, always reflects what is on screen) and marks the document dirty, same as any other edit.
  // A value that fails its pattern (the line indicator) is reported under the control and not saved.
  function saveDocOptionFromUI(ctl) {
    const el = $id(ctl.id);
    if (!el) return;
    const res = FIELD_CODECS[ctl.codec].write(el.type === 'checkbox' ? el.checked : el.value.trim(), ctl);
    const statusEl = ctl.statusId ? $id(ctl.statusId) : null;
    if (res.err) { if (statusEl) statusEl.textContent = t(res.err); el.focus(); return; }
    if (statusEl) statusEl.textContent = '';
    const opts = { ...(loadedDocInfo.options || {}) };
    if (res.value === undefined) delete opts[ctl.field]; else opts[ctl.field] = res.value;
    replaceLoadedDocInfo({ ...loadedDocInfo, options: opts });
    setContentChangedSinceClean(true);
    clearTranslationCache();
    scheduleRender();
  }
  (function initDocOptionsGroup() {
    for (const ctl of DOC_OPT_CONTROLS) $id(ctl.id)?.addEventListener('change', () => saveDocOptionFromUI(ctl));
    bindDocumentPane($id('settingsDialog'));   // R4 (fable-review-11nov.md, Paul, 11 Nov 2026: stage 2): the options under their headings, the document's standard only, and the filter box
  })();
  return { syncConnectionControls, applySettingsToUI, applyOpenedTemplate, applyDocOptionsToUI };
}
