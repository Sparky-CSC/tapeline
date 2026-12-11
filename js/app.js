import { Laser, PacketLog, bluetoothAvailable, chooseMeasure, rememberedMeasures } from './laser.js';
import { parsePairing, pairingLink, unhex } from './proto.js';
import { UNITS, formatLength, otherSystem, parseLength, spoken } from './units.js';
import { TOOLS, toolById, isOpen, results, shotGuide, diagramSvg } from './tools.js';
import { settings, pairings, history, recent, askToKeepData } from './store.js';
import { csv, fileName, headline, details, valueText } from './export.js';
import { Cloud, SHEET_URL, loadGoogle } from './cloud.js';

const VERSION = '1.2.0';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = () => { const s = settings.get(); return { unit: s.unit, decimals: s.decimals, fraction: s.fraction }; };
const isImperial = (unit) => UNITS.find((u) => u.id === unit)?.imperial ?? true;

const log = new PacketLog();
const laser = new Laser(pairings, log);
const cloud = new Cloud();
let tab = 'measure';
let deviceName = '';
let wakeLock = null;

// ---------- small helpers ----------

let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/** A small dialog. fields: [{id, label, value, type, placeholder}]. Resolves to the field values, or null on Cancel. */
function ask({ title, text = '', fields = [], ok = 'OK', cancel = 'Cancel', danger = false }) {
  const dlg = $('dlg');
  $('dlg-title').textContent = title;
  $('dlg-body').innerHTML = (text ? `<p>${text}</p>` : '') + fields.map((f) => f.type === 'textarea'
    ? `<label>${esc(f.label)}<textarea id="f-${f.id}" rows="3" placeholder="${esc(f.placeholder || '')}" style="font:inherit;padding:8px;border-radius:8px;border:2px solid var(--steel-2)">${esc(f.value || '')}</textarea></label>`
    : `<label>${esc(f.label)}<input id="f-${f.id}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}" autocomplete="off"${f.list ? ` list="${f.list}"` : ''}></label>`).join('');
  $('dlg-ok').textContent = ok;
  $('dlg-ok').className = danger ? 'btn danger' : 'btn go';
  $('dlg-cancel').textContent = cancel;
  $('dlg-cancel').hidden = !cancel;
  return new Promise((resolve) => {
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return resolve(null);
      const out = {};
      for (const f of fields) out[f.id] = $(`f-${f.id}`).value;
      resolve(out);
    };
    dlg.returnValue = '';
    dlg.showModal();
    const first = fields.length ? $(`f-${fields[0].id}`) : $('dlg-ok');
    first?.focus();
  });
}

function download(name, text, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

const when = (ms) => {
  const d = new Date(ms), now = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return time;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })} ${time}`;
};

// ---------- tabs ----------

function showTab(name) {
  tab = name;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const t of ['measure', 'tools', 'history', 'settings']) $(`tab-${t}`).hidden = t !== name;
  if (name === 'history') renderHistory();
  if (name === 'settings') { renderSettings(); renderCloud(); }
  if (name === 'history') syncSoon(200);
  if (name === 'tools') renderTool();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ---------- connection ----------

const STATE_TEXT = {
  idle: 'Connect', connecting: 'Connecting…', reconnecting: 'Reconnecting…', pairing: 'Pairing…',
  connected: 'Connected', 'needs-pairing': 'Connect', rejected: 'Connect',
};

laser.addEventListener('state', async (e) => {
  const { state, detail } = e.detail;
  const pill = $('conn');
  pill.textContent = state === 'connected' ? (deviceName || 'Connected') : STATE_TEXT[state] || 'Connect';
  pill.dataset.state = state;
  let line = '';
  if (state === 'connected') line = 'Press the button on the measure to take a reading.';
  if (state === 'connecting') line = 'Turn the measure on if it is off.';
  if (state === 'reconnecting') line = 'Lost the measure. Trying again while this page is open. It may have turned itself off.';
  if (state === 'pairing') line = 'Pairing takes a few seconds.';
  $('conn-detail').textContent = line;
  keepAwake(state === 'connected');
  renderDeviceSettings();
  if (state === 'needs-pairing') offerPairing(laser.device, false);
  if (state === 'rejected') offerPairing(laser.device, true, detail);
});

laser.addEventListener('info', (e) => {
  deviceName = e.detail.name;
  $('conn').textContent = deviceName;
  if (e.detail.firmware) log.info(`Firmware ${e.detail.firmware}`);
  syncDeviceUnit();
});

laser.addEventListener('settings', () => renderDeviceSettings());

$('conn').addEventListener('click', async () => {
  if (!bluetoothAvailable()) { toast("This browser can't use Bluetooth. Use Chrome on Android, Windows, Mac or a Chromebook."); return; }
  if (laser.state === 'idle' || laser.state === 'needs-pairing' || laser.state === 'rejected') return pickAndConnect(false);
  const yes = await ask({ title: 'Disconnect the measure?', text: 'You can connect again any time.', ok: 'Disconnect' });
  if (yes) { await laser.disconnect(); deviceName = ''; }
});

async function pickAndConnect(showAll) {
  let device;
  try { device = await chooseMeasure(showAll); } catch (e) {
    if (e.name !== 'NotFoundError') toast(`Couldn't open the Bluetooth chooser: ${e.message}`);
    return;
  }
  log.info(`Chose ${device.name || 'a device'}`);
  laser.connect(device);
}

