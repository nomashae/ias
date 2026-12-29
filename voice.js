// Makes the spoken message ONCE, on the admin page, when an alert is prepared or sent.
// It uses Piper (a neural text-to-speech voice that runs in this browser). Every part is pinned to an exact
// version, so the voice can't change under us. The recording is saved with the alert, and every page plays
// that same recording (see common.js), so everyone hears exactly the same thing.
//
// The recording is packed as 16 kHz, 8-bit mu-law (16 KB a second). That keeps it small enough for Firestore
// and needs no codec: common.js unpacks it with a few lines of maths, the same way on every browser.
import { TtsSession } from './tts/piper-tts-web.js';

export const VOICE = 'en_GB-alan-medium';
export const RATE = 16000;
const WASM = {
  onnxWasm: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/',
  piperData: 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
  piperWasm: 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
};

let session = null;
let onProgress = null;
// The first time, the voice (about 60 MB) is downloaded and kept by the browser. After that it starts in a moment
function voice() {
  if (!session) {
    session = TtsSession.create({
      voiceId: VOICE, wasmPaths: WASM,
      progress: p => onProgress?.(p.total ? p.loaded / p.total : 0),
    }).catch(e => { session = null; throw e; });
  }
  return session;
}

// Say temperatures and the web address the way people would
export const spoken = text => String(text)
  .replace(/(-?)(\d+)\s*°C/g, (m, neg, n) => (neg ? 'minus ' : '') + n + ' degrees Celsius')
  .replace(/ias\.nomashae\.org/gi, 'I A S dot nomashae dot org')
  .replace(/\s+/g, ' ').trim();

// mu-law (G.711), the same table common.js decodes
function mulaw(x) {
  const BIAS = 0x84, CLIP = 32635;
  let s = Math.max(-1, Math.min(1, x)) * 32767 | 0;
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exp = 7;
  for (let m = 0x4000; (s & m) === 0 && exp > 0; m >>= 1) exp--;
  const man = (s >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | man) & 0xff;
}

// WAV from Piper -> 16 kHz mono floats
async function toSamples(blob) {
  const raw = await blob.arrayBuffer();
  const tmp = new OfflineAudioContext(1, 1, RATE);
  const decoded = await tmp.decodeAudioData(raw);
  const n = Math.ceil(decoded.duration * RATE);
  const off = new OfflineAudioContext(1, n, RATE);
  const src = off.createBufferSource();
  src.buffer = decoded; src.connect(off.destination); src.start();
  const out = (await off.startRendering()).getChannelData(0);
  // level it: peak at about -1 dB
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) { const g = 0.89 / peak; for (let i = 0; i < out.length; i++) out[i] *= g; }
  return out;
}

const made = new Map();
// text -> Uint8Array of mu-law bytes at 16 kHz. progress(0..1) while the voice downloads the first time
export async function record(text, progress) {
  const line = spoken(text);
  if (!line) return new Uint8Array(0);
  if (made.has(line)) return made.get(line);
  onProgress = progress;
  const s = await voice();
  const samples = await toSamples(await s.predict(line));
  const bytes = new Uint8Array(samples.length);
  for (let i = 0; i < samples.length; i++) bytes[i] = mulaw(samples[i]);
  made.set(line, bytes);
  return bytes;
}

// Firestore keeps each document under 1 MB, so long messages go in several parts
export const PART = 700000;
export function split(bytes) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += PART) parts.push(bytes.subarray(i, i + PART));
  return parts;
}
