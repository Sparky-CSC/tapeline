import { test } from 'node:test';
import assert from 'node:assert/strict';
import { printDoc, printHtml, escpos, tspl, zpl, ascii, wrap, encode } from '../js/print.js';

const fmt = { unit: 'FT_IN', fraction: 16, decimals: 3 };
const at = new Date(2026, 11, 13, 9, 5).getTime();
const entries = [
  { tool: 'DISTANCE', inputs: [2063.75], typed: [false], label: 'Flat 3 width', project: 'Into the Woods', at },
  { tool: 'AREA', inputs: [3657.6, 2438.4], typed: [true, false], note: 'Stage left ^ wall', project: 'Into the Woods', by: 'sam@shop.test', at },
];
const text = (bytes) => Buffer.from(bytes).toString('latin1');

test('builds the print document', () => {
  const doc = printDoc(entries, fmt, { title: 'Into the Woods measurements', now: at });
  assert.equal(doc.sub, 'Into the Woods · 2 measurements');
  assert.equal(doc.items[0].value, `6' 9 1/4"`);
  assert.equal(doc.items[0].heading, 'Flat 3 width');
  assert.equal(doc.items[0].tool, 'Distance');
  assert.equal(doc.items[1].heading, 'Area');
  assert.equal(doc.items[1].value, '96.00 ft²');
  assert.equal(doc.items[1].when, '2026-12-13 09:05');
  assert.ok(doc.items[1].typed);
});

test('turns symbols into plain ASCII for thermal printers', () => {
  assert.equal(ascii('96.00 ft²'), '96.00 sq ft');
  assert.equal(ascii('12.50 m³'), '12.50 cu m');
  assert.equal(ascii('a · b × c é'), 'a - b x c e');
  assert.deepEqual(wrap('one two three four', 9), ['one two', 'three', 'four']);
  assert.deepEqual(wrap('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
});

test('ESC/POS receipt', () => {
  const doc = printDoc(entries, fmt, { now: at });
  const b = escpos(doc, { cols: 32 });
  assert.deepEqual([...b.slice(0, 2)], [0x1b, 0x40]);
  assert.deepEqual([...b.slice(-4)], [0x1d, 0x56, 0x42, 0x00]);
  const t = text(b);
  assert.match(t, /6' 9 1\/4"/);
  assert.match(t, /96\.00 sq ft/);
  assert.ok(t.split('\n').every((l) => l.replace(/[\x00-\x1f]./g, '').length <= 34));
  assert.ok([...b].every((c) => c < 0x80));
  assert.ok(!text(escpos(doc, { cols: 48, cut: false })).includes('\x1dVB'));
});

test('TSPL labels, one per measurement', () => {
  const t = text(tspl(printDoc(entries, fmt, { now: at }), { w: 50.8, h: 25.4 }));
  assert.equal(t.match(/^PRINT 1,1\r$/gm).length, 2);
  assert.match(t, /^SIZE 50.8 mm,25.4 mm\r$/m);
  assert.match(t, /TEXT \d+,\d+,"\d",0,\d,\d,"6' 9 1\/4\\\["\]"/);
  // Every TEXT stays inside the label: x plus text width within 406 dots.
  for (const m of t.matchAll(/TEXT (\d+),(\d+),"(\d)",0,(\d),\d,"(.*)"\r/g)) {
    const w = { 1: 8, 2: 12, 3: 16, 4: 24, 5: 32 }[m[3]] * Number(m[4]);
    assert.ok(Number(m[1]) + m[5].replace(/\\\["\]/g, '"').length * w <= 406, m[0]);
  }
});

test('ZPL labels escape control characters', () => {
  const t = text(zpl(printDoc([entries[1]], fmt, { now: at }), { w: 101.6, h: 152.4 }));
  assert.match(t, /^\^XA/);
  assert.match(t, /\^PW812/);
  assert.match(t, /\^FD96\.00 sq ft\^FS/);
  assert.equal(t.match(/\^XZ/g).length, 1);
});

test('encodes by printer type', () => {
  const doc = printDoc(entries, fmt, { now: at });
  assert.equal(encode(doc, { lang: 'escpos', width: '80' })[0], 0x1b);
  assert.match(text(encode(doc, { lang: 'zpl', labelSize: 'custom', labelW: '40', labelH: '30' })), /\^PW320/);
  assert.match(text(encode(doc, { lang: 'tspl', labelSize: '102x152', dpi: '300' })), /SIZE 101.6 mm,152.4 mm/);
});

test('page, receipt and label layouts for the print dialog', () => {
  const doc = printDoc(entries, fmt, { now: at });
  const page = printHtml(doc, { kind: 'page' });
  assert.match(page.html, /<table>/);
  assert.match(page.html, /6&#39; 9 1\/4&quot;/);
  assert.match(printHtml(doc, { kind: 'receipt', mm: 58 }).page, /size: 58mm \d+mm/);
  const labels = printHtml(doc, { kind: 'label', w: 50.8, h: 25.4 });
  assert.equal(labels.html.match(/class="p-label"/g).length, 2);
  assert.match(labels.page, /size: 50.8mm 25.4mm; margin: 0/);
});
