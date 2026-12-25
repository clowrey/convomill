// whole_view.js - a program for a whole part (part_whole.js) as the 3D view and the time line need it: which moves belong to which holding, what the
// earlier ones have cut of the piece as it lies now, where the time line stops for a turn, and how the piece gets from one holding to the next. No page and
// no GPU here (tested with node --test).
//
// Each holding is drawn in its own program's coordinates, as the machine shows them while it cuts it. The vise stands still in the room, so the camera goes
// along by how far the one zero is from the other (`off`): nothing seems to jump.
import { placesOf } from '../several-parts/part_copies.js';
import { shareAtSeg } from './next_steps.js';
import { barsBox, gapCut } from '../holding/soft_jaws.js';

const HOLDING = /^\s*\(HOLDING (\d+) OF (\d+): (.*?)(?:, PART (\d+) OF (\d+))?\)\s*$/, WAIT = /^\s*(?:N\d+\s*)?M0?0(?!\d)/i;
export const TURN_SECONDS = 2;

/** the holdings as the G-code says them, one entry for each time one is made: [{n, of, words, part, parts, line, stop: the line of its M0, 0: the first}]; [] for any other program */
export function holdingsIn(gcode) {
  const text = String(gcode || '');
  if (text !== read.text) read = { text, list: linesWithHoldings(text) };          // (asked for with every state of the machine)
  return read.list.map((h) => ({ ...h }));
}
let read = { text: '', list: [] };
function linesWithHoldings(text) {
  const out = [];
  if (!text.includes('(HOLDING ')) return out;
  text.split('\n').forEach((l, i) => {
    const m = HOLDING.exec(l), last = out[out.length - 1];
    if (m) out.push({ n: Number(m[1]), of: Number(m[2]), words: m[3].charAt(0) + m[3].slice(1).toLowerCase(), part: Number(m[4] || 0), parts: Number(m[5] || 0), line: i + 1, stop: 0 });
    else if (last && !last.stop && out.length > 1 && WAIT.test(l)) last.stop = i + 1;
  });
  return out;
}

// ------------------------------------------------------------------ turns, as {rows, shift}: a point p is at rows * p + shift there
export const at = ({ rows, shift }, p) => rows.map((r, i) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + shift[i]);
const NONE = { rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shift: [0, 0, 0] };
export function back({ rows, shift }) { const r = [0, 1, 2].map((i) => rows.map((q) => q[i])); return { rows: r, shift: r.map((q) => -(q[0] * shift[0] + q[1] * shift[1] + q[2] * shift[2])) }; }
/** first a, then b */
export const chain = (a, b) => ({ rows: b.rows.map((r) => [0, 1, 2].map((i) => r[0] * a.rows[0][i] + r[1] * a.rows[1][i] + r[2] * a.rows[2][i])), shift: at(b, a.shift) });
const moved = (x, y) => ({ rows: NONE.rows, shift: [x, y, 0] });

/**
 * The parts of the program as they are shown, in the order they are cut. program: {gcode, result}; whole: what is kept with it (keptWhole() in part_whole_text.js)
 * -> [{h: the holding, k, part, line, stop, from, to: its moves, box: what is in the vise then, before: [{h, from, to, box, rows, shift}]: the moves of the holdings before it that
 *      cut this piece, and where a point of this one is there, off: how much further its zero is than the one's before it, turn: from the one before to this one}]; [] when it is no such program, or its text is another one by now
 */
