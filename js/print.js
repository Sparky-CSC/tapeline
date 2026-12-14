// Printing: one print document, laid out for a sheet of paper, a receipt roll or labels.
// The page layouts go through the browser's print dialog, so any printer the device can print to works.
// The receipt and label encoders (ESC/POS, TSPL, ZPL) send straight to a printer, see printers.js.
import { toolById } from './tools.js';
import { headline, details, stamp } from './export.js';

/** Label sizes people commonly load, in millimetres. */
export const LABEL_SIZES = [
  { id: '51x25', label: '2" × 1"', w: 50.8, h: 25.4 },
  { id: '57x32', label: '2¼" × 1¼"', w: 57.15, h: 31.75 },
  { id: '76x51', label: '3" × 2"', w: 76.2, h: 50.8 },
  { id: '102x152', label: '4" × 6"', w: 101.6, h: 152.4 },
  { id: '40x30', label: '40 × 30 mm', w: 40, h: 30 },
  { id: '50x30', label: '50 × 30 mm', w: 50, h: 30 },
  { id: '62x29', label: '62 × 29 mm', w: 62, h: 29 },
];
export const labelSize = (id) => LABEL_SIZES.find((s) => s.id === id) || LABEL_SIZES[0];

/** Receipt rolls: printable characters per line in the printer's standard font. */
export const RECEIPT_WIDTHS = [
  { id: '58', label: '58 mm (2¼")', mm: 58, cols: 32 },
  { id: '80', label: '80 mm (3⅛")', mm: 80, cols: 48 },
];
export const receiptWidth = (id) => RECEIPT_WIDTHS.find((w) => w.id === String(id)) || RECEIPT_WIDTHS[0];

const when = (ms) => stamp(ms).slice(0, 16);

/** What gets printed: a title and one item per measurement, already formatted in the chosen units. */
export function printDoc(entries, fmt, { title = 'Tapeline measurements', now = Date.now() } = {}) {
  const projects = [...new Set(entries.map((e) => e.project).filter(Boolean))];
  const items = entries.map((e) => {
    const tool = toolById(e.tool);
    const toolTitle = tool?.title ?? e.tool;
    return {
      heading: e.label || toolTitle,
      tool: e.label ? toolTitle : '',
      value: headline(e, fmt),
      details: details(e, fmt),
      note: e.note || '',
      project: e.project || '',
      when: when(e.at ?? now),
      by: e.by || '',
      typed: (e.typed || []).some(Boolean),
    };
  });
  return {
    title,
    sub: [projects.length === 1 ? projects[0] : projects.length ? `${projects.length} projects` : '', `${items.length} ${items.length === 1 ? 'measurement' : 'measurements'}`].filter(Boolean).join(' · '),
    printed: when(now),
    single: items.length === 1,
    items,
  };
}

// ---------- plain text for thermal printers ----------

const ASCII = { '²': '^2', '³': '^3', '·': '-', '×': 'x', '–': '-', '—': '-', '’': "'", '‘': "'", '“': '"', '”': '"', '…': '...', '¼': '1/4', '½': '1/2', '¾': '3/4', '⅛': '1/8' };

/** Thermal printers' built-in fonts are plain ASCII: ft² becomes ft^2, and accents drop off. */
export function ascii(s) {
  return String(s ?? '')
    .replace(/[²³·×–—’‘“”…¼½¾⅛]/g, (c) => ASCII[c])
    .replace(/ ft\^2/g, ' sq ft').replace(/ ft\^3/g, ' cu ft').replace(/ m\^2/g, ' sq m').replace(/ m\^3/g, ' cu m')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e\n\r]/g, '?');
}

/** Wraps text to lines of at most `cols` characters, breaking at spaces and at " · " separators where it can. */
export function wrap(text, cols) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      if (!word) continue;
      if (!line) line = word;
      else if (line.length + 1 + word.length <= cols) line += ' ' + word;
      else { out.push(line); line = word; }
      while (line.length > cols) { out.push(line.slice(0, cols)); line = line.slice(cols); }
    }
    if (line) out.push(line);
  }
  return out;
}

const enc = (s) => Uint8Array.from(ascii(s), (c) => c.charCodeAt(0));
function concat(parts) {
  const bytes = parts.map((p) => (typeof p === 'string' ? enc(p) : p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0));
  let i = 0;
  for (const b of bytes) { out.set(b, i); i += b.length; }
  return out;
}

// ---------- ESC/POS (receipt printers) ----------

const ESC = 0x1b, GS = 0x1d, LF = '\n';
const P = {
  init: [ESC, 0x40],
  left: [ESC, 0x61, 0], center: [ESC, 0x61, 1],
  bold: (on) => [ESC, 0x45, on ? 1 : 0],
  size: (w, h) => [GS, 0x21, ((w - 1) << 4) | (h - 1)],
  feed: (n) => [ESC, 0x64, n],
  cut: [GS, 0x56, 0x42, 0x00],
};

/**
 * A receipt: title, then each measurement with its result in double size, its shots and note.
 * cols is characters per line in the normal font (32 on 58 mm paper, 48 on 80 mm).
 */
