// Photos with measurements on them. A photo sheet is a picture plus marks: dimension lines (two ends)
// and pins (one point, from the live camera). Points are stored as fractions of the picture's width
// and height (0..1), so they stay put however big the picture is drawn. Sheets live in this browser's
// IndexedDB, because pictures are too big for localStorage. They are not shared through the Sheet.
import { formatLength, otherSystem } from './units.js';

export const MAX_EDGE = 2048;
export const JPEG_QUALITY = 0.85;
export const COLORS = { tape: '#f4c21b', ink: '#26292c', white: '#ffffff', wait: '#1c5da8' };

// ---------- the data ----------

/**
 * Sheet: { id, at, updated, title, project, note, w, h, marks: [Mark], image: Blob, thumb: Blob }.
 * Mark: { id, kind: 'line' | 'pin' | 'arrow' | 'note', a: {x, y}, b: {x, y} (lines, and arrows' tips), mm (null while waiting), typed,
 *         label, object, device, entryId, at }.
 * Arrows and notes carry only a label: they have no length, no number and no History entry.
 */
export function newSheet({ title = '', project = '', w, h, now = Date.now() } = {}) {
  return { id: uid(), at: now, updated: now, title, project, note: '', w, h, marks: [] };
}

export function newMark(kind, a, b, extra = {}) {
  const m = { id: uid(), kind, a: clampPt(a), mm: null, typed: false, label: '', object: '', device: '', entryId: '', at: Date.now(), ...extra };
  if (kind === 'line' || kind === 'arrow') m.b = clampPt(b);
  else delete m.b;
  return m;
}

/** True for the marks that hold a length; false for arrows and notes. */
export const measured = (m) => m.kind !== 'arrow' && m.kind !== 'note';
/** A mark's number on the photo, counting only the ones with a length. */
export const markNumber = (marks, m) => marks.filter(measured).indexOf(m) + 1;

const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);
export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const clampPt = (p) => ({ x: clamp01(p.x), y: clamp01(p.y) });

/** A line for a reading that came in with nothing waiting: across the middle, stepped down so new ones don't sit on top of each other. */
export function middleLine(count) {
  const y = 0.5 + (((count % 7) - 3) * 0.08);
  return { a: { x: 0.3, y }, b: { x: 0.7, y } };
}

/** Where a mark's value pill sits, in the same units as the points given (fractions or pixels). */
export function anchorOf(m) {
  return m.kind === 'line' ? { x: (m.a.x + m.b.x) / 2, y: (m.a.y + m.b.y) / 2 } : m.a;
}

/** Distance from point p to segment ab, all in pixels. */
export function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * What is under a pointer at p (pixels) on a picture drawn w × h pixels.
 * Returns { mark, part: 'a' | 'b' | 'body' } or null. Ends of the selected mark win, then the nearest mark.
 */
export function hitTest(marks, p, w, h, { selectedId = null, reach = 22 } = {}) {
  const px = (q) => ({ x: q.x * w, y: q.y * h });
  const sel = marks.find((m) => m.id === selectedId);
  if (sel?.b) {
    for (const part of ['a', 'b']) if (Math.hypot(p.x - sel[part].x * w, p.y - sel[part].y * h) <= reach) return { mark: sel, part };
  }
  let best = null, bestD = Infinity;
  for (const m of marks) {
    const pa = px(m.a);
    let d;
    if (m.b) {
      const pb = px(m.b), mid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
      d = Math.min(distToSegment(p, pa, pb), Math.hypot(p.x - mid.x, p.y - mid.y) - 12);
    } else if (m.kind === 'note') {
      // The words run out to both sides of the point.
      d = Math.hypot(Math.max(0, Math.abs(p.x - pa.x) - Math.min(100, (m.label || '').length * 4)), p.y - pa.y);
    } else {
      d = Math.min(Math.hypot(p.x - pa.x, p.y - pa.y), Math.hypot(p.x - pa.x, p.y - (pa.y - 22)) - 12);
    }
    if (d < bestD) { bestD = d; best = m; }
  }
  return best && bestD <= reach ? { mark: best, part: best.b ? 'body' : 'a' } : null;
}

/** Moves a mark (or one end of a line) by dx, dy in fractions, keeping it on the picture. */
export function moveMark(m, part, dx, dy) {
  if (part === 'a' || part === 'b') { m[part] = clampPt({ x: m[part].x + dx, y: m[part].y + dy }); return m; }
  const pts = m.b ? [m.a, m.b] : [m.a];
  // Whole mark: don't let either end fall off the edge.
  const minX = Math.min(...pts.map((q) => q.x)), maxX = Math.max(...pts.map((q) => q.x));
  const minY = Math.min(...pts.map((q) => q.y)), maxY = Math.max(...pts.map((q) => q.y));
  const ddx = Math.max(-minX, Math.min(1 - maxX, dx)), ddy = Math.max(-minY, Math.min(1 - maxY, dy));
  m.a = { x: m.a.x + ddx, y: m.a.y + ddy };
  if (m.b) m.b = { x: m.b.x + ddx, y: m.b.y + ddy };
  return m;
}