export function stationsOf(program, whole) {
  const found = program && whole && Array.isArray(whole.holdings) ? holdingsIn(program.gcode) : [], segs = (program && program.result && program.result.segments) || [], made = found.length ? whole.holdings.filter((h) => h.ok) : [];
  if (!found.length || found.some((q) => !made[q.n - 1])) return [];
  const steps = [NONE];              // from the first holding's program to that of each
  for (const h of made.slice(1)) steps.push(h.turn ? chain(steps[steps.length - 1], h.turn) : steps[steps.length - 1]);
  const zeros = [];                  // where each one's zero is in the room, as the first one's program has it
  made.forEach((h, i) => {
    const ref = made.findIndex((q) => q.zero && h.zero && h.zero.add && q.zero.wcs === h.zero.from), low = (q) => (q.how && q.how.lies ? q.how.lies.z : q.box.min[2]), mid = (q, a) => (q.box.min[a] + q.box.max[a]) / 2;
    // (where it is not known it stands in the same middle, on the same height)
    zeros.push(!i ? [0, 0, 0] : ref >= 0 && ref < i ? h.zero.add.map((v, a) => v + zeros[ref][a]) : [0, 1, 2].map((a) => zeros[i - 1][a] + (a === 2 ? low(made[i - 1]) - low(h) : mid(made[i - 1], a) - mid(h, a))));
  });
  let seg = 0;
  const out = found.map((q, k) => {
    const h = made[q.n - 1], next = found[k + 1], from = seg;
    while (next && seg < segs.length && Number(segs[seg].line) <= next.stop) seg += 1;
    if (!next) seg = segs.length;
    return { h, k, part: q.part, line: q.line, stop: q.stop, from, to: seg, box: h.copies && h.block ? h.block : h.box };
  });
  for (const s of out) {
    const i = s.h.n - 1, here = s.h.copies ? placesOf(s.h.copies)[0] : [0, 0], mine = chain(moved(-here[0], -here[1]), back(steps[i]));
    if (s.h.fixture) s.before = [{ h: s.h, from: 0, to: 0, box: barsBox(s.h.shape), ...gapCut(s.h.shape), ...NONE }];
    else s.before = made.slice(0, i).map((h, j) => {
      if (h.fixture) return null;
      const w = out.find((q) => q.h === h && (q.part || 1) === (h.times > 1 ? s.part || 1 : 1)) || out.find((q) => q.h === h), place = h.copies ? placesOf(h.copies)[Math.max(0, (s.part || 1) - 1)] || [0, 0] : [0, 0];
      return w && { h, from: w.from, to: w.to, box: w.box, ...chain(chain(mine, steps[j]), moved(...place)) };
    }).filter(Boolean);
    const was = out[s.k - 1];
    s.off = was ? zeros[i].map((v, a) => v - zeros[was.h.n - 1][a]) : [0, 0, 0];
    // (a plate that is cut up, or the next part of a row: nothing turns that is one piece in both)
    s.turn = !was ? null : was.h === s.h || (s.h.times > 1 && was.h.copies) ? NONE : chain(chain(moved(-(was.h.copies ? placesOf(was.h.copies)[0][0] : 0), -(was.h.copies ? placesOf(was.h.copies)[0][1] : 0)), chain(back(steps[was.h.n - 1]), steps[i])), moved(...here));
  }
  return out;
}

/** the holding after the k-th that looks at what is underneath there, so that the same program cuts that later; null: none does */
export function underneath(stations, k) {
  let rows = NONE.rows;
  for (const s of stations.slice(k + 1)) { rows = chain({ rows, shift: [0, 0, 0] }, { rows: s.turn.rows, shift: [0, 0, 0] }).rows; if (!s.h.fixture && rows[2][2] < -0.999) return s; }
  return null;
}
/** What the holdings after the first cut of its piece, each as the first one's program has it: [{from, to, box, rows, shift}], a point of the first one at rows * p + shift there. So all of
 *  the cuts can be drawn at once, the top up. null: they can't, for the first one cuts a plate with several parts, or there are too many of them (most: as many as stock_hd.js draws) */
export function endedIn(stations, most = 5) {
  const first = stations[0], mine = !first ? [] : stations.slice(1).filter((s) => !s.h.fixture && (s.part || 1) === (first.part || 1)), out = [];
  if (!mine.length || first.h.copies || mine.length > most) return null;
  for (const s of mine) { const b = s.before.find((q) => q.h === first.h && q.from === first.from); if (!b) return null; out.push({ from: s.from, to: s.to, box: s.box, ...back(b) }); }
  return out;
}

