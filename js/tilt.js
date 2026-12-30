// Uses the phone as an angle gauge: laid flat along the measure, its tilt is the angle of the shot.

export const tiltAvailable = () => 'DeviceOrientationEvent' in globalThis;

/**
 * Degrees the phone's top edge points above level, from a deviceorientation event's beta. Flat on its
 * back is 0, top edge up is positive. Null when it's past upright or face down, where it means nothing.
 */
export const elevation = (beta) => (beta == null || Math.abs(beta) >= 90 ? null : beta);

/** Averages the last few readings, so a hand's shake doesn't show. */
export class Steady {
  constructor(size = 12) { this.size = size; this.v = []; }
  add(x) { this.v.push(x); if (this.v.length > this.size) this.v.shift(); return this.value(); }
  value() { return this.v.length ? this.v.reduce((a, b) => a + b, 0) / this.v.length : null; }
  /** True once the readings agree to within half a degree. */
  still() { return this.v.length === this.size && Math.max(...this.v) - Math.min(...this.v) <= 0.5; }
}

/**
 * Starts reading the tilt. onAngle(degrees or null, still) runs on every change.
 * Resolves to a function that stops it. Rejects when the phone has no tilt sensor or refuses it.
 */
export async function watchTilt(onAngle) {
  if (!tiltAvailable()) throw new Error("this device can't read its tilt");
  if (DeviceOrientationEvent.requestPermission && (await DeviceOrientationEvent.requestPermission()) !== 'granted') throw new Error('permission was refused');
  const steady = new Steady();
  return new Promise((resolve, reject) => {
    let started = false;
    const on = (e) => {
      if (e.beta == null) return;
      const a = elevation(e.beta);
      if (!started) { started = true; clearTimeout(timer); resolve(stop); }
      if (a == null) { steady.v = []; onAngle(null, false); return; }
      onAngle(steady.add(a), steady.still());
    };
    const stop = () => window.removeEventListener('deviceorientation', on);
    // Computers have the event but never send a real one.
    const timer = setTimeout(() => { stop(); reject(new Error('this device has no tilt sensor')); }, 1500);
    window.addEventListener('deviceorientation', on);
  });
}
