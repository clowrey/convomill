// photo_flat.js - how a photo of a part becomes a true plan: where a point of the picture lies on the table, in millimetres. Only reckoning, no page (tested with node --test:
// test_photo_flat.mjs). A map says it: {how, pic, H: the plan's numbers to the picture's, bend, high, lean}; the plan has X to the right, Y up, its zero in the middle of the sheet.
//   homography(from, to)            the 3 x 3 numbers that take four places (or more) to four others, as a picture taken at an angle does
//   byLine(pic, p, q, mm)           quickest: two points and how far they are apart. True only for a picture taken straight from above
//   bySheet(pic, quad, size, more)  exact: the four corners of a sheet whose sides are known. more: {bend, focal, far, thick}
//   whichSheet(pic, quad, focal)    Letter or A4, and which way it lies
//   toPlan(map, p), toPicture(map, q)
//   bendOf(pic, sides)              how the lens bends lines, by the sheet's own four edges
// The part's face stands above the paper, so it is nearer to the camera and looks bigger. The four corners say where the camera was as soon as its focal length is known (a phone
// writes it into the picture), or how far away it was: with that the plan is laid as high as the part is thick (`thick`), also for a picture taken at an angle.

export const SHEETS = [['letter', 'Letter, 11 \u00d7 8.5 in', 279.4, 215.9], ['a4', 'A4, 297 \u00d7 210 mm', 297, 210], ['legal', 'Legal, 14 \u00d7 8.5 in', 355.6, 215.9], ['a3', 'A3, 420 \u00d7 297 mm', 420, 297], ['a5', 'A5, 210 \u00d7 148 mm', 210, 148]];
/** an ordinary phone's lens, as long as nobody knows better: the focal length on small film, in mm; and what that is in pixels. 43.27: small film from corner to corner */
export const PHONE = 26, FILM = 43.267;
export const focalOf = (pic, film = 0) => (film > 0 ? film : PHONE) / FILM * Math.hypot(pic.w, pic.h);