async function offerPairing(device, rejected, detail = '') {
  const name = device?.name || 'this measure';
  const text = rejected
    ? `${esc(name)} didn't accept the saved pairing.${detail ? ' ' + esc(detail) : ''} It was probably paired again with the Tapeline app or Mi Home since then. Copy the pairing from the Tapeline app again, or pair it here.`
    : `${esc(name)} isn't paired with this browser yet. If you use it with the Tapeline app, copy the pairing from there so both keep working. Or pair it here, which signs the Tapeline app out of it.`;
  const r = await ask({ title: rejected ? 'Pairing not accepted' : 'Pair this measure', text, ok: 'Add a pairing code', cancel: 'Pair here instead' });
  if (r) return pastePairing();
  if ($('dlg').returnValue === 'cancel' && device) return pairHere(device);
}

async function pairHere(device) {
  const sure = await ask({
    title: 'Pair here?',
    text: 'A measure remembers one app at a time, so pairing here signs the Tapeline app and Mi Home out of it. Keep the measure on and close by.',
    ok: 'Pair', danger: false,
  });
  if (!sure) return;
  try {
    await laser.pair(device);
    toast('Paired. You can name it in Settings.');
  } catch (e) {
    toast(`Pairing didn't work: ${e.message}. The Bluetooth log in Settings shows each step.`, 6000);
  }
}

async function pastePairing(prefill = '') {
  const r = await ask({
    title: 'Add a pairing code',
    text: 'In the Tapeline app, open Settings, Your measures, and tap Copy for web app. Paste the link here.',
    fields: [{ id: 'code', label: 'Pairing link or code', value: prefill, type: 'textarea', placeholder: 'https://sparky-csc.github.io/tapeline/#pair=…' }],
    ok: 'Add',
  });
  if (!r) return;
  const p = parsePairing(r.code);
  if (!p) { toast("That isn't a pairing link or code. It should contain pair= and 24 letters and numbers."); return; }
  addPairing(p);
}

function addPairing(p) {
  const saved = pairings.save(p);
  toast(`Added ${pairings.displayName(saved)}. Tap Connect and pick it.`, 4500);
  renderSettings();
}

/** A pairing link opened from the Tapeline app: offer to add it, and take the secret out of the address bar. */
function checkPairingLink() {
  if (!location.hash.includes('pair=')) return;
  const p = parsePairing(location.hash);
  window.history.replaceState(null, '', location.pathname + location.search);
  if (!p) { toast("That pairing link didn't look right. Copy it from the Tapeline app again."); return; }
  const known = pairings.list().find((x) => x.token === p.token);
  const box = $('pair-offer');
  const label = esc(p.label || p.name || 'a measure');
  box.innerHTML = known
    ? `<p>This browser already has the pairing for <strong>${label}</strong>.</p><div class="row"><button class="btn small" id="po-close" type="button">OK</button></div>`
    : `<p>Add the pairing for <strong>${label}</strong> from the Tapeline app?</p><div class="row wrap"><button class="btn go" id="po-add" type="button">Add it</button><button class="btn" id="po-close" type="button">Not now</button></div>`;
  box.hidden = false;
  $('po-close').onclick = () => { box.hidden = true; };
  if ($('po-add')) $('po-add').onclick = () => { addPairing(p); box.hidden = true; };
}

