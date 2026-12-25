// drawn_photo.mjs - photos of parts that nobody took: a plate on a sheet of paper on a bench, as a phone's camera would see it, reckoned ray by ray. For the tests of tracing a photo
// (test_photo_flat.mjs, test_photo_edges.mjs) and for the example picture. All sizes are known, so what is read from the picture can be held against them.
//   drawPhoto({w, h, part, thick, sheet, camera, light, noise, bend}) -> {w, h, data: RGBA, corners: where the sheet's corners are in it, see(p): where a place of the plan is, z up}
// part: a function (x, y) -> how far that is from the part's edge in mm, less than 0: in it. The plan's zero is the middle of the sheet.
import { bent } from '../../page/photo/photo_flat.js';

/** a chance that is the same every time */
export function dice(seed = 1) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// ------------------------------------------------------------------ shapes, as distances
export const disc = (x0, y0, d) => (x, y) => Math.hypot(x - x0, y - y0) - d / 2;
export const slab = (x0, y0, w, h, r = 0, turn = 0) => { const c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180); return (x, y) => { const u = Math.abs(c * (x - x0) + s * (y - y0)) - w / 2 + r, v = Math.abs(-s * (x - x0) + c * (y - y0)) - h / 2 + r; return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0) - r; }; };
export const without = (f, ...list) => (x, y) => Math.max(f(x, y), ...list.map((g) => -g(x, y)));
export const turned = (f, deg, by = [0, 0]) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return (x, y) => f(c * (x - by[0]) + s * (y - by[1]), -s * (x - by[0]) + c * (y - by[1])); };
/** a shape by the points of its outline, [[x, y], ...] */
export const many = (pts) => (x, y) => {
  let d = Infinity, hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [ax, ay] = pts[j], [bx, by] = pts[i], ux = bx - ax, uy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy)));
    d = Math.min(d, Math.hypot(x - ax - t * ux, y - ay - t * uy));
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit;
  }
  return hit ? -d : d;
};

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), step = (e0, e1, v) => { const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/** camera: {high: mm over the sheet, lean: degrees from straight above, way: to which side, turn: how the phone was turned, film: its lens, off: [x, y] what it looks at}. light: {uneven: 0 to 1, shadow: 0 to 1,
 *  way}. noise: of 255. fine: so many rays by so many in a pixel */
export function drawPhoto({ w = 1600, h = 1200, part = () => 1, thick = 0, sheet = [279.4, 215.9], sheetTurn = 0, camera = {}, light = {}, noise = 2, bend = 0, paint = [70, 74, 82], paper = [236, 234, 226], bench = [118, 92, 66], seed = 7, fine = 3 } = {}) {
  const { high = 420, lean = 0, way = 30, turn = 0, film = 26, off = [0, 0] } = camera, { uneven = 0, shadow = 0, way: sun = 40 } = light, f = film / 43.267 * Math.hypot(w, h), rad = Math.PI / 180, rnd = dice(seed);
  // where it stands, and its three axes: it looks at `off`
  const back = [Math.sin(lean * rad) * Math.cos(way * rad), Math.sin(lean * rad) * Math.sin(way * rad), Math.cos(lean * rad)], far = high / back[2], eye = [off[0] + back[0] * far, off[1] + back[1] * far, high];
  const up0 = [-Math.sin(turn * rad), Math.cos(turn * rad), 0], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const right = unit(cross(up0, back)), up = cross(back, right), S = [Math.cos(sheetTurn * rad), Math.sin(sheetTurn * rad)];
  const pic = { w, h }, see = ([x, y, z = 0]) => { const d = [x - eye[0], y - eye[1], z - eye[2]], along = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2], depth = -along(back); return bent(pic, bend, [w / 2 + f * along(right) / depth, h / 2 - f * along(up) / depth]); };
  const paperAt = slab(0, 0, sheet[0], sheet[1], 0, sheetTurn), cast = [Math.cos(sun * rad), Math.sin(sun * rad)], R2 = (w * w + h * h) / 4;
  const colour = (px, py) => {
    // the ray without the lens's bend
    const x0 = px - w / 2, y0 = py - h / 2, k = 1 + bend * (x0 * x0 + y0 * y0) / R2, u = x0 * k / f, v = -y0 * k / f, d = [0, 1, 2].map((i) => right[i] * u + up[i] * v - back[i]);
    const hit = (z) => { const t = (z - eye[2]) / d[2]; return [eye[0] + d[0] * t, eye[1] + d[1] * t]; };
    let c;
    const top = hit(thick), out = part(...top), far = out > 2 * thick + 6;          // (far from the part there is nothing of it to see)
    if (out < 0) c = mix(paint, [255, 255, 255], 0.04 * Math.sin(top[1] * 2.1 + Math.sin(top[0] * 0.13)) + 0.04);
    else {
      let wall = false;
      if (thick > 0 && !far) for (let q = 1; q < 6 && !wall; q += 1) wall = part(...hit(thick * (1 - q / 5.5))) < 0;
      const low = hit(0);
      if (wall) c = mix(paint, [0, 0, 0], 0.45);
      else {
        c = paperAt(...low) < 0 ? paper : mix(bench, [84, 64, 44], 0.5 + 0.5 * Math.sin(low[1] * 0.35 + 2 * Math.sin(low[0] * 0.02)));
        // the part's shadow on what lies under it, soft at its rim
        if (shadow && !far) { const l = 0.55 * thick + 1.5, s = part(low[0] + cast[0] * l, low[1] + cast[1] * l); c = mix(c, [18, 18, 26], shadow * (1 - step(-1.2 - 0.25 * thick, 1.6 + 0.3 * thick, s))); }
      }
    }
    const glow = 1 - uneven * step(-1, 1, (x0 * cast[0] + y0 * cast[1]) / (0.7 * Math.hypot(w, h) / 2));
    return c.map((q) => q * glow);
  };
  const row = [{}, {}, {}], once = (i, j) => { const r = row[(j + 3) % 3]; if (r.of !== j) { r.of = j; r.list = []; } return r.list[i + 1] || (r.list[i + 1] = colour(i + 0.5, j + 0.5)); };
  const data = new Uint8ClampedArray(w * h * 4), bell = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  for (let j = 0, o = 0; j < h; j += 1) for (let i = 0; i < w; i += 1, o += 4) {
    // (one ray where all beside it is alike, many at an edge)
    const c = [0, 0, 0], m = once(i, j), even = Math.max(...[once(i + 1, j), once(i, j + 1), once(i - 1, j), once(i, j - 1), once(i + 1, j + 1), once(i - 1, j - 1), once(i + 1, j - 1), once(i - 1, j + 1)].map((q) => Math.abs(q[0] - m[0]))) < 5;
    if (even) for (let n = 0; n < 3; n += 1) c[n] = m[n]; else for (let a = 0; a < fine; a += 1) for (let b = 0; b < fine; b += 1) { const q = colour(i + (a + 0.5) / fine, j + (b + 0.5) / fine); for (let n = 0; n < 3; n += 1) c[n] += q[n] / fine / fine; }
    const n0 = noise ? noise * bell() : 0;
    for (let n = 0; n < 3; n += 1) data[o + n] = c[n] + n0 + (noise ? 0.5 * noise * (rnd() - 0.5) : 0);
    data[o + 3] = 255;
  }
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => { const x = a * sheet[0] / 2, y = b * sheet[1] / 2; return see([S[0] * x - S[1] * y, S[1] * x + S[0] * y, 0]); });
  return { w, h, data, corners, see };
}

