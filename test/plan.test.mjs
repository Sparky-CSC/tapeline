import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newPlan, shapePoints, setSize, clearSize, wallLine, checkPlan, solve, moveCorner, setSquare, addNook, removeCorner, addOpening, addBox,
  turnBox, triangulate, shoelace, totals, nextKey, keysFor, hitPlan, planView, printScale, printSvg, planSvg, planRows, misfits, isSimple, insidePolygon,
  newStagePlan, setStage, stageLines, boxPlace, turnPlan, sizeOf, boxCorners, bounds,
} from '../js/plan.js';
import { buildScene, canStand, startSpot } from '../js/plan3d.js';

const fmt = { unit: 'FT_IN', fraction: 16, decimals: 3 };
const lens = (p) => p.walls.map((_, i) => wallLine(p, i).len);
const near = (a, b, tol = 0.2) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const measure = (p, list) => list.forEach((mm, i) => { if (mm != null) setSize(p, `w:${p.walls[i].id}`, mm); });

test('two readings make a rectangle: the opposite walls follow', () => {
  const p = newPlan(shapePoints('rect'));
  measure(p, [7000]);
  near(lens(p)[0], 7000); near(lens(p)[1], 7000 * 0.8, 1); // the first reading scales the sketch
  measure(p, [null, 4000]);
  [7000, 4000, 7000, 4000].forEach((v, i) => near(lens(p)[i], v));
  assert.equal(checkPlan(p).lean, 0);
  near(totals(p).floor, 28e6, 3000);
});

test('an L-shape fills in the walls that follow from the others', () => {
  const p = newPlan(shapePoints('ell'));
  measure(p, [8000, 3000, 3500, 4000]);
  [8000, 3000, 3500, 4000, 4500, 7000].forEach((v, i) => near(lens(p)[i], v, 0.5));
});

test('readings that disagree lean the walls and are reported, not hidden', () => {
  const p = newPlan(shapePoints('rect'));
  measure(p, [6000, 4000, 6040, 4000]);
  [6000, 4000, 6040, 4000].forEach((v, i) => near(lens(p)[i], v, 1));
  assert.ok(checkPlan(p).lean > 12);
  measure(p, [null, null, 6004]);
  assert.equal(checkPlan(p).lean, 0);
  measure(p, [2000, 1000, 9000, 1000]);
  const c = checkPlan(p);
  assert.ok(c.offWalls.length > 0 || c.broken);
});

test('an angled wall closes to its measured length', () => {
  const p = newPlan([{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 6000, y: 2000 }, { x: 6000, y: 5000 }, { x: 0, y: 5000 }]);
  assert.equal(p.walls[1].sq, null);
  measure(p, [4000, 2500, 3500, 6000, 5000]);
  [4000, 2500, 3500, 6000, 5000].forEach((v, i) => near(lens(p)[i], v, 1));
  assert.equal(checkPlan(p).lean, 0);
});

test('outlines drawn the other way round are turned clockwise', () => {
  const p = newPlan([...shapePoints('ell')].reverse());
  assert.ok(shoelace(p.walls) > 0 && isSimple(p.walls));
});

test('dragging a corner keeps square walls square, and measured walls keep their length', () => {
  const p = newPlan(shapePoints('rect'));
  moveCorner(p, 2, { x: 5000, y: 3000 }); solve(p);
  [5000, 3000, 5000, 3000].forEach((v, i) => near(lens(p)[i], v));
  measure(p, [5000]);
  moveCorner(p, 2, { x: 9000, y: 3500 }); solve(p);
  near(lens(p)[0], 5000); near(lens(p)[1], 3500, 1);
  setSquare(p, 1, false); moveCorner(p, 2, { x: 5500, y: 3500 }); setSquare(p, 1, true);
  assert.equal(checkPlan(p).lean, 0);
});

test('nooks add four corners and taking corners out works back', () => {
  const p = newPlan(shapePoints('rect'));
  const before = totals(p).floor;
  measure(p, [6000, 5000]);
  addNook(p, 0, true);
  assert.equal(p.walls.length, 8);
  assert.ok(isSimple(p.walls) && !p.vals[`w:${p.walls[0].id}`]);
  assert.ok(before > 0);
  assert.ok(removeCorner(p, 2));
  assert.equal(p.walls.length, 7);
  const tri = newPlan([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]);
  assert.equal(removeCorner(tri, 0), false);
});

