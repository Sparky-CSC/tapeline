// Ported from Tapeline's UnitsAndCalcTest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLength, formatArea, parseLength, spoken } from '../js/units.js';
import { TOOLS, toolById, results, diagramSvg } from '../js/tools.js';
import { describePayload, unhex, hex, customCommand } from '../js/proto.js';

const ftIn = { unit: 'FT_IN', fraction: 16, decimals: 3 };
test('formats lengths', () => {
  assert.equal(formatLength(1463, ftIn), `4' 9 5/8"`);
  assert.equal(formatLength(304.8, ftIn), `1' 0"`);
  assert.equal(formatLength(12.7, ftIn), `1/2"`);
  assert.equal(formatLength(2063.75, ftIn), `6' 9 1/4"`);
  assert.equal(formatLength(1463, { ...ftIn, fraction: 2 }), `4' 9 1/2"`);
  assert.equal(formatLength(1463, { unit: 'M', decimals: 3 }), '1.463 m');
  assert.equal(formatLength(1463, { unit: 'CM', decimals: 3 }), '146.3 cm');
  assert.equal(formatLength(1463, { unit: 'MM' }), '1463 mm');
  assert.equal(formatArea(2_000_000, { unit: 'M' }), '2.000 m²');
  assert.equal(spoken(1463, ftIn), '4 feet 9 and 5 eighths inches');
});
test('parses typed lengths', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} vs ${b}`);
  near(parseLength(`6' 9 1/4"`, 'FT_IN'), 2063.75);
  near(parseLength('6 9 1/4', 'FT_IN'), 2063.75);
  near(parseLength('81 1/4', 'FT_IN'), 2063.75);
  near(parseLength(`6'`, 'FT_IN'), 1828.8);
  near(parseLength('2,5', 'M'), 2500);
  assert.equal(parseLength('abc', 'FT_IN'), null);
  assert.equal(parseLength('', 'M'), null);
});
test('tools', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.1, `${a} vs ${b}`);
  const r = (id, mm) => results(toolById(id), mm);
  near(r('AREA', [3000, 2000])[0].v, 6e6); near(r('AREA', [3000, 2000])[1].v, 10000);
  near(r('HEIGHT_2PT', [3000, 5000])[0].v, 4000);
  assert.equal(r('HEIGHT_2PT', [5000, 3000])[0].kind, 'problem');
  near(r('HEIGHT_3PT', [5000, 3000, 5000])[0].v, 8000);
  near(r('TRIANGLE', [3000, 4000, 5000])[0].v, 6e6);
  near(r('WALLS', [1000, 2000, 2500])[0].v, 7.5e6);
  assert.deepEqual(r('VOLUME', [1, 2]), []);
});
test('every tool draws a diagram', () => {
  for (const t of TOOLS) for (const n of [null, 0, 1]) assert.match(diagramSvg(t, n), /^<svg[\s\S]*<\/svg>$/);
});
test('payload descriptions and custom commands', () => {
  assert.equal(describePayload(unhex('00000580040005b7')), 'Report: distance 1463 mm');
  assert.equal(hex(customCommand(3, 1, unhex('020201'))), '03000401020201');
});
