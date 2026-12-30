/*
 * Huepar Bluetooth laser measures (S60-BT, S80-BT, S100-BT, S120-BT, BLM-100-BT and the green-beam
 * versions; they show up as e.g. "LDM-S60 88cb"). Plain BLE, no pairing code: service AE30, commands
 * written to AE01, frames notified on AE02.
 *
 * Frames start with F1. Long ones: F1 cmd sub lenHi lenLo payload... sumHi sumLo, the sum being every
 * byte after F1 up to the payload's end. Short ones: F1 cmd sub value sum (one byte).
 * Distance: F1 04 01 00 07 [unit] 01 31 50 [d d d] in 0.01 mm. Error: F1 05 01 [code]. Settings:
 * F1 02 02 00 04 64 [reference] [unit] 01. Device info: a JSON packet such as {"bv":"V1.2.2","fv":"1.0.07","m":"s060"}.
 * From Mafketel's notes on the LDM-S60-BT protocol, checked against the samples there.
 */

/** Second layout seen on the BLM-100R ("LDM-BLM-100R …"): service FFF0, readings on FFF1, commands to FFF2. */
export const HUEPAR_FFF0 = { SERVICE: 0xfff0, NOTIFY: 0xfff1, WRITE: 0xfff2 };

export const HUEPAR = { SERVICE: 0xae30, WRITE: 0xae01, NOTIFY: 0xae02 };

/** Reference edge codes on the measure: 1 front, 2 middle, 3 rear. Units: 1 m, 2 ft, 3 in, 4 in fractions, 5 ft-in. */
export const HUEPAR_REF = { FRONT: 1, MIDDLE: 2, REAR: 3 };
export const HUEPAR_UNIT = { M: 1, FT: 2, IN: 3, IN_FRAC: 4, FT_IN: 5 };

const NAME = /^(LDM|BLM|HUEPAR)/i;
export const looksLikeHuepar = (name) => NAME.test(name || '');

/** A short command: F1 cmd sub value sum. */
export function hueparCommand(cmd, sub, value) {
  return Uint8Array.of(0xf1, cmd, sub, value, (cmd + sub + value) & 0xff);
}

export const HUEPAR_CMD = {
  measure: () => hueparCommand(0x04, 0x01, 0x01), // first press turns the laser on, the next one measures
  clear: () => hueparCommand(0x04, 0x00, 0x01),
  reference: (code) => hueparCommand(0x01, 0x02, code),
  unit: (code) => hueparCommand(0x01, 0x03, code),
  info: () => Uint8Array.of(0xf1, 0x03, 0x03, 0x06),
};

const sum = (b, from, to) => { let s = 0; for (let i = from; i < to; i++) s += b[i]; return s; };

/** Splits a run of bytes into frames. Returns { frames, rest }: rest is a partial frame to keep for the next packet. */
export function splitFrames(bytes) {
  const frames = [];
  let i = 0;
  while (i < bytes.length) {
    if (bytes[i] === 0x7b) { // '{': a JSON info packet, to the end of the packet
      let end = bytes.indexOf(0x00, i); if (end < 0) end = bytes.length;
      frames.push({ kind: 'json', bytes: bytes.subarray(i, end) });
      i = end + 1; continue;
    }
    if (bytes[i] !== 0xf1) { i++; continue; }
    if (bytes.length - i >= 5 && bytes[i + 3] === 0x00) {
      const len = (bytes[i + 3] << 8) | bytes[i + 4];
      const total = len + 7;
      if (i + total <= bytes.length) {
        const want = (bytes[i + total - 2] << 8) | bytes[i + total - 1];
        if ((sum(bytes, i + 1, i + total - 2) & 0xffff) === want) { frames.push({ kind: 'long', bytes: bytes.subarray(i, i + total) }); i += total; continue; }
      }
      // The BLM-100R ends long frames with a one-byte sum instead (total length len + 6).
      const total8 = len + 6;
      if (i + total8 <= bytes.length && (i + total8 === bytes.length || i + total <= bytes.length) && (sum(bytes, i + 1, i + total8 - 1) & 0xff) === bytes[i + total8 - 1]) {
        frames.push({ kind: 'long8', bytes: bytes.subarray(i, i + total8) }); i += total8; continue;
      }
      if (i + total <= bytes.length) {
        // complete but neither sum matches: fall through to the short-frame check
      } else if (len < 64 && bytes.length - i < total) {
        // Might be a long frame split across packets; keep it unless it also reads as a whole short frame.
        const shortOk = bytes.length - i >= 5 && ((bytes[i + 1] + bytes[i + 2] + bytes[i + 3]) & 0xff) === bytes[i + 4];
        if (!shortOk) return { frames, rest: bytes.slice(i) };
      }
    }
    if (bytes.length - i >= 5 && ((bytes[i + 1] + bytes[i + 2] + bytes[i + 3]) & 0xff) === bytes[i + 4]) {
      frames.push({ kind: 'short', bytes: bytes.subarray(i, i + 5) }); i += 5; continue;
    }
    if (bytes.length - i < 5) return { frames, rest: bytes.slice(i) };
    i++; // not a frame we can read; look for the next F1
  }
  return { frames, rest: new Uint8Array(0) };
}

/**
 * What one frame means:
 * { type: 'distance', mm, unit } | { type: 'error', code } | { type: 'settings', reference, unit, battery }
 * | { type: 'angle', x, y } | { type: 'info', firmware, model } | { type: 'other' }
 */
