// CSV export in the same layout as the Tapeline app's, so files from both open the same way.
import { toolById, results, isOpen, inputKind } from './tools.js';
import { formatLength, formatArea, formatVolume, formatAngle } from './units.js';

export function valueText(r, fmt) {
  switch (r.kind) {
    case 'length': return formatLength(r.v, fmt);
    case 'area': return formatArea(r.v, fmt);
    case 'volume': return formatVolume(r.v, fmt);
    case 'angle': return formatAngle(r.v);
    case 'text': return r.v;
    default: return r.label;
  }
}

/** One of a tool's inputs as text: a length, or an angle for the tools that take one. */
export const inputText = (tool, i, v, fmt) => (inputKind(tool, i) === 'angle' ? formatAngle(v) : formatLength(v, fmt));

/** The main result of an entry, like 12' 3 1/2" or 143.20 ft². */
export function headline(e, fmt) {
  const tool = toolById(e.tool);
  if (!tool) return e.inputs.join(' ');
  const first = results(tool, e.inputs)[0];
  return first ? valueText(first, fmt) : '(incomplete)';
}

export function details(e, fmt) {
  const tool = toolById(e.tool);
  if (!tool) return '';
  const names = isOpen(tool) ? e.inputs.map((_, i) => `Shot ${i + 1}`) : tool.inputs;
  const shots = e.inputs.map((mm, i) => `${names[i] ?? `Shot ${i + 1}`} ${inputText(tool, i, mm, fmt)}`);
  const extra = results(tool, e.inputs).slice(1).map((r) => `${r.label} ${valueText(r, fmt)}`);
  return (tool.id === 'DISTANCE' ? extra : [...shots, ...extra]).join(' · ');
}

const pad = (n) => String(n).padStart(2, '0');
export const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
export const fileName = (d = new Date()) => `Tapeline-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.csv`;

const cell = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

export function csv(entries, fmt) {
  const rows = ['Date,Project,Label,Tool,Result,Details,Shots (mm),Typed,Measure,Note,Taken by'];
  for (const e of entries) {
    const tool = toolById(e.tool);
    rows.push([
      stamp(e.at), e.project || '', e.label || '', tool?.title ?? e.tool, headline(e, fmt), details(e, fmt),
      e.inputs.map((v, i) => (inputKind(tool, i) === 'angle' ? formatAngle(v) : Math.round(v))).join(' '), (e.typed || []).some(Boolean) ? 'yes' : '', e.device || '', e.note || '', e.by || '',
    ].map((v) => cell(String(v))).join(','));
  }
  return rows.join('\n') + '\n';
}
