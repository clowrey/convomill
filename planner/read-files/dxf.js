// dxf.js - reads a flat drawing (a DXF file as text, R12 to today): its lines, arcs and curves in one plane, joined into
// closed loops. What they are of a part is worked out in dxf_design.js. No page here (tested with node --test).
//   parseDxf(bytes)        -> what is drawn, in the file's numbers, and in which unit it says it is
//   loopsOf(doc, unit)     -> {units, loops, open, notes, ...}: numbers in inches or millimetres
// A file that can't be used throws an Error with a message for the person. Counts, nesting and time are limited, so a file
// that is damaged, or made to hang a reader, ends with a message too.

export const LIMIT = { bytes: 30_000_000, items: 60_000, points: 250_000, deep: 16, loops: 2_500, ms: 12_000 };
/** the units a drawing can be in: [what it is worked with in, how many of those one of the drawing's numbers is] */
export const UNITS = { inch: ['inch', 1], mm: ['mm', 1], feet: ['inch', 12], cm: ['mm', 10], m: ['mm', 1000], mil: ['inch', 0.001], dm: ['mm', 100], yard: ['inch', 36], micron: ['mm', 0.001] };
const NAMED = { inch: 'inches', mm: 'millimetres', feet: 'feet', cm: 'centimetres', m: 'metres', mil: 'thousandths of an inch', dm: 'decimetres', yard: 'yards', micron: 'microns' };
const INSUNITS = { 1: 'inch', 2: 'feet', 4: 'mm', 5: 'cm', 6: 'm', 9: 'mil', 10: 'yard', 13: 'micron', 14: 'dm' };
const TAU = 2 * Math.PI;

let until = Infinity, ticks = 0;
const start = () => { until = Date.now() + LIMIT.ms; };
const COMPLICATED = 'This drawing is too complicated to read here';
const tick = () => { if ((ticks += 1) % 2048 === 0 && Date.now() > until) throw new Error(COMPLICATED); };
const many = (n, what) => new Error(`The drawing has more than ${n.toLocaleString('en')} ${what}: that is too much to work with here`);

// ------------------------------------------------------------------ the file
/** the text of a DXF file; what is none says so */
export function dxfText(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!b.length) throw new Error('The file is empty');
  if (b.length > LIMIT.bytes) throw new Error(`The drawing is too big: ${LIMIT.bytes / 1e6} MB at most`);
  const head = new TextDecoder('latin1').decode(b.subarray(0, 8000));
  if (/^AC\d{4}/.test(head)) throw new Error('This is a DWG file. Save it as DXF in the CAD program (any version, as text) and use that');
  if (head.startsWith('AutoCAD Binary DXF')) throw new Error('This is a binary DXF file. Save it as a text DXF ("ASCII DXF") in the CAD program and use that');
  const version = (head.match(/\$ACADVER\s+1\s+AC(\d{4})/) || [])[1];
  const text = new TextDecoder(Number(version) >= 1021 || (b[0] === 0xef && b[1] === 0xbb) ? 'utf-8' : 'windows-1252').decode(b);
  return text.includes('\n') ? text : text.replace(/\r/g, '\n');
}

