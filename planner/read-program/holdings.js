// holdings.js - a program for a whole part (part_whole.js) as the 3D view needs it first: which moves belong to which holding, and what the earlier ones have cut of the piece as it
// lies now. The rest of that is in whole_view.js. This file is apart because the first picture of the online copy (page/first_look.js) waits for it: it asks for next to nothing
// else, and test_first_chain.py keeps it so. No page and no GPU here (test_whole_view.mjs).
import { placesOf } from '../several-parts/part_places.js';
import { barsBox, gapCut } from '../holding/jaws_block.js';

const HOLDING = /^\s*\(HOLDING (\d+) OF (\d+): (.*?)(?:, PART (\d+) OF (\d+))?\)\s*$/, WAIT = /^\s*(?:N\d+\s*)?M0?0(?!\d)/i;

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
export const NONE = { rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shift: [0, 0, 0] };
export function back({ rows, shift }) { const r = [0, 1, 2].map((i) => rows.map((q) => q[i])); return { rows: r, shift: r.map((q) => -(q[0] * shift[0] + q[1] * shift[1] + q[2] * shift[2])) }; }
/** first a, then b */
export const chain = (a, b) => ({ rows: b.rows.map((r) => [0, 1, 2].map((i) => r[0] * a.rows[0][i] + r[1] * a.rows[1][i] + r[2] * a.rows[2][i])), shift: at(b, a.shift) });
export const moved = (x, y) => ({ rows: NONE.rows, shift: [x, y, 0] });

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

/** What the holdings after the first cut of its piece, each as the first one's program has it: [{h, from, to, box, rows, shift}], a point of the first one at rows * p + shift there. So all of
 *  the cuts can be drawn at once, the top up. Of several parts it is the first one, see apartIn(). null: they can't, there are too many of them (most: as many as stock_hd.js draws) */
export function endedIn(stations, most = 5) {
  const first = stations[0], mine = !first ? [] : stations.slice(1).filter((s) => !s.h.fixture && (s.part || 1) === (first.part || 1)), out = [];
  if (!mine.length || mine.length > most) return null;
  for (const s of mine) { const b = s.before.find((q) => q.h === first.h && q.from === first.from); if (!b) return null; out.push({ h: s.h, from: s.from, to: s.to, box: s.box, ...back(b) }); }
  return out;
}

const SEEN_ROUND = 0.01;          // so much of what was round a part is still drawn, so that its walls are seen as they were cut
/** Several parts that are single pieces in the end: they were taken out of their plate for a later holding, or each has a vise of its own. What cuts one of them there goes through where the others were, so
 *  all cuts are drawn on the first one alone, and that in several places: {box: what of the block is the first part, at: [[x, y, 0]]: where each is, from the first one}. null: it is one piece, as a plate that is
 *  turned over as a whole is, with its parts in it */
export function apartIn(stations) {
  const [first] = stations, c = first && first.h.copies, one = stations.find((s) => s.part && !s.h.fixture);
  if (!c || c.wcs || stations.length < 2 || (c.way === 'plate' && !one)) return null;
  const places = placesOf(c), at1 = places.map(([x, y]) => [x - places[0][0], y - places[0][1], 0]);
  if (c.way !== 'plate') return { box: first.box, at: at1 };
  const b = one.before.find((q) => q.h === first.h && q.from === first.from);
  if (!b) return null;
  const [p, q] = [at(b, one.box.min), at(b, one.box.max)], min = p.map((v, a) => Math.min(v, q[a])), max = p.map((v, a) => Math.max(v, q[a]));
  // (it was planned with the way round it, up to the next one or the rim. What the saw leaves of those is no part)
  const more = Math.max(0, Math.min(max[0] - min[0] - Math.abs(c.stepX), max[1] - min[1] - Math.abs(c.stepY))) - SEEN_ROUND, by = [more, more, 0];
  return { box: { min: min.map((v, a) => v + by[a]), max: max.map((v, a) => v - by[a]) }, at: at1 };
}
