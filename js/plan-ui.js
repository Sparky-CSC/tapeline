// The Plans tab: the list of room plans, the editor that fills one in from the laser measure, tracing over a
// picture, printing to scale and the 3D view. app.js hands in what it shares through initPlans.
import { formatLength, otherSystem, parseLength, UNITS } from './units.js';
import { photoStore, loadBitmap } from './photos.js';
import { addPhotoFile, openSheet } from './photo-ui.js';
import { plans } from './store.js';
import {
  newPlan, newStagePlan, shapePoints, SHAPES, STAGES, OPENINGS, BOXES, OPENING_FIELDS, boxFieldName, boxPlace, setSize, clearSize, sizeOf, keysFor, nextKey, keyName,
  shotHint, checkPlan, misfits, planSummary, planRows, totalsText, planSvg, planDrawing, planView, planFileName, printSvg, hitPlan, wallLine, wallName, boxName,
  moveCorner, solve, setSquare, addNook, removeCorner, addOpening, addBox, removeOpening, removeBox, turnBox, turnPlan, setStage, tidyOpenings, isSimple, PLAN_COLORS,
} from './plan.js';
import { open3d } from './plan3d.js';

let A;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const imperial = () => UNITS.find((u) => u.id === A.settings.get().unit)?.imperial ?? true;
const fine = () => (imperial() ? 76.2 : 50), coarse = () => (imperial() ? 152.4 : 100), gridSize = () => (imperial() ? 609.6 : 500);

/** The plan open in the editor. key is the size waiting for a reading. */
const ed = { plan: null, sel: null, key: null, drag: null, undo: [], zoom: 1, pan: { x: 0, y: 0 } };
/** The outline being drawn, over a picture or on a grid. */
const dr = { on: false, pts: [], img: null, url: '', at: null };

export function initPlans(shared) {
  A = shared;
  const card = (id, s, kind) => `<button type="button" class="tool-btn shape-btn" data-${kind}="${id}">${planSvg(kind === 'stage' ? newStagePlan(id) : newPlan(shapePoints(id)), A.fmt(), 150, 100, { labels: false, margin: 12 })}<strong>${esc(s.title)}</strong></button>`;
  $('pl-shapes').innerHTML = Object.entries(SHAPES).map(([id, s]) => card(id, s, 'shape')).join('');
  $('pl-stages').innerHTML = Object.entries(STAGES).map(([id, s]) => card(id, s, 'stage')).join('');
  const start = (make, title) => { const p = make({ title: freshTitle(title), project: A.settings.get().currentProject }); savePlan(p); openPlan(p.id); };
  $('pl-shapes').querySelectorAll('[data-shape]').forEach((b) => b.addEventListener('click', () => start((o) => newPlan(shapePoints(b.dataset.shape), o), 'Room')));
  $('pl-stages').querySelectorAll('[data-stage]').forEach((b) => b.addEventListener('click', () => start((o) => newStagePlan(b.dataset.stage, o), 'Groundplan')));
  $('pl-draw').addEventListener('click', () => startDrawing(null));
  $('pl-trace').addEventListener('change', async () => {
    const file = $('pl-trace').files?.[0];
    $('pl-trace').value = '';
    if (!file) return;
    try { startDrawing(await loadBitmap(file), file); } catch { A.toast("Couldn't open that picture. Use a JPEG, PNG or a screenshot of the plan.", 5000); }
  });
  bindEditor(); bindDrawing(); bind3d();
}

const freshTitle = (base) => { const used = new Set(plans.list().map((p) => p.title)); let i = 1; while (used.has(`${base} ${i}`)) i++; return `${base} ${i}`; };

function savePlan(p) {
  try { plans.put(p); return true; } catch { A.toast("Couldn't save the plan. This browser's storage is full.", 6000); return false; }
}

const show = (which) => { for (const v of ['list', 'drawing', 'edit']) $(`pl-${v}`).hidden = v !== which; };

export function onPlansShown() { if (dr.on) renderDrawing(); else if (ed.plan) render(); else renderList(); }

function renderList() {
  show('list');
  const f = A.fmt(), list = plans.list();
  $('pl-empty').hidden = list.length > 0;
  $('pl-items').innerHTML = list.map((p) => `<li><button type="button" class="photo-item plan-item" data-open="${esc(p.id)}">${planSvg(p, f, 96, 72, { labels: false, margin: 8 })}
    <span class="grow"><strong>${esc(p.title || 'Untitled plan')}</strong><span class="line">${esc(planSummary(p, f))}</span><span class="when">${esc([A.when(p.updated), p.project].filter(Boolean).join(' · '))}</span></span></button></li>`).join('');
  $('pl-items').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openPlan(b.dataset.open)));
}