async function tryRemembered() {
  if (!bluetoothAvailable() || !pairings.list().length) return;
  const devices = await rememberedMeasures();
  const known = devices.find((d) => pairings.list().some((p) => (p.ids || []).includes(d.id)));
  if (known) { log.info(`Trying ${known.name || 'the last measure'}`); laser.connect(known, { quiet: true }); }
}

async function keepAwake(on) {
  try {
    if (on && settings.get().keepScreenOn && 'wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if ((!on || !settings.get().keepScreenOn) && wakeLock) {
      await wakeLock.release(); wakeLock = null;
    }
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(laser.state === 'connected'); });

function syncDeviceUnit() {
  const s = settings.get();
  laser.wantedUnit = s.syncDeviceUnit ? (isImperial(s.unit) ? 1 : 0) : null;
  if (laser.state === 'connected' && laser.wantedUnit != null && laser.settings.unit != null && laser.settings.unit !== laser.wantedUnit) {
    laser.setDeviceUnit(laser.wantedUnit);
  }
}

// ---------- readings ----------

laser.addEventListener('reading', (e) => onReading(e.detail.mm, { device: e.detail.device }));

function onReading(mm, { device = '', typed = false } = {}) {
  const s = settings.get();
  if (!typed) {
    if (s.vibrate && navigator.vibrate) navigator.vibrate(60);
    if (s.speak && 'speechSynthesis' in window) {
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance(spoken(mm, fmt())));
    }
  }
  showReading(mm, typed ? 'Typed' : device);
  if (tab === 'tools' && bench.tool) { benchAdd(mm, typed); return; }
  recent.add({ mm, at: Date.now(), device, typed });
  if (s.autoSave) { history.add({ tool: 'DISTANCE', inputs: [mm], typed: [typed], project: s.currentProject, device }); if (s.currentProject) syncSoon(); }
  renderRecent();
}

function showReading(mm, source) {
  const el = $('reading');
  el.textContent = formatLength(mm, fmt());
  el.classList.remove('fresh'); void el.offsetWidth; el.classList.add('fresh');
  $('reading-2').textContent = settings.get().showSecondUnit ? otherSystem(mm, fmt()) : '';
  $('reading-meta').textContent = [source, new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })].filter(Boolean).join(' · ');
}

function renderRecent() {
  const list = recent.list();
  $('recent-empty').hidden = list.length > 0;
  $('recent-clear').hidden = !list.length;
  $('recent').innerHTML = list.map((r) => `<li><span class="v grow">${esc(formatLength(r.mm, fmt()))}</span>${settings.get().showSecondUnit ? `<span class="when">${esc(otherSystem(r.mm, fmt()))}</span>` : ''}<span class="when">${esc(when(r.at))}${r.typed ? ' · typed' : ''}</span></li>`).join('');
  if (list[0] && $('reading').textContent === '--') {
    $('reading').textContent = formatLength(list[0].mm, fmt());
    $('reading-2').textContent = settings.get().showSecondUnit ? otherSystem(list[0].mm, fmt()) : '';
    $('reading-meta').textContent = `Last reading · ${when(list[0].at)}`;
  }
}

$('recent-clear').addEventListener('click', () => { recent.clear(); renderRecent(); });

$('type-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const mm = parseLength($('type-input').value, settings.get().unit);
  if (mm == null || mm <= 0) { toast(`Type a length like ${isImperial(settings.get().unit) ? `6' 9 1/4"` : '2.35'}.`); return; }
  $('type-input').value = '';
  onReading(mm, { typed: true });
});

function renderProjects() {
  $('projects').innerHTML = history.projects().map((p) => `<option value="${esc(p)}">`).join('');
  const p = settings.get().currentProject;
  $('project-share').textContent = !p ? 'Readings stay on this device. Pick a project to share them.'
    : cloud.signedIn ? `Readings are shared with everyone on ${p}.`
    : 'Readings stay on this device. Sign in under Settings to share this project.';
}
$('project').addEventListener('change', () => { settings.set({ currentProject: $('project').value.trim() }); renderProjects(); });

// ---------- tools ----------

const bench = { tool: null, inputs: [], typed: [], retake: null };

function renderToolPicker() {
  $('tool-picker').innerHTML = TOOLS.map((t) => `<button class="tool-btn" type="button" data-tool="${t.id}">${diagramSvg(t, null)}<strong>${esc(t.title)}</strong><span>${esc(t.hint)}</span></button>`).join('');
  $('tool-picker').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    bench.tool = toolById(b.dataset.tool); bench.inputs = []; bench.typed = []; bench.retake = null;
    $('tool-label').value = ''; $('tool-note').value = '';
    renderTool();
  }));
}

