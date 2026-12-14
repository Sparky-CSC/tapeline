import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import GUIDE from '../js/guide-data.js';
import { guideDocument, md } from '../js/shop-guide.js';

test('every guide section has a tab, a title and steps', () => {
  assert.ok(GUIDE.sections.length >= 3);
  const keys = new Set();
  for (const s of GUIDE.sections) {
    assert.ok(s.key && s.tab && s.title, s.key);
    assert.ok(!keys.has(s.key), `duplicate ${s.key}`); keys.add(s.key);
    assert.ok(s.steps.length > 0, s.key);
    for (const step of s.steps) assert.equal(step.length, 2, `${s.key}: ${step[0]}`);
  }
});

test('guide text is escaped, with only bold and code allowed', () => {
  assert.equal(md('<b>x</b> **y** `z`'), '&lt;b&gt;x&lt;/b&gt; <b>y</b> <code>z</code>');
  assert.ok(!/\*\*/.test(guideDocument(GUIDE).replace(/<style[\s\S]*?<\/style>/, '')), 'unmatched ** in the guide');
});

test('the guide PDF is present and matches the guide text (else run node tools/guide-pdf.mjs)', () => {
  assert.ok(existsSync(new URL('../Tapeline-Guide.pdf', import.meta.url)));
  execFileSync(process.execPath, [new URL('../tools/guide-pdf.mjs', import.meta.url).pathname, '--check'], { stdio: 'pipe' });
});