// ------------------------------------------------------------------ 3 x 3 numbers, row after row
export const times3 = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
export function inverse3(m) {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (!(Math.abs(det) > 1e-300)) return null;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
}
export const apply3 = (m, [x, y]) => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };
/** the answer of n equations, by elimination; null: there is none */
export function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c += 1) {
    let p = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r += 1) if (r !== c) { const k = M[r][c] / M[c][c]; if (k) for (let q = c; q <= n; q += 1) M[r][q] -= k * M[c][q]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
/** moved and scaled so that numbers of all sizes are reckoned equally well */
function evened(pts) {
  const n = pts.length, c = [0, 1].map((k) => pts.reduce((s, p) => s + p[k], 0) / n), d = pts.reduce((s, p) => s + Math.hypot(p[0] - c[0], p[1] - c[1]), 0) / n || 1, k = Math.SQRT2 / d;
  return { T: [k, 0, -k * c[0], 0, k, -k * c[1], 0, 0, 1], pts: pts.map((p) => [k * (p[0] - c[0]), k * (p[1] - c[1])]) };
}
/** four places or more to as many others; of more than four the best for all. null: they lie in a line */
export function homography(from, to) {
  const a = evened(from), b = evened(to), A = Array.from({ length: 8 }, () => Array(8).fill(0)), v = Array(8).fill(0);
  a.pts.forEach(([x, y], i) => {
    const [u, w] = b.pts[i];
    for (const [row, one] of [[[x, y, 1, 0, 0, 0, -u * x, -u * y], u], [[0, 0, 0, x, y, 1, -w * x, -w * y], w]]) for (let r = 0; r < 8; r += 1) { v[r] += row[r] * one; for (let c = 0; c < 8; c += 1) A[r][c] += row[r] * row[c]; }
  });
  const h = solve(A, v);
  return h && times3(inverse3(b.T), times3([...h, 1], a.T));
}

// ------------------------------------------------------------------ the lens
// A point's place without the bend: its way from the middle times 1 + bend * (that way, as a part of the way to the corner) squared
const half = (pic) => Math.hypot(pic.w, pic.h) / 2;
export function straight(pic, bend, p) {
  if (!bend) return p;
  const x = p[0] - pic.w / 2, y = p[1] - pic.h / 2, r = half(pic), k = 1 + bend * (x * x + y * y) / (r * r);
  return [pic.w / 2 + x * k, pic.h / 2 + y * k];
}
/** and back again */
export function bent(pic, bend, p) {
  if (!bend) return p;
  const x = p[0] - pic.w / 2, y = p[1] - pic.h / 2, r = half(pic), u = Math.hypot(x, y) / r;
  let d = u;
  for (let i = 0; i < 6; i += 1) { const f = d * (1 + bend * d * d) - u, g = 1 + 3 * bend * d * d; if (Math.abs(g) < 0.2) break; d -= f / g; }
  const k = u > 1e-12 ? d / u : 1;
  return [pic.w / 2 + x * k, pic.h / 2 + y * k];
}
/** the line through points: {c, d: along it, off: how far they are from it in the mean} */
export function lineThrough(pts) {
  const n = pts.length, c = [0, 1].map((k) => pts.reduce((s, p) => s + p[k], 0) / n);
  let xx = 0, xy = 0, yy = 0;
  for (const p of pts) { const x = p[0] - c[0], y = p[1] - c[1]; xx += x * x; xy += x * y; yy += y * y; }
  const a = Math.atan2(2 * xy, xx - yy) / 2, small = (xx + yy) / 2 - Math.hypot((xx - yy) / 2, xy);
  return { c, d: [Math.cos(a), Math.sin(a)], off: Math.sqrt(Math.max(0, small) / n) };
}
/** How the lens bends lines, by edges that are straight in truth: sides, a list of points along each. {bend, off: how far the points are from straight lines then, was: before} */
export function bendOf(pic, sides) {
  const list = sides.filter((s) => s.length > 11), off = (k) => Math.sqrt(list.reduce((n, s) => n + lineThrough(s.map((p) => straight(pic, k, p))).off ** 2, 0) / Math.max(1, list.length));
  if (list.length < 2) return { bend: 0, off: 0, was: 0 };
  let [lo, hi] = [-0.25, 0.25];
  for (let i = 0; i < 40; i += 1) { const a = lo + 0.382 * (hi - lo), b = lo + 0.618 * (hi - lo); if (off(a) < off(b)) hi = b; else lo = a; }
  const bend = (lo + hi) / 2, now = off(bend), was = off(0);
  // (what is hardly better is noise, or a sheet that does not lie flat)
  return was - now > 0.05 && now < 0.8 * was ? { bend, off: now, was } : { bend: 0, off: was, was };
}

// ------------------------------------------------------------------ where the camera was
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], crossed = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** H: plan (mm) to picture, f: the focal length in pixels. {r1, r2, r3: the plan's axes as the camera sees them, t, high: how high it was over the sheet, under: the place right under it, lean: how far from straight above, degrees} */
export function cameraOf(pic, H, f) {
  const K1 = [1 / f, 0, -pic.w / 2 / f, 0, 1 / f, -pic.h / 2 / f, 0, 0, 1], M = times3(K1, H), col = (c) => [M[c], M[3 + c], M[6 + c]];
  const [a, b, c] = [col(0), col(1), col(2)], k = 2 / (Math.hypot(...a) + Math.hypot(...b)) * (c[2] < 0 ? -1 : 1), r1 = a.map((v) => v * k), r2 = b.map((v) => v * k), t = c.map((v) => v * k), z = crossed(r1, r2), l = Math.hypot(...z) || 1, r3 = z.map((v) => v / l);
  return { r1, r2, r3, t, high: -dot(r3, t), under: [-dot(r1, t), -dot(r2, t)], lean: Math.acos(Math.min(1, Math.abs(r3[2]))) * 180 / Math.PI, odd: Math.abs(Math.log(Math.hypot(...a) / Math.hypot(...b))) + Math.abs(dot(a, b)) / (Math.hypot(...a) * Math.hypot(...b)) };
}
/** the plan's map for a plane that lies `up` over the sheet */
export function raised(pic, H, f, up) {
  if (!up) return H;
  const { r1, r2, r3, t } = cameraOf(pic, H, f), q = t.map((v, i) => v + up * r3[i]), M = [r1[0], r2[0], q[0], r1[1], r2[1], q[1], r1[2], r2[2], q[2]];
  return times3([f, 0, pic.w / 2, 0, f, pic.h / 2, 0, 0, 1], M);
}
/** the focal length with which the camera was `far` over the sheet */
function focalFor(pic, H, far) {
  const d = Math.hypot(pic.w, pic.h);
  let [lo, hi] = [0.25 * d, 12 * d];
  for (let i = 0; i < 50; i += 1) { const f = Math.sqrt(lo * hi); if (cameraOf(pic, H, f).high < far) lo = f; else hi = f; }
  return Math.sqrt(lo * hi);
}

// ------------------------------------------------------------------ the maps
const wide = (q) => { let a = 0; for (let i = 0; i < 4; i += 1) { const [p, n] = [q[i], q[(i + 1) % 4]]; a += p[0] * n[1] - p[1] * n[0]; } return a / 2; };
/** four corners in the order the plan has them: upper left, upper right, lower right, lower left as they are seen in the picture. null: they do not make a sheet */
export function ordered(quad) {
  const c = [0, 1].map((k) => quad.reduce((s, p) => s + p[k], 0) / 4), round = [...quad].sort((p, q) => Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(q[1] - c[1], q[0] - c[0]));
  for (let i = 0; i < 4; i += 1) { const [p, q, r] = [round[i], round[(i + 1) % 4], round[(i + 2) % 4]]; if ((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) <= 1e-6) return null; }
  // the one that begins the side that is most like an upper one
  let best = 0, least = Infinity;
  for (let i = 0; i < 4; i += 1) { const [p, q] = [round[i], round[(i + 1) % 4]], turn = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0])); if (turn < least) { least = turn; best = i; } }
  return [0, 1, 2, 3].map((i) => round[(best + i) % 4]);
}
const planOf = ([w, h]) => [[-w / 2, h / 2], [w / 2, h / 2], [w / 2, -h / 2], [-w / 2, -h / 2]];

