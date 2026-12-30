import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newMark, hitTest, moveMark, middleLine, markRows, photoFileName, sheetSummary, distToSegment, anchorOf, markNumber } from '../js/photos.js';
import { findLaserDot, PinTracker, objectAt, findPatch, patchAt, toGray } from '../js/live.js';

const fmt = { unit: 'FT_IN', fraction: 16, decimals: 3 };

test('marks keep their points on the picture', () => {
  const m = newMark('line', { x: -0.2, y: 0.5 }, { x: 1.4, y: 0.5 });
  assert.deepEqual([m.a.x, m.b.x], [0, 1]);
  assert.equal(m.mm, null);
  const pin = newMark('pin', { x: 0.5, y: 0.5 }, { x: 0, y: 0 });
  assert.equal(pin.b, undefined);
});

test('moving a whole line stops at the edge without squashing it', () => {
  const m = newMark('line', { x: 0.1, y: 0.5 }, { x: 0.4, y: 0.5 });
  moveMark(m, 'body', -0.5, 0);
  assert.ok(Math.abs(m.a.x - 0) < 1e-9 && Math.abs(m.b.x - 0.3) < 1e-9);
  moveMark(m, 'b', 0.2, 0.1);
  assert.ok(Math.abs(m.b.x - 0.5) < 1e-9 && Math.abs(m.b.y - 0.6) < 1e-9);
});

test('finds the mark under a finger, ends of the selected line first', () => {
  const a = newMark('line', { x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 });
  const b = newMark('pin', { x: 0.8, y: 0.8 });
  const marks = [a, b];
  assert.equal(hitTest(marks, { x: 300, y: 105 }, 1000, 1000).mark, a);
  assert.equal(hitTest(marks, { x: 300, y: 105 }, 1000, 1000).part, 'body');
  assert.equal(hitTest(marks, { x: 102, y: 98 }, 1000, 1000, { selectedId: a.id }).part, 'a');
  assert.equal(hitTest(marks, { x: 805, y: 790 }, 1000, 1000).mark, b);
  assert.equal(hitTest(marks, { x: 600, y: 500 }, 1000, 1000), null);
});