export const markValue = (m, fmt) => (m.mm == null ? 'Waiting…' : formatLength(m.mm, fmt));
export const markTitle = (m, i) => m.label || m.object || { arrow: 'Arrow', note: 'Note' }[m.kind] || `Measurement ${i + 1}`;

/** Rows for the table under a printed photo, and for the list beside the editor. */
export function markRows(sheet, fmt, { second = true } = {}) {
  return sheet.marks.filter(measured).map((m, i) => ({
    n: i + 1,
    label: m.label || '',
    object: m.object || '',
    value: m.mm == null ? '' : formatLength(m.mm, fmt),
    other: m.mm == null || !second ? '' : otherSystem(m.mm, fmt),
    typed: !!m.typed,
    kind: m.kind,
    at: m.mm == null ? 0 : m.at,
  }));
}

export function sheetSummary(sheet, fmt) {
  const done = sheet.marks.filter((m) => m.mm != null);
  return `${done.length} ${done.length === 1 ? 'measurement' : 'measurements'}${done.length ? `: ${done.slice(0, 3).map((m) => formatLength(m.mm, fmt)).join(', ')}${done.length > 3 ? '…' : ''}` : ''}`;
}

const pad = (n) => String(n).padStart(2, '0');
export function photoFileName(sheet, d = new Date(sheet.updated || Date.now())) {
  const t = (sheet.title || sheet.project || 'photo').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'photo';
  return `Tapeline-photo-${t}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.jpg`;
}

// ---------- drawing ----------

/**
 * Draws the marks onto a 2D canvas context, over a picture already drawn at w × h.
 * s is the stroke scale: 1 on screen, bigger for a full-size export so the marks look the same.
 */
export function drawMarks(ctx, sheet, w, h, fmt, { s = 1, selectedId = null, waitingId = null } = {}) {
  for (const m of sheet.marks) if (!measured(m)) drawNote(ctx, m, w, h, { s, selected: m.id === selectedId });
  sheet.marks.filter(measured).forEach((m, i) => drawMark(ctx, m, m.n ?? i + 1, w, h, fmt, { s, selected: m.id === selectedId, waiting: m.id === waitingId || m.mm == null }));
}

