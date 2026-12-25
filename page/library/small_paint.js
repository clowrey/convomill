// small_paint.js - the small picture of a finished part, for the button and the program list (next_small.js): 116 x 88 pixels, seen from the corner like the 3D view, light on dark, its edges a
// little darker. Drawn here by a painter of its own, with nothing but numbers: no canvas, no WebGL, so the big view is never touched, and the page and the script that makes the pictures of
// the examples (examples/example_pictures.mjs) draw the very same ones. A few milliseconds for a usual part.
//   smallOf(the part as it was built, setup's name), paint({ mesh, index, marks }) or paint({ field, bottom }) -> the shades, one byte for each pixel, null when there is nothing to draw
//   png(shades) -> its file, some 1 to 2 KB
import { placePart } from '../../planner/part_geom.js';

export const WIDE = 116, HIGH = 88;
const FINE = 3, W = WIDE * FINE, H = HIGH * FINE, ROOM = 4 * FINE;           // drawn three times as large, and put together at the end
const GROUND = [0x15, 0x17, 0x1c], LIGHT = [0xe6, 0xeb, 0xf2], SHADES = 32;
const rad = Math.PI / 180, unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
/** the camera of the 3D view (viewBasis() of viewer.js) from its corner: d to the eye, r right, u up */
const AZ = -45, EL = 35.264;
const D = [Math.cos(EL * rad) * Math.cos(AZ * rad), Math.cos(EL * rad) * Math.sin(AZ * rad), Math.sin(EL * rad)], R = [-Math.sin(AZ * rad), Math.cos(AZ * rad), 0];
const U = [D[1] * R[2] - D[2] * R[1], D[2] * R[0] - D[0] * R[2], D[0] * R[1] - D[1] * R[0]];
const LAMP = unit([0, 1, 2].map((i) => -0.5 * R[i] + 0.35 * U[i] + 0.35 * D[i] + (i === 2 ? 0.75 : 0)));

/** a cut block as a height map ({lo, span, w, h, z}, bottom: where the block ends) as triangles; what is cut right through is left open */
export function meshOfField({ lo, span, w, h, z }, bottom) {
  const n = w + 2, m = h + 2, mesh = new Float32Array(n * m * 3), index = [], e = 1e-4 * Math.max(...span), up = new Uint8Array(n * m);
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < n; i++) {
      const q = j * n + i, x = Math.min(w - 1, Math.max(0, i - 1)), y = Math.min(h - 1, Math.max(0, j - 1)), in1 = x === i - 1 && y === j - 1, t = in1 ? z[y * w + x] : bottom;
      mesh[q * 3] = lo[0] + ((x + 0.5) / w) * span[0];
      mesh[q * 3 + 1] = lo[1] + ((y + 0.5) / h) * span[1];
      mesh[q * 3 + 2] = Math.max(bottom, t);
      up[q] = t > bottom + e ? 1 : 0;
    }
  }
  for (let j = 0; j + 1 < m; j++) for (let i = 0; i + 1 < n; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; if (up[a] | up[b] | up[c] | up[d]) index.push(a, b, d, a, d, c); }
  return { mesh, stride: 3, index: Uint32Array.from(index) };
}

