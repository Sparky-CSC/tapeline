// Room plans: a closed outline of walls plus doors, windows, platforms and flats. Laser readings set the
// lengths, and the outline is re-solved so the measured walls keep their lengths and square corners stay
// square. Everything here is plain data and maths (no page), so it can be tested. Lengths are millimetres,
// x runs right and y runs down the page. Walls go clockwise, so from inside the room a wall starts at its left end.
import { formatLength, formatArea, formatVolume, otherSystem } from './units.js';

export const DEFAULT_HEIGHT = 2438; // 8 ft, until the ceiling is measured
export const PLAN_COLORS = { paper: '#fbfcfc', ink: '#26292c', soft: '#5b6268', grid: '#dfe4e8', tape: '#f4c21b', wait: '#1c5da8', floor: '#f1efe8', box: '#ecd9a8', white: '#ffffff' };

export const OPENINGS = {
  door: { title: 'Door', width: 914, height: 2032, sill: 0 },
  window: { title: 'Window', width: 914, height: 1219, sill: 914 },
  opening: { title: 'Opening', width: 1219, height: 2134, sill: 0 },
};
export const BOXES = {
  platform: { title: 'Platform', w: 2438, d: 1219, h: 305 },
  flat: { title: 'Flat', w: 1219, d: 89, h: 2438 },
  stairs: { title: 'Stairs', w: 914, d: 914, h: 610 },
  drape: { title: 'Drape', w: 3048, d: 152, h: 4877 },
  block: { title: 'Block', w: 610, d: 610, h: 457 },
};
export const OPENING_FIELDS = { from: 'From the left corner', width: 'Width', height: 'Height', sill: 'Up from the floor' };
export const BOX_FIELDS = { w: 'Across the page', d: 'Down the page', h: 'Height', x: 'From the left side', y: 'From the top side' };
const STAGE_FIELDS = { x: 'From the centre line', y: 'From the plaster line' };
export const boxFieldName = (plan, f) => (plan.stage && STAGE_FIELDS[f]) || BOX_FIELDS[f];

const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);

// ---------- the data ----------

/**
 * Plan: { id, at, updated, title, project, note, height, walls: [Wall], openings: [Opening], boxes: [Box], vals }.
 * Wall: { id, x, y, sq, name, photos: [photo sheet id] }; x, y is the corner it starts from, and sq is 'h' or 'v'
 *   when the wall is kept square to the page, or null when it can run at any angle. open marks an edge with
 *   no wall on it, like the front of an apron.
 * Opening: { id, kind, wall, from, width, height, sill }. Box: { id, kind, name, x, y, w, d, h, rot }:
 *   x, y is its top left before it is turned rot degrees about its middle.
 * stage: null, or { left, right, cx, py } for a groundplan with the audience at the bottom of the page. left and right
 *   are the walls that start at the two proscenium corners. The plaster line runs between them and the centre line
 *   crosses its middle, unless cx or py (mm on the page) says otherwise.
 * vals: { key: { mm, typed, device, entryId, at } } holds what was measured. A key is 'w:<wall>', 'height',
 *   'o:<opening>:<field>' or 'b:<box>:<field>'. Anything without a key is only sketched or a standard size.
 */
export function newPlan(points, { title = '', project = '', now = Date.now() } = {}) {
  let pts = dropRepeats(points);
  if (shoelace(pts) < 0) pts = [...pts].reverse();
  const plan = { id: uid(), at: now, updated: now, title, project, note: '', height: DEFAULT_HEIGHT, walls: [], openings: [], boxes: [], vals: {}, stage: null };
  plan.walls = pts.map((p, i) => newWall(p, squareTo(p, pts[(i + 1) % pts.length])));
  settle(plan);
  return plan;
}

const newWall = (p, sq) => ({ id: uid(), x: p.x, y: p.y, sq, name: '', photos: [], open: false });
const dropRepeats = (pts) => pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.hypot(p.x - q.x, p.y - q.y) > 1; });
const squareTo = (a, b) => (Math.abs(a.y - b.y) < 1 ? 'h' : Math.abs(a.x - b.x) < 1 ? 'v' : null);

const FT = 304.8;
export const SHAPES = {
  rect: { title: 'Rectangle', points: [[0, 0], [20, 0], [20, 16], [0, 16]] },
  ell: { title: 'L-shape', points: [[0, 0], [24, 0], [24, 10], [12, 10], [12, 20], [0, 20]] },
  tee: { title: 'T-shape', points: [[0, 0], [30, 0], [30, 10], [21, 10], [21, 20], [9, 20], [9, 10], [0, 10]] },
};
export const shapePoints = (id) => (SHAPES[id] || STAGES[id]).points.map(([x, y]) => ({ x: x * FT, y: y * FT }));

/** Theatre spaces, audience at the bottom. corners are the proscenium corners and open the edges with no wall, as point numbers. */
export const STAGES = {
  proscenium: { title: 'Proscenium', points: [[0, 0], [60, 0], [60, 28], [48, 28], [48, 34], [12, 34], [12, 28], [0, 28]], corners: [6, 3], open: [3, 4, 5], height: 20 },
  thrust: { title: 'Thrust', points: [[0, 0], [50, 0], [50, 18], [37, 18], [37, 38], [13, 38], [13, 18], [0, 18]], corners: [6, 3], open: [3, 4, 5], height: 18 },
  blackbox: { title: 'Black box', points: [[0, 0], [40, 0], [40, 40], [0, 40]], corners: [3, 2], open: [], height: 16 },
};
export function newStagePlan(id, opts) {
  const std = STAGES[id], plan = newPlan(shapePoints(id), opts);
  for (const i of std.open) plan.walls[i].open = true;
  plan.height = std.height * FT;
  plan.stage = { left: plan.walls[std.corners[0]].id, right: plan.walls[std.corners[1]].id, cx: null, py: null };
  return plan;
}

/** Turns the centre and plaster lines on for any room, using the wall nearest the bottom of the page, or off. */
export function setStage(plan, on) {
  if (!on) { plan.stage = null; dropVals(plan, 's:'); }
  else {
    const n = plan.walls.length;
    let best = 0;
    for (let i = 1; i < n; i++) {
      const mid = (j) => (plan.walls[j].y + plan.walls[(j + 1) % n].y) / 2;
      if (mid(i) > mid(best) + 1) best = i;
    }
    plan.stage = { left: plan.walls[(best + 1) % n].id, right: plan.walls[best].id, cx: null, py: null };
  }
  // Positions were measured from the sides of the room and are now measured from these lines, or the other way round.
  for (const b of plan.boxes) { delete plan.vals[`b:${b.id}:x`]; delete plan.vals[`b:${b.id}:y`]; }
  return plan;
}