/** An arrow (its words sit at the tail) or a note on its own. */
function drawNote(ctx, m, w, h, { s, selected }) {
  const a = { x: m.a.x * w, y: m.a.y * h };
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (m.kind === 'arrow') {
    const b = { x: m.b.x * w, y: m.b.y * h };
    const ang = Math.atan2(b.y - a.y, b.x - a.x), head = Math.min(18 * s, Math.max(8 * s, Math.hypot(b.x - a.x, b.y - a.y) / 2));
    const path = () => {
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      for (const side of [-0.5, 0.5]) { ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - Math.cos(ang + side) * head, b.y - Math.sin(ang + side) * head); }
    };
    path(); ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 8 * s; ctx.stroke();
    path(); ctx.strokeStyle = COLORS.white; ctx.lineWidth = 4 * s; ctx.stroke();
    if (selected) for (const q of [a, b]) {
      ctx.beginPath(); ctx.arc(q.x, q.y, 11 * s, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fill(); ctx.lineWidth = 2.5 * s; ctx.strokeStyle = COLORS.tape; ctx.stroke();
    }
  }
  if (m.label) {
    ctx.font = `700 ${14 * s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    const text = ellipsize(ctx, m.label, Math.min(260 * s, w - 24 * s));
    const bw = ctx.measureText(text).width + 18 * s, bh = 26 * s;
    const x = Math.max(2 * s, Math.min(w - bw - 2 * s, a.x - bw / 2)), y = Math.max(2 * s, Math.min(h - bh - 2 * s, a.y - bh / 2));
    ctx.fillStyle = COLORS.white; roundRect(ctx, x, y, bw, bh, 6 * s); ctx.fill();
    ctx.lineWidth = (selected ? 3 : 2) * s; ctx.strokeStyle = selected ? COLORS.tape : COLORS.ink; ctx.stroke();
    ctx.fillStyle = COLORS.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 9 * s, y + bh / 2 + 0.5 * s);
  }
  ctx.restore();
}

function drawMark(ctx, m, n, w, h, fmt, { s, selected, waiting }) {
  const a = { x: m.a.x * w, y: m.a.y * h };
  const color = waiting ? COLORS.wait : COLORS.tape;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  let anchor = a;
  if (m.kind === 'line') {
    const b = { x: m.b.x * w, y: m.b.y * h };
    anchor = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const tick = 9 * s, nx = -Math.sin(ang) * tick, ny = Math.cos(ang) * tick;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.moveTo(a.x - nx, a.y - ny); ctx.lineTo(a.x + nx, a.y + ny);
      ctx.moveTo(b.x - nx, b.y - ny); ctx.lineTo(b.x + nx, b.y + ny);
    };
    path(); ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 6 * s; ctx.stroke();
    path(); ctx.strokeStyle = color; ctx.lineWidth = 3 * s; ctx.stroke();
    if (selected) for (const q of [a, b]) {
      ctx.beginPath(); ctx.arc(q.x, q.y, 11 * s, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fill();
      ctx.lineWidth = 2.5 * s; ctx.strokeStyle = COLORS.white; ctx.stroke();
    }
  } else {
    ctx.beginPath(); ctx.arc(a.x, a.y, 7 * s, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 3 * s; ctx.strokeStyle = COLORS.ink; ctx.stroke();
    if (selected) { ctx.beginPath(); ctx.arc(a.x, a.y, 13 * s, 0, Math.PI * 2); ctx.lineWidth = 2.5 * s; ctx.strokeStyle = COLORS.white; ctx.stroke(); }
  }
  drawPill(ctx, m, n, anchor, w, h, fmt, { s, color, selected, offset: m.kind === 'pin' ? 22 * s : 0 });
  ctx.restore();
}

function drawPill(ctx, m, n, at, w, h, fmt, { s, color, selected, offset }) {
  const text = markValue(m, fmt);
  const sub = m.label || m.object || '';
  const font = (px, weight) => `${weight} ${px * s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.font = font(15, 800);
  const tw = ctx.measureText(text).width;
  ctx.font = font(12, 600);
  const sw = sub ? Math.min(ctx.measureText(sub).width, 220 * s) : 0;
  const r = 10 * s, padX = 9 * s, num = 20 * s;
  const pw = num + 6 * s + tw + padX * 2 - 4 * s;
  const ph = (sub ? 38 : 24) * s;
  let x = at.x - pw / 2, y = at.y - ph / 2 - offset;
  x = Math.max(2 * s, Math.min(w - pw - 2 * s, x));
  y = Math.max(2 * s, Math.min(h - ph - 2 * s, y));
  const boxW = Math.max(pw, sub ? sw + padX * 2 : 0);
  ctx.fillStyle = 'rgba(38,41,44,.92)';
  roundRect(ctx, x, y, boxW, ph, r); ctx.fill();
  if (selected) { ctx.lineWidth = 2 * s; ctx.strokeStyle = COLORS.white; ctx.stroke(); }
  // Number in a yellow circle.
  const cy = y + 12 * s;
  ctx.beginPath(); ctx.arc(x + padX - 2 * s + num / 2, cy, num / 2, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  ctx.fillStyle = color === COLORS.wait ? COLORS.white : COLORS.ink; ctx.font = font(12, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(n), x + padX - 2 * s + num / 2, cy + 0.5 * s);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.white; ctx.font = font(15, 800);
  ctx.fillText(text, x + padX + num + 2 * s, cy + 0.5 * s);
  if (sub) {
    ctx.font = font(12, 600); ctx.fillStyle = '#e8ecef';
    ctx.fillText(ellipsize(ctx, sub, boxW - padX * 2), x + padX, y + 28 * s);
  }
}

function ellipsize(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Stroke scale for drawing on the full-size picture, so marks look about as big as they do on a phone screen. */
export const exportScale = (w, h) => Math.max(1, Math.max(w, h) / 600);

// ---------- pictures (browser only) ----------

export async function loadBitmap(blob) {
  if (globalThis.createImageBitmap) {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** Shrinks a picture to at most MAX_EDGE on its long side and re-encodes it as JPEG. Accepts a Blob, a bitmap, a video or a canvas. */
export async function prepareImage(source, maxEdge = MAX_EDGE) {
  const bmp = source instanceof Blob ? await loadBitmap(source) : source;
  const sw = bmp.videoWidth || bmp.width, sh = bmp.videoHeight || bmp.height;
  const k = Math.min(1, maxEdge / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const image = await toBlob(c, 'image/jpeg', JPEG_QUALITY);
  const tk = Math.min(1, 320 / Math.max(w, h));
  const t = Object.assign(document.createElement('canvas'), { width: Math.round(w * tk), height: Math.round(h * tk) });
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  const thumb = await toBlob(t, 'image/jpeg', 0.7);
  return { image, thumb, w, h };
}

export const toBlob = (canvas, type, q) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make the picture"))), type, q));

/** The picture with its marks drawn on, full size, as a JPEG Blob. */
export async function annotatedBlob(sheet, image, fmt) {
  const bmp = await loadBitmap(image);
  const c = Object.assign(document.createElement('canvas'), { width: sheet.w, height: sheet.h });
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, 0, 0, sheet.w, sheet.h);
  drawMarks(ctx, sheet, sheet.w, sheet.h, fmt, { s: exportScale(sheet.w, sheet.h) });
  return toBlob(c, 'image/jpeg', 0.9);
}

// ---------- storage ----------

const DB = 'tapeline', STORE = 'photos';
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Storage refused, maybe full'));
  });
};

export const photoStore = {
  available: () => 'indexedDB' in globalThis,
  /** Every sheet, newest first. Each includes its image and thumbnail Blobs. */
  async list() {
    const all = await tx('readonly', (s) => s.getAll());
    return all.sort((x, y) => (y.updated || y.at) - (x.updated || x.at));
  },
  get: (id) => tx('readonly', (s) => s.get(id)),
  put: (sheet) => tx('readwrite', (s) => { s.put(sheet); }),
  remove: (id) => tx('readwrite', (s) => { s.delete(id); }),
};