const KEEP = new Set(['LINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'LWPOLYLINE', 'POLYLINE', 'VERTEX', 'SPLINE', 'INSERT', 'TEXT', 'MTEXT']);
/** what is in the file: {head, layers, blocks, items, cut: the line from which it is damaged, or 0}. Of each item c holds the
 *  codes and their values, one after the other */
function readItems(text) {
  const head = {}, layers = [], blocks = [], items = [];
  let at = 0, line = 0, section = '', name = '', block = null, item = null, poly = null, cut = 0, sections = 0, ended = false;
  const next = () => {
    if (at >= text.length) return null;
    let e = text.indexOf('\n', at);
    if (e < 0) e = text.length;
    const s = text.slice(at, e).trim();
    at = e + 1;
    line += 1;
    return s;
  };
  for (;;) {
    tick();
    const a = next();
    if (a === null) break;
    const v = next();
    if (!/^-?\d{1,5}$/.test(a) || v === null) {
      if (a === '' && !v && !text.slice(at).trim()) break;            // empty lines at the end
      if (!sections) throw new Error('This is not a DXF drawing');
      cut = line - 1;
      break;
    }
    const code = Number(a);
    if (code === 999) continue;                                       // a comment
    if (code !== 0) {
      if (section === '?') { if (code === 2) section = v.toUpperCase(); }
      else if (section === 'HEADER') { if (code === 9) name = v; else if (name && !Object.hasOwn(head, name) && name[0] === '$') head[name] = v; }
      else if (item && item.c) item.c.push(code, v);
      continue;
    }
    // something new begins
    const type = v.toUpperCase();
    item = null;
    if (type === 'SECTION') { section = '?'; sections += 1; block = poly = null; continue; }
    if (type === 'ENDSEC') { section = ''; block = poly = null; continue; }
    if (type === 'EOF') { ended = true; break; }
    if (!sections) throw new Error('This is not a DXF drawing');
    if (section === 'TABLES') { if (type === 'LAYER') layers.push(item = { c: [] }); continue; }
    if (section === 'BLOCKS') {
      if (type === 'BLOCK') { block = { c: [], items: [] }; item = block; blocks.push(block); poly = null; continue; }
      if (type === 'ENDBLK') { block = poly = null; continue; }
      if (!block) continue;
    } else if (section !== 'ENTITIES') continue;
    if (type === 'SEQEND') { poly = null; continue; }
    item = { type, c: KEEP.has(type) ? [] : null };
    if (type === 'VERTEX') { if (poly) poly.points.push(item); continue; }
    poly = null;
    if (type === 'POLYLINE') { poly = item; item.points = []; }
    (block ? block.items : items).push(item);
  }
  if (!sections) throw new Error('This is not a DXF drawing');
  if (!ended && !cut) cut = line;
  const byName = (list) => new Map(list.map((q) => [String(first(q.c, 2) || '').toUpperCase(), q]));
  return { head, layers: byName(layers), blocks: byName(blocks), items, cut };
}
const first = (c, code) => { for (let i = 0; i < c.length; i += 2) if (c[i] === code) return c[i + 1]; return undefined; };
const all = (c, code) => { const out = []; for (let i = 0; i < c.length; i += 2) if (c[i] === code) out.push(c[i + 1]); return out; };
const num = (c, code, without = 0) => { const v = first(c, code); return v === undefined ? without : Number(v); };

// ------------------------------------------------------------------ what is drawn, blocks put in their places
// a place: [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f
export const times = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const put = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
export const along = (m, v) => [m[0] * v[0] + m[2] * v[1], m[1] * v[0] + m[3] * v[1]];
const SAME = [1, 0, 0, 1, 0, 0], MIRROR = [-1, 0, 0, 1, 0, 0];
// layers and line types that show no edge of the part
const ASIDE_LAYER = /(^|[^A-Z])(BEND([ _-]?LINE)?S?(?![ _-]*(RELIEF|NOTCH|SLOT|CUT))|DIM(ENSION)?S?|TEXTS?|NOTES?|TITLE\w*|CENT(ER|RE)([ _-]?(LINE|MARK))?S?|HATCH\w*|ANNO\w*|HIDDEN|PHANTOM|CONSTRUCTION|GUIDES?|DEFPOINTS)([^A-Z]|$)/;
const ASIDE_LINE = /CENT(ER|RE)|PHANTOM|HIDDEN|DASH|DOT/;
const SOLID = /^(3DSOLID|BODY|REGION|SURFACE|EXTRUDEDSURFACE|LOFTEDSURFACE|REVOLVEDSURFACE|SWEPTSURFACE|MESH|3DFACE)$/;
const NAMES = { DIMENSION: 'dimension', ARC_DIMENSION: 'dimension', LARGE_RADIAL_DIMENSION: 'dimension', ATTRIB: 'text', ATTDEF: 'text', LEADER: 'leader', MULTILEADER: 'leader', HATCH: 'hatch', POINT: 'point', SOLID: 'filled area', TRACE: 'filled area', IMAGE: 'picture', ACAD_TABLE: 'table', TOLERANCE: 'tolerance' };
/** a name out of a file, for a message or a comment: one short line with nothing strange in it */
export const plain = (s) => String(s).replace(/[^\p{L}\p{N} .()+/_-]/gu, '_').slice(0, 60);

/** What a DXF file has drawn, in the numbers of the file: {unit: what it says its numbers are, or '', metric, paths, texts, notes, cut: the line
 *  from which the file is damaged, or 0}.
 *  A path: {closed, items: [{p, q} | {c, u, v, t0, t1} | {curve}], layer, z, aside: it is on a layer or in a line type that
 *  shows no edge}; c + u cos t + v sin t is an arc, round or not. A note: {text, warn} */
export function parseDxf(input) {
  start();
  const { head, layers, blocks, items, cut } = readItems(typeof input === 'string' ? input : dxfText(input));
  const paths = [], texts = [], notes = [], left = new Map(), off = new Set(), looks = new Map();
  let n = 0, points = 0, tilted = 0, bad = 0, solids = 0, missing = '';
  const gone = (what) => left.set(what, (left.get(what) || 0) + 1);
  const lookOf = (layer) => {
    let l = looks.get(layer);
    if (!l) {
      const c = (layers.get(layer.toUpperCase()) || { c: [] }).c;
      l = { off: num(c, 62, 7) < 0 || (num(c, 70) & 1) === 1, line: String(first(c, 6) || '').toUpperCase(), aside: ASIDE_LAYER.test(layer.toUpperCase()) };
      if (looks.size < 10000) looks.set(layer, l);
    }
    return l;
  };
  const count = () => { if ((n += 1) > LIMIT.items) throw many(LIMIT.items, 'lines and curves'); tick(); };
  const more = (k) => { if ((points += k) > LIMIT.points) throw many(LIMIT.points, 'points'); };
  // numbers that are none, or far beyond any part
  const fine = (v) => Number.isFinite(v) && Math.abs(v) < 1e8, spot = (p) => !p || p.every(fine);
  const good = (q) => (q.curve ? q.curve.points.every(spot) && q.curve.weights.every((w) => fine(w) && w > 0) && q.curve.knots.every(Number.isFinite)
    : [q.p, q.q, q.c, q.u, q.v].every(spot) && (!q.c || (fine(q.t0) && fine(q.t1))));
  const walk = (list, M, z, on, deep) => {
    for (const e of list) {
      count();
      if (!e.c) {
        if (SOLID.test(e.type)) solids += 1; else if (e.type !== 'VIEWPORT') gone(NAMES[e.type] || 'other thing');
        continue;
      }
      const c = e.c;
      if (num(c, 67) === 1 || num(c, 60) === 1) continue;             // on the sheet of paper round it, or not to be seen
      let layer = String(first(c, 8) || '0').slice(0, 200);
      if (layer === '0' && on) layer = on;
      const look = lookOf(layer);
      if (look.off) { if (off.size < 50) off.add(layer); continue; }
      if (e.type === 'TEXT' || e.type === 'MTEXT') {
        gone('text');
        if (texts.length < 500) texts.push([...all(c, 3), first(c, 1) || ''].join('').replace(/\\P/g, '\n').replace(/\\[A-Za-z][^;\\]*;|[{}]/g, '').slice(0, 400));
        continue;
      }
      const own = String(first(c, 6) || '').toUpperCase(), line = !own || own === 'BYLAYER' || own === 'BYBLOCK' ? look.line : own;
      const aside = look.aside || ASIDE_LINE.test(line);
      // an item can be drawn in a plane of its own: from below it is mirrored, on edge or slanting it is no flat drawing
      const flags = num(c, 70), world = e.type === 'LINE' || e.type === 'SPLINE' || (e.type === 'POLYLINE' && (flags & 8) > 0);
      const up = num(c, 230, 1) / (Math.hypot(num(c, 210), num(c, 220), num(c, 230, 1)) || 1);
      if (!world && !(Math.abs(up) > 0.9999)) { tilted += 1; continue; }
      const back = !world && up < 0, P = back && e.type !== 'ELLIPSE' ? times(M, MIRROR) : M;
      const add = (its, closed = false, h = num(c, 30)) => { if (!its.length) return; if (its.every(good)) paths.push({ closed, items: its, layer, z: z + (back ? -h : h), aside }); else bad += 1; };
      if (e.type === 'LINE') {
        add([{ p: put(M, [num(c, 10), num(c, 20)]), q: put(M, [num(c, 11), num(c, 21)]) }], false, num(c, 30) === num(c, 31) ? num(c, 30) : NaN);
      } else if (e.type === 'CIRCLE' || e.type === 'ARC') {
        const r = Math.abs(num(c, 40)), a = e.type === 'ARC' ? num(c, 50) * Math.PI / 180 : 0;
        const w = e.type === 'ARC' ? (((num(c, 51) - num(c, 50)) % 360) + 360) % 360 * Math.PI / 180 || TAU : TAU;
        add([{ c: put(P, [num(c, 10), num(c, 20)]), u: along(P, [r, 0]), v: along(P, [0, r]), t0: a, t1: a + w }]);
      } else if (e.type === 'ELLIPSE') {
        const u = [num(c, 11), num(c, 21)], k = num(c, 40, 1) * (back ? -1 : 1), a = num(c, 41);
        let w = (num(c, 42, TAU) - a) % TAU;
        if (w <= 1e-9) w += TAU;
        add([{ c: put(M, [num(c, 10), num(c, 20)]), u: along(M, u), v: along(M, [-u[1] * k, u[0] * k]), t0: a, t1: a + w }]);
      } else if (e.type === 'LWPOLYLINE') {
        const pts = [];
        for (let i = 0; i < c.length; i += 2) {
          if (c[i] === 10) pts.push([Number(c[i + 1]), 0, 0]);
          else if (pts.length && c[i] === 20) pts.at(-1)[1] = Number(c[i + 1]);
          else if (pts.length && c[i] === 42) pts.at(-1)[2] = Number(c[i + 1]);
        }
        more(pts.length);
        add(runOf(P, pts, flags & 1), (flags & 1) === 1, num(c, 38));
      } else if (e.type === 'POLYLINE') {
        if (flags & (16 | 64)) { solids += 1; continue; }
        // (16: a point the curve was made from, not on it)
        const pts = e.points.filter((q) => !(num(q.c, 70) & 16)).map((q) => [num(q.c, 10), num(q.c, 20), num(q.c, 42)]);
        more(pts.length);
        add(runOf(P, pts, flags & 1), (flags & 1) === 1);
      } else if (e.type === 'SPLINE') {
        const curve = splineOf(c, M);
        if (!curve) { bad += 1; continue; }
        more(curve.points.length);
        add([{ curve }]);
      } else if (e.type === 'INSERT') {
        const b = blocks.get(String(first(c, 2) || '').toUpperCase());
        if (!b) { missing ||= String(first(c, 2) || '?'); continue; }
        if (deep >= LIMIT.deep) throw new Error(`The drawing has blocks inside blocks, more than ${LIMIT.deep} deep`);
        const sx = num(c, 41, 1), sy = num(c, 42, 1), a = num(c, 50) * Math.PI / 180;
        const turn = times(P, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), num(c, 10), num(c, 20)]);
        const [cols, rows] = [num(c, 70, 1), num(c, 71, 1)].map((v) => Math.min(LIMIT.items + 1, Math.max(1, Math.round(v) || 1)));
        for (let i = 0; i < cols; i += 1) for (let j = 0; j < rows; j += 1) {
          count();
          walk(b.items, times(turn, [sx, 0, 0, sy, i * num(c, 44) - sx * num(b.c, 10), j * num(c, 45) - sy * num(b.c, 20)]), z + (back ? -1 : 1) * num(c, 30), layer === '0' ? '' : layer, deep + 1);
        }
      }
    }
  };
  walk(items, SAME, 0, '', 0);
  const say = (text, warn = false) => notes.push({ text, warn });
  if (cut) say(`The file ends in the middle, at line ${cut}: what came after that is missing`, true);
  if (missing) say(`The block ${plain(missing)} is used, but it is not in the file`, true);
  if (bad) say(`${bad} ${bad === 1 ? 'line or curve' : 'lines or curves'} could not be read`, true);
  if (tilted) say(`${tilted} ${tilted === 1 ? 'curve is' : 'curves are'} not in the plane of the drawing: left out`, true);
  if (solids) say('It has a solid body or a mesh in it, which is left out: a part in three dimensions comes in as a STEP file', true);
  if (off.size) say(`Switched off in the drawing, and left out: ${off.size > 1 ? 'the layers' : 'the layer'} ${[...off].slice(0, 6).map(plain).join(', ')}`);
  const list = [...left].map(([name, k]) => `${k} ${name}${k === 1 ? '' : name === 'hatch' ? 'es' : 's'}`);
  if (list.length) say(`Left out: ${list.slice(0, 8).join(', ')}`);
  return { cut, unit: INSUNITS[Number(head.$INSUNITS)] || '', metric: head.$MEASUREMENT === undefined ? null : Number(head.$MEASUREMENT) === 1, paths, texts, notes };
}
/** the lines and arcs through points [x, y, bulge] */
function runOf(M, pts, closed) {
  const out = [];
  for (let i = 0; i + (closed ? 0 : 1) < pts.length; i += 1) out.push(bulged(M, pts[i], pts[(i + 1) % pts.length], pts[i][2]));
  return out;
}
/** a straight line, or with a bulge (the tangent of a quarter of the arc's angle) an arc */
function bulged(M, p, q, b) {
  if (Number.isFinite(b) && Math.abs(b) < 1e-9) return { p: put(M, p), q: put(M, q) };
  const k = (1 - b * b) / (4 * b), c = [(p[0] + q[0]) / 2 - (q[1] - p[1]) * k, (p[1] + q[1]) / 2 + (q[0] - p[0]) * k];
  const r = Math.hypot(p[0] - c[0], p[1] - c[1]), a = Math.atan2(p[1] - c[1], p[0] - c[0]);
  return { c: put(M, c), u: along(M, [r, 0]), v: along(M, [0, r]), t0: a, t1: a + 4 * Math.atan(b), p: put(M, p), q: put(M, q) };
}
/** a SPLINE as {degree, knots, points, weights}, or by the points it goes through ({through: true}); null: it can't be read */
function splineOf(c, M) {
  const degree = num(c, 71, 3), knots = all(c, 40).map(Number), pts = [], fit = [];
  for (let i = 0; i < c.length; i += 2) {
    const v = Number(c[i + 1]);
    if (c[i] === 10) pts.push([v, 0]); else if (c[i] === 11) fit.push([v, 0]);
    else if (c[i] === 20 && pts.length) pts.at(-1)[1] = v; else if (c[i] === 21 && fit.length) fit.at(-1)[1] = v;
  }
  const weights = all(c, 41).map(Number);
  if (degree >= 1 && degree <= 11 && Number.isInteger(degree) && pts.length > degree && knots.length === pts.length + degree + 1 && knots.every((k, i) => !i || k >= knots[i - 1]) && knots[pts.length] > knots[degree]) {
    return { degree, knots, points: pts.map((p) => put(M, p)), weights: weights.length === pts.length ? weights : pts.map(() => 1) };
  }
  return fit.length > 1 ? { through: true, points: fit.map((p) => put(M, p)), weights: [], knots: [] } : null;
}

