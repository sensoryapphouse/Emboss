// The maths engine's pure steps, shared by the browser wrapper (engine/maths.mjs) and the Node test wrapper (format/node-maths-helper.mjs).
// Audit batch S5b (15 Oct 2026, "Maths in Node checks differs from maths in the product"): the two wrappers used to prepare the MathML and
// tidy the braille separately, so the parity check and the corpus braille'd maths differently from the product (a BANA number lacked the
// Nemeth code-switch wrap, an empty equation was a stray cell). Now everything except loading MathCAT and calling it lives here; the two
// wrappers differ only in how they bootstrap MathCAT and what they pass to createMathsEngine as `callMathCat`.
//
// No import of MathCAT here, and only relative imports: this file loads unchanged in the browser (/engine/maths-core.mjs) and in Node.
import { unicodeBrailleToBrf } from './brf-ascii.mjs';
import { spacingAccentsInMathML, repairMathLiveScripts, uebFunctionSpaceInMathML, limitMathMLNesting, tidyMathMLForBraille, isEmptyMathML, mathRejectedError } from '../input/omml.mjs';

// UKAAF mode -> UEB (Technical) maths; BANA mode -> Nemeth. The wrappers' callers say 'nemeth' or 'bana' for Nemeth, anything else is UEB.
export function mathCodeForMode(mode) {
  return (mode === 'nemeth' || mode === 'bana') ? 'Nemeth' : 'UEB';
}

// BANA "UEB with Nemeth" code-switch (a Nemeth passage embedded in a UEB/print
// document): opening Nemeth Code indicator ⠸⠩ (dots 4-5-6, dots 1-4-6) then a
// space, the Nemeth braille, a space, then the terminator ⠸⠱ (dots 4-5-6,
// dots 1-5-6). Per the BANA "Nemeth Code within UEB Contexts" guidance. UEB maths
// needs no wrap: MathCAT already emits the UEB grade-1 switch (⠰⠰⠰ … ⠰⠄).
export const NEMETH_OPEN = '⠸⠩ ';   // ⠸⠩ + space
export const NEMETH_CLOSE = ' ⠸⠱'; // space + ⠸⠱

// ---- Empty MathML (audit E-3) ----
// An equation with no content in print is nothing in braille (no ⠿/⠬ wrapper): isEmptyMathML lives in input/omml.mjs; re-exported here
// (and from engine/maths.mjs) for the callers and tests that import it from the maths modules.
export { isEmptyMathML };

// ---- MathCAT output clean-up (audit E-1) ----
// MathCAT's Nemeth rules mark the start of every matrix row after the first
// with U+28CD (⣍, dots 1-3-4-7-8) — an 8-dot cell that no 6-dot BRF map can
// represent; brf-ascii.mjs masks it to dots 1-3-4 and an `M` appeared inside
// the matrix. Rows must go on separate braille lines, so the separator becomes
// a newline (dropping the braille blank MathCAT puts before it, which would
// otherwise trail the line); wrapCells / segmentsToBraille already split
// braille on '\n'. The full spatial layout (enlarged brackets down each row)
// is a formatter concern, not done here.
//
// Any OTHER dots-7/8 cell (U+2840–U+28FF) is unexpected — MathCAT uses the
// upper dots only for internal markers — so it is reported once per
// translation, naming the code point(s), and the cell is reduced to its 6-dot
// part rather than silently masked.
const NEMETH_ROW_SEP_RE = /[⠀ ]*⣍[⠀ ]*/g;   // U+2800 = braille blank
const EIGHT_DOT_RE = /[⡀-⣿]/g;                  // any cell with dot 7 or 8 set
export function cleanMathCatBraille(braille) {
  let s = braille.replace(NEMETH_ROW_SEP_RE, '\n');
  if (EIGHT_DOT_RE.test(s)) {
    const seen = new Set();
    s = s.replace(EIGHT_DOT_RE, (ch) => {
      const cp = ch.codePointAt(0);
      seen.add('U+' + cp.toString(16).toUpperCase());
      return String.fromCharCode(0x2800 + (cp & 0x3f));
    });
    console.warn(`MathCAT emitted unexpected dots-7/8 braille cell(s) ${[...seen].join(', ')}; dots 7/8 stripped for 6-dot output`);
  }
  return s;
}

