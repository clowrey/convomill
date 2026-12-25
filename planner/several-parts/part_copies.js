// part_copies.js - several of the same part in one go, each tool doing all of them before the next one comes in: out of
// one plate, rows and columns of them, or in several vises alike. One part is planned, once, so that nothing it does
// gets into its neighbours' room; the writer (part_post.js) says it again for each. Lengths are inches. No page here.
//
// copies: {way: 'plate' | 'vises', nx: across, ny: deep, count: how many of those (the last ones may be missing),
//   gapX, gapY: between two parts in a plate, 0: worked out, stepX, stepY: from one part to the next (typed for vises,
//   worked out for a plate), from: [x, y] where the first one is, from where it was planned, wcs: each vise has a work
//   offset of its own (G54, G55, ...) and nobody types a distance, given: the plate's size was typed, not worked out,
//   turned: the plate was cut from its first side and is turned over as a whole: where its parts are now, from part_whole.js}
import { tabsOf, tabPair } from '../outside/part_outline.js';
import { clampsAt, boxOf, placeClamps, clampOn, blockWords, ROOM } from '../holding/part_clamps.js';
import { withoutShared } from './part_shared.js';

const RIM = 0.25, LEAST = 0.1;     // what stands round all of them in a plate, and the least of it that still holds
const HELD = ROOM + 0.52;          // the rim where clamps stand, besides what the cutters reach
const RIB = 0.1;                   // a rib between two slots thinner than this may break off
const AIR = 0.01;                  // what the neighbour's slot leaves on a part's side: as much as its own does, for the last cut
const FAR = 4;                     // a plate is planned as if it had no end near the part
const ZEROS = 9;                   // G54 to G59.3
const LINES = 190000, LETTERS = 15.9e6;     // what the control's translator and the service take (PROGRAM_MOST in server.py)

const num = (v, lo, hi) => (Number(v) > lo && Number(v) < hi ? Number(v) : 0);
/** copies as they come from a file or a page, cleaned; null: just one */
export function cleanCopies(c) {
  if (!c || typeof c !== 'object') return null;
  const whole = (v) => Math.max(1, Math.min(100, Math.round(Number(v)) || 1));
  let [nx, ny] = [whole(c.nx), whole(c.ny)];
  const count = Math.max(1, Math.min(nx * ny, Math.round(Number(c.count)) || nx * ny));
  if (count < 2) return null;
  // no row is empty, and none begins without the one before it being full
  nx = Math.min(nx, count);
  ny = Math.ceil(count / nx);
  const way = c.way === 'vises' ? 'vises' : 'plate', at = Array.isArray(c.from) ? c.from.map((v) => (Math.abs(Number(v)) < 1000 ? Number(v) : 0)) : [];
  return { way, nx, ny, count, gapX: num(c.gapX, 0, 100), gapY: num(c.gapY, 0, 100), stepX: num(c.stepX, 0, 1000), stepY: num(c.stepY, 0, 1000),
    ...(way === 'plate' && c.turned ? { turned: c.turned } : {}), from: way === 'plate' && at.length === 2 ? at : [0, 0], wcs: way === 'vises' && c.wcs === true, given: way === 'plate' && c.given === true };
}
/** where each of them is, from where the part was planned: [[x, y]], left to right, the front row first */
export function placesOf(c) {
  if (!c) return [[0, 0]];
  return Array.from({ length: c.count }, (_v, n) => (c.wcs ? [0, 0] : [c.from[0] + (n % c.nx) * c.stepX, c.from[1] + Math.floor(n / c.nx) * c.stepY]));
}
/** how to lay so many of w x h, d apart, so that the plate is about square: {nx, ny} */
export function arrange(count, w, h, d = 0.75) {
  let best = null;
  for (let nx = 1; nx <= Math.min(count, 100); nx++) {
    const ny = Math.ceil(count / nx), [x, y] = [nx * (w + d), ny * (h + d)];
    if (ny > 100) continue;
    // the metal it takes counts, and a long strip is awkward to hold
    const cost = x * y * (1 + 0.15 * Math.max(x / y, y / x));
    if (!best || cost < best.cost - 1e-9) best = { nx, ny, cost };
  }
  return { nx: best.nx, ny: best.ny };
}

