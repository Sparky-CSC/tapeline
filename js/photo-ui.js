// The Photos part of History: the list of photos, the editor that puts readings on a photo, and the
// live camera. app.js hands in what it shares (settings, history, toasts and dialogs) through initPhotos.
import { formatLength, otherSystem, parseLength } from './units.js';
import {
  photoStore, newSheet, newMark, middleLine, hitTest, moveMark, drawMarks, markRows, markTitle, sheetSummary, measured, markNumber,
  prepareImage, loadBitmap, annotatedBlob, photoFileName, clampPt,
} from './photos.js';
import { findLaserDot, PinTracker, objectAt, loadDetector } from './live.js';
import { arAvailable, startAr } from './ar.js';

let A; // what app.js shares
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The photo open in the editor. */
const ed = { sheet: null, image: null, thumb: null, bmp: null, selectedId: null, waitingId: null, drag: null, saveTimer: 0, arrow: false };

export function initPhotos(shared) {
  A = shared;
  $('hv-m').addEventListener('click', () => showView('measurements'));
  $('hv-p').addEventListener('click', () => showView('photos'));
  $('ph-file').addEventListener('change', onFile);
  $('ph-live').addEventListener('click', () => openLive());
  bindEditor();
  bindLive();
  if (!photoStore.available()) { $('ph-file').disabled = true; $('ph-empty').textContent = "This browser can't keep photos."; }
}

// ---------- which view ----------

let view = 'measurements';
export const photosShowing = () => view === 'photos';

export function showView(v) {
  view = v;
  $('hv-m').setAttribute('aria-pressed', String(v === 'measurements'));
  $('hv-p').setAttribute('aria-pressed', String(v === 'photos'));
  $('h-measure').hidden = v !== 'measurements';
  $('h-photos').hidden = v !== 'photos';
  if (v === 'photos') { if (ed.sheet) renderEditor(); else renderList(); }
  else A.renderHistory();
}

/** Called when History is shown. */
export function onHistoryShown() { if (view === 'photos') { if (ed.sheet) renderEditor(); else renderList(); } }

// ---------- the list ----------

const thumbs = new Map();
async function renderList() {
  $('ph-list-wrap').hidden = false;
  $('ph-edit').hidden = true;
  let list = [];
  try { list = await photoStore.list(); } catch (e) { A.toast(`Couldn't read the photos: ${e.message}`); }
  $('ph-empty').hidden = list.length > 0;
  for (const url of thumbs.values()) URL.revokeObjectURL(url);
  thumbs.clear();
  const f = A.fmt();
  $('ph-list').innerHTML = list.map((s) => {
    const url = URL.createObjectURL(s.thumb || s.image);
    thumbs.set(s.id, url);
    return `<li><button type="button" class="photo-item" data-open="${s.id}">
      <img src="${url}" alt="" width="96" height="72">
      <span class="grow"><strong>${esc(s.title || 'Untitled photo')}</strong>
      <span class="line">${esc(sheetSummary(s, f))}</span>
      <span class="when">${esc([A.when(s.updated || s.at), s.project].filter(Boolean).join(' · '))}</span></span>
    </button></li>`;
  }).join('');
  $('ph-list').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openSheet(b.dataset.open)));
}

async function onFile() {
  const file = $('ph-file').files?.[0];
  $('ph-file').value = '';
  if (!file) return;
  A.toast('Getting the photo ready…', 8000);
  try {
    const { image, thumb, w, h } = await prepareImage(file);
    const s = A.settings.get();
    const sheet = newSheet({ title: defaultTitle(), project: s.currentProject, w, h });
    await photoStore.put({ ...sheet, image, thumb });
    A.toast('Drag across the photo to draw a line, then take a reading.', 5000);
    await openSheet(sheet.id);
  } catch (e) {
    A.toast(`Couldn't use that photo: ${e.message}`, 5000);
  }
}