/** Where the centre line (cx) and plaster line (py) are on the page, with the ends of the proscenium opening. */
export function stageLines(plan) {
  if (!plan.stage) return null;
  const b = bounds(plan.walls), find = (id) => plan.walls.find((w) => w.id === id);
  const l = find(plan.stage.left), r = find(plan.stage.right);
  const x1 = l && r ? Math.min(l.x, r.x) : b.x, x2 = l && r ? Math.max(l.x, r.x) : b.x + b.w;
  return { cx: plan.stage.cx ?? (x1 + x2) / 2, py: plan.stage.py ?? (l && r ? (l.y + r.y) / 2 : b.y + b.h), x1, x2 };
}

/** Turns the whole plan a quarter turn clockwise, to put the audience at the bottom. */
export function turnPlan(plan) {
  const lines = stageLines(plan);
  const spots = plan.boxes.map((b) => ({ b, cx: b.x + b.w / 2, cy: b.y + b.d / 2 }));
  for (const w of plan.walls) { [w.x, w.y] = [-w.y, w.x]; w.sq = w.sq === 'h' ? 'v' : w.sq === 'v' ? 'h' : null; }
  for (const { b, cx, cy } of spots) {
    b.x = -cy - b.w / 2; b.y = cx - b.d / 2; b.rot = ((b.rot || 0) + 90) % 180;
    delete plan.vals[`b:${b.id}:x`]; delete plan.vals[`b:${b.id}:y`];
  }
  settle(plan);
  if (lines) setStage(plan, true);
  return plan;
}

export function boxCorners(b) {
  const cx = b.x + b.w / 2, cy = b.y + b.d / 2, a = ((b.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const x = (i * b.w) / 2, y = (j * b.d) / 2; return { x: cx + x * c - y * s, y: cy + x * s + y * c }; });
}

/**
 * How far a set piece is from the lines (on a stage) or the room's left and top sides. Measured to its near
 * side, or to its stage right side when it sits across the centre line. side says which way: SR, SL, US, DS.
 */
export function boxPlace(plan, b, field) {
  const e = bounds(boxCorners(b)), lines = stageLines(plan);
  const lo = field === 'x' ? e.x : e.y, hi = field === 'x' ? e.x + e.w : e.y + e.h;
  const zero = lines ? (field === 'x' ? lines.cx : lines.py) : 0;
  const [before, after] = field === 'x' ? ['SR', 'SL'] : ['US', 'DS'];
  if (!lines || lo >= zero - 1) return { mm: lo - zero, edge: lo, sign: 1, side: lines ? after : '' };
  if (hi <= zero + 1) return { mm: zero - hi, edge: hi, sign: -1, side: before };
  return { mm: zero - lo, edge: lo, sign: -1, side: before };
}

function placeBox(plan, b, field, mm) {
  const p = boxPlace(plan, b, field), lines = stageLines(plan);
  const zero = lines ? (field === 'x' ? lines.cx : lines.py) : 0;
  b[field] += zero + p.sign * mm - p.edge;
}

/** Puts pieces with a measured position back at it after something they are measured from has moved. */
function replaceBoxes(plan) {
  for (const b of plan.boxes) for (const f of ['x', 'y']) { const v = plan.vals[`b:${b.id}:${f}`]; if (v) placeBox(plan, b, f, v.mm); }
}

// ---------- geometry ----------

export function shoelace(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p.x * q.y - q.x * p.y; }
  return s / 2;
}

export function bounds(pts) {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** A wall's ends, length, direction (dx, dy) and the direction pointing out of the room (nx, ny). */
export function wallLine(plan, i) {
  const a = plan.walls[i], b = plan.walls[(i + 1) % plan.walls.length];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
  const dx = (b.x - a.x) / len, dy = (b.y - a.y) / len;
  return { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, len, dx, dy, nx: dy, ny: -dx };
}

export function insidePolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** True when no wall crosses another and the outline hasn't turned inside out. */
export function isSimple(pts) {
  const n = pts.length;
  if (n < 3 || shoelace(pts) <= 0) return false;
  const side = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = pts[i], b = pts[(i + 1) % n], c = pts[j], d = pts[(j + 1) % n];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return false;
  }
  return true;
}

/** Cuts a simple outline into triangles, as triples of indexes into pts. */
export function triangulate(pts) {
  const idx = pts.map((_, i) => i);
  if (shoelace(pts) < 0) idx.reverse();
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const out = [];
  while (idx.length > 3) {
    let cut = -1;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic], turn = cross(a, b, c);
      if (Math.abs(turn) < 1e-6) { cut = i; break; } // a straight-through corner: nothing to cut off
      if (turn < 0) continue;
      const blocked = idx.some((k) => k !== ia && k !== ib && k !== ic && cross(a, b, pts[k]) >= 0 && cross(b, c, pts[k]) >= 0 && cross(c, a, pts[k]) >= 0);
      if (!blocked) { out.push([ia, ib, ic]); cut = i; break; }
    }
    if (cut < 0) break; // crossed walls: draw what we have
    idx.splice(cut, 1);
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

// ---------- fitting the outline to the readings ----------

/**
 * Moves the corners so every measured wall has its measured length, square walls stay square, and the rest
 * changes as little as possible from the sketch. When the readings can't all be true in a square room, the
 * lengths win and the walls lean, which is what an out-of-square room does.
 */
