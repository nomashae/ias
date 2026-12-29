// Morse code for the alert header ("IAS TEST <IAID>"): the timing, and the letters shown on screen
const CODE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
};

// "IAS TEST" -> ".. .- ... / -"
export const toMorse = text => String(text).toUpperCase().trim().split(/\s+/)
  .map(w => [...w].map(c => CODE[c] || '').filter(Boolean).join(' ')).join(' / ');

// When each beep starts and how long it is, plus when each letter starts (for lighting it up).
// Times in seconds from the start. The sound itself is made in common.js, together with the voice
export function timeline(text, wpm = 22) {
  const unit = 1.2 / wpm;
  const tones = [], marks = [];
  let t = 0;
  String(text).toUpperCase().trim().split(/\s+/).forEach((w, wi) => {
    [...w].forEach((c, ci) => {
      const code = CODE[c];
      if (!code) return;
      marks.push([t, wi, ci]);
      [...code].forEach((sym, si) => {
        const len = (sym === '.' ? 1 : 3) * unit;
        tones.push([t, len]);
        t += len + (si < code.length - 1 ? unit : 0);
      });
      t += 3 * unit;
    });
    t += 4 * unit; // 7 units between words in all
  });
  return { tones, marks, seconds: Math.max(0, t - 7 * unit) };
}

// Shows the header as plain letters (no dots or dashes). The letter being played lights up
export function render(el, text) {
  el.textContent = '';
  el.classList.add('ias-morse');
  String(text).toUpperCase().trim().split(/\s+/).forEach((w, wi) => {
    const word = document.createElement('span');
    word.className = 'mw';
    [...w].forEach((c, ci) => {
      if (!CODE[c]) return;
      const s = document.createElement('span');
      s.className = 'mc';
      s.dataset.k = wi + ':' + ci;
      s.textContent = c;
      word.append(s);
    });
    el.append(word);
  });
}
export function light(el, wi, ci) {
  el.querySelectorAll('.mc.on').forEach(x => x.classList.remove('on'));
  if (wi >= 0) el.querySelector(`[data-k="${wi}:${ci}"]`)?.classList.add('on');
}