/** Keeps a picture as a photo without opening it. Returns its id. The Plans tab uses this for photos of a wall. */
export async function addPhotoFile(file, { title, project }) {
  const { image, thumb, w, h } = await prepareImage(file);
  const sheet = newSheet({ title: title || defaultTitle(), project, w, h });
  await photoStore.put({ ...sheet, image, thumb });
  return sheet.id;
}

const defaultTitle = () => `Photo ${new Date().toLocaleDateString([], { month: 'short', day: 'numeric' })} ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

// ---------- the editor ----------

export async function openSheet(id) {
  const rec = await photoStore.get(id);
  if (!rec) { A.toast('That photo is no longer on this device.'); return; }
  const { image, thumb, ...sheet } = rec;
  Object.assign(ed, { sheet, image, thumb, bmp: await loadBitmap(image), selectedId: null, waitingId: null, drag: null, arrow: false });
  if (A.tab() !== 'history') A.showTab('history');
  if (view !== 'photos') showView('photos');
  $('pe-name').value = sheet.title; $('pe-project').value = sheet.project; $('pe-note').value = sheet.note;
  renderEditor();
  window.scrollTo(0, 0);
}

function closeEditor() {
  flushSave();
  Object.assign(ed, { sheet: null, image: null, thumb: null, bmp: null, selectedId: null, waitingId: null });
  renderList();
}

const selected = () => ed.sheet?.marks.find((m) => m.id === ed.selectedId) || null;

function renderEditor() {
  const sh = ed.sheet;
  if (!sh) return;
  $('ph-list-wrap').hidden = true;
  $('ph-edit').hidden = false;
  $('pe-title').textContent = sh.title || 'Photo';
  drawEditor();
  const f = A.fmt();
  const sel = selected();
  const waiting = sh.marks.find((m) => m.id === ed.waitingId);
  const n = (m) => markNumber(sh.marks, m);
  const len = sel && measured(sel);
  $('pe-guide').textContent = ed.arrow ? 'Drag from where the words go to the thing you want to point at.' : waiting ? `Line ${n(waiting)} is waiting. Take a reading, tap a recent one below, or type it.`
    : sel ? `${markTitle(sel, n(sel) - 1)} is selected. Drag it or its ends to move it.`
    : sh.marks.length ? 'Drag across the photo for another line, or tap one to change it. A reading with nothing waiting adds a line you can drag into place.'
    : 'Drag across the photo from one end of what you measured to the other, then take the reading.';
  $('pe-tools').hidden = !sel;
  for (const id of ['pe-type', 'pe-retake']) $(id).hidden = !len;
  $('pe-flip').hidden = sel?.kind !== 'arrow';
  $('pe-label').textContent = len ? 'Label' : 'Words';
  if (sel) $('pe-retake').textContent = ed.waitingId === sel.id ? 'Waiting…' : 'Retake';
  const rec = A.recent.list().slice(0, 6);
  $('pe-chips').innerHTML = `<button type="button" class="btn small" id="pe-add">Add a line</button><button type="button" class="btn small" id="pe-arrow" aria-pressed="${ed.arrow}">Arrow</button><button type="button" class="btn small" id="pe-text">Note</button>`
    + (rec.length && (waiting || len) ? rec.map((r, i) => `<button type="button" class="chip" data-recent="${i}">${esc(formatLength(r.mm, f))}</button>`).join('') : '');
  $('pe-add').onclick = () => { const l = middleLine(sh.marks.length); const m = newMark('line', l.a, l.b); sh.marks.push(m); ed.selectedId = ed.waitingId = m.id; changed(); };
  $('pe-arrow').onclick = () => { ed.arrow = !ed.arrow; ed.selectedId = null; renderEditor(); };
  $('pe-text').onclick = async () => {
    const r = await A.ask({ title: 'Add a note', fields: [{ id: 'label', label: 'What it says', placeholder: 'Cut this side only' }], ok: 'Add' });
    if (!r?.label.trim() || ed.sheet !== sh) return;
    const m = newMark('note', { x: 0.5, y: 0.2 + (sh.marks.filter((x) => x.kind === 'note').length % 7) * 0.08 }, null, { label: r.label.trim() });
    sh.marks.push(m); ed.arrow = false; ed.selectedId = m.id;
    A.toast('Drag the note to where it belongs.');
    changed();
  };
  $('pe-chips').querySelectorAll('[data-recent]').forEach((b) => b.addEventListener('click', () => {
    const r = A.recent.list()[Number(b.dataset.recent)];
    if (r) fill(waiting || (len ? sel : null), r.mm, { typed: r.typed, device: r.device });
  }));
  $('pe-marks').innerHTML = sh.marks.map((m) => (!measured(m) ? `<li class="${m.id === ed.selectedId ? 'sel' : ''}"><button type="button" class="mark-row" data-pick="${m.id}">
      <span class="badge note" aria-hidden="true">${m.kind === 'arrow' ? '→' : 'T'}</span>
      <span class="grow"><span>${esc(m.label || 'No words')}</span><span class="line">${m.kind === 'arrow' ? 'arrow' : 'note'}</span></span></button></li>` : `<li class="${m.id === ed.selectedId ? 'sel' : ''}"><button type="button" class="mark-row" data-pick="${m.id}">
      <span class="badge${m.mm == null ? ' wait' : ''}">${n(m)}</span>
      <span class="grow"><span class="v">${m.mm == null ? 'Waiting' : esc(formatLength(m.mm, f))}</span>${A.settings.get().showSecondUnit && m.mm != null ? ` <span class="when">${esc(otherSystem(m.mm, f))}</span>` : ''}
      <span class="line">${esc([m.label, m.object && m.object !== m.label ? m.object : '', m.typed ? 'typed' : '', m.kind === 'pin' ? 'point' : ''].filter(Boolean).join(' · '))}</span></span></button></li>`)).join('');
  $('pe-marks-empty').hidden = sh.marks.length > 0;
  $('pe-marks').querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { ed.selectedId = ed.selectedId === b.dataset.pick ? null : b.dataset.pick; renderEditor(); }));
}

function stageSize() {
  const sh = ed.sheet;
  const maxW = $('pe-stage').clientWidth || 320;
  const maxH = Math.max(240, window.innerHeight * 0.62);
  let w = maxW, h = (w * sh.h) / sh.w;
  if (h > maxH) { h = maxH; w = (h * sh.w) / sh.h; }
  return { w: Math.round(w), h: Math.round(h) };
}

function drawEditor() {
  const c = $('pe-canvas');
  const { w, h } = stageSize();
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  c.style.width = `${w}px`; c.style.height = `${h}px`;
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (ed.bmp) ctx.drawImage(ed.bmp, 0, 0, w, h);
  drawMarks(ctx, ed.sheet, w, h, A.fmt(), { selectedId: ed.selectedId, waitingId: ed.waitingId });
  if (ed.drag?.kind === 'draw') {
    const { a, b } = ed.drag;
    ctx.save(); ctx.setLineDash([8, 6]); ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h); ctx.stroke(); ctx.restore();
  }
}

function bindEditor() {
  const c = $('pe-canvas');
  const at = (e) => { const r = c.getBoundingClientRect(); return { px: { x: e.clientX - r.left, y: e.clientY - r.top }, w: r.width, h: r.height }; };
  c.addEventListener('pointerdown', (e) => {
    if (!ed.sheet) return;
    const { px, w, h } = at(e);
    const frac = clampPt({ x: px.x / w, y: px.y / h });
    const hit = ed.arrow ? null : hitTest(ed.sheet.marks, px, w, h, { selectedId: ed.selectedId, reach: e.pointerType === 'mouse' ? 12 : 22 });
    c.setPointerCapture(e.pointerId);
    if (hit) {
      ed.selectedId = hit.mark.id;
      ed.drag = { kind: 'move', mark: hit.mark, part: hit.part, last: frac, moved: false };
    } else {
      ed.drag = { kind: 'draw', a: frac, b: frac, startPx: px };
    }
    renderEditor();
  });
  c.addEventListener('pointermove', (e) => {
    if (!ed.drag) return;
    const { px, w, h } = at(e);
    const frac = clampPt({ x: px.x / w, y: px.y / h });
    if (ed.drag.kind === 'draw') ed.drag.b = frac;
    else { moveMark(ed.drag.mark, ed.drag.part, frac.x - ed.drag.last.x, frac.y - ed.drag.last.y); ed.drag.last = frac; ed.drag.moved = true; }
    drawEditor();
  });
  const end = (e) => {
    const d = ed.drag;
    if (!d) return;
    ed.drag = null;
    const { px } = at(e);
    if (d.kind === 'draw') {
      if (Math.hypot(px.x - d.startPx.x, px.y - d.startPx.y) < 14) { ed.selectedId = null; renderEditor(); return; }
      const m = newMark(ed.arrow ? 'arrow' : 'line', d.a, d.b);
      ed.sheet.marks.push(m);
      ed.selectedId = m.id;
      if (ed.arrow) { ed.arrow = false; changed(); editLabel(m); return; }
      ed.waitingId = m.id;
      changed();
      return;
    }
    if (d.moved) changed(); else renderEditor();
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', () => { ed.drag = null; drawEditor(); });
  window.addEventListener('resize', () => { if (ed.sheet && !$('ph-edit').hidden) drawEditor(); });

  $('pe-back').addEventListener('click', closeEditor);
  $('pe-label').addEventListener('click', () => editLabel(selected()));
  $('pe-flip').addEventListener('click', () => { const m = selected(); if (m?.kind !== 'arrow') return; [m.a, m.b] = [m.b, m.a]; changed(); });
  $('pe-type').addEventListener('click', async () => {
    const m = selected(); if (!m) return;
    const unit = A.settings.get().unit;
    const r = await A.ask({ title: 'Type the length', fields: [{ id: 'len', label: 'Length', value: m.mm == null ? '' : formatLength(m.mm, A.fmt()), placeholder: `6' 9 1/4"` }], ok: 'Save' });
    if (!r) return;
    const mm = parseLength(r.len, unit);
    if (mm == null || mm <= 0) { A.toast('Type a length.'); return; }
    fill(m, mm, { typed: true });
  });
  $('pe-retake').addEventListener('click', () => { const m = selected(); if (!m) return; ed.waitingId = ed.waitingId === m.id ? null : m.id; renderEditor(); });
  $('pe-done').addEventListener('click', () => { ed.selectedId = null; if (ed.waitingId && selected()?.mm != null) ed.waitingId = null; renderEditor(); });
  $('pe-del').addEventListener('click', () => {
    const m = selected(); if (!m) return;
    ed.sheet.marks = ed.sheet.marks.filter((x) => x.id !== m.id);
    if (m.entryId) A.history.update(m.entryId, { photo: '' });
    ed.selectedId = null; if (ed.waitingId === m.id) ed.waitingId = null;
    A.toast(m.entryId ? 'Taken off the photo. The reading stays in History.' : 'Deleted.');
    changed();
  });
  $('pe-name').addEventListener('change', () => { ed.sheet.title = $('pe-name').value.trim(); changed(); });
  $('pe-note').addEventListener('change', () => { ed.sheet.note = $('pe-note').value.trim(); changed(); });
  $('pe-project').addEventListener('change', () => {
    const project = $('pe-project').value.trim();
    ed.sheet.project = project;
    for (const m of ed.sheet.marks) if (m.entryId) A.setEntryProject(m.entryId, project);
    changed();
    A.renderProjects();
  });
  $('pe-save-img').addEventListener('click', exportImage);
  $('pe-print').addEventListener('click', printSheet);
  $('pe-delete').addEventListener('click', async () => {
    const n = ed.sheet.marks.filter((m) => m.entryId).length;
    const ok = await A.ask({ title: 'Delete this photo?', text: `This can't be undone. Save the image first if you might need it.${n ? ` Its ${n === 1 ? 'reading stays' : `${n} readings stay`} in History.` : ''}`, ok: 'Delete', danger: true });
    if (!ok) return;
    const id = ed.sheet.id;
    for (const m of ed.sheet.marks) if (m.entryId) A.history.update(m.entryId, { photo: '' });
    clearTimeout(ed.saveTimer);
    Object.assign(ed, { sheet: null, image: null, thumb: null, bmp: null });
    await photoStore.remove(id);
    A.toast('Photo deleted.');
    renderList();
  });
}