/** pic: {w, h} of the picture. Two points and how far they are apart in mm */
export function byLine(pic, p, q, mm) {
  const px = Math.hypot(p[0] - q[0], p[1] - q[1]), k = px / mm;
  if (!(px > 2) || !(mm > 0)) return null;
  return { how: 'line', pic: { w: pic.w, h: pic.h }, bend: 0, H: [k, 0, pic.w / 2, 0, -k, pic.h / 2, 0, 0, 1], high: 0, under: [0, 0], lean: 0 };
}
/** the corners of a sheet, size: [its side along the upper edge, the other], in mm. thick: how far the part's face is over it; focal: the lens as on small film, 0: not known; far: how far away
 *  the camera was, 0: not known. null: these are no four corners of a sheet */
export function bySheet(pic, quad, size, { bend = 0, focal = 0, far = 0, thick = 0 } = {}) {
  const q = ordered(quad.map((p) => straight(pic, bend, p)));
  if (!q || !(size[0] > 0 && size[1] > 0) || Math.abs(wide(q)) < 100) return null;
  const H = homography(planOf(size), q);
  if (!H) return null;
  const f = far > 0 ? focalFor(pic, H, far) : focalOf(pic, focal), cam = cameraOf(pic, H, f);
  return { how: 'sheet', pic: { w: pic.w, h: pic.h }, bend, H: raised(pic, H, f, thick), high: cam.high, under: cam.under, lean: cam.lean, known: far > 0 || focal > 0, size, odd: cam.odd };
}
/** which of the usual sheets it is by the way it looks: {id, size: [along the upper edge, the other], sure}. A sheet that is no such one has the one that is nearest */
export function whichSheet(pic, quad, focal = 0, bend = 0) {
  const q = ordered(quad.map((p) => straight(pic, bend, p)));
  if (!q) return null;
  const list = SHEETS.slice(0, 3).flatMap(([id, , a, b]) => [[a, b], [b, a]].map((size) => { const H = homography(planOf(size), q); return { id, size, odd: H ? cameraOf(pic, H, focalOf(pic, focal)).odd : 9 }; })).sort((a, b) => a.odd - b.odd);
  const next = list.find((s) => s.id !== list[0].id);
  return { ...list[0], sure: list[0].odd < 0.035 && next.odd > 2 * list[0].odd };
}
/** the other sheets that look just like this one: they have the same proportions */
export const sameLook = (id) => { const s = SHEETS.find((q) => q[0] === id); return s ? SHEETS.filter((q) => q !== s && Math.abs(q[2] / q[3] - s[2] / s[3]) < 0.02) : []; };
/** How far away the phone was, held against the sheet (o: as asPhoto() of next_photo.js has it): words when the two do not go together, else ''. t(mm): a length in words */
export function distanceSays(pic, quad, o, t) {
  const bare = { bend: o.bend, focal: pic.focal }, map = o.how === 'sheet' && bySheet(pic, quad, o.size, bare);
  if (!map) return '';
  const off = o.far > 0 ? o.far / map.high : 1, other = SHEETS.find(([id, , a, b]) => id !== o.sheet && Math.abs(a / b - Math.max(...o.size) / Math.min(...o.size)) < 0.02 && Math.abs(a / Math.max(...o.size) / off - 1) < 0.13);
  if (Math.abs(Math.log(off)) > 0.2) return `With this sheet the phone was ${t(map.high)} away, not ${t(o.far)}. ${other ? `With ${other[1].split(',')[0]} it fits.` : 'Is it another sheet?'} Check it by one size that you know.`;
  return !(o.far > 0) && (map.high < 150 || map.high > 1000) ? `Was the phone really ${t(map.high)} away? If not, it is another sheet. Check it by one size that you know.` : '';
}
export const toPicture = (map, p) => bent(map.pic, map.bend, apply3(map.H, p));
export const toPlan = (map, p) => apply3(inverse3(map.H), straight(map.pic, map.bend, p));
/** how much bigger the face of a part looks that is so thick, in percent, when nobody takes that into account */
export const looksBigger = (high, thick) => (high > thick && thick > 0 ? 100 * (high / (high - thick) - 1) : 0);

