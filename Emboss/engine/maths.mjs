// Browser maths engine: MathML -> braille via MathCAT (WASM), mapped to BRF ASCII.
// UKAAF mode -> UEB (Technical) maths; BANA mode -> Nemeth.
// Since audit batch S5b this file is only the browser bootstrap (loading the web WASM build of MathCAT and calling it); every pure step -
// the preparation of the MathML, the Nemeth code-switch wrap, empty-input detection, the rejected-equation contract (S2b), matrix row
// clean-up, LaTeX and segment entry points - is in ./maths-core.mjs, which the Node test wrapper (format/node-maths-helper.mjs) shares.
import init, { mathml_to_braille, mathml_to_speech, speak_set_preference } from '/engine/mathcat/pkg-web/emboss_mathcat.js';
import { createMathsEngine, cleanMathCatBraille, isEmptyMathML } from './maths-core.mjs';   // relative: resolves the same in the browser (/engine/maths-core.mjs) and in Node

let ready = false;
let callSpeech = mathml_to_speech, setSpeechPref = speak_set_preference;   // F12-5: equation speech, of the same live instance
let callBraille = mathml_to_braille;    // the live instance's entry point; replaced by a fresh instance's after a MathCAT panic (R12)

// R12 (11 Nov 2026): a MathCAT panic is a WebAssembly trap ("unreachable") and the instance is dead afterwards - every later equation is
// rejected too - so a fresh instance is made at once, before the next call. The glue file (emboss_mathcat.js) keeps its instance in module
// state and returns early if it already has one, so a second copy of the glue is imported under another URL (?fresh=N: the same file, so a
// separate module, and the service worker ignores the query) and given the already compiled module: initSync makes the instance
// synchronously, which the (synchronous) braille call needs. The spare copy and the compiled module are made in the background after the
// engine starts; a second panic before the next spare is ready leaves the engine as it was (the equation is still rejected, with the reason).
const GLUE_URL = '/engine/mathcat/pkg-web/emboss_mathcat.js';
const WASM_URL = '/engine/mathcat/pkg-web/emboss_mathcat_bg.wasm';
let compiledModule = null, spareGlue = null, spareCount = 0;

async function prepareSpare() {
  try {
    if (!compiledModule) compiledModule = await WebAssembly.compile(await (await fetch(WASM_URL)).arrayBuffer());
    spareGlue = await import(`${GLUE_URL}?fresh=${++spareCount}`);
  } catch (e) {
    console.warn('MathCAT spare instance could not be prepared (a panic would not be recovered from):', e);
  }
}

function restartMathCat() {
  if (!spareGlue || !compiledModule) throw new Error('no spare MathCAT instance is ready');
  const glue = spareGlue;
  spareGlue = null;
  glue.initSync({ module: compiledModule });
  callBraille = glue.mathml_to_braille;
  callSpeech = glue.mathml_to_speech; setSpeechPref = glue.speak_set_preference;
  prepareSpare();                       // the next spare, in the background
}

let readyWaiters = [];
// F12-5: resolves when the engine is ready (callers that name an equation in words call this to name it again with MathCAT's speech once it is).
export const whenMathsReady = () => ready ? Promise.resolve() : new Promise((res) => readyWaiters.push(res));

export async function initMaths() {
  if (ready) return;
  await init();                         // fetches emboss_mathcat_bg.wasm (rules embedded)
  ready = true;
  const w = readyWaiters; readyWaiters = []; for (const r of w) { try { r(); } catch { /* */ } }
  setTimeout(prepareSpare, 0);          // after the caller's own work has started
}

export const isMathsReady = () => ready;

const engine = createMathsEngine({
  callMathCat: (mathml, code) => callBraille(mathml, code),
  isReady: () => ready,
  getTemml: () => globalThis.temml,       // vendored, loaded via <script>
  resetEngine: restartMathCat,
  callSpeech: (mathml) => callSpeech(mathml),
  setSpeechLanguage: (lang) => setSpeechPref('Language', lang),
  setSpeechPreference: (name, value) => setSpeechPref(name, value),   // F12-5: the short style (SimpleSpeak, Terse)
});

// Re-exported for the callers and tests that import them from this module.
export { isEmptyMathML, cleanMathCatBraille };
export const { mathmlToBrf, latexToBrf, mathToBrf, speakMathml, speakLatex } = engine;   // speakLatex(latex, language) / speakMathml(mathml, language): F12-5, '' when MathCAT cannot
export { resolveSpeechLanguage, SPOKEN_LANGUAGES } from './maths-core.mjs';
