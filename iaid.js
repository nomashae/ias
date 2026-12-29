// IAID, the Immediate Alert Identifier. Encoder and decoder.
//
//   DDMMYYYY - PRESET - NUMBER - DETAIL - INFO
//   29122026 - HEAT   - 0001   - H3     - 2K9FX
//
// DATE    day, month and year the alert was sent (CEST, which Nomashae uses all year)
// PRESET  four letters for the kind of emergency. Left out for a custom alert
// NUMBER  running number, 0001 and up. Test alerts have their own count: T0001 and up
// DETAIL  two characters that say more about the preset (left out for a custom alert)
// INFO    what people should do and for how long, packed into 5 characters.
//         The last of the 5 is a check character for the whole IAID.
//         When there is nothing to pack, or the code does not check out, it reads NOINFORMATION
//
// Hyphens are only there to make it easier to read. The decoder accepts the IAID with or without them

export const PRESETS = [
  { code: 'HEAT', icon: 'temperature-high', name: 'Extreme heat', details: [['H1', '35°C or more'], ['H2', '38°C or more'], ['H3', '40°C or more']] },
  { code: 'COLD', icon: 'snowflake', name: 'Extreme cold', details: [['C1', 'Below freezing'], ['C2', 'Below -10°C'], ['SN', 'Snow and ice']] },
  { code: 'STRM', icon: 'cloud-bolt', name: 'Severe storm', details: [['TS', 'Thunderstorms'], ['WI', 'Strong wind'], ['HA', 'Hail']] },
  { code: 'FLOD', icon: 'house-flood-water', name: 'Flooding', details: [['FW', 'Flooding possible'], ['FL', 'Flooding'], ['FF', 'Flash flood']] },
  { code: 'FIRE', icon: 'fire', name: 'Wildfire', details: [['FR', 'High fire risk'], ['NB', 'Fire nearby'], ['BN', 'Ban on open fires']] },
  { code: 'QUAK', icon: 'house-crack', name: 'Earthquake', details: [['M4', 'Magnitude 4 or more'], ['M5', 'Magnitude 5 or more'], ['M6', 'Magnitude 6 or more'], ['AS', 'Aftershocks expected']] },
  { code: 'DSES', icon: 'virus', name: 'Disease outbreak', details: [['OB', 'Outbreak'], ['MQ', 'Spread by mosquitoes'], ['FW', 'Spread by food or water']] },
  { code: 'WATR', icon: 'faucet-drip', name: 'Water supply', details: [['BW', 'Boil water notice'], ['DN', 'Do not drink the water'], ['NS', 'No water supply']] },
  { code: 'POWR', icon: 'plug-circle-xmark', name: 'Power cut', details: [['PL', 'Planned'], ['UP', 'Unplanned']] },
  { code: 'AIRQ', icon: 'smog', name: 'Poor air quality', details: [['PO', 'Poor'], ['VP', 'Very poor']] },
  { code: 'CYBR', icon: 'shield-halved', name: 'Online threat', details: [['PH', 'Phishing or scam'], ['AC', 'Accounts at risk'], ['DN', 'Service down']] },
  { code: 'CIVL', icon: 'triangle-exclamation', name: 'Civil emergency', details: [['SH', 'Take shelter'], ['EV', 'Evacuate'], ['CL', 'Area closed']] },
];
export const CUSTOM = 'CUST';
export const preset = code => PRESETS.find(p => p.code === code) || null;
export const detailName = (p, d) => (preset(p)?.details.find(x => x[0] === d) || [])[1] || '';

// What people should do. The position in this list is the bit in the INFO code, so only ever add to the end (16 at most)
export const INSTRUCTIONS = [
  'Stay indoors',
  'Keep windows and doors shut',
  'Drink plenty of water',
  'Avoid travel',
  'Stay away from the area',
  'Leave the area now',
  'Boil tap water before you drink it',
  'Do not drink tap water',
  'Charge your phone',
  'Check on neighbours and older people',
  'Look after pets and animals',
  'Do not light open fires',
  'Wear a mask outdoors',
  'Change your passwords',
  'Follow updates from NNM',
  'If you are in danger, call 112',
];
// How long the alert lasts. Same rule: only add to the end (16 at most). 0 hours = until further notice
export const DURATIONS = [0, 1, 2, 3, 6, 12, 24, 48, 72, 168];
export const durationName = i => {
  const h = DURATIONS[i];
  if (!h) return 'Until further notice';
  if (h === 168) return '1 week';
  if (h >= 24) return h / 24 + (h === 24 ? ' day' : ' days');
  return h + (h === 1 ? ' hour' : ' hours');
};