/** the part of the plan that the picture shows, and in how fine a raster it is worth being drawn: {x0, y1: its upper left corner, s: pixels a mm, w, h} */
export function rasterFor(map, most = 1600) {
  const { pic } = map, corners = [[0, 0], [pic.w, 0], [pic.w, pic.h], [0, pic.h]].map((p) => toPlan(map, p));
  // (what lies behind the horizon of a picture taken from the side comes out on the other side)
  const seen = corners.every((p) => p.every(Number.isFinite) && map.H[6] * p[0] + map.H[7] * p[1] + map.H[8] > 0);
  let b = [0, 1].flatMap((k) => [Math.min(...corners.map((p) => p[k])), Math.max(...corners.map((p) => p[k]))]);
  if (map.how === 'sheet') {
    const [w, h] = map.size.map((v) => 0.56 * v), out = [-w, w, -h, h];
    b = seen ? [Math.max(b[0], out[0]), Math.min(b[1], out[1]), Math.max(b[2], out[2]), Math.min(b[3], out[3])] : out;
  }
  const [x0, x1, y0, y1] = b, mid = [(x0 + x1) / 2, (y0 + y1) / 2], [a, c, d] = [mid, [mid[0] + 1, mid[1]], [mid[0], mid[1] + 1]].map((p) => toPicture(map, p));
  const s = Math.min(1.1 * Math.max(Math.hypot(c[0] - a[0], c[1] - a[1]), Math.hypot(d[0] - a[0], d[1] - a[1])), most / Math.max(x1 - x0, y1 - y0));
  return { x0, y1, s, w: Math.max(8, Math.round((x1 - x0) * s)), h: Math.max(8, Math.round((y1 - y0) * s)) };
}
/** a place in that raster in the plan, and back; a pixel's middle is at .5 */
export const fromRaster = (r, [x, y]) => [r.x0 + x / r.s, r.y1 - y / r.s];
export const inRaster = (r, [x, y]) => [(x - r.x0) * r.s, (r.y1 - y) * r.s];
/** The picture (RGBA, pic.w by pic.h) drawn anew as it would be seen from straight above */
export function flatten(map, data, r) {
  const { w, h } = map.pic, out = new Uint8ClampedArray(r.w * r.h * 4), H = map.H, R = half(map.pic), cx = w / 2, cy = h / 2, k = map.bend;
  for (let j = 0, o = 0; j < r.h; j += 1) for (let i = 0; i < r.w; i += 1, o += 4) {
    const X = r.x0 + (i + 0.5) / r.s, Y = r.y1 - (j + 0.5) / r.s, q = H[6] * X + H[7] * Y + H[8];
    let x = (H[0] * X + H[1] * Y + H[2]) / q, y = (H[3] * X + H[4] * Y + H[5]) / q;
    if (k) {
      const u = x - cx, v = y - cy, s = (u * u + v * v) / (R * R);
      let d = 1;                                           // (how much nearer to the middle it is in the picture)
      for (let n = 0; n < 5; n += 1) d = 1 / (1 + k * s * d * d);
      x = cx + u * d; y = cy + v * d;
    }
    x -= 0.5; y -= 0.5;
    if (!(q > 0) || !(x > -0.5 && y > -0.5 && x < w - 0.5 && y < h - 0.5)) continue;          // (nothing is seen there)
    const x0 = Math.max(0, Math.min(w - 2, Math.floor(x))), y0 = Math.max(0, Math.min(h - 2, Math.floor(y))), a = Math.max(0, Math.min(1, x - x0)), b = Math.max(0, Math.min(1, y - y0)), p = 4 * (y0 * w + x0), g = p + 4 * w;
    for (let c = 0; c < 3; c += 1) out[o + c] = (data[p + c] * (1 - a) + data[p + 4 + c] * a) * (1 - b) + (data[g + c] * (1 - a) + data[g + 4 + c] * a) * b;
    out[o + 3] = 255;
  }
  return out;
}

