// whole_path.js - the ways of the cutter in all holdings but the first, over the finished part at rest (waysHome() in planner/read-program/ending.js says where they are). The first one's are
// the view's own. They are written for the graphics card in small bites, so that nobody waits for them, and only there: a long program has a third of a million lines, 40 bytes each.
import { moveOf } from './view_start.js';

const BYTES = 20, LINES = 2000;          // of a corner: x y z, how far along its move, and its color with "a rapid move" in the fourth byte. LINES: written at once
const alongOf = (s, p) => { const way = s.end.map((e, a) => e - s.start[a]), l = way.reduce((n, v) => n + v * v, 0); return l ? Math.max(0, Math.min(1, way.reduce((n, v, a) => n + v * (p[a] - s.start[a]), 0) / l)) : 0; };
const linesOf = (s) => (s.points && s.points.length >= 2 ? s.points : [s.start, s.end]);

export function createWholePath(viewer) {
  let of = {}, all = [], shown = false, told = null, marked = null;
  const bytes = new ArrayBuffer(LINES * 2 * BYTES), corners = new Float32Array(bytes), colours = new Uint8Array(bytes);
  /** which of several vises a move is in: the place whose part is nearest to both its ends; -1: it goes from one to the next, and belongs to none */
  const nearest = (o, p) => { let best = 0, by = Infinity; o.places.forEach(({ mid }, i) => { const d = (p[0] - mid[0]) ** 2 + (p[1] - mid[1]) ** 2; if (d < by) { by = d; best = i; } }); return best; };
  const placeOf = (o, s) => { if (o.places.length < 2) return 0; const i = nearest(o, s.start); return nearest(o, s.end) === i ? i : -1; };
  const seg = (o, i) => (i ? of.segments[o.s.from + i] : moveOf(o.s, o.s.k, of.segments[o.s.from], 0));
  /** in the colors of setPaint(): in so many pieces, 0: in its tool's */
  const piecesOf = (s, i) => (of.paint && s.type !== 'rapid' && linesOf(s).length === 2 ? of.paint.first[i + 1] - of.paint.first[i] : 0);
  function begin(o) {
    const { gl } = viewer, n = o.s.to - o.s.from, { min, max } = o.s.box;
    Object.assign(o, { first: new Uint32Array(n + 1), i: 0, origin: min.map((v, a) => (v + max[a]) / 2), ranges: o.places.map(() => []), strong: o.places.map(() => []), buffer: gl.createBuffer() });
    let v = 0;
    for (let i = 0; i < n; i += 1) { const s = seg(o, i); o.first[i] = v; if (placeOf(o, s) >= 0) v += 2 * (piecesOf(s, o.s.from + i) || linesOf(s).length - 1); }
    o.first[n] = v;
    gl.bindBuffer(gl.ARRAY_BUFFER, o.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, v * BYTES, gl.STATIC_DRAW);
  }
  const add = (list, f, n) => { const last = list[list.length - 1]; if (last && last[0] + last[1] === f) last[1] += n; else list.push([f, n]); };
  /** one line into the bytes; at: which corner of the bytes */
  function line(o, at, a, b, da, db, c, rapid) {
    for (const [p, d, k] of [[a, da, at], [b, db, at + 1]]) {
      const j = k * (BYTES / 4), q = k * BYTES + 16;
      corners[j] = p[0] - o.origin[0]; corners[j + 1] = p[1] - o.origin[1]; corners[j + 2] = p[2] - o.origin[2]; corners[j + 3] = d;
      colours[q] = c[0] * 255; colours[q + 1] = c[1] * 255; colours[q + 2] = c[2] * 255; colours[q + 3] = rapid ? 255 : 0;
    }
  }
  /** the next lines of it; true: it has all of them. (A round move with more lines than there is room for goes on where it was) */
  function bite(o) {
    const { gl } = viewer, n = o.s.to - o.s.from, from = o.first[o.i] + (o.done || 0);
    let at = 0;
    for (; o.i < n && at < 2 * LINES; o.i += o.done ? 0 : 1) {
      const count = o.first[o.i + 1] - o.first[o.i];
      if (!count) continue;
      const i = o.s.from + o.i, s = seg(o, o.i), rapid = s.type === 'rapid', many = piecesOf(s, i), p = linesOf(s), long = many ? Math.hypot(...s.end.map((e, a) => e - s.start[a])) : 0, own = many ? null : of.paint && rapid ? of.paint.colours[0] : viewer.colourOf(s), place = placeOf(o, s), v = o.first[o.i];
      let k = (o.done || 0) / 2, d = o.along || 0;
      const on = (t) => s.start.map((q, a) => q + (s.end[a] - q) * t);
      for (; k < count / 2 && at < 2 * LINES; k += 1, at += 2) {
        if (many) {
          const f = of.paint.first[i], was = k ? of.paint.till[f + k - 1] : 0, to = of.paint.till[f + k], kind = of.paint.kind[f + k];
          line(o, at, on(was), on(to), was * long, to * long, of.paint.colours[kind], false);
          if (kind === of.paint.strong) add(o.strong[place], v + 2 * k, 2);
        } else { const l = Math.hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1], p[k + 1][2] - p[k][2]); line(o, at, p[k], p[k + 1], d, d + l, own, rapid); d += l; }
      }
      o.done = k < count / 2 ? 2 * k : 0;
      o.along = o.done ? d : 0;
      if (!o.done) add(o.ranges[place], v, count);
    }
    if (at) { gl.bindBuffer(gl.ARRAY_BUFFER, o.buffer); gl.bufferSubData(gl.ARRAY_BUFFER, from * BYTES, colours.subarray(0, at * BYTES)); }
    if (o.i < n) return false;
    o.ready = true;
    return true;
  }
  const marks = (o) => { const out = o.places.map(() => []); if (marked) for (let i = 0, n = o.s.to - o.s.from; i < n; i += 1) { const s = of.segments[o.s.from + i], count = o.first[i + 1] - o.first[i]; if (count && marked.has(s.line) && !(of.paint && s.type === 'rapid')) add(out[placeOf(o, seg(o, i))], o.first[i], count); } return out; };
  const ready = () => !!of.of && all.every((o) => o.ready);
  function tell() {
    const list = !shown || !ready() ? [] : all.map((o) => { const m = marks(o); return { buffer: o.buffer, origin: o.origin, places: o.places.map((q, i) => ({ rows: q.rows, shift: q.shift, ranges: o.ranges[i], strong: o.strong[i], marked: m[i] })) }; });
    if (!list.length && told && !told.length) return;
    told = list;
    viewer.setOthers(list);
  }
  const drop = () => { const { gl } = viewer; viewer.setOthers([]); if (gl) for (const o of all) if (o.buffer) gl.deleteBuffer(o.buffer); all = []; told = null; of = {}; };
  return {
    /** what they are of: by: the program's holdings, ways: waysHome(), segments: all of its moves, paint: setPaint()'s for all of them, or null */
    set(by, ways, segments, paint, name = paint) {
      if (of.of === by && of.name === name) return;
      drop();
      of = { of: by, segments, paint, name };
      all = ways().map((w) => ({ ...w }));
    },
    /** so many ms of it; true: all is there */
    more(ms, clock = () => performance.now()) {
      const end = clock() + ms;
      if (!of.of || ready()) return !!of.of;
      do {
        const o = all.find((q) => !q.ready);
        if (!o) break;
        if (!o.buffer) begin(o);
        bite(o);
      } while (clock() < end);
      if (ready()) tell();
      return ready();
    },
    /** drawn or not */
    show(on) { if (shown === !!on) return; shown = !!on; tell(); },
    mark(lines) { if (marked === lines) return; marked = lines; if (shown) tell(); },
    get ready() { return ready(); },
    drop,
    /** The move that is drawn nearest to a place of the view (CSS pixels), within 8 of them: {i: which one of the program, t: how far along it, p: that place in its own holding's program, k: which holding}, or null.
     *  first: {s, from, to}: the holding whose lines are the view's own; rapids: those count, too; hides(p): is this place, as home has it, behind the metal? */
    nearest(x, y, { first, rapids = false, hides = () => false } = {}) {
      if (!of.of) return null;
      const zero = viewer.placeOf([0, 0, 0]), on = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((p) => viewer.placeOf(p).map((v, i) => v - zero[i])), found = [];
      const look = (s, places, which, get) => {
        const flat = places.map((q) => { const by = [0, 1].map((k) => [0, 1, 2].map((a) => on[0][k] * q.rows[0][a] + on[1][k] * q.rows[1][a] + on[2][k] * q.rows[2][a])), to = [0, 1].map((k) => zero[k] + on[0][k] * q.shift[0] + on[1][k] * q.shift[1] + on[2][k] * q.shift[2]); return (p, k) => by[k][0] * p[0] + by[k][1] * p[1] + by[k][2] * p[2] + to[k]; });
        for (let i = 0, n = s.to - s.from; i < n; i += 1) {
          const m = get(i), rapid = m.type === 'rapid', at = rapid && !rapids ? -1 : which(m);
          if (at < 0) continue;
          const f = flat[at], p = linesOf(m);
          let [ax, ay] = [f(p[0], 0), f(p[0], 1)];
          for (let j = 1; j < p.length; j += 1) {
            const bx = f(p[j], 0), by = f(p[j], 1), ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey, t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / l2)) : 0, d = Math.hypot(ax + ex * t - x, ay + ey * t - y);
            if (d < 8) found.push({ d, m, i: s.from + i, k: s.k, q: places[at], a: p[j - 1], b: p[j], u: t });
            ax = bx; ay = by;
          }
        }
      };
      if (first) look(first, [{ rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shift: [0, 0, 0] }], () => 0, (i) => of.segments[first.from + i]);
      if (ready()) for (const o of all) look(o.s, o.places, (m) => placeOf(o, m), (i) => seg(o, i));
      for (const c of found.sort((a, b) => a.d - b.d)) {
        const p = c.a.map((v, a) => v + (c.b[a] - v) * c.u);
        if (!hides(c.q.rows.map((r, a) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + c.q.shift[a]))) return { i: c.i, k: c.k, t: alongOf(c.m, p), p };
      }
      return null;
    },
  };
}
