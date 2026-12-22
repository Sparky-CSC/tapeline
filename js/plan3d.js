// The 3D view of a room plan. It is built from the same measurements as the drawing, with plain WebGL and no
// library, so it works offline like the rest of the app. Turn it: look at the room from outside, with the near
// walls and ceiling left out. Walk in: stand on the floor at eye height and move around.
import { boxCorners, bounds, insidePolygon, segmentDistance, triangulate, wallLine, wallName, stageLines, stepCount } from './plan.js';
import { formatLength } from './units.js';

const COLORS = { floor: [0.72, 0.66, 0.56], wall: [0.93, 0.93, 0.9], jamb: [0.8, 0.8, 0.77], ceiling: [0.97, 0.97, 0.95], platform: [0.9, 0.75, 0.42], flat: [0.78, 0.8, 0.82], stairs: [0.9, 0.75, 0.42], drape: [0.3, 0.13, 0.15], block: [0.62, 0.7, 0.76] };
const LINE = [0.15, 0.16, 0.17], GRID = [0.6, 0.54, 0.45], MARK = [0.11, 0.36, 0.66];
export const EYE = 1600;
const BODY = 230, STEP_UP = 460;

/** Triangles and lines in metres: x right, y up, z down the page. parts gives where the floor and walls are in positions. */
export function buildScene(plan, { grid = 609.6 } = {}) {
  const positions = [], normals = [], colors = [], lines = [], lineColors = [];
  const m = (v) => v / 1000;
  const tri = (a, b, c, n, color) => { for (const p of [a, b, c]) { positions.push(...p); normals.push(...n); colors.push(...color); } };
  const quad = (a, b, c, d, n, color) => {
    // Wound to face along n whichever way round the corners came.
    const e = [0, 1, 2].map((i) => b[i] - a[i]), f = [0, 1, 2].map((i) => c[i] - a[i]);
    const facing = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
    if (facing >= 0) { tri(a, b, c, n, color); tri(a, c, d, n, color); } else { tri(a, c, b, n, color); tri(a, d, c, n, color); }
  };
  const line = (a, b, color = LINE) => { lines.push(...a, ...b); lineColors.push(...color, ...color); };
  const mark = () => positions.length / 3;
  const parts = {};
  const H = plan.height;

  let start = mark();
  const tris = triangulate(plan.walls);
  const at = (i, y) => [m(plan.walls[i].x), m(y), m(plan.walls[i].y)];
  for (const [a, b, c] of tris) tri(at(a, 0), at(c, 0), at(b, 0), [0, 1, 0], COLORS.floor);
  parts.floor = { start, count: mark() - start };
  for (const [a, b, c] of tris) tri(at(a, H), at(b, H), at(c, H), [0, -1, 0], COLORS.ceiling);

  start = mark();
  const jambs = [];
  plan.walls.forEach((w, i) => {
    const l = wallLine(plan, i), inN = [-l.nx, 0, -l.ny];
    const P = (t, v, d = 0) => [m(l.a.x + l.dx * t + l.nx * d), m(v), m(l.a.y + l.dy * t + l.ny * d)];
    line(P(0, 0), P(l.len, 0));
    if (w.open) return;
    line(P(0, H), P(l.len, H)); line(P(0, 0), P(0, H)); line(P(l.len, 0), P(l.len, H));
    const holes = plan.openings.filter((o) => o.wall === w.id).map((o) => ({
      kind: o.kind, s: Math.max(0, Math.min(l.len, o.from)), e: Math.max(0, Math.min(l.len, o.from + o.width)), lo: Math.min(H, o.sill), hi: Math.min(H, o.sill + o.height),
    })).filter((o) => o.e > o.s && o.hi > o.lo);
    // Cut the wall into a grid at every opening's edges and leave out the cells inside an opening.
    const cuts = (list) => [...new Set(list)].sort((a, b) => a - b);
    const us = cuts([0, l.len, ...holes.flatMap((o) => [o.s, o.e])]), vs = cuts([0, H, ...holes.flatMap((o) => [o.lo, o.hi])]);
    for (let a = 0; a + 1 < us.length; a++) for (let b = 0; b + 1 < vs.length; b++) {
      const u = (us[a] + us[a + 1]) / 2, v = (vs[b] + vs[b + 1]) / 2;
      if (holes.some((o) => u > o.s && u < o.e && v > o.lo && v < o.hi)) continue;
      quad(P(us[a], vs[b]), P(us[a + 1], vs[b]), P(us[a + 1], vs[b + 1]), P(us[a], vs[b + 1]), inN, COLORS.wall);
    }
    for (const o of holes) {
      const T = 115, c = COLORS.jamb;
      jambs.push([P(o.s, o.lo), P(o.s, o.lo, T), P(o.s, o.hi, T), P(o.s, o.hi), [l.dx, 0, l.dy], c], [P(o.e, o.lo), P(o.e, o.lo, T), P(o.e, o.hi, T), P(o.e, o.hi), [-l.dx, 0, -l.dy], c],
        [P(o.s, o.hi), P(o.s, o.hi, T), P(o.e, o.hi, T), P(o.e, o.hi), [0, -1, 0], c], [P(o.s, o.lo), P(o.s, o.lo, T), P(o.e, o.lo, T), P(o.e, o.lo), [0, 1, 0], c]);
      const ring = [P(o.s, o.lo), P(o.e, o.lo), P(o.e, o.hi), P(o.s, o.hi)];
      ring.forEach((p, j) => line(p, ring[(j + 1) % 4]));
      if (o.kind === 'window') { const mu = (o.s + o.e) / 2, mv = (o.lo + o.hi) / 2; line(P(mu, o.lo, 60), P(mu, o.hi, 60)); line(P(o.s, mv, 60), P(o.e, mv, 60)); }
    }
  });
  parts.walls = { start, count: mark() - start };
  for (const j of jambs) quad(...j);

  for (const b of plan.boxes) {
    const n = b.kind === 'stairs' ? stepCount(b) : 1;
    // Stairs climb towards the top of the page: each step is a box from its front edge to the back.
    for (let i = 0; i < n; i++) solid(boxCorners(b).reduce((q, p, j, all) => {
      const f = (n - i) / n; // how much of the depth this step covers
      q.push(j < 2 ? p : { x: all[3 - j].x + (p.x - all[3 - j].x) * f, y: all[3 - j].y + (p.y - all[3 - j].y) * f });
      return q;
    }, []), (b.h * i) / n, (b.h * (i + 1)) / n, COLORS[b.kind]);
  }
  function solid(c, lo, hi, color) {
    const p = (q, y) => [m(q.x), m(y), m(q.y)];
    quad(p(c[0], hi), p(c[1], hi), p(c[2], hi), p(c[3], hi), [0, 1, 0], color);
    c.forEach((q, i) => {
      const r = c[(i + 1) % 4], len = Math.hypot(r.x - q.x, r.y - q.y) || 1;
      quad(p(q, lo), p(r, lo), p(r, hi), p(q, hi), [(r.y - q.y) / len, 0, -(r.x - q.x) / len], color);
      line(p(q, hi), p(r, hi)); line(p(q, lo), p(r, lo)); line(p(q, lo), p(q, hi));
    });
  }

  // Grid on the floor, cut to the room's shape.
  for (const axis of ['x', 'y']) {
    const other = axis === 'x' ? 'y' : 'x', b = bounds(plan.walls), end = axis === 'x' ? b.x + b.w : b.y + b.h;
    for (let v = Math.ceil((axis === 'x' ? b.x : b.y) / grid) * grid + 0.5; v < end; v += grid) {
      const hits = [];
      plan.walls.forEach((p, i) => { const q = plan.walls[(i + 1) % plan.walls.length]; if ((p[axis] > v) !== (q[axis] > v)) hits.push(p[other] + ((q[other] - p[other]) * (v - p[axis])) / (q[axis] - p[axis])); });
      hits.sort((a, c) => a - c);
      for (let i = 0; i + 1 < hits.length; i += 2) line(...[hits[i], hits[i + 1]].map((h) => (axis === 'x' ? [m(v), 0.002, m(h)] : [m(h), 0.002, m(v)])), GRID);
    }
  }
  const lines2 = stageLines(plan);
  if (lines2) {
    const b = bounds(plan.walls);
    line([m(lines2.cx), 0.004, m(b.y)], [m(lines2.cx), 0.004, m(b.y + b.h)], MARK);
    line([m(lines2.x1), 0.004, m(lines2.py)], [m(lines2.x2), 0.004, m(lines2.py)], MARK);
  }
  return { positions, normals, colors, lines, lineColors, parts };
}

