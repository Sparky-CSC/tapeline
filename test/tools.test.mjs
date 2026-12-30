import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, toolById, results, shotGuide, diagramSvg, inputKind } from '../js/tools.js';
import { headline, details, csv } from '../js/export.js';
import { parseAngle, formatAngle } from '../js/units.js';
import { elevation, Steady } from '../js/tilt.js';

const M = { unit: 'M', decimals: 3 };
const run = (id, ...v) => results(toolById(id), v);
const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) < tol, `${a} is not near ${b}`);

test('every tool has a diagram, and a guide for each shot', () => {
  for (const t of TOOLS) {
    assert.match(diagramSvg(t, null), /^<svg/);
    for (let i = 0; i < Math.max(1, t.inputs.length); i++) assert.ok(shotGuide(t, i), `${t.id} shot ${i + 1}`);
    assert.ok(!/NaN|undefined/.test(diagramSvg(t, 0)), t.id);
    if (t.kinds) assert.equal(t.kinds.length, t.inputs.length, t.id);
  }
});

test('shapes', () => {
  assert.equal(run('TRAPEZOID', 4000, 2000, 1000)[0].v, 3e6);
  assert.equal(run('TRIANGLE_BH', 4000, 1000)[0].v, 2e6);
  assert.equal(run('DIAGONAL', 3000, 4000)[0].v, 5000);
  near(run('CYLINDER', 1000, 2000)[0].v, Math.PI * 0.25e9 * 2, 1);
});

test('slope: a 1 in 12 rake', () => {
  const [a, ratio, grade, along] = run('SLOPE', 100, 1200);
  near(a.v, 4.764);
  assert.equal(ratio.v, '1 in 12');
  assert.equal(grade.v, '8.3%');
  near(along.v, 1204.16);
});

test('heights from an angle', () => {
  const [h, across] = run('HEIGHT_ANGLE', 10000, 30);
  near(h.v, 5000); near(across.v, 8660.25);
  assert.equal(run('HEIGHT_ANGLE', 10000, -30)[0].label, 'Drop');
  assert.equal(run('HEIGHT_ANGLE', 10000, 90)[0].kind, 'problem');
});

test('between two points on one wall, one above level and one below', () => {
  // A wall 4 m away: a point 3 m up and one 1 m down.
  const deg = (r) => (r * 180) / Math.PI;
  const [gap, up, out] = run('TWO_POINTS', 5000, deg(Math.atan2(3, 4)), Math.hypot(4000, 1000), deg(Math.atan2(-1, 4)));
  near(gap.v, 4000); near(up.v, 4000); near(out.v, 0);
});

test('angles show as angles in history and in the CSV', () => {
  const e = { at: 0, tool: 'HEIGHT_ANGLE', inputs: [10000, 30], typed: [false, true] };
  assert.equal(headline(e, M), '5.000 m');
  assert.match(details(e, M), /Angle 30°/);
  assert.match(csv([e], M), /,10000 30°,yes/);
  assert.equal(inputKind(toolById('AREA'), 1), 'length');
  assert.equal(headline({ tool: 'SLOPE', inputs: [100, 1200] }, M), '4.8°');
});

test('typed angles', () => {
  assert.equal(parseAngle('32.5'), 32.5);
  assert.equal(parseAngle('-4°'), -4);
  assert.equal(parseAngle('12,5 deg'), 12.5);
  assert.equal(parseAngle('90'), null);
  assert.equal(parseAngle('steep'), null);
  assert.equal(formatAngle(12.04), '12°');
});

test('phone tilt', () => {
  assert.equal(elevation(30), 30);
  assert.equal(elevation(-12), -12);
  assert.equal(elevation(120), null);
  const s = new Steady(3);
  s.add(10); s.add(10.2);
  assert.equal(s.still(), false);
  s.add(10.4);
  assert.equal(s.still(), true);
  near(s.value(), 10.2);
  s.add(14);
  assert.equal(s.still(), false);
});