function nextIndex() {
  if (bench.retake != null) return bench.retake;
  if (isOpen(bench.tool)) return bench.inputs.length;
  return bench.inputs.length < bench.tool.inputs.length ? bench.inputs.length : null;
}

function benchAdd(mm, typed) {
  const t = bench.tool;
  if (bench.retake != null) {
    bench.inputs[bench.retake] = mm; bench.typed[bench.retake] = typed; bench.retake = null;
  } else if (isOpen(t) || bench.inputs.length < t.inputs.length) {
    bench.inputs.push(mm); bench.typed.push(typed);
  } else {
    // Full: the newest shot replaces the oldest, so shooting again just works.
    bench.inputs.shift(); bench.typed.shift();
    bench.inputs.push(mm); bench.typed.push(typed);
  }
  renderTool();
}

function renderTool() {
  const t = bench.tool;
  $('tool-picker').hidden = !!t;
  $('tool-view').hidden = !t;
  if (!t) return;
  const f = fmt();
  const next = nextIndex();
  $('tool-title').textContent = t.title;
  $('tool-diagram').innerHTML = diagramSvg(t, isOpen(t) ? null : next);
  $('tool-guide').textContent = next == null ? 'All shots taken. Save it, or tap a shot to take it again.' : shotGuide(t, next);
  const names = isOpen(t) ? [...bench.inputs.map((_, i) => `Shot ${i + 1}`), `Shot ${bench.inputs.length + 1}`] : t.inputs;
  $('tool-slots').innerHTML = names.map((name, i) => {
    const has = bench.inputs[i] != null;
    return `<li class="${i === next ? 'next' : ''}"><span class="n">${i + 1}</span><span class="name">${esc(name)}${bench.typed[i] ? ' · typed' : ''}</span><span class="v">${has ? esc(formatLength(bench.inputs[i], f)) : i === next ? 'Waiting' : ''}</span>${has ? `<button class="btn small" type="button" data-retake="${i}">${bench.retake === i ? 'Waiting' : 'Retake'}</button>${isOpen(t) ? `<button class="btn small" type="button" data-remove="${i}" aria-label="Remove shot ${i + 1}">✕</button>` : ''}` : ''}</li>`;
  }).join('');
  $('tool-slots').querySelectorAll('[data-retake]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.retake); bench.retake = bench.retake === i ? null : i; renderTool();
  }));
  $('tool-slots').querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.remove); bench.inputs.splice(i, 1); bench.typed.splice(i, 1); bench.retake = null; renderTool();
  }));
  $('tool-type').hidden = next == null;
  $('tool-type-label').textContent = next == null ? '' : `Or type ${names[next]?.toLowerCase() || 'the next shot'}`;
  const rs = results(t, bench.inputs);
  $('tool-results').innerHTML = rs.length
    ? rs.map((r, i) => r.kind === 'problem' ? `<div class="problem">${esc(r.label)}</div>` : `<div class="${i === 0 ? 'main' : 'other'}">${i === 0 ? '' : esc(r.label) + ': '}${esc(valueText(r, f))}</div>`).join('')
    : '<div class="other">The result shows here once the shots are in.</div>';
  $('tool-save').disabled = !rs.length || rs[0].kind === 'problem';
}

$('tool-back').addEventListener('click', () => { bench.tool = null; renderTool(); });
$('tool-clear').addEventListener('click', () => { bench.inputs = []; bench.typed = []; bench.retake = null; renderTool(); });
$('tool-type').addEventListener('submit', (e) => {
  e.preventDefault();
  const mm = parseLength($('tool-type-input').value, settings.get().unit);
  if (mm == null || mm <= 0) { toast('Type a length.'); return; }
  $('tool-type-input').value = '';
  showReading(mm, 'Typed');
  benchAdd(mm, true);
});
$('tool-save').addEventListener('click', () => {
  const s = settings.get();
  history.add({
    tool: bench.tool.id, inputs: [...bench.inputs], typed: [...bench.typed],
    label: $('tool-label').value.trim(), note: $('tool-note').value.trim(), project: s.currentProject, device: deviceName,
  });
  toast(s.currentProject && cloud.signedIn ? `Saved to ${s.currentProject}.` : 'Saved to history.');
  if (s.currentProject) syncSoon();
  bench.inputs = []; bench.typed = []; bench.retake = null;
  $('tool-label').value = ''; $('tool-note').value = '';
  renderTool();
});