export function escpos(doc, { cols = 32, cut = true } = {}) {
  const rule = '-'.repeat(cols) + LF;
  const parts = [P.init, P.center, P.bold(true), P.size(2, 2), ...wrap(ascii(doc.title), Math.floor(cols / 2)).map((l) => l + LF), P.size(1, 1), P.bold(false)];
  if (doc.sub) parts.push(...wrap(ascii(doc.sub), cols).map((l) => l + LF));
  parts.push(`Printed ${doc.printed}` + LF, P.left, rule);
  for (const it of doc.items) {
    parts.push(P.bold(true), ...wrap(ascii(it.heading + (it.tool ? ` (${it.tool})` : '')), cols).map((l) => l + LF), P.bold(false));
    parts.push(P.size(2, 2), ...wrap(ascii(it.value), Math.floor(cols / 2)).map((l) => l + LF), P.size(1, 1));
    const lines = [it.details, it.note, [it.project, it.when, it.by && `by ${it.by}`, it.typed && 'typed'].filter(Boolean).join(' - ')].filter(Boolean);
    for (const l of lines) parts.push(...wrap(ascii(l), cols).map((x) => x + LF));
    parts.push(rule);
  }
  parts.push(P.center, 'Tapeline' + LF, P.feed(4));
  if (cut) parts.push(P.cut);
  return concat(parts);
}

// ---------- labels ----------

/** What goes on one label: the result big, then what it is, then project and date. */
export function labelLines(it) {
  return {
    value: it.value,
    heading: it.heading + (it.tool ? ` - ${it.tool}` : ''),
    small: [it.project, it.when].filter(Boolean).join(' - '),
  };
}

const dots = (mm, dpi) => Math.round((mm * dpi) / 25.4);

// TSPL's built-in bitmap fonts, as [name, width, height] in printer dots.
const TSPL_FONTS = [['5', 32, 48], ['4', 24, 32], ['3', 16, 24], ['2', 12, 20], ['1', 8, 12]];
const tsplText = (s) => ascii(s).replace(/"/g, '\\["]');

/** Picks the biggest font (and multiplier) that fits `text` in `width` dots and `maxH` dots tall. */
function tsplFit(text, width, maxH) {
  const fits = [];
  for (const mul of [1, 2, 3]) {
    for (const [name, w, h] of TSPL_FONTS) {
      if (text.length * w * mul <= width && h * mul <= maxH) fits.push({ name, w: w * mul, h: h * mul, mul });
    }
  }
  // Tallest wins; at the same height, the font drawn at that size beats a smaller one scaled up.
  fits.sort((a, b) => b.h - a.h || a.mul - b.mul);
  if (fits.length) return fits[0];
  const [name, w, h] = TSPL_FONTS.at(-1);
  return { name, w, h, mul: 1 };
}

/**
 * TSPL / TSPL2, used by most Bluetooth and USB label printers sold for shipping labels
 * (TSC, Munbyn, iDPRT, Xprinter, Rollo, HPRT and many others). One label per measurement.
 */
export function tspl(doc, { w = 50.8, h = 25.4, gap = 3, dpi = 203, copies = 1 } = {}) {
  const W = dots(w, dpi), H = dots(h, dpi), m = dots(2, dpi);
  const room = W - 2 * m;
  const out = [];
  for (const it of doc.items) {
    const L = labelLines(it);
    out.push(`SIZE ${w} mm,${h} mm`, `GAP ${gap} mm,0 mm`, 'DIRECTION 1', 'CLS');
    let y = m;
    const big = tsplFit(ascii(L.value), room, H * 0.5);
    out.push(`TEXT ${m},${y},"${big.name}",0,${big.mul},${big.mul},"${tsplText(L.value)}"`);
    y += big.h + m;
    for (const text of [L.heading, L.small]) {
      if (!text) continue;
      const f = tsplFit(ascii(text), room, Math.max(20, Math.round(H * 0.16)));
      if (y + f.h > H - Math.round(m / 2)) break;
      const fit = Math.floor(room / f.w);
      out.push(`TEXT ${m},${y},"${f.name}",0,${f.mul},${f.mul},"${tsplText(ascii(text).slice(0, fit))}"`);
      y += f.h + Math.round(m / 2);
    }
    out.push(`PRINT 1,${copies}`);
  }
  return concat([out.join('\r\n') + '\r\n']);
}

const zplText = (s) => ascii(s).replace(/[\\^~_]/g, (c) => '_' + c.charCodeAt(0).toString(16).toUpperCase());

