// step_design.js - a program from a STEP file: which side goes up, the script that says so, where the block's zero
// is, and how the part lies under a program that is there already. No page here (tested with node --test).
import { clampsBack, withoutClamps } from '../holding/part_clamps.js';
import { undercutsOf, inUndercut } from '../grooves/part_undercut.js';
import { withoutGrooves } from '../grooves/part_bore_groove.js';
import { setupFrame, blankSetup } from '../part_geom.js';
import { sayHoles, sayEdges, sayText, holesSaid, edgesSaid, textSaid } from '../read-program/part_cuts.js';
import { tightLines, withLines } from '../tight-sizes/tight_text.js';

export const SIDES = [['+Z', 'Top'], ['-Z', 'Bottom'], ['-Y', 'Front'], ['+Y', 'Back'], ['-X', 'Left'], ['+X', 'Right']];
// rows that turn the drawing so a side is up: the same turns as mill.py's step(up=...)
const TURN = {
  '+Z': [[1, 0, 0], [0, 1, 0], [0, 0, 1]], '-Z': [[1, 0, 0], [0, -1, 0], [0, 0, -1]],
  '+Y': [[1, 0, 0], [0, 0, -1], [0, 1, 0]], '-Y': [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
  '+X': [[0, 0, -1], [0, 1, 0], [1, 0, 0]], '-X': [[0, 0, 1], [0, 1, 0], [-1, 0, 0]],
};
const mul = (m, p) => m.map((r) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2]);
function rowsOf(up, turn = 0) {
  const [c, s] = [[1, 0], [0, 1], [-1, 0], [0, -1]][((Math.round(turn / 90) % 4) + 4) % 4];
  const [x, y, z] = TURN[up];
  return [x.map((v, i) => c * v - s * y[i]), x.map((v, i) => s * v + c * y[i]), z];
}
/** the box of a drawing with this side up, turned about the upright */
export function turnedBounds(bounds, up, turn = 0) {
  const a = mul(rowsOf(up, turn), bounds.min), b = mul(rowsOf(up, turn), bounds.max);
  return { min: a.map((v, i) => Math.min(v, b[i])), max: a.map((v, i) => Math.max(v, b[i])) };
}

/** a drawing's part (as step() alone gives it) turned as it lies, for placePart() */
export function turnedPart(res, up, turn = 0) {
  const m = rowsOf(up, turn), all = (list) => { const out = new Array(list.length); for (let i = 0; i < list.length; i += 3) for (let a = 0; a < 3; a++) out[i + a] = m[a][0] * list[i] + m[a][1] * list[i + 1] + m[a][2] * list[i + 2]; return out; };
  return { ...res, verts: all(res.verts), edges: all(res.edges), bounds: turnedBounds(res.bounds, up, turn), threads: [], reams: [], engravings: [], setups: [{ name: 'top', face: '+Z', origin: 'corner' }], holding: [] };
}
/** which side of the drawing it is that looks along n, where the part lies with up= and turn=; null for one that looks between two */
export function sideFacing(n, up, turn = 0) {
  const m = rowsOf(up, turn), d = [0, 1, 2].map((i) => m[0][i] * n[0] + m[1][i] * n[1] + m[2][i] * n[2]), i = [0, 1, 2].reduce((a, b) => (Math.abs(d[b]) > Math.abs(d[a]) ? b : a));
  return Math.abs(d[i]) < 0.9 ? null : (d[i] > 0 ? '+' : '-') + 'XYZ'[i];
}