export function solve(plan) {
  const n = plan.walls.length;
  const L = plan.walls.map((w) => plan.vals[`w:${w.id}`]?.mm ?? null);
  if (L.every((v) => v == null)) { settle(plan); return plan; }
  const P = plan.walls.flatMap((w) => [w.x, w.y]);
  const origin = [P[0], P[1]];
  const size = 2 * n;
  const W_LEN = 1, W_SQ = 0.01, W_KEEP = 1e-6;
  // The "stay like the sketch" pull is re-aimed at the latest answer each round, so it can't bias the lengths.
  for (let round = 0; round < 6; round++) {
    const keep = plan.walls.map((_, i) => {
      const j = (i + 1) % n;
      let dx = P[2 * j] - P[2 * i], dy = P[2 * j + 1] - P[2 * i + 1];
      if (L[i] != null) { const k = L[i] / (Math.hypot(dx, dy) || 1); dx *= k; dy *= k; }
      return [dx, dy];
    });
    for (let step = 0; step < 12; step++) {
      const A = Array.from({ length: size }, () => new Float64Array(size + 1));
      const add = (terms, residual, weight) => {
        for (const [i, a] of terms) {
          for (const [j, b] of terms) A[i][j] += weight * a * b;
          A[i][size] -= weight * a * residual;
        }
      };
      add([[0, 1]], P[0] - origin[0], 1);
      add([[1, 1]], P[1] - origin[1], 1);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = 2 * i, ay = ax + 1, bx = 2 * j, by = bx + 1;
        const dx = P[bx] - P[ax], dy = P[by] - P[ay], len = Math.hypot(dx, dy) || 1e-9;
        if (L[i] != null) { const ux = dx / len, uy = dy / len; add([[ax, -ux], [ay, -uy], [bx, ux], [by, uy]], len - L[i], W_LEN); }
        if (plan.walls[i].sq === 'h') add([[ay, -1], [by, 1]], dy, W_SQ);
        if (plan.walls[i].sq === 'v') add([[ax, -1], [bx, 1]], dx, W_SQ);
        add([[ax, -1], [bx, 1]], dx - keep[i][0], W_KEEP);
        add([[ay, -1], [by, 1]], dy - keep[i][1], W_KEEP);
      }
      const move = gauss(A);
      if (!move) break;
      let biggest = 0;
      for (let k = 0; k < size; k++) { P[k] += move[k]; biggest = Math.max(biggest, Math.abs(move[k])); }
      if (biggest < 1e-3) break;
    }
  }
  plan.walls.forEach((w, i) => { w.x = P[2 * i]; w.y = P[2 * i + 1]; });
  settle(plan);
  replaceBoxes(plan);
  return plan;
}

function gauss(A) {
  const n = A.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-14) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = c + 1; r < n; r++) {
      const k = A[r][c] / A[c][c];
      if (k) for (let j = c; j <= n; j++) A[r][j] -= k * A[c][j];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = A[r][n];
    for (let j = r + 1; j < n; j++) s -= A[r][j] * x[j];
    x[r] = s / A[r][r];
  }
  return x;
}

/** Slides the plan so its top left is 0, 0, which is what platform positions are measured from. */
function settle(plan) {
  const b = bounds(plan.walls);
  for (const o of [...plan.walls, ...plan.boxes]) { o.x -= b.x; o.y -= b.y; }
  if (plan.stage?.cx != null && !plan.vals['s:cx']) plan.stage.cx -= b.x;
  if (plan.stage?.py != null && !plan.vals['s:py']) plan.stage.py -= b.y;
}

/** What to tell the person about how well the readings fit together. */
export function checkPlan(plan) {
  const missing = plan.walls.filter((w) => !plan.vals[`w:${w.id}`]).length;
  let off = 0, lean = 0;
  const offWalls = [];
  plan.walls.forEach((w, i) => {
    const l = wallLine(plan, i), v = plan.vals[`w:${w.id}`];
    if (v && Math.abs(l.len - v.mm) > 3) { offWalls.push(i + 1); off = Math.max(off, Math.abs(l.len - v.mm)); }
    if (w.sq) {
      const d = Math.abs((w.sq === 'h' ? l.dy : l.dx) * l.len);
      if (d > Math.max(12, l.len * 0.004)) lean = Math.max(lean, d);
    }
  });
  return { missing, off, offWalls, lean, broken: !isSimple(plan.walls) };
}

// ---------- readings ----------

export const parseKey = (key) => { const [type, id, field] = key.split(':'); return { type: { w: 'wall', o: 'opening', b: 'box', s: 'stage' }[type] || type, id, field }; };

/** The current size for a key, measured or not. */
export function sizeOf(plan, key) {
  const k = parseKey(key);
  if (k.type === 'height') return plan.height;
  if (k.type === 'wall') { const i = plan.walls.findIndex((w) => w.id === k.id); return i < 0 ? null : wallLine(plan, i).len; }
  if (k.type === 'stage') return stageLines(plan)?.[k.id] ?? null;
  const o = (k.type === 'opening' ? plan.openings : plan.boxes).find((x) => x.id === k.id);
  if (o && k.type === 'box' && (k.field === 'x' || k.field === 'y')) return boxPlace(plan, o, k.field).mm;
  return o ? o[k.field] : null;
}

/** Puts a length on the plan. The first wall measured also scales the rest of the sketch to match. */
export function setSize(plan, key, mm, extra = {}) {
  const k = parseKey(key);
  if (k.type === 'wall') {
    const others = plan.walls.some((w) => w.id !== k.id && plan.vals[`w:${w.id}`]);
    const now = sizeOf(plan, key);
    if (now == null) return plan;
    if (!others && !plan.vals[key]) for (const w of plan.walls) { w.x *= mm / now; w.y *= mm / now; }
  }
  plan.vals[key] = { ...plan.vals[key], mm, typed: false, device: '', at: Date.now(), ...extra };
  if (k.type === 'height') plan.height = mm;
  else if (k.type === 'wall') solve(plan);
  else if (k.type === 'stage') { plan.stage[k.id] = mm; replaceBoxes(plan); }
  else if (k.type === 'opening') { const o = plan.openings.find((x) => x.id === k.id); if (o) o[k.field] = mm; }
  else {
    const b = plan.boxes.find((x) => x.id === k.id);
    if (b && (k.field === 'x' || k.field === 'y')) placeBox(plan, b, k.field, mm);
    else if (b) { const cx = b.x + b.w / 2, cy = b.y + b.d / 2; b[k.field] = mm; b.x = cx - b.w / 2; b.y = cy - b.d / 2; replaceBoxes(plan); }
  }
  return plan;
}

/** Forgets that something was measured. Its size stays as a sketch. */
export function clearSize(plan, key) {
  delete plan.vals[key];
  const k = parseKey(key);
  if (k.type === 'stage' && plan.stage) { plan.stage[k.id] = null; replaceBoxes(plan); }
  return plan;
}

/** Every key on the plan for one selected thing, in the order to measure them. */
export function keysFor(plan, sel) {
  if (!sel) return [];
  if (sel.type === 'wall') return [`w:${sel.id}`];
  if (sel.type === 'height') return ['height'];
  if (sel.type === 'stage') return ['s:cx', 's:py'];
  if (sel.type === 'opening') {
    const o = plan.openings.find((x) => x.id === sel.id);
    return (o?.kind === 'window' ? ['from', 'width', 'height', 'sill'] : ['from', 'width', 'height']).map((f) => `o:${sel.id}:${f}`);
  }
  if (sel.type === 'box') return ['w', 'd', 'h', 'x', 'y'].map((f) => `b:${sel.id}:${f}`);
  return [];
}