// ------------------------------------------------------------------ the parts of the tests, in mm. The numbers are known: PLATE is 6 x 4 in
const IN = 25.4;
export const PLATE = { w: 6 * IN, h: 4 * IN, r: 0.5 * IN, holes: [[-2.25, -1.25, 0.265625], [2.25, -1.25, 0.265625], [2.25, 1.25, 0.265625], [-2.25, 1.25, 0.265625], [0, 0, 1.5]].map((q) => q.map((v) => v * IN)), slot: [1.75, 0, 0.375, 1.25].map((v) => v * IN), pocket: [-1.75, 0, 0.75, 1, 0.125].map((v) => v * IN) };
export const plate = () => without(slab(0, 0, PLATE.w, PLATE.h, PLATE.r), ...PLATE.holes.map((q) => disc(...q)), slab(PLATE.slot[0], PLATE.slot[1], PLATE.slot[2], PLATE.slot[3], PLATE.slot[2] / 2), slab(...PLATE.pocket));
/** a gasket: four ears with a bolt each, straight lines from one to the next, and an opening. Its outline: lines and arcs that go over into each other */
export const GASKET = { ears: [[-52, 30, 11], [52, 30, 11], [44, -34, 11], [-44, -34, 11]], bolt: 8.5, opening: [0, -2, 62, 40, 9] };
export function gasket(g = GASKET) {
  const n = g.ears.length, c = (q) => g.ears[(q + n) % n], way = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2 + Math.asin((b[2] - a[2]) / Math.hypot(b[0] - a[0], b[1] - a[1]));
  const pts = g.ears.flatMap((q, i) => {
    const a = way(c(i - 1), q), b0 = way(q, c(i + 1)), b = a - ((((a - b0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
    return Array.from({ length: 41 }, (_v, k) => { const t = a + (b - a) * k / 40; return [q[0] + q[2] * Math.cos(t), q[1] + q[2] * Math.sin(t)]; });
  });
  return without(many(pts), ...g.ears.map(([x, y]) => disc(x, y, g.bolt)), slab(...g.opening));
}
