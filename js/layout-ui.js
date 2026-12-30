// The Mark out screen on the Tools tab: set up a run of marks, then slide the measure until it says
// you're on each one. app.js hands in what it shares through initLayout. The run is kept in settings,
// so reloading the page doesn't lose your place.
import { formatLength, parseLength, spoken, UNITS } from './units.js';
import { DEFAULT_PLAN, ENDS, layoutMarks, guide, nextMark, layoutSvg } from './layout.js';

let A;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const TOLERANCES = {
  imperial: [[1.5875, '1/16"'], [3.175, '1/8"'], [6.35, '1/4"'], [12.7, '1/2"']],
  metric: [[1, '1 mm'], [2, '2 mm'], [3, '3 mm'], [5, '5 mm'], [10, '10 mm']],
};
/** The length boxes: which part of the plan each one fills, and whether it can be left empty. */
const LENGTHS = { 'lo-space': 'space', 'lo-width': 'width', 'lo-start': 'start', 'lo-every': 'every', 'lo-first': 'first' };

let open = false;
let plan = { ...DEFAULT_PLAN };
let run = null; // { target, done: Set, at } while marking
let aim = 'lo-space'; // the length box the next reading fills

export const layoutOpen = () => open;

const imperial = () => UNITS.find((u) => u.id === A.fmt().unit)?.imperial ?? true;
const show = (mm) => formatLength(mm, A.fmt());
/** Distances left to move are shown to at least 1/16", whatever the rounding setting, so a miss never reads as 0. */
const fine = () => { const f = A.fmt(); return { ...f, fraction: Math.max(16, f.fraction), decimals: Math.max(2, f.decimals) }; };