/** What to measure after key: the rest of the same door or platform, or the next wall round the room, then the ceiling. */
export function nextKey(plan, key) {
  const k = parseKey(key);
  if (k.type === 'stage') return key === 's:cx' && !plan.vals['s:py'] ? 's:py' : null;
  if (k.type === 'opening' || k.type === 'box') {
    const keys = keysFor(plan, k);
    return keys.slice(keys.indexOf(key) + 1).find((x) => !plan.vals[x]) || null;
  }
  const n = plan.walls.length, at = k.type === 'wall' ? plan.walls.findIndex((w) => w.id === k.id) : -1;
  for (let i = 1; i <= n; i++) { const w = plan.walls[(at + i + n) % n]; if (!plan.vals[`w:${w.id}`]) return `w:${w.id}`; }
  return plan.vals.height ? null : 'height';
}

export const wallName = (plan, i) => plan.walls[i].name || `Wall ${i + 1}`;
export const boxName = (b) => b.name || BOXES[b.kind].title;

export function keyName(plan, key) {
  const k = parseKey(key);
  if (k.type === 'height') return 'Ceiling height';
  if (k.type === 'wall') return wallName(plan, plan.walls.findIndex((w) => w.id === k.id));
  if (k.type === 'stage') return k.id === 'cx' ? 'Centre line from the left side' : 'Plaster line from the top side';
  if (k.type === 'opening') {
    const o = plan.openings.find((x) => x.id === k.id);
    return `${OPENINGS[o.kind].title} on ${wallName(plan, plan.walls.findIndex((w) => w.id === o.wall))}, ${OPENING_FIELDS[k.field].toLowerCase()}`;
  }
  return `${boxName(plan.boxes.find((x) => x.id === k.id))}, ${boxFieldName(plan, k.field).toLowerCase()}`;
}

/** Where to stand and what to shoot for a key. */
export function shotHint(plan, key) {
  const k = parseKey(key);
  if (k.type === 'height') return 'Ceiling height: set the measure flat on the floor and shoot straight up.';
  if (k.type === 'wall') return `${keyName(plan, key)}: put the back of the measure in one corner and shoot along the wall to the other.`;
  if (k.type === 'stage') return k.id === 'cx' ? 'Shoot from the wall at the left of the plan to the centre line.' : 'Shoot from the wall at the top of the plan to the plaster line.';
  if (k.type === 'opening') return {
    from: 'Face the wall. Shoot from its left corner to the near edge of the opening.',
    width: 'Shoot across the opening, side to side.',
    height: 'Shoot from the bottom of the opening to the top.',
    sill: 'Shoot from the floor up to the bottom of the window.',
  }[k.field];
  return {
    w: 'Shoot its size left to right, as it sits on the plan.', d: 'Shoot its size top to bottom, as it sits on the plan.', h: 'Shoot from the floor to the top of it.',
    ...(plan.stage ? { x: 'Shoot from the centre line to its near side (its stage right side if it crosses centre).', y: 'Shoot from the plaster line to its near side.' } : {
      x: 'Shoot from the leftmost wall on the plan to its near side.', y: 'Shoot from the topmost wall on the plan to its near side.' }),
  }[k.field];
}

// ---------- changing the shape ----------

/** Drags a corner to a point. Square walls stay square by taking their other corners along. */
export function moveCorner(plan, i, p) {
  const w = plan.walls, n = w.length;
  const carry = (axis, wall) => {
    w[i][axis] = p[axis];
    for (let j = i, c = 0; w[j].sq === wall && c < n; c++) { j = (j + 1) % n; w[j][axis] = p[axis]; }
    for (let j = i, c = 0; w[(j + n - 1) % n].sq === wall && c < n; c++) { j = (j + n - 1) % n; w[j][axis] = p[axis]; }
  };
  carry('x', 'v'); carry('y', 'h');
  return plan;
}

/** Lets a wall run at any angle, or straightens it square to the page again. */
export function setSquare(plan, i, on) {
  const l = wallLine(plan, i), w = plan.walls[i];
  w.sq = on ? (Math.abs(l.dx) >= Math.abs(l.dy) ? 'h' : 'v') : null;
  if (on) moveCorner(plan, (i + 1) % plan.walls.length, w.sq === 'h' ? { x: l.b.x, y: l.a.y } : { x: l.a.x, y: l.b.y });
  solve(plan);
  return plan;
}

/** Adds a nook that goes out from the middle of a wall (or a bump into the room when out is false). */
export function addNook(plan, i, out = true) {
  const l = wallLine(plan, i), wall = plan.walls[i];
  const width = Math.min(1219, l.len / 3), depth = Math.min(610, l.len / 4) * (out ? 1 : -1);
  const at = (t, d) => ({ x: l.a.x + l.dx * t + l.nx * d, y: l.a.y + l.dy * t + l.ny * d });
  const s = (l.len - width) / 2, e = s + width;
  const across = wall.sq === 'h' ? 'v' : wall.sq === 'v' ? 'h' : null;
  delete plan.vals[`w:${wall.id}`]; // it was the whole wall's length; now this is only its first part
  const part = [newWall(at(s, 0), across), newWall(at(s, depth), wall.sq), newWall(at(e, depth), across), newWall(at(e, 0), wall.sq)];
  for (const p of part) p.open = wall.open;
  plan.walls.splice(i + 1, 0, ...part);
  for (const o of plan.openings) if (o.wall === wall.id && o.from + o.width / 2 > e) { o.wall = part[3].id; o.from = Math.max(0, o.from - e); delete plan.vals[`o:${o.id}:from`]; }
  solve(plan);
  tidyOpenings(plan);
  return plan;
}

/** Takes a corner out, joining its two walls into one straight wall. */
export function removeCorner(plan, i) {
  const n = plan.walls.length;
  if (n <= 3) return false;
  const gone = plan.walls[i], prev = plan.walls[(i + n - 1) % n], next = plan.walls[(i + 1) % n];
  delete plan.vals[`w:${gone.id}`]; delete plan.vals[`w:${prev.id}`];
  prev.open = prev.open && gone.open;
  prev.photos = [...new Set([...prev.photos, ...gone.photos])];
  for (const o of plan.openings.filter((x) => x.wall === gone.id)) removeOpening(plan, o.id);
  plan.walls.splice(i, 1);
  prev.sq = squareTo(prev, next);
  solve(plan);
  tidyOpenings(plan);
  return true;
}