test('geometry helpers', () => {
  assert.equal(distToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 5);
  assert.equal(distToSegment({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 5);
  assert.deepEqual(anchorOf(newMark('line', { x: 0.2, y: 0.2 }, { x: 0.4, y: 0.6 })), { x: 0.30000000000000004, y: 0.4 });
  const l0 = middleLine(0), l1 = middleLine(1);
  assert.notEqual(l0.a.y, l1.a.y);
  for (let i = 0; i < 20; i++) { const l = middleLine(i); assert.ok(l.a.y > 0 && l.a.y < 1); }
});

test('rows, summary and file name', () => {
  const sheet = { title: 'Stage left / flats!', updated: new Date(2026, 11, 13).getTime(), marks: [
    { ...newMark('line', { x: 0, y: 0 }, { x: 1, y: 1 }), mm: 2063.75, label: 'Flat 3' },
    { ...newMark('pin', { x: 0.5, y: 0.5 }), mm: 914.4, object: 'chair', typed: true },
    newMark('line', { x: 0, y: 0 }, { x: 1, y: 0 }),
  ] };
  const rows = markRows(sheet, fmt);
  assert.equal(rows[0].value, `6' 9 1/4"`);
  assert.equal(rows[0].n, 1);
  assert.equal(rows[1].object, 'chair');
  assert.equal(rows[2].value, '');
  assert.equal(sheetSummary(sheet, fmt), `2 measurements: 6' 9 1/4", 3' 0"`);
  assert.equal(photoFileName(sheet), 'Tapeline-photo-Stage-left-flats-2026-12-13.jpg');
});

test('arrows and notes have no length or number, and stay out of the printed table', () => {
  const line = { ...newMark('line', { x: 0, y: 0.9 }, { x: 1, y: 0.9 }), mm: 1000 };
  const arrow = newMark('arrow', { x: 0.2, y: 0.2 }, { x: 0.4, y: 0.4 }, { label: 'Rot here' });
  const note = newMark('note', { x: 0.7, y: 0.2 }, null, { label: 'Paint' });
  const second = { ...newMark('pin', { x: 0.5, y: 0.6 }), mm: 500 };
  const marks = [arrow, line, note, second];
  assert.deepEqual([markNumber(marks, line), markNumber(marks, second)], [1, 2]);
  assert.deepEqual(markRows({ marks }, fmt).map((r) => r.n), [1, 2]);
  assert.equal(note.b, undefined);
  assert.equal(hitTest(marks, { x: 700, y: 205 }, 1000, 1000).mark, note);
  assert.equal(hitTest(marks, { x: 300, y: 300 }, 1000, 1000).mark, arrow);
  assert.equal(hitTest(marks, { x: 400, y: 402 }, 1000, 1000, { selectedId: arrow.id }).part, 'b');
});

// ---------- live camera ----------

function frame(w, h, fill = [90, 90, 90]) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([...fill, 255], i * 4);
  return px;
}
const paint = (px, w, x, y, rgb) => px.set([...rgb, 255], (y * w + x) * 4);

test('finds a small red laser dot with a white-hot centre', () => {
  const w = 80, h = 60, px = frame(w, h);
  for (let y = 28; y <= 32; y++) for (let x = 48; x <= 52; x++) paint(px, w, x, y, [240, 40, 40]);
  paint(px, w, 50, 30, [255, 250, 250]);
  const dot = findLaserDot(px, w, h);
  assert.ok(dot);
  assert.ok(Math.abs(dot.x * w - 50.5) < 1 && Math.abs(dot.y * h - 30.5) < 1, JSON.stringify(dot));
});

test('ignores big red things and red streaks', () => {
  const w = 80, h = 60;
  const big = frame(w, h);
  for (let y = 10; y < 40; y++) for (let x = 10; x < 40; x++) paint(big, w, x, y, [220, 30, 30]);
  assert.equal(findLaserDot(big, w, h), null);
  const streak = frame(w, h);
  for (let x = 5; x < 25; x++) paint(streak, w, x, 20, [230, 30, 30]);
  assert.equal(findLaserDot(streak, w, h), null);
  assert.equal(findLaserDot(frame(w, h), w, h), null);
});

function textured(w, h, ox = 0, oy = 0) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = x - ox, sy = y - oy;
    const v = (Math.sin(sx * 0.7) * 60 + Math.cos(sy * 0.45) * 50 + ((sx * 7 + sy * 13) % 17) * 4 + 128) | 0;
    px.set([v, v, v, 255], (y * w + x) * 4);
  }
  return px;
}

test('finds a shifted patch', () => {
  const w = 80, h = 60;
  const g0 = toGray(textured(w, h), w, h);
  const g1 = toGray(textured(w, h, 5, -3), w, h);
  const p = patchAt(g0, w, h, 40, 30);
  const hit = findPatch(g1, w, h, p, 40, 30);
  assert.deepEqual([hit.x, hit.y], [45, 27]);
  assert.ok(hit.cost < 1);
});

test('pins follow the picture as the camera moves, and get lost when their spot leaves', () => {
  const w = 80, h = 60, t = new PinTracker();
  t.frame(textured(w, h), w, h);
  const pin = t.add({ id: 1, x: 40 / w, y: 30 / h });
  assert.ok(pin.patch);
  for (let k = 1; k <= 4; k++) t.frame(textured(w, h, 3 * k, 2 * k), w, h);
  assert.ok(Math.abs(pin.x * w - 52) < 0.5 && Math.abs(pin.y * h - 38) < 0.5, `${pin.x * w}, ${pin.y * h}`);
  assert.equal(pin.lost, false);
  for (let k = 0; k < 12; k++) t.frame(frame(w, h, [10, 10, 10]), w, h);
  assert.equal(pin.lost, true);
});

test('names the smallest recognised thing under the dot', () => {
  const boxes = [{ name: 'table', x: 0.1, y: 0.4, w: 0.8, h: 0.5 }, { name: 'cup', x: 0.4, y: 0.4, w: 0.1, h: 0.1 }];
  assert.equal(objectAt(boxes, { x: 0.45, y: 0.45 }).name, 'cup');
  assert.equal(objectAt(boxes, { x: 0.2, y: 0.8 }).name, 'table');
  assert.equal(objectAt(boxes, { x: 0.05, y: 0.05 }), null);
});
