// Shared bits for the IAS pages: times in CEST, the text an alert starts with, Morse + speech playback
import { TZ, durationName, header, iconFor } from './iaid.js';
import * as morse from './morse.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (d, o) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...o }).format(d);
// "29 Dec 2026, 14:05 CEST"
export const when = d => d ? fmt(d, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) + ' CEST' : '';
export const clock = (d = new Date()) => fmt(d, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) + ' CEST';
export { iconFor };

// Nomad UI builds the page when the document has loaded. Our scripts wait for it before filling anything in
export function nomadReady() {
  return new Promise(r => {
    const ok = () => window.Nomad && document.querySelector('.layout') && !document.querySelector('page-main, nm-card');
    (function poll() { ok() ? r() : setTimeout(poll, 30); })();
  });
}
// Renders Nomad tags (nm-card, nm-items…) inside an element we filled
export const nomad = el => { window.Nomad?.render(el); return el; };
export const toast = (msg, bad) => window.Nomad?.toast(msg, bad);

export const title = a => a.title + (a.detailName ? ': ' + a.detailName : '');

// The line of text that runs along the bottom of screens
export function defaultDisplay(a) {
  const parts = [];
  if (a.test) parts.push('This is a test of the Immediate Alert System. No action is needed');
  else {
    parts.push(title(a));
    if (a.instructions?.length) parts.push(a.instructions.join('. '));
    parts.push(a.dur ? 'In force for ' + durationName(a.dur) : 'In force until further notice');
  }
  parts.push('IAID ' + a.iaid);
  return parts.join('. ');
}

// What the computer voice reads out after the Morse
export function defaultSpeech(a) {
  const s = ['This is the Immediate Alert System of the Republic of Nomashae'];
  if (a.test) s.push('This is only a test. There is no emergency and no action is needed');
  else {
    s.push(title(a).replace(':', '.'));
    if (a.instructions?.length) s.push(a.instructions.join('. '));
    s.push(a.dur ? 'This alert lasts ' + durationName(a.dur) : 'This alert is in force until further notice');
  }
  s.push('For more, go to I A S dot nomashae dot org');
  return s.join('. ');
}

// ---- Sound ----
// One way of playing an alert, used everywhere (alert page, admin preview, lookup, the pop-up on every site):
// the Morse header and the spoken message are put together into ONE sound and played through ONE AudioContext.
// The spoken message is the recording made once when the alert was sent (voice.js) and saved with it in
// Firestore, so every visitor hears exactly the same recording. Nothing is synthesised on visitors' devices
const RATE = 16000;
const DOCS = (window.NOMAD && window.NOMAD.iasDocs) || 'https://firestore.googleapis.com/v1/projects/nomashae-5fae8/databases/(default)/documents/';
let ctx = null;
const audio = () => ctx || (ctx = new (window.AudioContext || window.webkitAudioContext)());

// Call straight from a click, so the browser lets the sound play
export function unlock() { try { audio().resume(); } catch { } }
const running = () => new Promise(r => {
  const c = audio();
  if (c.state === 'running') return r(true);
  c.resume().then(() => r(c.state === 'running'), () => r(false));
  setTimeout(() => r(c.state === 'running'), 400);
});

// mu-law byte -> sample (G.711, the same table voice.js encodes with)
const MU = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const u = ~i & 0xff, sign = u & 0x80, exp = (u >> 4) & 7, man = u & 0x0f;
  const v = (((man << 3) + 0x84) << exp) - 0x84;
  MU[i] = (sign ? -v : v) / 32768;
}
// The saved recording of an alert, as mu-law bytes. Public read, straight from Firestore
const b64 = s => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
export async function recording(a) {
  if (a.recording) return a.recording; // admin preview: not saved yet
  if (!a.audioParts) return null;
  const r = await fetch(DOCS + 'alerts/' + encodeURIComponent(a.id || a.iaid) + '/audio?pageSize=50', { cache: 'force-cache' });
  if (!r.ok) throw new Error('The recording did not load (' + r.status + ')');
  const docs = ((await r.json()).documents || [])
    .map(d => ({ i: +d.fields.i.integerValue, data: b64(d.fields.data.bytesValue) }))
    .sort((x, y) => x.i - y.i);
  if (docs.length !== a.audioParts) throw new Error('The recording is incomplete');
  const out = new Uint8Array(docs.reduce((n, d) => n + d.data.length, 0));
  let o = 0;
  for (const d of docs) { out.set(d.data, o); o += d.data.length; }
  return out;
}

