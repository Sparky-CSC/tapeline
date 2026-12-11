import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
if (!globalThis.crypto?.randomUUID) globalThis.crypto = (await import('node:crypto')).webcrypto;

const { Cloud, ENTITY, SUPABASE_URL } = await import('../js/cloud.js');
const { history } = await import('../js/store.js');

/** A tiny stand-in for the shop database: the records table, plus sign-in. */
function fakeDb() {
  const rows = new Map();
  const calls = [];
  const res = (status, body) => ({ ok: status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    assert.equal(u.origin, SUPABASE_URL);
    calls.push(`${opts.method || 'GET'} ${u.pathname}`);
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (u.pathname === '/auth/v1/token') {
      if (body.password === 'wrong') return res(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
      return res(200, { access_token: 'a1', refresh_token: 'r1', expires_in: 3600, user: { email: body.email || 'sam@shop.test' } });
    }
    if (u.pathname === '/auth/v1/logout') return res(204);
    assert.equal(opts.headers.Authorization, 'Bearer a1');
    if (opts.method === 'POST') assert.equal(body.entity, ENTITY); else assert.equal(u.searchParams.get('entity'), `eq.${ENTITY}`);
    if (opts.method === 'POST') {
      if (rows.has(body.id)) return res(409, { message: 'duplicate key' });
      rows.set(body.id, { id: body.id, data: body.data, created_by: body.created_by, updated_date: 'x' });
      return res(201);
    }
    if (opts.method === 'PATCH') {
      const id = u.searchParams.get('id').slice(3);
      const r = rows.get(id);
      if (!r) return res(200, []);
      r.data = body.data;
      return res(200, [r]);
    }
    if (opts.method === 'DELETE') {
      const ids = u.searchParams.get('id').slice(4, -1).split(',').map((x) => x.replace(/"/g, ''));
      for (const id of ids) rows.delete(id);
      return res(204);
    }
    return res(200, [...rows.values()]);
  };
  return { rows, calls, fetchImpl };
}

test('a wrong password gives a plain message and stays signed out', async () => {
  mem.clear();
  const db = fakeDb();
  const c = new Cloud({ fetchImpl: db.fetchImpl });
  await assert.rejects(c.signIn('sam@shop.test', 'wrong'), /didn.t match an Inventory account/);
  assert.equal(c.signedIn, false);
});

test('only entries with a project are shared, and they come back with who took them', async () => {
  mem.clear();
  const db = fakeDb();
  const c = new Cloud({ fetchImpl: db.fetchImpl });
  await c.signIn('sam@shop.test', 'pw');
  const a = history.add({ tool: 'DISTANCE', inputs: [1000], project: 'Cabaret' });
  history.add({ tool: 'DISTANCE', inputs: [2000], project: '' });
  const r = await c.sync(history);
  assert.equal(r.sent, 1);
  assert.equal(db.rows.size, 1);
  assert.equal(db.rows.get(a.id).data.project, 'Cabaret');
  assert.equal(db.rows.get(a.id).created_by, 'sam@shop.test');
  const mine = history.list().find((e) => e.id === a.id);
  assert.equal(mine.shared, true);
  assert.equal(mine.by, 'sam@shop.test');
  assert.equal(history.list().length, 2);
});

test('a second device gets the project readings and sees deletes', async () => {
  mem.clear();
  const db = fakeDb();
  db.rows.set('r1', { id: 'r1', data: { at: 2, tool: 'AREA', inputs: [1, 2], project: 'Cabaret', label: 'Stage floor' }, created_by: 'sam@shop.test' });
  db.rows.set('r2', { id: 'r2', data: { at: 1, tool: 'DISTANCE', inputs: [500], project: 'Cabaret' }, created_by: 'lee@shop.test' });
  const c = new Cloud({ fetchImpl: db.fetchImpl });
  await c.signIn('pat@shop.test', 'pw');
  let r = await c.sync(history);
  assert.equal(r.received, 2);
  assert.deepEqual(history.list().map((e) => e.id), ['r1', 'r2']);
  assert.equal(history.list()[0].by, 'sam@shop.test');

  db.rows.delete('r2'); // someone else deleted it
  r = await c.sync(history);
  assert.equal(r.removed, 1);
  assert.deepEqual(history.list().map((e) => e.id), ['r1']);

  // An edit here is sent; a delete here is sent.
  history.update('r1', { label: 'Deck', dirty: true });
  await c.sync(history);
  assert.equal(db.rows.get('r1').data.label, 'Deck');
  c.markDeleted(['r1']); history.remove(['r1']);
  await c.sync(history);
  assert.equal(db.rows.size, 0);
  assert.equal(history.list().length, 0);
});

test('readings taken while signed out go out after signing in', async () => {
  mem.clear();
  const db = fakeDb();
  const c = new Cloud({ fetchImpl: db.fetchImpl });
  history.add({ tool: 'DISTANCE', inputs: [1234], project: 'Servant' });
  assert.deepEqual(await c.sync(history), { sent: 0, received: 0, removed: 0 });
  await c.signIn('pat@shop.test', 'pw');
  const r = await c.sync(history);
  assert.equal(r.sent, 1);
  assert.equal(db.rows.size, 1);
  await c.signOut();
  assert.equal(c.signedIn, false);
});