test('readings go round the room, then the ceiling, and through a door in order', () => {
  const p = newPlan(shapePoints('rect'));
  let key = `w:${p.walls[1].id}`;
  const seen = [];
  while (key) { setSize(p, key, 4000); seen.push(key); key = nextKey(p, key); }
  assert.deepEqual(seen, [...[1, 2, 3, 0].map((i) => `w:${p.walls[i].id}`), 'height']);
  assert.equal(p.height, 4000);
  const o = addOpening(p, p.walls[0].id, 'window');
  assert.equal(keysFor(p, { type: 'opening', id: o.id }).length, 4);
  assert.equal(nextKey(p, `o:${o.id}:from`), `o:${o.id}:width`);
  setSize(p, `o:${o.id}:from`, 3900);
  assert.equal(misfits(p).length, 1);
  clearSize(p, `w:${p.walls[2].id}`);
  assert.equal(checkPlan(p).missing, 1);
});

test('a new opening lands on a free stretch of wall', () => {
  const p = newPlan(shapePoints('rect'));
  const a = addOpening(p, p.walls[0].id, 'door'), b = addOpening(p, p.walls[0].id, 'door');
  assert.ok(b.from + b.width <= a.from || b.from >= a.from + a.width);
});

test('turning a platform swaps its sizes, measured ones too', () => {
  const p = newPlan(shapePoints('rect')), b = addBox(p, 'platform');
  setSize(p, `b:${b.id}:w`, 2400);
  turnBox(p, b.id);
  assert.equal(b.d, 2400);
  assert.equal(p.vals[`b:${b.id}:d`].mm, 2400);
  assert.equal(p.vals[`b:${b.id}:w`], undefined);
});

test('triangles cover the whole floor, corners in a line included', () => {
  for (const pts of [shapePoints('rect'), shapePoints('ell'), shapePoints('tee'), [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]]) {
    const area = triangulate(pts).reduce((s, t) => s + shoelace(t.map((i) => pts[i])), 0);
    near(area, shoelace(pts), 1);
  }
});

test('finds walls, corners, doors and platforms under a finger', () => {
  const p = newPlan(shapePoints('rect'));
  const o = addOpening(p, p.walls[2].id, 'door'), b = addBox(p, 'platform');
  const v = planView(p, 600, 500, 50), S = (x, y) => ({ x: v.ox + x * v.k, y: v.oy + y * v.k });
  assert.deepEqual(hitPlan(p, v, S(0, 0)), { type: 'corner', i: 0 });
  assert.deepEqual(hitPlan(p, v, S(3000, 0)), { type: 'wall', id: p.walls[0].id });
  const l = wallLine(p, 2), t = o.from + o.width / 2;
  assert.deepEqual(hitPlan(p, v, S(l.a.x + l.dx * t, l.a.y)), { type: 'opening', id: o.id });
  assert.deepEqual(hitPlan(p, v, S(b.x + b.w / 2, b.y + b.d / 2)), { type: 'box', id: b.id });
  assert.equal(hitPlan(p, v, S(600, 600)), null);
});

test('prints at a usual scale that fits the paper', () => {
  const p = newPlan(shapePoints('rect'));
  assert.equal(printScale(p, true).label, `1/4" = 1'`);
  assert.equal(printScale(p, false).label, '1:50');
  const { svg } = printSvg(p, fmt, true);
  near(Number(svg.match(/width:([\d.]+)mm/)[1]), (20 * 304.8) / 48 + 28, 0.02);
  measure(p, [200000]);
  assert.equal(printScale(p, true).fits, false);
});

test('names typed by people are escaped in the drawing', () => {
  const p = newPlan(shapePoints('rect'));
  addBox(p, 'platform').name = '<img src=x>';
  assert.ok(!planSvg(p, fmt, 2000, 2000).includes('<img'));
  assert.equal(planRows(p, fmt).walls.length, 5);
});