export function openPlan(id) {
  const plan = plans.get(id);
  if (!plan) { A.toast('That plan is no longer on this device.'); return; }
  Object.assign(ed, { plan, sel: null, key: null, drag: null, undo: [], zoom: 1, pan: { x: 0, y: 0 } });
  if (dr.on) stopDrawing();
  const first = plan.walls.find((w) => !plan.vals[`w:${w.id}`] && !w.open);
  if (first && !plan.walls.some((w) => plan.vals[`w:${w.id}`])) { ed.sel = { type: 'wall', id: first.id }; ed.key = `w:${first.id}`; }
  $('pl-name').value = plan.title; $('pl-project').value = plan.project; $('pl-note').value = plan.note;
  if (A.tab() !== 'plans') A.showTab('plans'); else render();
  window.scrollTo(0, 0);
}

// ---------- the editor ----------

const board = () => { const w = $('pl-board').clientWidth || 340; return { w, h: Math.round(Math.max(260, Math.min(w * 0.95, window.innerHeight * 0.58))) }; };
function view() {
  const { w, h } = board(), v = planView(ed.plan, w, h, 46), z = ed.zoom;
  return { k: v.k * z, ox: (v.ox - w / 2) * z + w / 2 + ed.pan.x, oy: (v.oy - h / 2) * z + h / 2 + ed.pan.y, w, h };
}

function drawBoard() {
  const v = ed.drag?.view || view();
  $('pl-board').innerHTML = `<svg viewBox="0 0 ${v.w} ${v.h}" width="${v.w}" height="${v.h}" aria-hidden="true"><rect width="${v.w}" height="${v.h}" fill="${PLAN_COLORS.paper}"/>${planDrawing(ed.plan, A.fmt(), v, { sel: ed.sel, waiting: ed.key, grid: gridSize() * (v.k * gridSize() < 9 ? 5 : 1), handles: true })}</svg>`;
}

const selKeys = () => keysFor(ed.plan, ed.sel);
const findBox = () => ed.plan.boxes.find((b) => b.id === ed.sel?.id);
const wallAt = () => ed.plan.walls.findIndex((w) => w.id === ed.sel?.id);

function render() {
  const p = ed.plan;
  if (!p) return;
  show('edit');
  const f = A.fmt(), s = ed.sel, type = s?.type;
  $('pl-title').textContent = p.title || 'Plan';
  drawBoard();
  $('pl-guide').textContent = ed.key ? shotHint(p, ed.key)
    : type === 'corner' ? 'Drag this corner to change the shape.'
    : type === 'box' ? `${boxName(findBox())}: drag it into place, or tap a size below and measure it.`
    : type === 'opening' ? 'Drag it along the wall, or tap a size below and measure it.'
    : 'Tap a wall, then press the button on the measure. Its length goes on that wall.';

  const problems = [];
  const c = checkPlan(p);
  if (c.broken) problems.push('The walls cross each other. Check the lengths, or drag a corner back.');
  else if (c.offWalls.length) problems.push(`These readings can't all fit together. Check wall${c.offWalls.length > 1 ? 's' : ''} ${c.offWalls.join(', ')}.`);
  else if (c.lean) problems.push(`The readings put a wall ${formatLength(c.lean, f)} out of square. That can be true of the room. If it's a surprise, measure again.`);
  problems.push(...misfits(p).map((m) => `${m}.`));
  $('pl-problems').innerHTML = problems.map((t) => `<li>${esc(t)}</li>`).join('');
  $('pl-problems').hidden = !problems.length;

  // Recent readings can fill whatever is waiting.
  const rec = ed.key ? A.recent.list().slice(0, 5) : [];
  $('pl-chips').innerHTML = rec.map((r, i) => `<button type="button" class="chip" data-recent="${i}">${esc(formatLength(r.mm, f))}</button>`).join('');
  $('pl-chips').querySelectorAll('[data-recent]').forEach((b) => b.addEventListener('click', () => { const r = rec[Number(b.dataset.recent)]; fill(r.mm, { typed: r.typed, device: r.device }); }));

  // Sizes of the selected thing, when it has more than one.
  const keys = type === 'wall' ? [] : selKeys();
  $('pl-sizes').innerHTML = keys.map((k) => {
    const field = k.split(':')[2], b = type === 'box' ? findBox() : null;
    const label = type === 'stage' ? keyName(p, k) : type === 'opening' ? OPENING_FIELDS[field] : boxFieldName(p, field) + (p.stage && (field === 'x' || field === 'y') ? ` (${boxPlace(p, b, field).side})` : '');
    return `<li class="${ed.key === k ? 'next' : ''}"><button type="button" class="size-btn" data-key="${esc(k)}"><span class="name">${esc(label)}</span><span class="v${p.vals[k] ? '' : ' soft'}">${p.vals[k] ? '' : '~'}${esc(formatLength(sizeOf(p, k), f))}</span></button></li>`;
  }).join('');
  $('pl-sizes').hidden = !keys.length;
  $('pl-sizes').querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => { ed.key = ed.key === b.dataset.key ? null : b.dataset.key; render(); }));

  const wall = type === 'wall' ? p.walls[wallAt()] : null;
  $('pl-sel').hidden = !s;
  if (s) $('pl-sel-title').textContent = type === 'wall' ? wallName(p, wallAt()) : type === 'corner' ? 'Corner' : type === 'height' ? 'Ceiling height' : type === 'stage' ? 'Centre and plaster lines' : type === 'opening' ? OPENINGS[p.openings.find((o) => o.id === s.id).kind].title : boxName(findBox());
  $('pl-type').hidden = !ed.key;
  $('pl-clear').hidden = !(ed.key && p.vals[ed.key]);
  $('pl-rename').hidden = !(wall || type === 'box');
  $('pl-angle').hidden = type !== 'box';
  $('pl-turn').hidden = type !== 'box';
  $('pl-remove').hidden = !['opening', 'box', 'corner'].includes(type);
  $('pl-wall').hidden = !wall;
  if (wall) {
    $('pl-square').textContent = wall.sq ? 'Let it angle' : 'Make it square';
    $('pl-open').textContent = wall.open ? 'Put a wall here' : 'No wall here';
    for (const b of $('pl-wall').querySelectorAll('[data-opening]')) b.hidden = wall.open;
    renderWallPhotos(wall);
  }

  const second = A.settings.get().showSecondUnit;
  $('pl-walls').innerHTML = [...p.walls.map((w, i) => ({ key: `w:${w.id}`, n: i + 1, name: `${wallName(p, i)}${w.open ? ' (open edge)' : ''}` })), { key: 'height', n: '↕', name: 'Ceiling height' }].map((r) => {
    const v = p.vals[r.key], mm = v ? v.mm : sizeOf(p, r.key);
    return `<li class="${ed.key === r.key ? 'sel' : ''}"><button type="button" class="mark-row" data-pick="${esc(r.key)}"><span class="badge${v ? '' : ' none'}${ed.key === r.key ? ' wait' : ''}">${r.n}</span>
      <span class="grow"><span class="v${v ? '' : ' soft'}">${v ? '' : '~'}${esc(formatLength(mm, f))}</span><span class="line">${esc([r.name, v ? (v.typed ? 'typed' : '') : 'not measured', v && second ? otherSystem(mm, f) : ''].filter(Boolean).join(' · '))}</span></span></button></li>`;
  }).join('');
  $('pl-walls').querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.pick;
    pick(k === 'height' ? { type: 'height' } : { type: 'wall', id: k.slice(2) });
    $('pl-board').scrollIntoView({ block: 'nearest' });
  }));
  $('pl-totals').innerHTML = totalsText(p, f).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
  $('pl-undo').disabled = !ed.undo.length;
  $('pl-stage').checked = !!p.stage;
  $('pl-lines').hidden = !p.stage;
  $('pl-out').disabled = ed.zoom <= 1;
}