// ------------------------------------------------------------------ lines and arcs
// a piece of a loop: {a, b} straight, or {a, b, m, c, r, w}: an arc with its middle point, its center and the angle it goes
// round, more than 0 when it turns left
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], dot = (a, b) => a[0] * b[0] + a[1] * b[1], cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round = (p, c, w) => { const [x, y] = sub(p, c), k = Math.cos(w), s = Math.sin(w); return [c[0] + k * x - s * y, c[1] + s * x + k * y]; };
export const lengthOf = (s) => (s.c ? Math.abs(s.w) * s.r : far(s.a, s.b));
const flip = (s) => (s.c ? { ...s, a: s.b, b: s.a, w: -s.w } : { ...s, a: s.b, b: s.a });
/** the point at t (0 to 1) of a piece */
export const pointAt = (s, t) => (s.c ? round(s.a, s.c, s.w * t) : [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t]);
const arc = (a, b, c, w) => ({ a, b, m: round(a, c, w / 2), c, r: far(a, c), w });
/** how far round an arc that starts at a point is, in the way it turns */
function turnTo(s, p) {
  const u = sub(s.a, s.c), v = sub(p, s.c), w = Math.atan2(cross(u, v), dot(u, v));
  return s.w > 0 ? (w < 0 ? w + TAU : w) : w > 0 ? w - TAU : w;
}
/** the arc from a, which it leaves along t, to b; straight when it is nearly so */
function arcAlong(a, t, b) {
  const q = sub(b, a), k = 2 * cross(t, q) / (dot(q, q) || 1), w = 2 * Math.atan2(cross(t, q), dot(t, q));
  return Math.abs(w) < 1e-6 ? { a, b } : arc(a, b, [a[0] - t[1] / k, a[1] + t[0] / k], w);
}
/** the same piece with its ends moved a little */
function ended(s, a, b) {
  if (!s.c) return { ...s, a, b };
  if (far(a, s.a) + far(b, s.b) < 1e-9) return s;
  const u = sub(s.m, a), v = sub(b, a), k = 2 * cross(u, v);                     // the circle through three points
  if (Math.abs(k) < 1e-12) return { a, b, layer: s.layer, z: s.z };
  const c = [a[0] + (v[1] * dot(u, u) - u[1] * dot(v, v)) / k, a[1] + (u[0] * dot(v, v) - v[0] * dot(u, u)) / k];
  return { ...s, a, b, c, r: far(a, c), w: turnTo({ a, c, w: s.w }, b) };
}
function offPiece(s, p) {
  if (!s.c) { const d = sub(s.b, s.a); return far(p, pointAt(s, Math.max(0, Math.min(1, dot(sub(p, s.a), d) / (dot(d, d) || 1))))); }
  return Math.abs(turnTo(s, p)) <= Math.abs(s.w) ? Math.abs(far(p, s.c) - s.r) : Math.min(far(p, s.a), far(p, s.b));
}

/** Arcs along a curve, each going over into the next without a corner, none further than tol from it. at(t) gives {p, d}:
 *  the point and which way the curve goes there */