// ---------- history ----------

const sel = { on: false, ids: new Set() };
const THIRTY_DAYS = 30 * 24 * 3600 * 1000;

function filtered() {
  const q = $('h-search').value.trim().toLowerCase();
  const proj = $('h-project').value;
  const f = fmt();
  return history.list().filter((e) => {
    if (proj && e.project !== proj) return false;
    if (!q) return true;
    const tool = toolById(e.tool);
    return [e.label, e.note, e.project, e.device, tool?.title, headline(e, f)].some((v) => String(v || '').toLowerCase().includes(q));
  });
}

function renderHistory() {
  const proj = $('h-project').value;
  $('h-project').innerHTML = '<option value="">All</option>' + history.projects().map((p) => `<option${p === proj ? ' selected' : ''}>${esc(p)}</option>`).join('');
  const list = filtered();
  const f = fmt();
  $('h-empty').hidden = list.length > 0;
  $('h-empty').textContent = history.list().length ? 'Nothing matches.' : 'Nothing saved yet.';
  $('h-normal').hidden = sel.on; $('h-selecting').hidden = !sel.on;
  $('h-export-all').disabled = !history.list().length;
  $('h-count').textContent = `${sel.ids.size} selected`;
  $('h-delete').disabled = $('h-export').disabled = !sel.ids.size;
  $('h-list').innerHTML = list.map((e) => {
    const tool = toolById(e.tool);
    const title = e.label || tool?.title || e.tool;
    const det = details(e, f);
    const meta = [when(e.at), e.project, e.by ? `by ${e.by}` : '', e.device, (e.typed || []).some(Boolean) ? 'typed' : '', e.project && cloud.signedIn && (!e.shared || e.dirty) ? 'not sent yet' : ''].filter(Boolean).join(' · ');
    return `<li data-id="${e.id}" class="${sel.ids.has(e.id) ? 'sel' : ''}">
      ${sel.on ? `<input type="checkbox" data-check="${e.id}"${sel.ids.has(e.id) ? ' checked' : ''} aria-label="Select ${esc(title)}">` : ''}
      <div class="grow">
        <div class="title">${esc(title)}${e.label && tool ? ` <span class="when">${esc(tool.title)}</span>` : ''}</div>
        <div class="v">${esc(headline(e, f))}</div>
        ${det ? `<div class="line">${esc(det)}</div>` : ''}
        ${e.note ? `<div class="line">${esc(e.note)}</div>` : ''}
        <div class="when">${esc(meta)}</div>
      </div>
      ${sel.on ? '' : `<div class="actions"><button class="star" type="button" data-star="${e.id}" aria-pressed="${!!e.starred}" aria-label="Star">★</button><button class="btn small" type="button" data-edit="${e.id}">Edit</button></div>`}
    </li>`;
  }).join('');
  $('h-list').querySelectorAll('[data-check]').forEach((c) => c.addEventListener('change', () => {
    if (c.checked) sel.ids.add(c.dataset.check); else sel.ids.delete(c.dataset.check);
    renderHistory();
  }));
  $('h-list').querySelectorAll('[data-star]').forEach((b) => b.addEventListener('click', () => {
    const e = history.list().find((x) => x.id === b.dataset.star);
    history.update(b.dataset.star, { starred: !e?.starred, dirty: !!e?.shared }); renderHistory(); syncSoon();
  }));
  $('h-list').querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => editEntry(b.dataset.edit)));
}

async function editEntry(id) {
  const e = history.list().find((x) => x.id === id);
  if (!e) return;
  const r = await ask({
    title: 'Edit',
    text: esc(headline(e, fmt())),
    fields: [
      { id: 'label', label: 'Label', value: e.label },
      { id: 'note', label: 'Note', value: e.note },
      { id: 'project', label: 'Project', value: e.project, list: 'projects' },
    ],
    ok: 'Save',
  });
  if (!r) return;
  const project = r.project.trim();
  if (e.shared && !project) {
    // Taken out of its project: it leaves the shared list and stays on this device.
    cloud.markDeleted([id]);
    history.update(id, { label: r.label.trim(), note: r.note.trim(), project, shared: false, dirty: false, by: '' });
  } else {
    history.update(id, { label: r.label.trim(), note: r.note.trim(), project, dirty: !!e.shared });
  }
  renderProjects(); renderHistory(); syncSoon();
}