/** The unit a STEP file was drawn in: 'inch' or 'mm'. (It is always read in millimetres.) */
export function stepUnits(text) {
  return /CONVERSION_BASED_UNIT\s*\(\s*'\s*(?:INCH|IN)\s*'/i.test(text) ? 'inch' : 'mm';
}

/** The sides of a drawing (as step() alone gives it), the best to cut from first: [{up, turn, hidden, height, stands}].
 *  hidden is the share of the surface with metal above it: no cutter from up there gets to it, such as a pocket on the
 *  other side or a hole that goes across. The bottom itself does not count.
 *  A side that leaves the part nothing flat to stand on (only its rounded edges and corners) comes after one that is
 *  about as good and does. */
export function sideChoice(res, cells = 160) {
  res = withoutGrooves(res);             // (a groove for a circlip is cut from above, through its bore)
  const { verts, tris, faces, bounds } = res;
  const size = Math.hypot(...[0, 1, 2].map((i) => bounds.max[i] - bounds.min[i])) || 1;
  let area = 1;
  const list = SIDES.map(([up]) => {
    const rows = rowsOf(up), b = turnedBounds(bounds, up);
    const step = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]) / cells || 1;
    const [w, h] = [0, 1].map((i) => Math.ceil((b.max[i] - b.min[i]) / step) + 1);
    const top = new Float64Array(w * h).fill(-Infinity);      // the highest metal over each cell
    const p = new Float64Array(verts.length);
    for (let q = 0; q < verts.length; q += 3) for (let a = 0; a < 3; a++) p[q + a] = rows[a][0] * verts[q] + rows[a][1] * verts[q + 1] + rows[a][2] * verts[q + 2];
    const each = (fn) => {                         // each face counts its points from its own first one
      let v0 = 0, t0 = 0;
      for (const f of faces) {
        for (let k = t0; k < t0 + f.t; k++) fn((tris[k * 3] + v0) * 3, (tris[k * 3 + 1] + v0) * 3, (tris[k * 3 + 2] + v0) * 3);
        v0 += f.v;
        t0 += f.t;
      }
    };
    each((a, c, d) => {
      const [x0, y0, x1, y1, x2, y2] = [p[a], p[a + 1], p[c], p[c + 1], p[d], p[d + 1]];
      const det = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
      if (Math.abs(det) < 1e-12 * size * size) return;                          // upright: its edges belong to other faces
      const cell = (v, i) => (v - b.min[i]) / step;
      const [i0, i1, j0, j1] = [Math.ceil(cell(Math.min(x0, x1, x2), 0)), Math.floor(cell(Math.max(x0, x1, x2), 0)), Math.ceil(cell(Math.min(y0, y1, y2), 1)), Math.floor(cell(Math.max(y0, y1, y2), 1))];
      for (let j = Math.max(0, j0); j <= Math.min(h - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(w - 1, i1); i++) {
        const x = b.min[0] + i * step, y = b.min[1] + j * step;
        const u = ((y1 - y2) * (x - x2) + (x2 - x1) * (y - y2)) / det, v = ((y2 - y0) * (x - x2) + (x0 - x2) * (y - y2)) / det;
        if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
        const z = u * p[a + 2] + v * p[c + 2] + (1 - u - v) * p[d + 2];
        if (z > top[j * w + i]) top[j * w + i] = z;
      }
    });
    let hidden = 0, all = 0, base = 0, n0 = -1, under = 0;
    const unseen = new Float64Array(tris.length / 3);        // the area of each hidden triangle
    each((a, c, d) => {
      n0 += 1;
      const e = [0, 1, 2].map((k) => p[c + k] - p[a + k]), g = [0, 1, 2].map((k) => p[d + k] - p[a + k]);
      const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
      const two = Math.hypot(...n);
      if (!(two > 0)) return;
      all += two / 2;
      const m = [0, 1, 2].map((k) => (p[a + k] + p[c + k] + p[d + k]) / 3);
      if (n[2] < 0 && m[2] < b.min[2] + 1e-4 * size) { if (n[2] < -0.999 * two) base += two / 2; return; }      // it stands on this
      // a little off the surface, where a cutter would be: is there metal above?
      const i = Math.round((m[0] + n[0] / two * 1.6 * step - b.min[0]) / step), j = Math.round((m[1] + n[1] / two * 1.6 * step - b.min[1]) / step);
      if (i < 0 || j < 0 || i >= w || j >= h) return;
      if (top[j * w + i] > m[2] + n[2] / two * 1.6 * step + 0.5 * step) { hidden += two / 2; unseen[n0] = two / 2; if (n[2] < -0.1 * two) under += two / 2; }
    });
    // what a T-slot, dovetail or key seat cutter gets to from here is not hidden from it (part_undercut.js)
    if (under > 5e-4 * all && tris.length < 3e5 && faces.some((f) => f.type === 'PLANE')) {          // (a wheel of free-form faces takes seconds, and has none)
      const k = res.units === 'mm' ? 1 / 25.4 : 1, setup = blankSetup(res, up), slots = undercutsOf(res, setup), { rows: turn1, zero } = setupFrame(setup, bounds);
      n0 = -1;
      if (slots.length) each((a, c, d) => {
        n0 += 1;
        if (!unseen[n0]) return;
        const at = [0, 1, 2].map((i) => (verts[a + i] + verts[c + i] + verts[d + i]) / 3);
        if (inUndercut(slots, ...turn1.map((r, i) => (r[0] * at[0] + r[1] * at[1] + r[2] * at[2] - zero[i]) * k))) { hidden -= unseen[n0]; unseen[n0] = 0; }
      });
    }
    area = all || 1;
    // the long way goes along the vise
    return { up, turn: b.max[1] - b.min[1] > (b.max[0] - b.min[0]) * 1.02 ? 90 : 0, hidden: hidden / (all || 1), height: b.max[2] - b.min[2], unseen, stands: base > 0.01 * (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) };
  });
  // as good as equal: the flatter one, then the order of SIDES (the drawing's own top first)
  const order = SIDES.map(([up]) => up);
  // A bar on its end shows all that runs along it, on both its faces at once, but no cutter is as long as the bar. Over 2 in high that comes after
  // a side less than half as high which shows as much together with the one opposite
  const both = (q) => { const o = list.find((s) => s.up !== q.up && s.up[1] === q.up[1]); return q.unseen.reduce((n, v, i) => n + (v && o.unseen[i] ? v : 0), 0) / area; };
  const late = new Set(list.filter((q) => q.height * (res.units === 'mm' ? 1 / 25.4 : 1) > 2 && list.some((s) => s.height < 0.5 * q.height && both(s) < q.hidden + 0.01)));
  const seen = (q) => q.hidden + (q.stands ? 0 : 0.1) + (late.has(q) ? 1 : 0);
  return list.sort((a, b) => (Math.abs(seen(a) - seen(b)) > 0.01 ? seen(a) - seen(b)
    : Math.abs(a.height - b.height) > 0.02 * size ? a.height - b.height : order.indexOf(a.up) - order.indexOf(b.up)));
}