function fitArcs(at, t0, t1, tol, out, deep = 0, A = at(t0), B = at(t1)) {
  tick();
  if (out.length > LIMIT.points) throw new Error(COMPLICATED);
  const mid = [1, 2, 3, 4, 5, 6, 7].map((i) => at(t0 + (t1 - t0) * i / 8).p);
  const way = [...mid, B.p].reduce((s, p, i) => s + far(p, i ? mid[i - 1] : A.p), 0);
  if (!(way > tol / 50)) return;
  const half = () => { const t = (t0 + t1) / 2, m = at(t); fitArcs(at, t0, t, tol, out, deep + 1, A, m); fitArcs(at, t, t1, tol, out, deep + 1, m, B); };
  if (deep < 13 && far(A.p, B.p) < way * 0.6) { half(); return; }
  const flat = { a: A.p, b: B.p };
  if (deep >= 13 || mid.every((p) => offPiece(flat, p) < tol / 20)) { out.push(flat); return; }
  const unit = (d, p, q) => { const n = Math.hypot(...d), e = sub(q, p), k = Math.hypot(...e) || 1; return n > 1e-12 ? [d[0] / n, d[1] / n] : [e[0] / k, e[1] / k]; };
  const T = unit(A.d, A.p, mid[0]), U = unit(B.d, mid[6], B.p);
  const v = sub(B.p, A.p), one = 1 - dot(T, U), vt = dot(v, T) + dot(v, U);
  const d = one > 1e-9 ? (Math.sqrt(vt * vt + 2 * one * dot(v, v)) - vt) / (2 * one) : dot(v, v) / (4 * dot(v, U));
  if (d > 0 && d < 100 * way) {
    const j = [0, 1].map((x) => (A.p[x] + B.p[x] + d * (T[x] - U[x])) / 2);
    const pair = [arcAlong(A.p, T, j), flip(arcAlong(B.p, [-U[0], -U[1]], j))];
    if (pair.every((s) => Math.abs(s.w || 0) < 3) && mid.every((p) => Math.min(offPiece(pair[0], p), offPiece(pair[1], p)) <= tol)) { out.push(...pair); return; }
  }
  half();
}
/** the pieces of one item of a path, in numbers k times the file's; a whole circle is {round: true, c, r} */
function piecesOf(item, k, tol) {
  const by = (p) => [p[0] * k, p[1] * k], out = [];
  if (item.curve) {
    const { points, knots, weights, degree: n, through } = item.curve, pts = points.map(by);
    if (through) {        // only the points it goes through are given: a smooth curve through them
      const loop = far(pts[0], pts.at(-1)) < tol && pts.length > 3;
      const slope = (i) => { const p = pts[i ? i - 1 : loop ? pts.length - 2 : 0], q = pts[i < pts.length - 1 ? i + 1 : loop ? 1 : i], w = far(p, pts[i]) + far(pts[i], q) || 1; return [(q[0] - p[0]) / w, (q[1] - p[1]) / w]; };
      for (let i = 0; i + 1 < pts.length; i += 1) {
        const [p, q] = [pts[i], pts[i + 1]], L = far(p, q), a = slope(i), b = slope(i + 1);
        if (L > 0) fitArcs((t) => ({ p: [0, 1].map((x) => p[x] * (2 * t ** 3 - 3 * t * t + 1) + L * a[x] * (t ** 3 - 2 * t * t + t) + q[x] * (3 * t * t - 2 * t ** 3) + L * b[x] * (t ** 3 - t * t)),
          d: [0, 1].map((x) => p[x] * (6 * t * t - 6 * t) + L * a[x] * (3 * t * t - 4 * t + 1) + q[x] * (6 * t - 6 * t * t) + L * b[x] * (3 * t * t - 2 * t)) }), 0, 1, tol, out);
      }
      return out;
    }
    const H = pts.map((p, i) => [p[0] * weights[i], p[1] * weights[i], weights[i]]);
    for (let s = n; s < pts.length; s += 1) {
      const [t0, t1] = [knots[s], knots[s + 1]];
      if (!(t1 > t0)) continue;
      fitArcs((t) => {        // de Boor
        const d = H.slice(s - n, s + 1);
        let slope = [0, 0, 0];
        for (let r = 1; r <= n; r += 1) {
          if (r === n) slope = d[n].map((v, x) => (v - d[n - 1][x]) * n / (t1 - t0));
          for (let j = n; j >= r; j -= 1) { const lo = knots[j + s - n], hi = knots[j + 1 + s - r], a = hi > lo ? (t - lo) / (hi - lo) : 0; d[j] = d[j].map((v, x) => (1 - a) * d[j - 1][x] + a * v); }
        }
        const [x, y, w] = d[n];
        return { p: [x / w, y / w], d: [(slope[0] * w - x * slope[2]) / (w * w), (slope[1] * w - y * slope[2]) / (w * w)] };
      }, t0, t1, tol, out);
    }
    return out;
  }
  if (!item.c) return [{ a: by(item.p), b: by(item.q) }];
  const c = by(item.c), u = by(item.u), v = by(item.v), U = Math.hypot(...u), V = Math.hypot(...v);
  if (!(Math.max(U, V) > tol / 20)) return [];
  const at = (t) => ({ p: [0, 1].map((x) => c[x] + u[x] * Math.cos(t) + v[x] * Math.sin(t)), d: [0, 1].map((x) => v[x] * Math.cos(t) - u[x] * Math.sin(t)) });
  const w = item.t1 - item.t0;
  if (Math.abs(U - V) < tol / 10 && Math.abs(dot(u, v)) < 1e-4 * U * V) {
    if (Math.abs(w) > TAU - tol / U) return [{ round: true, c, r: (U + V) / 2 }];
    return [arc(item.p ? by(item.p) : at(item.t0).p, item.q ? by(item.q) : at(item.t1).p, c, cross(u, v) < 0 ? -w : w)];
  }
  if (Math.min(U, V) < tol / 10) return [];                                       // seen on edge
  // an ellipse: by quarters, so that both halves come out the same
  const step = Math.PI / 2, dir = Math.sign(w) || 1;
  const f = dir > 0 ? at : (x) => { const q = at(x); return { p: q.p, d: [-q.d[0], -q.d[1]] }; };
  for (let t = item.t0; dir * (item.t1 - t) > 1e-9;) {
    let to = dir > 0 ? (Math.floor(t / step + 1e-9) + 1) * step : (Math.ceil(t / step - 1e-9) - 1) * step;
    if (dir * (to - item.t1) > 0) to = item.t1;
    fitArcs(f, t, to, tol, out);
    t = to;
  }
  return out;
}

// ------------------------------------------------------------------ loose pieces joined into loops
/** Joins pieces end to end: {loops: [{pieces, within}], open, gaps, doubles}. near: ends this close are the same point;
 *  wide: ends this close are joined, and it is said. Where lines meet or touch in more than two ends (a line right across a
 *  plate) the outside of it all is one loop, and every field in it another one, with within: true */
