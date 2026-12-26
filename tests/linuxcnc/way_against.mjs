// way_against.mjs - the way LinuxCNC has really gone (a line about every 5 ms, with its own time) against the one that was planned: how far off it was at most, how fast it was in truth, and how long each
// move took against the page's clock. through_check.py starts it.   node way_against.mjs NAME.json NAME.program.json NAME.way [PLANNED.ngc]     adds to NAME.json: {real, off, too_fast, by: ...}
//
// Too fast is a place where it goes MUCH times the feed of that place or more, though a faster stretch is near. What the feed of a place is, the program itself doesn't say: before each slower stretch
// the end of the faster one is slow already (slow_in_time.js), for as long as LinuxCNC needs to slow down in it, and there it still is as fast as it may be. PLANNED.ngc is the same program with the
// feeds that were planned (AS_PLANNED=FOLDER examples/make_parts.py NAME). Without it those bits are taken for slower stretches, and most of what it finds is one of them.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const MUCH = 1.3, NEAR = 0.006, FAR = 0.1;          // times the feed; less than that behind the bend is a trace of it; further away than this from a faster stretch it has nothing to do with it

/** the moves of a G-code text, one a line: where each ends, in its own numbers, and its feed in inches a minute */
function movesOf(text) {
  const out = []; let x = '', y = '', z = '', F = 0, k = 1;
  text.split(/\r?\n/).forEach((l, i) => {
    const words = [...l.replace(/\([^)]*\)/g, '').matchAll(/([A-Z])\s*(-?[\d.]+)/g)].map((m) => [m[1], Number(m[2])]);
    if (words.some(([w, v]) => w === 'G' && [4, 10, 53, 92, 92.1].includes(v))) return;
    let goes = false;
    for (const [w, v] of words) { if (w === 'G' && (v === 20 || v === 21)) k = v === 21 ? 25.4 : 1; else if (w === 'F') F = v; else if (w === 'X') { x = v; goes = true; } else if (w === 'Y') { y = v; goes = true; } else if (w === 'Z') { z = v; goes = true; } }
    if (goes) out.push({ line: i + 1, end: `${x} ${y} ${z}`, feed: F / k });
  });
  return out;
}
/** the feed that was planned for each line of a program: the other one goes the same way, in fewer pieces -> Map of its lines; null: it is another way */
export function plannedFeeds(text, planned) {
  const now = movesOf(text), out = new Map();
  let j = 0;
  for (const m of movesOf(planned)) {
    const first = j;
    while (j < now.length && now[j].end !== m.end) j += 1;
    if (j >= now.length || j - first > 8) return null;
    for (; j >= first && !out.has(now[j].line); j -= 1) out.set(now[j].line, m.feed);
    j = first; while (now[j].end !== m.end) j += 1;
    j += 1;
  }
  return out;
}

/** in a cycle LinuxCNC says the lines of its subroutine, and not the program's own */
const CALL = /^\s*o<\w+>\s*call\b/i;