/** a drawing's size can be off by an inch taken for a millimetre: the ways to read it, as in step(size=...) */
export const SIZES = [['1', 'As drawn'], ['25.4', '\u00d7 25.4: its numbers are inches'], ['1/25.4', '\u00f7 25.4: its numbers are millimetres']];
/** why a part of this size [x, y, z] can't be cut on a machine with this travel (both in inches), or '' */
export function tooBig(size, travel) {
  const over = ['X', 'Y', 'Z'].filter((_a, i) => travel && travel[i] > 0 && size[i] > travel[i]);
  return over.length ? `It is ${size.map((v) => +v.toFixed(1)).join(' \u00d7 ')} in (${size.map((v) => Math.round(v * 25.4)).join(' \u00d7 ')} mm): more than the machine reaches in ${over.join(' and ')}. It has ${travel.slice(0, 3).map((v) => +v.toFixed(1)).join(' \u00d7 ')} in. If its inches and millimetres were mixed up, change the size below.` : '';
}

/** Work that can't be done from the side that is up: the name of the side it is done from ('front'), or ''. */
export function workElsewhere(sides, up) {
  const here = sides.find((s) => s.up === up);
  if (!here || here.hidden < 0.0005) return '';
  let best = null;
  for (const [side, name] of SIDES) {
    const other = sides.find((s) => s.up === side);
    if (side === up || !other) continue;
    const does = here.unseen.reduce((n, v, i) => n + (other.unseen[i] ? 0 : v), 0);
    if (!best || does > best.does * 1.02) best = { name: name.toLowerCase(), does };
  }
  return best ? best.name : 'other side';
}
/** The same for a part, looked at twice: beside a thin wall a coarse look can take a sliver for work underneath. */
export function workLeft(res, up) {
  return workElsewhere(sideChoice(res), up) && workElsewhere(sideChoice(res, 400), up);
}
/** nothing but specks, as the ring that a reamer leaves on the floor of its hole: none longer or higher than 0.03 in */
export const onlySpecks = (r) => r.left > 0 && r.left <= 0.03 && r.leftVolume < 1e-4 && r.spots.length > 0 && r.spots.every((q) => Math.max(q.w, q.h) <= 0.03);
/** what is left is thin wherever it is, as a skin along a wall: how thin, in inches; else 0. (How much of it stands there is no measure of that: a hair along a wall is as high as the wall) */
export function thinLeft(r) {
  const thin = r.spots.map((q) => q.area / Math.max(q.w, q.h, r.cell)), most = Math.max(0, ...thin);
  return r.left > 4 * most && most <= 0.012 ? Math.max(most, r.cell) : 0;
}
/** metal is left on a place that lies open to this side, wide enough for an ordinary cutter: this side can take it off */
export const openLeft = (r) => r.left > 0 && r.spots.some((q) => Math.min(q.w, q.h) >= 0.25 && q.area >= 0.5 * q.w * q.h);
/** Whether all that is left standing are the radii of a round cutter (radius R) in sharp inside corners: small places
 *  that are mostly not metal, where a hole or a pocket nobody made is round or full. */