function pick(sel) {
  ed.sel = sel;
  ed.key = sel && ['wall', 'height'].includes(sel.type) ? keysFor(ed.plan, sel)[0] : null;
  render();
}

/** Runs a change that Undo can take back, then saves and redraws. */
function change(fn) {
  const before = JSON.stringify(ed.plan);
  const r = fn(ed.plan);
  commit(before);
  return r;
}
function commit(before) {
  if (JSON.stringify(ed.plan) !== before) { ed.undo.push(before); if (ed.undo.length > 40) ed.undo.shift(); ed.plan.updated = Date.now(); savePlan(ed.plan); }
  render();
}

function fill(mm, { typed = false, device = '' } = {}) {
  const key = ed.key, p = ed.plan;
  if (!key) return;
  const old = p.vals[key];
  change(() => {
    setSize(p, key, mm, { typed, device: device || A.deviceName() });
    tidyOpenings(p);
    linkEntry(key, old?.entryId);
    const next = nextKey(p, key);
    ed.key = next;
    if (next?.startsWith('w:')) ed.sel = { type: 'wall', id: next.slice(2) };
    else if (next === 'height') ed.sel = { type: 'height' };
    else if (!next && ['wall', 'height'].includes(ed.sel?.type)) { ed.sel = null; A.toast('Every wall is measured. Try the 3D view.'); }
  });
}

/** Each reading is also a History entry, so it's shared with the project like any other. */
function linkEntry(key, entryId) {
  const p = ed.plan, v = p.vals[key], s = { inputs: [v.mm], typed: [v.typed], device: v.device, plan: p.id };
  const e = entryId && A.history.list().find((x) => x.id === entryId);
  if (e) { A.history.update(e.id, { ...s, dirty: !!e.shared }); v.entryId = e.id; if (e.shared) A.syncSoon(); return; }
  v.entryId = A.history.add({ tool: 'DISTANCE', ...s, project: p.project, label: `${p.title || 'Plan'}: ${keyName(p, key)}` }).id;
  if (p.project) A.syncSoon();
}