// ---------- walking ----------

/** The height of whatever is underfoot at a spot, or null when something is in the way. from is the height stood on now. */
export function canStand(plan, p, from) {
  if (!insidePolygon(p, plan.walls)) return null;
  for (let i = 0; i < plan.walls.length; i++) {
    const l = wallLine(plan, i);
    if (segmentDistance(p, l.a, l.b) < BODY) return null;
  }
  let top = 0;
  for (const b of plan.boxes) {
    const c = boxCorners(b), over = insidePolygon(p, c);
    if (over) {
      let h = b.h;
      if (b.kind === 'stairs') {
        // How far up the stair: 0 at the bottom of the page side, 1 at the top.
        const ux = c[0].x - c[3].x, uy = c[0].y - c[3].y, t = ((p.x - c[3].x) * ux + (p.y - c[3].y) * uy) / (ux * ux + uy * uy || 1), n = stepCount(b);
        h = (b.h * Math.min(n, Math.floor(t * n) + 1)) / n;
      }
      top = Math.max(top, h);
    } else if (b.h > from + STEP_UP && b.kind !== 'stairs' && c.some((q, i) => segmentDistance(p, q, c[(i + 1) % 4]) < BODY * 0.6)) return null;
  }
  return top > from + STEP_UP ? null : top;
}

