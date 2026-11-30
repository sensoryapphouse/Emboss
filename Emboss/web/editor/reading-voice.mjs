// Reading voice and speed (Settings > reading voice, speed), moved out of editor.mjs unchanged (R33 step 2, Paul's decision D-R7, 13 Nov 2026).
// It touches the page only through #set-voice, #set-rate and #rateVal, and the few helpers editor.mjs hands to createReadingVoice() below:
//   getSettings        the CURRENT `settings` (editor.mjs reassigns it, so it is a getter)
//   updateSettings     `(patch) => { settings = saveSettings(patch); }` - the one place the reassignment stays, in editor.mjs
//   reader             the read-aloud Reader (a const in editor.mjs, defined before this is created); its .rate and .voice are set here
//   t, speechAvailable text and speech-availability helpers
// createReadingVoice is called once, where this code used to sit in editor.mjs. It returns pickVoice (the read-aloud and proofread code use it)
// and wireReadingControls (called from init(), as before).
const $id = (id) => document.getElementById(id);

export function createReadingVoice({ getSettings, updateSettings, reader, t, speechAvailable }) {
  // ---- reading voice + speed (persisted) ----
  const NOVELTY_VOICES = new Set([
    'albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos',
    'deranged', 'fred', 'good news', 'hysterical', 'jester', 'junior', 'kathy',
    'organ', 'pipe organ', 'ralph', 'superstar', 'trinoids', 'whisper',
    'wobble', 'zarvox',
  ]);

  function isNoveltyVoice(v) {
    const name = (v.name || '').toLowerCase();
    for (const n of NOVELTY_VOICES) {
      if (name.startsWith(n) && !/[a-z0-9]/.test(name[n.length] || '')) return true;
    }
    return false;
  }

  let voicesExpanded = false;
  let noveltyExpanded = false;

  function pickVoice(name) {
    if (!speechAvailable()) return null;
    const voices = speechSynthesis.getVoices() || [];
    return voices.find((v) => v.name === name || v.voiceURI === name) || voices.find((v) => /en[-_]/i.test(v.lang)) || voices[0] || null;
  }

  function populateVoices() {
    const sel = $id('set-voice'); if (!sel || !speechAvailable()) return;
    const allVoices = speechSynthesis.getVoices() || [];
    if (!allVoices.length) return;                       // fires again on voiceschanged
    sel.innerHTML = '';
    const loc = (navigator.language || 'en').split('-');
    const lang = (loc[0] || 'en').toLowerCase();
    const rank = (v) => {
      const vl = (v.lang || '').split(/[-_]/)[0].toLowerCase();
      return vl === lang ? 0 : (vl === 'en' ? 1 : 2);
    };
    const novelty = allVoices.filter(isNoveltyVoice);
    const ordinary = allVoices.filter((v) => !isNoveltyVoice(v));
    const isKept = (v) => rank(v) < 2;
    const keep = ordinary.filter(isKept);
    const baseKeep = keep.length ? keep : ordinary;
    const restVoices = keep.length ? ordinary.filter((v) => !isKept(v)) : [];

    const shown = baseKeep.slice();
    if (voicesExpanded) shown.push(...restVoices);
    if (noveltyExpanded) shown.push(...novelty);
    shown.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

    shown.forEach((v) => {
      const o = document.createElement('option');
      o.value = v.name;
      o.textContent = `${v.name} (${v.lang})${v.default ? ` — ${t('app.tts.default_voice')}` : ''}`;
      sel.appendChild(o);
    });

    if (!voicesExpanded && restVoices.length) {
      const o = document.createElement('option'); o.value = '__more_voices__'; o.textContent = t('app.tts.more_voices', { count: restVoices.length }); sel.appendChild(o);
    }
    if (!noveltyExpanded && novelty.length) {
      const o = document.createElement('option'); o.value = '__novelty_voices__'; o.textContent = t('app.tts.novelty_voices', { count: novelty.length }); sel.appendChild(o);
    }

    const chosen = pickVoice(getSettings().ttsVoice); if (chosen) sel.value = chosen.name;
  }

  function wireReadingControls() {
    const rate = $id('set-rate'), rv = $id('rateVal'), voice = $id('set-voice');
    if (rate) { rate.value = getSettings().ttsRate || 1; if (rv) rv.textContent = `${Number(rate.value).toFixed(1)}×`;
      rate.addEventListener('input', () => { if (rv) rv.textContent = `${Number(rate.value).toFixed(1)}×`; updateSettings({ ttsRate: Number(rate.value) }); reader.rate = Number(rate.value); }); }
    if (voice) voice.addEventListener('change', () => {
      if (voice.value === '__more_voices__') {
        voicesExpanded = true; populateVoices(); return;
      }
      if (voice.value === '__novelty_voices__') {
        noveltyExpanded = true; populateVoices(); return;
      }
      updateSettings({ ttsVoice: voice.value }); reader.voice = pickVoice(voice.value);
    });
    populateVoices();
    if (speechAvailable()) speechSynthesis.addEventListener?.('voiceschanged', populateVoices);
  }
  return { pickVoice, wireReadingControls };
}
