// Live camera: the camera's picture with what it recognises boxed, the laser's red dot found in the
// picture, and each reading pinned to the spot it was taken. Pins follow the scene as the camera moves
// by matching a small patch of picture around each one, frame to frame. That is a cheap tracker, not
// real AR: pins drift on plain walls, and are lost when their spot leaves the picture.
// Object recognition runs on this device with MediaPipe's object detector (third_party/mediapipe),
// which knows the 80 everyday COCO things (chairs, tables, people, TVs, ladders it doesn't).

// ---------- the red dot ----------

/**
 * Finds a laser dot: a small, bright, strongly red spot. rgba is the frame's pixels (w × h).
 * Returns { x, y, size, strength } with x and y as fractions of the frame, or null.
 * Big red things (a red chair, a fire extinguisher) are too large to count, and a dot's white-hot centre is
 * included by growing the spot from its red rim.
 */
export function findLaserDot(rgba, w, h, { minRed = 150, minLead = 65, maxArea = 0.004 } = {}) {
  const score = new Float32Array(w * h);
  let best = -1, bestScore = 0;
  for (let i = 0, p = 0; p < w * h; p++, i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const lead = r - Math.max(g, b);
    if (r >= minRed && lead >= minLead) {
      const s = lead + (r - 150) * 0.5;
      score[p] = s;
      if (s > bestScore) { bestScore = s; best = p; }
    }
  }
  if (best < 0) return null;
  // Grow a spot from the best pixel: red pixels, and very bright pixels next to them (the dot's centre burns white).
  const limit = Math.max(30, Math.round(maxArea * w * h));
  const seen = new Uint8Array(w * h);
  const stack = [best];
  seen[best] = 1;
  let n = 0, sx = 0, sy = 0, sw = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
  while (stack.length) {
    const p = stack.pop();
    const x = p % w, y = (p - x) / w;
    const wt = score[p] || 40;
    n++; sx += x * wt; sy += y * wt; sw += wt;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (n > limit) return null; // too big to be a laser dot
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (seen[q]) continue;
      const i = q * 4;
      const bright = rgba[i] > 235 && rgba[i + 1] > 200 && rgba[i + 2] > 200;
      if (score[q] > 0 || bright) { seen[q] = 1; stack.push(q); }
    }
  }
  if (n < 2) return null;
  // A dot is roughly round: reject long red streaks (a red cable, a stripe).
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (Math.max(bw, bh) > 3 * Math.min(bw, bh) + 2) return null;
  return { x: (sx / sw + 0.5) / w, y: (sy / sw + 0.5) / h, size: n, strength: Math.min(1, bestScore / 160) };
}

// ---------- the tracker ----------

/** Grey levels of an RGBA frame. */
export function toGray(rgba, w, h, out = new Uint8Array(w * h)) {
  for (let i = 0, p = 0; p < w * h; p++, i += 4) out[p] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return out;
}

/** A square patch of a grey frame around (x, y) in pixels, or null if it runs off the edge. */
export function patchAt(gray, w, h, x, y, half = 8) {
  x = Math.round(x); y = Math.round(y);
  if (x - half < 0 || y - half < 0 || x + half >= w || y + half >= h) return null;
  const size = half * 2 + 1;
  const out = new Uint8Array(size * size);
  let k = 0;
  for (let yy = y - half; yy <= y + half; yy++) for (let xx = x - half; xx <= x + half; xx++) out[k++] = gray[yy * w + xx];
  return out;
}

/** How much detail a patch has. Plain patches (a bare wall) can't be tracked reliably. */
export function texture(patch) {
  let sum = 0, sum2 = 0;
  for (const v of patch) { sum += v; sum2 += v * v; }
  const m = sum / patch.length;
  return Math.sqrt(Math.max(0, sum2 / patch.length - m * m));
}

/**
 * Looks for a patch near (x, y) in a grey frame. Returns { x, y, cost } at the best match, cost being the
 * mean absolute difference per pixel after allowing for a change in brightness, or null if it ran off the edge.
 */
export function findPatch(gray, w, h, patch, x, y, { half = 8, search = 12 } = {}) {
  const size = half * 2 + 1;
  let pm = 0;
  for (const v of patch) pm += v;
  pm /= patch.length;
  let best = null;
  x = Math.round(x); y = Math.round(y);
  for (let cy = y - search; cy <= y + search; cy++) {
    if (cy - half < 0 || cy + half >= h) continue;
    for (let cx = x - search; cx <= x + search; cx++) {
      if (cx - half < 0 || cx + half >= w) continue;
      let gm = 0;
      for (let yy = 0; yy < size; yy++) { const row = (cy - half + yy) * w + cx - half; for (let xx = 0; xx < size; xx++) gm += gray[row + xx]; }
      gm /= patch.length;
      const shift = gm - pm;
      let cost = 0, k = 0;
      for (let yy = 0; yy < size; yy++) {
        const row = (cy - half + yy) * w + cx - half;
        for (let xx = 0; xx < size; xx++) cost += Math.abs(gray[row + xx] - shift - patch[k++]);
        if (best && cost / patch.length >= best.cost) break;
      }
      cost /= patch.length;
      if (!best || cost < best.cost || (cost === best.cost && Math.hypot(cx - x, cy - y) < Math.hypot(best.x - x, best.y - y))) best = { x: cx, y: cy, cost };
    }
  }
  return best;
}

