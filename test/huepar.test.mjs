// Huepar frames, from Mafketel's LDM-S60-BT capture. Run: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unhex } from '../js/proto.js';
import { splitFrames, readFrame, hueparCommand, HUEPAR_CMD, looksLikeHuepar, hueparErrorText } from '../js/huepar.js';

const read = (h) => { const { frames, rest } = splitFrames(unhex(h)); assert.equal(rest.length, 0, `leftover in ${h}`); return frames.map(readFrame); };

test('distances in metres and feet decode to millimetres', () => {
  const cases = [
    ['f104010007010131500344b8018e', 2142], ['f1040100070101315003095800f3', 1990], ['f104010007010131500047e001b6', 184],
    ['f104010007010131502c090c00d0', 28859], ['f1040100070101315013272000e9', 12552], ['f104010007010131500012c00161', 48],
    ['f10401000702013150030a2000bd', 1992], ['f104010007020131502c0c2c00f4', 28867], ['f104010007050131500046500129', 180],
  ];
  for (const [h, mm] of cases) {
    const [f] = read(h);
    assert.equal(f.type, 'distance', h);
    assert.ok(Math.abs(f.mm - mm) < 1, `${h}: ${f.mm} vs ${mm}`);
  }
  assert.equal(read('f10401000702013150030a2000bd')[0].unit, 2);
});

test('errors, settings, angles and device info', () => {
  assert.deepEqual(read('f10501151b')[0], { type: 'error', code: '15' });
  assert.deepEqual(read('f10501161c')[0], { type: 'error', code: '16' });
  assert.deepEqual(read('f102020004640301010071')[0], { type: 'settings', battery: 0x64, reference: 3, unit: 1 });
  assert.deepEqual(read('f102020004640302010072')[0], { type: 'settings', battery: 0x64, reference: 3, unit: 2 });
  assert.deepEqual(read('f101020104')[0], { type: 'settings', reference: 1 });
  assert.deepEqual(read('f10201000410090347006a')[0], { type: 'angle', x: 0.9, y: -83.9 });
  const info = read('7b226276223a2256312e322e32222c226676223a22312e302e3037222c226d223a2273303630227d00')[0];
  assert.deepEqual(info, { type: 'info', firmware: '1.0.07 / V1.2.2', model: 's060' });
  assert.match(hueparErrorText('16'), /glass/);
});

test('two frames in one packet, a frame split over two packets, and a 5-byte frame that looks long', () => {
  assert.deepEqual(read('f102010004100703470068f102020004640301010071').map((f) => f.type), ['angle', 'settings']);
  const a = splitFrames(unhex('f104010007010131'));
  assert.equal(a.frames.length, 0);
  const b = splitFrames(new Uint8Array([...a.rest, ...unhex('500344b8018e')]));
  assert.equal(readFrame(b.frames[0]).mm, 2142);
  assert.deepEqual(splitFrames(unhex('f102030005')).frames.map((f) => f.kind), ['short']);
  assert.equal(read('00ff f104010007010131500344b8018e'.replace(' ', ''))[0].mm, 2142);
});

test('commands match what the Huepar app sends', () => {
  const h = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  assert.equal(h(HUEPAR_CMD.measure()), 'f104010106');
  assert.equal(h(HUEPAR_CMD.clear()), 'f104000105');
  assert.equal(h(HUEPAR_CMD.unit(2)), 'f101030206');
  assert.equal(h(HUEPAR_CMD.unit(5)), 'f101030509');
  assert.equal(h(HUEPAR_CMD.reference(1)), 'f101020104');
  assert.equal(h(hueparCommand(0x02, 0x03, 0x01)), 'f102030106');
  assert.equal(h(HUEPAR_CMD.info()), 'f1030306');
});

test('names', () => {
  for (const n of ['LDM-S60 88cb', 'LDM-S100G 9ab5', 'BLM-100-BT', 'Huepar BLM']) assert.ok(looksLikeHuepar(n), n);
  for (const n of ['XIAOJIANG.CC_1234', '', undefined]) assert.ok(!looksLikeHuepar(n));
});