export function addOpening(plan, wallId, kind) {
  const i = plan.walls.findIndex((w) => w.id === wallId), len = wallLine(plan, i).len, std = OPENINGS[kind];
  const width = Math.min(std.width, len * 0.8);
  // The widest free stretch of the wall, so a new door doesn't land on an old one.
  const taken = plan.openings.filter((o) => o.wall === wallId).sort((a, b) => a.from - b.from);
  let start = 0, best = { from: 0, room: -1 };
  for (const o of [...taken, { from: len, width: 0 }]) { if (o.from - start > best.room) best = { from: start, room: o.from - start }; start = Math.max(start, o.from + o.width); }
  const o = { id: uid(), kind, wall: wallId, from: Math.max(0, Math.min(len - width, best.from + (best.room - width) / 2)), width, height: Math.min(std.height, plan.height - std.sill), sill: std.sill };
  plan.openings.push(o);
  return o;
}

export function addBox(plan, kind) {
  const std = BOXES[kind], b = bounds(plan.walls), mid = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  // The clear spot nearest the middle of the room, or just the middle when it won't fit anywhere.
  const room = (c) => {
    const box = { x: c.x - std.w / 2, y: c.y - std.d / 2, w: std.w, d: std.d };
    return boxCorners(box).every((p) => insidePolygon(p, plan.walls)) && !plan.walls.some((w) => w.x > box.x && w.x < box.x + box.w && w.y > box.y && w.y < box.y + box.d)
      && !plan.boxes.some((o) => { const e = bounds(boxCorners(o)); return box.x < e.x + e.w && e.x < box.x + box.w && box.y < e.y + e.h && e.y < box.y + box.d; });
  };
  const spots = [mid];
  for (let i = 1; i < 16; i++) for (let k = 1; k < 16; k++) spots.push({ x: b.x + (b.w * i) / 16, y: b.y + (b.h * k) / 16 });
  const far = (p) => Math.hypot(p.x - mid.x, p.y - mid.y);
  const at = spots.sort((p, q) => far(p) - far(q)).find(room) || mid;
  const box = { id: uid(), kind, name: '', x: at.x - std.w / 2, y: at.y - std.d / 2, w: std.w, d: std.d, h: Math.min(std.h, plan.height), rot: 0 };
  plan.boxes.push(box);
  return box;
}

const dropVals = (plan, start) => { for (const k of Object.keys(plan.vals)) if (k.startsWith(start)) delete plan.vals[k]; };
export function removeOpening(plan, id) { plan.openings = plan.openings.filter((o) => o.id !== id); dropVals(plan, `o:${id}:`); }
export function removeBox(plan, id) { plan.boxes = plan.boxes.filter((b) => b.id !== id); dropVals(plan, `b:${id}:`); }

/** Turns a platform or flat a quarter turn about its middle, taking its measured sizes with it. */
export function turnBox(plan, id) {
  const b = plan.boxes.find((x) => x.id === id), cx = b.x + b.w / 2, cy = b.y + b.d / 2;
  [b.w, b.d] = [b.d, b.w];
  b.x = cx - b.w / 2; b.y = cy - b.d / 2;
  const w = plan.vals[`b:${id}:w`], d = plan.vals[`b:${id}:d`];
  for (const f of ['w', 'd', 'x', 'y']) delete plan.vals[`b:${id}:${f}`];
  if (d) plan.vals[`b:${id}:w`] = d;
  if (w) plan.vals[`b:${id}:d`] = w;
}

/** Keeps sketched openings on their wall after the wall changes. Measured ones are left alone. */
export function tidyOpenings(plan) {
  for (const o of plan.openings) {
    const i = plan.walls.findIndex((w) => w.id === o.wall);
    if (i < 0) { removeOpening(plan, o.id); continue; }
    if (!plan.vals[`o:${o.id}:from`]) o.from = Math.max(0, Math.min(o.from, wallLine(plan, i).len - o.width));
  }
}

/** Openings that stick out past their wall or the ceiling, and platforms outside the room. */
export function misfits(plan) {
  const out = [];
  for (const o of plan.openings) {
    const i = plan.walls.findIndex((w) => w.id === o.wall);
    if (o.from + o.width > wallLine(plan, i).len + 5) out.push(`${OPENINGS[o.kind].title} runs past the end of ${wallName(plan, i)}`);
    else if (o.sill + o.height > plan.height + 5) out.push(`${OPENINGS[o.kind].title} on ${wallName(plan, i)} is taller than the ceiling`);
  }
  for (const b of plan.boxes) if (!insidePolygon({ x: b.x + b.w / 2, y: b.y + b.d / 2 }, plan.walls)) out.push(`${boxName(b)} is outside the room`);
  return out;
}

export function totals(plan) {
  const floor = Math.abs(shoelace(plan.walls));
  const perimeter = plan.walls.reduce((s, _, i) => s + wallLine(plan, i).len, 0);
  const built = plan.walls.reduce((s, w, i) => s + (w.open ? 0 : wallLine(plan, i).len), 0);
  const holes = plan.openings.reduce((s, o) => s + (plan.walls.find((w) => w.id === o.wall)?.open ? 0 : o.width * o.height), 0);
  return { floor, perimeter, walls: Math.max(0, built * plan.height - holes), volume: floor * plan.height };
}

export function planSummary(plan, fmt) {
  const b = bounds(plan.walls), c = checkPlan(plan), n = plan.walls.length;
  return `${formatLength(b.w, fmt)} × ${formatLength(b.h, fmt)} · ${c.missing ? `${n - c.missing} of ${n} walls measured` : 'all walls measured'}`;
}

/** Rows for the printed table: every wall, the ceiling, then the openings and platforms. */
export function planRows(plan, fmt, { second = true } = {}) {
  const row = (n, name, key, note = '') => {
    const v = plan.vals[key], mm = v ? v.mm : sizeOf(plan, key);
    return { n, name, value: formatLength(mm, fmt), other: second ? otherSystem(mm, fmt) : '', how: v ? (v.typed ? 'typed' : 'measured') : 'not measured', note };
  };
  const size = (keys) => keys.map((k) => { const v = plan.vals[k]; return `${v ? '' : '~'}${formatLength(v ? v.mm : sizeOf(plan, k), fmt)}`; }).join(' × ');
  const letters = letterMap(plan);
  return {
    walls: [...plan.walls.map((w, i) => row(String(i + 1), `${wallName(plan, i)}${w.open ? ' (open edge)' : ''}`, `w:${w.id}`)), row('', 'Ceiling height', 'height'),
      ...(plan.stage ? [row('', 'Centre line from the left side', 's:cx'), row('', 'Plaster line from the top side', 's:py')] : [])],
    things: [
      ...plan.openings.map((o) => ({ n: letters.get(o.id), name: `${OPENINGS[o.kind].title}, ${wallName(plan, plan.walls.findIndex((w) => w.id === o.wall))}`, value: size([`o:${o.id}:width`, `o:${o.id}:height`]),
        note: `${size([`o:${o.id}:from`])} from the left corner${o.kind === 'window' ? `, ${size([`o:${o.id}:sill`])} up` : ''}` })),
      ...plan.boxes.map((b) => ({ n: letters.get(b.id), name: boxName(b), value: size([`b:${b.id}:w`, `b:${b.id}:d`, `b:${b.id}:h`]),
        note: `${plan.stage ? `${size([`b:${b.id}:x`])} ${boxPlace(plan, b, 'x').side} of centre, ${size([`b:${b.id}:y`])} ${boxPlace(plan, b, 'y').side} of plaster line` : `${size([`b:${b.id}:x`])} from the left, ${size([`b:${b.id}:y`])} from the top`}${b.rot ? `, turned ${Math.round(b.rot * 10) / 10}°` : ''}` })),
    ],
  };
}