/** A clear place to start walking, and which way to face for the longest view: { x, y, yaw }. On a stage, look upstage from the plaster line. */
export function startSpot(plan) {
  const b = bounds(plan.walls), lines = stageLines(plan);
  const ahead = (p, yaw) => {
    const dx = Math.sin(yaw), dy = -Math.cos(yaw);
    let best = Infinity;
    plan.walls.forEach((a, i) => {
      const q = plan.walls[(i + 1) % plan.walls.length], ex = q.x - a.x, ey = q.y - a.y, d = dx * ey - dy * ex;
      if (Math.abs(d) < 1e-9) return;
      const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / d, u = ((a.x - p.x) * dy - (a.y - p.y) * dx) / d;
      if (t > 0 && u >= 0 && u <= 1) best = Math.min(best, t);
    });
    return best;
  };
  if (lines) for (const back of [0, 600, 1200]) { const p = { x: lines.cx, y: lines.py - back }; if (canStand(plan, p, 0) === 0) return { ...p, yaw: 0 }; }
  let best = null;
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
    const p = { x: b.x + (b.w * i) / 12, y: b.y + (b.h * j) / 12 };
    if (canStand(plan, p, 0) !== 0) continue;
    const near = Math.min(...plan.walls.map((_, k) => { const l = wallLine(plan, k); return segmentDistance(p, l.a, l.b); }), 1000);
    for (let k = 0; k < 8; k++) { const yaw = (k * Math.PI) / 4, view = ahead(p, yaw) + near * 2; if (!best || view > best.view + 1) best = { ...p, yaw, view }; }
  }
  return best || { x: b.x + b.w / 2, y: b.y + b.h / 2, yaw: 0 };
}

// ---------- matrices (column by column, as WebGL wants them) ----------

