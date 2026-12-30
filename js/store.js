/* Everything is kept in this browser's localStorage. Nothing is sent anywhere. */

const KEY = { settings: 'tapeline.settings', pairings: 'tapeline.pairings', history: 'tapeline.history', recent: 'tapeline.recent', plans: 'tapeline.plans' };

const read = (k, fallback) => {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
};
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const DEFAULT_SETTINGS = {
  unit: 'FT_IN', decimals: 3, fraction: 16, showSecondUnit: true, autoSave: true,
  speak: false, vibrate: true, keepScreenOn: true, syncDeviceUnit: true, currentProject: '',
};

export const settings = {
  get() { return { ...DEFAULT_SETTINGS, ...read(KEY.settings, {}) }; },
  set(patch) { const s = { ...this.get(), ...patch }; write(KEY.settings, s); return s; },
};

/** Pairings: { token (24 hex), name (advertised), label (your name for it), ids: [Web Bluetooth device ids] }. */
export const pairings = {
  list() { return read(KEY.pairings, []); },
  saveAll(list) { write(KEY.pairings, list); },
  save(p) {
    const list = this.list();
    const token = p.token.toLowerCase();
    const old = list.find((x) => x.token === token);
    if (old) {
      if (p.name) old.name = p.name;
      if (p.label) old.label = p.label;
      this.saveAll(list);
      return old;
    }
    const fresh = { token, name: p.name || '', label: p.label || '', ids: [] };
    // A new pairing for the same measure replaces the old one, since the measure keeps only the latest.
    const kept = p.name ? list.filter((x) => x.name !== p.name || !x.name) : list;
    kept.push(fresh);
    this.saveAll(kept);
    return fresh;
  },
  rename(token, label) {
    const list = this.list();
    const p = list.find((x) => x.token === token);
    if (p) { p.label = label.trim(); this.saveAll(list); }
  },
  forget(token) { this.saveAll(this.list().filter((x) => x.token !== token)); },
  /** Records which Web Bluetooth device a pairing worked with, so next time it is tried first. */
  remember(p, device) {
    const list = this.list();
    for (const x of list) x.ids = (x.ids || []).filter((id) => id !== device.id || x.token === p.token);
    const mine = list.find((x) => x.token === p.token);
    if (mine) {
      if (!mine.ids.includes(device.id)) mine.ids.push(device.id);
      if (!mine.name && device.name) mine.name = device.name;
    }
    this.saveAll(list);
  },
  /** Pairings worth trying for this device, best guess first. */
  match(device) {
    const list = this.list();
    const byId = list.filter((x) => (x.ids || []).includes(device.id));
    if (byId.length) return byId;
    const byName = list.filter((x) => x.name && device.name && x.name.toLowerCase() === device.name.toLowerCase());
    if (byName.length) return byName;
    const unnamed = list.filter((x) => !(x.ids || []).length);
    return unnamed.length ? unnamed : list;
  },
  displayName(p) { return p.label || p.name || 'Measure'; },
};

/**
 * History entries: { id, at (ms), tool, inputs [mm], typed [bool], label, note, project, starred, device }.
 * Kept newest first.
 */
export const history = {
  list() { return read(KEY.history, []); },
  saveAll(list) { write(KEY.history, list); },
  add(e) {
    const entry = { id: crypto.randomUUID(), at: Date.now(), label: '', note: '', project: '', starred: false, device: '', typed: [], ...e };
    const list = this.list();
    list.unshift(entry);
    this.saveAll(list);
    return entry;
  },
  update(id, patch) {
    const list = this.list();
    const e = list.find((x) => x.id === id);
    if (e) { Object.assign(e, patch); this.saveAll(list); }
    return e;
  },
  remove(ids) {
    const set = new Set(ids);
    this.saveAll(this.list().filter((x) => !set.has(x.id)));
  },
  projects() {
    return [...new Set(this.list().map((x) => x.project).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  },
};

/** The Measure tab's recent readings (not the same as History), newest first, at most 50. */
export const recent = {
  list() { return read(KEY.recent, []); },
  add(r) {
    const list = [r, ...this.list()].slice(0, 50);
    write(KEY.recent, list);
    return list;
  },
  clear() { write(KEY.recent, []); },
};

/** Asks the browser not to clear this site's data when space runs low. */
export async function askToKeepData() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* optional */ }
}

/** Room plans (see plan.js), newest first. Small enough for localStorage, unlike photos. */
export const plans = {
  list() { return read(KEY.plans, []).sort((a, b) => b.updated - a.updated); },
  get(id) { return this.list().find((p) => p.id === id) || null; },
  put(plan) { write(KEY.plans, [plan, ...this.list().filter((p) => p.id !== plan.id)]); },
  remove(id) { write(KEY.plans, this.list().filter((p) => p.id !== id)); },
};