/** Cost of matching a patch centred exactly on (cx, cy), with the same brightness allowance as findPatch. */
function costAt(gray, w, h, patch, cx, cy, half) {
  if (cx - half < 0 || cy - half < 0 || cx + half >= w || cy + half >= h) return Infinity;
  const size = half * 2 + 1;
  let pm = 0, gm = 0;
  for (const v of patch) pm += v;
  for (let yy = 0; yy < size; yy++) { const row = (cy - half + yy) * w + cx - half; for (let xx = 0; xx < size; xx++) gm += gray[row + xx]; }
  const shift = (gm - pm) / patch.length;
  let cost = 0, k = 0;
  for (let yy = 0; yy < size; yy++) { const row = (cy - half + yy) * w + cx - half; for (let xx = 0; xx < size; xx++) cost += Math.abs(gray[row + xx] - shift - patch[k++]); }
  return cost / patch.length;
}

/** Sharpens a whole-pixel match to a fraction of a pixel by fitting a parabola through the neighbouring costs. */
function refine(gray, w, h, patch, hit, half) {
  const off = (l, c, r) => { const d = l - 2 * c + r; return Number.isFinite(d) && d > 0 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0; };
  return {
    x: hit.x + off(costAt(gray, w, h, patch, hit.x - 1, hit.y, half), hit.cost, costAt(gray, w, h, patch, hit.x + 1, hit.y, half)),
    y: hit.y + off(costAt(gray, w, h, patch, hit.x, hit.y - 1, half), hit.cost, costAt(gray, w, h, patch, hit.x, hit.y + 1, half)),
  };
}

/**
 * Pins that follow the picture. Coordinates in and out are fractions of the frame; work is done on a small
 * grey copy of each frame (track.w × track.h).
 */
export class PinTracker {
  constructor({ half = 8, search = 12, lostCost = 18 } = {}) {
    Object.assign(this, { half, search, lostCost });
    this.pins = [];
    this.gray = null; this.w = 0; this.h = 0;
    this.moved = { x: 0, y: 0, n: 0 };
  }
  /** Feed the next frame's pixels (RGBA, w × h). Moves every pin. */
  frame(rgba, w, h) {
    this.gray = toGray(rgba, w, h, this.gray?.length === w * h ? this.gray : undefined);
    this.w = w; this.h = h;
    let mx = 0, my = 0, n = 0;
    for (const p of this.pins) {
      if (p.lost || !p.patch) continue;
      const hit = findPatch(this.gray, w, h, p.patch, p.x * w, p.y * h, { half: this.half, search: this.search });
      if (!hit || hit.cost > this.lostCost) { p.misses = (p.misses || 0) + 1; if (p.misses > 8) p.lost = true; continue; }
      const sub = refine(this.gray, w, h, p.patch, hit, this.half);
      mx += sub.x / w - p.x; my += sub.y / h - p.y; n++;
      p.misses = 0;
      p.x = sub.x / w; p.y = sub.y / h;
      // The patch isn't refreshed: matching against the original patch keeps a still pin from creeping.
      // It is lost instead when the view changes too much (walking up close, turning the phone a lot).
    }
    // Pins on plain surfaces have no patch: move them with the others.
    if (n) for (const p of this.pins) if (!p.lost && !p.patch) { p.x += mx / n; p.y += my / n; if (p.x < 0 || p.y < 0 || p.x > 1 || p.y > 1) p.lost = true; }
    this.moved = { x: n ? mx / n : 0, y: n ? my / n : 0, n };
  }
  /** Adds a pin at (x, y), fractions. Grabs the patch around it from the last frame. */
  add(pin) {
    const p = { lost: false, misses: 0, ...pin };
    if (this.gray) {
      const patch = patchAt(this.gray, this.w, this.h, p.x * this.w, p.y * this.h, this.half);
      p.patch = patch && texture(patch) >= 6 ? patch : null;
    }
    this.pins.push(p);
    return p;
  }
  clear() { this.pins = []; }
}

// ---------- recognised objects ----------

/**
 * The detection a point falls in. When boxes overlap (a cup on a table), the smallest wins, since that is
 * what the dot is most likely on. boxes: [{ name, score, x, y, w, h }] in fractions.
 */
export function objectAt(boxes, pt) {
  let best = null;
  for (const b of boxes) {
    if (pt.x < b.x || pt.y < b.y || pt.x > b.x + b.w || pt.y > b.y + b.h) continue;
    if (!best || b.w * b.h < best.w * best.h) best = b;
  }
  return best;
}

/** Plain names for the detector's labels. */
export const nice = (name) => ({ 'dining table': 'table', 'tv': 'TV', 'potted plant': 'plant', 'cell phone': 'phone' }[name] || name);

const MP = new URL('../third_party/mediapipe/', import.meta.url).href;

/** Loads the object detector. Resolves to { detect(video, ms) → boxes }. Throws if the browser can't run it. */
export async function loadDetector() {
  const { FilesetResolver, ObjectDetector } = await import(`${MP}vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${MP}wasm`);
  const make = (delegate) => ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${MP}efficientdet_lite0.tflite`, delegate },
    runningMode: 'VIDEO', scoreThreshold: 0.4, maxResults: 8,
  });
  let det;
  try { det = await make('GPU'); } catch { det = await make('CPU'); }
  let last = -1;
  return {
    detect(video, ms) {
      if (ms <= last) ms = last + 1;
      last = ms;
      const vw = video.videoWidth, vh = video.videoHeight;
      const r = det.detectForVideo(video, ms);
      return (r.detections || []).map((d) => ({
        name: nice(d.categories?.[0]?.categoryName || 'thing'), score: d.categories?.[0]?.score || 0,
        x: d.boundingBox.originX / vw, y: d.boundingBox.originY / vh, w: d.boundingBox.width / vw, h: d.boundingBox.height / vh,
      }));
    },
    close() { try { det.close(); } catch { /* already closed */ } },
  };
}