export function compare(told, program, text, { zeros = told.zeros, planned: asPlanned = '' } = {}) {
  const segs = program.segments, n = segs.length, lines = program.gcode.split(/\r?\n/), at = told.moves || [];
  // where the line that LinuxCNC says tells nothing: in all of a conversational program, and in the cycles of any other. There the places alone are followed
  const cycle = lines.map((l) => CALL.test(l)), unsaid = (j) => program.dp || (j < n && cycle[segs[j].line - 1]);
  // which zero is in force on each line
  const system = []; let now = 'G54';
  lines.forEach((l, i) => { const m = l.replace(/\([^)]*\)/g, '').match(/\bG5[4-9]\b(?!\.)/); if (m && !/G10/.test(l)) now = m[0]; system[i + 1] = now; });
  const long = new Float64Array(n), real = new Float64Array(n), feeds = asPlanned ? plannedFeeds(program.gcode, asPlanned) : null, wanted = segs.map((s) => (s.type === 'rapid' ? Infinity : (feeds && feeds.get(s.line)) || s.feed_ipm || 0));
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
    if (!unsaid(j) && line > 0) return segs[j].line === line ? 0 : 0.01;
    if (!program.dp && unsaid(j) && line > 0 && line === segs[i].line) return 0.01;          // (it is still before the cycle)
    if (!go) return 0;
    const s = segs[j], dot = [0, 1, 2].reduce((v, a) => v + go[a] * (s.end[a] - s.start[a]), 0);
    return dot > 0 || (Math.abs(go[0]) + Math.abs(go[1]) + Math.abs(go[2]) < 1e-7) ? 0 : 0.001;
  };
  let i = 0, clock = null, before = 0, was = null, begun = false, total = 0, lost = 0, worst = { off: 0 }, over = [], open = null, last = 0, waits = 0, rest = 0, runs_for = 0, blind = 0;
  /** how far it is from a place on the way to the nearest one, back (-1) or on (1), where so fast is planned, and what it is there */
  const faster = (j0, along, w, step) => { let far = step < 0 ? along : long[j0] - along; for (let j = j0 + step; j >= 0 && j < n && far < FAR; far += long[j], j += step) if (wanted[j] * 1.02 >= w) return [far, wanted[j]]; return [Infinity, 0]; };
  const tight = [];                                       // where it was off by more than its tolerance
  let P = 0.001;
  const tol = []; lines.forEach((l, k) => { const m = l.match(/G64 P([\d.]+)/), mm = /^G21\b/.test(l); if (mm) P = P === 0.001 ? 0.001 : P; if (m) P = Number(m[1]) / (Number(m[1]) >= 0.004 ? 25.4 : 1); tol[k + 1] = P; });
  for (const row of text.split('\n')) {
    const v = row.trim().split(/\s+/);
    if (v.length !== 10) continue;
    const [x, y, z, len, atLine, speed, runs, change, paused, seconds] = v.map((q, c) => (c < 4 || c === 5 ? Number(q) / (told.unit || 1) : Number(q))), STEP = clock === null ? 0 : Math.max(0, seconds - clock);
    clock = seconds;
    if (runs && !change && !paused) { runs_for += STEP; if (STEP > 0.012) blind += STEP; }
    if (!runs || change || paused) { if (begun && (change || paused)) waits += STEP; was = null; continue; }
    // off the way, whatever the move: the nearest one just ahead. Which move it is: LinuxCNC says its line; in a subroutine's own lines, which way it goes
    const zero = zeroOf(i), p = [x - zero[0], y - zero[1], z - zero[2] - len], go = was && [0, 1, 2].map((a) => p[a] - was[a]);
    // (LinuxCNC is never behind the line it says: taken for a later move that goes the same way back, it is put right)
    if (!unsaid(i) && !unsaid(i + 1) && atLine > 0 && segs[i].line > atLine) { let j = i; while (j > 0 && i - j < 60 && segs[j].line > atLine) j -= 1; if (segs[j].line === atLine) i = j; }
    const s0 = segs[i];
    let [bd, bt] = from(p, i), best = i, bestScore = bd + wrong(i, atLine, go), ahead = !unsaid(i) && s0.line < atLine ? 0 : (1 - bt) * long[i];          // (and no way is left on a line that LinuxCNC has done)
    for (let j = i + 1; j < n && j < i + 600 && ahead < 0.1; j += 1) {
      if (zeroOf(j) !== zero) break;
      const [d, t] = from(p, j), score = d + wrong(j, atLine, go);
      if (score < bestScore - 1e-6) { best = j; bestScore = score; bt = t; }
      if (d < bd) bd = d;
      ahead += long[j];
    }
    // (its line is the next one's as soon as it begins to round the corner: where it is in truth is one of the moves just before, as long as it is on that; and never one before the last look's, as a small loop ends where it began)
    let where = best, along = bt;
    { let d0 = from(p, best)[0]; for (let j = best - 1, far = 0; j >= 0 && j > best - 600 && far < 0.15 && zeroOf(j) === zero; j -= 1) { const [d, t] = from(p, j); if (d < bd) bd = d; if (j >= last && d < d0 - 1e-5 && t < 1 && !wrong(j, 0, go)) { where = j; along = t; d0 = d; } far += long[j]; } }
    if (bd > 0.03 || (bd > 0.001 && !unsaid(best) && atLine > 0 && segs[best].line !== atLine)) {          // not on its way (the first move comes from anywhere; after a turn too): is it further on?
      let found = -1;
      // (first where LinuxCNC says it is; into a cycle only if it says a line that is nowhere there, and into the next one)
      const search = (may, room) => { for (let j = i + (begun ? 1 : 0), far = 0; j < n && far < room && j < i + 4000; j += 1) { const zj = zeroOf(j), [d, t] = from([x - zj[0], y - zj[1], z - zj[2] - len], j); if (d < 0.0005 && may(j)) { found = j; bt = t; break; } far += long[j]; } };
      if (program.dp) search((j) => begun || j < 40, begun ? 10 : 60);
      else { search((j) => !unsaid(j) && segs[j].line === atLine, 60); if (found < 0) search(unsaid, 10); }
      if (found >= 0) { best = where = found; along = bt; bd = 0; }
    }
    // (on a line that LinuxCNC has not come to it is not; and so far beside its way it is somewhere else)
    const known = bd < 0.002 && (unsaid(where) || !(atLine > 0) || segs[where].line <= atLine);
    if (known) last = where; else if (last > where) last = 0;
    if (bd > 0.03) { if (begun) lost += STEP; was = null; if (process.env.WAY_LOST) begun && console.log('lost', i, segs[i].line, atLine, p.map((q) => +q.toFixed(4)).join(), speed); continue; }
    if (best > 0) total += STEP;
    begun = true;
    i = best;
    real[i] += STEP;
    if (speed < 1e-6) rest += STEP;
    const s = segs[i];
    // (one place alone is a move that was mistaken for its neighbour, and nothing the machine did: 5 ms later it would still be off)
    // (nor is one that was looked at twice in the same moment, as a busy computer does)
    const again = go && Math.abs(go[0]) + Math.abs(go[1]) + Math.abs(go[2]) < 1e-7, sure = again ? 0 : Math.min(bd, 2 * before + 0.0003);
    if (!again) before = bd;
    const own = unsaid(i) || !(atLine > 0) || s.line === atLine;           // (else it is on a line that the page has no move for: the other branch of an if, high above)
    if (s.type !== 'rapid' && own && sure > worst.off) worst = { off: +sure.toFixed(5), line: s.line, type: s.type, at: p.map((q) => +q.toFixed(4)) };
    if (s.type !== 'rapid' && own && (i === 0 || segs[i - 1].type !== 'rapid' || bt > 0.02 / (long[i] || 1)) && sure > (tol[s.line] || 0.001) * 1.05 + 2e-5) tight.push([+sure.toFixed(5), s.line, tol[s.line]]);
    // too fast behind a bend, or already before one: three looks one after another at least, and all the way from the faster stretch: else it is only where short moves run into each other, a little faster than each of them
    const w = speed * 60, f = wanted[where], back = known && go && !wrong(where, 0, go) && f > 0 && w > MUCH * f && s.type !== 'rapid' ? faster(where, along * long[where], w, -1) : null, on = back && faster(where, along * long[where], w, 1), far = back ? Math.min(back[0], on[0]) : Infinity;
    if (far > FAR) open = null;
    else if (STEP > 0 && go && !again) {
      if (!open) over.push(open = { line: segs[where].line, feed: +f.toFixed(2), before: 0, most: 0, far: 0, near: Infinity, looks: 0 });
      open.looks += 1; open.near = Math.min(open.near, far); open.most = Math.max(open.most, +w.toFixed(1));
      if (far >= open.far) { open.far = +far.toFixed(4); open.before = +(back[0] <= on[0] ? back : on)[1].toFixed(2); open.early = on[0] < back[0]; }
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
  const fast = over.filter((o) => o.looks > 2 && o.far > NEAR && o.near < 2 * NEAR).sort((p, q) => q.far - p.far);
  return { real: +total.toFixed(2), planned: +planned.toFixed(2), waits: +waits.toFixed(1), rest: +rest.toFixed(2), lost: +lost.toFixed(2), reached: i, moves_of: n, off: worst, too_far: { count: tight.length, worst: tight.sort((a, b) => b[0] - a[0]).slice(0, 5) },
    too_fast: { count: fast.length, furthest: fast.slice(0, 5), planned: !!feeds }, blind: +(blind / (runs_for || 1)).toFixed(3), by, seconds: Array.from(real, (v) => +v.toFixed(3)) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, program, way, planned] = process.argv.slice(2), told = JSON.parse(fs.readFileSync(file, 'utf8')), r = compare(told, JSON.parse(fs.readFileSync(program, 'utf8')), fs.readFileSync(way, 'utf8'), planned ? { planned: fs.readFileSync(planned, 'utf8') } : {});
  fs.writeFileSync(file, JSON.stringify({ ...told, ...r }));
  console.log(`    > ${told.name}: page ${r.planned} s, LinuxCNC ${r.real} s (${((r.planned / r.real - 1) * 100).toFixed(1)} %), off ${r.off.off} in at line ${r.off.line} (${r.off.type}), too far ${r.too_far.count}, too fast behind a bend ${r.too_fast.count}${r.too_fast.count ? ` (${r.too_fast.furthest[0].far} in at most, at line ${r.too_fast.furthest[0].line})` : ''}${r.too_fast.planned ? '' : ', by the feeds in the program alone'}, lost ${r.lost} s, at move ${r.reached + 1} of ${r.moves_of}, ${told.stops.length} stops${r.blind > 0.1 ? `. LOOKED AT TOO SELDOM for ${Math.round(100 * r.blind)} % of the time: the computer was too busy, do it again` : ''}`);
  for (const [k, q] of Object.entries(r.by)) console.log(`    >    ${k}: ${q.moves} moves, ${q.long} in, page ${q.planned}, LinuxCNC ${q.real}`);
}