/** how far the cutters come round a part, from its cuts: {x0, y0, x1, y1}; only what is lower than this height counts */
export function reachOf(cuts, clear) {
  const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const put = (x, y, R) => { r.x0 = Math.min(r.x0, x - R); r.x1 = Math.max(r.x1, x + R); r.y0 = Math.min(r.y0, y - R); r.y1 = Math.max(r.y1, y + R); };
  for (const c of cuts) {
    if (c.skip || c.once || !c.tool) continue;
    const R = c.tool.diameter / 2;
    for (const p of c.at) {
      if (!p.path) { put(p.x, p.y, Math.max(c.d || 0, c.tool.diameter) / 2); continue; }
      let [x, y, z] = [p.x, p.y, Infinity];
      for (const m of p.path) {
        const [X, Y, Z] = [m.x ?? x, m.y ?? y, m.z ?? z];
        if (Math.min(z, Z) < clear - 1e-6) {
          put(x, y, R);
          put(X, Y, R);
          if (m.g > 1 && (X !== x || Y !== y)) {
            // a round piece reaches further than its ends where it goes over its left, right, front or back
            const a = Math.atan2(y - m.cy, x - m.cx), q = Math.hypot(x - m.cx, y - m.cy), turn = (v) => ((v % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
            const sweep = turn((m.g === 3 ? 1 : -1) * (Math.atan2(Y - m.cy, X - m.cx) - a));
            for (let i = 0; i < 4; i++) if (turn((m.g === 3 ? 1 : -1) * (i * Math.PI / 2 - a)) < sweep) put(m.cx + q * [1, 0, -1, 0][i], m.cy + q * [0, 1, 0, -1][i], R);
          }
        }
        [x, y, z] = [X, Y, Z];
      }
    }
  }
  return r;
}

/** where two sides that face each other both touch their box: [from, to] along them, the longest first */
function shared(a, b) {
  const runs = a.runs.flatMap((p) => b.runs.map((q) => [Math.max(p[0], q[0]), Math.min(p[1], q[1])])).filter(([s, t]) => t - s > 0.02).sort((s, t) => (t[1] - t[0]) - (s[1] - s[0]));
  if (runs.length) return runs;
  const spots = (s) => [...(s.point === null ? [] : [[s.point, s.point]]), ...s.runs];
  for (const [s, t] of spots(a)) for (const [u, v] of spots(b)) if (Math.min(t, v) > Math.max(s, u) - 0.02) { const m = (Math.min(t, v) + Math.max(s, u)) / 2; return [[m, m]]; }
  return [];
}

/** What planHoles() asks for a part that is one of several in a plate:
 *    cutter: the size of end mill to go round it with that wastes little metal
 *    tabs(outline, the cutter's diameter, what it leaves on): the tabs that hold it. Two neighbours are cut out by one and the same slot,
 *      so a tab in it has to hold both; where their sides don't touch it at the same place a rib is left between two slots
 *    settle(cuts, clear): with all cuts known, how far apart they are and where in the plate -> {stock, box}: the plate and the
 *      place all of the parts take, seen from the first one */
function createPlate(c, bounds, block, o) {
  const size = [0, 1].map((a) => bounds.max[a] - bounds.min[a]), n = [c.nx, c.ny], typed = [c.gapX, c.gapY], rib = [false, false], none = [false, false], errors = [], warnings = [], { say, nice, fine, close } = o;
  let done = null;
  return {
    errors, warnings,
    get done() { return done; },
    cutter: Math.max(0.25, Math.min(0.5, 0.25 * Math.min(...size))),
    tabs(p, D, fin) {
      const sides = [...p.sides], slot = fin + 1.4 * D, width = Math.max(0.12, Math.min(0.25, 0.2 * Math.min(...size))), pair = tabPair(p.box, width, D / 2);
      [[3, 1], [0, 2]].forEach(([low, high], a) => {
        rib[a] = none[a] = false;
        if (n[a] < 2 || (pair !== null && a !== pair) || (typed[a] && typed[a] >= 2 * slot + RIB - 1e-6)) return;
        const both = shared(p.sides[low], p.sides[high]);
        if (!both.length) {
          rib[a] = true;
          none[a] = !!typed[a];
          return;
        }
        const spot = both[0][0] === both[0][1];
        for (const i of [low, high]) sides[i] = { ...p.sides[i], runs: spot ? [] : both, point: spot ? both[0][0] : null };
      });
      return tabsOf({ sides }, width, pair);
    },
    settle(cuts, clear) {
      const r = reachOf(cuts, clear), out = [Math.max(0, bounds.min[0] - r.x0, r.x1 - bounds.max[0]), Math.max(0, bounds.min[1] - r.y0, r.y1 - bounds.max[1])].map((v) => (Number.isFinite(v) ? v : 0));
      // the slot that is cut through round each part; other cutters may reach out further, over it
      const q = reachOf(cuts.filter((p) => p.kind === 'outline' || p.kind === 'edge'), clear), slot = [bounds.min[0] - q.x0, bounds.min[1] - q.y0].map((v, a) => (Number.isFinite(v) ? Math.max(0, v, q[['x1', 'y1'][a]] - bounds.max[a]) : 0));
      const step = [0, 1].map((a) => {
        // with one slot between them, or with two and a rib that stands
        const one = out[a] + AIR, two = Math.max(one, 2 * slot[a] + RIB), thin = (gap) => gap - 2 * slot[a] > 0.002 && gap - 2 * slot[a] < RIB - 1e-6, need = rib[a] ? two : one;
        if (!typed[a]) { const d = close(size[a] + need); return thin(d - size[a]) ? close(size[a] + two) : d; }
        if (n[a] > 1 && none[a]) errors.push(`With ${say(typed[a])} between them no tab holds two neighbours at once: leave ${say(nice(two))} or more in ${'XY'[a]}`);
        else if (n[a] > 1 && typed[a] < one - 1e-6) errors.push(`${say(typed[a])} between them in ${'XY'[a]} is too little: the cutters that go round a part need ${say(nice(one))}`);
        else if (n[a] > 1 && thin(typed[a])) warnings.push(`Only a thin rib of ${say(typed[a] - 2 * slot[a])} stays between them in ${'XY'[a]}, which can break off: ${thin(nice(one)) || nice(one) >= two ? '' : `${say(nice(one))} or `}${say(nice(two))} between them is better`);
        return fine(size[a] + typed[a]);
      });
      const used = step.map((d, a) => d * (n[a] - 1) + size[a]), least = used.map((v, a) => v + 2 * (out[a] + LEAST)), edge = [], plate = [], low = [];
      // clamps stand on its ends, on all four sides of a big one
      const rim = [0, 1].map((a) => (o.clamps && (Math.max(...used) > 10 || (used[a] >= used[1 - a] - 1e-6 && !(a && used[0] >= used[1] - 1e-6))) ? HELD : RIM));
      for (const a of [0, 1]) {
        if (block) {
          [low[a], plate[a]] = [block.min[a], block.max[a] - block.min[a]];
          edge[a] = Math.min(nice(out[a] + rim[a]), Math.max(0, (plate[a] - used[a]) / 2));
        } else {
          edge[a] = nice(out[a] + rim[a]);
          plate[a] = nice(used[a] + 2 * edge[a]);
          low[a] = o.middle ? -plate[a] / 2 : 0;
        }
      }
      if (block && [0, 1].some((a) => plate[a] < least[a] - 1e-6)) {
        const fit = [0, 1].map((a) => Math.max(0, Math.floor((plate[a] - 2 * (out[a] + LEAST) - size[a]) / step[a] + 1 + 1e-6))), all = fit[0] * fit[1];
        errors.push(all >= c.count ? `They fit in this block ${fit[0]} across and ${fit[1]} deep, not ${c.nx} and ${c.ny}`
          : `${all || 'None'} fit${all === 1 ? 's' : ''} in this block${all > 1 ? `, ${fit[0]} across and ${fit[1]} deep` : ''}, not ${c.count}. For ${c.nx} across and ${c.ny} deep it has to be ${say(nice(least[0]))} × ${say(nice(least[1]))} or more`);
      }
      const from = [0, 1].map((a) => fine(low[a] + edge[a] - bounds.min[a])), here = (v, a) => v - from[a];
      done = { step, from, out, gap: step.map((v, a) => v - size[a]), plate: { min: [low[0], low[1], o.z[0]], max: [low[0] + plate[0], low[1] + plate[1], o.z[1]] },
        stock: { x0: here(low[0], 0), y0: here(low[1], 1), x1: here(low[0] + plate[0], 0), y1: here(low[1] + plate[1], 1) },
        box: { x0: bounds.min[0], y0: bounds.min[1], x1: bounds.min[0] + used[0], y1: bounds.min[1] + used[1] } };
      if (o.clamps) Object.assign(done, clampPlate(done, used, o.clamps, errors), { guard: null });
      if (done.held) done.guard = done.held.map((c) => { const b = boxOf(c); return { x0: here(b.x0, 0), y0: here(b.y0, 1), x1: here(b.x1, 0), y1: here(b.y1, 1), name: 'a clamp' }; });
      return done;
    },
  };
}

/** The clamps on a plate's rim: where they are, when that is out of the way, else where there is room. o: {size, list: those there are, mm} */
export function clampPlate({ plate, from, box, out }, used, o, errors) {
  const part = { min: [box.x0 + from[0], box.y0 + from[1]], max: [box.x1 + from[0], box.y1 + from[1]] }, z = plate.max[2], reach = [out[0], out[0], out[1], out[1]], area = { x0: part.min[0] - out[0], y0: part.min[1] - out[1], x1: part.max[0] + out[0], y1: part.max[1] + out[1] };
  const clearOf = (b) => Math.hypot(Math.max(0, b.x0 - area.x1, area.x0 - b.x1), Math.max(0, b.y0 - area.y1, area.y0 - b.y1)) > ROOM - 1e-6, on = (b) => b.x1 > plate.min[0] + 0.1 && b.x0 < plate.max[0] - 0.1 && b.y1 > plate.min[1] + 0.1 && b.y0 < plate.max[1] - 0.1;
  const mine = o.list.map((c) => ({ ...clampOn(c.x, c.y, o.size, plate, z) }));
  if (mine.length && mine.every((c) => clearOf(boxOf(c)) && on(boxOf(c)))) return { held: mine };
  const r = placeClamps({ block: plate, part, size: o.size, mm: o.mm, reach });
  if (!r.list) errors.push(`The rim of the plate is too narrow for clamps. It has to be ${blockWords(r.need, o.mm)} or more`);
  return { held: r.list, moved: mine.length > 0, need: r.need };
}

/**
 * planPart() (part_program.js) for several of them; one: that function itself, the rest as it takes it. workpiece: for a
 * plate all of it, or a block no wider than the part when the plate is still to be worked out; for vises the block in each.
 * -> its plan for one part, with copies: as above, all of it worked out; many: {words, zero}, for people; stock: the plate, or
 * the first vise's block; room: all the place they take; cuts with once: they are made for all of them together
 */
export function planCopies(one, res, setup, bounds, tools, cam, workpiece, say, piece) {
  const c = cam.copies, mm = res.units === 'mm', k = mm ? 25.4 : 1;
  const text = (v) => String(+(v * k).toFixed(mm ? 1 : 3)), exact = (v) => String(+(v * k).toFixed(mm ? 3 : 4)), fine = (v) => (mm ? Math.round(v * 25400) / 25400 : Math.round(v * 1e4) / 1e4), nice = (v) => (mm ? Math.ceil(v * 25.4 - 1e-6) / 25.4 : Math.ceil(v * 20 - 1e-6) / 20), close = (v) => (mm ? Math.ceil(v * 254 - 1e-6) / 254 : Math.ceil(v * 200 - 1e-6) / 200);
  const parts = `${c.count} parts`, lay = c.count === c.nx * c.ny ? `${c.nx} across and ${c.ny} deep` : `${c.nx} across, ${c.ny} rows, the last one not full`;
  if (c.way === 'vises') {
    const plan = one(res, setup, bounds, tools, { ...cam, copies: null }, workpiece, say, piece), s = plan.stock, r = reachOf(plan.cuts, plan.clear), step = [c.stepX, c.stepY].map(fine);
    const size = [0, 1].map((a) => s.max[a] - s.min[a]), out = [0, 1].map((a) => { const v = Math.max(0, s.min[a] - r[['x0', 'y0'][a]], r[['x1', 'y1'][a]] - s.max[a]); return Number.isFinite(v) ? v : 0; });
    if (c.wcs && c.count > ZEROS) plan.errors.push(`There are ${ZEROS} zeros to set, so not more than ${ZEROS} vises of their own: type the distance from one to the next instead`);
    if (!c.wcs) for (const a of [0, 1]) {
      const least = size[a] + out[a] + 0.02;
      if ([c.nx, c.ny][a] < 2) continue;
      if (!step[a]) plan.errors.push(`How far is it from one vise to the next in ${'XY'[a]}? Type it, or give each vise a zero of its own`);
      else if (step[a] < least) plan.errors.push(`${exact(step[a])} from one vise to the next in ${'XY'[a]} is too little: the cutters would reach the next block. It has to be ${text(nice(least))} or more, and the vises themselves need room too`);
    }
    const zero = c.wcs ? ['G54', 'G55', 'G56', 'G57', 'G58', 'G59', 'G59.1', 'G59.2', 'G59.3'][Math.min(ZEROS, c.count) - 1] : '', E = cam.out === 'dp';
    const words = c.wcs ? `${parts} in ${c.count} vises, each with a zero of its own: ${E ? `E1 to E${c.count}, which are G54 to ${zero}` : `G54 to ${zero}`}`
      : `${parts} in ${c.count} vises alike, ${lay}: ${[c.nx > 1 ? `${exact(step[0])} in X` : '', c.ny > 1 ? `${exact(step[1])} in Y` : ''].filter(Boolean).join(' and ')} from one to the next`;
    const copies = { ...c, stepX: step[0], stepY: step[1], from: [0, 0] }, at = placesOf(copies);
    plan.warnings.unshift(words, c.wcs ? `Set X, Y and Z zero in every vise, all with the same tool. ${E ? 'Count them along their row: the tool goes from each to the next, an inch over the higher of the two, and back the same way' : 'From one to the next the tool goes an inch over the highest of them'}` : 'All of them have to be alike: the blocks as thick, and in the same place of their vises. The tool goes from one to the next an inch over them');
    // a holder reaches over the block in the next vise
    if (plan.ground && !c.wcs) plan.ground = { ...plan.ground, guard: [...(plan.ground.guard || []), ...[[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([i, j]) => (i ? c.nx : c.ny) > 1).map(([i, j]) => ({ x0: s.min[0] + i * step[0], y0: s.min[1] + j * step[1], x1: s.max[0] + i * step[0], y1: s.max[1] + j * step[1], top: s.max[2] }))] };
    return { ...plan, copies, many: { words, zero: '' }, room: { min: [...s.min], max: [s.max[0] + Math.max(...at.map((p) => p[0])), s.max[1] + Math.max(...at.map((p) => p[1])), s.max[2]] } };
  }
  if (c.turned) return turnedPlate(one(res, setup, bounds, tools, { ...cam, copies: null }, workpiece, say, piece), c, bounds, `${parts} in their plate, which is turned over as a whole. The tabs still hold them`);
  const block = workpiece && !workpiece.estimated ? workpiece : null, e = 0.002;
  const fits = !block || [0, 1, 2].every((i) => block.max[i] - block.min[i] >= bounds.max[i] - bounds.min[i] - e) && block.min[2] <= bounds.min[2] + e && block.max[2] >= bounds.max[2] - e;
  const z = block && fits ? [block.min[2], block.max[2]] : [bounds.min[2], bounds.max[2]], stock = { min: [bounds.min[0], bounds.min[1], z[0]], max: [bounds.max[0], bounds.max[1], z[1]], own: !fits };
  const no = (why) => ({ cuts: [], errors: [why], warnings: [], handTaps: [], left: [], clear: z[1], floor: z[0], stock, below: 0, copies: { ...c }, many: { words: '', zero: '' }, room: stock });
  if (setup !== res.setups[0] || piece) return no('The other side can\'t be cut with the parts in one plate: the first side cuts them out of it. Make it for one at a time, or in several vises');
  if (!fits) return no('The part does not fit in the block');
  const given = block && [0, 1].some((a) => block.max[a] - block.min[a] > bounds.max[a] - bounds.min[a] + 0.01) ? block : null;
  // clamps stand on the plate's rim, wherever the part's Python has them; one that points at the part from the left or right is turned
  const own = cam.held || clampsAt(res, setup), size = cam.place || (own.length ? [Math.min(own[0].w, own[0].d), Math.max(own[0].w, own[0].d), Math.max(...own.map((q) => q.h))] : null);
  const hook = createPlate(c, bounds, given, { clamps: size && { size, list: cam.place ? [] : own, mm }, say: text, nice, fine, close, z, middle: setup.origin === 'center' });
  const far = { min: [bounds.min[0] - FAR, bounds.min[1] - FAR, z[0]], max: [bounds.max[0] + FAR, bounds.max[1] + FAR, z[1]] };
  const plan = one(res, setup, bounds, tools, { ...cam, copies: null, plate: hook, tall: size ? z[1] + size[2] : -Infinity }, far, say);
  if (!hook.done) hook.settle(plan.cuts, plan.clear);
  const { step, from, out, gap, plate } = hook.done, round = plan.cuts.find((q) => q.kind === 'outline');
  // the slots between them: what a neighbour has cut before is not gone through again
  if (round && !round.skip && !round.error && round.tool && round.at.length === 1 && round.at[0].path && !plan.errors.length && !hook.errors.length) {
    const p = round.at[0], box = { x0: bounds.min[0], y0: bounds.min[1], x1: bounds.max[0], y1: bounds.max[1] };
    round.after = withoutShared(p.path, { R: round.tool.diameter / 2, box, step, gap, n: [c.nx, c.ny], top: p.from, clear: plan.clear, feed: round.feed });
    // (the control's own frame cuts a narrower slot than these moves: what comes after it counts on theirs)
    if (Object.values(round.after).some(Boolean)) round.rect = null; else delete round.after;
  }
  if (!round || round.skip) plan.errors.push('The way round the part is not cut, and without it they don\'t come out of one plate');
  plan.errors.push(...hook.errors);
  plan.warnings.push(...hook.warnings);
  const wide = [0, 1].map((a) => plate.max[a] - plate.min[a]), slab = bounds.min[2] - z[0];
  const words = `${parts} out of one plate, ${lay}, ${c.nx > 1 && c.ny > 1 && Math.abs(gap[0] - gap[1]) > 1e-3 ? `${text(gap[0])} and ${text(gap[1])}` : text(c.nx > 1 ? gap[0] : gap[1])} between them`;
  const low = round && !round.skip && !round.error ? Math.min(...round.at.map((p) => p.z)) - bounds.min[2] : 0;
  plan.warnings.unshift(words, `The plate: ${text(wide[0])} × ${text(wide[1])} × ${text(z[1] - z[0])}${given ? '' : ' or bigger'}. The first part is ${text(from[0] + bounds.min[0] - plate.min[0])} from its left edge and ${text(from[1] + bounds.min[1] - plate.min[1])} from its front`
    + (low > 0.002 ? `. They stay joined by the ${text(low)} that the vise holds: saw them apart` : slab > 0.05 ? `. They stay on the ${text(slab)} of it that is left under them: saw them off it` : ''));
  const at = [0, 1].map((a) => (Math.abs(plate.min[a]) < 1e-3 ? 0 : Math.abs(plate.min[a] + plate.max[a]) < 1e-3 ? 1 : 2));
  const zero = `X0 Y0 ${at[0] === 0 && at[1] === 0 ? 'at the left front corner of the plate' : at[0] === 1 && at[1] === 1 ? 'in the middle of the plate' : `is ${text(-plate.min[0])} from the plate's left edge and ${text(-plate.min[1])} from its front`}, Z0 ${Math.abs(z[1]) < 1e-3 ? 'on top of it' : z[1] > 0 ? `${text(z[1])} under its top` : `${text(-z[1])} over its top`}`;
  // the clamps on its rim, as they stand beside each of the parts
  if (plan.ground && hook.done.held) plan.ground = { ...plan.ground, guard: Array.from({ length: c.count }, (_v, i) => [from[0] + (i % c.nx) * step[0], from[1] + Math.floor(i / c.nx) * step[1]]).flatMap(([x, y]) => hook.done.held.map((q) => { const b = boxOf(q); return { x0: b.x0 - x, y0: b.y0 - y, x1: b.x1 - x, y1: b.y1 - y, top: q.z + q.h }; })).filter((b) => b.x0 < bounds.max[0] + 3 && b.x1 > bounds.min[0] - 3 && b.y0 < bounds.max[1] + 3 && b.y1 > bounds.min[1] - 3) };
  if (hook.done.held && hook.done.moved) plan.warnings.push('The clamps are put on the rim of the plate');
  return { ...plan, held: hook.done.held || [], need: hook.done.need, stock: { ...plate, own: false }, copies: { ...c, stepX: step[0], stepY: step[1], from, given: !!given && c.given }, many: { words, zero, rim: out.map((v, a) => from[a] + bounds.min[a] - plate.min[a] - v) }, room: plate };
}

/** The plan for the parts of a plate that is turned over with its parts still in it, held by their tabs (part_whole.js says where they are then: c.turned {from, step, plate}). Only what
 *  stays inside of the part is cut like that: beside it are its tabs and its neighbours */
function turnedPlate(plan, c, bounds, words) {
  const r = reachOf(plan.cuts, plan.clear), { from, step, plate } = c.turned;
  if (r.x0 < bounds.min[0] - 0.001 || r.y0 < bounds.min[1] - 0.001 || r.x1 > bounds.max[0] + 0.001 || r.y1 > bounds.max[1] + 0.001) plan.errors.push(BESIDE_PLATE);
  return { ...plan, stock: { ...plate, own: false }, copies: { ...c, from, stepX: step[0], stepY: step[1] }, many: { words, zero: 'X0 Y0 at the left front corner of the plate as it lies now, Z0 as for one part' }, room: plate };
}
const BESIDE_PLATE = 'The parts can\'t stay in their plate for this side: it is cut beside them, too, where their tabs and their neighbours are';

// ------------------------------------------------------------------ writing it down
const shifted = (m, dx, dy) => { const q = { ...m }; if (m.x !== undefined) q.x = m.x + dx; if (m.y !== undefined) q.y = m.y + dy; if (m.cx !== undefined) { q.cx = m.cx + dx; q.cy = m.cy + dy; } return q; };
/** a cut at another place */
export function moved(c, dx, dy) {
  if (!dx && !dy) return c;
  const go = (m) => shifted(m, dx, dy);
  return { ...c, at: c.at.map((p) => ({ ...go(p), ...(p.path ? { path: p.path.map(go) } : {}) })), ...(c.rect ? { rect: go(c.rect) } : {}) };
}
/** a cut as it is made at the n-th part, whose neighbours on the left and in front are cut already */
function after(c, copies, n) {
  const [left, front] = [n % copies.nx > 0, n >= copies.nx], path = c.after && (left && front ? c.after.both : left ? c.after.left : front ? c.after.front : null);
  if (!path) return c;
  const first = path.find((m) => m.x !== undefined);
  return { ...c, rect: null, at: [{ ...c.at[0], x: first.x, y: first.y, path }] };
}
/** The parts of one tool's cuts that are cut alike, to be said once and repeated: [{n: the first of them, across, deep}] in an order in which
 *  each comes after its neighbours on the left and in front */
export function alike(cuts, copies) {
  const { nx, count } = copies, full = Math.floor(count / nx), rest = count % nx;
  if (!cuts.some((c) => c.after)) return [{ n: 0, across: nx, deep: full }, ...(rest ? [{ n: full * nx, across: rest, deep: 1 }] : [])];
  return [{ n: 0, across: 1, deep: 1 }, { n: 1, across: nx - 1, deep: 1 }, { n: nx, across: 1, deep: full - 1 }, { n: nx + 1, across: nx - 1, deep: full - 1 },
    ...(rest ? [{ n: full * nx, across: 1, deep: 1 }, { n: full * nx + 1, across: rest - 1, deep: 1 }] : [])].filter((q) => q.across > 0 && q.deep > 0);
}
/** the cuts of one tool as they are at the n-th part */
export const cutsAt = (cuts, copies, n) => { const [dx, dy] = placesOf(copies)[n]; return cuts.map((c) => moved(after(c, copies, n), dx, dy)); };
/** the cuts of one tool that follow each other: [{cuts, once}] */
export function byTool(cuts) {
  const out = [];
  for (const c of cuts) {
    const last = out[out.length - 1];
    if (last && last.cuts[0].tool === c.tool && last.once === !!c.once) last.cuts.push(c); else out.push({ cuts: [c], once: !!c.once });
  }
  return out;
}
/** the cuts in the order they are written, each tool going from part to part: {c: the cut where it is, part: which one, from 1 on, 0:
 *  all of them at once, first: its first cut with this tool} */
export function* turns(cuts, copies) {
  if (!copies) { for (const c of cuts) yield { c, part: 0, first: false }; return; }
  const places = placesOf(copies);
  for (const g of byTool(cuts)) {
    if (g.once) { for (const c of g.cuts) yield { c: moved(c, ...places[0]), part: 0, first: false }; continue; }
    for (let n = 0; n < places.length; n++) for (const [i, c] of g.cuts.entries()) yield { c: moved(after(c, copies, n), ...places[n]), part: n + 1, first: !i };
  }
}
/** why a program is too long to be used, or '' */
export function tooLong(text, kind, copies) {
  // the control's Repeat is written out for LinuxCNC: so many events it gets
  const each = [], at = new Map();
  if (kind === 'dp') for (const l of text.split('\n')) {
    const m = /^N([\d.]+)\((\w)\)(?:F([\d.]+)T(\d+))?/.exec(l);
    if (!m) continue;
    at.set(m[1], each.length);
    each.push(1 + (m[2] === '6' && at.has(m[3]) ? m[4] * each.slice(at.get(m[3])).reduce((a, b) => a + b, 0) : 0));
  }
  const lines = each.reduce((a, b) => a + b, 0);
  if (text.length <= LETTERS && lines <= LINES) return '';
  return copies ? `The program for ${copies.count} of them would be too long. Make it for fewer, and run it more often`
    : `Its program would be ${Math.max(text.length / LETTERS, lines / LINES).toFixed(1)} times as long as one can be here: it has too many small curved faces. A coarser finish makes it shorter, and so does leaving some of them out`;
}

// ------------------------------------------------------------------ for the page
/** the other side of parts that came out of one plate: said in its notes, and read there again: how many they are; 0: nothing of that kind */
export const apartNote = (stem, count) => `${count} of them come out of one plate with ${stem} and are apart by now. This side is for one at a time: cut it ${count} times`;
export const apartOf = (notes) => { for (const x of notes || []) { const m = /^(\d+) of them come out of one plate with /.exec(x); if (m) return Number(m[1]); } return 0; };
/** a placed part's bounds, threads and engraved lines, for all the places it is at */
export function allOf({ bounds: b, threads, engravings }, places) {
  const at = (a) => places.map((p) => p[a]), low = (a) => b.min[a] + Math.min(...at(a)), high = (a) => b.max[a] + Math.max(...at(a));
  return { bounds: { min: [low(0), low(1), b.min[2]], max: [high(0), high(1), b.max[2]] }, threads: places.flatMap(([x, y]) => (threads || []).map((t) => ({ ...t, x: t.x + x, y: t.y + y }))),
    engravings: places.flatMap(([x, y]) => (engravings || []).map((e) => ({ ...e, strokes: e.strokes.map((s) => s.map((p) => shifted(p, x, y))) }))) };
}
/** a plate's block without its width: with its bottom and top, but only as wide as one part (bounds). Another block stays as it is */
const narrow = (copies, block, bounds) => (!copies || copies.way !== 'plate' || !block ? block : { ...block, min: [bounds.min[0], bounds.min[1], block.min[2]], max: [bounds.max[0], bounds.max[1], block.max[2]] });
/** The block to make a program from again. was, many: its copies as they were and as they are to be; block: the one it was saved with;
 *  old, now: the part's bounds then and now; plate: [x, y], a plate's size as it was typed, null: to be worked out */
export function blockAgain(was, many, block, old, now, plate = null) {
  if (!block) return null;
  const from = narrow(many, narrow(was, block, old), old), side = (k) => now[k].map((v, i) => +(v + from[k][i] - old[k][i]).toFixed(6)), out = { ...from, min: side('min'), max: side('max') };
  if (many && many.way === 'plate' && plate) for (const a of [0, 1]) [out.min[a], out.max[a]] = [0, plate[a]];
  return out;
}
/** One part once it is out of its plate, sawn from its tabs or off what was left under it: the block for its other side, as the first side's
 *  program has it. joined: something held them together over all of their width, a vise's grip or a slab, which is sawn through somewhere */
export function outOfPlate(copies, plate, bounds, joined) {
  const more = joined || bounds.min[2] - plate.min[2] > 0.002 ? Math.max(0, copies.stepX - bounds.max[0] + bounds.min[0], copies.stepY - bounds.max[1] + bounds.min[1]) : 0;
  return { min: [bounds.min[0] - more, bounds.min[1] - more, plate.min[2]], max: [bounds.max[0] + more, bounds.max[1] + more, Math.min(plate.max[2], bounds.max[2])] };
}
/** the moves that are made in the first of several vises */
export function ofFirst(c, segments, block) {
  if (!c || c.way !== 'vises' || c.wcs) return segments;
  const to = [0, 1].map((a) => ([c.nx, c.ny][a] > 1 ? (block.max[a] + block.min[a] + [c.stepX, c.stepY][a]) / 2 : Infinity));
  return segments.filter((s) => [s.start, s.end].every((p) => p[0] < to[0] && p[1] < to[1]));
}
/** what somebody typed for several parts, as numbers: {copies, plate, wrong: [ids of the fields that are no numbers]}. d: {count, way: 'plate' | 'vises' |
 *  'zeros', nx, ny, gapX, gapY, stepX, stepY, plateX, plateY}, all text; k: inches in one of its lengths; length(text) -> number or null; size: one part's */
export function askedCopies(d, k, length, size) {
  const wrong = [], len = (id) => { const t = String(d[id] ?? '').trim(); if (!t) return 0; const v = length(t); if (!(v > 0)) { wrong.push(id); return 0; } return v * k; };
  const whole = (id) => { const t = String(d[id] ?? '').trim(); if (!t) return 0; if (!/^[1-9]\d{0,3}$/.test(t)) { wrong.push(id); return 0; } return Number(t); };
  const count = whole('count');
  if (!count && !wrong.length) wrong.push('count');
  if (wrong.length || count < 2) return { copies: null, plate: null, wrong };
  const way = d.way === 'plate' ? 'plate' : 'vises', q = Object.fromEntries((way === 'plate' ? ['gapX', 'gapY', 'plateX', 'plateY'] : d.way === 'zeros' ? [] : ['stepX', 'stepY']).map((id) => [id, len(id)]));
  let [nx, ny] = d.way === 'zeros' ? [count, 1] : [whole('nx'), whole('ny')];
  if (!nx && !ny) ({ nx, ny } = way === 'vises' ? { nx: count, ny: 1 } : arrange(count, ...size, q.gapX || undefined)); else if (!nx) nx = Math.ceil(count / ny);
  if (nx * ny < count || Math.ceil(count / nx) !== ny) ny = Math.ceil(count / nx);
  if (way === 'plate' && !q.plateX !== !q.plateY) wrong.push(q.plateX ? 'plateY' : 'plateX');
  const plate = q.plateX && q.plateY ? [q.plateX, q.plateY] : null;
  return { copies: cleanCopies({ way, nx, ny, count, ...q, wcs: d.way === 'zeros', given: !!plate }), plate, wrong };
}
/** the check of the cut, said for several of them. In a plate all are looked at, in vises the first one */
export function ofMany(verdict, c) {
  if (!verdict || !c) return verdict;
  const text = c.way === 'plate' ? verdict.text.replace(/^The cut matches the part/, `All ${c.count} match the part`).replace(/^(From above|From this side) the cut matches the part/, `$1 all ${c.count} match the part`)
    : `${verdict.text}. This is the first one: the other ${c.count > 2 ? `${c.count - 1} are` : 'is'} cut with the same moves`;
  return { ...verdict, text };
}
/** the zeros to set besides the first vise's: 'G55 to G57', or '' */
export const otherZeros = (c) => (c && c.wcs ? ['G55', 'G56', 'G57', 'G58', 'G59', 'G59.1', 'G59.2', 'G59.3'].slice(0, c.count - 1) : []);
/** in a few words: '6 from one plate' */
export const saysCopies = (c) => (!c ? '1' : `${c.count} ${c.way === 'plate' ? 'from one plate' : 'in vises'}`);