const multiply = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const perspective = (fov, aspect, near, far) => { const f = 1 / Math.tan(fov / 2), d = 1 / (near - far); return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * d, -1, 0, 0, 2 * far * near * d, 0]); };
/** A camera at eye, turned yaw (0 looks up the page) and pitched up by pitch. */
function viewFrom(eye, yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f = [sy * cp, sp, -cy * cp], r = [cy, 0, sy], u = [-sy * sp, cp, cy * sp];
  const dot = (a) => a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2];
  return new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r), -dot(u), dot(f), 1]);
}

const VS = 'attribute vec3 p;attribute vec3 n;attribute vec3 c;uniform mat4 m;uniform float lit;varying vec3 v;void main(){gl_Position=m*vec4(p,1.);float s=n.y>.5?1.:n.y<-.5?.94:.80+.13*dot(n,vec3(.45,0.,.89));v=c*mix(1.,s,lit);}';
const FS = 'precision mediump float;varying vec3 v;void main(){gl_FragColor=vec4(v,1.);}';

/**
 * Runs the 3D view on a WebGL canvas, with a second canvas over it for the lengths.
 * Returns { setMode, setLabels, hold(direction, on), picture(), stop() }.
 */
export function open3d({ canvas, overlay, plan, fmt, imperial = true, onMode = () => {} }) {
  const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
  if (!gl) throw new Error("this browser can't draw 3D");
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'the 3D view failed to start');
  const loc = { p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n'), c: gl.getAttribLocation(prog, 'c'), m: gl.getUniformLocation(prog, 'm'), lit: gl.getUniformLocation(prog, 'lit') };
  const scene = buildScene(plan, { grid: imperial ? 609.6 : 500 });
  const buffer = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); return b; };
  const buf = { p: buffer(scene.positions), n: buffer(scene.normals), c: buffer(scene.colors), lp: buffer(scene.lines), lc: buffer(scene.lineColors) };
  const counts = { tris: scene.positions.length / 3, lines: scene.lines.length / 3 };

  const b = bounds(plan.walls), mid = [(b.x + b.w / 2) / 1000, plan.height / 2600, (b.y + b.h / 2) / 1000];
  const reach = Math.hypot(b.w, b.h, plan.height) / 1000;
  const orbit = { yaw: -0.5, pitch: -0.75, dist: 0 };
  const spot = startSpot(plan);
  const me = { x: spot.x, y: spot.y, floor: 0, eye: EYE, yaw: spot.yaw, pitch: -0.05 };
  let mode = 'turn', labels = true, stopped = false, raf = 0, last = 0;
  const held = new Set();

  const fov = (w, h) => (mode === 'walk' ? (h > w ? 1.35 : 1.1) : 0.8);
  function camera(w, h) {
    const aspect = w / h, f = fov(w, h), P = perspective(f, aspect, mode === 'walk' ? 0.05 : 0.2, reach * 8 + 50);
    if (mode === 'walk') return { eye: [me.x / 1000, me.eye / 1000, me.y / 1000], m: multiply(P, viewFrom([me.x / 1000, me.eye / 1000, me.y / 1000], me.yaw, me.pitch)) };
    if (!orbit.dist) orbit.dist = (reach * 0.47) / Math.tan(Math.min(f, 2 * Math.atan(Math.tan(f / 2) * aspect)) / 2);
    const cp = Math.cos(orbit.pitch), eye = [mid[0] - Math.sin(orbit.yaw) * cp * orbit.dist, mid[1] - Math.sin(orbit.pitch) * orbit.dist, mid[2] + Math.cos(orbit.yaw) * cp * orbit.dist];
    return { eye, m: multiply(P, viewFrom(eye, orbit.yaw, orbit.pitch)) };
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h) return;
    for (const c of [canvas, overlay]) if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const cam = camera(w, h);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.84, 0.88, 0.91, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(loc.m, false, cam.m);
    const bind = (l, data) => { gl.bindBuffer(gl.ARRAY_BUFFER, data); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 0, 0); };
    gl.uniform1f(loc.lit, 1); bind(loc.p, buf.p); bind(loc.n, buf.n); bind(loc.c, buf.c);
    gl.drawArrays(gl.TRIANGLES, 0, counts.tris);
    gl.uniform1f(loc.lit, 0); bind(loc.p, buf.lp); bind(loc.c, buf.lc); gl.disableVertexAttribArray(loc.n); gl.vertexAttrib3f(loc.n, 0, 1, 0);
    gl.drawArrays(gl.LINES, 0, counts.lines);
    drawLabels(cam, w, h, dpr);
  }

  function drawLabels(cam, w, h, dpr) {
    const ctx = overlay.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!labels) return;
    const project = (p) => {
      const o = [0, 1, 3].map((r) => cam.m[r] * p[0] + cam.m[4 + r] * p[1] + cam.m[8 + r] * p[2] + cam.m[12 + r]);
      return o[2] < 0.1 ? null : { x: ((o[0] / o[2] + 1) / 2) * w, y: ((1 - o[1] / o[2]) / 2) * h };
    };
    const taken = [];
    const pill = (p, value, name) => {
      const q = project(p);
      if (!q || q.x < 0 || q.y < 0 || q.x > w || q.y > h) return;
      ctx.font = '800 13px system-ui, sans-serif'; const vw = ctx.measureText(value).width;
      ctx.font = '600 11px system-ui, sans-serif'; const nw = name ? ctx.measureText(name).width : 0;
      const bw = Math.max(vw, nw) + 14, bh = name ? 34 : 21, x = q.x - bw / 2, y = q.y - bh / 2;
      if (taken.some((t) => x < t.x + t.w && t.x < x + bw && y < t.y + t.h && t.y < y + bh)) return;
      taken.push({ x, y, w: bw, h: bh });
      ctx.fillStyle = 'rgba(38,41,44,.9)'; ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 7); ctx.fill();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff'; ctx.font = '800 13px system-ui, sans-serif'; ctx.fillText(value, q.x, y + 11);
      if (name) { ctx.fillStyle = '#c9ced3'; ctx.font = '600 11px system-ui, sans-serif'; ctx.fillText(name, q.x, y + 25); }
    };
    plan.walls.forEach((wall, i) => {
      const l = wallLine(plan, i), c = [(l.a.x + l.b.x) / 2000, 0, (l.a.y + l.b.y) / 2000];
      const facing = (cam.eye[0] - c[0]) * -l.nx + (cam.eye[2] - c[2]) * -l.ny;
      if (facing <= 0 && !wall.open) return; // seen from behind, so it isn't drawn
      c[1] = wall.open ? 0.05 : Math.min(plan.height * 0.75, 2000) / 1000;
      const v = plan.vals[`w:${wall.id}`];
      pill(c, `${v ? '' : '~'}${formatLength(v ? v.mm : l.len, fmt)}`, wall.name ? wallName(plan, i) : '');
    });
    for (const x of plan.boxes) pill([(x.x + x.w / 2) / 1000, x.h / 1000 + 0.5, (x.y + x.d / 2) / 1000], `${formatLength(x.h, fmt)} high`, x.name);
  }

  // Redraws only when something changed, or while walking.
  const ask = () => { if (!raf && !stopped) raf = requestAnimationFrame(frame); };
  function frame(t) {
    raf = 0;
    const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    let more = false;
    if (mode === 'walk') {
      const go = (held.has('forward') ? 1 : 0) - (held.has('back') ? 1 : 0), turn = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
      if (turn) { me.yaw += turn * dt * 1.6; more = true; }
      if (go) {
        more = true;
        const step = go * dt * 1900, dx = Math.sin(me.yaw) * step, dy = -Math.cos(me.yaw) * step;
        for (const [mx, my] of [[dx, dy], [dx, 0], [0, dy]]) { // slide along a wall instead of stopping dead
          const f = canStand(plan, { x: me.x + mx, y: me.y + my }, me.floor);
          if (f != null) { me.x += mx; me.y += my; me.floor = f; break; }
        }
      }
      const want = me.floor + EYE;
      if (Math.abs(me.eye - want) > 1) { me.eye += (want - me.eye) * Math.min(1, dt * 10); more = true; } else me.eye = want;
    }
    draw();
    if (more) ask();
  }

  const fingers = new Map();
  let pinch = 0;
  const down = (e) => { overlay.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = 0; };
  const move = (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    f.x = e.clientX; f.y = e.clientY;
    if (fingers.size >= 2) {
      const [p, q] = [...fingers.values()], d = Math.hypot(p.x - q.x, p.y - q.y);
      if (pinch && mode === 'turn') zoom(pinch / d);
      pinch = d;
    } else if (mode === 'turn') { orbit.yaw += dx * 0.008; orbit.pitch = Math.max(-1.55, Math.min(-0.08, orbit.pitch - dy * 0.006)); }
    else { me.yaw -= dx * 0.005; me.pitch = Math.max(-1.2, Math.min(1.2, me.pitch + dy * 0.004)); }
    ask();
  };
  const up = (e) => { fingers.delete(e.pointerId); pinch = 0; };
  const zoom = (k) => { orbit.dist = Math.max(reach * 0.3, Math.min(reach * 5, orbit.dist * k)); };
  const wheel = (e) => { e.preventDefault(); if (mode === 'turn') { zoom(Math.exp(e.deltaY * 0.001)); ask(); } };
  const KEYS = { ArrowUp: 'forward', w: 'forward', ArrowDown: 'back', s: 'back', ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right' };
  const hold = (dir, on) => { if (on) { if (!held.size) last = performance.now(); held.add(dir); } else held.delete(dir); ask(); };
  const key = (on) => (e) => {
    const dir = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!dir || e.ctrlKey || e.metaKey || e.altKey) return;
    if (mode === 'turn') { if (!on) return; const s = 0.12; if (dir === 'left') orbit.yaw -= s; if (dir === 'right') orbit.yaw += s; if (dir === 'forward') zoom(0.92); if (dir === 'back') zoom(1.08); ask(); } else hold(dir, on);
    e.preventDefault();
  };
  const keyDown = key(true), keyUp = key(false), let_go = () => held.clear();
  overlay.addEventListener('pointerdown', down); overlay.addEventListener('pointermove', move);
  overlay.addEventListener('pointerup', up); overlay.addEventListener('pointercancel', up);
  overlay.addEventListener('wheel', wheel, { passive: false });
  window.addEventListener('keydown', keyDown); window.addEventListener('keyup', keyUp); window.addEventListener('blur', let_go);
  const resized = new ResizeObserver(() => { orbit.dist = 0; ask(); });
  resized.observe(canvas);
  onMode(mode); ask();

  return {
    setMode(v) { mode = v; held.clear(); onMode(mode); ask(); },
    setLabels(v) { labels = v; ask(); },
    hold,
    picture() {
      draw();
      const c = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }), ctx = c.getContext('2d');
      ctx.drawImage(canvas, 0, 0); ctx.drawImage(overlay, 0, 0);
      return new Promise((resolve, reject) => c.toBlob((x) => (x ? resolve(x) : reject(new Error("the picture couldn't be made"))), 'image/png'));
    },
    stop() {
      stopped = true; cancelAnimationFrame(raf); resized.disconnect(); held.clear();
      overlay.removeEventListener('pointerdown', down); overlay.removeEventListener('pointermove', move);
      overlay.removeEventListener('pointerup', up); overlay.removeEventListener('pointercancel', up); overlay.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', keyDown); window.removeEventListener('keyup', keyUp); window.removeEventListener('blur', let_go);
      for (const x of Object.values(buf)) gl.deleteBuffer(x);
      gl.deleteProgram(prog);
    },
  };
}
