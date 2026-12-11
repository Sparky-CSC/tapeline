/*
 * Shared project measurements, kept in the shop's Inventory database (Supabase project
 * "theatre-inventory"). People sign in with their Inventory account; only people invited in
 * Inventory have one, and the database's own rules keep everyone else out.
 *
 * What is shared: every History entry that has a project. Entries with no project stay in
 * this browser only. Each shared entry is one row in Inventory's `records` table with
 * entity "TapelineEntry", so no database changes are needed and Inventory's Drive backup
 * includes them.
 *
 * The address and key below are public by design (they are also in Inventory's site).
 */

export const SUPABASE_URL = 'https://hbodfwlvsfykhewbdzpu.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_7PjMCD_M3FSY7dMUddpTvw_IPBPp1LU';
export const INVENTORY_URL = 'https://sparky-csc.github.io/Inventory/';
export const ENTITY = 'TapelineEntry';

const KEY = { session: 'tapeline.cloud.session', deleted: 'tapeline.cloud.deleted' };
const read = (k, fallback) => {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
};
const write = (k, v) => (v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));

/** The fields of a History entry that go to the shared database. */
export const SHARED_FIELDS = ['at', 'tool', 'inputs', 'typed', 'label', 'note', 'project', 'starred', 'device'];
export const toData = (e) => Object.fromEntries(SHARED_FIELDS.map((k) => [k, e[k]]));

export class CloudError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

function plainError(status, body) {
  const msg = String(body?.error_description || body?.msg || body?.message || body?.error || '');
  if (status === 400 && /invalid login|invalid_grant|credentials/i.test(msg)) return 'That email and password didn’t match an Inventory account.';
  if (/not confirmed/i.test(msg)) return 'That account isn’t confirmed yet. Finish setting it up in Inventory first.';
  if (status === 401 || status === 403) return 'The shop database turned this down. Your Inventory account may not be active.';
  if (status === 0) return 'Couldn’t reach the shop database. Check the internet connection.';
  return msg || `The shop database answered ${status}.`;
}

export class Cloud {
  constructor({ fetchImpl } = {}) {
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.session = read(KEY.session, null);
  }

  get signedIn() { return !!this.session?.refresh_token; }
  get email() { return this.session?.email || ''; }

  async call(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
    const h = { apikey: SUPABASE_KEY, ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (auth) h.Authorization = `Bearer ${await this.token()}`;
    let res;
    try {
      res = await this.fetch(SUPABASE_URL + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new CloudError(plainError(0), 0);
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    if (!res.ok) throw new CloudError(plainError(res.status, json), res.status);
    return json;
  }

  keep(t) {
    this.session = {
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      expires_at: Date.now() + (Number(t.expires_in) || 3600) * 1000,
      email: t.user?.email || this.session?.email || '',
    };
    write(KEY.session, this.session);
  }

  async signIn(email, password) {
    const t = await this.call('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email: String(email).trim(), password } });
    this.keep(t);
    return this.email;
  }

  async signOut() {
    const s = this.session;
    this.session = null;
    write(KEY.session, null);
    if (s?.access_token) {
      try { await this.fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${s.access_token}` } }); } catch { /* signed out here either way */ }
    }
  }

  async token() {
    const s = this.session;
    if (!s) throw new CloudError('Sign in first.', 401);
    if (s.access_token && Date.now() < s.expires_at - 60_000) return s.access_token;
    try {
      const t = await this.call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: s.refresh_token } });
      this.keep(t);
      return this.session.access_token;
    } catch (e) {
      if (e.status === 400 || e.status === 401) { this.session = null; write(KEY.session, null); throw new CloudError('You were signed out. Sign in again to share measurements.', 401); }
      throw e;
    }
  }

  /** Ids of shared entries deleted here that the database hasn't heard about yet. */
  pendingDeletes() { return read(KEY.deleted, []); }
  markDeleted(ids) { write(KEY.deleted, [...new Set([...this.pendingDeletes(), ...ids])]); }

  async pull() {
    return this.call(`/rest/v1/records?entity=eq.${ENTITY}&select=id,data,created_by,updated_date&order=created_date.desc`);
  }

  async insert(e) {
    return this.call('/rest/v1/records', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: { entity: ENTITY, id: e.id, data: toData(e), created_by: this.email || null },
    });
  }

  async update(e) {
    return this.call(`/rest/v1/records?entity=eq.${ENTITY}&id=eq.${encodeURIComponent(e.id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: { data: toData(e), updated_date: new Date().toISOString() },
    });
  }

  async remove(ids) {
    if (!ids.length) return;
    const list = ids.map((id) => `"${String(id).replace(/"/g, '')}"`).join(',');
    await this.call(`/rest/v1/records?entity=eq.${ENTITY}&id=in.(${encodeURIComponent(list)})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  }

  /**
   * Brings this browser's History and the shared database in line.
   * `history` is the store from store.js. Returns { sent, received, removed }.
   *
   * Local entries carry `shared` (true once the database has them), `dirty` (changed here,
   * not sent yet) and `by` (who took it, from the database).
   */
  async sync(history) {
    if (!this.signedIn) return { sent: 0, received: 0, removed: 0 };
    let sent = 0;

    const gone = this.pendingDeletes();
    if (gone.length) { await this.remove(gone); write(KEY.deleted, []); }

    for (const e of history.list()) {
      if (!e.project || !(e.dirty || !e.shared)) continue;
      if (!e.shared) {
        try { await this.insert(e); } catch (err) {
          if (err.status !== 409) throw err;
          await this.update(e);
        }
      } else {
        const rows = await this.update(e);
        if (Array.isArray(rows) && !rows.length) await this.insert(e);
      }
      history.update(e.id, { shared: true, dirty: false, by: e.by || this.email });
      sent += 1;
    }

    const rows = await this.pull();
    const remote = new Map((rows || []).map((r) => [r.id, r]));
    const local = history.list();
    let received = 0;
    let removed = 0;
    const next = [];
    for (const e of local) {
      const r = remote.get(e.id);
      if (r) {
        remote.delete(e.id);
        next.push(e.dirty ? e : { ...e, ...r.data, id: e.id, shared: true, dirty: false, by: r.created_by || e.by || '' });
      } else if (e.shared && !e.dirty) {
        removed += 1; // someone deleted it from the project
      } else {
        next.push(e);
      }
    }
    for (const r of remote.values()) {
      next.push({ label: '', note: '', project: '', starred: false, device: '', typed: [], ...r.data, id: r.id, shared: true, dirty: false, by: r.created_by || '' });
      received += 1;
    }
    next.sort((a, b) => (b.at || 0) - (a.at || 0));
    history.saveAll(next);
    return { sent, received, removed };
  }
}