async function editLabel(m) {
  if (!m) return;
  const r = await A.ask(measured(m)
    ? { title: 'Label', fields: [{ id: 'label', label: 'What was measured', value: m.label, placeholder: m.object ? cap(m.object) : 'Flat 3 width' }], ok: 'Save' }
    : { title: m.kind === 'arrow' ? 'Arrow' : 'Note', fields: [{ id: 'label', label: m.kind === 'arrow' ? 'Words at the arrow (optional)' : 'What it says', value: m.label, placeholder: 'Cut this side only' }], ok: 'Save' });
  if (!r || !ed.sheet?.marks.includes(m)) return;
  const label = r.label.trim();
  if (m.kind === 'note' && !label) { A.toast('A note needs some words. Use Delete to remove it.'); return; }
  m.label = label;
  if (m.entryId) updateEntry(m.entryId, { label: m.label });
  changed();
}

/** Puts a length on a mark and saves it to History, or updates the History entry it already has. */
function fill(m, mm, { typed = false, device = '' } = {}) {
  if (!m) return;
  m.mm = mm; m.typed = typed; m.device = device || A.deviceName(); m.at = Date.now();
  linkEntry(m, ed.sheet);
  if (ed.waitingId === m.id) ed.waitingId = null;
  ed.selectedId = m.id;
  changed();
}