/** ZPL II, for Zebra label printers and the many others that understand it. One label per measurement. */
export function zpl(doc, { w = 50.8, h = 25.4, dpi = 203, copies = 1 } = {}) {
  const W = dots(w, dpi), H = dots(h, dpi), m = dots(2, dpi);
  const room = W - 2 * m;
  const out = [];
  for (const it of doc.items) {
    const L = labelLines(it);
    // Font 0 is roughly as wide as 0.6 of its height.
    const bigH = Math.max(20, Math.min(Math.round(H * 0.45), Math.floor(room / (0.6 * Math.max(4, L.value.length)))));
    const smallFor = (t) => Math.max(14, Math.min(Math.round(H * 0.16), dots(4, dpi), Math.floor(room / (0.6 * Math.max(4, t.length)))));
    let y = m;
    const parts = ['^XA', '^CI0', `^PW${W}`, `^LL${H}`, '^LH0,0'];
    parts.push(`^FO${m},${y}^A0N,${bigH},${bigH}^FB${room},1,0,L^FH^FD${zplText(L.value)}^FS`);
    y += bigH + Math.round(m / 2);
    for (const text of [L.heading, L.small]) {
      const smallH = smallFor(text || '');
      if (!text || y + smallH > H - m / 2) continue;
      parts.push(`^FO${m},${y}^A0N,${smallH},${smallH}^FB${room},1,0,L^FH^FD${zplText(text)}^FS`);
      y += smallH + Math.round(m / 2);
    }
    parts.push(`^PQ${copies}`, '^XZ');
    out.push(parts.join(''));
  }
  return concat([out.join('\n') + '\n']);
}

/** Bytes for a direct printer, by its command language. */
export function encode(doc, printer) {
  if (printer.lang === 'escpos') return escpos(doc, { cols: receiptWidth(printer.width).cols, cut: printer.cut !== false });
  const size = printer.labelSize === 'custom' ? { w: Number(printer.labelW) || 50.8, h: Number(printer.labelH) || 25.4 } : labelSize(printer.labelSize);
  const opts = { ...size, dpi: Number(printer.dpi) || 203 };
  return printer.lang === 'zpl' ? zpl(doc, opts) : tspl(doc, opts);
}

// ---------- the page, receipt and label layouts for the print dialog ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * HTML for the browser's print dialog and the CSS @page rule that sets the paper.
 * layout: { kind: 'page' } | { kind: 'receipt', mm } | { kind: 'label', w, h } (mm).
 */
export function printHtml(doc, layout) {
  if (layout.kind === 'label') {
    const page = `@page { size: ${layout.w}mm ${layout.h}mm; margin: 0; }`;
    const html = doc.items.map((it) => {
      const L = labelLines(it);
      const big = Math.min(layout.h * 0.34, (layout.w - 4) / (0.62 * Math.max(4, L.value.length))).toFixed(2);
      return `<section class="p-label" style="width:${layout.w}mm;height:${layout.h}mm"><div class="p-big" style="font-size:${big}mm">${esc(L.value)}</div><div class="p-what">${esc(L.heading)}</div><div class="p-small">${esc(L.small)}</div></section>`;
    }).join('');
    return { html: `<div class="p-labels" style="--lw:${layout.w}mm;--lh:${layout.h}mm">${html}</div>`, page };
  }
  if (layout.kind === 'receipt') {
    // Roll paper has no fixed length, so the page is made as long as the receipt (roughly) to print it in one piece.
    const long = Math.round(36 + doc.items.reduce((n, it) => n + 22 + 4 * Math.ceil(((it.details || '').length + (it.note || '').length) / 32), 0));
    const page = `@page { size: ${layout.mm}mm ${long}mm; margin: 2mm; }`;
    const items = doc.items.map((it) => `<div class="p-item"><div class="p-head">${esc(it.heading)}${it.tool ? ` <span>(${esc(it.tool)})</span>` : ''}</div><div class="p-val">${esc(it.value)}</div>${it.details ? `<div>${esc(it.details)}</div>` : ''}${it.note ? `<div>${esc(it.note)}</div>` : ''}<div class="p-meta">${esc([it.project, it.when, it.by && `by ${it.by}`].filter(Boolean).join(' · '))}</div></div>`).join('');
    return { html: `<div class="p-receipt" style="width:${layout.mm - 4}mm"><h1>${esc(doc.title)}</h1><p>${esc(doc.sub)}</p><p>Printed ${esc(doc.printed)}</p>${items}<p class="p-end">Tapeline</p></div>`, page };
  }
  const page = '@page { margin: 14mm; }';
  const rows = doc.items.map((it) => `<tr><td><strong>${esc(it.heading)}</strong>${it.tool ? `<br><span class="p-muted">${esc(it.tool)}</span>` : ''}</td><td class="p-val">${esc(it.value)}</td><td>${esc(it.details)}${it.note ? `<br><em>${esc(it.note)}</em>` : ''}</td><td>${esc(it.project)}</td><td>${esc(it.when)}${it.by ? `<br>${esc(it.by)}` : ''}${it.typed ? '<br>typed' : ''}</td></tr>`).join('');
  return {
    html: `<div class="p-page"><h1>${esc(doc.title)}</h1><p class="p-muted">${esc(doc.sub)} · Printed ${esc(doc.printed)}</p><table><thead><tr><th>Measurement</th><th>Result</th><th>Shots and details</th><th>Project</th><th>Taken</th></tr></thead><tbody>${rows}</tbody></table></div>`,
    page,
  };
}
