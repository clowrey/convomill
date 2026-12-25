// pace.mjs - how fast a cut goes by in a film. A cut takes minutes and is shown in half a minute, so the time is made shorter by what there is to see and not everywhere alike: the tool goes over the
// picture at an even speed, clearing quicker, holes and the last cuts slower, and never farther between two pictures than looks smooth. Pure. Tests: test_film.mjs.
import { FPS, soft } from './ease.mjs';

export const STEP = 0.075;                 // the most the tool goes between two pictures, as a share of the block's diagonal (about the width of the cutter)
const RAPID = 2, CLEAR = 1.45, HOLE = 0.3, LAST = 0.7;        // how fast it goes by, beside an ordinary cut
export const TURN = 2.4;                   // seconds for the piece to be turned over

/** moves: [{len, dz: how much of it is downward, rapid, tool}], length in inches; at: minutes until each of them, one more than moves; stations: [{from, to}] or [] ; diag: of the block.
 *  -> {share: [share of the cutting time for each picture], turn: [{k, s} or null], move: [which one], seconds, step: the largest one, of diag}. seconds: about how long; most: it may become so long to keep to STEP */
export function paceOf(program, { seconds = 20, most = 40, step = STEP } = {}) {
  // (where even all of that time is too short, what goes quicker goes less so: then nothing of it leaps)
  let got = null;
  for (const even of [0, 0.5, 1]) { const next = paced(program, { seconds, most, step, even }); if (!got || next.step < got.step) got = next; if (got.step <= step) break; }
  return got;
}
function paced({ moves, at, stations = [], diag }, { seconds, most, step, even }) {
  const quick = (v) => v ** (1 - even);
  const parts = (stations.length ? stations : [{ from: 0, to: moves.length }]).filter((s) => s.to > s.from), total = at[moves.length] || 1;
  // by tool, in the order they come: a run of moves with one tool
  const speed = new Float64Array(moves.length);
  for (const part of parts) {
    const runs = [];
    for (let i = part.from; i < part.to; i += 1) { const r = runs.at(-1); if (r && r.tool === moves[i].tool) { r.to = i + 1; r.len += moves[i].len; } else runs.push({ tool: moves[i].tool, from: i, to: i + 1, len: moves[i].len }); }
    const all = runs.reduce((n, r) => n + r.len, 0);
    runs.forEach((r, k) => { const v = r.len > 0.35 * all ? quick(CLEAR) : k === runs.length - 1 ? LAST : 1; for (let i = r.from; i < r.to; i += 1) { const m = moves[i]; speed[i] = m.rapid ? quick(RAPID) : m.dz > 0.8 * m.len ? HOLE : v; } });
  }
  const costs = parts.map((p) => { let n = 0; for (let i = p.from; i < p.to; i += 1) n += moves[i].len / speed[i]; return n; }), all = costs.reduce((a, b) => a + b, 0) || 1;
  const make = (secs) => {
    const out = { share: [], turn: [], move: [] };
    let far = 0;
    parts.forEach((p, k) => {
      if (k) { const m = Math.round(TURN * FPS); for (let i = 1; i <= m; i += 1) { out.share.push(at[p.from] / total); out.turn.push({ k: stations.indexOf(p), s: i / m }); out.move.push(p.from); } }
      const n = Math.max(Math.round(1.2 * FPS), Math.round(secs * FPS * costs[k] / all)), ways = new Float64Array(n + 1), before = new Float64Array(p.to - p.from + 1);
      for (let i = p.from; i < p.to; i += 1) before[i - p.from + 1] = before[i - p.from] + moves[i].len;
      // where the tool is along its way, at each picture: evenly by cost, begun and ended softly
      const edge = Math.min(0.15, 0.7 * FPS / n), gone = (x) => { const v = 1 / (1 - edge); return x < edge ? v * edge * ramp(x / edge) : x > 1 - edge ? 1 - v * edge * ramp((1 - x) / edge) : v * (x - edge / 2); };
      let i = p.from, spent = 0;
      for (let j = 0; j <= n; j += 1) { const want = gone(j / n) * costs[k]; while (i < p.to - 1 && spent + moves[i].len / speed[i] < want) { spent += moves[i].len / speed[i]; i += 1; } ways[j] = Math.min(before[i - p.from + 1], before[i - p.from] + Math.max(0, want - spent) * speed[i]); }
      ways[n] = before[p.to - p.from];
      // (a change of speed takes some pictures)
      const w = 5, calm = ways.map((_v, j) => { const r = Math.min(w, j, n - j); let sum = 0; for (let q = j - r; q <= j + r; q += 1) sum += ways[q]; return sum / (2 * r + 1); });
      let h = p.from;
      for (let j = 1; j <= n; j += 1) {
        far = Math.max(far, (calm[j] - calm[j - 1]) / diag);
        while (h < p.to - 1 && before[h - p.from + 1] <= calm[j]) h += 1;
        const l = moves[h].len, f = l > 0 ? Math.max(0, Math.min(1, (calm[j] - before[h - p.from]) / l)) : 1;
        out.share.push(j === n ? at[p.to] / total : (at[h] + (at[h + 1] - at[h]) * f) / total);
        out.turn.push(null);
        out.move.push(h);
      }
    });
    return { ...out, step: far, seconds: out.share.length / FPS };
  };
  let secs = seconds, got = make(secs);
  while (got.step > step && secs < most) { secs = Math.min(most, secs * Math.max(1.03, Math.min(1.5, got.step / step))); got = make(secs); }
  return got;
}
/** the way gone while the speed rises evenly soft from 0 to 1 over a unit of time: from 0 to 1/2 */
function ramp(x) { const v = Math.max(0, Math.min(1, x)); return v ** 4 * (v * v - 3 * v + 2.5); }
export { soft };