export function readFrame(f, { unit } = {}) {
  const b = f.bytes;
  if (f.kind === 'json') {
    try {
      const j = JSON.parse(String.fromCharCode(...b));
      return { type: 'info', firmware: [j.fv, j.bv].filter(Boolean).join(' / '), model: j.m || '' };
    } catch { return { type: 'other' }; }
  }
  if (f.kind === 'short') {
    if (b[1] === 0x05 && b[2] === 0x01) return { type: 'error', code: b[3].toString(16) };
    if (b[1] === 0x01 && b[2] === 0x02) return { type: 'settings', reference: b[3] };
    if (b[1] === 0x01 && b[2] === 0x03) return { type: 'settings', unit: b[3] };
    return { type: 'other' };
  }
  const p = b.subarray(5, b.length - (f.kind === 'long8' ? 1 : 2));
  if (b[1] === 0x04 && p.length === 28) return readBlock28(b[2], p, unit);
  if (b[1] === 0x04 && b[2] === 0x01 && p.length >= 7) {
    const raw = (p[p.length - 3] << 16) | (p[p.length - 2] << 8) | p[p.length - 1];
    return { type: 'distance', mm: raw / 100, unit: p[0] };
  }
  // BLM-100R: [battery %, mode, unit, reference, 0]
  if (b[1] === 0x02 && b[2] === 0x02 && p.length === 5) return { type: 'settings', battery: p[0], mode: p[1], unit: p[2], reference: p[3] };
  if (b[1] === 0x02 && b[2] === 0x02 && p.length >= 3) return { type: 'settings', battery: p[0], reference: p[1], unit: p[2] };
  if (b[1] === 0x02 && b[2] === 0x01 && p.length >= 4) {
    const angle = (hi, lo) => ((hi >> 4) & 1 ? 1 : -1) * (((hi & 0x0f) << 8) | lo) / 10;
    return { type: 'angle', x: angle(p[0], p[1]), y: angle(p[2], p[3]) };
  }
  return { type: 'other' };
}

/**
 * The BLM-100R's 28-byte measure block (F1 04 <mode> 00 1C …), captured from a real BLM-100R.
 * Slots 1-3 hold lengths; slot 3 is the line the measure shows largest (slot 1 + slot 2 in addition mode).
 * Byte 16 says how they're stored:
 *   0: [32nds of an inch, inches, feet (2 bytes, high first)]  (feet + inch units)
 *   n: a whole number, high byte first, with n decimals, in the measure's unit (3 = millimetres when in metres)
 * unit is the measure's unit code from its settings frame (1 m, 2 ft, 3 in), if known.
 * Returns { type: 'lengths', mode, values: [mm…], mm } with mm the last length, or { type: 'other', note }.
 */
export function readBlock28(mode, p, unit) {
  const enc = p[16];
  const per = { 1: 1000, 2: 304.8, 3: 25.4 }[unit] ?? (enc === 3 ? 1000 : null); // mm per unit
  if (enc !== 0 && !per) return { type: 'other', note: `measure block in unit ${unit ?? '?'} with ${enc} decimals isn't known yet` };
  const values = [];
  for (let k = 0; k < 4; k++) {
    const [a, b, c, d] = p.subarray(k * 4, k * 4 + 4);
    if (!(a | b | c | d)) continue;
    let mm;
    if (enc === 0) {
      if (a >= 32 || b >= 12) return { type: 'other', note: `block slot ${k} isn't feet/inches/32nds` };
      mm = (((c << 8) | d) * 12 + b + a / 32) * 25.4;
    } else {
      mm = ((a * 2 ** 24) + (b << 16) + (c << 8) + d) / 10 ** enc * per;
    }
    values.push(Math.round(mm * 100) / 100);
  }
  if (!values.length) return { type: 'other', note: 'empty measure block' };
  return { type: 'lengths', mode, values, mm: values[values.length - 1] };
}

/** What a Huepar error code means, where it's known. */
export function hueparErrorText(code) {
  const known = { '15': 'too far or too little light came back', '16': 'too much light came back (glass, a mirror or a shiny surface)' };
  return `Measure error ${code}${known[code] ? `: ${known[code]}` : ''}. Try again.`;
}

/** Remembers which Bluetooth devices are Huepar measures, so they reconnect without a pairing code. */
const KEY = 'tapeline.hueparDevices';
export const hueparDevices = {
  list() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } },
  has(id) { return !!id && this.list().includes(id); },
  add(id) {
    if (!id || this.has(id)) return;
    try { localStorage.setItem(KEY, JSON.stringify([...this.list(), id].slice(-20))); } catch { /* storage blocked */ }
  },
  remove(id) { try { localStorage.setItem(KEY, JSON.stringify(this.list().filter((x) => x !== id))); } catch { /* storage blocked */ } },
};

/**
 * Best guess at a reading sent as text, e.g. "2.142m", "7.03 ft", "2142mm" (unconfirmed for any model).
 * Returns { mm } or null.
 */
export function readTextReading(bytes) {
  if (!bytes.length || bytes.some((b) => (b < 0x20 || b > 0x7e) && b !== 0x0d && b !== 0x0a && b !== 0x09)) return null;
  const text = String.fromCharCode(...bytes);
  const m = text.match(/(-?\d+(?:[.,]\d+)?)\s*(mm|cm|m|ft|in|'|")/i);
  if (!m) return null;
  const n = parseFloat(m[1].replace(',', '.'));
  const per = { mm: 1, cm: 10, m: 1000, ft: 304.8, "'": 304.8, in: 25.4, '"': 25.4 }[m[2].toLowerCase()];
  const mm = Math.round(n * per * 100) / 100;
  return Number.isFinite(mm) && mm > 0 && mm < 300000 ? { mm, text: text.trim() } : null;
}