export function join(pieces, near, wide) {
  const nodes = [], grid = new Map(), gaps = [], same = new Map();
  let edges = [], doubles = 0;
  const cell = (p, s, i = 0, j = 0) => `${Math.floor(p[0] / s) + i},${Math.floor(p[1] / s) + j}`;
  const round9 = (map, p, s) => { const out = []; for (let i = -1; i < 2; i += 1) for (let j = -1; j < 2; j += 1) for (const n of map.get(cell(p, s, i, j)) || []) out.push(n); return out; };
  const push = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
  const nodeAt = (p) => {
    let best = -1;
    for (const n of round9(grid, p, near)) if (far(nodes[n], p) <= (best < 0 ? near : far(nodes[best], p))) best = n;
    if (best >= 0) return best;
    nodes.push(p);
    push(grid, cell(p, near), nodes.length - 1);
    return nodes.length - 1;
  };
  const add = (i, j, s) => {
    if (i === j && lengthOf(s) < 4 * near) return;
    const k = i < j ? `${i},${j}` : `${j},${i}`;
    if ((same.get(k) || []).some((e) => !e.gone && far(pointAt(e.s, 0.5), pointAt(s, 0.5)) < 2 * near)) { doubles += 1; return; }
    const e = { i, j, s };
    push(same, k, e);
    edges.push(e);
  };
  const degrees = () => { const d = new Uint32Array(nodes.length); for (const e of edges) { d[e.i] += 1; d[e.j] += 1; } return d; };
  const tips = (deg) => nodes.map((_p, n) => n).filter((n) => deg[n] === 1);
  for (const s of pieces) { tick(); add(nodeAt(s.a), nodeAt(s.b), s); }

  // an end that lies on another line, not on its end: that line is parted there
  const loose = tips(degrees());
  if (loose.length * edges.length < 3e7) for (const n of loose) {
    const p = nodes[n], hits = edges.filter((e) => { tick(); return e.i !== n && e.j !== n && onPiece(e.s, p, near); });
    for (const e of hits) {
      e.gone = true;
      const [f, g] = parted(e.s, p);
      add(e.i, n, f);
      add(n, e.j, g);
    }
    if (hits.length) edges = edges.filter((e) => !e.gone);
  }

  // lines right across it that cross each other: parted there as well. (Not what only lies over it, such as a slot that
  // runs out over the edge: that is a loop of its own)
  if (edges.length < 4000) {
    const cuts = new Map(), many = degrees(), of = together(edges, nodes), across = new Set(nodes.flatMap((_p, n) => (many[n] > 2 ? [of(n)] : [])));
    const list = edges.filter((e) => across.has(of(e.i)));
    for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) {
      tick();
      if (of(list[i].i) === of(list[j].i)) for (const p of meets(list[i].s, list[j].s, near)) for (const e of [list[i], list[j]]) push(cuts, e, p);
    }
    for (const [e, list] of cuts) {
      e.gone = true;
      let s = e.s, from = e.i;
      const along = (p) => (s.c ? Math.abs(turnTo(e.s, p)) : far(p, e.s.a));
      for (const p of list.sort((a, b) => along(a) - along(b))) {
        const n = nodeAt(p);
        if (n === from || n === e.j) continue;
        const [f, g] = parted(s, p);
        add(from, n, f);
        [s, from] = [g, n];
      }
      add(from, e.j, s);
    }
    edges = edges.filter((e) => !e.gone);
  }

  // ends that nearly meet
  let deg = degrees();
  const ends = tips(deg), at = new Map(), of = new Map(), pairs = [], met = new Set();
  for (const n of ends) push(at, cell(nodes[n], wide), n);
  for (const e of edges) for (const n of [e.i, e.j]) if (deg[n] === 1) of.set(n, e);
  for (const n of ends) for (const m of round9(at, nodes[n], wide)) {
    tick();
    const d = far(nodes[n], nodes[m]);
    if (m > n && d <= wide && pairs.length < 1e6 && (of.get(n) !== of.get(m) || lengthOf(of.get(n).s) > 6 * d)) pairs.push([d, n, m]);
  }
  for (const [d, n, m] of pairs.sort((a, b) => a[0] - b[0])) {
    if (met.has(n) || met.has(m)) continue;
    met.add(n).add(m);
    const e = of.get(n), f = of.get(m);
    const p = (e !== f && corner(e.s, f.s, nodes[n], nodes[m], d)) || pointAt({ a: nodes[n], b: nodes[m] }, 0.5);
    if (d > 2 * near) gaps.push({ at: p, size: d });
    nodes[n] = p;
    if (f.i === m) f.i = n; else f.j = n;
  }
  for (const e of edges) e.s = ended(e.s, nodes[e.i], nodes[e.j]);          // the pieces go right to their points now

  // what hangs loose goes, from its end on; then the lines that only lead from one loop to another
  deg = degrees();
  const has = nodes.map(() => []), queue = tips(deg), off = [];
  for (const e of edges) { has[e.i].push(e); if (e.j !== e.i) has[e.j].push(e); }
  const drop = (e) => { e.gone = true; off.push(e); for (const n of [e.i, e.j]) if ((deg[n] -= 1) === 1) queue.push(n); };
  let loops = [];
  for (let again = 0; again < 40; again += 1) {
    while (queue.length) { const e = has[queue.pop()].find((q) => !q.gone); if (e) drop(e); }
    edges = edges.filter((e) => !e.gone);
    const { faces, bridges } = fieldsOf(edges, nodes);
    if (!bridges.length) { loops = loopsFrom(faces); break; }
    for (const e of bridges) drop(e);
  }
  return { loops, open: chains(off, nodes), gaps, doubles };
}
function onPiece(s, p, near) {
  if (s.c ? Math.abs(far(p, s.c) - s.r) > near : [0, 1].some((k) => p[k] < Math.min(s.a[k], s.b[k]) - near || p[k] > Math.max(s.a[k], s.b[k]) + near)) return false;
  return offPiece(s, p) <= near && far(s.a, p) > near && far(s.b, p) > near;
}
/** where two pieces cross, away from their ends */
function meets(s, t, near) {
  const box = (q) => (q.c ? [q.c[0] - q.r, q.c[1] - q.r, q.c[0] + q.r, q.c[1] + q.r] : [Math.min(q.a[0], q.b[0]), Math.min(q.a[1], q.b[1]), Math.max(q.a[0], q.b[0]), Math.max(q.a[1], q.b[1])]);
  const [a, b] = [box(s), box(t)], out = [];
  if (a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3]) return out;
  if (!s.c && !t.c) {
    const u = sub(s.b, s.a), v = sub(t.b, t.a), n = cross(u, v);
    if (Math.abs(n) > 1e-9 * Math.hypot(...u) * Math.hypot(...v)) out.push(pointAt(s, cross(sub(t.a, s.a), v) / n));
  } else if (s.c && t.c) {
    const d = sub(t.c, s.c), L = Math.hypot(...d), x = (L * L + s.r * s.r - t.r * t.r) / (2 * L || 1), h = Math.sqrt(s.r * s.r - x * x);
    if (L > near && h > 0) for (const q of [h, -h]) out.push([s.c[0] + (d[0] * x - d[1] * q) / L, s.c[1] + (d[1] * x + d[0] * q) / L]);
  } else {
    const [l, o] = s.c ? [t, s] : [s, t], u = sub(l.b, l.a), L = Math.hypot(...u), x = dot(sub(o.c, l.a), u) / L, y = cross(u, sub(o.c, l.a)) / L, h = Math.sqrt(o.r * o.r - y * y);
    if (h > 0) for (const q of [x - h, x + h]) out.push(pointAt(l, q / L));
  }
  return out.filter((p) => onPiece(s, p, near) && onPiece(t, p, near));
}
function parted(s, p) {
  if (!s.c) return [{ ...s, b: p }, { ...s, a: p }];
  const w = turnTo(s, p);
  return [{ ...s, ...arc(s.a, p, s.c, w) }, { ...s, ...arc(p, s.b, s.c, s.w - w) }];
}
/** where two straight lines whose ends p and q nearly meet would make their corner, when that is close by */
function corner(s, t, p, q, d) {
  if (s.c || t.c) return null;
  const u = sub(s.b, s.a), v = sub(t.b, t.a), n = cross(u, v);
  if (Math.abs(n) < 0.1 * Math.hypot(...u) * Math.hypot(...v)) return null;
  const x = pointAt(s, cross(sub(t.a, s.a), v) / n);
  return far(x, p) <= 1.5 * d && far(x, q) <= 1.5 * d ? x : null;
}
/** the lines that hang loose, those that are joined as one: {from, to, length, pieces} */
function chains(off, nodes) {
  const has = new Map(), out = [], seen = new Set();
  for (const e of off) for (const n of [e.i, e.j]) { if (!has.has(n)) has.set(n, []); has.get(n).push(e); }
  for (const e0 of off) {
    if (seen.has(e0)) continue;
    seen.add(e0);
    const list = [e0], ends = new Map();
    for (let k = 0; k < list.length; k += 1) for (const n of [list[k].i, list[k].j]) { ends.set(n, (ends.get(n) || 0) + 1); for (const f of has.get(n)) if (!seen.has(f)) { seen.add(f); list.push(f); } }
    const tips = [...ends].filter(([, k]) => k === 1).map(([n]) => nodes[n]);
    out.push({ from: tips[0] || nodes[e0.i], to: tips[1] || tips[0] || nodes[e0.j], length: list.reduce((n, e) => n + lengthOf(e.s), 0), pieces: list.map((e) => e.s) });
  }
  return out;
}
/** which points hang together by lines: n -> the same number for all that do */
function together(edges, nodes) {
  const root = nodes.map((_p, n) => n);
  const find = (n) => { while (root[n] !== n) { root[n] = root[root[n]]; n = root[n]; } return n; };
  for (const e of edges) root[find(e.i)] = find(e.j);
  return find;
}
/** Every field between the lines, by going round each with it on the left: {faces: [{way: pieces, at: points, group}], bridges:
 *  the lines with the same field on both sides}. The outside of what hangs together (a group) is gone round the other way */
