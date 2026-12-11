/*
 * Shared project measurements, kept in a Google Sheet ("Tapeline shared measurements").
 * People sign in with Google, the same way as the shop's To-Do List, and anyone the sheet is
 * shared with (as an editor) can read and add measurements. Nobody else can.
 *
 * What is shared: every History entry that has a project. Entries with no project stay in
 * this browser only. Each shared entry is one row on the sheet's "Measurements" tab. The
 * first columns are there for people reading the sheet; the last column holds the entry
 * itself, and that is the one the app reads back.
 *
 * The client id below is public by design and is the same one the To-Do List uses, so people
 * who already allowed the To-Do List aren't asked again. Signing out here never revokes that
 * permission, because that would sign them out of the To-Do List too.
 */

export const CLIENT_ID = '429266563329-677t97fuhed0v47p5odrfog71qhcqdh6.apps.googleusercontent.com';
export const SHEET_ID = '11wsTZwBsp6asvW8G_-c8gVqp_KqeP9WwiFbT1fdmG88';
export const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`;
export const TAB = 'Measurements';
export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'openid',
].join(' ');
export const HEADER = ['ID', 'Project', 'Taken', 'Tool', 'Label', 'Note', 'Taken by', 'Updated', 'Data (used by the app)'];
const API = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}`;

const KEY = { session: 'tapeline.cloud.google', deleted: 'tapeline.cloud.deleted' };
const read = (k, fallback) => {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
};
const write = (k, v) => (v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));

/** The fields of a History entry that go to the sheet. */
export const SHARED_FIELDS = ['at', 'tool', 'inputs', 'typed', 'label', 'note', 'project', 'starred', 'device'];
export const toData = (e) => Object.fromEntries(SHARED_FIELDS.map((k) => [k, e[k]]));