/** app.js calls this for every reading. Returns true when the plan took it. */
export function planReading(mm, opts) {
  if (!ed.plan || dr.on || A.tab() !== 'plans' || v3.view) return false;
  if (!ed.key) { A.toast('That reading is in History. Tap a wall first to put one on the plan.', 4500); return false; }
  fill(mm, opts);
  return true;
}

function bindEditor() {
  const el = $('pl-board');
  const at = (e) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  el.addEventListener('pointerdown', (e) => {
    if (!ed.plan || ed.drag) return;
    el.setPointerCapture(e.pointerId);
    const px = at(e), v = view(), hit = hitPlan(ed.plan, v, px, { reach: e.pointerType === 'mouse' ? 12 : 22 });
    const d = { px, view: v, hit, moved: false, before: JSON.stringify(ed.plan), pan: { ...ed.pan }, id: e.pointerId };
    if (hit?.type === 'corner') { const w = ed.plan.walls[hit.i]; d.from = { x: w.x, y: w.y }; }
    if (hit?.type === 'opening') { const o = ed.plan.openings.find((x) => x.id === hit.id); d.from = o.from; }
    if (hit?.type === 'box') { const b = ed.plan.boxes.find((x) => x.id === hit.id); d.from = { x: b.x, y: b.y }; }
    ed.drag = d;
  });
  el.addEventListener('pointermove', (e) => {
    const d = ed.drag;
    if (!d || d.id !== e.pointerId) return;
    const px = at(e), dx = px.x - d.px.x, dy = px.y - d.px.y, k = d.view.k, p = ed.plan;
    if (!d.moved && Math.hypot(dx, dy) < 7) return;
    if (!d.moved) { d.moved = true; if (['corner', 'opening', 'box'].includes(d.hit?.type)) { ed.sel = d.hit; ed.key = null; } }
    if (d.hit?.type === 'corner') {
      const g = coarse();
      moveCorner(p, d.hit.i, { x: Math.round((d.from.x + dx / k) / g) * g, y: Math.round((d.from.y + dy / k) / g) * g });
    } else if (d.hit?.type === 'opening') {
      const o = p.openings.find((x) => x.id === d.hit.id), l = wallLine(p, p.walls.findIndex((w) => w.id === o.wall)), g = fine();
      o.from = Math.max(0, Math.min(l.len - o.width, Math.round((d.from + (dx * l.dx + dy * l.dy) / k) / g) * g));
      delete p.vals[`o:${o.id}:from`];
    } else if (d.hit?.type === 'box') {
      const b = p.boxes.find((x) => x.id === d.hit.id), g = coarse();
      b.x = d.from.x + dx / k; b.y = d.from.y + dy / k;
      for (const f of ['x', 'y']) { const q = boxPlace(p, b, f); b[f] += q.sign * (Math.round(q.mm / g) * g - q.mm); delete p.vals[`b:${b.id}:${f}`]; }
    } else if (ed.zoom > 1) { ed.pan = { x: d.pan.x + dx, y: d.pan.y + dy }; d.view = { ...d.view, ox: d.view.ox + dx - (d.dx || 0), oy: d.view.oy + dy - (d.dy || 0) }; d.dx = dx; d.dy = dy; }
    drawBoard();
  });
  el.addEventListener('pointerup', (e) => {
    const d = ed.drag;
    if (!d || d.id !== e.pointerId) return;
    ed.drag = null;
    if (!d.moved) { pick(d.hit); return; }
    if (d.hit?.type === 'corner') {
      const w = ed.plan.walls[d.hit.i], want = { x: w.x - ed.plan.walls[(d.hit.i + 1) % ed.plan.walls.length].x, y: w.y - ed.plan.walls[(d.hit.i + ed.plan.walls.length - 1) % ed.plan.walls.length].y };
      solve(ed.plan); tidyOpenings(ed.plan);
      const got = { x: w.x - ed.plan.walls[(d.hit.i + 1) % ed.plan.walls.length].x, y: w.y - ed.plan.walls[(d.hit.i + ed.plan.walls.length - 1) % ed.plan.walls.length].y };
      if (Math.hypot(want.x - got.x, want.y - got.y) > 100) A.toast('Measured walls keep their length. Clear a length to change it by dragging.', 4500);
    }
    commit(d.before);
  });
  el.addEventListener('pointercancel', () => { if (ed.drag) { const b = ed.drag.before; ed.drag = null; ed.plan = JSON.parse(b); render(); } });
  window.addEventListener('resize', () => { if (A.tab() !== 'plans') return; if (dr.on) drawDrawing(); else if (ed.plan) drawBoard(); });

  const zoom = (k) => { const was = ed.zoom; ed.zoom = Math.max(1, Math.min(6, ed.zoom * k)); const r = ed.zoom / was; ed.pan = ed.zoom === 1 ? { x: 0, y: 0 } : { x: ed.pan.x * r, y: ed.pan.y * r }; render(); };
  $('pl-in').addEventListener('click', () => zoom(1.5));
  $('pl-out').addEventListener('click', () => zoom(1 / 1.5));
  $('pl-back').addEventListener('click', () => { Object.assign(ed, { plan: null, sel: null, key: null, undo: [] }); renderList(); });
  $('pl-undo').addEventListener('click', () => { const b = ed.undo.pop(); if (!b) return; ed.plan = JSON.parse(b); ed.sel = null; ed.key = null; savePlan(ed.plan); $('pl-name').value = ed.plan.title; $('pl-project').value = ed.plan.project; $('pl-note').value = ed.plan.note; render(); });
  $('pl-done').addEventListener('click', () => pick(null));

  $('pl-type').addEventListener('click', async () => {
    const key = ed.key, v = ed.plan.vals[key];
    const r = await A.ask({ title: keyName(ed.plan, key), fields: [{ id: 'len', label: 'Length', value: v ? formatLength(v.mm, A.fmt()) : '', placeholder: imperial() ? `12' 6 1/2"` : '' }], ok: 'Save' });
    if (!r || ed.key !== key) return;
    const mm = parseLength(r.len, A.settings.get().unit), zeroOk = /:(from|x|y|sill|cx|py)$/.test(key) || key.startsWith('s:');
    if (mm == null || mm < 0 || (mm === 0 && !zeroOk)) { A.toast('Type a length.'); return; }
    fill(mm, { typed: true });
  });
  $('pl-clear').addEventListener('click', () => { const key = ed.key; change((p) => clearSize(p, key)); A.toast('Cleared here. The reading stays in History.'); });
  $('pl-rename').addEventListener('click', async () => {
    const id = ed.sel.id, o = ed.sel.type === 'wall' ? ed.plan.walls[wallAt()] : findBox();
    const r = await A.ask({ title: 'Name', fields: [{ id: 'name', label: 'What to call it', value: o.name, placeholder: ed.sel.type === 'wall' ? 'Upstage wall' : BOXES[o.kind].title }], ok: 'Save' });
    if (r) change((p) => { const x = [...p.walls, ...p.boxes].find((y) => y.id === id); if (x) x.name = r.name.trim().slice(0, 40); });
  });
  $('pl-angle').addEventListener('click', async () => {
    const b = findBox();
    const r = await A.ask({ title: 'Angle', text: 'Degrees clockwise from straight across the page.', fields: [{ id: 'deg', label: 'Degrees', value: String(b.rot || 0) }], ok: 'Turn it' });
    if (!r) return;
    const deg = Number(r.deg.replace('°', '').trim());
    if (!r.deg.trim() || !Number.isFinite(deg)) { A.toast('Type a number of degrees.'); return; }
    change((p) => { b.rot = ((deg % 360) + 360) % 360; for (const f of ['x', 'y']) delete p.vals[`b:${b.id}:${f}`]; });
  });
  $('pl-turn').addEventListener('click', () => { ed.key = null; change((p) => turnBox(p, ed.sel.id)); });
  $('pl-remove').addEventListener('click', () => {
    const s = ed.sel;
    ed.sel = null; ed.key = null;
    change((p) => {
      if (s.type === 'opening') removeOpening(p, s.id);
      else if (s.type === 'box') removeBox(p, s.id);
      else if (!removeCorner(p, s.i)) A.toast('A room needs at least three corners.');
    });
  });
  for (const b of $('pl-wall').querySelectorAll('[data-opening]')) b.addEventListener('click', () => change((p) => { const o = addOpening(p, ed.sel.id, b.dataset.opening); ed.sel = { type: 'opening', id: o.id }; ed.key = `o:${o.id}:from`; }));
  $('pl-square').addEventListener('click', () => { const i = wallAt(), on = !ed.plan.walls[i].sq; change((p) => setSquare(p, i, on)); if (!on) A.toast('Drag either end of the wall to angle it.'); });
  $('pl-nook').addEventListener('click', () => { ed.key = null; change((p) => { addNook(p, wallAt(), true); ed.sel = null; }); A.toast('Added a nook. Drag its corners, or tap its walls to measure them.', 4500); });
  $('pl-bump').addEventListener('click', () => { ed.key = null; change((p) => { addNook(p, wallAt(), false); ed.sel = null; }); A.toast('Added a bump-in. Drag its corners, or tap its walls to measure them.', 4500); });
  $('pl-open').addEventListener('click', () => change((p) => { const w = p.walls[wallAt()]; w.open = !w.open; }));
  for (const b of $('pl-pieces').querySelectorAll('[data-box]')) b.addEventListener('click', () => change((p) => { const x = addBox(p, b.dataset.box); ed.sel = { type: 'box', id: x.id }; ed.key = null; }));

  $('pl-stage').addEventListener('change', () => { const on = $('pl-stage').checked; ed.key = null; ed.sel = on ? { type: 'stage' } : null; change((p) => setStage(p, on)); });
  $('pl-lines').addEventListener('click', () => { pick({ type: 'stage' }); $('pl-board').scrollIntoView({ block: 'nearest' }); });
  $('pl-rotate').addEventListener('click', () => { ed.key = null; ed.sel = null; ed.zoom = 1; ed.pan = { x: 0, y: 0 }; change(turnPlan); });
  $('pl-name').addEventListener('change', () => change((p) => { p.title = $('pl-name').value.trim(); }));
  $('pl-note').addEventListener('change', () => change((p) => { p.note = $('pl-note').value.trim(); }));
  $('pl-project').addEventListener('change', () => {
    const project = $('pl-project').value.trim();
    change((p) => { p.project = project; });
    for (const v of Object.values(ed.plan.vals)) if (v.entryId) A.setEntryProject(v.entryId, project);
    A.renderProjects();
  });
  $('pl-copy').addEventListener('click', () => {
    const p = JSON.parse(JSON.stringify(ed.plan));
    p.id = crypto.randomUUID(); p.at = p.updated = Date.now(); p.title = `${p.title || 'Plan'} copy`;
    for (const v of Object.values(p.vals)) v.entryId = ''; // the readings stay linked to the first plan
    if (savePlan(p)) { openPlan(p.id); A.toast('This is the copy. The first plan is unchanged.'); }
  });
  $('pl-delete').addEventListener('click', async () => {
    const id = ed.plan.id;
    if (!(await A.ask({ title: 'Delete this plan?', text: "This can't be undone. Its readings stay in History.", ok: 'Delete', danger: true }))) return;
    for (const v of Object.values(ed.plan.vals)) if (v.entryId) A.history.update(v.entryId, { plan: '' });
    plans.remove(id);
    Object.assign(ed, { plan: null, sel: null, key: null, undo: [] });
    A.toast('Plan deleted.');
    renderList();
  });
  $('pl-image').addEventListener('click', savePicture);
  $('pl-print').addEventListener('click', printPlan);
  $('pl-3d').addEventListener('click', start3d);

  $('pl-photo').addEventListener('click', choosePhoto);
  $('phdlg-file').addEventListener('change', async () => {
    const file = $('phdlg-file').files?.[0];
    $('phdlg-file').value = '';
    if (!file) return;
    $('phdlg').close();
    try { attach(await addPhotoFile(file, { title: `${ed.plan.title || 'Plan'}: ${wallName(ed.plan, wallAt())}`, project: ed.plan.project })); } catch (e) { A.toast(`Couldn't use that photo: ${e.message}`, 5000); }
  });
}

