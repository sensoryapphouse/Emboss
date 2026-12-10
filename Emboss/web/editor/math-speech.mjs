// Equation speech in the editor (F12-5, Paul, 10 Dec 2026): the words said for an equation are MathCAT's (the same engine that brailles it), in the language of
// the voice that speaks, English where MathCAT has no speech rules for that language. Used for the equation's accessible name, Read aloud, the explanation bar and
// the formula list. The old sources (SumIt's speech engine, MathLive's English-only convertLatexToSpeakableText) remain only as the fallback when MathCAT cannot
// speak an equation (not loaded yet, or an equation it rejects). Speech never touches the braille: see engine/maths-core.mjs (speakLatex) and tests/maths_speech.test.mjs.
import * as maths from '/engine/maths.mjs';
import { getLocale } from '/web/i18n.mjs';

/** The words MathCAT says for a LaTeX equation in a language tag ('fr-FR'); '' if it cannot (not ready, rejected). Cached per LaTeX + language in the engine. */
const known = new Map();      // language tag + LaTeX -> the words, for cachedMathCatSpeech (the engine's own cache cannot be asked without speaking)
export function mathCatSpeech(latex, language) {
  if (!maths.isMathsReady()) return '';
  const lang = language || pageSpeechLanguage(), l = String(latex || '');
  try {
    const said = maths.speakLatex(l, lang) || '';
    if (said) { if (known.size > 2000) known.clear(); known.set(lang + '\u0000' + l, said); }
    return said;
  } catch { return ''; }
}
/** The words if this equation has been spoken in this language before, else '' - never speaks (a few hundred a frame must not cost 2 ms each). */
export function cachedMathCatSpeech(latex, language) { return known.get((language || pageSpeechLanguage()) + '\u0000' + String(latex || '')) || ''; }

/** The language of the page's own words (the interface language), for a name no voice is speaking yet: a screen reader's. */
export function pageSpeechLanguage() {
  try { return getLocale() || document.documentElement.lang || 'en'; } catch { return 'en'; }
}

/** Resolves when MathCAT is loaded (so names made before it was can be made again). */
export const mathCatReady = () => maths.whenMathsReady();
export const mathCatReadyNow = () => maths.isMathsReady();