test('the 3D room has the floor area and wall area of the plan', () => {
  const p = newPlan(shapePoints('ell'));
  addOpening(p, p.walls[0].id, 'door'); addOpening(p, p.walls[1].id, 'window'); addBox(p, 'platform');
  const s = buildScene(p);
  const area = (part) => {
    let a = 0;
    for (let i = part.start; i < part.start + part.count; i += 3) {
      const v = [0, 1, 2].map((j) => s.positions.slice((i + j) * 3, (i + j) * 3 + 3));
      const e = [0, 1, 2].map((c) => v[1][c] - v[0][c]), f = [0, 1, 2].map((c) => v[2][c] - v[0][c]);
      a += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
    }
    return a;
  };
  near(area(s.parts.floor), totals(p).floor / 1e6, 0.01);
  near(area(s.parts.walls), totals(p).walls / 1e6, 0.01);
  // Every triangle is wound to face the way its normal points, or it would be invisible.
  for (let i = 0; i < s.positions.length / 3; i += 3) {
    const v = [0, 1, 2].map((j) => s.positions.slice((i + j) * 3, (i + j) * 3 + 3)), n = s.normals.slice(i * 3, i * 3 + 3);
    const e = [0, 1, 2].map((c) => v[1][c] - v[0][c]), f = [0, 1, 2].map((c) => v[2][c] - v[0][c]);
    assert.ok((e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2] >= -1e-9);
  }
});

test('walking stops at walls and flats, and steps up on platforms', () => {
  const p = newPlan(shapePoints('rect'));
  const b = addBox(p, 'platform');
  const spot = startSpot(p);
  assert.ok(insidePolygon(spot, p.walls));
  assert.equal(canStand(p, { x: 50, y: 2000 }, 0), null);
  assert.equal(canStand(p, { x: b.x + 500, y: b.y + 500 }, 0), b.h);
  b.h = 1500;
  assert.equal(canStand(p, { x: b.x + 500, y: b.y + 500 }, 0), null);
});

test('stage layouts have centre and plaster lines that follow the proscenium', () => {
  const p = newStagePlan('proscenium');
  near(stageLines(p).cx, 30 * 304.8); near(stageLines(p).py, 28 * 304.8);
  assert.equal(p.walls.filter((w) => w.open).length, 3);
  measure(p, [20000]);
  near(stageLines(p).cx, 10000, 1);
  setSize(p, 's:cx', 9000);
  near(stageLines(p).cx, 9000);
  clearSize(p, 's:cx');
  near(stageLines(p).cx, 10000, 1);
  const s = buildScene(p);
  assert.ok(s.parts.walls.count > 0);
});

test('set pieces are placed from the centre and plaster lines, on the side they are on', () => {
  const p = newStagePlan('blackbox'), b = addBox(p, 'platform'), { cx, py } = stageLines(p);
  b.x = cx + 500; b.y = py - 5000;
  assert.equal(boxPlace(p, b, 'x').side, 'SL'); assert.equal(boxPlace(p, b, 'y').side, 'US');
  setSize(p, `b:${b.id}:x`, 1000); setSize(p, `b:${b.id}:y`, 2000);
  near(b.x, cx + 1000); near(b.y + b.d, py - 2000);
  setSize(p, `b:${b.id}:w`, 3000);
  near(b.x, cx + 1000); // still 1000 from centre after its width changed
  b.x = cx - 4000; delete p.vals[`b:${b.id}:x`];
  setSize(p, `b:${b.id}:x`, 600);
  near(b.x + b.w, cx - 600);
  b.rot = 45; delete p.vals[`b:${b.id}:x`];
  setSize(p, `b:${b.id}:x`, 100);
  const e = bounds(boxCorners(b)); near(e.x + e.w, cx - 100);
});

test('turning the plan keeps its size, its pieces inside and the audience at the bottom', () => {
  const p = newPlan(shapePoints('ell')), b = addBox(p, 'platform');
  const area = totals(p).floor;
  setStage(p, true); turnPlan(p);
  near(totals(p).floor, area, 1);
  assert.ok(isSimple(p.walls) && misfits(p).length === 0);
  assert.equal(checkPlan(p).lean, 0);
  near(stageLines(p).py, bounds(p.walls).h, 0.5);
  setStage(p, false);
  assert.equal(p.stage, null);
  assert.ok(sizeOf(p, `b:${b.id}:x`) >= 0);
});