// The MathML as MathCAT is given it, for the code ('UEB' | 'Nemeth'): tidy (a bare editor fragment / loose text, as a save would write it, A89);
// a combining accent in an <mo> -> its spacing form (#44: MathCAT has no braille for the combining one); nesting MathCAT cannot take (about
// 4 times the time per level of a script nested in a script base) flattened first (A89 step 4); MathLive's function-application mark inside
// a script, and its primes, repaired (f'(x) was rejected; 11 Nov 2026); and UEB's space before a function after a script ending in a
// letter (A84), for every reader.
export function prepareMathMLForCode(mathml, code) {
  const prepared = limitMathMLNesting(repairMathLiveScripts(spacingAccentsInMathML(tidyMathMLForBraille(mathml))));
  return code === 'UEB' ? uebFunctionSpaceInMathML(prepared) : prepared;
}

// Builds the maths entry points around one MathCAT caller.
//   callMathCat(mathml, code) -> the unicode braille string, or a string starting 'ERROR:' (a throw is the same as that). Only this and
//   isReady differ between the browser (the web WASM build) and Node (the CommonJS build of the same MathCAT).
//   isReady() -> boolean; while it is false every translation throws 'maths engine not initialised'.
//   getTemml() -> the Temml library for LaTeX segments, or null (browser: globalThis.temml, vendored and loaded via <script>).
//   resetEngine() -> (optional) starts a fresh MathCAT instance. Called, synchronously, after MathCAT trapped (see isMathCatTrap).
//
// R12 (11 Nov 2026): a MathCAT panic is a WebAssembly trap ("RuntimeError: unreachable"; Rust is built with panic=abort), and the instance is
// DEAD afterwards: its stack and locks are left as they were at the panic, so every later call - UEB too - traps again (the formula test saw
// 378 of 407 equations fail after one panic, in a page that had met \dots in Nemeth). So after a trap the wrappers start a new instance
// before the next call. And MathML holding an <merror> (MathLive's \dots; TeX Temml could not read) is never given to MathCAT: in Nemeth
// it panics, and in UEB it brailles the words "UNKNOWN MATH ML ELEMENT".
const MERROR_RE = /<(?:[\w.-]+:)?merror\b/;
// R12a: MathLive writes <mo>undefined</mo> for \widehat and \widetilde; MathCAT would braille the word. Such a token is rejected like an merror.
const UNDEFINED_TOKEN_RE = /<(?:[\w.-]+:)?(?:mi|mo|mn|mtext|ms)\b[^>]*>\s*undefined\s*<\/(?:[\w.-]+:)?(?:mi|mo|mn|mtext|ms)>/;
export function isMathCatTrap(e) {
  return (typeof WebAssembly !== 'undefined' && e instanceof WebAssembly.RuntimeError) || /^(?:RuntimeError:\s*)?(?:unreachable|memory access out of bounds|divide by zero|integer overflow|call stack exhausted|table index is out of bounds|indirect call)/i.test(String((e && e.message) || e));
}
// ---- Equation SPEECH (F12-5, Paul, 10 Dec 2026) ----
// MathCAT speaks as well as brailles (the same embedded rules). The language of the speech follows the voice that is speaking, and, as in Translate
// (Translate/verify.mjs SPOKEN_LANGUAGES), is VALIDATED here, not trusted: MathCAT accepts a language code it does not have (set_preference('Language', 'xx')
// reports success) and then speaks another language's rules. So only the languages this build was heard to speak in their own words are used; anything
// else gets English. 'id' is left out as in Translate: at Terse its square root speaks no word at all (daisy/MathCAT#668). Same list as Translate's.
export const SPOKEN_LANGUAGES = new Set(['en', 'es', 'fr', 'de', 'el', 'fi', 'hu', 'nb', 'pl', 'ru', 'sv', 'vi', 'zh']);
/** The language MathCAT is given for a voice's (or the page's) language tag, e.g. 'fr-CA' -> 'fr'; English when MathCAT has no rules for it. */
export function resolveSpeechLanguage(language) {
  const two = String(language || '').slice(0, 2).toLowerCase();
  return SPOKEN_LANGUAGES.has(two) ? two : 'en';
}
const SPEECH_CACHE_MAX = 2000;