// ---------- photos on a wall ----------

const urls = [];
const freeUrls = () => { while (urls.length) URL.revokeObjectURL(urls.pop()); };
const thumb = (s) => { const u = URL.createObjectURL(s.thumb || s.image); urls.push(u); return u; };

async function renderWallPhotos(wall) {
  const box = $('pl-photos');
  box.innerHTML = '';
  if (!wall.photos.length) return;
  const found = (await Promise.all(wall.photos.map((id) => photoStore.get(id).catch(() => null)))).filter(Boolean);
  if (ed.sel?.id !== wall.id) return;
  box.innerHTML = found.map((s) => `<span class="wall-photo"><button type="button" data-see="${s.id}" aria-label="Open ${esc(s.title || 'photo')}"><img src="${thumb(s)}" alt="" width="96" height="72"></button><button type="button" class="btn small" data-off="${s.id}">Take off</button></span>`).join('');
  box.querySelectorAll('[data-see]').forEach((b) => b.addEventListener('click', () => openSheet(b.dataset.see)));
  box.querySelectorAll('[data-off]').forEach((b) => b.addEventListener('click', () => change((p) => { const w = p.walls.find((x) => x.id === wall.id); w.photos = w.photos.filter((x) => x !== b.dataset.off); })));
}

const attach = (photoId) => change((p) => { const w = p.walls[wallAt()]; if (w && !w.photos.includes(photoId)) w.photos.push(photoId); });

