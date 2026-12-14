// Setup and how-to guide, shared by the shop apps (Tapeline, To-Do List, Inventory).
// No framework and no build step: openGuide() shows a dialog with one tab per section, and
// guideDocument() builds the same text as a printable page, which tools/guide-pdf.mjs turns
// into the downloadable PDF. The text itself lives in guide-data.js next to this file.
//
// A guide looks like:
//   { app, title, lead, pdf, storageKey, accent, onAccent, hint, footer,
//     sections: [{ key, tab, title, lead, steps: [[title, detail], ...] }] }
// Text may use **bold** and `code`; everything else is shown as typed.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');

function stepsHtml(section) {
  return `${section.lead ? `<p class="sg-lead">${md(section.lead)}</p>` : ''}
<ol class="sg-steps">${section.steps.map(([t, d]) => `<li><b>${md(t)}</b>${d ? `<span>${md(d)}</span>` : ''}</li>`).join('')}</ol>`;
}

const CSS = `
.sg-dlg{--sg-bg:#fff;--sg-ink:#1d2024;--sg-dim:#5b6268;--sg-line:#d9dde1;--sg-chip:#f1f3f5;
  position:fixed;inset:0;margin:auto;box-sizing:border-box;height:fit-content;
  border:0;border-radius:14px;padding:0;width:min(640px,calc(100vw - 24px));max-height:calc(100dvh - 24px);
  background:var(--sg-bg);color:var(--sg-ink);box-shadow:0 18px 60px rgba(0,0,0,.35);
  font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:left}
@media (prefers-color-scheme:dark){.sg-dlg{--sg-bg:#1f2226;--sg-ink:#eef0f2;--sg-dim:#a9b0b7;--sg-line:#3a3f45;--sg-chip:#2a2e33}}
.sg-dlg *{box-sizing:border-box}
.sg-dlg::backdrop{background:rgba(0,0,0,.55)}
.sg-dlg[open]{display:flex;flex-direction:column}
.sg-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 6px}
.sg-head h2{margin:0;font-size:1.2rem;line-height:1.25;font-weight:700;color:var(--sg-ink)}
.sg-x{flex:none;width:44px;height:44px;border-radius:10px;border:1px solid var(--sg-line);background:transparent;color:var(--sg-ink);font-size:1.4rem;line-height:1;cursor:pointer}
.sg-tabs{display:flex;gap:6px;flex-wrap:wrap;padding:6px 18px 10px;border-bottom:1px solid var(--sg-line)}
.sg-tabs button{min-height:40px;padding:0 14px;border-radius:999px;border:1px solid var(--sg-line);background:var(--sg-chip);color:var(--sg-ink);font:inherit;font-size:.92rem;font-weight:600;cursor:pointer}
.sg-tabs button[aria-selected="true"]{background:var(--sg-accent);border-color:var(--sg-accent);color:var(--sg-on-accent)}
.sg-body{overflow-y:auto;padding:12px 18px 6px;overscroll-behavior:contain}
.sg-body h3{margin:4px 0 6px;font-size:1.05rem;font-weight:700;color:var(--sg-ink)}
.sg-dlg p{margin:0 0 10px}
.sg-lead{margin:0 0 10px;color:var(--sg-dim)}
.sg-steps{margin:0;padding-left:1.4em;display:grid;gap:10px;list-style:decimal}
.sg-dlg b{font-weight:700}
.sg-steps li::marker{font-weight:700;color:var(--sg-dim)}
.sg-steps li>b{display:block;color:var(--sg-ink)}
.sg-steps span{color:var(--sg-dim)}
.sg-steps span b{color:var(--sg-ink)}
.sg-dlg code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.9em;background:var(--sg-chip);padding:1px 5px;border-radius:5px}
.sg-foot{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;align-items:center;padding:12px 18px 16px;border-top:1px solid var(--sg-line)}
.sg-foot a,.sg-foot button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border-radius:10px;font:inherit;font-weight:700;text-decoration:none;cursor:pointer;border:1px solid var(--sg-line);background:transparent;color:var(--sg-ink)}
.sg-foot .sg-go{background:var(--sg-accent);border-color:var(--sg-accent);color:var(--sg-on-accent)}
.sg-foot small{flex:1 1 160px;color:var(--sg-dim)}
`;

