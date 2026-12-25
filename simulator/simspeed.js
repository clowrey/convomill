// simspeed.js - SIM SPEED's scale and the space bar in SIMULATE.
//
// The slider runs 0-1000 with 100 % in the middle. The speed goes with the square of the distance
// from the middle (on a log scale), so the travel around 100 % is fine, single percents, and it gets
// coarser towards the ends: 0.1 % on the left, 10,000 % on the right.
export const SIM_MIN = 0.1;
export const SIM_MAX = 10000;
export const SNAP = 30;      // slider units to either side of 100 % that catch a drag (98 to 102 %)

// the round step for a speed: what a drag rounds to and an arrow key adds
const STEPS = [[1, 0.05], [2, 0.1], [10, 0.5], [150, 1], [300, 5], [500, 10], [2000, 50], [5000, 100], [Infinity, 500]];
const stepAt = (v) => STEPS.find(([below]) => v < below)[1];
const toStep = (v, q) => Math.max(SIM_MIN, Math.min(SIM_MAX, Number((Math.round(v / q) * q).toPrecision(4))));

export function simPctFromPos(p) {
  const u = (Math.max(0, Math.min(1000, p)) - 500) / 500;
  const v = 100 * Math.pow(u < 0 ? SIM_MIN / 100 : SIM_MAX / 100, u * u);
  return toStep(v, stepAt(v));
}
export function simPosFromPct(v) {
  if (!(v > SIM_MIN)) return 0;
  const w = Math.min(v, SIM_MAX) / 100;
  const u = Math.sqrt(Math.log(w) / Math.log(w < 1 ? SIM_MIN / 100 : SIM_MAX / 100));
  return Math.round(500 + (w < 1 ? -500 : 500) * u);
}
/** the next round speed up (dir 1) or down (dir -1) */
export function nextPct(v, dir) {
  const q = stepAt(dir < 0 ? v * (1 - 1e-6) : v);
  return toStep(v + dir * q, q);
}
/** where a dragged thumb goes: 100 % when it is close */
export const snapPos = (p) => (Math.abs(p - 500) <= SNAP ? 500 : p);

/** true when the space bar belongs to a field being typed in, not to the simulation */
export function typesSpace(el) {
  const tag = String(el?.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA' || el?.isContentEditable) return true;
  return tag === 'INPUT' && !['range', 'button', 'checkbox', 'radio'].includes(String(el.type || 'text').toLowerCase());
}