function linkEntry(m, sheet) {
  const existing = m.entryId && A.history.list().find((e) => e.id === m.entryId);
  if (existing) {
    updateEntry(m.entryId, { inputs: [m.mm], typed: [m.typed], device: m.device, photo: sheet.id });
  } else {
    const e = A.history.add({ tool: 'DISTANCE', inputs: [m.mm], typed: [m.typed], project: sheet.project, device: m.device, label: m.label || cap(m.object || '') || `${sheet.title || 'Photo'} #${markNumber(sheet.marks, m)}`, photo: sheet.id });
    m.entryId = e.id;
    if (sheet.project) A.syncSoon();
  }
}

function updateEntry(id, patch) {
  const e = A.history.list().find((x) => x.id === id);
  if (!e) return;
  A.history.update(id, { ...patch, dirty: !!e.shared });
  if (e.shared) A.syncSoon();
}

/** A reading from the measure while the editor is open. Returns true if the photo took it. */
function editorReading(mm, { typed, device }) {
  const sh = ed.sheet;
  let m = sh.marks.find((x) => x.id === ed.waitingId);
  if (!m) {
    const l = middleLine(sh.marks.length);
    m = newMark('line', l.a, l.b);
    sh.marks.push(m);
    A.toast('Added a line for that reading. Drag it into place.');
  }
  fill(m, mm, { typed, device });
  return true;
}