export function onlyCorners(r, R) {
  return r.spots.length > 0 && r.spots.every((q) => {
    const tiny = Math.max(q.w, q.h) <= 3 * r.cell;
    return tiny || (Math.max(q.w, q.h) <= 1.3 * R + 2 * r.cell && q.area <= 0.5 * q.w * q.h + r.cell * Math.max(q.w, q.h));
  });
}

/** the radius of the biggest cutter that a program leaves in sharp inside corners, 0: none. notes: what is said of the program, table: {T: diameter}, cuts: its list of cuts as it is kept: the corners of
 *  a window that has no right angles are said only there */
export const cornerRadius = (notes, table, cuts = []) => Math.max(0, ...[...(notes || []).map((x) => (/T(\d+) leaves its radius in the inside corners/.exec(x) || [])[1]),
  ...(cuts || []).filter((c) => !c.skip && c.tool && (c.notes || []).some((n) => /inside corners keep the cutter's radius/.test(n))).map((c) => c.tool)].map((n) => ((table || {})[n] || 0) / 2));

const num = (v) => String(+Number(v).toFixed(4));
/** the part script for a STEP file; holes: what is said of its holes, [[size, a thread or 'ream']] (part_cuts.js); broken: how wide sharp edges are broken; text: what is engraved on it; grip: held in a vise by this much of the block's bottom; origin: 'corner', 'center', 'model', or a point of the turned drawing */
export function stepScript({ name = 'part.step', units = 'mm', up = '+Z', turn = 0, body = 1, size = '1', origin = 'corner', holes = [], broken = '', text = '', grip = 0, tight = [] }) {
  const how = [up === '+Z' ? '' : `up="${up}"`, turn ? `turn=${turn}` : '', body > 1 ? `body=${body}` : '', size === '1' ? '' : `size=${size}`].filter(Boolean).join(', ');
  const at = Array.isArray(origin) ? `(${origin.map(num).join(', ')})` : `"${origin}"`;
  const script = `from build123d import *\nfrom mill import *\n\nunits("${units}")\npart = step(${how})      # ${name.replace(/[\r\n]+/g, ' ')}\n\nsetup("top", origin=${at})\n`;
  return dressed(script, { holes, broken, text, grip, tight });
}
/** a drawing's script with what is said on the page besides: threads and fits of its holes, broken edges, a text, a vise, what sizes may be off */
export function dressed(script, { holes = [], broken = '', text = '', grip = 0, tight = [] }) {
  const s = withLines(sayText(sayEdges(holes.reduce((q, [d, what]) => sayHoles(q, d, what), script), broken), text), tight);
  return grip > 0 ? `${s.trimEnd()}\nvise(jaws="Y", grip=${num(grip)})\n` : s;
}
/** and without that again: {script, holes, broken, text, grip, clamps: clampsBack()'s, when it has any} */
export function undressed(whole) {
  const { lines: tight, bare: said } = tightLines(whole), clamps = clampsBack(said), script = clamps ? withoutClamps(said) : said;
  const grip = /\nvise\(jaws="Y", grip=([\d.]+)\)\s*$/.exec(script), holes = [...holesSaid(script)], broken = edgesSaid(script), text = textSaid(script);
  const s = sayText(sayEdges(holes.reduce((q, [d]) => sayHoles(q, d, ''), grip ? `${script.slice(0, grip.index)}\n` : script), ''), '');
  return { script: s, holes, broken, text, grip: grip ? Number(grip[1]) : 0, ...(clamps ? { clamps } : {}), ...(tight.length ? { tight } : {}) };
}

/** How the block comes: as big as the part is; sawn off with a little on every side; from a bar as it is sold; as typed */
export const BLOCKS = [['part', 'As big as the part'], ['saw', 'A little bigger'], ['bar', 'Standard bar'], ['own', 'As typed']];
const BARS = {
  inch: { thick: [0.125, 0.1875, 0.25, 0.3125, 0.375, 0.5, 0.625, 0.75, 0.875, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3, 3.5, 4, 5, 6], wide: [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 10, 12], saw: 0.125, face: 0.04, up: 0.125 },
  mm: { thick: [3, 4, 5, 6, 8, 10, 12, 15, 16, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 120, 150], wide: [10, 12, 15, 16, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200, 250, 300], saw: 3, face: 1, up: 1 },
};
/** how much of the block has to be under the part for a vise that grips this much of it: the way round is cut free over the jaws */
export const underPart = (grip, units) => (grip > 0 ? +(grip + (units === 'mm' ? 1.3 : 0.05)).toFixed(4) : 0);
/** the block [x, y, z] for a part of this size in the drawing's units, or null for the part's own; under: underPart() */
export function blockSize(way, part, units, under = 0) {
  if (way !== 'saw' && way !== 'bar') return under > 0 && way === 'part' ? [part[0], part[1], +(part[2] + under).toFixed(4)] : null;
  const b = BARS[units === 'mm' ? 'mm' : 'inch'], up = (v) => +(Math.ceil(v / b.up - 1e-6) * b.up).toFixed(4), next = (list, v) => list.find((q) => q > v - 1e-6) || up(v);
  const [x, y, z] = [part[0] + 2 * b.saw, part[1] + 2 * b.saw, part[2] + b.face + under];
  if (way === 'saw') return [up(x), up(y), units === 'mm' ? up(z) : +(Math.ceil(z * 16 - 1e-6) / 16).toFixed(4)];
  // the bar lies along X, sawn to length; its sides are smooth, so less has to come off them
  return [up(x), next(b.wide, part[1] + b.saw), next(b.thick, z)];
}

/** the same block with a rim for clamps: need: the size [x, y] it has to have at least. A bar is the next wider one */
export function blockWith(way, part, units, need) {
  const b = BARS[units === 'mm' ? 'mm' : 'inch'], base = blockSize(way, part, units) || part, up = (v) => +(Math.ceil(v / b.up - 1e-6) * b.up).toFixed(4);
  return [need[0] > base[0] + 1e-4 ? up(need[0]) : base[0], need[1] > base[1] + 1e-4 ? (way === 'bar' && b.wide.find((q) => q > need[1] - 1e-6)) || up(need[1]) : base[1], base[2]];
}

/** The block a turned drawing is cut from: {origin, block} for a size [x, y, z] in its units, no smaller than the part.
 *  The part is in its middle, over this much (under) of the block's bottom, which a vise holds; X0 Y0 is the block's left front corner and Z0 its top.
 *  block is in inches in the program's coordinates; without a size it is the part's own box (null). */
export function blockAround(bounds, size, units, under = 0) {
  const part = [0, 1, 2].map((i) => bounds.max[i] - bounds.min[i]);
  const s = part.map((v, i) => (size && size[i] > v ? size[i] : v));
  if (s.every((v, i) => v - part[i] < 1e-6)) return { origin: 'corner', block: null };
  const over = s.map((v, i) => v - part[i]);
  const k = units === 'mm' ? 1 / 25.4 : 1;
  return { origin: [bounds.min[0] - over[0] / 2, bounds.min[1] - over[1] / 2, bounds.max[2] + Math.max(0, over[2] - under)], block: { min: [0, 0, -s[2] * k], max: [s[0] * k, s[1] * k, 0] } };
}

/** The block of a program that lies round its part, with the zero on the part itself (origin="corner" or "center"): {origin, units, part, size, block, plate}, where part is the part's size [x, y, z] in
 *  its units, size the block's as it is typed, and block in inches in the program's coordinates. null: the block is as big as the part, or its own corner is the zero (blockAround()).
 *  copies: how many it makes (part_copies.js). A plate for all of them is not the block round one part: it is worked out again (plate 'free', only as thick as it was), unless its size was typed ('typed') */
export function blockRound(script, part, wp, units, copies = null) {
  const at = /\nsetup\("top", origin="(corner|center)"\)/.exec(script);
  if (!at || !wp || !part) return null;
  const plate = !copies || copies.way !== 'plate' ? '' : copies.given ? 'typed' : 'free', own = boxAt(at[1], part, perIn(units)), block = plate === 'free' ? asWide(wp, own) : { min: [...wp.min], max: [...wp.max] };
  const over = [0, 1, 2].flatMap((i) => (plate === 'typed' && i < 2 ? [wp.max[i] - wp.min[i] - own.max[i] + own.min[i]] : [own.min[i] - block.min[i], block.max[i] - own.max[i]]));
  if (over.some((v) => !(v > -1e-3)) || over.every((v) => v < 1e-3)) return null;
  return { origin: at[1], units, part: [...part], size: sizeSaid(block, units, plate), block, plate };
}
const perIn = (units) => (units === 'mm' ? 25.4 : 1);
const boxAt = (origin, part, k) => { const [x, y, z] = part.map((v) => v / k); return origin === 'center' ? { min: [-x / 2, -y / 2, -z], max: [x / 2, y / 2, 0] } : { min: [0, 0, -z], max: [x, y, 0] }; };
/** a block with its bottom and top, but only as wide as one part */
const asWide = (block, own) => ({ min: [own.min[0], own.min[1], block.min[2]], max: [own.max[0], own.max[1], block.max[2]] });
/** its size as it is typed; a plate that is worked out has no width yet */
const sizeSaid = (block, units, plate) => [0, 1, 2].map((i) => (plate === 'free' && i < 2 ? '' : String(+((block.max[i] - block.min[i]) * perIn(units)).toFixed(4))));
/** the same block, said in the other unit */
export function roundIn(round, units) {
  if (round.units === units) return round;
  return { ...round, units, part: round.part.map((v) => v / perIn(round.units) * perIn(units)), size: sizeSaid(round.block, units, round.plate) };
}
/** the same round the part as it is now: as much more than the part on every side as before. A plate that was typed stays as wide as it is */
export function roundAgain(round, part, units) {
  const r = roundIn(round, units);
  if (!part.every(Number.isFinite) || part.every((v, i) => Math.abs(v - r.part[i]) < 1e-6)) return r;
  const k = perIn(units), was = boxAt(r.origin, r.part, k), now = boxAt(r.origin, part, k), side = (q) => now[q].map((v, i) => (r.plate === 'typed' && i < 2 ? r.block[q][i] : +(v + r.block[q][i] - was[q][i]).toFixed(6))), block = { min: side('min'), max: side('max') };
  return { ...r, part: [...part], size: sizeSaid(block, units, r.plate), block };
}
/** what of it a program for so many is made with, {origin, block}: a plate's width is for a plate only, and the rim round one part for one part */
export function roundFor(round, copies) {
  const plate = !!copies && copies.way === 'plate';
  return { origin: round.origin, block: plate === (round.plate === 'typed') ? round.block : asWide(round.block, boxAt(round.origin, round.part, perIn(round.units))) };
}

/** How a drawing can lie in the block of a program that is there already (inches): [{up, turn, origin, off}], the
 *  closest in size first and no more than `most`. off: how much the sizes differ, as a share of the block.
 *  The part's top may be the block's top, or lower: on the level the program faces (level), or where the part stands
 *  on the block's bottom. */
export function waysToLie(bounds, block, units, { level = null, most = 16 } = {}) {
  const k = units === 'mm' ? 25.4 : 1;
  const want = [0, 1, 2].map((i) => (block.max[i] - block.min[i]) * k), whole = want[0] + want[1] + want[2] || 1;
  const out = [];
  for (const [up] of SIDES) for (const turn of [0, 90, 180, 270]) {
    const b = turnedBounds(bounds, up, turn);
    const have = [0, 1, 2].map((i) => b.max[i] - b.min[i]);
    const off = have.reduce((n, v, i) => n + Math.abs(v - want[i]), 0) / whole;
    const tops = [block.max[2] * k, ...(level === null ? [] : [level * k]), block.min[2] * k + have[2]].filter((z, i, all) => all.findIndex((q) => Math.abs(q - z) < 5e-4 * k) === i);
    tops.forEach((top, n) => {
      // in the middle of the block
      const at = [0, 1].map((i) => (b.min[i] + b.max[i]) / 2 - (block.min[i] + block.max[i]) / 2 * k).concat(b.max[2] - top);
      const near = (p) => at.every((v, i) => Math.abs(v - p[i]) < 1e-4 * k);
      out.push({ up, turn, off, n, origin: near([b.min[0], b.min[1], b.max[2]]) ? 'corner' : near([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]]) ? 'center' : at });
    });
  }
  out.sort((a, b) => a.off - b.off || a.n - b.n);
  return out.filter((q) => q.off < out[0].off + 0.02).slice(0, most).map(({ n, ...q }) => q);
}
/** Which of two ways a drawing can lie fits a program better; each {gouge, left, hidden}. Cutting where the part has
 *  metal rules a way out first; then the one with the least work out of sight counts, so that missing work is not
 *  turned out of view; then the one with the least left on. */
export function fitsBetter(a, b) {
  const [ga, gb] = [a.gouge, b.gouge].map((v) => (v > 0.002 ? v : 0));
  if (!ga !== !gb) return !ga;
  if (Math.abs(a.hidden - b.hidden) > 0.002) return a.hidden < b.hidden;
  return ga + a.left < gb + b.left - 1e-4;
}

/** a program name for a file: capitals, digits, - and _; eight at most for conversational ones, as the control has them; end: '_B' or '_2' */
export function nameFor(file, end = '', kind = 'dp') {
  const n = String(file).replace(/\.(step|stp|dxf|svgz?)$/i, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase();
  return ((n || 'PART').slice(0, (kind === 'ngc' ? 20 : 8) - end.length).replace(/_+$/, '') || 'PART') + end;
}