function addCss() {
  if (document.getElementById('sg-css')) return;
  const style = document.createElement('style');
  style.id = 'sg-css';
  style.textContent = CSS;
  document.head.appendChild(style);
}

function markSeen(guide) {
  try { localStorage.setItem(guide.storageKey, '1'); } catch { /* private window */ }
}

// Shows the guide. `tab` picks the section to open on (defaults to the first).
export function openGuide(guide, tab) {
  addCss();
  document.querySelector('.sg-dlg')?.remove();
  const keys = guide.sections.map((s) => s.key);
  let current = keys.includes(tab) ? tab : keys[0];
  const dlg = document.createElement('dialog');
  dlg.className = 'sg-dlg';
  dlg.style.setProperty('--sg-accent', guide.accent || '#2b6cb0');
  dlg.style.setProperty('--sg-on-accent', guide.onAccent || '#fff');
  dlg.setAttribute('aria-labelledby', 'sg-title');
  dlg.innerHTML = `
<div class="sg-head"><h2 id="sg-title">${md(guide.title)}</h2><button type="button" class="sg-x" aria-label="Close the guide">&times;</button></div>
<div class="sg-tabs" role="tablist">${guide.sections.map((s) => `<button type="button" role="tab" data-k="${esc(s.key)}">${md(s.tab)}</button>`).join('')}</div>
<div class="sg-body" role="tabpanel" tabindex="0"></div>
<div class="sg-foot"><small>${md(guide.hint || 'Open this again any time from the **Guide** button.')}</small>
<a class="sg-dl" href="${esc(guide.pdf)}" download>Download (PDF)</a>
<button type="button" class="sg-go sg-close">Got it</button></div>`;
  const body = dlg.querySelector('.sg-body');
  const show = (k) => {
    current = k;
    const s = guide.sections.find((x) => x.key === k);
    body.innerHTML = `<h3>${md(s.title)}</h3>${stepsHtml(s)}`;
    body.scrollTop = 0;
    dlg.querySelectorAll('.sg-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === k)));
  };
  dlg.querySelector('.sg-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (b) show(b.dataset.k);
  });
  const close = () => { markSeen(guide); dlg.close(); };
  dlg.querySelector('.sg-x').addEventListener('click', close);
  dlg.querySelector('.sg-close').addEventListener('click', close);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('cancel', () => markSeen(guide));
  dlg.addEventListener('close', () => { markSeen(guide); dlg.remove(); });
  document.body.appendChild(dlg);
  show(current);
  dlg.showModal();
  return dlg;
}

// Opens the guide the first time someone uses the app in this browser.
export function autoOpenGuide(guide, tab) {
  let seen = false;
  try { seen = localStorage.getItem(guide.storageKey) === '1'; } catch { seen = true; }
  if (!seen) openGuide(guide, tab);
}

// The whole guide as one printable page, for the PDF.
export function guideDocument(guide, extra = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(guide.title)}</title>
<style>
@page{size:Letter;margin:.6in .65in}
body{font:11.5pt/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#1d2024;margin:0}
h1{font-size:22pt;margin:0 0 4pt;border-bottom:4pt solid ${guide.accent || '#2b6cb0'};padding-bottom:6pt}
.intro{color:#4a5157;margin:6pt 0 14pt}
h2{font-size:14pt;margin:16pt 0 4pt;break-after:avoid}
.sg-lead{color:#4a5157;margin:0 0 6pt}
.sg-steps{margin:0;padding-left:1.4em}
.sg-steps li{margin:0 0 6pt;break-inside:avoid}
.sg-steps li>b{display:block}
.sg-steps span{color:#3b4247}
code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em;background:#f1f3f5;padding:0 3pt;border-radius:3pt}
.foot{margin-top:18pt;color:#6b7278;font-size:9pt;border-top:1px solid #d9dde1;padding-top:6pt}
</style></head><body>
<h1>${md(guide.title)}</h1>
<p class="intro">${md(guide.lead)}</p>
${guide.sections.map((s) => `<section><h2>${md(s.title)}</h2>${stepsHtml(s)}</section>`).join('\n')}
<p class="foot">${md(extra || guide.footer || '')}</p>
</body></html>`;
}