export function totalsText(plan, fmt) {
  const t = totals(plan);
  return [['Floor', formatArea(t.floor, fmt)], ['Walls, less openings', formatArea(t.walls, fmt)], ['Around the room', formatLength(t.perimeter, fmt)], ['Volume', formatVolume(t.volume, fmt)]];
}

/** Openings and platforms get letters, so they don't mix with the walls' numbers. */
export function letterMap(plan) {
  const name = (i) => (i < 26 ? String.fromCharCode(65 + i) : `${String.fromCharCode(64 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`);
  return new Map([...plan.openings, ...plan.boxes].map((x, i) => [x.id, name(i)]));
}

const pad = (n) => String(n).padStart(2, '0');
export function planFileName(plan, ext, d = new Date(plan.updated || Date.now())) {
  const t = (plan.title || plan.project || 'room').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'room';
  return `Tapeline-plan-${t}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.${ext}`;
}

// ---------- drawing ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Fits the plan into a box of w × h, leaving margin for the lengths outside the walls. k is drawing units per mm. */
export function planView(plan, w, h, margin) {
  const b = bounds(plan.walls);
  const k = Math.min((w - 2 * margin) / Math.max(b.w, 1), (h - 2 * margin) / Math.max(b.h, 1));
  return { k, ox: (w - b.w * k) / 2 - b.x * k, oy: (h - b.h * k) / 2 - b.y * k, w, h };
}

/**
 * The plan as SVG contents (no <svg> tag). u is the size of one "pixel" in drawing units, so the same drawing
 * works on screen (u = 1) and on paper in millimetres.
 */
