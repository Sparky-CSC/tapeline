import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
if (!globalThis.crypto?.randomUUID) globalThis.crypto = (await import('node:crypto')).webcrypto;

const { Cloud, SHEET_ID, HEADER, TAB } = await import('../js/cloud.js');
const { history } = await import('../js/store.js');

/** A tiny stand-in for Google: sign-in, who-am-I, and the sheet's Measurements tab. */
function fakeGoogle({ email = 'sam@shop.test', shared = true } = {}) {
  const sheet = [HEADER.slice()];
  const calls = [];
  let tokens = 0;
  const res = (status, body) => ({ ok: status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)), json: async () => body });
  const tokenImpl = async ({ prompt }) => { calls.push(`token ${prompt}`); tokens += 1; return { access_token: `t${tokens}`, expires_in: 3600 }; };
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.pathname === '/oauth2/v3/userinfo') return res(200, { email });
    assert.equal(u.origin, 'https://sheets.googleapis.com');
    assert.ok(u.pathname.startsWith(`/v4/spreadsheets/${SHEET_ID}`));
    assert.match(opts.headers.Authorization, /^Bearer t\d+$/);
    if (!shared) return res(403, { error: { message: 'The caller does not have permission' } });
    const path = decodeURIComponent(u.pathname.slice(`/v4/spreadsheets/${SHEET_ID}`.length));
    const method = opts.method || 'GET';
    calls.push(`${method} ${path}`);
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (method === 'GET' && path === '') return res(200, { sheets: [{ properties: { sheetId: 0, title: 'Sheet1' } }, { properties: { sheetId: 77, title: TAB } }] });
    if (method === 'GET' && path.startsWith('/values/')) return res(200, { values: sheet.filter((r) => r.length) });
    if (method === 'PUT' && path === `/values/${TAB}!A1:I1`) { sheet[0] = body.values[0]; return res(200, {}); }
    if (method === 'POST' && path === `/values/${TAB}!A:I:append`) { sheet.push(...body.values); return res(200, {}); }
    if (method === 'POST' && path === '/values:batchUpdate') {
      for (const d of body.data) { const row = Number(d.range.match(/A(\d+):/)[1]); sheet[row - 1] = d.values[0]; }
      return res(200, {});
    }
    if (method === 'POST' && path === ':batchUpdate') {
      for (const r of body.requests) { assert.equal(r.deleteDimension.range.sheetId, 77); sheet.splice(r.deleteDimension.range.startIndex, 1); }
      return res(200, {});
    }
    throw new Error(`unexpected ${method} ${path}`);
  };
  const row = (id, data, by) => [id, data.project || '', '', data.tool || '', data.label || '', '', by, '', JSON.stringify(data)];
  return { sheet, calls, fetchImpl, tokenImpl, row };
}

test('signing in remembers the Google account, and a sheet it can’t open gives a plain message', async () => {
  mem.clear();
  const g = fakeGoogle({ email: 'pat@shop.test', shared: false });
  const c = new Cloud({ fetchImpl: g.fetchImpl, tokenImpl: g.tokenImpl });
  assert.equal(await c.signIn(), 'pat@shop.test');
  assert.equal(c.signedIn, true);
  assert.deepEqual(g.calls, ['token select_account']);
  history.add({ tool: 'DISTANCE', inputs: [1000], project: 'Cabaret' });
  await assert.rejects(c.sync(history), /pat@shop\.test can.t open the shared measurements sheet/);
});