async function choosePhoto() {
  freeUrls();
  const list = await photoStore.list().catch(() => []);
  $('phdlg-list').innerHTML = list.slice(0, 60).map((s) => `<button type="button" data-use="${s.id}"><img src="${thumb(s)}" alt="" width="96" height="72"><span>${esc(s.title || 'Untitled photo')}</span></button>`).join('');
  $('phdlg-none').hidden = list.length > 0;
  $('phdlg-list').querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => { $('phdlg').close(); attach(b.dataset.use); }));
  $('phdlg').showModal();
}

// ---------- drawing an outline, freehand or over a picture ----------

function startDrawing(img, file) {
  if (dr.url) URL.revokeObjectURL(dr.url);
  Object.assign(dr, { on: true, pts: [], img, url: file ? URL.createObjectURL(file) : '', at: null });
  renderDrawing();
  window.scrollTo(0, 0);
}
function stopDrawing() { if (dr.url) URL.revokeObjectURL(dr.url); Object.assign(dr, { on: false, pts: [], img: null, url: '', at: null }); }

function drawSize() {
  const w = $('pl-paper').clientWidth || 340, max = window.innerHeight * 0.62;
  if (!dr.img) return { w, h: Math.round(Math.min(w, max)), k: w / (gridSize() * 20) };
  const h = Math.min(max, (w * dr.img.height) / dr.img.width);
  return { w, h: Math.round(h), k: w / (gridSize() * 20), iw: (h * dr.img.width) / dr.img.height };
}