export function planDrawing(plan, fmt, view, { u = 1, sel = null, waiting = null, grid = 0, labels = true, handles = false } = {}) {
  const C = PLAN_COLORS, { k, ox, oy } = view;
  const X = (x) => +(ox + x * k).toFixed(2), Y = (y) => +(oy + y * k).toFixed(2);
  const font = 'font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif"';
  const text = (x, y, s, size, { fill = C.ink, weight = 700, rot = 0, halo = true } = {}) =>
    `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" ${font} font-size="${(size * u).toFixed(2)}" font-weight="${weight}" fill="${fill}" text-anchor="middle" dominant-baseline="central"${rot ? ` transform="rotate(${rot.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)})"` : ''}${halo ? ` stroke="${C.paper}" stroke-width="${3 * u}" paint-order="stroke" stroke-linejoin="round"` : ''}>${esc(s)}</text>`;
  const badge = (x, y, s, on) => `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${9 * u}" fill="${on === 'wait' ? C.wait : on ? C.tape : C.white}" stroke="${C.ink}" stroke-width="${1.2 * u}"/>${text(x, y, s, 11, { fill: on === 'wait' ? C.white : C.ink, weight: 800, halo: false })}`;
  const isSel = (type, id) => sel?.type === type && sel.id === id;
  const letters = letterMap(plan);
  const out = [];
  if (grid) {
    for (let x = Math.ceil(-ox / k / grid) * grid; X(x) <= view.w; x += grid) out.push(`<path d="M${X(x)} 0V${view.h}" stroke="${C.grid}" stroke-width="${u}"/>`);
    for (let y = Math.ceil(-oy / k / grid) * grid; Y(y) <= view.h; y += grid) out.push(`<path d="M0 ${Y(y)}H${view.w}" stroke="${C.grid}" stroke-width="${u}"/>`);
  }
  out.push(`<path d="M${plan.walls.map((w) => `${X(w.x)} ${Y(w.y)}`).join('L')}Z" fill="${C.floor}"/>`);

  const lines = stageLines(plan);
  if (lines) {
    const b = bounds(plan.walls), on = sel?.type === 'stage', color = on ? C.wait : C.soft, sw = (on ? 2.4 : 1.3) * u;
    out.push(`<path d="M${X(lines.cx)} ${Y(b.y) - 8 * u}V${Y(b.y + b.h) + 8 * u}" stroke="${color}" stroke-width="${sw}" stroke-dasharray="${12 * u} ${4 * u} ${3 * u} ${4 * u}" fill="none"/>`);
    out.push(`<path d="M${X(lines.x1)} ${Y(lines.py)}H${X(lines.x2)}" stroke="${color}" stroke-width="${sw}" stroke-dasharray="${7 * u} ${4 * u}" fill="none"/>`);
  }

  for (const b of plan.boxes) {
    const on = isSel('box', b.id), w = b.w * k, d = b.d * k, cx = X(b.x + b.w / 2), cy = Y(b.y + b.d / 2);
    const x = cx - w / 2, y = cy - d / 2, stroke = `stroke="${on ? C.wait : C.ink}" stroke-width="${(on ? 3 : 1.4) * u}"`;
    let shape;
    if (b.kind === 'drape') {
      const n = Math.max(3, Math.round(w / (9 * u))), amp = Math.max(d / 2, 2.5 * u);
      shape = `<path d="M${x.toFixed(2)} ${cy}${Array.from({ length: n }, (_, i) => `q${(w / n / 2).toFixed(2)} ${((i % 2 ? 2 : -2) * amp).toFixed(2)} ${(w / n).toFixed(2)} 0`).join('')}" fill="none" ${stroke}/>`;
    } else {
      shape = `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${d.toFixed(2)}" fill="${b.kind === 'flat' ? C.ink : C.box}" ${stroke}/>`;
      if (b.kind === 'stairs') { const n = stepCount(b); for (let i = 1; i < n; i++) shape += `<path d="M${x.toFixed(2)} ${(y + (d * i) / n).toFixed(2)}h${w.toFixed(2)}" ${stroke}/>`; }
      if (b.kind === 'platform') shape += `<path d="M${x.toFixed(2)} ${y.toFixed(2)}l${w.toFixed(2)} ${d.toFixed(2)}M${(x + w).toFixed(2)} ${y.toFixed(2)}l${(-w).toFixed(2)} ${d.toFixed(2)}" stroke="#c7ae6b" stroke-width="${0.8 * u}"/>`;
    }
    out.push(b.rot ? `<g transform="rotate(${b.rot} ${cx} ${cy})">${shape}</g>` : shape);
    if (!labels) continue;
    const name = boxName(b), wide = !b.rot && b.kind !== 'drape' && w > (name.length * 7 + 34) * u && d > 34 * u;
    if (wide) {
      out.push(badge(cx - (name.length * 3.4 + 4) * u, cy - 8 * u, letters.get(b.id), true), text(cx + 9 * u, cy - 8 * u, name, 12));
      out.push(text(cx, cy + 9 * u, `${formatLength(b.h, fmt)} high`, 11, { fill: C.soft, weight: 600 }));
    } else {
      const e = bounds(boxCorners(b));
      out.push(badge(cx, Math.min(e.w, e.h) * k < 22 * u ? Y(e.y) - 11 * u : cy, letters.get(b.id), true));
    }
  }

  plan.walls.forEach((w, i) => {
    const l = wallLine(plan, i), key = `w:${w.id}`, on = isSel('wall', w.id), wait = waiting === key;
    const ax = X(l.a.x), ay = Y(l.a.y), bx = X(l.b.x), by = Y(l.b.y);
    const line = (color, width, dash = '') => `<path d="M${ax} ${ay}L${bx} ${by}" stroke="${color}" stroke-width="${width * u}" stroke-linecap="round" fill="none"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
    if (on || wait) out.push(line(wait ? C.wait : C.tape, 13));
    if (w.open) { out.push(line(plan.vals[key] ? C.ink : C.soft, 2, `${10 * u} ${6 * u}`)); return; }
    out.push(line(C.ink, 6));
    if (!plan.vals[key]) out.push(line(C.paper, 2.4, `${7 * u} ${6 * u}`));
  });

  for (const o of plan.openings) {
    const i = plan.walls.findIndex((w) => w.id === o.wall);
    if (i < 0) continue;
    const l = wallLine(plan, i), on = isSel('opening', o.id), color = on ? C.wait : C.ink;
    const at = (t, d) => `${(X(l.a.x + l.dx * t) + l.nx * d).toFixed(2)} ${(Y(l.a.y + l.dy * t) + l.ny * d).toFixed(2)}`;
    const s = o.from, e = o.from + o.width, r = o.width * k;
    out.push(`<path d="M${at(s, 0)}L${at(e, 0)}" stroke="${C.paper}" stroke-width="${8 * u}" fill="none"/>`);
    if (o.kind === 'window') out.push(`<path d="M${at(s, 3 * u)}L${at(e, 3 * u)}M${at(s, -3 * u)}L${at(e, -3 * u)}M${at(s, 0)}L${at(e, 0)}" stroke="${color}" stroke-width="${1.4 * u}" fill="none"/>`);
    if (o.kind === 'door') out.push(`<path d="M${at(s, 0)}L${at(s, -r)}A${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${at(e, 0)}" stroke="${color}" stroke-width="${1.4 * u}" fill="none"/>`);
    out.push(`<path d="M${at(s, 4 * u)}L${at(s, -4 * u)}M${at(e, 4 * u)}L${at(e, -4 * u)}" stroke="${color}" stroke-width="${2 * u}" fill="none"/>`);
    if (labels) { const [cx, cy] = at((s + e) / 2, -15 * u).split(' ').map(Number); out.push(badge(cx, cy, letters.get(o.id), true)); }
  }

  const written = [];
  if (labels) plan.walls.forEach((w, i) => {
    const l = wallLine(plan, i), key = `w:${w.id}`, v = plan.vals[key], wait = waiting === key;
    const value = v ? formatLength(v.mm, fmt) : `~${formatLength(l.len, fmt)}`;
    const mx = (X(l.a.x) + X(l.b.x)) / 2 + l.nx * 19 * u, my = (Y(l.a.y) + Y(l.b.y)) / 2 + l.ny * 19 * u;
    let rot = (Math.atan2(l.dy, l.dx) * 180) / Math.PI;
    if (rot > 90.01 || rot <= -89.99) rot += 180;
    const wide = value.length * 7.6 * u, fits = l.len * k > wide + 34 * u || isSel('wall', w.id) || wait;
    const c = Math.cos((rot * Math.PI) / 180), s = Math.sin((rot * Math.PI) / 180), shift = fits ? wide / 2 + 5 * u : 0;
    // The number goes before the length or after it, or both slide along the wall, to miss what's already written.
    const along = (t) => ({ x: mx + c * t * u, y: my + s * t * u });
    const tries = (fits ? [0, 16, -16, 30, -30] : [0, 12, -12, 20, -20]).flatMap((slide) => (fits ? [-1, 1] : [0]).map((side) => {
      const half = shift / u, mid = slide - side * 11;
      return { num: along(slide + side * half), words: along(mid), spots: [along(slide + side * half), ...(fits ? [-1, -0.5, 0, 0.5, 1].map((q) => along(mid + (q * wide) / u / 2)) : [])] };
    }));
    const spot = tries.find((q) => q.spots.every((a) => written.every((o) => Math.hypot(o.x - a.x, o.y - a.y) > 19 * u))) || tries[0];
    written.push(...spot.spots);
    out.push(badge(spot.num.x, spot.num.y, String(i + 1), wait ? 'wait' : !!v));
    if (fits) out.push(text(spot.words.x, spot.words.y, value, 14, { fill: wait ? C.wait : v ? C.ink : C.soft, weight: v || wait ? 800 : 600, rot }));
    if (w.photos.length) {
      const px = (X(l.a.x) + X(l.b.x)) / 2 - l.nx * 15 * u + l.dx * 26 * u, py = (Y(l.a.y) + Y(l.b.y)) / 2 - l.ny * 15 * u + l.dy * 26 * u;
      out.push(`<g transform="translate(${px.toFixed(2)} ${py.toFixed(2)}) scale(${u})"><rect x="-9" y="-6" width="18" height="13" rx="2" fill="${C.ink}"/><rect x="-4" y="-9" width="8" height="4" fill="${C.ink}"/><circle r="4" cy=".5" fill="${C.paper}"/></g>`);
    }
  });

  if (lines && labels) {
    const b = bounds(plan.walls), pick = sel?.type === 'stage' ? C.wait : C.soft;
    out.push(text(X(lines.cx) + 13 * u, Y(b.y) + 14 * u, 'CL', 12, { fill: pick, weight: 800 }));
    out.push(text(X(lines.x1 + (lines.x2 - lines.x1) * 0.25), Y(lines.py) - 9 * u, 'Plaster line', 11, { fill: pick, weight: 700 }));
    out.push(text(X(lines.cx), Math.min(view.h - 7 * u, Y(b.y + b.h) + 38 * u), 'AUDIENCE', 10, { fill: C.soft }));
  }

  if (handles) plan.walls.forEach((w, i) => {
    const on = sel?.type === 'corner' && sel.i === i;
    out.push(`<circle cx="${X(w.x)}" cy="${Y(w.y)}" r="${(on ? 10 : 6.5) * u}" fill="${on ? C.tape : C.white}" stroke="${C.ink}" stroke-width="${2 * u}"/>`);
  });
  return out.join('');
}

/** Steps on a stair unit, at about 8 inches each. */
export const stepCount = (b) => Math.max(1, Math.round(b.h / 203));

export const planSvg = (plan, fmt, w, h, opts = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${PLAN_COLORS.paper}"/>${planDrawing(plan, fmt, planView(plan, w, h, opts.margin ?? 44), opts)}</svg>`;

/** What is under a pointer at px on a drawing: a corner, an opening, a wall or a platform. Returns a selection or null. */
export function hitPlan(plan, view, px, { reach = 22 } = {}) {
  const S = (p) => ({ x: view.ox + p.x * view.k, y: view.oy + p.y * view.k });
  let best = null, bestD = reach;
  plan.walls.forEach((w, i) => { const q = S(w), d = Math.hypot(px.x - q.x, px.y - q.y); if (d < bestD * 0.8) { bestD = d / 0.8; best = { type: 'corner', i }; } });
  if (best) return best;
  for (const o of plan.openings) {
    const i = plan.walls.findIndex((w) => w.id === o.wall);
    if (i < 0) continue;
    const l = wallLine(plan, i), at = (t) => S({ x: l.a.x + l.dx * t, y: l.a.y + l.dy * t });
    const a = at(o.from), b = at(o.from + o.width), badge = { x: (a.x + b.x) / 2 - l.nx * 15, y: (a.y + b.y) / 2 - l.ny * 15 };
    const d = Math.min(segmentDistance(px, a, b), Math.hypot(px.x - badge.x, px.y - badge.y));
    if (d < bestD) { bestD = d; best = { type: 'opening', id: o.id }; }
  }
  if (best) return best;
  plan.walls.forEach((w, i) => {
    const l = wallLine(plan, i), a = S(l.a), b = S(l.b);
    const label = { x: (a.x + b.x) / 2 + l.nx * 19, y: (a.y + b.y) / 2 + l.ny * 19 };
    const d = Math.min(segmentDistance(px, a, b), Math.hypot(px.x - label.x, px.y - label.y));
    if (d < bestD * 0.75) { bestD = d / 0.75; best = { type: 'wall', id: w.id }; }
  });
  if (best) return best;
  for (const b of [...plan.boxes].reverse()) {
    const c = S({ x: b.x + b.w / 2, y: b.y + b.d / 2 }), a = (-(b.rot || 0) * Math.PI) / 180, dx = px.x - c.x, dy = px.y - c.y;
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) <= Math.max(14, (b.w * view.k) / 2) && Math.abs(ly) <= Math.max(14, (b.d * view.k) / 2)) return { type: 'box', id: b.id };
  }
  return null;
}

// ---------- printing to scale ----------

const IMPERIAL = [[1, 12], [3 / 4, 16], [1 / 2, 24], [3 / 8, 32], [1 / 4, 48], [3 / 16, 64], [1 / 8, 96], [1 / 16, 192], [1 / 32, 384]]
  .map(([inch, ratio]) => ({ ratio, label: `${{ 1: '1', 0.75: '3/4', 0.5: '1/2', 0.375: '3/8', 0.25: '1/4', 0.1875: '3/16', 0.125: '1/8', 0.0625: '1/16', 0.03125: '1/32' }[inch]}" = 1'` }));
const METRIC = [10, 20, 25, 50, 100, 200, 500].map((ratio) => ({ ratio, label: `1:${ratio}` }));

/** The largest usual scale that fits on Letter or A4 with 12 mm margins, turning the page when that helps. */
export function printScale(plan, imperial) {
  const b = bounds(plan.walls), margin = 14;
  const pages = [{ landscape: false, w: 184, h: 215 }, { landscape: true, w: 253, h: 145 }];
  const list = imperial ? IMPERIAL : METRIC;
  for (const s of list) for (const p of pages) if (b.w / s.ratio + 2 * margin <= p.w && b.h / s.ratio + 2 * margin <= p.h) return { ...s, ...p, margin, fits: true };
  const p = b.w > b.h ? pages[1] : pages[0];
  return { ratio: Math.max(b.w / (p.w - 2 * margin), b.h / (p.h - 2 * margin)), label: 'Not to scale', ...p, margin, fits: false };
}

/** The printed drawing, sized in real millimetres, with a bar to check the printer didn't shrink it. */
export function printSvg(plan, fmt, imperial) {
  const s = printScale(plan, imperial), b = bounds(plan.walls);
  const w = b.w / s.ratio + 2 * s.margin, h = b.h / s.ratio + 2 * s.margin, barH = s.fits ? 12 : 0;
  const view = { k: 1 / s.ratio, ox: s.margin, oy: s.margin, w, h };
  let bar = '';
  if (s.fits) {
    const unit = imperial ? FT : 1000, count = [20, 10, 5, 2, 1].find((c) => (c * unit) / s.ratio <= Math.min(80, w - 2 * s.margin + 1)) || 1;
    const len = (count * unit) / s.ratio, y = h + 3;
    bar = `<path d="M${s.margin} ${y}h${len}m0 -1.5v3M${s.margin} ${y - 1.5}v3" stroke="#000" stroke-width=".5" fill="none"/><text x="${s.margin + len / 2}" y="${y + 5}" font-size="3.4" text-anchor="middle" font-family="system-ui, sans-serif">${count} ${imperial ? 'ft' : 'm'}</text>`;
  }
  return { scale: s, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w.toFixed(2)} ${(h + barH).toFixed(2)}" style="width:${w.toFixed(2)}mm;height:${(h + barH).toFixed(2)}mm">${planDrawing(plan, fmt, view, { u: 0.27 })}${bar}</svg>` };
}
