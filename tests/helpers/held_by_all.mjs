// held_by_all.mjs - what COMPARE and the card say of a program for a whole part, without a page and without a GPU: the heights that the 3D view reads back are worked out
// from the program's moves, the part's from its triangles, and the rest is what the page runs. For test_whole_held.mjs and test_make_examples.py;
//   node tests/helpers/held_by_all.mjs < [{name, part, tools, program, whole}]     prints [{name, card, holdings: [words], whole: words}]
import fs from 'node:fs';
import * as module from 'node:module';
import { pathToFileURL } from 'node:url';
import { movesOf } from './moves_of.mjs';

const S = new URL('../../', import.meta.url).href;
const { parseToolCommentProfile } = await import('../../page/tools/tools.js'), { outsideCells, threadFloors, pointTops, breakFloors, compareHeights, asideOf } = await import('../../planner/part_geom.js'), { trueWalls } = await import('../../simulator/compare/round_walls.js'), { engraveFloors } = await import('../../planner/letters/part_engrave.js');
const { rimsOf } = await import('../../planner/sides/part_piece.js'), { seenAfter } = await import('../../planner/sides/part_sides.js'), { heightsOf } = await import('../../planner/read-program/whole_now.js'), { stationsOf } = await import('../../planner/read-program/whole_view.js'), { cutThrough } = await import('../../simulator/metal/stock_hd.js');
const { placeFor, heldByAll, wholeLeft } = await import('../../simulator/compare/whole_held.js'), { heldWords } = await import('../../page/part/next_whole_hud.js');
export const TOL = 0.005, len = (v) => `${v.toFixed(3)} in`;

/** a part's highest places over a rectangle (below: its lowest), as part_view.js draws them */
export function heightsUp({ mesh, index }, lo, span, w, h, below = false) {
  const z = new Float32Array(w * h).fill(below ? Infinity : -Infinity), X = (i) => (mesh[i] - lo[0]) / span[0] * w - 0.5, Y = (i) => (mesh[i + 1] - lo[1]) / span[1] * h - 0.5;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 7, index[t + 1] * 7, index[t + 2] * 7], [ax, ay, bx, by, cx, cy] = [X(a), Y(a), X(b), Y(b), X(c), Y(c)], d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < 1e-9) continue;
    for (let j = Math.max(0, Math.ceil(Math.min(ay, by, cy))); j <= Math.min(h - 1, Math.floor(Math.max(ay, by, cy))); j++) for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); i <= Math.min(w - 1, Math.floor(Math.max(ax, bx, cx))); i++) {
      const u = ((i - ax) * (cy - ay) - (cx - ax) * (j - ay)) / d, v = ((bx - ax) * (j - ay) - (i - ax) * (by - ay)) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const q = mesh[a + 2] + u * (mesh[b + 2] - mesh[a + 2]) + v * (mesh[c + 2] - mesh[a + 2]), k = j * w + i;
      if (below ? q < z[k] : q > z[k]) z[k] = q;
    }
  }
  return z;
}

/** The holdings as judge() in next_stage.js has them. o: {part, whole, program: G-code, tools: of the table, segments: its moves as the service gives them (served() in served_moves.mjs), else movesOf()'s,
 *  cells: so many of one size along the longer side, or 'page': 1024 by 1024 whatever the shape of the block is, out of a finer map, as the 3D view has them; raw: holes that are open right through are not seen as such,
 *  as it can be on another grid} */
export function lookAll({ part, whole, program, tools, cells = 700, raw = false, segments = movesOf(program) }) {
  const list = tools.map((t) => ({ ...t, comment: t.comment || '', profile: t.profile || parseToolCommentProfile(t.comment, t.diameter) })), stations = stationsOf({ gcode: program, result: { segments } }, whole), rows = [];
  const cutOf = (from, to, box) => {
    const f = heightsOf(segments.slice(from, to), list, box, cells === 'page' ? 4096 : cells), n = 1024;
    if (cells !== 'page') return f;
    const z = new Float32Array(n * n), J = Array.from({ length: n }, (_v, j) => Math.floor((j + 0.5) / n * f.h) * f.w), I = Array.from({ length: n }, (_v, i) => Math.floor((i + 0.5) / n * f.w));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) z[j * n + i] = f.z[J[j] + I[i]];
    return { ...f, w: n, h: n, z };
  };
  for (const s of stations) {
    if (s.h.fixture || rows.some((r) => r.h === s.h)) continue;
    const placed = placeFor(part, whole, s.h), cut = cutOf(s.from, s.to, s.box), over = s.before.find((b) => b.rows[2][2] < -0.999), { lo, span, w, h } = cut;
    if (over && !raw) cutThrough(cut, cutOf(over.from, over.to, over.box), over);
    const z = heightsUp(placed, lo, span, w, h), floors = engraveFloors(placed.engravings, lo, span, w, h, threadFloors(placed.threads, lo, span, w, h)), bottom = placed.bounds.min[2];
    if (placed.broken) breakFloors(floors, z, w, h, span[0] / w, span[1] / h, placed.broken);
    const tops = pointTops(placed.threads, { lo, span, w, h, z }, trueWalls(placed, { lo, span, w, h, z }, floors, asideOf(span, w, h)));
    // (from here on as compare() in part_view.js has it)
    const seen = placed.side && seenAfter(placed.side(), { lo, span, w, h, z }, cut.z), held = (rim) => compareHeights({ stock: seen ? seen.stock : cut.z, part: z, outside: seen ? seen.outside : outsideCells(z, w, h, placed.turned), floors, w, h, lo, span, bottom, tol: TOL, turned: placed.turned || !!seen, rim, tops });
    let r = held(null);
    if (r.left && !seen) r = held(rimsOf(heightsUp(placed, lo, span, w, h, true), w, h));
    rows.push({ k: s.k, h: s.h, ...r, cut, part: { z, floors, tops }, bottom });
  }
  heldByAll(stations, rows, TOL).forEach((q, i) => Object.assign(rows[i], { now: q.now, stays: q.stays, then: q.later }));
  return { stations, rows };
}
/** what the page says: {card, holdings: [words], whole: words} */
export function saysOf({ stations, rows }, check) {
  const { left, but } = wholeLeft(rows, check, len), deep = rows.find((r) => r.gouge);
  return { card: deep ? 'cuts too deep' : !check.done ? check.words : left ? `Leaves ${len(left)} of metal on` : `All of it is made${but}`, holdings: rows.map((r) => heldWords({ ...r, mine: r, under: 0, whole: null }, stations[r.k], check, len)), whole: heldWords({ ...rows.at(-1), whole: rows }, stations.at(-1), check, len) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(JSON.parse(fs.readFileSync(0).toString()).map((o) => ({ name: o.name, ...saysOf(lookAll(o), o.whole.check) }))));