$('h-search').addEventListener('input', renderHistory);
$('h-project').addEventListener('change', renderHistory);
$('h-select').addEventListener('click', () => { sel.on = true; sel.ids.clear(); renderHistory(); });
$('h-done').addEventListener('click', () => { sel.on = false; sel.ids.clear(); renderHistory(); });
$('h-all').addEventListener('click', () => { for (const e of filtered()) sel.ids.add(e.id); renderHistory(); });
$('h-none').addEventListener('click', () => { sel.ids.clear(); renderHistory(); });
$('h-old').addEventListener('click', () => {
  const cutoff = Date.now() - THIRTY_DAYS;
  sel.ids.clear();
  for (const e of filtered()) if (e.at < cutoff && !e.starred) sel.ids.add(e.id);
  toast(sel.ids.size ? `Selected ${sel.ids.size} older than 30 days. Starred ones are left out.` : 'Nothing older than 30 days, apart from starred ones.');
  renderHistory();
});
$('h-export').addEventListener('click', () => {
  const entries = history.list().filter((e) => sel.ids.has(e.id));
  download(fileName(), csv(entries, fmt()));
});
$('h-export-all').addEventListener('click', () => download(fileName(), csv(history.list(), fmt())));
$('h-delete').addEventListener('click', async () => {
  const n = sel.ids.size;
  const sharedIds = history.list().filter((e) => sel.ids.has(e.id) && e.shared).map((e) => e.id);
  const shareNote = sharedIds.length ? ` ${sharedIds.length === n ? 'They are' : `${sharedIds.length} of them are`} shared, so they'll be deleted for everyone on the project.` : '';
  const ok = await ask({ title: `Delete ${n} ${n === 1 ? 'measurement' : 'measurements'}?`, text: `This can't be undone. Export them first if you might need them.${shareNote}`, ok: 'Delete', danger: true });
  if (!ok) return;
  if (sharedIds.length) cloud.markDeleted(sharedIds);
  history.remove([...sel.ids]);
  syncSoon();
  sel.ids.clear(); sel.on = false;
  toast(`Deleted ${n}.`);
  renderProjects(); renderHistory();
});

// ---------- settings ----------

function renderSettings() {
  const s = settings.get();
  $('s-unit').innerHTML = UNITS.map((u) => `<option value="${u.id}"${u.id === s.unit ? ' selected' : ''}>${u.label}</option>`).join('');
  $('s-fraction').value = String(s.fraction);
  $('s-decimals').value = String(s.decimals);
  $('s-fraction-wrap').hidden = s.unit !== 'FT_IN';
  $('s-decimals-wrap').hidden = s.unit === 'FT_IN' || s.unit === 'MM';
  $('s-second').checked = s.showSecondUnit;
  $('s-autosave').checked = s.autoSave;
  $('s-speak').checked = s.speak;
  $('s-vibrate').checked = s.vibrate;
  $('s-awake').checked = s.keepScreenOn;
  $('s-syncunit').checked = s.syncDeviceUnit;
  renderDeviceSettings();
  renderPairings();
}

function renderDeviceSettings() {
  const on = laser.state === 'connected';
  $('d-ref').disabled = $('d-unit').disabled = !on;
  $('dev-hint').hidden = on;
  if (laser.settings.reference != null) $('d-ref').value = String(laser.settings.reference);
  if (laser.settings.unit != null) $('d-unit').value = String(laser.settings.unit);
}