function fieldsOf(edges, nodes) {
  // each line is two ways, 2k and 2k + 1 there and back
  const out = nodes.map(() => []), place = new Int32Array(2 * edges.length);
  const way = (h) => (h & 1 ? flip(edges[h >> 1].s) : edges[h >> 1].s), from = (h) => (h & 1 ? edges[h >> 1].j : edges[h >> 1].i);
  for (let h = 0; h < place.length; h += 1) out[from(h)].push(h);
  // the ways from a point in order round it, looked at a little further along: two can leave it alike and part later
  for (const list of out) {
    if (list.length > 2) {
      const reach = Math.min(...list.map((h) => lengthOf(edges[h >> 1].s))) / 2;
      const angle = new Map(list.map((h) => {
        const s = way(h), p = pointAt(s, s.c ? Math.min(1, 2 * Math.asin(Math.min(1, reach / (2 * s.r))) / Math.abs(s.w)) : reach / lengthOf(s));
        return [h, Math.atan2(p[1] - s.a[1], p[0] - s.a[0])];
      }));
      list.sort((a, b) => angle.get(a) - angle.get(b));
    }
    list.forEach((h, i) => { place[h] = i; });
  }
  const seen = new Int32Array(place.length).fill(-1), faces = [];
  for (let h0 = 0; h0 < seen.length; h0 += 1) {
    if (seen[h0] >= 0) continue;
    const f = { way: [], at: [] };
    for (let h = h0; seen[h] < 0;) {
      tick();
      seen[h] = faces.length;
      f.way.push(way(h));
      f.at.push(from(h));
      const list = out[from(h ^ 1)];
      h = list[(place[h ^ 1] - 1 + list.length) % list.length];
    }
    faces.push(f);
  }
  const of = together(edges, nodes);
  for (const f of faces) f.group = of(f.at[0]);
  return { faces, seen, bridges: edges.filter((_e, k) => seen[2 * k] === seen[2 * k + 1]) };
}
/** does it come through one of its corners twice, as an 8 drawn in one go */
const touchesItself = (pieces, near) => pieces.length < 1500 && pieces.some((s, i) => { tick(); for (let j = i + 1; j < pieces.length; j += 1) if (Math.abs(pieces[j].a[0] - s.a[0]) < near && Math.abs(pieces[j].a[1] - s.a[1]) < near) return true; return false; });
/** A filled shape whose outline crosses itself, as loops that don't: round what is filled of it, and round what is empty in that: [{pieces, full}] */
function untangled(pieces, near, evenodd) {
  if (pieces.length > 1500) return [];
  const nodes = [], edges = [], cuts = pieces.map(() => []), nodeAt = (p) => { let n = nodes.findIndex((q) => far(p, q) <= near); if (n < 0) n = nodes.push(p) - 1; return n; };
  for (let i = 0; i < pieces.length; i += 1) for (let j = i + 1; j < pieces.length; j += 1) { tick(); for (const p of meets(pieces[i], pieces[j], near)) { cuts[i].push(p); cuts[j].push(p); } }
  pieces.forEach((s, i) => {
    let [rest, from] = [s, nodeAt(s.a)];
    for (const p of cuts[i].sort((p, q) => (s.c ? Math.abs(turnTo(s, p)) - Math.abs(turnTo(s, q)) : far(p, s.a) - far(q, s.a)))) { const n = nodeAt(p); if (n === from) continue; const [f, g] = parted(rest, nodes[n]); edges.push({ i: from, j: n, s: f }); [rest, from] = [g, n]; }
    const to = nodeAt(s.b);
    if (to !== from) edges.push({ i: from, j: to, s: rest });
  });
  if (!edges.length) return [];
  const { faces, seen } = fieldsOf(edges, nodes), pts = pointsOf(pieces, near);
  const full = faces.map(({ way }) => {
    if (!(areaOf(way) > near * near)) return false;
    const s = way.reduce((a, b) => (lengthOf(b) > lengthOf(a) ? b : a)), m = pointAt(s, 0.5), e = pointAt(s, 0.501), L = far(m, e) || 1, off = Math.min(2 * near, lengthOf(s) / 20), x = m[0] - (e[1] - m[1]) / L * off, y = m[1] + (e[0] - m[0]) / L * off;
    let [w, n] = [0, 0];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) { const [a, b] = [pts[j], pts[i]]; if (a[1] > y !== b[1] > y && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) { n += 1; w += b[1] > a[1] ? 1 : -1; } }
    return evenodd ? n % 2 === 1 : w !== 0;
  });
  // its edge: the ways with something on their left and nothing on their right; where more than one goes on, the one furthest to the left
  const from = new Map(), out = [], heads = (s) => { const p = pointAt(s, 0.02); return Math.atan2(p[1] - s.a[1], p[0] - s.a[0]); };
  for (let h = 0; h < seen.length; h += 1) if (full[seen[h]] && !full[seen[h ^ 1]]) { const e = edges[h >> 1], [n, m] = h & 1 ? [e.j, e.i] : [e.i, e.j]; if (!from.has(n)) from.set(n, []); from.get(n).push({ s: h & 1 ? flip(e.s) : e.s, to: m }); }
  for (const [n0, list] of from) while (list.length) {
    const way = [];
    for (let n = n0, q = list.shift(); q;) {
      way.push(q.s);
      n = q.to;
      if (n === n0) break;
      const next = from.get(n) || [], back = heads(flip(q.s));
      let best = 0;
      const turn = (e) => { const a = (back - heads(e.s)) % TAU; return a <= 1e-9 ? a + TAU : a; };
      next.forEach((e, i) => { if (turn(e) < turn(next[best])) best = i; });
      q = next.splice(best, 1)[0];
    }
    if (way.length > 1 || way[0].c) out.push({ pieces: way, full: areaOf(way) > 0 });
  }
  return out;
}
function loopsFrom(faces) {
  const groups = new Map(), loops = [];
  for (const f of faces) { if (!groups.has(f.group)) groups.set(f.group, []); groups.get(f.group).push({ ...f, area: areaOf(f.way) }); }
  for (const list of groups.values()) {
    let fields = list.filter((f) => f.area > 0);
    for (const f of list.filter((q) => q.area <= 0)) {
      // the outside of it all; where it touches itself at a point it is more than one loop
      const stack = [], where = new Map(), rings = [];
      f.at.forEach((n, i) => {
        if (where.has(n)) { const ring = stack.splice(where.get(n)); for (const q of ring) where.delete(q.n); rings.push(ring); }
        where.set(n, stack.length);
        stack.push({ n, s: f.way[i] });
      });
      for (const ring of [...rings, stack]) {
        const pieces = ring.map((q) => flip(q.s)).reverse(), area = areaOf(pieces);
        const own = fields.find((q) => q.way.length === pieces.length && Math.abs(q.area - area) < 1e-9 * Math.abs(area) + 1e-15);
        loops.push({ pieces });
        if (own) fields = fields.filter((q) => q !== own);
      }
    }
    for (const f of fields) loops.push({ pieces: f.way, within: true });
  }
  return loops;
}
/** the area a loop of pieces goes round, more than 0 when it goes round to the left */
export function areaOf(pieces) {
  const o = pieces[0].a;
  return pieces.reduce((n, s) => n + cross(sub(s.a, o), sub(s.b, o)) / 2 + (s.c ? s.r * s.r * (s.w - Math.sin(s.w)) / 2 : 0), 0);
}