/** {mesh: x y z (nx ny nz ...) for each point, stride: numbers for each, index: three for each triangle, marks: lines that are engraved, x y z x y z for each} */
export function paint(of) {
  const { mesh, stride = 7, index, marks = [] } = of.field ? meshOfField(of.field, of.bottom ?? of.field.lo[2]) : of, n = Math.floor(mesh.length / stride), tris = Math.floor(index.length / 3);
  if (!tris) return null;
  const sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n);
  let [x0, x1, y0, y1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0, o = 0; i < n; i++, o += stride) {
    const x = mesh[o], y = mesh[o + 1], z = mesh[o + 2];
    sx[i] = x * R[0] + y * R[1]; sy[i] = x * U[0] + y * U[1] + z * U[2]; sz[i] = x * D[0] + y * D[1] + z * D[2];
  }
  for (let t = 0; t < tris * 3; t++) {
    const i = index[t];
    if (sx[i] < x0) x0 = sx[i]; if (sx[i] > x1) x1 = sx[i]; if (sy[i] < y0) y0 = sy[i]; if (sy[i] > y1) y1 = sy[i]; if (sz[i] < z0) z0 = sz[i]; if (sz[i] > z1) z1 = sz[i];
  }
  const k = Math.min((W - 2 * ROOM) / (x1 - x0 || 1), (H - 2 * ROOM) / (y1 - y0 || 1)), dx = W / 2 - (k * (x0 + x1)) / 2, dy = H / 2 + (k * (y0 + y1)) / 2;
  if (!Number.isFinite(k)) return null;
  for (let i = 0; i < n; i++) { sx[i] = sx[i] * k + dx; sy[i] = dy - sy[i] * k; sz[i] *= k; }          // (all three in fine pixels, y down)
  const far = new Float32Array(W * H).fill(-Infinity), who = new Int32Array(W * H).fill(-1), face = new Float32Array(tris * 3);
  for (let t = 0; t < tris; t++) {
    const a = index[t * 3], b = index[t * 3 + 1], c = index[t * 3 + 2];
    const ux = sx[b] - sx[a], uy = sy[b] - sy[a], uz = sz[b] - sz[a], vx = sx[c] - sx[a], vy = sy[c] - sy[a], vz = sz[c] - sz[a], area = ux * vy - uy * vx;
    if (!(Math.abs(area) > 1e-9)) continue;
    let p = (uy * vz - uz * vy), q = (uz * vx - ux * vz), r = area;
    const l = (r < 0 ? -1 : 1) / Math.hypot(p, q, r);
    face[t * 3] = p *= l; face[t * 3 + 1] = q *= l; face[t * 3 + 2] = r *= l;
    const sX = -p / r, sY = -q / r;                 // how fast it comes nearer to the right and downwards
    const lowY = Math.max(0, Math.ceil(Math.min(sy[a], sy[b], sy[c]) - 0.5)), highY = Math.min(H - 1, Math.floor(Math.max(sy[a], sy[b], sy[c]) - 0.5));
    for (let y = lowY; y <= highY; y++) {
      const at = y + 0.5;
      let left = Infinity, right = -Infinity;
      for (let e = 0; e < 3; e++) {
        const i = e === 0 ? a : e === 1 ? b : c, j = e === 0 ? b : e === 1 ? c : a, yi = sy[i], yj = sy[j];
        if ((yi <= at) === (yj <= at)) continue;
        const x = sx[i] + ((at - yi) / (yj - yi)) * (sx[j] - sx[i]);
        if (x < left) left = x; if (x > right) right = x;
      }
      const from = Math.max(0, Math.ceil(left - 0.5)), to = Math.min(W - 1, Math.floor(right - 0.5));
      let z = sz[a] + (from + 0.5 - sx[a]) * sX + (at - sy[a]) * sY;
      for (let x = from, o = y * W + from; x <= to; x++, o++, z += sX) if (z > far[o]) { far[o] = z; who[o] = t; }
    }
  }
  // each point's light, by the face it is on; dark where another face begins or one stands before another
  const lamp = [LAMP[0] * R[0] + LAMP[1] * R[1], -(LAMP[0] * U[0] + LAMP[1] * U[1] + LAMP[2] * U[2]), LAMP[0] * D[0] + LAMP[1] * D[1] + LAMP[2] * D[2]], light = new Float32Array(W * H);
  const step = 0.02 * Math.max(x1 - x0, y1 - y0, z1 - z0) * k;
  const edge = (o, q, X, Y) => {
    const t = who[o], s = who[q];
    if (s === t) return false;
    if (s < 0) return true;
    const i = t * 3, j = s * 3;
    if (face[i] * face[j] + face[i + 1] * face[j + 1] + face[i + 2] * face[j + 2] < 0.88) return true;
    return far[o] + (-face[i] * X - face[i + 1] * Y) / face[i + 2] - far[q] > step;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = y * W + x, t = who[o];
      if (t < 0) continue;
      const i = t * 3, l = 0.3 + 0.72 * Math.max(0, face[i] * lamp[0] + face[i + 1] * lamp[1] + face[i + 2] * lamp[2]);
      const dark = (x > 0 && edge(o, o - 1, -1, 0)) || (x + 1 < W && edge(o, o + 1, 1, 0)) || (y > 0 && edge(o, o - W, 0, -1)) || (y + 1 < H && edge(o, o + W, 0, 1));
      light[o] = l * (dark ? 0.5 : 1);
    }
  }
  // what is engraved is in no shape: its lines, where nothing is before them
  for (let i = 0; i + 5 < marks.length; i += 6) {
    const p = [0, 3].map((o) => { const [x, y, z] = [marks[i + o], marks[i + o + 1], marks[i + o + 2]]; return [(x * R[0] + y * R[1]) * k + dx, dy - (x * U[0] + y * U[1] + z * U[2]) * k, (x * D[0] + y * D[1] + z * D[2]) * k]; });
    const many = Math.min(2 * W, Math.ceil(Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) * 1.5)) || 1;
    for (let s = 0; s <= many; s++) {
      const f = s / many, x = Math.floor(p[0][0] + f * (p[1][0] - p[0][0])), y = Math.floor(p[0][1] + f * (p[1][1] - p[0][1])), z = p[0][2] + f * (p[1][2] - p[0][2]);
      for (const [X, Y] of [[x, y], [x + 1, y], [x, y + 1]]) { const o = Y * W + X; if (X >= 0 && X < W && Y >= 0 && Y < H && who[o] >= 0 && far[o] - z < step) light[o] = Math.min(light[o], 0.3); }
    }
  }
  const out = new Uint8Array(WIDE * HIGH);
  for (let y = 0; y < HIGH; y++) {
    for (let x = 0; x < WIDE; x++) {
      let sum = 0;
      for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) sum += light[(y * FINE + j) * W + x * FINE + i];
      out[y * WIDE + x] = Math.min(SHADES - 1, Math.round((sum / (FINE * FINE)) * (SHADES - 1)));
    }
  }
  return out;
}

