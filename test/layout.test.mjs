import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutMarks, guide, nextMark, layoutSvg, DEFAULT_PLAN } from '../js/layout.js';

const plan = (p) => layoutMarks({ ...DEFAULT_PLAN, ...p });
const at = (r) => r.marks.map((m) => Math.round(m.mm * 100) / 100);

test('even spacing: equal, half and no gap at the ends', () => {
  assert.deepEqual(at(plan({ space: 1000, count: 4 })), [200, 400, 600, 800]);
  assert.deepEqual(at(plan({ space: 1000, count: 4, ends: 'half' })), [125, 375, 625, 875]);
  assert.deepEqual(at(plan({ space: 900, count: 4, ends: 'flush' })), [0, 300, 600, 900]);
});

test('even spacing: item widths, which edge to mark, and a space that starts away from the wall', () => {
  const r = plan({ space: 1000, count: 2, width: 200, points: 'near' });
  assert.equal(r.gap, 200);
  assert.deepEqual(at(r), [200, 600]);
  assert.deepEqual(at(plan({ space: 1000, count: 2, width: 200, points: 'both', start: 50 })), [250, 450, 650, 850]);
  assert.deepEqual(at(plan({ space: 1000, count: 2, width: 200 })), [300, 700]);
  assert.deepEqual(at(plan({ space: 1000, count: 1, width: 200, ends: 'flush' })), [500], 'one item sits in the middle');
});

test('a mark every so far, starting at the first mark or one step out', () => {
  assert.deepEqual(at(plan({ mode: 'step', every: 400, stepCount: 3 })), [400, 800, 1200]);
  assert.deepEqual(at(plan({ mode: 'step', every: 400, first: 0, stepCount: 3 })), [0, 400, 800]);
});

test('plans that cannot work say why', () => {
  assert.match(plan({ space: null }).problem, /space/);
  assert.match(plan({ space: 1000, count: 6, width: 200 }).problem, /fit/);
  assert.match(plan({ space: 1000, count: 0 }).problem, /how many/);
  assert.match(plan({ space: 1000, count: 5000 }).problem, /more than/);
  assert.match(plan({ mode: 'step', every: 0 }).problem, /apart/);
  assert.equal(plan({ space: 1000, count: 5, width: 200 }).gap, 0, 'an exact fit is fine');
});

test('guidance: closer when too far out, farther when too close in, on within the tolerance', () => {
  assert.deepEqual(guide(1050, 1000, 3), { state: 'closer', by: 50 });
  assert.deepEqual(guide(950, 1000, 3), { state: 'farther', by: 50 });
  assert.equal(guide(1003, 1000, 3).state, 'on');
  assert.equal(guide(996, 1000, 3).state, 'farther');
});

test('the next mark skips finished ones and stops when all are done', () => {
  assert.equal(nextMark(4, new Set([0]), 0), 1);
  assert.equal(nextMark(4, new Set([2, 3]), 3), 0);
  assert.equal(nextMark(2, new Set([0, 1]), 1), null);
});

test('the drawing has a line per mark', () => {
  const r = plan({ space: 1000, count: 4 });
  assert.equal((layoutSvg(r, { target: 1, at: 300 }).match(/<text/g) || []).length, 4);
});