function renderDrawing() {
  show('drawing');
  const n = dr.pts.length;
  $('pl-dr-guide').textContent = n === 0 ? (dr.img ? 'Tap each inside corner of the room on the picture, going round in order.' : 'Tap where each corner goes, going round in order. Sizes don’t matter yet.')
    : n < 3 ? 'Tap the next corner. Nearly straight lines are straightened for you.' : 'Keep going round, then tap the first corner again or Finish.';
  $('pl-dr-undo').disabled = !n;
  $('pl-dr-done').disabled = n < 3;
  drawDrawing();
}

function drawDrawing() {
  const { w, h, k, iw } = drawSize(), C = PLAN_COLORS, g = gridSize() * k, pts = dr.pts.map((p) => ({ x: p.x * w, y: p.y * w }));
  let grid = '';
  if (!dr.img) for (let i = 0; i <= Math.max(w, h) / g; i++) grid += `<path d="M${i * g} 0V${h}M0 ${i * g}H${w}" stroke="${C.grid}"/>`;
  const path = pts.map((p) => `${p.x} ${p.y}`).join('L');
  $('pl-paper').innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><rect width="${w}" height="${h}" fill="${C.paper}"/>${grid}${dr.img ? `<image href="${dr.url}" x="${(w - iw) / 2}" y="0" width="${iw}" height="${h}" opacity=".75"/>` : ''}
    ${pts.length > 1 ? `<path d="M${path}" fill="${pts.length > 2 ? 'rgba(244,194,27,.25)' : 'none'}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` : ''}
    ${pts.map((p, i) => `<circle cx="${p.x}" cy="${p.y}" r="${i ? 6 : 10}" fill="${i ? C.white : C.tape}" stroke="${C.ink}" stroke-width="2"/>`).join('')}</svg>`;
}

/** Straightens a line that is nearly square to the page. Points are fractions of the paper's width. */
function straighten(p, from, w) {
  const dx = Math.abs(p.x - from.x), dy = Math.abs(p.y - from.y);
  if (dy < dx * 0.12 || dy * w < 5) return { x: p.x, y: from.y };
  if (dx < dy * 0.12 || dx * w < 5) return { x: from.x, y: p.y };
  return p;
}

function bindDrawing() {
  $('pl-paper').addEventListener('click', (e) => {
    if (!dr.on) return;
    const r = $('pl-paper').getBoundingClientRect(), { w, k } = drawSize(), g = (gridSize() * k) / w;
    let p = { x: (e.clientX - r.left) / w, y: (e.clientY - r.top) / w };
    const first = dr.pts[0], last = dr.pts[dr.pts.length - 1];
    if (dr.pts.length >= 3 && Math.hypot(p.x - first.x, p.y - first.y) * w < 24) { finishDrawing(); return; }
    if (!dr.img) p = { x: Math.round(p.x / g) * g, y: Math.round(p.y / g) * g };
    if (last) {
      p = straighten(p, last, w);
      // Lines up with the first corner too, so the last wall comes out square.
      if (dr.pts.length >= 2 && dr.img) { if (p.x !== last.x && Math.abs(p.x - first.x) * w < 9) p.x = first.x; if (p.y !== last.y && Math.abs(p.y - first.y) * w < 9) p.y = first.y; }
      if (Math.hypot(p.x - last.x, p.y - last.y) * w < 8) return;
    }
    dr.pts.push(p);
    renderDrawing();
  });
  $('pl-dr-undo').addEventListener('click', () => { dr.pts.pop(); renderDrawing(); });
  $('pl-dr-done').addEventListener('click', finishDrawing);
  $('pl-dr-cancel').addEventListener('click', () => { stopDrawing(); renderList(); });
}

function finishDrawing() {
  const across = gridSize() * 20, plan = newPlan(dr.pts.map((p) => ({ x: p.x * across, y: p.y * across })), { title: freshTitle('Room'), project: A.settings.get().currentProject });
  if (!isSimple(plan.walls)) { A.toast('Those lines cross each other. Undo a corner or two and go round in order.', 5000); return; }
  if (!savePlan(plan)) return;
  stopDrawing();
  openPlan(plan.id);
  A.toast('Measure one wall and the rest scale to match.', 4500);
}

// ---------- pictures and paper ----------

async function shareFile(blob, name, title) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function savePicture() {
  const p = ed.plan, w = 1000, b = view(), h = Math.round(Math.max(600, Math.min(1400, (w * b.h) / b.w)));
  const url = URL.createObjectURL(new Blob([planSvg(p, A.fmt(), w, h, { margin: 60 })], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: w * 2, height: h * 2 });
    c.getContext('2d').drawImage(img, 0, 0, w * 2, h * 2);
    const blob = await new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('the browser refused'))), 'image/png'));
    await shareFile(blob, planFileName(p, 'png'), p.title);
  } catch (e) { A.toast(`Couldn't make the picture: ${e.message}`); } finally { URL.revokeObjectURL(url); }
}