export function createMathsEngine({ callMathCat, isReady, getTemml, resetEngine, callSpeech, setSpeechLanguage, setSpeechPreference }) {
  const restartMathCatInstance = resetEngine;
  if (restartMathCatInstance) resetEngine = () => { speechLang = null; return restartMathCatInstance(); };   // a fresh instance has MathCAT's default speech language
  // Convert a MathML string to BRF-ASCII braille for the given mode/mathCode.
  // Returns '' only for an equation that is genuinely empty in print. An equation with content that MathCAT cannot translate THROWS
  // (audit batch S2b, item 11): an error marker cell in the braille would be indistinguishable from real maths to the reader, and an
  // empty string was taken by the formatter for "nothing here", so the equation vanished with no warning. The error is marked
  // `mathRejected`; the formatter puts the transcriber's note "Equation could not be read" in its place and raises a warning.
  function mathmlToBrf(mathml, mode) {
    if (!isReady()) throw new Error('maths engine not initialised');
    const code = mathCodeForMode(mode);
    if (isEmptyMathML(mathml)) return '';              // nothing in print → nothing in braille (no ⠿/⠬ wrapper)
    if (UNDEFINED_TOKEN_RE.test(mathml)) throw mathRejectedError('the equation holds a token whose text is "undefined" (MathLive could not convert part of its source)');
    if (MERROR_RE.test(mathml)) throw mathRejectedError('the equation holds an error element (MathML merror): its source could not be read');
    let braille;
    try {
      braille = callMathCat(prepareMathMLForCode(mathml, code), code);
    } catch (e) {
      console.warn('MathCAT translation error (equation rejected):', e);
      if (resetEngine && isMathCatTrap(e)) {
        try { resetEngine(); } catch (re) { console.warn('MathCAT could not be restarted after a trap:', re); }
      }
      throw mathRejectedError((e && e.message) || e);
    }
    if (typeof braille !== 'string' || braille.startsWith('ERROR:')) {
      console.warn('MathCAT translation failed (equation rejected):', braille);
      throw mathRejectedError(braille);
    }
    braille = cleanMathCatBraille(braille);
    if (!braille.trim()) return '';                    // degenerate MathML → nothing (not an empty Nemeth wrapper)
    if (code === 'Nemeth') braille = NEMETH_OPEN + braille + NEMETH_CLOSE;
    return unicodeBrailleToBrf(braille);
  }

  // Convert a LaTeX string to BRF-ASCII braille for the given mode, via Temml (LaTeX -> MathML). Callers may pass their own `temml`.
  function latexToBrf(latex, mode, temmlLib) {
    const temml = temmlLib || (getTemml && getTemml());
    if (!temml) throw new Error('temml not available');
    const mathml = temml.renderToString(latex, { throwOnError: false });
    return mathmlToBrf(mathml, mode);
  }

  // Single entry point for a maths segment/block: { mathml } and/or { latex }.
  // PREFER MathML — it's canonical and needs no Temml. The editor and the docx path
  // both supply mathml (the editor converts LaTeX→MathML via MathLive), and a segment
  // carrying BOTH must NOT take the Temml path: Temml isn't loaded in the editor, so it
  // would throw and the equation would be silently dropped by the formatter. Fall back
  // to LaTeX (via Temml) only when there is no MathML (e.g. md/txt `$…$` input).
  function mathToBrf(seg, mode) {
    if (!seg) throw new Error('mathToBrf: missing segment');
    if (seg.mathml != null) return mathmlToBrf(seg.mathml, mode);
    if (seg.latex != null) return latexToBrf(seg.latex, mode);
    throw new Error('mathToBrf: segment has neither mathml nor latex');
  }

  // ---- speech ----
  // callSpeech(mathml) -> the words (or 'ERROR: ...'); setSpeechLanguage(code) -> '' or 'ERROR: ...'. Speech touches no braille preference: MathCAT's braille call
  // sets its own BrailleCode every time, and the only thing set here is the speech Language. Switching language makes MathCAT reload its rules (~17 ms against
  // ~2 ms for a speech), so the language is set only when it changes and not put back after every equation; the tests prove the braille is the same in every language.
  let speechLang = null;                // the language the live MathCAT instance is set to; null = its own default (a fresh instance)
  // F12-5 (Paul, 10 Dec 2026: "Yes, short"): the short style, SimpleSpeak at Terse, as Translate speaks (Translate/verify.mjs). Set with the
  // language (after it: a language change reloads the rules) through the same setter, which takes (name, value) when it can.
  const SPEECH_STYLE = [['SpeechStyle', 'SimpleSpeak'], ['Verbosity', 'Terse']];
  const speechCache = new Map();        // language + LaTeX/MathML -> words (only successes)
  function speakMathml(mathml, language) {
    if (!callSpeech || !isReady() || typeof mathml !== 'string' || isEmptyMathML(mathml)) return '';
    if (UNDEFINED_TOKEN_RE.test(mathml) || MERROR_RE.test(mathml)) return '';       // as for braille: never given to MathCAT
    const lang = resolveSpeechLanguage(language);
    const key = lang + '\u0000' + mathml;
    if (speechCache.has(key)) return speechCache.get(key);
    let said = '';
    try {
      if (speechLang !== lang) {
        const err = setSpeechLanguage ? setSpeechLanguage(lang) : '';
        if (err) return '';
        if (setSpeechPreference) for (const [name, value] of SPEECH_STYLE) setSpeechPreference(name, value);
        speechLang = lang;
      }
      const r = callSpeech(limitMathMLNesting(repairMathLiveScripts(tidyMathMLForBraille(mathml))));
      said = (typeof r === 'string' && !/^ERROR/i.test(r)) ? r.replace(/\s+/g, ' ').trim() : '';
    } catch (e) {
      console.warn('MathCAT speech error:', e);
      if (resetEngine && isMathCatTrap(e)) { try { resetEngine(); } catch { /* */ } }
      return '';
    }
    if (said) {
      if (speechCache.size >= SPEECH_CACHE_MAX) speechCache.clear();
      speechCache.set(key, said);
    }
    return said;
  }
  // The words for a LaTeX equation in a language ('' if MathCAT cannot: the caller then falls back). Cached per LaTeX + language.
  function speakLatex(latex, language, temmlLib) {
    if (!callSpeech || !isReady() || typeof latex !== 'string' || !latex.trim()) return '';
    const lang = resolveSpeechLanguage(language);
    const key = 'L' + lang + '\u0000' + latex;
    if (speechCache.has(key)) return speechCache.get(key);
    const temml = temmlLib || (getTemml && getTemml());
    if (!temml) return '';
    let said = '';
    try {
      const mathml = temml.renderToString(latex, { throwOnError: false });
      said = /temml-error/.test(mathml) ? '' : speakMathml(mathml, lang);
    } catch { said = ''; }
    if (said) { if (speechCache.size >= SPEECH_CACHE_MAX) speechCache.clear(); speechCache.set(key, said); }
    return said;
  }

  return { mathmlToBrf, latexToBrf, mathToBrf, speakMathml, speakLatex };
}
