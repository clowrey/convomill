// draw_check.mjs - holds a part's drawing (planner/make-drawings/draw_layout.js) against the part itself, for test_draw.mjs: the round holes are found here once more, straight from the
// faces in the file, and what the drawing says of them is read back from its texts alone, as somebody with the paper in his hand would do it.
import fs from 'node:fs';
import { setupFrame } from '../../planner/part_geom.js';
import { overlap, crosses, textWidth } from '../../planner/make-drawings/draw_layout.js';

/** every part in fixtures/part_*.json: [[name, part]] */
export function allParts() {
  const dir = new URL('../test-data/parts/', import.meta.url), out = [];
  for (const f of fs.readdirSync(dir).filter((q) => /^part_.*\.json$/.test(q)).sort()) {
    const j = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')), name = f.slice(5, -5);
    for (const [k, v] of j.faces ? [['', j]] : Object.entries(j)) { const p = v && v.part ? v.part : v; if (p && p.faces && p.verts) out.push([k ? `${name}.${k}` : name, p]); }
  }
  return out;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** the round holes by the faces alone: [{c: a place on its middle line, d: which way that goes, r}], inches from the part's zero. Walls round one line with one radius are one hole */
export function holesInFile(part) {
  const k = part.units === 'mm' ? 1 / 25.4 : 1, { rows, zero } = setupFrame(part.setups[0], part.bounds), turn = (p) => rows.map((r) => dot(r, p)), put = (p) => turn(p).map((v, i) => (v - zero[i]) * k), out = [];
  let v0 = 0;
  for (const f of part.faces) {
    const pts = Array.from({ length: f.v }, (_v, i) => put(part.verts.slice(3 * (v0 + i), 3 * (v0 + i) + 3)));
    v0 += f.v;
    if (f.type !== 'CYLINDER' || !f.hole) continue;
    const c = put(f.axis.slice(0, 3)), d = turn(f.axis.slice(3)), r = f.radius * k, off = (q) => { const v = q.c.map((x, i) => x - c[i]), t = dot(v, d); return Math.hypot(...v.map((x, i) => x - t * d[i])); };
    const was = out.find((q) => Math.abs(q.r - r) < 2e-4 && Math.abs(dot(q.d, d)) > 1 - 1e-6 && off(q) < 2e-4);
    if (was) was.pts.push(...pts); else out.push({ c, d, r, pts: [...pts] });
  }
  // round all the way: no gap of more than a sixth of it
  return out.filter((q) => {
    const e = Math.abs(q.d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], x = [q.d[1] * e[2] - q.d[2] * e[1], q.d[2] * e[0] - q.d[0] * e[2], q.d[0] * e[1] - q.d[1] * e[0]], y = [q.d[1] * x[2] - q.d[2] * x[1], q.d[2] * x[0] - q.d[0] * x[2], q.d[0] * x[1] - q.d[1] * x[0]];
    const t = q.pts.map((p) => { const v = p.map((s, i) => s - q.c[i]); return Math.atan2(dot(v, y), dot(v, x)); }).sort((a, b) => a - b);
    return Math.max(t[0] + 2 * Math.PI - t.at(-1), ...t.slice(1).map((s, i) => s - t[i])) < 1.06;
  });
}

/** a number as it is written, in inches; mm: the drawing is in millimetres */
export const readNumber = (t, mm) => { const m = /[−-]?\d*\.?\d+/.exec(t); return m ? Number(m[0].replace('−', '-')) / (mm ? 25.4 : 1) : NaN; };
/** Where things lie by the written sizes alone: for each axis [{at: where it is drawn, is: what the numbers add up to}], counted from the zero */
export function readBack(d) {
  const { sizes } = d, mm = sizes.units === 'mm', near = (a, b) => Math.abs(a - b) < 4e-4;
  return [0, 1, 2].map((a) => {
    const zero = sizes.datum[a], known = [{ at: zero, is: 0 }], lines = sizes.items.filter((q) => q.kind === 'dist' && q.axis === a).flatMap((q) => [q, ...(q.also || []).map(([x, y]) => ({ ...q, a: x, b: y }))]), find = (v) => known.find((q) => near(q.at, v)), add = (at, is) => { if (!find(at)) { known.push({ at, is }); return true; } return false; };
    for (const q of sizes.items) if (q.kind === 'row' && q.axis === a) for (const e of q.at) add(e.v, e.zero ? 0 : readNumber(e.text, mm));
    for (const t of sizes.tables) for (const r of t.rows) { const i = t.axes.indexOf(a); if (i >= 0) add(r.at[a], [r.x, r.y][i]); }
    // (from the middle of something round to its rim it is half of what is written)
    for (const q of sizes.items) if (q.kind === 'note' && q.of === 'round') for (const e of q.at) { const v = readNumber(q.lines[0].replace(/^\d+× /, '').slice(1), mm) / 2; if (Math.abs(readNumber(q.lines[0].replace(/^\d+× /, '').slice(1), mm) / 2 - e.r) < 1e-3 && [0, 1, 2].findIndex((x) => ({ top: 2, bottom: 2, front: 1, back: 1, left: 0, right: 0 })[q.view] === x) !== a) lines.push({ a: e.p[a] - e.r, b: e.p[a], text: String(v * (mm ? 25.4 : 1)) }); }
    for (let more = true; more;) {
      more = false;
      for (const q of lines) {
        const v = readNumber(q.text.replace(/^\d+× /, ''), mm);
        if (sizes.from[a] === 'middle' && near(q.a + q.b, 2 * zero)) more = add(q.a, -v / 2) || add(q.b, v / 2) || more;
        const [p, r] = [find(q.a), find(q.b)];
        if (p && !r) more = add(q.b, p.is + v) || more;
        if (r && !p) more = add(q.a, r.is - v) || more;
      }
    }
    return known;
  });
}
/** what is said of holes on the drawing: [{at: [x, y, z] as drawn, dia: as written, axis, where: [x, y, z] by the numbers (null along its own axis, NaN: not said), words}] */
export function holesOnDrawing(d) {
  const { sizes } = d, mm = sizes.units === 'mm', known = readBack(d), out = [];
  const place = (at, axis) => at.map((v, a) => { if (a === axis) return null; const q = known[a].find((x) => Math.abs(x.at - v) < 4e-4); return q ? q.is + sizes.datum[a] : NaN; });
  for (const q of sizes.items.filter((x) => x.kind === 'note' && x.of === 'hole')) {
    const [, many = '1', dia] = /^(?:(\d+)× )?⌀([\d.]+)/.exec(q.lines[0]);
    if (Number(many) !== q.holes.length) throw new Error(`${q.lines[0]} points at ${q.holes.length}`);
    for (const h of q.holes) {
      let where = place(h.at, h.axis);
      const on = q.lines.find((t) => /EQ SP ON/.test(t));
      if (on) {
        // from the circle, how many there are and the angle of the first
        const r = readNumber(/⌀([\d.]+)/.exec(on)[1], mm) / 2, first = Number((/1ST AT ([\d.]+)/.exec(on) || [0, NaN])[1]), c = place(q.circle.at, h.axis), [i, j] = [0, 1, 2].filter((a) => a !== h.axis);
        const want = Math.atan2(h.at[j] - q.circle.at[j], h.at[i] - q.circle.at[i]) * 180 / Math.PI, step = 360 / q.holes.length, off = (t) => Math.abs(((t - want + 540) % 360) - 180);
        const t = (Number.isFinite(first) ? [first] : [0, 90, 180, 270]).flatMap((s) => q.holes.map((_h, n) => s + n * step)).sort((a, b) => off(a) - off(b))[0] * Math.PI / 180;
        where = [...c];
        where[i] = c[i] + r * Math.cos(t);
        where[j] = c[j] + r * Math.sin(t);
      }
      out.push({ at: h.at, dia: readNumber(dia, mm), axis: h.axis, tilt: h.tilt, r: h.r, where, words: q.lines });
    }
  }
  for (const q of sizes.items.filter((x) => x.kind === 'note' && x.of === 'pocket' && x.pockets && /^(?:GROOVE )?⌀/.test(x.lines[0]))) { const p = q.pockets[0]; out.push({ at: p.at, dia: readNumber(q.lines[0].replace(/^.*?⌀/, ''), mm), axis: p.axis, r: p.r, where: place(p.at, p.axis), words: q.lines }); }
  for (const t of sizes.tables) for (const r of t.rows.filter((x) => x.hole)) out.push({ at: r.at, dia: readNumber(/⌀([\d.]+)/.exec(r.words)[1], mm), axis: r.hole.axis, r: r.hole.r, where: place(r.at, r.hole.axis), words: [r.words] });
  return out;
}
/** what is wrong with the holes of a drawing, in words; [] when each hole of the file is said once, with its size and its place */
export function wrongHoles(part, d) {
  const out = [], file = holesInFile(part), said = holesOnDrawing(d), mm = d.sizes.units === 'mm';
  for (const h of file) {
    const ax = h.d.findIndex((v) => Math.abs(v) > 0.999999), name = `the ${(2 * h.r).toFixed(4)} hole at ${h.c.map((v) => v.toFixed(3)).join(' ')}`;
    const on = said.filter((q) => (ax < 0 ? q.tilt && Math.abs(q.r - h.r) < 3e-4 && Math.abs(dot(q.tilt, h.d)) > 0.9999 : q.axis === ax && [0, 1, 2].every((a) => a === ax || Math.abs(q.at[a] - h.c[a]) < 3e-4)));
    // (a counterbore's size is in the words of its hole)
    const size = on.filter((q) => (q.words.filter((t) => !/EQ SP/.test(t)).join(' ').match(/⌀([\d.]+)/g) || []).some((t) => Math.abs(readNumber(t, mm) - 2 * h.r) < 6e-4));
    // (the walls of pockets between ribs, that lie round one middle: each pocket says its radii)
    if (!size.length && d.sizes.items.some((q) => q.of === 'pocket' && (q.pockets || []).some((p) => p.axis === ax && (p.radii || []).some((c) => Math.abs(c.r - h.r) < 3e-4)))) continue;
    if (size.length !== 1) out.push(`${name} is said ${size.length} times`);
    for (const q of on) q.where.forEach((v, a) => { if (v !== null && ax >= 0 && !(Math.abs(v - h.c[a]) < 1.1e-3)) out.push(`${name} lies at ${'XYZ'[a]} ${v} by the numbers`); });
  }
  for (const q of said) if (!file.some((h) => Math.abs(h.r - q.r) < 3e-4)) out.push(`there is no hole ${q.words[0]} in the part`);
  return out;
}

/** What lies on something else on the paper, in words; [] when nothing does */
export function lyingOver(d) {
  const out = [], all = d.items.flatMap((q) => q.boxes.map((b) => ({ q, b }))), page = [8, 8, d.page.w - 8, d.page.h - 8], moved = (b, at) => [b[0] + at[0], b[1] + at[1], b[2] + at[0], b[3] + at[1]], blocks = d.blocks.map((b) => ({ name: b.name, own: moved(b.own, b.at) }));
  const outside = (b) => b[0] < page[0] - 0.01 || b[1] < page[1] - 0.01 || b[2] > page[2] + 0.01 || b[3] > page[3] + 0.01;
  for (const [i, { q, b }] of all.entries()) {
    if (outside(b)) out.push(`${q.id} is over the edge of the page`);
    for (const { q: r, b: c } of all.slice(i + 1)) if (q !== r && overlap(b, c, -0.05)) out.push(`${q.id} lies on ${r.id}`);
    for (const v of blocks) if (!(q.tag && v.name === q.view) && v.name !== q.id && overlap(b, v.own, -0.05)) out.push(`${q.id} lies on ${v.name}`);
    if (!q.tag) for (const r of d.items) if (r !== q && r.prims.some((p) => p.k === 'line' && p.layer === 'dim' && crosses(p.a, p.b, b))) out.push(`a line of ${r.id} goes through ${q.id}`);
  }
  for (const [i, v] of blocks.entries()) {
    if (outside(v.own)) out.push(`${v.name} is over the edge of the page`);
    for (const w of blocks.slice(i + 1)) if (overlap(v.own, w.own, -0.05)) out.push(`${v.name} lies on ${w.name}`);
  }
  return out;
}

/** the flat walls whose place no written size gives: [text]. What a pocket's or a hole's own words say is said */
export function unsaidWalls(part, d) {
  const { sizes } = d, known = readBack(d), out = [], k = part.units === 'mm' ? 1 / 25.4 : 1, { rows, zero } = setupFrame(part.setups[0], part.bounds), put = (p) => rows.map((r, i) => (dot(r, p) - zero[i]) * k), own = new Set([...sizes.pockets.flatMap((p) => [...p.walls, p.bottom]), ...sizes.items.flatMap((q) => q.faces || [])]);
  // (a groove in a bore is said in one line with it: its two sides are how far down it is and how wide)
  const told = sizes.items.flatMap((q) => q.lines || []).map((t) => /^GROOVE .* \u00d7 (.+) WIDE, (.+) DOWN$/.exec(t)).filter(Boolean).map((m) => readNumber(m[1], false));
  const grooves = (part.grooves || []).filter((g) => told.some((wide) => [1, 1 / 25.4].some((u) => Math.abs(wide * u - g.wide * k) < 1.1e-3))).map((g) => { const top = put(g.at), a = [0, 1, 2].find((x) => Math.abs(rows[x]['XYZ'.indexOf(g.face[1])]) > 0.5); return { a, at: [top[a], top[a] - g.wide * k] }; });
  let v0 = 0;
  part.faces.forEach((f, i) => {
    const pts = Array.from({ length: f.v }, (_v, n) => put(part.verts.slice(3 * (v0 + n), 3 * (v0 + n) + 3)));
    v0 += f.v;
    if (f.type !== 'PLANE' || own.has(i)) return;
    if (grooves.some((g) => g.at.some((v) => pts.every((p) => Math.abs(p[g.a] - v) < 1e-4)))) return;
    const a = [0, 1, 2].find((x) => pts.every((p) => Math.abs(p[x] - pts[0][x]) < 1e-5));
    if (a === undefined || known[a].some((q) => Math.abs(q.at - pts[0][a]) < 4e-4 && Math.abs(q.is + sizes.datum[a] - pts[0][a]) < 1.1e-3)) return;
    if (sizes.holes.some((h) => { const w = h.tilt || [0, 1, 2].map((x) => Number(x === h.axis)), R = Math.max(...h.levels.map((l) => l.r)) + 1e-3; return pts.every((p) => { const v = p.map((x, n) => x - h.at[n]), t = dot(v, w); return Math.hypot(...v.map((x, n) => x - t * w[n])) < R; }); })) return;
    out.push(`the wall at ${'XYZ'[a]} ${pts[0][a].toFixed(4)}`);
  });
  return out;
}
/** sizes that the others give already: [ids]. Those in brackets are allowed to */
export function givenTwice(d) {
  const { sizes } = d, out = [];
  for (const a of [0, 1, 2]) {
    const at = [], of = [], knot = (v) => { let i = at.findIndex((q) => Math.abs(q - v) < 3e-4); if (i < 0) { i = at.push(v) - 1; of.push(i); } while (of[i] !== i) i = of[i]; return i; };
    for (const q of sizes.items) for (const [p, r] of q.kind === 'dist' && q.axis === a && !q.ref ? [[q.a, q.b]] : q.kind === 'row' && q.axis === a ? q.at.filter((e) => !e.zero).map((e) => [sizes.datum[a], e.v]) : []) { const [i, j] = [knot(p), knot(r)]; if (i === j) out.push(q.id); else of[i] = j; }
  }
  return out;
}

/**
 * Lines and words that meet on the paper though a reader needs them apart: [{kind, of, on}] in words, [] when nothing does. Stricter than lyingOver(): here also the view's names, the marks of the
 * section, engraved letters (as one box each), circles that holes lie on, and what a leader runs over on its way.
 * kind: 'words' two texts on each other; 'line' a line through words; 'engraved' a leader or a size's line through engraved letters; 'mark' a leader on the mark of the section; 'along' a leader that lies
 * on another line so that they look like one; 'hole' a leader through a hole it is not about; 'cross' two leaders over each other
 */
export function meetings(d) {
  const out = [], say = (kind, of, on) => out.push({ kind, of, on }), segs = (p) => (p.k === 'line' ? [[p.a, p.b]] : p.k === 'arc' ? Array.from({ length: 48 }, (_v, i) => [i, i + 1].map((j) => { const a = p.a0 + (p.a1 - p.a0) * j / 48; return [p.c[0] + p.r * Math.cos(a), p.c[1] + p.r * Math.sin(a)]; })) : p.pts.slice(1).map((q, i) => [p.pts[i], q])), less = (b, e) => [b[0] + e, b[1] + e, b[2] - e, b[3] - e];
  const box = (p) => { const w = textWidth(p.text, p.cap), s = p.anchor === 'middle' ? -w / 2 : p.anchor === 'end' ? -w : 0; return less(p.turn ? [p.at[0] - p.cap, p.at[1] + s, p.at[0], p.at[1] + s + w] : [p.at[0] + s, p.at[1], p.at[0] + s + w, p.at[1] + p.cap], 0.15); };
  const words = [...d.prims.filter((p) => p.k === 'text').map((p) => ({ id: p.of || `"${p.text}"`, b: box(p) })), ...d.items.flatMap((q) => q.prims.filter((p) => p.k === 'text').map((p) => ({ id: q.id, b: box(p) })))];
  const lines = [...d.items.flatMap((q) => q.prims.filter((p) => p.k === 'line').map((p) => ({ id: q.id, view: q.view, s: [p.a, p.b], leader: !!q.note }))), ...d.prims.filter((p) => /^c(enter|utline2?)$/.test(p.layer) || p.of === 'the mark of the section').flatMap((p) => (p.k === 'text' ? [] : segs(p).map((s) => ({ id: p.of || `a ${p.layer === 'center' ? 'middle line' : 'line of the section'}`, s, mark: p.layer !== 'center' && p.layer !== 'cutline2' }))))];
  const marks = new Map();
  for (const p of d.prims) if (p.layer === 'mark' && p.word !== undefined) { const k = `${p.of} ${p.word}`; if (!marks.has(k)) marks.set(k, []); marks.get(k).push(...segs(p).flat()); }
  const engraved = [...marks].map(([id, pts]) => ({ id, b: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))] }));
  words.forEach((w, i) => { for (const v of words.slice(i + 1)) if ((w.id !== v.id || /^"/.test(w.id)) && overlap(w.b, v.b)) say('words', w.id, v.id); });
  for (const w of words) { const met = new Set(lines.filter((l) => l.id !== w.id && crosses(...l.s, w.b)).map((l) => l.id)); for (const id of met) say('line', id, w.id); }
  // (its own leader may end in the letters it is about, no more)
  for (const e of engraved) { const met = new Set(lines.filter((l) => !String(e.id).startsWith(l.id) && crosses(...l.s, less(e.b, 0.1))).map((l) => l.id)); for (const id of met) say('engraved', id, e.id); }
  const leaders = lines.filter((l) => l.leader), cut = ([a, b], [c, e]) => { const s = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return s(a, b, c) * s(a, b, e) < 0 && s(c, e, a) * s(c, e, b) < 0; }, off = (p, [a, b]) => { const v = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2 || 1))); return Math.hypot(p[0] - a[0] - t * v[0], p[1] - a[1] - t * v[1]); };
  const holes = d.prims.filter((p) => p.k === 'arc' && p.layer === 'visible' && p.a1 - p.a0 > 6.2);
  leaders.forEach((l, i) => {
    const long = Math.hypot(l.s[1][0] - l.s[0][0], l.s[1][1] - l.s[0][1]);
    for (const m of leaders.slice(i + 1)) if (m.id !== l.id && cut(l.s, m.s)) say('cross', l.id, m.id);
    for (const m of lines) {
      if (m.id === l.id) continue;
      if (m.mark && cut(l.s, m.s)) say('mark', l.id, m.id);
      // beside each other for three millimetres
      const n = Math.ceil(long / 0.5), near = Array.from({ length: n + 1 }, (_v, k) => off([0, 1].map((a) => l.s[0][a] + k / n * (l.s[1][a] - l.s[0][a])), m.s) < 0.35).filter(Boolean).length;
      if (near * 0.5 > 3) say('along', l.id, m.id);
    }
    for (const h of holes) { const [a, b] = l.s, inside = (p) => Math.hypot(p[0] - h.c[0], p[1] - h.c[1]) < h.r + 0.1; if (h.r > 0.4 && !inside(a) && !inside(b) && off(h.c, l.s) < h.r - 0.15) say('hole', l.id, `a hole of ${(2 * h.r).toFixed(1)} mm on the paper`); }
  });
  return out;
}