function printPlan() {
  const p = ed.plan, f = A.fmt(), { scale, svg } = printSvg(p, f, imperial()), rows = planRows(p, f, { second: A.settings.get().showSecondUnit });
  const sub = [p.project, new Date(p.updated).toLocaleDateString(), p.note].filter(Boolean).join(' · ');
  const measured = rows.walls.every((r) => r.how !== 'not measured');
  const walls = `<table><thead><tr><th>#</th><th>Wall</th><th>Length</th></tr></thead><tbody>${rows.walls.map((r) => `<tr><td>${r.n}</td><td>${esc(r.name)}${r.how === 'measured' ? '' : ` <span class="p-muted">(${r.how})</span>`}</td><td class="p-val">${r.how === 'not measured' ? '~' : ''}${esc(r.value)}${r.other ? `<br><span class="p-muted">${esc(r.other)}</span>` : ''}</td></tr>`).join('')}</tbody></table>`;
  const things = rows.things.length ? `<table><thead><tr><th></th><th>Item</th><th>Size</th><th>Where</th></tr></thead><tbody>${rows.things.map((r) => `<tr><td>${r.n}</td><td>${esc(r.name)}</td><td class="p-val">${esc(r.value)}</td><td class="p-wrap">${esc(r.note)}</td></tr>`).join('')}</tbody></table>` : '';
  A.printRaw(`<div class="p-page p-plan"><h1>${esc(p.title || 'Room plan')}</h1>${sub ? `<p class="p-muted">${esc(sub)}</p>` : ''}
    <p class="p-scale"><strong>${scale.fits ? `Scale ${esc(scale.label)}` : 'Not to scale'}</strong>${scale.fits ? '. Print at 100%, not "fit to page", and check the bar with a ruler.' : ', because the room is too big for the page.'}${measured ? '' : ' Lengths with ~ are not measured yet.'}</p>
    <div class="p-drawing">${svg}</div><div class="p-tables">${walls}${things}<p class="p-muted">${totalsText(p, f).map(([k, v]) => `${esc(k)} ${esc(v)}`).join(' · ')}</p></div></div>`, `@page { size: ${scale.landscape ? 'landscape' : 'portrait'}; margin: 12mm; }`);
}

// ---------- 3D ----------

const v3 = { view: null };

function start3d() {
  if (checkPlan(ed.plan).broken) { A.toast('The walls cross each other, so there is no room to show yet. Check the lengths.', 5000); return; }
  $('p3').hidden = false;
  document.body.classList.add('live-open');
  $('p3-labels').checked = true;
  // A canvas keeps its first WebGL context, so each visit gets a fresh one.
  const old = $('p3-canvas'), canvas = old.cloneNode(); old.replaceWith(canvas);
  try {
    v3.view = open3d({ canvas, overlay: $('p3-overlay'), plan: ed.plan, fmt: A.fmt(), imperial: imperial(), onMode: (m) => {
      $('p3-turn').setAttribute('aria-pressed', String(m === 'turn')); $('p3-walk').setAttribute('aria-pressed', String(m === 'walk'));
      $('p3-pad').hidden = m !== 'walk';
      $('p3-hint').textContent = m === 'walk' ? 'Drag to look around. Hold the arrows to move, or use the arrow keys.' : 'Drag to turn the room. Pinch or scroll to zoom.';
    } });
  } catch (e) { stop3d(); A.toast(`3D didn't start: ${e.message}`, 6000); }
}
function stop3d() { v3.view?.stop(); v3.view = null; $('p3').hidden = true; document.body.classList.remove('live-open'); }

function bind3d() {
  $('p3-close').addEventListener('click', stop3d);
  $('p3-turn').addEventListener('click', () => v3.view?.setMode('turn'));
  $('p3-walk').addEventListener('click', () => v3.view?.setMode('walk'));
  $('p3-labels').addEventListener('change', () => v3.view?.setLabels($('p3-labels').checked));
  $('p3-save').addEventListener('click', async () => { try { await shareFile(await v3.view.picture(), planFileName(ed.plan, 'png').replace('plan', '3D'), ed.plan.title); } catch (e) { A.toast(`Couldn't save the picture: ${e.message}`); } });
  for (const b of $('p3-pad').querySelectorAll('[data-go]')) {
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); v3.view?.hold(b.dataset.go, true); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => v3.view?.hold(b.dataset.go, false));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && v3.view) stop3d(); });
}