function renderPairings() {
  const list = pairings.list();
  $('pairings-empty').hidden = list.length > 0;
  $('pairings').innerHTML = list.map((p) => `<li><div class="grow"><div class="v">${esc(pairings.displayName(p))}</div>${p.label && p.name ? `<div class="when">${esc(p.name)}</div>` : ''}</div>
    <div class="actions">
      <button class="btn small" type="button" data-rename="${p.token}">Rename</button>
      <button class="btn small" type="button" data-copy="${p.token}">Copy link</button>
      <button class="btn small danger" type="button" data-forget="${p.token}">Forget</button>
    </div></li>`).join('');
  $('pairings').querySelectorAll('[data-rename]').forEach((b) => b.addEventListener('click', async () => {
    const p = pairings.list().find((x) => x.token === b.dataset.rename);
    const r = await ask({ title: 'Name this measure', fields: [{ id: 'label', label: 'Name', value: p.label, placeholder: p.name || 'Shop measure' }], ok: 'Save' });
    if (r) { pairings.rename(p.token, r.label); if (laser.state === 'connected') { deviceName = pairings.displayName(pairings.list().find((x) => x.token === p.token)); $('conn').textContent = deviceName; } renderPairings(); }
  }));
  $('pairings').querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const p = pairings.list().find((x) => x.token === b.dataset.copy);
    const ok = await ask({ title: 'Copy the pairing link?', text: 'Anyone with this link can use this measure. Send it only to your own phone or computer.', ok: 'Copy' });
    if (!ok) return;
    const link = pairingLink(p);
    toast((await copyText(link)) ? 'Copied. Open it in Chrome on the other device.' : `Couldn't copy. The link is: ${link}`, 5000);
  }));
  $('pairings').querySelectorAll('[data-forget]').forEach((b) => b.addEventListener('click', async () => {
    const p = pairings.list().find((x) => x.token === b.dataset.forget);
    const ok = await ask({ title: `Forget ${pairings.displayName(p)}?`, text: "You'll need to pair it again or add its code to use it here. Saved measurements stay.", ok: 'Forget', danger: true });
    if (!ok) return;
    if (laser.state !== 'idle') await laser.disconnect();
    pairings.forget(p.token); renderPairings();
  }));
}

const bindCheck = (id, key, after) => $(id).addEventListener('change', () => { settings.set({ [key]: $(id).checked }); after?.(); });
$('s-unit').addEventListener('change', () => { settings.set({ unit: $('s-unit').value }); renderSettings(); renderRecent(); syncDeviceUnit(); refreshReading(); });
$('s-fraction').addEventListener('change', () => { settings.set({ fraction: Number($('s-fraction').value) }); renderRecent(); refreshReading(); });
$('s-decimals').addEventListener('change', () => { settings.set({ decimals: Number($('s-decimals').value) }); renderRecent(); refreshReading(); });
bindCheck('s-second', 'showSecondUnit', () => { renderRecent(); refreshReading(); });
bindCheck('s-autosave', 'autoSave');
bindCheck('s-speak', 'speak');
bindCheck('s-vibrate', 'vibrate');
bindCheck('s-awake', 'keepScreenOn', () => keepAwake(laser.state === 'connected'));
bindCheck('s-syncunit', 'syncDeviceUnit', syncDeviceUnit);
$('d-ref').addEventListener('change', () => laser.setReference(Number($('d-ref').value)));
$('d-unit').addEventListener('change', () => {
  if (settings.get().syncDeviceUnit) { settings.set({ syncDeviceUnit: false }); $('s-syncunit').checked = false; syncDeviceUnit(); }
  laser.setDeviceUnit(Number($('d-unit').value));
});
$('pair-paste').addEventListener('click', () => pastePairing());
$('pair-new').addEventListener('click', async () => {
  if (!bluetoothAvailable()) { toast("This browser can't use Bluetooth."); return; }
  let device;
  try { device = await chooseMeasure(false); } catch { return; }
  pairHere(device);
});

function refreshReading() {
  const r = recent.list()[0];
  if (r && $('reading').textContent !== '--') {
    $('reading').textContent = formatLength(r.mm, fmt());
    $('reading-2').textContent = settings.get().showSecondUnit ? otherSystem(r.mm, fmt()) : '';
  }
}

// Bluetooth log
const MAX_SHOWN = 300;
function renderLog() { $('log').textContent = log.lines.slice(-MAX_SHOWN).length ? log.text().split('\n').slice(-MAX_SHOWN).join('\n') : 'Nothing yet.'; }
let logPending = false;
log.listeners.add(() => { if (!logPending) { logPending = true; requestAnimationFrame(() => { logPending = false; if (tab === 'settings') renderLog(); }); } });
document.querySelector('#tab-settings details:last-of-type').addEventListener('toggle', renderLog);
$('log-copy').addEventListener('click', async () => toast((await copyText(log.text())) ? 'Log copied.' : "Couldn't copy the log."));
$('log-clear').addEventListener('click', () => { log.lines = []; renderLog(); });
$('log-any').addEventListener('click', () => { if (bluetoothAvailable()) pickAndConnect(true); });
$('custom').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (laser.state !== 'connected') { toast('Connect first.'); return; }
  try {
    const method = unhex($('c-method').value.replace(/\s/g, ''))[0];
    const body = unhex($('c-body').value.replace(/\s/g, ''));
    await laser.sendCustom(method, body);
  } catch (err) { toast(`Couldn't send: ${err.message}`); }
});