function changed() {
  ed.sheet.updated = Date.now();
  renderEditor();
  clearTimeout(ed.saveTimer);
  ed.saveTimer = setTimeout(flushSave, 400);
}

function flushSave() {
  clearTimeout(ed.saveTimer);
  if (!ed.sheet) return;
  photoStore.put({ ...structuredClone(ed.sheet), image: ed.image, thumb: ed.thumb })
    .catch((e) => A.toast(`Couldn't save the photo: ${e.message}. The device may be out of space.`, 6000));
}

async function exportImage() {
  const sh = ed.sheet;
  try {
    const blob = await annotatedBlob(sh, ed.image, A.fmt());
    const file = new File([blob], photoFileName(sh), { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: sh.title || 'Tapeline photo' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { A.toast(`Couldn't make the image: ${e.message}`); }
}

async function printSheet() {
  const sh = ed.sheet;
  const f = A.fmt();
  const blob = await annotatedBlob(sh, ed.image, f);
  const url = URL.createObjectURL(blob);
  const rows = markRows(sh, f, { second: A.settings.get().showSecondUnit });
  const hasObj = rows.some((r) => r.object);
  const table = rows.length ? `<table><thead><tr><th>#</th><th>Label</th><th>Length</th>${hasObj ? '<th>Object</th>' : ''}<th>Taken</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r.n}</td><td>${esc(r.label)}${r.typed ? ' <span class="p-muted">(typed)</span>' : ''}</td><td class="p-val">${esc(r.value || '—')}${r.other ? `<br><span class="p-muted">${esc(r.other)}</span>` : ''}</td>${hasObj ? `<td>${esc(r.object)}</td>` : ''}<td>${esc(r.at ? new Date(r.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')}</td></tr>`).join('')}</tbody></table>` : '';
  const sub = [sh.project, new Date(sh.updated || sh.at).toLocaleDateString(), sh.note].filter(Boolean).join(' · ');
  A.printRaw(`<div class="p-page p-photo"><h1>${esc(sh.title || 'Tapeline photo')}</h1>${sub ? `<p class="p-muted">${esc(sub)}</p>` : ''}<img src="${url}" alt="">${table}</div>`, '@page { margin: 12mm; }', () => URL.revokeObjectURL(url));
}

// ---------- live camera ----------

const lv = {
  on: false, stream: null, raf: 0, detector: null, detecting: false, boxes: [], lastDetect: 0, dot: null,
  tracker: new PinTracker(), work: null, pins: [], loadingDetector: false,
};

export const liveOn = () => lv.on;

async function openLive() {
  if (!navigator.mediaDevices?.getUserMedia) { A.toast("This browser can't use the camera."); return; }
  $('live').hidden = false;
  document.body.classList.add('live-open');
  lv.on = true;
  lv.pins = []; lv.tracker.clear(); lv.boxes = []; lv.dot = null;
  status('Starting the camera…');
  try {
    lv.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (e) {
    closeLive();
    A.toast(e.name === 'NotAllowedError' ? 'Camera permission was refused. Allow it in the browser’s site settings.' : `Couldn't start the camera: ${e.message}`, 6000);
    return;
  }
  const v = $('lv-video');
  v.srcObject = lv.stream;
  await v.play().catch(() => {});
  status(hint());
  $('lv-objects').checked = !!A.settings.get().liveObjects;
  if ($('lv-objects').checked) ensureDetector();
  arAvailable().then((ok) => { $('lv-ar').hidden = !ok; });
  loop();
}