export function initLayout(shared) {
  A = shared;
  const saved = A.settings.get().layout;
  if (saved?.plan) {
    plan = { ...DEFAULT_PLAN, ...saved.plan };
    if (saved.run && !layoutMarks(plan).problem) run = { target: saved.run.target, done: new Set(saved.run.done), at: null };
  }
  $('lo-ends').innerHTML = ENDS.map((e) => `<option value="${e.id}">${esc(e.label)}</option>`).join('');
  $('lo-back').addEventListener('click', () => { open = false; A.renderTools(); });
  for (const mode of ['even', 'step']) $(`lo-m-${mode}`).addEventListener('click', () => { plan.mode = mode; aim = mode === 'even' ? 'lo-space' : 'lo-every'; keep(); fillForm(); renderLayout(); });
  for (const [id, key] of Object.entries(LENGTHS)) {
    $(id).addEventListener('focus', () => { aim = id; renderAim(); });
    $(id).addEventListener('change', () => {
      const raw = $(id).value.trim();
      const mm = raw === '' ? (key === 'width' || key === 'start' ? 0 : null) : parseZero(raw);
      if (raw !== '' && mm == null) { A.toast(`Type a length like ${imperial() ? `6' 9 1/4"` : '2.35'}.`); return; }
      plan[key] = mm; keep(); fillForm(); renderLayout();
    });
  }
  for (const [id, key] of [['lo-count', 'count'], ['lo-stepcount', 'stepCount']]) $(id).addEventListener('input', () => { plan[key] = Number($(id).value || NaN); keep(); renderLayout(); });
  $('lo-ends').addEventListener('change', () => { plan.ends = $('lo-ends').value; keep(); renderLayout(); });
  $('lo-points').addEventListener('change', () => { plan.points = $('lo-points').value; keep(); renderLayout(); });
  $('lo-tol').addEventListener('change', () => { plan.tolerance = Number($('lo-tol').value); keep(); renderLayout(); });
  $('lo-go').addEventListener('click', () => { run = { target: 0, done: new Set(), at: null }; keep(); renderLayout(); window.scrollTo(0, 0); });
  $('lo-edit').addEventListener('click', async () => {
    if (run.done.size && !(await A.ask({ title: 'Change the plan?', text: 'The marks you have ticked off start again.', ok: 'Change it' }))) return;
    run = null; keep(); fillForm(); renderLayout();
  });
  $('lo-next').addEventListener('click', () => {
    const { marks } = layoutMarks(plan);
    run.done.add(run.target);
    const n = nextMark(marks.length, run.done, run.target);
    run.target = n; run.at = null;
    keep(); renderLayout();
  });
  $('lo-print').addEventListener('click', () => {
    const s = A.settings.get();
    const at = Date.now();
    A.openPrint(layoutMarks(plan).marks.map((m) => ({ tool: 'DISTANCE', inputs: [m.mm], typed: [], label: m.label, note: '', project: s.currentProject, device: '', at })), { title: s.currentProject ? `${s.currentProject}: marks` : 'Marks' });
  });
  $('lo-type').addEventListener('submit', (e) => {
    e.preventDefault();
    const mm = parseZero($('lo-type-input').value);
    if (mm == null) { A.toast('Type a length.'); return; }
    $('lo-type-input').value = '';
    layoutReading(mm);
  });
}

/** Like parseLength, but 0 is a fine answer here. */
const parseZero = (t) => parseLength(t, A.fmt().unit);

const keep = () => A.settings.set({ layout: { plan, run: run && { target: run.target, done: [...run.done] } } });

export function openLayout() { open = true; if (!run) fillForm(); A.renderTools(); window.scrollTo(0, 0); }

function fillForm() {
  for (const [id, key] of Object.entries(LENGTHS)) $(id).value = plan[key] ? show(plan[key]) : plan[key] === 0 && key === 'first' ? '0' : '';
  $('lo-count').value = plan.count || ''; $('lo-stepcount').value = plan.stepCount || '';
  $('lo-ends').value = plan.ends; $('lo-points').value = plan.points;
}

function renderAim() {
  for (const id of Object.keys(LENGTHS)) $(id).classList.toggle('aim', id === aim);
}

export function renderLayout() {
  if (!open) return;
  const r = layoutMarks(plan);
  if (r.problem) run = null;
  $('lo-setup').hidden = !!run;
  $('lo-run').hidden = !run;
  if (run) renderRun(r); else renderSetup(r);
}

function renderSetup(r) {
  for (const mode of ['even', 'step']) { $(`lo-m-${mode}`).setAttribute('aria-pressed', String(plan.mode === mode)); $(`lo-f-${mode}`).hidden = plan.mode !== mode; }
  $('lo-points-wrap').hidden = !plan.width;
  renderAim();
  const list = TOLERANCES[imperial() ? 'imperial' : 'metric'];
  const best = list.reduce((a, b) => (Math.abs(b[0] - plan.tolerance) < Math.abs(a[0] - plan.tolerance) ? b : a));
  $('lo-tol').innerHTML = list.map((t) => `<option value="${t[0]}"${t === best ? ' selected' : ''}>${esc(t[1])}</option>`).join('');
  plan.tolerance = best[0];
  $('lo-go').disabled = $('lo-print').disabled = !!r.problem;
  $('lo-summary').innerHTML = r.problem ? `<div class="other">${esc(r.problem)}</div>`
    : `<div class="main">${esc(show(r.gap))}</div><div class="other">${plan.mode === 'step' ? 'from mark to mark' : plan.width ? 'clear between items' : 'between marks'}</div>`;
  $('lo-preview').innerHTML = r.problem ? '' : layoutSvg(r);
  $('lo-marks').innerHTML = r.problem ? '' : r.marks.map((m, i) => `<li><span class="n">${i + 1}</span><span class="name">${esc(m.label)}</span><span class="v">${esc(show(m.mm))}</span></li>`).join('');
}

function renderRun(r) {
  const t = run.target == null ? null : r.marks[run.target];
  const g = t && run.at != null ? guide(run.at, t.mm, plan.tolerance) : null;
  $('lo-which').textContent = t ? `${t.label} · ${run.done.size} of ${r.marks.length} done` : `${r.marks.length} of ${r.marks.length} done`;
  $('lo-target').textContent = t ? show(t.mm) : 'All marked';
  const card = $('lo-guide');
  card.dataset.state = !t ? 'on' : g?.state || 'wait';
  card.innerHTML = !t ? '<strong>Finished</strong><span>Every mark is ticked off.</span>'
    : !g ? '<strong>Take a reading</strong><span>Aim at the wall you are measuring from.</span>'
    : g.state === 'on' ? `<strong>On the mark</strong><span>Reading ${esc(show(run.at))}</span>`
    : `<strong><span aria-hidden="true">${g.state === 'closer' ? '←' : '→'}</span> ${esc(formatLength(g.by, fine()))} ${g.state === 'closer' ? 'closer' : 'farther'}</strong><span>${g.state === 'closer' ? 'Move the measure toward the wall.' : 'Move the measure away from the wall.'} Reading ${esc(show(run.at))}</span>`;
  $('lo-drawing').innerHTML = layoutSvg(r, { target: run.target, done: run.done, at: run.at });
  $('lo-next').hidden = $('lo-type').hidden = !t;
  $('lo-next').className = g?.state === 'on' ? 'btn go' : 'btn';
  $('lo-edit').textContent = t ? 'Change the plan' : 'New plan';
  $('lo-list').innerHTML = r.marks.map((m, i) => `<li class="${i === run.target ? 'next' : ''}"><span class="n">${run.done.has(i) ? '✓' : i + 1}</span><span class="name">${esc(m.label)}</span><span class="v">${esc(show(m.mm))}</span><button class="btn small" type="button" data-go="${i}"${i === run.target ? ' disabled' : ''}>${run.done.has(i) ? 'Redo' : 'Go to'}</button></li>`).join('');
  $('lo-list').querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
    run.target = Number(b.dataset.go); run.done.delete(run.target); run.at = null; keep(); renderLayout(); window.scrollTo(0, 0);
  }));
}

/** A reading while this screen is open. Returns { say, on } for app.js to speak and buzz, so it can be used without looking. */
export function layoutReading(mm) {
  if (!run) {
    const key = LENGTHS[aim];
    plan[key] = mm;
    keep(); fillForm(); renderLayout();
    return { say: null, on: false };
  }
  const { marks } = layoutMarks(plan);
  if (run.target == null) return { say: null, on: false };
  run.at = mm;
  renderLayout();
  const g = guide(mm, marks[run.target].mm, plan.tolerance);
  return { say: g.state === 'on' ? 'On the mark' : `${spoken(g.by, fine())} ${g.state}`, on: g.state === 'on' };
}