/** what is to be seen of all holdings when the view is fitted: every piece, every vise, and the piece on its way from one to the next, as the k-th has it: [{min, max}]. vises: visesOf(), or null: only the pieces and their ways */
export function roomOf(stations, vises, k, all = false) {
  const zeros = [];
  for (const s of stations) zeros.push(s.off.map((v, a) => v + (zeros.length ? zeros[zeros.length - 1][a] : 0)));
  const flight = (s, next) => (isSwap(s, next) ? [] : [0.3, 0.5, 0.7].map((t) => { const pose = turnPose(s, next, t), all = Array.from({ length: 8 }, (_q, i) => at(pose, [0, 1, 2].map((a) => (i >> a & 1 ? s.box.max[a] : s.box.min[a])))); return { min: [0, 1, 2].map((a) => Math.min(...all.map((p) => p[a]))), max: [0, 1, 2].map((a) => Math.max(...all.map((p) => p[a]))) }; }));
  return stations.flatMap((s, j) => { const by = (p) => p.map((v, a) => v + zeros[j][a] - zeros[k][a]); return [s.box, ...(all ? [...(vises ? vises(j) : []).map((b) => ({ min: b.lo, max: b.hi })), ...(stations[j + 1] ? flight(s, stations[j + 1]) : [])] : [])].map((b) => ({ min: by(b.min), max: by(b.max) })); });
}

/** The program as the holding has it that this line is in: only its moves, and what is in the vise then. For whoever looks at heights, which count in its own zero; the program itself when it has no holdings */
export function programAt(program, stations, line) {
  const s = stations.length ? [...stations].reverse().find((q) => line >= q.stop) || stations[0] : null;
  return s ? { ...program, workpiece: { ...(program.workpiece || {}), min: s.box.min, max: s.box.max }, result: { ...program.result, segments: program.result.segments.slice(s.from, s.to) } } : program;
}

// ------------------------------------------------------------------ the time line
/**
 * The time line with a gap of two seconds for each turn: {seconds: how long playing it takes, w: how wide a gap is, marks: [{k, at, to}],
 *   to(share, after): where a share of the cutting time is on it (after: behind the turn that is just there), from(place): {share, turn: null or {k: the holding it leads to, s: 0 to 1}}}
 */
export function showLine(line, stations = []) {
  const plain = Math.min(24, Math.max(6, (line.total || 0) * 2)), cuts = stations.slice(1).map((s) => shareAtSeg(line, s.from)), seconds = plain + TURN_SECONDS * cuts.length, w = TURN_SECONDS / seconds, less = 1 - w * cuts.length;
  const marks = cuts.map((c, i) => ({ k: i + 1, share: c, at: c * less + i * w, to: c * less + (i + 1) * w }));
  return {
    seconds, w, marks,
    to: (share, after = false) => (share >= 1 && after ? 1 : share * less + w * marks.filter((m) => m.share < share - 1e-9 || (after && m.share <= share + 1e-9)).length),
    from(place) {
      const p = Math.max(0, Math.min(1, place));
      for (const [i, m] of marks.entries()) {
        if (p < m.at) return { share: (p - i * w) / less, turn: null };
        if (p < m.to) return { share: m.share, turn: { k: m.k, s: (p - m.at) / w } };
      }
      return { share: Math.min(1, less > 0 ? (p - marks.length * w) / less : 1), turn: null };
    },
  };
}

// ------------------------------------------------------------------ from one holding to the next
const ease = (t) => { const v = Math.max(0, Math.min(1, t)); return v * v * (3 - 2 * v); };
/** what a turn turns about, and how far: {axis, angle} */
export function axisOf(rows) {
  const c = Math.max(-1, Math.min(1, (rows[0][0] + rows[1][1] + rows[2][2] - 1) / 2)), angle = Math.acos(c), v = [rows[2][1] - rows[1][2], rows[0][2] - rows[2][0], rows[1][0] - rows[0][1]], l = Math.hypot(...v);
  if (angle < 1e-6) return { axis: [0, 0, 1], angle: 0 };
  if (l > 1e-6) return { axis: v.map((q) => q / l), angle };
  // half way round: the axis stays where it is
  const i = [0, 1, 2].reduce((a, b) => (rows[b][b] > rows[a][a] ? b : a)), q = [0, 1, 2].map((a) => rows[a][i] + (a === i ? 1 : 0)), n = Math.hypot(...q);
  return { axis: q.map((x) => x / n), angle: Math.PI };
}
function about([x, y, z], a) { const c = Math.cos(a), s = Math.sin(a), t = 1 - c; return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]]; }
/** Where the piece is at s (0 to 1) of a turn, in the program of the holding it comes from: {rows, shift}; open: how far the jaws are open, 0 to 1.
 *  It goes up, turns about its own middle, and comes down where the next holding has it */