const hint = () => (A.connected() ? 'Aim the camera at where the laser dot lands, then press the measure’s button.' : 'Connect the measure, or tap Type to add a length at the cross.')
  + ($('lv-dot').checked ? ' Readings go on the red dot if it’s found, otherwise on the cross.' : ' Readings go on the cross.');

function status(t) { $('lv-status').textContent = t; }

function closeLive() {
  lv.on = false;
  cancelAnimationFrame(lv.raf);
  lv.stream?.getTracks().forEach((t) => t.stop());
  lv.stream = null;
  $('lv-video').srcObject = null;
  $('live').hidden = true;
  document.body.classList.remove('live-open');
}

async function ensureDetector() {
  if (lv.detector || lv.loadingDetector) return;
  lv.loadingDetector = true;
  status('Loading object recognition (about 20 MB the first time)…');
  try {
    lv.detector = await loadDetector();
    status(hint());
  } catch (e) {
    $('lv-objects').checked = false;
    A.toast(`Object recognition didn't load: ${e.message}`, 6000);
    status(hint());
  } finally { lv.loadingDetector = false; }
}

/** The small working copy of each frame the dot finder and tracker look at. */
function workFrame(v) {
  const W = 240, H = Math.max(1, Math.round((W * v.videoHeight) / v.videoWidth));
  if (!lv.work || lv.work.width !== W || lv.work.height !== H) lv.work = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = lv.work.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(v, 0, 0, W, H);
  return { data: ctx.getImageData(0, 0, W, H).data, W, H };
}