// ------------------------------------------------------------------ the focal length that a phone writes into its picture
/** the lens as on small film out of a JPEG's notes, 0: it does not say so. Nothing else is read */
export function filmFocal(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (v.getUint16(0) !== 0xffd8) return 0;
    for (let at = 2; at + 10 < v.byteLength && at < 400000;) {
      const mark = v.getUint16(at), long = v.getUint16(at + 2);
      if ((mark & 0xff00) !== 0xff00 || mark === 0xffda) return 0;
      if (mark === 0xffe1 && v.getUint32(at + 4) === 0x45786966) {
        const t = at + 10, le = v.getUint16(t) === 0x4949, n16 = (p) => v.getUint16(t + p, le), n32 = (p) => v.getUint32(t + p, le);
        const find = (dir, tag) => { const n = Math.min(200, n16(dir)); for (let i = 0; i < n; i += 1) if (n16(dir + 2 + 12 * i) === tag) return dir + 2 + 12 * i; return 0; };
        const exif = find(n32(4), 0x8769), film = exif && find(n32(exif + 8), 0xa405), mm = film ? (n16(film + 2) === 4 ? n32(film + 8) : n16(film + 8)) : 0;
        return mm >= 8 && mm <= 400 ? mm : 0;
      }
      at += 2 + long;
    }
  } catch { /* not as it should be: nothing is known then */ }
  return 0;
}