export function turnPose(was, now, s) {
  const { axis, angle } = axisOf(now.turn.rows), mid = [0, 1, 2].map((a) => (was.box.min[a] + was.box.max[a]) / 2), size = [0, 1, 2].map((a) => was.box.max[a] - was.box.min[a]);
  // (one that is swapped for the next, or goes out of its plate: to its new middle)
  const same = angle < 1e-6 && now.turn.shift.every((v) => Math.abs(v) < 1e-9), end = same ? [0, 1, 2].map((a) => (now.box.min[a] + now.box.max[a]) / 2 + now.off[a]) : at(now.turn, mid).map((v, a) => v + now.off[a]);
  const high = 0.6 * Math.hypot(...size) + 0.4, up = ease(s / 0.3) - ease((s - 0.7) / 0.3), t = ease((s - 0.2) / 0.6), rows = about(axis, angle * t), c = mid.map((v, a) => v + (end[a] - v) * t + (a === 2 ? high * up : 0));
  return { rows, shift: c.map((v, a) => v - (rows[a][0] * mid[0] + rows[a][1] * mid[1] + rows[a][2] * mid[2])), open: ease(s / 0.1) - ease((s - 0.9) / 0.1), half: s >= 0.5 };
}
/** soft jaws go in or the piece goes into them: nothing turns that is in the vise before and after */
export const isSwap = (was, now) => !!(was.h.fixture || now.h.fixture);
/** The same for that, at s of it: what was in the vise goes up and away, and what comes next comes down into it. {k: 0: what was there is shown, 1: what comes, pose: in its own program, open}.
 *  Jaws that were just cut stay where they are, and open a little */
export function swapPose(was, now, s) {
  const second = s >= 0.5, q = second ? now : was, high = 0.8 * Math.hypot(...[0, 1, 2].map((a) => q.box.max[a] - q.box.min[a])) + 0.6, stays = !second && was.h.fixture;
  return { k: second ? 1 : 0, pose: { rows: NONE.rows, shift: [0, 0, stays ? 0 : high * (second ? 1 - ease((s - 0.5) / 0.4) : ease(s / 0.45))] }, open: ease(s / 0.1) - ease((s - 0.9) / 0.1) };
}
/** The frame the viewer gives a painter, for something that is drawn in another place: {rows, shift} */
export function frameAt(f, { rows, shift }) {
  const down = (v) => [0, 1, 2].map((i) => rows[0][i] * v[0] + rows[1][i] * v[1] + rows[2][i] * v[2]), M = Float32Array.from(f.M);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) M[j * 4 + i] = f.M[i] * rows[0][j] + f.M[4 + i] * rows[1][j] + f.M[8 + i] * rows[2][j];
  return { ...f, M, origin: down(f.origin.map((v, i) => v - shift[i])), keyDir: down(f.keyDir), fillDir: down(f.fillDir), viewDir: down(f.viewDir) };
}
/** a solid painter (stock_hd.js, part_view.js) that can be told to draw somewhere else: pose: () => {rows, shift} or null */
export function posed(painter, pose) {
  return new Proxy(painter, { get(t, k) {
    const p = pose();
    if (p && k === 'draw') return (f) => t.draw(frameAt(f, p));
    if (p && (k === 'drawTool' || k === 'fine')) return undefined;
    if (p && k === 'version') return `${t.version}/${p.shift.join()}/${p.rows.join()}`;
    const v = t[k];
    return typeof v === 'function' ? v.bind(t) : v;
  } });
}