function loop() {
  if (!lv.on) return;
  lv.raf = requestAnimationFrame(loop);
  const v = $('lv-video');
  if (!v.videoWidth || v.readyState < 2) return;
  const { data, W, H } = workFrame(v);
  lv.tracker.frame(data, W, H);
  lv.dot = $('lv-dot').checked ? findLaserDot(data, W, H) : null;
  const now = performance.now();
  if ($('lv-objects').checked && lv.detector && now - lv.lastDetect > 250) {
    lv.lastDetect = now;
    try { lv.boxes = lv.detector.detect(v, now); } catch { lv.boxes = []; }
  } else if (!$('lv-objects').checked) lv.boxes = [];
  drawLive(v);
}

/** Where the video is drawn inside its box (object-fit: contain). */
function videoRect(v) {
  const bw = v.clientWidth, bh = v.clientHeight;
  const k = Math.min(bw / v.videoWidth, bh / v.videoHeight);
  const w = v.videoWidth * k, h = v.videoHeight * k;
  return { x: (bw - w) / 2, y: (bh - h) / 2, w, h };
}

function drawLive(v) {
  const c = $('lv-canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const bw = v.clientWidth, bh = v.clientHeight;
  if (c.width !== Math.round(bw * dpr) || c.height !== Math.round(bh * dpr)) { c.width = Math.round(bw * dpr); c.height = Math.round(bh * dpr); }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, bw, bh);
  const r = videoRect(v);
  const P = (p) => ({ x: r.x + p.x * r.w, y: r.y + p.y * r.h });
  ctx.lineWidth = 2; ctx.font = '600 13px system-ui, sans-serif';
  for (const b of lv.boxes) {
    const p = P(b);
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.strokeRect(p.x, p.y, b.w * r.w, b.h * r.h);
    const t = `${b.name} ${Math.round(b.score * 100)}%`;
    const tw = ctx.measureText(t).width + 10;
    ctx.fillStyle = 'rgba(38,41,44,.85)'; ctx.fillRect(p.x, p.y - 20 < 0 ? p.y : p.y - 20, tw, 20);
    ctx.fillStyle = '#fff'; ctx.fillText(t, p.x + 5, (p.y - 20 < 0 ? p.y : p.y - 20) + 14);
  }
  if (lv.dot) {
    const p = P(lv.dot);
    ctx.strokeStyle = '#f4c21b'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, Math.PI * 2); ctx.stroke();
  }
  // Pins drawn like a photo's marks, so they look the same in the editor and the saved photo. Each keeps its own number.
  const marks = lv.pins.map((p, i) => (p.t.lost ? null : { ...p.mark, n: i + 1, a: { x: (r.x + p.t.x * r.w) / bw, y: (r.y + p.t.y * r.h) / bh } })).filter(Boolean);
  drawMarks(ctx, { marks }, bw, bh, A.fmt());
  const lost = lv.pins.filter((p) => p.t.lost).length;
  $('lv-count').textContent = lv.pins.length ? `${lv.pins.length} ${lv.pins.length === 1 ? 'reading' : 'readings'}${lost ? `, ${lost} out of view` : ''}` : '';
  $('lv-snap').disabled = !lv.pins.length;
  $('lv-undo').disabled = !lv.pins.length;
}

/** A reading while the live camera is open: pin it on the dot, or the cross. */
function liveReading(mm, { typed, device }) {
  const spot = lv.dot && !typed ? { x: lv.dot.x, y: lv.dot.y } : { x: 0.5, y: 0.5 };
  const obj = objectAt(lv.boxes, spot);
  const mark = newMark('pin', spot, null, { mm, typed, device: device || A.deviceName(), object: obj?.name || '' });
  const s = A.settings.get();
  const e = A.history.add({ tool: 'DISTANCE', inputs: [mm], typed: [typed], project: s.currentProject, device: mark.device, label: cap(mark.object) || `Live #${lv.pins.length + 1}` });
  mark.entryId = e.id;
  if (s.currentProject) A.syncSoon();
  const t = lv.tracker.add({ id: mark.id, x: spot.x, y: spot.y });
  lv.pins.push({ mark, t });
  status(`${formatLength(mm, A.fmt())}${obj ? ` on the ${obj.name}` : ''}${lv.dot && !typed ? ', at the laser dot' : ', at the cross'}. Saved to History.`);
  return true;
}

