// AR: on Android phones with Google Play Services for AR, Chrome can find surfaces in the camera
// picture and keep points fixed in the room. Each reading is pinned where the ring in the middle of the
// screen meets a surface, and stays there as you walk around. Chrome doesn't give the page the camera
// picture in AR, so there's no object recognition, laser dot finding or snapshot here.
import { formatLength } from './units.js';

export async function arAvailable() {
  try { return !!(navigator.xr && (await navigator.xr.isSessionSupported('immersive-ar'))); } catch { return false; }
}

/** Where a point in the room lands on screen, or null when it's behind the phone. Matrices are column-major. */
export function project(pos, viewInverse, projection, width, height) {
  const mul = (m, v) => [0, 1, 2, 3].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2] + m[12 + i] * v[3]);
  const clip = mul(projection, mul(viewInverse, [pos.x, pos.y, pos.z, 1]));
  if (clip[3] <= 1e-6) return null;
  return { x: ((clip[0] / clip[3] + 1) / 2) * width, y: ((1 - clip[1] / clip[3]) / 2) * height };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function startAr({ fmt, onReading, onEnd, saveReading }) {
  const root = document.getElementById('ar');
  const pinsEl = document.getElementById('ar-pins');
  const ring = document.getElementById('ar-ring');
  const statusEl = document.getElementById('ar-status');
  pinsEl.innerHTML = '';
  root.hidden = false;
  let session;
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test', 'local', 'dom-overlay'], optionalFeatures: ['anchors'], domOverlay: { root },
    });
  } catch (e) { root.hidden = true; throw e; }
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { xrCompatible: true, alpha: true });
  await session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
  const local = await session.requestReferenceSpace('local');
  const viewer = await session.requestReferenceSpace('viewer');
  const hitSource = await session.requestHitTestSource({ space: viewer });
  let lastHit = null, lastPos = null, lastViewer = null;
  const pins = [];
  const status = (t) => { statusEl.textContent = t; };
  status('Move the phone slowly so it can find the floor and walls. Then put the ring on the laser dot and press the measure’s button.');

  onReading((mm, { typed = false, device = '' } = {}) => {
    saveReading(mm, typed, device);
    if (!lastHit || !lastPos) { status(`${formatLength(mm, fmt())} saved to History. Point the ring at a surface to pin the next one.`); return; }
    const pin = { mm, pos: { ...lastPos }, anchor: null };
    const el = document.createElement('div');
    el.className = 'ar-pin';
    el.innerHTML = `<span class="n">${pins.length + 1}</span>${esc(formatLength(mm, fmt()))}`;
    pinsEl.append(el);
    pin.el = el;
    pins.push(pin);
    lastHit.createAnchor?.().then((a) => { pin.anchor = a; }).catch(() => {});
    status(`${formatLength(mm, fmt())} pinned and saved to History.`);
  });

  const end = () => {
    hitSource.cancel?.();
    root.hidden = true;
    pinsEl.innerHTML = '';
    onEnd();
  };
  session.addEventListener('end', end);
  document.getElementById('ar-done').onclick = () => session.end();

  const onFrame = (t, frame) => {
    session.requestAnimationFrame(onFrame);
    const layer = session.renderState.baseLayer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pose = frame.getViewerPose(local);
    if (!pose) return;
    const view = pose.views[0];
    const W = root.clientWidth, H = root.clientHeight;
    const vi = view.transform.inverse.matrix, P = view.projectionMatrix;
    lastViewer = view.transform.position;
    const hits = frame.getHitTestResults(hitSource);
    lastHit = hits[0] || null;
    lastPos = lastHit ? lastHit.getPose(local)?.transform.position : null;
    if (lastPos) {
      const s = project(lastPos, vi, P, W, H);
      ring.hidden = !s;
      if (s) ring.style.transform = `translate(${s.x}px, ${s.y}px)`;
      const away = Math.hypot(lastPos.x - lastViewer.x, lastPos.y - lastViewer.y, lastPos.z - lastViewer.z) * 1000;
      ring.dataset.away = `${formatLength(away, fmt())} from the phone`;
    } else ring.hidden = true;
    for (const pin of pins) {
      if (pin.anchor && frame.trackedAnchors?.has(pin.anchor)) {
        const ap = frame.getPose(pin.anchor.anchorSpace, local);
        if (ap) pin.pos = ap.transform.position;
      }
      const s = project(pin.pos, vi, P, W, H);
      pin.el.hidden = !s;
      if (s) pin.el.style.transform = `translate(${s.x}px, ${s.y}px)`;
    }
  };
  session.requestAnimationFrame(onFrame);
}