// ------------------------------------------------------------------ the loops, tidied up
/** The same loop with pieces that go on as one made one: {pieces} or {round: {c, r}}; many short lines round a circle are
 *  that circle (polygon: true) */
export function tidy(pieces, tol) {
  if (areaOf(pieces) < 0) pieces = pieces.map(flip).reverse();
  const whole = pieces.filter((s) => lengthOf(s) > tol / 10), s0 = whole[0];
  if (s0 && whole.every((s) => s.c && far(s.c, s0.c) < tol && Math.abs(s.r - s0.r) < tol) && Math.abs(whole.reduce((n, s) => n + s.w, 0) - TAU) < 0.02) return { round: { c: s0.c, r: s0.r } };
  const one = (s, t) => {
    if (s.c && t.c) return s.w * t.w > 0 && far(s.c, t.c) < tol / 2 && Math.abs(s.r - t.r) < tol / 2 && Math.abs(s.w + t.w) < TAU - 0.01 ? { a: s.a, b: t.b, m: round(s.a, s.c, (s.w + t.w) / 2), c: s.c, r: s.r, w: s.w + t.w } : null;
    if (s.c || t.c || (s.on || []).length > 40) return null;
    const flat = { a: s.a, b: t.b }, on = [...(s.on || []), s.b];
    return dot(sub(s.b, s.a), sub(t.b, t.a)) > 0 && on.every((p) => offPiece(flat, p) < tol / 20) ? { ...flat, on } : null;
  };
  const list = [];
  whole.forEach((s, i) => { if (i) whole[i] = ended(s, whole[i - 1].b, s.b); });      // (what was too short is gone: the next goes on from where it began)
  if (whole.length > 1) whole[0] = ended(s0, whole.at(-1).b, s0.b);
  for (const s of whole) { const m = list.length ? one(list.at(-1), s) : null; if (m) list[list.length - 1] = m; else list.push(s); }
  while (list.length > 2) { const m = one(list.at(-1), list[0]); if (!m) break; list.shift(); list[list.length - 1] = m; }
  if (list.length >= 16 && list.every((s) => !s.c)) {
    const c = [0, 1].map((k) => list.reduce((n, s) => n + s.a[k], 0) / list.length), r = list.reduce((n, s) => n + far(s.a, c), 0) / list.length, side = TAU * r / list.length;
    if (list.every((s) => Math.abs(far(s.a, c) - r) < Math.max(tol, 1e-3 * r) && lengthOf(s) < 3 * side)) return { round: { c, r }, polygon: true };
  }
  return { pieces: list.map(({ on, layer, z, ...s }) => s) };
}
/** a circle as two arcs */
export const halves = ({ c, r }) => [arc([c[0] - r, c[1]], [c[0] + r, c[1]], c, Math.PI), arc([c[0] + r, c[1]], [c[0] - r, c[1]], c, Math.PI)];
/** points along a loop, so close that lines between them stay within tol */
export function pointsOf(pieces, tol) {
  const out = [];
  for (const s of pieces) {
    const n = s.c ? Math.min(180, Math.max(2, Math.ceil(Math.abs(s.w) / (2 * Math.acos(Math.max(0, 1 - tol / Math.max(s.r, tol))))))) : 1;
    for (let i = 0; i < n; i += 1) out.push(i ? pointAt(s, i / n) : s.a);
  }
  return out;
}
/** 1: inside the loop of points, 0: outside, 0.5: on it (within tol) */
export function insideOf(pts, p, tol) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const a = pts[i], b = pts[j];
    if (Math.min(a[0], b[0]) - tol <= p[0] && Math.max(a[0], b[0]) + tol >= p[0] && Math.min(a[1], b[1]) - tol <= p[1] && Math.max(a[1], b[1]) + tol >= p[1] && offPiece({ a, b }, p) <= tol) return 0.5;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit ? 1 : 0;
}
/** where a loop crosses itself, or null */
function crossesItself(pts, tol) {
  const n = pts.length, list = pts.map((a, i) => { const b = pts[(i + 1) % n]; return { a, b, i, lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]) }; }).sort((s, t) => s.lo - t.lo);
  for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n && list[j].lo < list[i].hi; j += 1) {
    tick();
    const s = list[i], t = list[j], gap = Math.abs(s.i - t.i);
    if (gap < 2 || gap === n - 1) continue;
    const u = sub(s.b, s.a), v = sub(t.b, t.a), k = cross(u, v), w = sub(t.a, s.a);
    if (Math.abs(k) < 1e-14) continue;
    const x = cross(w, v) / k, y = cross(w, u) / k, m = tol / (Math.hypot(...u) || 1), q = tol / (Math.hypot(...v) || 1);
    if (x > m && x < 1 - m && y > q && y < 1 - q) return pointAt(s, x);
  }
  return null;
}

// ------------------------------------------------------------------ all of it
/** The unit of a drawing: what it says, unless a part of that size makes no sense (many programs write metres whatever was
 *  drawn), else inches or millimetres by its size and its holes: {unit, why: a note, or ''} */
export function unitOf(doc) {
  const box = [Infinity, Infinity, -Infinity, -Infinity], dia = [], some = doc.paths.some((x) => !x.aside);
  let whole = 0, lines = 0;
  const see = (p, r = 0) => { box[0] = Math.min(box[0], p[0] - r); box[1] = Math.min(box[1], p[1] - r); box[2] = Math.max(box[2], p[0] + r); box[3] = Math.max(box[3], p[1] + r); };
  for (const path of doc.paths) for (const q of some && path.aside ? [] : path.items) {
    if (q.curve) for (const p of q.curve.points) see(p);
    else if (q.p) { see(q.p); see(q.q); const L = far(q.p, q.q); lines += 1; if (L > 0.9 && Math.abs(L * 2 - Math.round(L * 2)) < 1e-4) whole += 1; }
    else { const r = Math.hypot(...q.u); if (q.t1 - q.t0 > 6) see(q.c, r); dia.push(2 * r); }
  }
  const size = Math.max(box[2] - box[0], box[3] - box[1]);
  if (doc.unit) {
    const [units, k] = UNITS[doc.unit], inches = size * k / (units === 'mm' ? 25.4 : 1);
    if (!(size > 0) || (inches > 0.2 && inches < 80)) return { unit: doc.unit, why: '' };
  }
  const guess = size > 40 ? 'mm' : !(size > 5) ? 'inch' : dia.length ? (Math.min(...dia) >= 2 ? 'mm' : 'inch') : doc.metric !== null ? (doc.metric ? 'mm' : 'inch') : whole / lines > 0.7 && size > 15 ? 'mm' : 'inch';
  const named = guess === 'mm' ? 'millimetres' : 'inches';
  return { unit: guess, why: doc.unit ? `The drawing says its numbers are ${NAMED[doc.unit]}, which can't be for a part of ${+size.toFixed(2)}: they are taken as ${named}` : `The drawing does not say what its numbers are: by their size they are taken as ${named}` };
}
/** The closed loops of a drawing, its numbers taken as unit (a key of UNITS; none: as unitOf() has it): {units: 'inch' | 'mm', unit, per: so many to an
 *  inch, loops, open, crossed: [{at, area: of its box}], notes, texts}. A loop: {round: {c, r} or null, pieces, area, box, pts, layer, z, within, ink: of an SVG's filled shapes (svg.js)}; it goes
 *  round to the left. scale: made this much bigger; page: the size of an SVG's page */
