// whole_view.js - a program for a whole part (part_whole.js) as the 3D view and the time line need it: which moves belong to which holding, what the
// earlier ones have cut of the piece as it lies now, where the time line stops for a turn, and how the piece gets from one holding to the next. No page and
// no GPU here (tested with node --test).
//
// Each holding is drawn in its own program's coordinates, as the machine shows them while it cuts it. The vise stands still in the room, so the camera goes
// along by how far the one zero is from the other (`off`): nothing seems to jump.
import { shareAtSeg } from './next_steps.js';
import { holdingsIn, stationsOf, endedIn, at, back, chain, moved, NONE } from './holdings.js';
export { holdingsIn, stationsOf, endedIn, at, back, chain };

export const TURN_SECONDS = 2;

/** the holding after the k-th that looks at what is underneath there, so that the same program cuts that later; null: none does */
export function underneath(stations, k) {
  let rows = NONE.rows;
  for (const s of stations.slice(k + 1)) { rows = chain({ rows, shift: [0, 0, 0] }, { rows: s.turn.rows, shift: [0, 0, 0] }).rows; if (!s.h.fixture && rows[2][2] < -0.999) return s; }
  return null;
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
 *  last: seconds behind the last cut, in which nothing is cut any more (ending.js): end: {at, to: 1} then, and from(place) has end: 0 to 1 of it there
 */
export function showLine(line, stations = [], last = 0) {
  const plain = Math.min(24, Math.max(6, (line.total || 0) * 2)), cuts = stations.slice(1).map((s) => shareAtSeg(line, s.from)), seconds = plain + TURN_SECONDS * cuts.length + last, w = TURN_SECONDS / seconds, end = last ? { at: 1 - last / seconds, to: 1 } : null, less = 1 - w * cuts.length - last / seconds;
  const marks = cuts.map((c, i) => ({ k: i + 1, share: c, at: c * less + i * w, to: c * less + (i + 1) * w }));
  return {
    seconds, w, marks, end,
    to: (share, after = false) => (share >= 1 && after ? (end ? end.at : 1) : share * less + w * marks.filter((m) => m.share < share - 1e-9 || (after && m.share <= share + 1e-9)).length),
    from(place) {
      const p = Math.max(0, Math.min(1, place));
      if (end && p >= end.at) return { share: 1, turn: null, end: (p - end.at) / (1 - end.at) };
      for (const [i, m] of marks.entries()) {
        if (p < m.at) return { share: (p - i * w) / less, turn: null };
        if (p < m.to) return { share: m.share, turn: { k: m.k, s: (p - m.at) / w } };
      }
      return { share: Math.min(1, less > 0 ? (p - marks.length * w) / less : 1), turn: null };
    },
  };
}

// ------------------------------------------------------------------ playing it
// While the display is stuck over a picture the clock runs on, and what should be seen would be over by then. So where nothing is cut, as the part is turned over or comes out of its vise, one picture
// counts for a tenth of a second at most, and the motion goes on from there. A cut goes by the clock.
export const PICTURE_MS = 100;
const GIVES_UP_MS = 1500;          // no picture for so long: the view is not to be seen, and nobody waits for it

/** pictures(): how many were drawn so far, or undefined: not known, then each question is one. -> {take(ms): how much of the time since the last question counts} */
export function createStuckClock(pictures = () => undefined, most = PICTURE_MS) {
  let last, spent = 0, without = 0;
  return {
    take(ms) {
      const n = pictures(), time = Math.max(0, ms);
      if (n === undefined || n !== last) { last = n; spent = without = 0; }
      const counts = without > GIVES_UP_MS ? Math.min(time, most) : Math.min(time, Math.max(0, most - spent));
      spent += counts;
      without += time;
      return counts;
    },
  };
}
/** show: showLine(); at: seconds of it, where it begins; pictures(): how many the view has drawn. -> next(ms): the seconds after so many ms more */
export function createPlayTime(show, at, pictures) {
  const clock = createStuckClock(pictures), still = [...show.marks, ...(show.end ? [show.end] : [])].map((m) => [m.at * show.seconds, m.to * show.seconds]).sort((a, b) => a[0] - b[0]);
  return (ms) => {
    const counts = clock.take(ms) / 1000, by = at + ms / 1000, next = still.find(([from, to]) => to > at + 1e-9 && from < by);
    // (from a cut into such a stretch: the cut goes by the clock, and what is behind it by the pictures)
    if (!next) at = by; else at = next[0] <= at ? at + counts : Math.min(by, next[0] + counts);
    return at;
  };
}

// ------------------------------------------------------------------ from one holding to the next
export const ease = (t) => { const v = Math.max(0, Math.min(1, t)); return v * v * (3 - 2 * v); };
/** what a turn turns about, and how far: {axis, angle} */
export function axisOf(rows) {
  const c = Math.max(-1, Math.min(1, (rows[0][0] + rows[1][1] + rows[2][2] - 1) / 2)), angle = Math.acos(c), v = [rows[2][1] - rows[1][2], rows[0][2] - rows[2][0], rows[1][0] - rows[0][1]], l = Math.hypot(...v);
  if (angle < 1e-6) return { axis: [0, 0, 1], angle: 0 };
  if (l > 1e-6) return { axis: v.map((q) => q / l), angle };
  // half way round: the axis stays where it is
  const i = [0, 1, 2].reduce((a, b) => (rows[b][b] > rows[a][a] ? b : a)), q = [0, 1, 2].map((a) => rows[a][i] + (a === i ? 1 : 0)), n = Math.hypot(...q);
  return { axis: q.map((x) => x / n), angle: Math.PI };
}
/** the turn about an axis through zero */
export function about([x, y, z], a) { const c = Math.cos(a), s = Math.sin(a), t = 1 - c; return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]]; }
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
/** The frame the viewer gives a painter, for something that is drawn in another place: {rows, shift}. lit: the light from above stays above, so that it looks the same as drawn in its own place there */
export function frameAt(f, { rows, shift, lit = false }) {
  const down = (v) => [0, 1, 2].map((i) => rows[0][i] * v[0] + rows[1][i] * v[1] + rows[2][i] * v[2]), M = Float32Array.from(f.M);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) M[j * 4 + i] = f.M[i] * rows[0][j] + f.M[4 + i] * rows[1][j] + f.M[8 + i] * rows[2][j];
  return { ...f, M, origin: down(f.origin.map((v, i) => v - shift[i])), keyDir: down(f.keyDir), fillDir: down(f.fillDir), viewDir: down(f.viewDir), ...(lit ? { up: down([0, 0, 1]) } : {}) };
}
/** a solid painter (stock_hd.js, part_view.js) that can be told to draw somewhere else: pose: () => {rows, shift} or null; all: [{rows, shift}]: in all of these places, instead */
export function posed(painter, pose) {
  // (the nearest one last: the soft edge of each lies over what is behind it)
  const order = (list, f) => list.map((q) => [q.shift.reduce((n, v, a) => n + v * f.viewDir[a], 0), q]).sort((a, b) => a[0] - b[0]).map(([, q]) => q);
  return new Proxy(painter, { get(t, k) {
    const p = pose();
    if (p && k === 'draw') return (f) => { for (const q of p.all ? order(p.all, f) : [p]) t.draw(frameAt(f, { ...q, lit: p.lit })); };
    if (p && (k === 'drawTool' || k === 'fine')) return undefined;
    if (p && k === 'version') return `${t.version}/${(p.all || [p]).map((q) => `${q.shift.join()}/${q.rows.join()}`).join('/')}`;
    const v = t[k];
    return typeof v === 'function' ? v.bind(t) : v;
  } });
}