// ---------- install ----------

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('install').hidden = false; });
$('install').addEventListener('click', async () => { if (!installPrompt) return; installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; $('install').hidden = true; });

// ---------- shared projects ----------

const syncState = { running: false, again: false, timer: 0, last: 0, error: '' };

function syncSoon(ms = 1500) {
  if (!cloud.signedIn || cloud.needsReconnect) return;
  clearTimeout(syncState.timer);
  syncState.timer = setTimeout(syncNow, ms);
}

async function syncNow({ quiet = true } = {}) {
  if (!cloud.signedIn || (quiet && cloud.needsReconnect)) { renderCloud(); return; }
  if (syncState.running) { syncState.again = true; return; }
  syncState.running = true;
  renderCloud();
  try {
    const r = await cloud.sync(history, { interactive: !quiet });
    syncState.last = Date.now(); syncState.error = '';
    if (!quiet) toast(r.received || r.removed || r.sent ? `Synced: ${r.sent} sent, ${r.received} new, ${r.removed} removed.` : 'Up to date.');
    else if (r.received) toast(`${r.received} new ${r.received === 1 ? 'measurement' : 'measurements'} from your projects.`);
  } catch (e) {
    syncState.error = e.message || String(e);
    if (!quiet || !cloud.signedIn) toast(syncState.error, 5000);
  } finally {
    syncState.running = false;
    renderCloud(); renderProjects();
    if (tab === 'history') renderHistory();
    if (syncState.again) { syncState.again = false; syncSoon(500); }
  }
}

function renderCloud() {
  $('c-out').hidden = cloud.signedIn;
  $('c-in').hidden = !cloud.signedIn;
  $('c-sheet').href = SHEET_URL;
  if (!cloud.signedIn) return;
  $('c-who').textContent = cloud.email || 'your Google account';
  const waiting = history.list().filter((e) => e.project && (!e.shared || e.dirty)).length + cloud.pendingDeletes().length;
  $('c-status').textContent = syncState.running ? 'Syncing…'
    : cloud.needsReconnect ? 'Your Google sign-in needs renewing. Tap Sync now to keep sharing.'
    : syncState.error ? `Last try didn't work: ${syncState.error}`
    : [syncState.last ? `Synced ${when(syncState.last)}.` : 'Not synced yet.', waiting ? `${waiting} waiting to send.` : ''].filter(Boolean).join(' ');
  $('c-sync').disabled = syncState.running;
}

$('c-google').addEventListener('click', async () => {
  $('c-google').disabled = true;
  try {
    const who = await cloud.signIn();
    toast(`Signed in as ${who}.`);
    renderCloud(); renderProjects();
    await syncNow();
  } catch (err) {
    toast(err.message || String(err), 5000);
  } finally {
    $('c-google').disabled = false;
  }
});
$('c-sync').addEventListener('click', () => syncNow({ quiet: false }));
$('c-signout').addEventListener('click', async () => {
  const waiting = history.list().filter((e) => e.project && (!e.shared || e.dirty)).length;
  if (waiting && !(await ask({ title: 'Sign out?', text: `${waiting} ${waiting === 1 ? 'measurement hasn’t' : 'measurements haven’t'} been sent yet. They stay on this device and go out the next time someone signs in here.`, ok: 'Sign out' }))) return;
  await cloud.signOut();
  toast('Signed out.');
  renderCloud(); renderProjects();
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon(300); });
window.addEventListener('online', () => syncSoon(300));
setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60_000);

// ---------- start ----------

function start() {
  $('version').textContent = VERSION;
  if (!bluetoothAvailable()) { $('unsupported').hidden = false; $('conn').disabled = true; $('conn').textContent = 'No Bluetooth'; }
  const s = settings.get();
  $('project').value = s.currentProject;
  renderProjects();
  renderToolPicker();
  renderRecent();
  syncDeviceUnit();
  checkPairingLink();
  window.addEventListener('hashchange', checkPairingLink);
  askToKeepData();
  tryRemembered();
  renderCloud();
  loadGoogle().catch(() => {});
  syncSoon(500);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

start();