async function snap() {
  const v = $('lv-video');
  if (!v.videoWidth) return;
  status('Saving the photo…');
  try {
    const c = Object.assign(document.createElement('canvas'), { width: v.videoWidth, height: v.videoHeight });
    c.getContext('2d').drawImage(v, 0, 0);
    const { image, thumb, w, h } = await prepareImage(c);
    const s = A.settings.get();
    const sheet = newSheet({ title: defaultTitle(), project: s.currentProject, w, h });
    sheet.marks = lv.pins.map((p) => ({ ...p.mark, a: clampPt({ x: p.t.x, y: p.t.y }), label: p.mark.label }));
    // Readings whose spot left the picture go on as waiting-for-a-place pins along the top edge.
    sheet.marks.forEach((m, i) => { if (lv.pins[i].t.lost) m.a = { x: Math.min(0.95, 0.05 + i * 0.1), y: 0.05 }; });
    for (const m of sheet.marks) if (m.entryId) A.history.update(m.entryId, { photo: sheet.id });
    await photoStore.put({ ...sheet, image, thumb });
    closeLive();
    await openSheet(sheet.id);
    A.toast('Saved. Drag any pin that isn’t quite on its spot.');
  } catch (e) { A.toast(`Couldn't save the photo: ${e.message}`); status(hint()); }
}

function bindLive() {
  $('lv-close').addEventListener('click', async () => {
    if (lv.pins.length && !(await A.ask({ title: 'Close the camera?', text: 'The readings are saved in History, but their spots are lost unless you Snap first.', ok: 'Close' }))) return;
    closeLive();
  });
  $('lv-objects').addEventListener('change', () => { A.settings.set({ liveObjects: $('lv-objects').checked }); if ($('lv-objects').checked) ensureDetector(); });
  $('lv-dot').addEventListener('change', () => status(hint()));
  $('lv-snap').addEventListener('click', snap);
  $('lv-undo').addEventListener('click', () => {
    const p = lv.pins.pop();
    if (!p) return;
    lv.tracker.pins = lv.tracker.pins.filter((t) => t !== p.t);
    status('Took the last pin off. Its reading stays in History.');
  });
  $('lv-type').addEventListener('click', async () => {
    const r = await A.ask({ title: 'Type a length', text: 'It goes on the cross in the middle.', fields: [{ id: 'len', label: 'Length', placeholder: `6' 9 1/4"` }], ok: 'Add' });
    if (!r) return;
    const mm = parseLength(r.len, A.settings.get().unit);
    if (mm == null || mm <= 0) { A.toast('Type a length.'); return; }
    liveReading(mm, { typed: true, device: '' });
  });
  $('lv-ar').addEventListener('click', async () => {
    closeLive();
    try {
      await startAr({ fmt: A.fmt, onReading: (fn) => { arHandler = fn; }, onEnd: () => { arHandler = null; }, saveReading: (mm, typed, device) => {
        const s = A.settings.get();
        A.history.add({ tool: 'DISTANCE', inputs: [mm], typed: [typed], project: s.currentProject, device: device || A.deviceName() });
        if (s.currentProject) A.syncSoon();
      } });
    } catch (e) { arHandler = null; A.toast(`AR didn't start: ${e.message}`, 6000); }
  });
}

let arHandler = null;

/** app.js calls this for every reading. Returns true when a photo, the live camera or AR took it. */
export function photoReading(mm, opts) {
  if (arHandler) { arHandler(mm, opts); return true; }
  if (lv.on) return liveReading(mm, opts);
  if (ed.sheet && A.tab() === 'history' && view === 'photos' && !$('ph-edit').hidden) return editorReading(mm, opts);
  return false;
}
