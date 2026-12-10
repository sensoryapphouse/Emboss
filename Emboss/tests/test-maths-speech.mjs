// F12-5 (a, b), Paul, 10 Dec 2026: Emboss speaks an equation with MathCAT's speech (the engine that brailles it), not MathLive's English-only words,
// in the language of the voice that is speaking, English where MathCAT has no speech rules for that language. Speech never changes the braille.
//
//   - an equation picture's accessible name is MathCAT's speech (the short style, SimpleSpeak at Terse: "fraction, x squared, over 3, end fraction"), in the interface language;
//   - Read aloud speaks the equation with MathCAT's words (speechSynthesis stubbed to capture the text, as test-readaloud-highlight.mjs);
//   - a French or German voice gives French or German, a voice in a language MathCAT lacks (Dutch) gives English;
//   - the braille of the equation (UEB and Nemeth, through the page's own engine) is identical before and after speaking in every language,
//     and the document's braille is unchanged by reading it aloud.
// The headless part (the speech function, the language fallback, the cache, braille identity) is tests/maths_speech.test.mjs.
//
// Usage: node Emboss/scripts/serve.mjs 8501 &   then   EMBOSS_ENGINE=chrome|webkit|firefox node Emboss/tests/test-maths-speech.mjs 8501
// run-all-tests.mjs lists it as "browser (not run)".
import { launchBrowser, ENGINE, LABELS } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const BASE = `http://localhost:${PORT}`;
const engine = LABELS[ENGINE];
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail !== '' ? ': ' + JSON.stringify(detail).slice(0, 700) : ''}`); }
};

// text, a fraction (MathLive says "x squared over 3"; MathCAT, short style since F12-5 (Paul, 10 Dec 2026: "Yes, short"), "fraction, x squared, over 3, end fraction"), text
const DOC = '<html><body><p>Before.</p><p>Here <math><mfrac><msup><mi>x</mi><mn>2</mn></msup><mn>3</mn></mfrac></math> there.</p><p>After.</p></body></html>';

// a hand-driven speech engine with named voices
const STUB = (voices) => {
  const st = { q: [], cur: null, spoken: [] };
  window.__sp = st;
  class U { constructor(t) { this.text = t; this.rate = 1; this.voice = null; } }
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: U, configurable: true, writable: true });
  const vs = voices.map((v) => ({ name: v.name, voiceURI: v.name, lang: v.lang, default: false, localService: true }));
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: { speak(u) { st.q.push(u); }, cancel() { st.q = []; st.cur = null; }, pause() {}, resume() {}, getVoices() { return vs; }, addEventListener() {}, removeEventListener() {}, speaking: false, pending: false, paused: false },
  });
  st.start = () => { st.cur = st.q.shift() || null; if (!st.cur) return null; st.spoken.push(st.cur.text); st.cur.onstart && st.cur.onstart({}); return st.cur.text; };
  st.end = () => { const u = st.cur; st.cur = null; u && u.onend && u.onend({}); };
};
const VOICES = [{ name: 'Test English', lang: 'en-GB' }, { name: 'Test French', lang: 'fr-FR' }, { name: 'Test German', lang: 'de-DE' }, { name: 'Test Dutch', lang: 'nl-NL' }];

const browser = await launchBrowser({ args: ['--no-sandbox'] });
const errors = [];
async function openEditor({ voice = 'Test English', uiLanguage = 'en', query = '?mathpics=1' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 }, locale: 'en-US' });
  await ctx.addInitScript((s) => { try { localStorage.setItem('emboss-settings', JSON.stringify(s)); } catch {} }, { simpleMode: false, mode: 'bana', grade: 'g2', cells: 40, lines: 25, uiLanguage, ttsVoice: voice });
  await ctx.addInitScript(STUB, VOICES);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/web/editor/index.html${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.importFile === 'function' && typeof window.lastBrf === 'string' && window.lastBrf.length > 0, null, { timeout: 60000 });
  await page.evaluate(async (h) => { window.markDocumentClean(); await window.importFile(new File([h], 'speech.html')); }, DOC);
  await page.waitForFunction(() => document.querySelectorAll('#editor .math-embed').length >= 1, null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  return { ctx, page };
}
const picName = (page) => page.evaluate(() => document.querySelector('#editor .math-pic')?.getAttribute('aria-label') || '');
// Read from the top: every utterance the reader asks for, answered at once, until it is done
async function readAloud(page) {
  await page.evaluate(() => { window.__sp.spoken.length = 0; document.getElementById('editor').focus(); });
  await page.click('#btnRead');
  await page.waitForFunction(() => window.__sp.q.length > 0, null, { timeout: 5000 });
  for (let i = 0; i < 40; i++) {
    const t = await page.evaluate(() => window.__sp.start());
    if (t == null) break;
    await page.evaluate(() => window.__sp.end());
    await page.waitForTimeout(30);
  }
  return page.evaluate(() => window.__sp.spoken.slice());
}
const mathCatBraille = (page) => page.evaluate(async () => {
  const m = await import('/engine/maths.mjs');
  const mathml = '<math><mfrac><msup><mi>x</mi><mn>2</mn></msup><mn>3</mn></mfrac><mo>+</mo><msqrt><mn>9</mn></msqrt></math>';
  return { ueb: m.mathmlToBrf(mathml, 'ukaaf'), nemeth: m.mathmlToBrf(mathml, 'bana') };
});

try {
  // ---------- the accessible name of an equation picture is MathCAT's speech
  {
    const { ctx, page } = await openEditor();
    await page.waitForFunction(() => /fraction, x squared, over 3/.test(document.querySelector('#editor .math-pic')?.getAttribute('aria-label') || ''), null, { timeout: 20000 }).catch(() => {});
    const name = await picName(page);
    ok(`${engine}: an equation picture is named with MathCAT's speech, not MathLive's`, /^Equation: .*fraction, x squared, over 3, end fraction/.test(name), name);
    ok(`${engine}: the name holds no LaTeX`, !/[\\{}^]/.test(name), name);
    await ctx.close();
  }
  // F12-5 (Paul, 10 Dec 2026: "Yes"): a live equation field is named with the speech too, and after an edit with the new words
  {
    const { ctx, page } = await openEditor({ query: '?mathpics=0' });
    const liveName = () => page.evaluate(() => document.querySelector('#editor math-field')?.getAttribute('aria-label') || '');
    await page.waitForFunction(() => /fraction, x squared, over 3/.test(document.querySelector('#editor math-field')?.getAttribute('aria-label') || ''), null, { timeout: 20000 }).catch(() => {});
    ok(`${engine}: a live equation field is named with MathCAT's speech`, /^Equation: .*fraction, x squared, over 3, end fraction/.test(await liveName()), await liveName());
    await page.evaluate(() => { const mf = document.querySelector('#editor math-field'); mf.value = '\\frac{y}{4}'; mf.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForTimeout(300);
    ok(`${engine}: ... and the name follows an edit once it is finished`, /y over 4/.test(await liveName()), await liveName());
    await ctx.close();
  }
  // the interface language is the language of the name; Dutch (no MathCAT rules) is English
  {
    const { ctx, page } = await openEditor({ uiLanguage: 'fr' });
    await page.waitForFunction(() => /fin de fraction/.test(document.querySelector('#editor .math-pic')?.getAttribute('aria-label') || ''), null, { timeout: 20000 }).catch(() => {});
    const name = await picName(page);
    ok(`${engine}: with the interface in French the picture's name is French MathCAT speech`, /fin de fraction/.test(name) && /au carré/.test(name), name);
    await ctx.close();
  }
  {
    const { ctx, page } = await openEditor({ uiLanguage: 'nl' });
    await page.waitForFunction(() => /fraction, x squared, over 3/.test(document.querySelector('#editor .math-pic')?.getAttribute('aria-label') || ''), null, { timeout: 20000 }).catch(() => {});
    const name = await picName(page);
    ok(`${engine}: with an interface language MathCAT has no rules for (Dutch) the name is English MathCAT speech`, /fraction, x squared, over 3/.test(name), name);
    await ctx.close();
  }

  // ---------- Read aloud, by the voice's language
  const expect = [
    ['Test English', /fraction, x squared, over 3, end fraction/, 'English'],
    ['Test French', /fraction, x au carré, sur 3, fin de fraction/, 'French'],
    ['Test German', /bruch, x quadrat, über 3, ende des bruchs/, 'German'],
    ['Test Dutch', /fraction, x squared, over 3, end fraction/, 'English (Dutch has no MathCAT rules)'],
  ];
  for (const [voice, re, label] of expect) {
    const { ctx, page } = await openEditor({ voice });
    const before = await page.evaluate(() => window.lastBrf);
    const bBefore = await mathCatBraille(page);
    const spoken = await readAloud(page);
    const eq = spoken.find((s) => /fraction|bruch|numer|zähler/i.test(s)) || '';
    ok(`${engine}: Read aloud with the ${voice} voice speaks the equation in ${label}`, re.test(eq), spoken);
    ok(`${engine}: ${voice}: the text around the equation is still read (${spoken.length} utterances)`, spoken.some((s) => /Before/.test(s)) && spoken.some((s) => /After/.test(s)), spoken);
    ok(`${engine}: ${voice}: the equation is not spoken as LaTeX or MathLive's words`, !/x squared over 3|\\frac|\^/.test(eq)   /* MathLive says "x squared over 3"; MathCAT's short style "fraction, x squared, over 3, end fraction" (F12-5) */, eq);
    const bAfter = await mathCatBraille(page);
    ok(`${engine}: ${voice}: the equation's braille is identical after speaking (UEB and Nemeth)`, bBefore.ueb === bAfter.ueb && bBefore.nemeth === bAfter.nemeth && bAfter.ueb.length > 3 && bAfter.nemeth.length > 3, { bBefore, bAfter });
    ok(`${engine}: ${voice}: the document's braille is unchanged by reading it`, (await page.evaluate(() => window.lastBrf)) === before);
    await ctx.close();
  }

  // ---------- speaking in turn in every language leaves the braille alone, then speech still follows the voice
  {
    const { ctx, page } = await openEditor();
    const b0 = await mathCatBraille(page);
    const said = await page.evaluate(() => {
      const out = {};
      return import('/engine/maths.mjs').then((m) => { for (const l of ['fr', 'de', 'zh', 'sv', 'ru', 'en-GB', 'nl', 'xx']) out[l] = m.speakLatex('\\frac{x^2}{3}', l); return out; });
    });
    const b1 = await mathCatBraille(page);
    ok(`${engine}: braille of one equation identical after speaking in eight languages`, b0.ueb === b1.ueb && b0.nemeth === b1.nemeth, { b0, b1 });
    ok(`${engine}: each language it has is its own; Dutch and an unknown code are English`, said.fr !== said.en && said.de !== said.en && said.zh !== said['en-GB'] && said.nl === said['en-GB'] && said.xx === said['en-GB'] && /end fraction/.test(said['en-GB']), said);
    await ctx.close();
  }
  ok(`${engine}: no page errors`, errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(`\n${engine}: ${pass} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.map((f) => f.name).join('\n')); process.exit(1); }