test('text readings (guess for the FFF0 layout)', async () => {
  const { readTextReading } = await import('../js/huepar.js');
  const enc = (t) => Uint8Array.from(t, (c) => c.charCodeAt(0));
  assert.equal(readTextReading(enc('2.142m')).mm, 2142);
  assert.equal(readTextReading(enc('D=7.03 ft\r\n')).mm, 2142.74);
  assert.equal(readTextReading(enc('2142mm')).mm, 2142);
  assert.equal(readTextReading(Uint8Array.from([0xf1, 0x04, 0x01])), null);
  assert.equal(readTextReading(enc('hello')), null);
});

test('BLM-100R measure blocks (captured from a real BLM-100R)', async () => {
  const frames = [
    'F1-04-04-00-1C-00-00-00-00-1A-07-00-0F-00-07-00-0A-1A-02-00-1A-00-04-04-44-01-60-A3-00-00-00-00-00-EB',
    'F1-04-04-00-1C-00-00-00-00-10-09-00-01-0A-06-00-23-1A-03-00-25-00-04-04-44-01-60-A3-00-00-00-00-00-03',
  ].map((t) => Uint8Array.from(t.split('-'), (x) => parseInt(x, 16)));
  const inch = (ft, i, n32) => Math.round((ft * 12 + i + n32 / 32) * 2540) / 100;
  // One notification each, and the two run together in one buffer.
  const a = splitFrames(frames[0]);
  assert.equal(a.frames.length, 1); assert.equal(a.frames[0].kind, 'long8'); assert.equal(a.rest.length, 0);
  let m = readFrame(a.frames[0]);
  assert.equal(m.type, 'lengths');
  assert.deepEqual(m.values, [inch(15, 7, 26), inch(10, 7, 0), inch(26, 2, 26)]); // 15' 7 13/16" + 10' 7" = 26' 2 13/16"
  assert.equal(m.mm, inch(26, 2, 26));
  const both = new Uint8Array([...frames[0], ...frames[1]]);
  const b = splitFrames(both);
  assert.equal(b.frames.length, 2);
  m = readFrame(b.frames[1]);
  assert.deepEqual(m.values, [inch(1, 9, 16), inch(35, 6, 10), inch(37, 3, 26)]); // 1' 9 1/2" + 35' 6 5/16" = 37' 3 13/16"
  // The short status frame it also sends still reads as a short frame.
  assert.equal(splitFrames(Uint8Array.from([0xf1, 0x04, 0x00, 0x01, 0x05])).frames[0].kind, 'short');
});

test('BLM-100R in metres (captured from a real BLM-100R)', () => {
  const fr = (t) => Uint8Array.from(t.split(' '), (x) => parseInt(x, 16));
  const read = (t, unit) => readFrame(splitFrames(fr(t)).frames[0], { unit });
  // Addition mode: 2.999 m + 1.276 m = 4.275 m
  let m = read('f1 04 04 00 1c 00 00 00 00 00 00 0b b7 00 00 04 fc 00 00 10 b3 03 07 07 47 01 60 23 00 00 00 00 00 85');
  assert.deepEqual(m.values, [2999, 1276, 4275]);
  // Single distance, unit known from the settings frame (unit 1 = metres)
  const s = read('f1 02 02 00 05 4b 05 01 01 00 5b');
  assert.equal(s.type, 'settings'); assert.equal(s.unit, 1); assert.equal(s.battery, 75); assert.equal(s.mode, 5);
  m = read('f1 04 04 00 1c 00 00 00 00 00 00 00 00 00 00 00 00 00 00 05 d9 03 03 03 07 01 50 23 00 00 00 00 00 86', s.unit);
  assert.equal(m.mm, 1497);
  // Feet + inch frames still read the same with the unit known
  m = read('f1 04 04 00 1c 00 00 00 00 00 00 00 00 00 00 00 00 00 06 00 0c 00 00 00 04 01 30 a3 00 00 00 00 00 0e', 5);
  assert.equal(m.mm, 3810); // 12' 6"
});