test('only entries with a project are shared, and they come back with who took them', async () => {
  mem.clear();
  const g = fakeGoogle();
  const c = new Cloud({ fetchImpl: g.fetchImpl, tokenImpl: g.tokenImpl });
  await c.signIn();
  const a = history.add({ tool: 'DISTANCE', inputs: [1000], project: 'Cabaret', label: 'Flat 3' });
  history.add({ tool: 'DISTANCE', inputs: [2000], project: '' });
  const r = await c.sync(history);
  assert.equal(r.sent, 1);
  assert.equal(g.sheet.length, 2);
  const [id, project, taken, tool, label, , by, , data] = g.sheet[1];
  assert.equal(id, a.id); assert.equal(project, 'Cabaret'); assert.equal(tool, 'DISTANCE'); assert.equal(label, 'Flat 3'); assert.equal(by, 'sam@shop.test');
  assert.match(taken, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.deepEqual(JSON.parse(data).inputs, [1000]);
  const mine = history.list().find((e) => e.id === a.id);
  assert.equal(mine.shared, true);
  assert.equal(mine.by, 'sam@shop.test');
  assert.equal(history.list().length, 2);
  await c.sync(history);
  assert.equal(g.sheet.length, 2, 'a second sync adds nothing');
});

test('a second device gets the project readings, sends edits and deletes, and sees others’ deletes', async () => {
  mem.clear();
  const g = fakeGoogle({ email: 'lee@shop.test' });
  g.sheet.push(g.row('r1', { at: 2, tool: 'AREA', inputs: [1, 2], project: 'Cabaret', label: 'Stage floor' }, 'sam@shop.test'));
  g.sheet.push(g.row('r2', { at: 1, tool: 'DISTANCE', inputs: [500], project: 'Cabaret' }, 'sam@shop.test'));
  g.sheet.push(['', 'typed by hand']);
  g.sheet.push(g.row('r3', { at: 3, tool: 'DISTANCE', inputs: [700], project: 'Cabaret' }, 'sam@shop.test'));
  const c = new Cloud({ fetchImpl: g.fetchImpl, tokenImpl: g.tokenImpl });
  await c.signIn();
  const r = await c.sync(history);
  assert.equal(r.received, 3);
  const got = history.list();
  assert.deepEqual(got.map((e) => e.id), ['r3', 'r1', 'r2']);
  assert.equal(got[1].label, 'Stage floor');
  assert.equal(got[1].by, 'sam@shop.test');

  history.update('r1', { label: 'Stage floor, downstage', dirty: true });
  history.remove('r2'); c.markDeleted(['r2']);
  await c.sync(history);
  assert.equal(JSON.parse(g.sheet.find((x) => x[0] === 'r1')[8]).label, 'Stage floor, downstage');
  assert.equal(g.sheet.find((x) => x[0] === 'r1')[6], 'sam@shop.test', 'an edit keeps who took it');
  assert.ok(!g.sheet.some((x) => x[0] === 'r2'), 'the deleted row is gone');
  assert.ok(g.sheet.some((x) => x[1] === 'typed by hand'), 'rows typed by hand are left alone');
  assert.deepEqual(c.pendingDeletes(), []);

  g.sheet.splice(g.sheet.findIndex((x) => x[0] === 'r3'), 1);
  const r2 = await c.sync(history);
  assert.equal(r2.removed, 1);
  assert.deepEqual(history.list().map((e) => e.id), ['r1']);
});

test('readings taken while signed out go out after sign-in, and an expired permission waits for a tap', async () => {
  mem.clear();
  const g = fakeGoogle();
  const c = new Cloud({ fetchImpl: g.fetchImpl, tokenImpl: g.tokenImpl });
  const a = history.add({ tool: 'DISTANCE', inputs: [1234], project: 'Servant' });
  assert.deepEqual(await c.sync(history), { sent: 0, received: 0, removed: 0 });
  await c.signIn();
  await c.sync(history);
  assert.ok(g.sheet.some((x) => x[0] === a.id));

  const s = JSON.parse(mem.get('tapeline.cloud.google'));
  s.expires_at = Date.now() - 1000;
  mem.set('tapeline.cloud.google', JSON.stringify(s));
  const later = new Cloud({ fetchImpl: g.fetchImpl, tokenImpl: g.tokenImpl });
  assert.equal(later.signedIn, true);
  assert.equal(later.needsReconnect, true);
  await assert.rejects(later.sync(history), /needs renewing\. Tap Sync now/);
  g.calls.length = 0;
  await later.sync(history, { interactive: true });
  assert.equal(g.calls[0], 'token ', 'a tap renews quietly with the same account');
  assert.equal(later.needsReconnect, false);

  await later.signOut();
  assert.equal(later.signedIn, false);
  assert.equal(mem.has('tapeline.cloud.google'), false);
});