export const NOINFO = 'NOINFORMATION';
const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// Check character over every part of the IAID except itself
function check(s) {
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += (i + 1) * (B36.indexOf(s[i]) + 1);
  return B36[sum % 36];
}

// Nomashae keeps Central European Summer Time (UTC+2) all year, so no daylight saving switch
export const TZ = 'Etc/GMT-2';
export const iconFor = code => preset(code)?.icon || 'bullhorn';

// The date part, in CEST
export function dateCode(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return p.day + p.month + p.year;
}

// alert: { date, preset (code or CUSTOM), test, number, detail, flags: [index…], dur: index }
export function encode(a) {
  const custom = !a.preset || a.preset === CUSTOM;
  if (!/^\d{8}$/.test(a.date || '')) throw new Error('Bad date');
  if (!custom && !preset(a.preset)) throw new Error('Unknown preset ' + a.preset);
  if (!custom && !preset(a.preset).details.some(x => x[0] === a.detail)) throw new Error('Pick a detail for ' + a.preset);
  if (!(a.number >= 1)) throw new Error('Bad number');
  const num = (a.test ? 'T' : '') + String(a.number).padStart(4, '0');
  const head = [a.date, custom ? '' : a.preset, num, custom ? '' : a.detail];
  let info = NOINFO;
  try {
    let mask = 0;
    for (const f of a.flags || []) { if (!(f >= 0 && f < 16)) throw 0; mask |= 1 << f; }
    const dur = a.dur || 0;
    if (!(dur >= 0 && dur < 16)) throw 0;
    if (mask || dur) {
      const body = ((mask << 4) | dur).toString(36).toUpperCase().padStart(4, '0');
      info = body + check(head.join('') + body);
    }
  } catch { info = NOINFO; }
  return [...head, info].filter(Boolean).join('-');
}

// Returns null when the text is not an IAID at all. Otherwise the parts, with info: null when the INFO part
// is NOINFORMATION or does not check out (infoFailed tells the two apart)
const RX = /^(\d{2})(\d{2})(\d{4})(?:([A-Z]{4}))?(T?)(\d{4,})(?:([A-Z][A-Z0-9]))?(NOINFORMATION|[0-9A-Z]{5})$/;
export function decode(text) {
  const clean = String(text || '').toUpperCase().replace(/[\s\-–_.]/g, '');
  const m = RX.exec(clean);
  if (!m) return null;
  const [, dd, mm, yyyy, p, t, n, d, info] = m;
  if (!!p !== !!d) return null;
  if (p && !preset(p)) return null;
  if (+dd < 1 || +dd > 31 || +mm < 1 || +mm > 12) return null;
  const out = {
    iaid: [dd + mm + yyyy, p, t + n, d, info].filter(Boolean).join('-'),
    date: dd + mm + yyyy, day: +dd, month: +mm, year: +yyyy,
    preset: p || CUSTOM, presetName: p ? preset(p).name : 'Custom alert',
    detail: d || '', detailName: d ? detailName(p, d) : '',
    test: t === 'T', number: +n,
    info: null, infoFailed: false,
  };
  if (info !== NOINFO) {
    const body = info.slice(0, 4);
    const v = parseInt(body, 36);
    if (check(dd + mm + yyyy + (p || '') + t + n + (d || '') + body) !== info[4] || v >= 1 << 20) out.infoFailed = true;
    else {
      const mask = v >> 4, dur = v & 15;
      const flags = [];
      for (let i = 0; i < 16; i++) if (mask & (1 << i)) flags.push(i);
      if (flags.some(f => f >= INSTRUCTIONS.length) || dur >= DURATIONS.length) out.infoFailed = true;
      else out.info = { flags, dur, instructions: flags.map(f => INSTRUCTIONS[f]), duration: durationName(dur) };
    }
  }
  return out;
}

// What the alert starts with, in Morse: "IAS TEST <IAID>" or "IAS <IAID>". The hyphens become word gaps
export const header = (iaid, test) => ['IAS', test ? 'TEST' : '', iaid.replace(/-/g, ' ')].filter(Boolean).join(' ');
