// check_rounds.mjs - is a rounded edge along a curved wall cut smooth? From the G-code alone: a ball or bull cutter that goes along it at one height must go round, too.
//   node check_rounds.mjs STATIC PROGRAM.ngc ...      also .dp, with PROGRAM.args beside it as in examples/programs; TOOLS=tools.json: the tool table (else the simulator's)
// Where its way is made of straight pieces with a small turn at each end, the metal beside it gets a row of notches, one at every turn: so it was with the drawer pull, whose bow had been
// drawn with pieces of 8 mm. How high a notch is comes from the piece and its two turns: that far is the middle of the piece from the round that the pieces stand for. An arc counts by
// the turns that are left at its ends. A straight edge that runs into a round one is no notch: there the next piece is short. Where the face lies nearly level a way that is off to its side
// hardly makes it any higher: how steep it is there is seen from the next pass over or under it. What a later pass goes over again, lower, says nothing.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { movesOf } from './check_load.mjs';

const LEAST = 0.01, CORNER = 0.6, SLOPE = 0.05;          // radians: less is no turn, more is a corner of the part; and how much a way at one height may rise or fall
const SAME = 0.002, BESIDE = 0.12, UNDER = 0.05;         // inches: a way over the same place; the next pass is no further off than this, to its side and in height
/** of one of the files in examples/programs: how many inches one of its units is, when it is a conversational one, else 0 */
export const unitOf = (file) => (!/\.dp$/.test(file) ? 0 : fs.existsSync(file.replace(/dp$/, 'args')) && /units mm/.test(fs.readFileSync(file.replace(/dp$/, 'args'), 'utf8')) ? 1 / 25.4 : 1);
/** the highest notch: {high: inches, at: [x, y, z], tool, line, long: from one notch to the next, times: how many pieces are out by more than `most`}. moves: [{from, to, rapid, tool, line, arc}] as movesOf() says them */
export function notchesIn(moves, round, most = 0.0005) {
  const worst = { high: 0, at: null, tool: 0, line: 0, long: 0, times: 0 };
  const all = [], found = [];
  let run = [];
  const end = () => {
    const closed = run.length > 2 && Math.hypot(...[0, 1].map((i) => run[0].a[i] - run[run.length - 1].b[i])) < 1e-4, N = run.length, turn = (p, q) => { const t = p && q ? Math.abs(Math.atan2(p.out[0] * q.in[1] - p.out[1] * q.in[0], p.out[0] * q.in[0] + p.out[1] * q.in[1])) : 0; return t < LEAST || t > CORNER ? 0 : t; };
    run.forEach((p, i) => {
      const was = run[i - 1] || (closed ? run[N - 1] : null), next = run[i + 1] || (closed ? run[0] : null), t = [turn(was, p), turn(p, next)];
      if (!t[0] || !t[1]) return;
      const high = Math.min(p.long, 2 * was.long, 2 * next.long) / 2 * Math.tan((t[0] + t[1]) / 8);
      if (high > most / 5) found.push({ p, high, n: all.length + i });
    });
    all.push(...run);
    run = [];
  };
  for (const { from: a, to: b, rapid, tool, line, arc } of moves) {
    const flat = Math.hypot(b[0] - a[0], b[1] - a[1]), long = arc ? Math.abs(arc.sweep) * arc.r : flat;
    if (rapid || !round(tool) || Math.abs(b[2] - a[2]) > SLOPE * long || (run.length && run[run.length - 1].tool !== tool)) { end(); if (rapid || !round(tool) || Math.abs(b[2] - a[2]) > SLOPE * long) continue; }
    if (long < 1e-5) continue;
    const way = arc ? [arc.a, arc.a + arc.sweep].map((g) => [-Math.sin(g) * Math.sign(arc.sweep), Math.cos(g) * Math.sign(arc.sweep)]) : [0, 0].map(() => [(b[0] - a[0]) / flat, (b[1] - a[1]) / flat]);
    run.push({ a, b, in: way[0], out: way[1], long, tool, line, arc });
  }
  end();
  const off = (q, x, y) => { if (q.arc) { const { cx, cy, r, a, sweep } = q.arc, g = Math.atan2(y - cy, x - cx) - a, w = Math.sign(sweep) * g, on = ((w % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); return on <= Math.abs(sweep) ? Math.abs(Math.hypot(x - cx, y - cy) - r) : Math.min(...[q.a, q.b].map((e) => Math.hypot(x - e[0], y - e[1]))); } const [u, v] = [q.b[0] - q.a[0], q.b[1] - q.a[1]], t = Math.max(0, Math.min(1, ((x - q.a[0]) * u + (y - q.a[1]) * v) / (u * u + v * v || 1))); return Math.hypot(x - q.a[0] - t * u, y - q.a[1] - t * v); };
  for (const { p, high: flat, n } of found) {
    const [x, y, z] = p.a;
    let steep = 0, near = Infinity, again = false;
    for (let i = 0; i < all.length && !again; i++) {
      const q = all[i], up = Math.abs(q.a[2] - z);
      if (q.tool !== p.tool || up < 1e-5 || (up > UNDER && i < n)) continue;
      const d = off(q, x, y);
      if (d < SAME && i > n && q.a[2] < z) again = true;
      if (d < BESIDE && up < UNDER && Math.hypot(d, up) < near) { near = Math.hypot(d, up); steep = up / near; }
    }
    const high = flat * (near < Infinity ? steep : 1);
    if (again || !high) continue;
    if (high > most) worst.times += 1;
    if (high > worst.high) Object.assign(worst, { high, at: p.a, tool: p.tool, line: p.line, long: p.long });
  }
  return worst;
}
/** the moves of a conversational program, as movesOf() says those of G-code. k: inches in one of its units */
function dpMoves(text, k, each) {
  let [x, y, z, tool, line] = [0, 0, 5, 0, 0];
  for (const raw of text.split('\n')) {
    line += 1;
    const m = /^N\d+\s*\(([0129])\)(.*)\$/.exec(raw.trim());
    if (!m) continue;
    const w = Object.fromEntries([...m[2].matchAll(/([A-Z])(-?\d*\.?\d*)/g)].map(([, a, v]) => [a, Number(v)]));
    if (m[1] === '9') { if (w.T) tool = w.T; continue; }
    const to = [w.X === undefined ? x : w.X * k, w.Y === undefined ? y : w.Y * k, w.Z === undefined ? z : w.Z * k];
    let arc = null;
    if (m[1] === '2') {
      const [cx, cy] = [w.I * k, w.J * k], a = Math.atan2(y - cy, x - cx);
      let sweep = Math.atan2(to[1] - cy, to[0] - cx) - a;
      if (w.D === 1) while (sweep < 1e-6) sweep += 2 * Math.PI; else while (sweep > -1e-6) sweep -= 2 * Math.PI;
      arc = { cx, cy, a, sweep, r: Math.hypot(x - cx, y - cy) };
    }
    each([x, y, z], to, { rapid: m[1] === '0', tool, line, arc });
    [x, y, z] = to;
  }
}
/** the same of a program, G-code or conversational (dp: how many inches one of its units is). tools: as the planner has them, with their profiles */
export function notchesOf(text, tools, dp = 0, most = 0.0005) {
  const byT = new Map(tools.map((t) => [t.tool, t.profile])), moves = [];
  const each = (from, to, q) => moves.push({ from, to, ...q });
  if (dp) dpMoves(text, dp, each); else movesOf(text, each);
  return notchesIn(moves, (t) => ['ball', 'bull'].includes((byT.get(t) || {}).shape), most);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , STATIC, ...files] = process.argv, { parseToolCommentProfile } = await import(`${pathToFileURL(path.resolve(STATIC)).href}/planner/tools/tool_comment.js`), table = fileURLToPath(new URL('../linuxcnc/practice-machine/tool.tbl', import.meta.url));
  const read = process.env.TOOLS ? JSON.parse(fs.readFileSync(process.env.TOOLS, 'utf8')) : fs.readFileSync(table, 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((m) => ({ tool: +m[1], diameter: +m[2], comment: m[3] }));
  const tools = read.map((t) => ({ ...t, profile: parseToolCommentProfile(t.comment || '', t.diameter) }));
  let bad = 0;
  for (const f of files) {
    const r = notchesOf(fs.readFileSync(f, 'utf8'), tools, unitOf(f));
    if (r.times) bad += 1;
    console.log(`${path.basename(f)}: ${r.times ? `NOTCHES, ${r.times} of them, up to ${r.high.toFixed(4)} in high and ${r.long.toFixed(2)} in apart, T${r.tool}, line ${r.line}` : `smooth, nothing over ${r.high.toFixed(5)} in`}`);
  }
  process.exitCode = bad ? 1 : 0;
}
