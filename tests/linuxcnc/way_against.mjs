// way_against.mjs - the way LinuxCNC has really gone (a line about every 5 ms, with its own time) against the one that was planned: how far off it was at most, how fast it was in truth, and how long each
// move took against the page's clock. through_check.py starts it.   node way_against.mjs NAME.json NAME.program.json NAME.way     adds to NAME.json: {real, off, where, over, by: ...}
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
export function compare(told, program, text, { zeros = told.zeros } = {}) {
  const segs = program.segments, n = segs.length, lines = program.gcode.split(/\r?\n/), at = told.moves || [];
  // which zero is in force on each line
  const system = []; let now = 'G54';
  lines.forEach((l, i) => { const m = l.replace(/\([^)]*\)/g, '').match(/\bG5[4-9]\b(?!\.)/); if (m && !/G10/.test(l)) now = m[0]; system[i + 1] = now; });
  const long = new Float64Array(n), real = new Float64Array(n), low = new Float64Array(n).fill(Infinity), high = new Float64Array(n);
  const sweep = segs.map((s, i) => {
    const d = [0, 1, 2].map((a) => s.end[a] - s.start[a]);
    if (!s.arc) { long[i] = Math.hypot(...d); return null; }
    const [cx, cy, r] = s.arc, a0 = Math.atan2(s.start[1] - cy, s.start[0] - cx), a = Math.atan2(s.end[1] - cy, s.end[0] - cx) - a0, by = a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a;
    long[i] = Math.hypot(by * r, d[2]);
    return [cx, cy, r, a0, by];
  });
  /** [how far a place is from a move, how far along it] */
  const from = (p, i) => {
    const s = segs[i], w = sweep[i];
    let t, q;
    if (w && Math.abs(w[4]) > 1e-9) {
      let a = Math.atan2(p[1] - w[1], p[0] - w[0]) - w[3]; a -= 2 * Math.PI * Math.round((a - w[4] / 2) / (2 * Math.PI));
      t = Math.max(0, Math.min(1, a / w[4]));
      q = [w[0] + w[2] * Math.cos(w[3] + t * w[4]), w[1] + w[2] * Math.sin(w[3] + t * w[4]), s.start[2] + t * (s.end[2] - s.start[2])];
    } else {
      const d = [0, 1, 2].map((a) => s.end[a] - s.start[a]), ll = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      t = ll ? Math.max(0, Math.min(1, [0, 1, 2].reduce((v, a) => v + (p[a] - s.start[a]) * d[a], 0) / ll)) : 1;
      q = [0, 1, 2].map((a) => s.start[a] + t * d[a]);
    }
    return [Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), t];
  };
  const zeroOf = (j) => zeros[system[segs[j].line] || 'G54'] || zeros.G54;
  const wrong = (j, line, go) => {
    if (!program.dp && line > 0) return segs[j].line === line ? 0 : 0.01;
    if (!go) return 0;
    const s = segs[j], dot = [0, 1, 2].reduce((v, a) => v + go[a] * (s.end[a] - s.start[a]), 0);
    return dot > 0 || (Math.abs(go[0]) + Math.abs(go[1]) + Math.abs(go[2]) < 1e-7) ? 0 : 0.001;
  };
  let i = 0, clock = null, before = 0, was = null, begun = false, total = 0, lost = 0, worst = { off: 0 }, over = [], waits = 0, rest = 0;
  const sum = (a, b) => { let l = 0; for (let j = a; j < b; j += 1) l += long[j]; return l; };
  const tight = [];                                       // where it was off by more than its tolerance
  let P = 0.001;
  const tol = []; lines.forEach((l, k) => { const m = l.match(/G64 P([\d.]+)/), mm = /^G21\b/.test(l); if (mm) P = P === 0.001 ? 0.001 : P; if (m) P = Number(m[1]) / (Number(m[1]) >= 0.004 ? 25.4 : 1); tol[k + 1] = P; });
  for (const row of text.split('\n')) {
    const v = row.trim().split(/\s+/);
    if (v.length !== 10) continue;
    const [x, y, z, len, atLine, speed, runs, change, paused, seconds] = v.map(Number), STEP = clock === null ? 0 : Math.max(0, seconds - clock);
    clock = seconds;
    if (!runs || change || paused) { if (begun && (change || paused)) waits += STEP; was = null; continue; }
    // off the way, whatever the move: the nearest one just ahead. Which move it is: LinuxCNC says its line; in a subroutine's own lines, which way it goes
    const zero = zeroOf(i), p = [x - zero[0], y - zero[1], z - zero[2] - len], go = was && [0, 1, 2].map((a) => p[a] - was[a]);
    let [bd, bt] = from(p, i), best = i, bestScore = bd + wrong(i, atLine, go), ahead = (1 - bt) * long[i];
    for (let j = i + 1; j < n && j < i + 600 && ahead < 0.1; j += 1) {
      if (zeroOf(j) !== zero) break;
      const [d, t] = from(p, j), score = d + wrong(j, atLine, go);
      if (score < bestScore - 1e-6) { best = j; bestScore = score; bt = t; }
      if (d < bd) bd = d;
      ahead += long[j];
    }
    // (its line is the next one's as soon as it begins to round the corner: where it is in truth is one of the moves just before, as long as it is on that)
    let where = best, along = bt;
    { let d0 = from(p, best)[0]; for (let j = best - 1, far = 0; j >= 0 && j > best - 600 && far < 0.15 && zeroOf(j) === zero; j -= 1) { const [d, t] = from(p, j); if (d < bd) bd = d; if (d < d0 - 1e-5 && t < 1) { where = j; along = t; d0 = d; } far += long[j]; } }
    if (bd > 0.03 || (bd > 0.001 && !program.dp && atLine > 0 && segs[best].line !== atLine)) {          // not on its way (the first move comes from anywhere; after a turn too): is it further on?
      let found = -1;
      for (let j = i + (begun ? 1 : 0), far = 0; j < n && far < (begun && program.dp ? 10 : 60) && j < i + 4000; j += 1) { const zj = zeroOf(j), [d, t] = from([x - zj[0], y - zj[1], z - zj[2] - len], j); if (d < 0.0005 && (!program.dp ? segs[j].line === atLine : begun || j < 40)) { found = j; bt = t; break; } far += long[j]; }
      if (found >= 0) { best = where = found; along = bt; bd = 0; }
    }
    if (bd > 0.03) { if (begun) lost += STEP; was = null; if (process.env.WAY_LOST) begun && console.log('lost', i, segs[i].line, atLine, p.map((q) => +q.toFixed(4)).join(), speed); continue; }
    if (best > 0) total += STEP;
    begun = true;
    i = best;
    real[i] += STEP;
    if (speed < 1e-6) rest += STEP;
    const s = segs[i];
    // (one place alone is a move that was mistaken for its neighbour, and nothing the machine did: 5 ms later it would still be off)
    const sure = Math.min(bd, 2 * before + 0.0003);
    before = bd;
    const own = program.dp || !(atLine > 0) || s.line === atLine;           // (else it is on a line that the page has no move for: the other branch of an if, high above)
    if (s.type !== 'rapid' && own && sure > worst.off) worst = { off: +sure.toFixed(5), line: s.line, type: s.type, at: p.map((q) => +q.toFixed(4)) };
    if (s.type !== 'rapid' && own && (i === 0 || segs[i - 1].type !== 'rapid' || bt > 0.02 / (long[i] || 1)) && bd > (tol[s.line] || 0.001) * 1.05 + 2e-5) tight.push([+bd.toFixed(5), s.line, tol[s.line]]);
    const w = speed * 60, q = segs[where];
    low[where] = Math.min(low[where], w); high[where] = Math.max(high[where], w);
    // a slower feed after a faster one: how much too fast it still is, and how far it goes like that
    if (q.type !== 'rapid' && q.feed_ipm > 0) {
      const last = over.at(-1), was1 = where && segs[where - 1].type !== 'rapid' ? segs[where - 1].feed_ipm : 0, open = last && last.open && last.feed === q.feed_ipm && where - last.i < 60;
      if (w <= q.feed_ipm * 1.02 + 0.1) { if (last) last.open = false; } else if (open) { last.far = +(sum(last.i, where) + along * long[where]).toFixed(4); } else if (was1 > q.feed_ipm * 1.02 && along * long[where] < 0.02) over.push({ i: where, line: q.line, feed: q.feed_ipm, before: was1, most: +w.toFixed(1), far: +(along * long[where]).toFixed(4), open: true });
    }
    was = p;
  }
  const by = {};
  let planned = 0;
  for (let k = 0; k < n; k += 1) {
    const plan = at.length ? at[k + 1] - at[k] : 0, s = segs[k], up = Math.abs(s.end[2] - s.start[2]) > 0.5 * long[k];
    planned += plan;
    const kind = s.type === 'rapid' ? (up ? 'rapid up and down' : 'rapid across') : s.arc ? `arc${s.arc[2] < 0.05 ? ' under 0.05' : s.arc[2] < 0.25 ? ' under 0.25' : ''}` : long[k] < 0.02 ? 'feed under 0.02' : long[k] < 0.2 ? 'feed under 0.2' : 'feed';
    const q = by[kind] || (by[kind] = { moves: 0, long: 0, planned: 0, real: 0 });
    q.moves += 1; q.long += long[k]; q.planned += plan; q.real += real[k];
  }
  for (const q of Object.values(by)) for (const k of ['long', 'planned', 'real']) q[k] = +q[k].toFixed(2);
  // (the bits of 0.015 in before a slower move have its feed so that it is slow at their end: slow_in_time.js)
  const fast = over.filter((o) => o.far > 0.005), much = over.filter((o) => o.before > 1.3 * o.feed && o.far > 0.018).sort((a, b) => b.far - a.far);
  return { real: +total.toFixed(2), planned: +planned.toFixed(2), waits: +waits.toFixed(1), rest: +rest.toFixed(2), lost: +lost.toFixed(2), reached: i, moves_of: n, off: worst, too_far: { count: tight.length, worst: tight.sort((a, b) => b[0] - a[0]).slice(0, 5) },
    too_fast: { much: { count: much.length, furthest: much.slice(0, 3) }, count: over.length, after_fast: fast.length, furthest: [...fast].sort((a, b) => b.far - a.far).slice(0, 4), worst: fast.sort((a, b) => b.far * (b.most / b.feed - 1) - a.far * (a.most / a.feed - 1)).slice(0, 4) }, by, seconds: Array.from(real, (v) => +v.toFixed(3)) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, program, way] = process.argv.slice(2), told = JSON.parse(fs.readFileSync(file, 'utf8')), r = compare(told, JSON.parse(fs.readFileSync(program, 'utf8')), fs.readFileSync(way, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...told, ...r }));
  console.log(`    > ${told.name}: page ${r.planned} s, LinuxCNC ${r.real} s (${((r.planned / r.real - 1) * 100).toFixed(1)} %), off ${r.off.off} in at line ${r.off.line} (${r.off.type}), too far ${r.too_far.count}, too fast ${r.too_fast.count} (${r.too_fast.after_fast} for more than 0.005 in, ${(r.too_fast.furthest[0] || { far: 0 }).far} at most), lost ${r.lost} s, at move ${r.reached + 1} of ${r.moves_of}, ${told.stops.length} stops`);
  for (const [k, q] of Object.entries(r.by)) console.log(`    >    ${k}: ${q.moves} moves, ${q.long} in, page ${q.planned}, LinuxCNC ${q.real}`);
}