const pad = (n) => String(n).padStart(2, '0');
const stamp = (t) => { const d = new Date(t); return Number.isNaN(+d) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const toRow = (e, by) => [e.id, e.project || '', stamp(e.at), e.tool || '', e.label || '', e.note || '', by || '', stamp(Date.now()), JSON.stringify(toData(e))];

export class CloudError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

/** Opens Google's sign-in window. Must start from a tap, or the browser blocks the window. */
function googleToken({ prompt, hint }) {
  return new Promise((resolve, reject) => {
    const oauth = globalThis.google?.accounts?.oauth2;
    if (!oauth) { reject(new CloudError('Google sign-in is still loading. Wait a moment and try again.')); return; }
    const client = oauth.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      login_hint: hint || undefined,
      callback: (r) => (r.error ? reject(new CloudError(r.error === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in didn’t finish.')) : resolve(r)),
      error_callback: (e) => reject(new CloudError(
        e?.type === 'popup_closed' ? 'The Google sign-in window was closed before it finished.'
          : e?.type === 'popup_failed_to_open' ? 'The browser blocked the Google sign-in window. Allow pop-ups for this site, then try again.'
            : 'Google sign-in didn’t finish.',
      )),
    });
    client.requestAccessToken({ prompt });
  });
}

/** Loads Google's sign-in script ahead of time, so a tap can open the window straight away. */
export function loadGoogle(doc = globalThis.document) {
  if (globalThis.google?.accounts?.oauth2 || !doc) return Promise.resolve();
  if (loadGoogle.p) return loadGoogle.p;
  loadGoogle.p = new Promise((resolve, reject) => {
    const s = doc.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loadGoogle.p = null; reject(new CloudError('Couldn’t load Google sign-in. Check the internet connection.')); };
    doc.head.appendChild(s);
  });
  return loadGoogle.p;
}

export class Cloud {
  constructor({ fetchImpl, tokenImpl } = {}) {
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.getToken = tokenImpl || googleToken;
    this.session = read(KEY.session, null);
    this.tabId = null;
  }

  /** Signed in means we know who you are. The Google permission itself lasts about an hour. */
  get signedIn() { return !!this.session?.email; }
  get email() { return this.session?.email || ''; }
  get needsReconnect() { return this.signedIn && !this.hasToken(); }
  hasToken() { return !!this.session?.access_token && Date.now() < this.session.expires_at - 60_000; }

  keep(t, email) {
    this.session = {
      access_token: t.access_token,
      expires_at: Date.now() + (Number(t.expires_in) || 3600) * 1000,
      email: email || this.session?.email || '',
    };
    write(KEY.session, this.session);
  }

  async signIn() {
    const t = await this.getToken({ prompt: 'select_account', hint: this.session?.email });
    let email = '';
    try {
      const res = await this.fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${t.access_token}` } });
      if (res.ok) email = (await res.json()).email || '';
    } catch { /* handled below */ }
    if (!email) throw new CloudError('Google didn’t say which account signed in. Try again.');
    this.keep(t, email);
    return email;
  }

  async signOut() {
    this.session = null;
    this.tabId = null;
    write(KEY.session, null);
  }

  /** A Google permission for the sheet. `interactive` (from a tap) may open Google's window to renew it. */
  async token(interactive = false) {
    if (!this.signedIn) throw new CloudError('Sign in first.', 401);
    if (this.hasToken()) return this.session.access_token;
    if (!interactive) throw new CloudError('Your Google sign-in needs renewing. Tap Sync now.', 401);
    const t = await this.getToken({ prompt: '', hint: this.email });
    this.keep(t);
    return this.session.access_token;
  }

  async call(path, { method = 'GET', body, interactive = false } = {}) {
    const headers = { Authorization: `Bearer ${await this.token(interactive)}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await this.fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new CloudError('Couldn’t reach Google. Check the internet connection.', 0);
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    if (res.ok) return json;
    if (res.status === 401) {
      if (this.session) { this.session.access_token = ''; write(KEY.session, this.session); }
      throw new CloudError('Your Google sign-in needs renewing. Tap Sync now.', 401);
    }
    if (res.status === 403) throw new CloudError(`${this.email || 'This Google account'} can’t open the shared measurements sheet. Ask the shop’s technical director to share it with that account.`, 403);
    if (res.status === 404) throw new CloudError('The shared measurements sheet couldn’t be found.', 404);
    if (res.status === 429) throw new CloudError('Google is busy right now. Try again in a minute.', 429);
    throw new CloudError(json?.error?.message || `Google answered ${res.status}.`, res.status);
  }

  /** Ids of shared entries deleted here that the sheet hasn't heard about yet. */
  pendingDeletes() { return read(KEY.deleted, []); }
  markDeleted(ids) { write(KEY.deleted, [...new Set([...this.pendingDeletes(), ...ids])]); }

  /** Every measurement row on the sheet, with its row number. Puts the header back if the tab is empty. */
  async pull(interactive) {
    const r = await this.call(`/values/${encodeURIComponent(`${TAB}!A1:I`)}?valueRenderOption=UNFORMATTED_VALUE`, { interactive });
    const values = r?.values || [];
    if (!values.length) {
      await this.call(`/values/${encodeURIComponent(`${TAB}!A1:I1`)}?valueInputOption=RAW`, { method: 'PUT', body: { values: [HEADER] } });
    }
    const rows = [];
    values.forEach((v, i) => {
      if (i === 0 && v[0] === HEADER[0]) return;
      const id = String(v[0] ?? '').trim();
      if (!id) return;
      let data = null;
      try { data = JSON.parse(v[8]); } catch { /* a row someone typed by hand: skip it */ }
      if (!data || typeof data !== 'object') return;
      rows.push({ id, row: i + 1, data, by: String(v[6] ?? '') });
    });
    return rows;
  }

  async tab() {
    if (this.tabId != null) return this.tabId;
    const r = await this.call('?fields=sheets.properties(sheetId,title)');
    const t = (r?.sheets || []).find((s) => s.properties?.title === TAB);
    if (!t) throw new CloudError(`The shared sheet has no “${TAB}” tab.`, 404);
    this.tabId = t.properties.sheetId;
    return this.tabId;
  }

  async removeRows(rowNumbers) {
    if (!rowNumbers.length) return;
    const sheetId = await this.tab();
    const requests = [...new Set(rowNumbers)].sort((a, b) => b - a)
      .map((r) => ({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: r - 1, endIndex: r } } }));
    await this.call(':batchUpdate', { method: 'POST', body: { requests } });
  }

  /**
   * Brings this browser's History and the sheet in line.
   * `history` is the store from store.js. Returns { sent, received, removed }.
   * `interactive` is true when this runs from a tap, so Google's window may open.
   *
   * Local entries carry `shared` (true once the sheet has them), `dirty` (changed here,
   * not sent yet) and `by` (who took it).
   */
  async sync(history, { interactive = false } = {}) {
    if (!this.signedIn) return { sent: 0, received: 0, removed: 0 };
    let rows = await this.pull(interactive);

    const gone = new Set(this.pendingDeletes());
    if (gone.size) {
      const hit = rows.filter((r) => gone.has(r.id)).map((r) => r.row);
      if (hit.length) { await this.removeRows(hit); rows = await this.pull(); }
      write(KEY.deleted, []);
    }

    const at = new Map(rows.map((r) => [r.id, r]));
    const outgoing = history.list().filter((e) => e.project && (e.dirty || !e.shared));
    const updates = [];
    const appends = [];
    for (const e of outgoing) {
      const by = e.by || this.email;
      const r = at.get(e.id);
      if (r) updates.push({ range: `${TAB}!A${r.row}:I${r.row}`, values: [toRow(e, r.by || by)] });
      else appends.push(toRow(e, by));
    }
    if (updates.length) await this.call('/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'RAW', data: updates } });
    if (appends.length) {
      await this.call(`/values/${encodeURIComponent(`${TAB}!A:I`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: { values: appends } });
    }
    for (const e of outgoing) history.update(e.id, { shared: true, dirty: false, by: at.get(e.id)?.by || e.by || this.email });

    rows = await this.pull();
    const remote = new Map();
    for (const r of rows) if (!remote.has(r.id)) remote.set(r.id, r);
    const local = history.list();
    let received = 0;
    let removed = 0;
    const next = [];
    for (const e of local) {
      const r = remote.get(e.id);
      if (r) {
        remote.delete(e.id);
        next.push(e.dirty ? e : { ...e, ...r.data, id: e.id, shared: true, dirty: false, by: r.by || e.by || '' });
      } else if (e.shared && !e.dirty) {
        removed += 1; // someone deleted it from the project
      } else {
        next.push(e);
      }
    }
    for (const r of remote.values()) {
      next.push({ label: '', note: '', project: '', starred: false, device: '', typed: [], ...r.data, id: r.id, shared: true, dirty: false, by: r.by || '' });
      received += 1;
    }
    next.sort((a, b) => (b.at || 0) - (a.at || 0));
    history.saveAll(next);
    return { sent: outgoing.length, received, removed };
  }
}
