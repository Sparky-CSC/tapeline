// Length formatting and parsing, ported from Tapeline's laser-core Units.kt. Readings arrive in whole millimetres.

export const MM_PER_IN = 25.4;
export const MM_PER_FT = 304.8;

export const UNITS = [
  { id: 'FT_IN', label: 'ft-in', imperial: true },
  { id: 'FT', label: 'ft', imperial: true },
  { id: 'IN', label: 'in', imperial: true },
  { id: 'M', label: 'm', imperial: false },
  { id: 'CM', label: 'cm', imperial: false },
  { id: 'MM', label: 'mm', imperial: false },
];

const isImperial = (unit) => UNITS.find((u) => u.id === unit)?.imperial ?? true;
const num = (v, digits) => v.toFixed(Math.max(0, Math.min(4, digits)));

export function formatLength(mm, { unit = 'FT_IN', decimals = 3, fraction = 16 } = {}) {
  const sign = mm < 0 ? '-' : '';
  const v = Math.abs(mm);
  switch (unit) {
    case 'M': return `${sign}${num(v / 1000, decimals)} m`;
    case 'CM': return `${sign}${num(v / 10, Math.min(decimals, 1))} cm`;
    case 'MM': return `${sign}${num(v, 0)} mm`;
    case 'FT': return `${sign}${num(v / MM_PER_FT, Math.min(decimals, 3))} ft`;
    case 'IN': return `${sign}${num(v / MM_PER_IN, Math.min(decimals, 3))} in`;
    default: return sign + feetInches(v, fraction);
  }
}

/** 2063 mm → 6' 9 1/4" with fraction 16 (nearest 1/16, reduced). */
function feetInches(mm, fraction) {
  const f = Math.max(2, Math.min(64, fraction));
  const total = Math.round((mm / MM_PER_IN) * f);
  const feet = Math.floor(total / (12 * f));
  const rem = total - feet * 12 * f;
  const inches = Math.floor(rem / f);
  let n = rem - inches * f, d = f;
  while (n !== 0 && n % 2 === 0 && d % 2 === 0) { n /= 2; d /= 2; }
  const inchPart = n === 0 ? `${inches}` : inches === 0 ? `${n}/${d}` : `${inches} ${n}/${d}`;
  return feet === 0 ? `${inchPart}"` : `${feet}' ${inchPart}"`;
}

export const formatArea = (mm2, fmt) =>
  isImperial(fmt.unit) ? `${num(mm2 / (MM_PER_FT * MM_PER_FT), 2)} ft²` : `${num(mm2 / 1e6, 3)} m²`;

export const formatVolume = (mm3, fmt) =>
  isImperial(fmt.unit) ? `${num(mm3 / MM_PER_FT ** 3, 2)} ft³` : `${num(mm3 / 1e9, 3)} m³`;

/** Degrees above level, like 12.5° or -3°. */
export const formatAngle = (deg) => `${Number(deg.toFixed(1))}°`;

/** Reads a typed angle: "32.5", "-4°", "12,5 deg". Returns degrees, or null when it isn't an angle under 90. */
export function parseAngle(text) {
  const t = String(text).trim().replace(',', '.').replace('−', '-').replace(/\s*(°|deg(rees)?)$/i, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const v = Number(t);
  return Math.abs(v) < 90 ? v : null;
}

/** The same length in the other system, shown small under the reading. */
export function otherSystem(mm, fmt) {
  return isImperial(fmt.unit) ? formatLength(mm, { unit: mm >= 1000 ? 'M' : 'CM', decimals: 3 }) : formatLength(mm, { unit: 'FT_IN', fraction: 16 });
}

/**
 * Reads a typed length in the chosen unit: "2.5", "6' 9 1/4\"", "6 9.25", "81 1/4", "2,5".
 * Returns millimetres, or null when the text isn't a length.
 */
export function parseLength(text, unit) {
  const t = String(text).trim().replace(',', '.').toLowerCase();
  if (!t) return null;
  const plain = (suffix) => {
    const s = t.endsWith(suffix) ? t.slice(0, -suffix.length).trim() : t;
    if (!/^\d*\.?\d+$/.test(s)) return null;
    return Number(s);
  };
  const times = (v, k) => (v == null ? null : v * k);
  switch (unit) {
    case 'M': return times(plain('m'), 1000);
    case 'CM': return times(plain('cm'), 10);
    case 'MM': return plain('mm');
    case 'FT': return times(plain('ft'), MM_PER_FT);
    case 'IN': return times(inchesWithFraction(t.replace(/in$/, '').replace(/"$/, '').trim()), MM_PER_IN);
    default: return parseFeetInches(t);
  }
}

function parseFeetInches(t) {
  const cleaned = t.replace(/ft/g, "'").replace(/in/g, '"').replace(/"/g, '').trim();
  const idx = cleaned.indexOf("'");
  if (idx >= 0) {
    const feet = toNum(cleaned.slice(0, idx));
    const rest = cleaned.slice(idx + 1).trim();
    const inches = rest === '' ? 0 : inchesWithFraction(rest);
    if (feet == null || inches == null) return null;
    return feet * MM_PER_FT + inches * MM_PER_IN;
  }
  const words = cleaned.split(/\s+/);
  if (words.length >= 2 && !words[1].includes('/')) {
    const feet = toNum(words[0]);
    const inches = inchesWithFraction(words.slice(1).join(' '));
    if (feet == null || inches == null) return null;
    return feet * MM_PER_FT + inches * MM_PER_IN;
  }
  const inches = inchesWithFraction(cleaned);
  return inches == null ? null : inches * MM_PER_IN;
}

function toNum(s) {
  const v = String(s).trim();
  return /^\d*\.?\d+$/.test(v) ? Number(v) : null;
}

function inchesWithFraction(t) {
  const words = t.trim().split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 2) return null;
  let total = 0;
  for (const w of words) {
    if (w.includes('/')) {
      const [n, d] = w.split('/');
      const nn = toNum(n), dd = toNum(d);
      if (nn == null || !dd) return null;
      total += nn / dd;
    } else {
      const v = toNum(w);
      if (v == null) return null;
      total += v;
    }
  }
  return total;
}

/** `6' 9 5/8"` → "6 feet 9 and 5 eighths inches"; `1.463 m` → "1.463 metres". From Tapeline's Feedback.kt. */
export function spoken(mm, fmt) {
  let t = formatLength(mm, fmt);
  const words = { 2: 'half', 4: 'quarter', 8: 'eighth', 16: 'sixteenth', 32: 'thirty-second' };
  t = t.replace(/(\d+)\/(\d+)/, (_, n, d) => {
    const w = words[d];
    return `and ${n} ${w ? (Number(n) > 1 ? w + 's' : w) : 'over ' + d}`;
  });
  t = t.replace(/^and /, '').replace(/'/g, ' feet').replace(/"/g, ' inches');
  const names = { M: [' m', ' metres'], CM: [' cm', ' centimetres'], MM: [' mm', ' millimetres'], FT: [' ft', ' feet'], IN: [' in', ' inches'] };
  const n = names[fmt.unit];
  if (n) t = t.replace(n[0], n[1]);
  return t.replace(/\s+/g, ' ').trim();
}
