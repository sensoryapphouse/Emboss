// The parse-warning banner (#parseWarningBanner: notices and errors from opening a file) and the plain symbols notice (#symbolNoticeBanner, Transcriber tools
// off), moved out of editor.mjs unchanged (R33 step 2, Paul's decision D-R7, 13 Nov 2026). Their private state (the dismissed symbol set, the notice's items, the
// untranslatable characters seen so far) lives here. createNotices() is handed:
//   editor, $getRoot, $createParagraphNode, $createTextNode, $isHeadingNode   the Lexical editor and node helpers (adding the explaining paragraph)
//   transcriberToolsOn, clearTranslationCache, scheduleRender, announce, t     editor.mjs helpers; scheduleRender is a const defined in editor.mjs, so an arrow function
// It returns showParseWarning, hideParseWarning (import, load and recovery paths) and updateSymbolNotice (the render's model pass and the Transcriber-tools switch).
// createNotices is called once, where this code used to sit in editor.mjs, so its three click listeners register at the same place in start-up.
import { collectSpecialSymbols, symbolMeaning } from '/format/document.mjs';

const $id = (id) => document.getElementById(id);

export function createNotices({ editor, $getRoot, $createParagraphNode, $createTextNode, $isHeadingNode, transcriberToolsOn, clearTranslationCache, scheduleRender, announce, t }) {
  // ---- Parse Warning Callout Banner ----
  const parseWarningBanner = $id('parseWarningBanner');
  const parseWarningText = $id('parseWarningText');
  const parseWarningClose = $id('parseWarningClose');

  // `isError` (a hard failure — the file could not be read at all) swaps the banner's amber
  // "Notice" styling and label for a red "Error" one and makes it an assertive live region, so a
  // screen reader announces it immediately rather than waiting to be discovered like a notice.
  function showParseWarning(msg, isError = false) {
    if (parseWarningBanner && parseWarningText) {
      parseWarningText.textContent = msg;
      parseWarningBanner.hidden = false;
      // .is-error swaps the amber "Notice" label/styling for a red "Error" one (CSS: .notice-label
      // / .error-label) and switches the live region from polite (status) to assertive (alert) so
      // a hard load failure interrupts and is announced immediately, unlike an ordinary notice.
      parseWarningBanner.classList.toggle('is-error', !!isError);
      parseWarningBanner.setAttribute('role', isError ? 'alert' : 'status');
    }
  }
  function hideParseWarning() {
    if (parseWarningBanner) parseWarningBanner.hidden = true;
  }
  if (parseWarningClose) parseWarningClose.addEventListener('click', hideParseWarning);

  // ---- Plain notice about symbols a reader may not know (Transcriber tools off) ----
  // Paul's decision (docs/transcriber-tools-setting.md): ordinary users are still told about odd symbols. When the
  // document uses a special symbol (collectSpecialSymbols: a sub-level or non-dot bullet, a literal braille symbol) or a
  // print character with no braille equivalent (the formatter's o.untranslatable, F-213) and Transcriber tools is off,
  // a dismissible notice offers to add ONE ordinary paragraph explaining them -- no formal Special Symbols page. A document
  // with its own Special Symbols page explains them already. Dismissing (or adding the line) hides the notice until the
  // set of symbols changes. It never changes the braille of anything else.
  const seenUntranslatable = new Map();   // char -> code point; a render that reuses cached blocks does not report them again
  let symbolNoticeDismissed = null;       // signature of the symbol set the user dismissed or explained
  let symbolNoticeItems = [];
  function symbolNoticeList(model, fo) {
    const blocks = model && Array.isArray(model.blocks) ? model.blocks : [];
    if (blocks.some((b) => b && b.type === 'sympage')) return [];
    const out = [];
    let found = [];
    try { found = collectSpecialSymbols(blocks, fo || {}); } catch (err) { console.warn('symbol notice', err); }
    // `description` must be forwarded: a 'typeform' entry (hyperlink, F-233, or strikethrough,
    // UEB 9.5.1) has no `print`/`name` of its own — symbolMeaning falls through to '' without it,
    // silently dropping the notice's wording for both (task requirement: this notice must name
    // them, same as the Special Symbols page does).
    for (const e of found) out.push({ print: String(e.print ?? '').trim(), meaning: symbolMeaning({ print: e.print, name: e.name, description: e.description }) });
    for (const u of (fo && fo.untranslatable) || []) if (u && u.char) seenUntranslatable.set(u.char, u.codePoint);
    if (seenUntranslatable.size) {
      const json = JSON.stringify(blocks);
      // PROVISIONAL wording (Emboss's own; no transcriber-approved text yet).
      for (const [ch] of seenUntranslatable) if (json.includes(ch)) out.push({ print: ch, meaning: 'a print symbol with no braille equivalent, shown as a full cell' });
    }
    return out;
  }
  // The explaining line, e.g. "Symbols used: □ hollow square bullet; ▲ triangle bullet." PROVISIONAL wording, built from
  // the formatter's own symbolMeaning (the Special Symbols page's wording) until transcribers give theirs.
  function symbolNoticeLine(items) {
    const lower = (x) => (x ? x.charAt(0).toLowerCase() + x.slice(1) : '');
    const parts = items.map((i) => (i.print && i.meaning && i.meaning.toLowerCase() !== i.print.toLowerCase() ? `${i.print} ${lower(i.meaning)}` : (i.print || lower(i.meaning))));
    return `Symbols used: ${parts.join('; ')}.`;
  }
  const symbolNoticeSig = (items) => items.map((i) => `${i.print}\u0001${i.meaning}`).join('\u0002');
  function updateSymbolNotice(model, fo) {
    const banner = $id('symbolNoticeBanner');
    if (!banner) return;
    const items = transcriberToolsOn() ? [] : symbolNoticeList(model, fo);
    symbolNoticeItems = items;
    const show = items.length > 0 && symbolNoticeSig(items) !== symbolNoticeDismissed;
    if (show) {
      const txt = $id('symbolNoticeText');
      // Each symbol with its name (feedback 30 Sep item 7, Paul, 1 Oct: "■ - ○" alone did not say what they were).
      const lower = (x) => (x ? x.charAt(0).toLowerCase() + x.slice(1) : '');
      const named = items.map((i) => (i.print && i.meaning && i.meaning.toLowerCase() !== i.print.toLowerCase() ? `${i.print} ${lower(i.meaning)}` : (i.print || lower(i.meaning)))).join(', ');
      if (txt) txt.textContent = t('app.symbol_notice.text', { symbols: named });
    }
    banner.hidden = !show;
  }
  function addSymbolExplanation() {
    const items = symbolNoticeItems;
    if (!items.length) return;
    const line = symbolNoticeLine(items);
    editor.update(() => {
      const root = $getRoot();
      const p = $createParagraphNode();
      p.append($createTextNode(line));
      const first = root.getFirstChild();
      // After a leading title heading (so the document still opens with its title); otherwise at the very start.
      if (first && $isHeadingNode(first)) first.insertAfter(p);
      else if (first) first.insertBefore(p);
      else root.append(p);
    });
    symbolNoticeDismissed = symbolNoticeSig(items);
    const banner = $id('symbolNoticeBanner'); if (banner) banner.hidden = true;
    clearTranslationCache();
    scheduleRender();
    announce(t('app.symbol_notice.added'));
  }
  $id('symbolNoticeAdd')?.addEventListener('click', addSymbolExplanation);
  $id('symbolNoticeClose')?.addEventListener('click', () => {
    symbolNoticeDismissed = symbolNoticeSig(symbolNoticeItems);
    const banner = $id('symbolNoticeBanner'); if (banner) banner.hidden = true;
  });
  return { showParseWarning, hideParseWarning, updateSymbolNotice };
}
