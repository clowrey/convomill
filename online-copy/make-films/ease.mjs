// ease.mjs - how things move in a film: the pointer, the typing, the scrolling, the camera. Pure: numbers in, one place for each picture out. Tests: test_film.mjs.
export const FPS = 60;
/** 0 to 1 without a jerk: it begins and ends standing still */
export const soft = (t) => { const v = Math.max(0, Math.min(1, t)); return v * v * v * (v * (6 * v - 15) + 10); };
export const frames = (seconds) => Math.max(1, Math.round(seconds * FPS));
/** how long a hand takes from a to b, seconds */
export const reach = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return d < 2 ? 0 : 0.34 + 0.75 * Math.min(1, d / 1500) + 0.12 * Math.min(1, d / 200); };
/** the pointer's way from a to b: a little bent, as a hand moves. One place for each picture, b the last one */
export function way(a, b, seconds = reach(a, b), bend = 0.07) {
  const n = frames(seconds), [dx, dy] = [b[0] - a[0], b[1] - a[1]], side = dx * dy >= 0 ? 1 : -1, m = [(a[0] + b[0]) / 2 - dy * bend * side, (a[1] + b[1]) / 2 + dx * bend * side];
  return seconds <= 0 ? [] : Array.from({ length: n }, (_v, i) => { const t = i === n - 1 ? 1 : soft((i + 1) / n), u = 1 - t; return [0, 1].map((k) => u * u * a[k] + 2 * u * t * m[k] + t * t * b[k]); });
}
/** when each letter is typed, in pictures from the beginning: a person's speed, not quite even, and the same each time */
export function typing(text, cps = 11) {
  let at = 0, seed = 7;
  return [...text].map((ch) => { seed = (seed * 16807) % 2147483647; at += FPS / cps * (0.72 + 0.56 * (seed / 2147483647)) * (ch === ' ' ? 1.35 : 1); return Math.round(at); });
}
/** the camera's way: from one look to another, or slowly round while something goes on. a, b: {az, el, half, p} */
export function looks(a, b, seconds, ease = soft) {
  const n = frames(seconds), mix = (x, y, t) => x + (y - x) * t;
  return Array.from({ length: n }, (_v, i) => { const t = i === n - 1 ? 1 : ease((i + 1) / n); return { az: mix(a.az, b.az, t), el: mix(a.el, b.el, t), half: a.half * (b.half / a.half) ** t, p: a.p.map((v, k) => mix(v, b.p[k], t)) }; });
}
/** how far something is under way, 0 to 1 for each picture: 1 where `on` says so, softly up to it and down from it within `round` seconds */
export function swell(on, round = 0.7) {
  const n = on.length, r = frames(round), far = new Array(n).fill(r);
  for (let i = 0, d = r; i < n; i += 1) { d = on[i] ? 0 : Math.min(r, d + 1); far[i] = d; }
  for (let i = n - 1, d = r; i >= 0; i -= 1) { d = on[i] ? 0 : Math.min(r, d + 1); far[i] = soft(1 - Math.min(far[i], d) / r); }
  return far;
}
/** the largest step between two pictures of a list of places */
export const largest = (list, d = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))) => list.reduce((m, v, i) => (i ? Math.max(m, d(v, list[i - 1])) : m), 0);