export function loopsOf(doc, unit = '', scale = 1) {
  start();
  const own = unit ? null : doc.scales ? { unit: doc.unit, why: '' } : unitOf(doc);
  if (own) unit = own.unit;
  const [units, one] = (doc.scales || UNITS)[unit], k = one * scale, per = units === 'mm' ? 25.4 : 1, near = 0.0008 * per, tol = 0.0005 * per;
  const shown = doc.paths.filter((p) => !p.aside), aside = doc.paths.filter((p) => p.aside), notes = [...doc.notes];
  let got = pick(shown), both = aside.length > 0 && !got.loops.length;
  if (both) got = pick(doc.paths);
  else if (aside.length) {
    // some programs put the plate's own outline on a layer called DIMENSION: then nothing else goes round it all
    const round = (l, list) => list.every((q) => q === l || (l.box[0] <= q.box[0] && l.box[1] <= q.box[1] && l.box[2] >= q.box[2] && l.box[3] >= q.box[3]));
    if (got.loops.length === 1 ? got.loops[0].round : !got.loops.some((l) => round(l, got.loops))) {
      const it = pick(aside).loops.find((l) => round(l, got.loops));
      if (it) { got = pick([...shown, ...aside.filter((p) => p.layer === it.layer)]); both = true; }
    }
  }
  const say = (text, warn = false) => notes.push({ text, warn });
  if (own && own.why) say(own.why, true);
  const show = (v) => String(+v.toFixed(per > 1 ? 2 : 3)), place = (p) => `X${show(p[0])} Y${show(p[1])}`;
  if (aside.length && !both) say(`Center lines and the like are left out: ${aside.length} on layer ${[...new Set(aside.map((p) => p.layer))].slice(0, 5).map(plain).join(', ')}`);
  if (got.gaps.length) { const big = got.gaps.reduce((a, b) => (b.size > a.size ? b : a)); say(`${got.gaps.length === 1 ? 'A gap between lines was closed:' : `${got.gaps.length} gaps between lines were closed, the widest`} ${+big.size.toFixed(per > 1 ? 3 : 4)} at ${place(big.at)}`, big.size > 0.005 * per); }
  if (got.doubles) say(`${got.doubles} ${got.doubles === 1 ? 'line was' : 'lines were'} drawn twice: taken once`);
  if (got.polygons) say(`${got.polygons === 1 ? 'A circle was' : `${got.polygons} circles were`} drawn as many short lines: taken as round`);
  if (got.crossed.length) say(`${got.crossed.length === 1 ? 'An outline crosses' : `${got.crossed.length} outlines cross`} itself, at ${got.crossed.slice(0, 3).map((q) => place(q.at)).join(' and ')}: left out`, true);
  return { units, unit, per, scale, svg: !!doc.svg, page: doc.page ? doc.page.map((v) => v * k) : null, loops: got.loops, open: got.open, crossed: got.crossed, cut: doc.cut, notes, texts: doc.texts };

  function pick(paths) {
    const loose = [], raw = [], loops = [], crossed = [];
    let polygons = 0, total = 0;
    for (const path of paths) {
      const its = path.items.flatMap((q) => piecesOf(q, k, 0.4 * tol)), mark = { layer: path.layer, z: path.z * k, ...(path.ink === undefined ? {} : { ink: path.ink, evenodd: path.evenodd }) };
      if ((total += its.length) > LIMIT.points) throw new Error(COMPLICATED);
      for (const s of its) if (s.round) raw.push({ round: { c: s.c, r: s.r }, ...mark });
      // points closer than a hair are one
      const kept = [];
      let from = null;
      for (const s of its) if (!s.round) { const q = from ? ended(s, from, s.b) : s; if (lengthOf(q) > near / 10) { kept.push(q); from = s.b; } else from ||= s.a; }
      // a path that closes is a loop, also when it comes back to its start without saying so
      if (kept.length > 1 && far(kept[0].a, kept.at(-1).b) <= near) { kept.push(ended(kept.pop(), kept.at(-1).b, kept[0].a)); raw.push({ pieces: kept, ...mark }); }
      else for (const s of kept) loose.push({ ...s, ...mark });
    }
    const joined = join(loose, near, 0.02 * per);
    let doubles = joined.doubles;
    for (const l of joined.loops) {
      const layers = new Map(), z = l.pieces[0].z;
      for (const s of l.pieces) layers.set(s.layer, (layers.get(s.layer) || 0) + 1);
      raw.push({ ...l, layer: [...layers].sort((a, b) => b[1] - a[1])[0][0], z: l.pieces.every((s) => s.z === z) ? z : NaN });
    }
    if (raw.length > LIMIT.loops) throw many(LIMIT.loops, 'closed shapes');
    for (const l of raw) {
      const t = l.round ? l : tidy(l.pieces, tol), pieces = t.round ? halves(t.round) : t.pieces;
      if (!pieces.length) continue;
      const pts = pointsOf(pieces, tol), area = areaOf(pieces);
      const box = t.round ? [t.round.c[0] - t.round.r, t.round.c[1] - t.round.r, t.round.c[0] + t.round.r, t.round.c[1] + t.round.r]
        : pts.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
      const at = t.round ? null : crossesItself(pts, near);
      // what a drawing program fills of such a shape is one or more that don't
      const parts = l.ink !== undefined && !l.apart && (at || touchesItself(pieces, near)) ? untangled(pieces, near, l.evenodd) : [];
      if (parts.length) { raw.push(...parts.map((q) => ({ ...l, pieces: q.pieces, ink: q.full ? l.ink : '', apart: true }))); continue; }
      if (at) { crossed.push({ at, area: (box[2] - box[0]) * (box[3] - box[1]) }); continue; }
      if (!(area > 1e-5 * per * per)) continue;                         // a line there and back again
      if (t.polygon) polygons += 1;
      const twin = loops.find((q) => Math.abs(q.area - area) < 8 * near * Math.sqrt(area) && q.box.every((v, i) => Math.abs(v - box[i]) < 2 * near));
      if (twin) { doubles += 1; if (l.ink !== undefined) twin.ink = l.ink; continue; }          // (what is painted last is seen)
      loops.push({ round: t.round || null, pieces, area, pts, box, layer: l.layer, z: Number.isFinite(l.z) ? l.z : null, within: !!l.within, ...(l.ink === undefined ? {} : { ink: l.ink }) });
    }
    // lines over a loop that is there already are doubles as well
    const open = joined.open.filter((o) => {
      tick();
      const on = [o.from, o.to, ...o.pieces.slice(0, 20).map((s) => pointAt(s, 0.5))];
      if (!loops.some((l) => on.every((p) => insideOf(l.pts, p, near + tol) === 0.5))) return true;
      doubles += o.pieces.length;
      return false;
    });
    return { loops, open, gaps: joined.gaps, doubles, polygons, crossed };
  }
}