/** made: the part as the engine gave it (part.made); with the side up that its first program cuts */
export function smallOf(made, setup = '') {
  const p = made.laid ? made.laid.placed : placePart(made, made.setups.find((s) => s.name === setup) || made.setups[0], 'inch');
  return paint({ mesh: p.mesh, index: p.index, marks: made.laid || !made.edges.length ? [] : p.edges.subarray(made.edges.length) });
}

// ------------------------------------------------------------------ the file
const crcs = Uint32Array.from({ length: 256 }, (_q, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function chunk(name, body) {
  const out = new Uint8Array(body.length + 12), v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i);
  out.set(body, 8);
  let c = 0xffffffff;
  for (let i = 4; i < out.length - 4; i++) c = crcs[(c ^ out[i]) & 255] ^ (c >>> 8);
  v.setUint32(out.length - 4, ~c >>> 0);
  return out;
}
/** the PNG of paint()'s shades, as bytes */
export async function png(shades) {
  const rows = new Uint8Array((WIDE + 1) * HIGH), head = new Uint8Array(13), v = new DataView(head.buffer);
  for (let y = 0; y < HIGH; y++) rows.set(shades.subarray(y * WIDE, (y + 1) * WIDE), y * (WIDE + 1) + 1);
  v.setUint32(0, WIDE); v.setUint32(4, HIGH); head[8] = 8; head[9] = 3;
  const colours = new Uint8Array(3 * SHADES);
  for (let i = 0; i < SHADES; i++) for (let a = 0; a < 3; a++) colours[i * 3 + a] = Math.round(GROUND[a] + (LIGHT[a] - GROUND[a]) * (i / (SHADES - 1)));
  const packed = new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('PLTE', colours), chunk('IDAT', packed), chunk('IEND', new Uint8Array(0))], out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