// Builds the whole alert as one sound. Returns the buffer and when the Morse ends and the voice starts
async function build(a, opt) {
  const tl = opt.morse === false ? { tones: [], marks: [], seconds: 0 } : morse.timeline(header(a.iaid, a.test));
  let speech = null, error = null;
  if (opt.speech !== false) { try { speech = await recording(a); } catch (e) { error = e; console.error(e); } }
  if (speech && !speech.length) speech = null;
  const lead = 0.15, gap = tl.seconds && speech ? 0.9 : 0;
  const voiceAt = lead + tl.seconds + gap;
  const total = voiceAt + (speech ? speech.length / RATE : 0) + 0.3;
  const buf = audio().createBuffer(1, Math.ceil(total * RATE), RATE);
  const out = buf.getChannelData(0);
  const ramp = Math.round(0.005 * RATE), w = 2 * Math.PI * 800 / RATE;
  for (const [t, len] of tl.tones) {
    const s0 = Math.round((lead + t) * RATE), n = Math.round(len * RATE);
    for (let i = 0; i < n; i++) out[s0 + i] = 0.35 * Math.min(1, i / ramp, (n - i) / ramp) * Math.sin(w * i);
  }
  if (speech) {
    const s0 = Math.round(voiceAt * RATE);
    for (let i = 0; i < speech.length && s0 + i < out.length; i++) out[s0 + i] = MU[speech[i]];
  }
  return { buf, marks: tl.marks.map(([t, wi, ci]) => [lead + t, wi, ci]), voiceAt, seconds: total, spoken: !!speech, error };
}

// Plays a whole alert. strip shows the header letters. onState('loading' | 'morse' | 'speech' | 'idle').
// opt: { morse: false } for the message only, { speech: false } for the Morse only.
// ready resolves with { seconds, muted, spoken } once the sound has started (muted = the browser blocked it)
export function playAlert(a, strip, onState, opt = {}) {
  let stopped = false, src = null;
  const timers = [];
  let finish;
  const done = new Promise(r => { finish = r; });
  const end = () => { timers.forEach(clearTimeout); if (strip) morse.light(strip, -1, -1); onState?.('idle'); finish(); };
  const ready = (async () => {
    onState?.('loading');
    const b = await build(a, opt);
    if (stopped) { end(); return { seconds: 0, muted: false, spoken: false }; }
    const ok = await running();
    const c = audio();
    src = c.createBufferSource();
    src.buffer = b.buf;
    src.connect(c.destination);
    src.start();
    // the screen follows the clock, so it keeps going (silently) even if the browser has muted the page
    b.marks.forEach(([t, wi, ci]) => timers.push(setTimeout(() => strip && morse.light(strip, wi, ci), t * 1000)));
    onState?.(opt.morse === false ? 'speech' : 'morse');
    if (b.spoken && opt.morse !== false) timers.push(setTimeout(() => { if (strip) morse.light(strip, -1, -1); onState?.('speech'); }, b.voiceAt * 1000));
    timers.push(setTimeout(end, b.seconds * 1000));
    return { seconds: b.seconds, muted: !ok, spoken: b.spoken, error: b.error };
  })().catch(e => { console.error(e); end(); return { seconds: 0, muted: false, spoken: false, error: e }; });
  return {
    done, ready,
    stop() { stopped = true; try { src?.stop(); } catch { } end(); },
  };
}
export { morse, header };
