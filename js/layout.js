// Mark out: works out where marks go along a wall, a pipe or a floor, and says which way to move the
// measure to reach each one. All lengths are millimetres from the surface the laser is aimed at.

export const MAX_MARKS = 200;

export const DEFAULT_PLAN = {
  mode: 'even', // 'even': share out a space between items. 'step': one mark every so far.
  space: null, count: 4, width: 0, ends: 'gap', points: 'center', start: 0,
  first: null, every: null, stepCount: 6,
  tolerance: 3.175,
};

/** How the ends of an evenly shared space are treated. */
export const ENDS = [
  { id: 'gap', label: 'Same gap at the ends' },
  { id: 'half', label: 'Half a gap at the ends' },
  { id: 'flush', label: 'Items touch both ends' },
];

/**
 * The marks for a plan: { marks: [{ mm, label }], gap, items: [{ from, to }], end } or { problem }.
 * gap is the clear space between neighbours; items are the things being spaced and end is where the space stops, for the drawing.
 */
export function layoutMarks(p) {
  return p.mode === 'step' ? stepMarks(p) : evenMarks(p);
}

function countProblem(n) {
  if (!Number.isInteger(n) || n < 1) return 'Type how many you need.';
  if (n > MAX_MARKS) return `That's more than ${MAX_MARKS}. Split it into shorter runs.`;
  return null;
}

function stepMarks({ first, every, stepCount }) {
  if (!(every > 0)) return { problem: 'Type how far apart the marks go.' };
  const bad = countProblem(stepCount);
  if (bad) return { problem: bad };
  const from = first == null ? every : first;
  if (!(from >= 0)) return { problem: 'Type where the first mark goes.' };
  const marks = Array.from({ length: stepCount }, (_, i) => ({ mm: from + i * every, label: `Mark ${i + 1}` }));
  return { marks, gap: every, items: [] };
}

function evenMarks({ space, count, width, ends, points, start }) {
  if (!(space > 0)) return { problem: 'Type or shoot the space to fill.' };
  const bad = countProblem(count);
  if (bad) return { problem: bad };
  const w = width || 0, off = start || 0;
  const spare = space - count * w;
  if (spare < -0.05) return { problem: "Those don't fit in the space." };
  let gap, lead;
  if (ends === 'flush') {
    gap = count > 1 ? spare / (count - 1) : spare / 2;
    lead = count > 1 ? 0 : gap;
  } else if (ends === 'half') { gap = spare / count; lead = gap / 2; } else { gap = spare / (count + 1); lead = gap; }
  const items = Array.from({ length: count }, (_, i) => { const from = off + lead + i * (w + gap); return { from, to: from + w }; });
  const marks = items.flatMap((it, i) => {
    const n = i + 1;
    if (!w || points === 'center') return [{ mm: (it.from + it.to) / 2, label: w ? `Item ${n} center` : `Mark ${n}` }];
    if (points === 'near') return [{ mm: it.from, label: `Item ${n} near edge` }];
    return [{ mm: it.from, label: `Item ${n} near edge` }, { mm: it.to, label: `Item ${n} far edge` }];
  });
  return { marks, gap, items, end: off + space };
}

/**
 * Compares a reading with the mark being looked for.
 * state 'on' within the tolerance, 'closer' when the measure is too far out, 'farther' when it's too close in.
 */
export function guide(reading, target, tolerance) {
  const off = reading - target;
  if (Math.abs(off) <= tolerance + 0.05) return { state: 'on', by: Math.abs(off) };
  return { state: off > 0 ? 'closer' : 'farther', by: Math.abs(off) };
}

/** Which mark to look for after this one is done: the next one not done, going round once; null when all are. */
export function nextMark(count, done, from) {
  for (let k = 1; k <= count; k++) { const i = (from + k) % count; if (!done.has(i)) return i; }
  return null;
}

/** The run from above: the wall, the items, the marks and where the measure is now. */
export function layoutSvg({ marks, items, end = 0 }, { target = null, done = new Set(), at = null } = {}) {
  const X0 = 16, X1 = 288, y = 62;
  const far = Math.max(...marks.map((m) => m.mm), end, at ?? 0, 1);
  const x = (mm) => X0 + (Math.max(0, mm) / far) * (X1 - X0);
  const p = [`<rect x="6" y="14" width="${X0 - 6}" height="82" class="box"/>`, `<line x1="${X0}" y1="${y}" x2="${X1}" y2="${y}" class="st" stroke-width="1.5"/>`];
  if (end) p.push(`<line x1="${x(end).toFixed(1)}" y1="30" x2="${x(end).toFixed(1)}" y2="${y + 10}" class="res" stroke-width="1.5" stroke-dasharray="3 3"/>`);
  for (const it of items) if (it.to > it.from) p.push(`<rect x="${x(it.from).toFixed(1)}" y="38" width="${Math.max(1, x(it.to) - x(it.from)).toFixed(1)}" height="22" class="box"/>`);
  const dense = marks.length > 14;
  marks.forEach((m, i) => {
    const cx = x(m.mm).toFixed(1), cls = i === target ? 'waiting' : done.has(i) ? 'dim' : 'st';
    p.push(`<line x1="${cx}" y1="${i === target ? 28 : 34}" x2="${cx}" y2="72" class="${cls}" stroke-width="${i === target ? 3 : 1.8}"/>`);
    if (!dense || i === target) p.push(`<text x="${cx}" y="20" font-size="10" text-anchor="middle" class="${i === target ? 'res-t' : 'lbl'}"${i === target ? ' font-weight="700"' : ''}>${i + 1}</text>`);
  });
  if (at != null) {
    const ax = x(at);
    p.push(`<line x1="${X0}" y1="86" x2="${ax.toFixed(1)}" y2="86" class="beam" stroke-width="1.8" stroke-dasharray="6 4"/>`);
    p.push(`<rect x="${(ax - 16).toFixed(1)}" y="81" width="16" height="10" rx="2" class="meter"/>`);
  }
  return `<svg viewBox="0 0 300 100" role="img" aria-label="${marks.length} marks along the run" class="diagram">${p.join('')}</svg>`;
}
