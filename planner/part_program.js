// part_program.js - the PROGRAM section of the PART page: the part's holes and threads as a list of cuts
// with their tools, speeds and feeds, and the button that writes the program. The plan is part_cam.js's,
// the program part_post.js's; the service only stores and loads it.
import { findHoles, holesOfSetup } from './holes/part_holes.js';
import { findPockets } from './pockets/part_pockets.js';
import { findOutline } from './outside/part_outline.js';
import { chamfersOfSetup } from './edges/part_chamfer.js';
import { planHoles, tableOf, cleanSpindle, MATERIALS, dia } from './part_cam.js';
import { writeGcode, writeDp, consoleOnly } from './part_post.js';
import { setupFrame, otherFace } from './part_geom.js';
import { cleanMachine } from './speeds-and-feeds/machine_time.js';
import { uncut } from './check/part_check.js';
import { viewOf } from './pockets/part_pockets.js';
import { FINISH, regionsOf, dropper } from './surfaces/part_surface.js';
import { stillStands, underAt, heldRound, emptyBelow } from './sides/part_piece.js';
import { workFor, airIn, emptyUnder, metalOver, turnBetween, sideOf, mainSetups, rimOf } from './sides/part_sides.js';
import { endsOf } from './sides/part_ends.js';
import { cleanCopies, planCopies } from './several-parts/part_copies.js';
import { clampsAt, boxOf, placeOf, roundClamps } from './holding/part_clamps.js';
import { undercutCuts, undercutsOf, inUndercut } from './grooves/part_undercut.js';
import { boreGrooveCuts } from './grooves/part_bore_groove.js';
import { veeCuts } from './grooves/part_vee.js';
import { engravingsOf, engravedHere, engravedNowhere } from './letters/part_engrave.js';
import { barsOf, sticksOf, stickOut } from './tools/part_reach.js';
import { cleanFree, freeFor } from './holding/part_free.js';
import { cleanNest } from './several-parts/part_nest.js';
import { Shelf, Sum } from './part_shelf.js';
import { levelOf } from './other-ways/part_cost.js';
import { planDone } from './part_tally.js';

const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ORIGIN = { model: 'X0 Y0 Z0 at the model\'s own zero', corner: 'X0 Y0 at the left front corner, Z0 on top', center: 'X0 Y0 in the middle, Z0 on top' };
export const FALLBACK_RPM = 3750;

const isBox = (b) => !!b && [b.min, b.max].every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
/** the choices a program is made with, cleaned (they come from a file). spindle, machine (machine_time.js): the machine's own, whatever the file says */
export function cleanCam(c, stem = 'part', maxRpm = 0, spindle = null, machine = null) {
  const o = c && typeof c === 'object' ? c : {};
  const over = {};
  for (const [k, v] of Object.entries(o.over && typeof o.over === 'object' ? o.over : {})) {
    const q = {};
    for (const f of ['tool', 'rpm', 'feed']) if (v && Number(v[f]) > 0 && Number.isFinite(Number(v[f]))) q[f] = Number(v[f]);
    if (v && v.skip === true) q.skip = true;
    if ((q.rpm || q.feed) && typeof v.by === 'string') q.by = v.by.slice(0, 40);          // 'T7 aluminum': what a speed or feed was typed for
    if (Object.keys(q).length) over[k] = q;
  }
  const threads = Object.fromEntries(Object.entries(o.threads && typeof o.threads === 'object' ? o.threads : {}).filter(([, v]) => ['thread_mill', 'machine_tap', 'hand_tap'].includes(v)).slice(0, 40));
  // gentle: {force, rpm, tools: [[diameter in inches, what it is], ...]}: made for a mill that nobody knows ("First cut" among the examples): no harder and no faster than this, whatever the shop says, and with tools like these (likeThese() in part_shortlist.js). It stays with the program
  const g = o.gentle && typeof o.gentle === 'object' && Number(o.gentle.force) >= 0.3 && Number(o.gentle.force) <= 1 && Number(o.gentle.rpm) >= 100 
    ? { force: Number(o.gentle.force), rpm: Number(o.gentle.rpm), tools: (Array.isArray(o.gentle.tools) ? o.gentle.tools : []).filter((t) => Array.isArray(t) && Number(t[0]) > 0 && /^[a-z]{1,12}$/.test(t[1])).slice(0, 12).map(([d, use]) => [Number(d), use]) } : null;
  const top = Math.min(maxRpm || FALLBACK_RPM, g ? g.rpm : Infinity), known = cleanMachine(machine || o.machine);
  return {
    out: o.out === 'dp' ? 'dp' : 'ngc',
    material: MATERIALS[o.material] ? o.material : 'aluminum',
    maxRpm: Number(o.maxRpm) > 0 ? Math.min(Number(o.maxRpm), maxRpm || Infinity, g ? g.rpm : Infinity) : top, ...(g ? { gentle: g } : {}),
    spindle: cleanSpindle(spindle || o.spindle),
    machine: g ? { ...known, force: Math.min(known.force || 1, g.force) } : known,
    finish: FINISH[o.finish] ? o.finish : 'normal',
    ...(['drills', 'mill', 'few', 'quick'].includes(o.way) ? { way: o.way } : {}),          // one of the ways to make it that somebody took (part_ways.js); none: what takes least time in all
    partial: o.partial === true,                        // (metal that stays is known, and is no reason to make nothing)
    spot: o.spot !== false, coolant: o.coolant !== false, tabs: o.tabs !== false, fast: o.fast !== false,
    name: /^[A-Za-z0-9_-]{1,40}$/.test(o.name || '') ? o.name : (stem.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 34) || 'part') + '_part',
    over, threads, copies: cleanCopies(o.copies), ...(o.nest ? { nest: cleanNest(o.nest) } : {}),
    ...(cleanFree(o.cutFree) !== null ? { cutFree: cleanFree(o.cutFree) } : {}),        // how a part that no vise holds is cut free (part_free.js); none: tabs
    ...(isBox(o.sawn) ? { sawn: { min: [...o.sawn.min], max: [...o.sawn.max] } } : {}),      // cut from a piece that was sawn out of its plate: the part itself
  };
}

export { turnBetween };
/** a block in one setup's program, seen in another's (inches) */
export function stockIn(res, from, to, block) {
  const { rows, shift } = turnBetween(res, from, to), move = (p) => rows.map((r, i) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + shift[i]);
  const [p, q] = [move(block.min), move(block.max)];
  return { ...block, min: p.map((v, i) => Math.min(v, q[i])), max: p.map((v, i) => Math.max(v, q[i])) };
}

/** the block the part is cut from: the saved WORKPIECE when the part fits in it, else the part's own box */
export function stockFor(part, workpiece) {
  const e = 0.002;
  const fits = workpiece && !workpiece.estimated && [0, 1, 2].every((i) => workpiece.min[i] <= part.min[i] + e && workpiece.max[i] >= part.max[i] - e);
  return fits ? { min: [...workpiece.min], max: [...workpiece.max], own: false } : { min: [...part.min], max: [...part.max], own: true };
}

const outlines = new WeakMap(), slants = new WeakMap();
/** the outside is cut in the first setup, down to its vise, and what that leaves from the other side.
 *  under: how far the first setup's block goes below the part; held: how much of it still stands, for a first side that did not cut it */
function outsideOf(res, setup, k, under, held = 0) {
  const [first, second] = mainSetups(res.setups);
  if (setup !== first && setup !== second) return { outline: null };    // a setup for holes in a side
  if (!outlines.has(res)) outlines.set(res, new Map());
  const mine = outlines.get(res);
  if (!mine.has(setup)) mine.set(setup, findOutline(res, setup));
  const vise = (res.holding || []).filter((h) => h.kind === 'vise' && h.setup === first.name);
  const left = vise.length ? Math.max(0, Math.max(...vise.map((h) => h.grip)) * k + 0.03 - under) : 0;
  return { outline: mine.get(setup), left: setup === first ? null : held || left, turned: !!second };
}

const pieces = new WeakMap();
/** what the first side really left where this one counts on its cuts: {under (stillStands()), held: how much of the way round
 *  the part is not cut, from this side's top down, stands(x, y): metal is left there, a corner's radius apart, below(x, y): how far down it stands there, with nothing under it, hole(x, y): and in the hole there, higher than z, in the first
 *  side's program}. piece: the first side as it was cut, bounds and stock: the part and its block in this setup */
function realPiece(res, setup, piece, bounds, stock) {
  const [first, second] = mainSetups(res.setups);
  if (!piece || setup !== second) return null;
  if (!pieces.has(piece)) {
    const turn = turnBetween(res, setup, first), { rows: [p, q], shift } = turn, it = { ...piece, ...turn }, top = bounds.max[2], v = viewOf(res, setup);
    const was = stillStands(it, v, top), under = was && was.under, [box, block] = [bounds, stock].map((b) => stockIn(res, setup, first, b));
    const at = (x, y) => underAt(it, x, y) < top - 0.004, inBox = (x, y) => x > v.X0 && x < v.X1 && y > v.Y0 && y < v.Y1;
    const ring = heldRound(it, box, block, box.min[2]), held = Math.max(ring.share > 0.5 ? ring.high - box.min[2] : 0, was && was.outside > 0.5 ? top - was.low : 0);
    pieces.set(piece, { under, below: (x, y) => emptyBelow(it, x, y), held: Math.min(held, top - bounds.min[2]),
      stands: (x, y) => (inBox(x, y) ? !!under && under[v.cellAt(x, y)] < Infinity : at(x, y)),
      hole: (x, y, z) => { const a = p[0] * (x - shift[0]) + q[0] * (y - shift[1]), b = p[1] * (x - shift[0]) + q[1] * (y - shift[1]); return at(a, b) && shift[2] - underAt(it, a, b) > z + 0.004; } });
  }
  return pieces.get(piece);
}

/** the block as it is when a setup starts: an earlier one has faced its other side, or cut all round the part */
function stockNow(res, setup, stock, bounds, warnings) {
  const [first, second] = mainSetups(res.setups);
  if (setup === first) return stock;
  if (setup === second) return { ...stock, min: [stock.min[0], stock.min[1], bounds.min[2]] };
  const both = second ? res.setups.indexOf(second) < res.setups.indexOf(setup) : !(res.holding || []).some((h) => h.kind === 'vise' && h.setup === first.name);
  if (!both && stock.max[2] > bounds.max[2] + 0.002) warnings.push('What the first setup\'s vise held may still stand over this side: it is not cut here');
  return { ...stock, min: [...bounds.min], max: [...bounds.max] };
}
/** what stays because of the clamps is known: those places are no reason to make nothing */
function beside(plan, guard) {
  const wide = (n) => { const c = plan.cuts.find((q) => q.tool && q.tool.tool === n); return c ? c.tool.diameter + 0.12 : 0.37; }, off = (b, x, y) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
  return plan.left.filter((q) => !(plan.lost || []).some((h) => Math.hypot(h.x - q.x, h.y - q.y) < h.levels[0].r + 0.02)).map((q) => {
    const g = q.small ? null : guard.map((b) => ({ b, d: off(b, q.x, q.y) - Math.max(q.w, q.h) / 2 })).sort((m, n) => m.d - n.d)[0];
    const pocket = !q.small && plan.cuts.some((c) => !c.skip && c.of && c.of.walls.some((w) => w.clamp) && c.of.cells[c.of.cellAt(q.x, q.y)]);
    return g && (pocket || g.d < wide(q.tool)) ? { ...q, clamp: true, text: `${q.text}: ${g.b.name} is over it or too near` } : plan.blocked ? { ...q, clamp: true } : q;
  });
}
const looked = new WeakMap();
/** what the plan leaves uncut, in words: [{text, small: only a corner's radius or a drill's point, places: [{x, y, z: its top, by: how much, w, h}]}] */
function leftOf(res, setup, plan, o) {
  if (!looked.has(setup)) looked.set(setup, { key: '' });
  const last = looked.get(setup), key = JSON.stringify([{ ...o, under: null, own: !!o.own, work: !!o.work, ends: o.ends ? o.ends.key : '' }, plan.low, plan.cuts.map((c) => [c.key, c.skip, c.tool && [c.tool.tool, c.tool.diameter], c.at.map((p) => (p.path ? [p.x, p.y, String(new Sum().path(p.path))] : [p.x, p.y, p.z])), c.fin, c.step, c.layer, c.d, c.title, c.lead, c.error, ...c.notes])]);
  if (last.key !== key) {
    const mm = res.units === 'mm', n = (v, d = mm ? 2 : 3) => (v * (mm ? 25.4 : 1)).toFixed(d);
    const places = uncut(res, setup, plan, o), said = new Map();
    for (const q of places) {
      const small = q.corner || q.point, what = `${small} ${q.in}`, here = { x: q.x, y: q.y, z: q.z, by: q.by, w: q.w, h: q.h, area: q.area, cell: q.cell };
      // a feature is named once, with its worst place
      if (said.has(what)) { said.get(what).more += 1; said.get(what).places.push(here); continue; }
      said.set(what, { small, more: 0, places: [here], tool: q.tool, x: q.x, y: q.y, w: q.w, h: q.h, text: (q.in ? q.in + ': ' : '') + (q.corner ? `T${q.tool} leaves its radius in the inside corners, as at X${n(q.x)} Y${n(q.y)}` : q.point ? `the drill's point leaves ${n(q.by)} on the flat floor at X${n(q.x)} Y${n(q.y)}`
        : `${n(q.by)} stays uncut at X${n(q.x)} Y${n(q.y)}, ${n(q.w)} × ${n(q.h)} wide`) });
    }
    Object.assign(last, { key, left: [...said.values()].map((q) => ({ small: q.small, places: q.places, tool: q.tool, x: q.x, y: q.y, w: q.w, h: q.h, text: q.text + (q.more && !q.small ? ` and at ${q.more} more place${q.more > 1 ? 's' : ''}` : '') })) });
  }
  return last.left;
}
/** all: also what is seen from here of rounded faces the other side has more of */
function chamfersOf(res, setup, all) {
  if (!slants.has(res)) slants.set(res, new Map());
  const mine = slants.get(res), key = all ? setup.name : setup;
  if (!mine.has(key)) mine.set(key, chamfersOfSetup(res, res.setups, setup, all));
  return mine.get(key);
}

const curvy = new WeakMap();
/** what the plan needs to know of curved faces, worked out when it asks */
function curvesOf(res, setup) {
  if (!curvy.has(res)) curvy.set(res, new Map());
  const mine = curvy.get(res);
  if (!mine.has(setup)) {
    const view = viewOf(res, setup), known = new Map();
    let made = null;
    const drop = () => (made ||= dropper(view));
    mine.set(setup, { view, paths: new Map(), drop: Object.assign((x, y, R) => drop()(x, y, R), { from: (x, y, R, z) => drop().from(x, y, R, z), over: (x, y, R, z) => drop().over(x, y, R, z), forget: (to) => drop().forget(to), ring: (flat) => drop().ring(flat) }), shelf: new Shelf(1.6e7),
      regions: (faces, outside) => { const k = [...faces].sort((a, b) => a - b).join(); if (!known.has(k)) known.set(k, regionsOf(res, setup, faces, outside)); return known.get(k); } });
  }
  return mine.get(setup);
}

// finding them takes a moment and depends only on the part and the setup
const known = new WeakMap();
function pocketsOf(res, setup, clamps, real, work, ends) {
  if (!known.has(res)) known.set(res, new Map());
  // (for a few places of the clamps: both halves of a program whose clamps are moved are planned again and again)
  const all = known.get(res), key = real && real.under ? real.under : setup, by = JSON.stringify(clamps);
  if (!all.has(by)) { if (all.size > 3) all.delete(all.keys().next().value); all.set(by, new Map()); }
  const mine = all.get(by);
  if (!mine.has(key)) {
    // of a side only where the setups before it have left something
    if (work) { mine.set(key, findPockets(res, setup, clamps, true, true, ends).filter(work.has)); return mine.get(key); }
    // a window is cut once, in the first setup that looks through it
    const up = (s) => s.face.slice(1);
    const windows = !res.setups.slice(0, res.setups.indexOf(setup)).some((s) => up(s) === up(setup));
    // and here when most of it still stands: one that is only too narrow in places for a cutter is that from here too
    const stands = (p) => { let n = 0; for (let c = 0; c < p.cells.length; c++) if (p.cells[c] && real.under[c] < Infinity) n += 1; return n > 0.5 * p.count; };
    if (key !== setup) for (const k of mine.keys()) if (ArrayBuffer.isView(k)) mine.delete(k);       // those of a piece looked at before
    mine.set(key, findPockets(res, setup, clamps, windows || !!(real && real.under), false, ends).filter((p) => windows || !p.through || stands(p)));
  }
  return mine.get(key);
}
/** all of it lies in this hole: the walls beside it, of a slot that the hole is as wide as, are none of its own */
const allIn = (p, h, l) => { const { X0, Y0, nx, cx, cy } = p.grid, R = l.r + 1.5 * p.cell; if (!p.through || p.open || Math.abs(p.area - Math.PI * l.r * l.r) > 0.1 * p.area + 1e-3) return false; for (let c = 0; c < p.cells.length; c++) if (p.cells[c] && Math.hypot(X0 + (c % nx + 0.5) * cx - h.x, Y0 + (Math.floor(c / nx) + 0.5) * cy - h.y) > R) return false; return true; };
/** The work of a side without what lies in a T-slot or a dovetail that an earlier side has cut from its mouth: from its end that looks like a window with metal
 *  under the ledges, and there is none. -> the work, with ends(p): is all that a pocket seems to have to cut such an end? made: the maps of those sides, under: it has cut its slots */
function withoutSlots(res, setup, work, made) {
  const cut = (Array.isArray(made) ? made : []).filter((m) => m.under).map((m) => res.setups.find((s) => s.name === m.setup)).filter((s) => s && s !== setup).map((s) => ({ slots: undercutsOf(res, s), ...turnBetween(res, setup, s) })).filter((q) => q.slots.length);
  if (!cut.length) return work;
  const { X0, Y0, nx, cx, cy } = work.v, E = 2 * Math.max(cx, cy), gone = new Uint8Array(work.core.length), [core, from, to] = [work.core.slice(), work.from.slice(), work.to.slice()];
  let some = false;
  for (let c = 0; c < gone.length; c++) {
    if (!(from[c] < Infinity)) continue;
    const q = [X0 + (c % nx + 0.5) * cx, Y0 + (Math.floor(c / nx) + 0.5) * cy], within = (z) => cut.some(({ slots, rows, shift }) => { const [a, b, d] = rows.map((r, i) => r[0] * q[0] + r[1] * q[1] + r[2] * z + shift[i]); return [[0, 0], [E, 0], [-E, 0], [0, E], [0, -E]].some(([u, v]) => inUndercut(slots, a + u, b + v, d)); });
    if (within(from[c] + 0.01) && within((from[c] + to[c]) / 2) && within(to[c] - 0.01)) { gone[c] = 1; core[c] = 0; from[c] = Infinity; to[c] = -Infinity; some = true; }
  }
  if (!some) return work;
  // (nor does metal stand there: the map of the mouth's side can't say so)
  const metal = work.metal && work.metal.map((z, c) => (gone[c] ? work.v.height[c] : z));
  return { ...work, core, from, to, metal, ends(p) { let n = 0; for (let c = 0; c < gone.length; c++) if (p.cells[c] && work.core[c]) { if (!gone[c]) return false; n += 1; } return n > 0; } };
}
/** all that a pocket has to cut lies in this bore, and is all of it: other bores that open into it, or a wider one over it, give it walls and a box that are not a circle's */
const oneBore = (p, h, l) => {
  const { X0, Y0, nx, cx, cy } = p.grid, R = l.r + 1.5 * p.cell;
  if (l.type !== 'cyl' || p.open || p.z < l.bottom - 1e-3 || p.z > l.top) return false;
  let n = 0;
  for (let c = 0; c < p.cells.length; c++) if (p.cells[c]) { n += 1; if (Math.hypot(X0 + (c % nx + 0.5) * cx - h.x, Y0 + (Math.floor(c / nx) + 0.5) * cy - h.y) > R) return false; }
  return Math.abs(n * cx * cy - Math.PI * l.r * l.r) < 0.06 * Math.PI * l.r * l.r + 4 * cx * cy;
};
/** a round pocket that the holes already have */
const isHole = (p, holes) => holes.some((h) => h.levels.some((l) => oneBore(p, h, l))) || holes.some((h) => h.end === 'open' && h.levels.length && allIn(p, h, h.levels[h.levels.length - 1])) || holes.some((h) => h.levels.some((l) => (p.round ? Math.hypot(p.round.x - h.x, p.round.y - h.y) < 1e-3 && Math.abs(p.round.r - l.r) < 1e-3
  : Math.hypot((p.box.x0 + p.box.x1) / 2 - h.x, (p.box.y0 + p.box.y1) / 2 - h.y) < 5e-3 && Math.abs(p.box.x1 - p.box.x0 - 2 * l.r) < 1e-2 && Math.abs(p.area - Math.PI * l.r * l.r) < 0.05 * p.area + 1e-3)
  && (p.z > l.bottom - 1e-3 || (h.end === 'open' && l === h.levels[h.levels.length - 1]))))       // or a floor seen through it
  // or where a drill's point just comes out underneath: the drill makes that opening, however small it is
  || holes.some((h) => h.levels.some((l, i) => i && l.type === 'cone' && h.levels[i - 1].type === 'cyl' && Math.abs(h.levels[i - 1].r - l.r) < 1e-3 && l.r2 < l.r && p.z > l.bottom - 1e-3
    && Math.hypot((p.box.x0 + p.box.x1) / 2 - h.x, (p.box.y0 + p.box.y1) / 2 - h.y) < 5e-3 && Math.max(p.box.x1 - p.box.x0, p.box.y1 - p.box.y0) / 2 < l.r + 1e-3));

/** a hole of findHoles, with how far a tool may come out of it; null: something stands inside of it, over the depth it would be cut to */
function realHole(v, h) {
  const known = (v.unders ||= new Map());          // (asked again for each plan and each drill)
  const under = (r, slope = 0) => { const key = `${h.x} ${h.y} ${r} ${slope}`; if (!known.has(key)) { if (known.size > 2e4) known.clear(); known.set(key, highestIn(r, slope)); } return known.get(key); };
  const highestIn = (r, slope) => {          // the highest of the part in a circle round its middle, less the rise of a point's cone
    let high = -Infinity;
    const j0 = Math.max(0, Math.floor((h.y - r - v.Y0) / v.cy)), j1 = Math.min(v.ny - 1, Math.floor((h.y + r - v.Y0) / v.cy)), i0 = Math.max(0, Math.floor((h.x - r - v.X0) / v.cx)), i1 = Math.min(v.nx - 1, Math.floor((h.x + r - v.X0) / v.cx));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(v.X0 + (i + 0.5) * v.cx - h.x, v.Y0 + (j + 0.5) * v.cy - h.y);
      if (d < r) high = Math.max(high, v.height[j * v.nx + i] - slope * d);
    }
    return high;
  };
  const c = 2 * Math.max(v.cx, v.cy), round = h.levels.filter((l) => l.type === 'cyl' && l.r > c), last = round[round.length - 1];
  if (round.some((l) => under(l.r - c) > l.bottom + 0.002)) return null;
  if (h.end !== 'open' || !last) return h;
  return { ...h, gap: Math.max(0, Math.min(h.gap, last.bottom - under(last.r - c))), under: (slope) => last.bottom - under(last.r - c, slope) };
}

const signs = new WeakMap();
/** all that a table says of its tools, as one text: thousands of them are not said anew for each plan */
const wordsOf = (table) => { if (!signs.has(table)) signs.set(table, String(new Sum().words(JSON.stringify([table.levels, table.exact, table.map((t) => [t.tool, t.diameter, t.comment, levelOf(t), !!t.named])])))); return signs.get(table); };

const endings = new WeakMap(), owns = new WeakMap(), sameList = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
/** do both say the same of how far down its round holes have metal of its own, or nothing that is over the part's own floor there (uncut() in part_check.js; for a side also the pockets behind them)? */
const harmless = (own, alone, v, main) => (own && alone ? sameList(own, alone) : [own, alone].every((o) => !o || (main && o.every((z, c) => z <= Math.max(v.height[c], v.bottom)))));
/** where its cuts end behind walls, as another side makes the room there: made: the maps of those before it, after: the faces that come after it */
function endingsOf(res, setup, made, after, holes, saw = null) {
  if (endings.has(setup)) return endings.get(setup);
  const main = mainSetups(res.setups), of = Array.isArray(made) ? made : [], before = res.setups.slice(0, res.setups.indexOf(setup)).filter((s) => (!main.includes(setup) || !main.includes(s)) && (!Array.isArray(made) || of.some((m) => m.setup === s.name)));          // (one that is left out has made no room)
  const maps = before.map((s) => of.find((m) => m.setup === s.name) || null);
  const says = {}, ends = endsOf(res, setup, before, after, maps.map((m) => (m && m.ends) || null), holes, main.includes(setup) ? otherFace(setup.face) : '', maps, says);
  // (whoever asks whether it would be the same with nothing after it: planned_once.js)
  if (saw && after.length) saw.ends.push(() => { const alone = {}, q = endsOf(res, setup, before, [], maps.map((m) => (m && m.ends) || null), holes, main.includes(setup) ? otherFace(setup.face) : '', maps, alone); return (ends || q ? !(ends && q && ends.key === q.key && sameList(ends.to, q.to) && sameList(ends.height, q.height)) : false) || !harmless(says.own, alone.own, viewOf(res, setup), main.includes(setup)); });
  endings.set(setup, ends);
  owns.set(setup, says.own);
  return ends;
}
/** the plan for a made part: res of part_engine, setup, tools (inches), cam choices, the saved workpiece; say(share, words): how far it is;
 *  piece: for a second side whose first one leaves metal, the piece as it was cut {lo, span, w, h, z, bottom} (part_piece.js); for one of the
 *  other sides a list of how each program before it left the piece, [{setup: its name, lo, span, w, h, z}] (part_sides.js) */
export function planPart(res, setup, bounds, tools, cam, workpiece, say = () => {}, piece = null) {
  if (cam.copies) return planCopies(planPart, res, setup, bounds, tools, cam, workpiece, say, piece);
  const table = tableOf(tools);
  if (cam.saw) cam.saw.plans = (cam.saw.plans || 0) + 1;
  say(0.02, 'Looking for its holes and pockets');
  const k = res.units === 'mm' ? 1 / 25.4 : 1;
  const { rows, zero } = setupFrame(setup, res.bounds);
  const up = (p) => (rows[2][0] * p[0] + rows[2][1] * p[1] + rows[2][2] * p[2] - zero[2]) * k;
  // (those of a plate stand on its rim, far from any part: part_copies.js)
  const held = cam.plate ? [] : cam.held || clampsAt(res, setup), mmSaid = res.units === 'mm', guard = held.map((c) => ({ ...boxOf(c), name: `the ${c.bolt ? 'screw' : 'clamp'} at ${placeOf(c, mmSaid)}` }));
  const clamps = Math.max(-Infinity, cam.plate ? cam.tall ?? -Infinity : -Infinity, ...held.map((c) => c.z + c.h));
  const stock = stockFor(bounds, workpiece), late = [];
  const now = stockNow(res, setup, stock, bounds, late);
  // a side that is neither the first nor the opposite one: what those before it have cut is no work here
  const work = mainSetups(res.setups).includes(setup) ? null : withoutSlots(res, setup, workFor(res, res.setups.slice(0, res.setups.indexOf(setup)), setup, Array.isArray(piece) ? piece : null), piece);
  const real = realPiece(res, setup, work ? null : piece, bounds, now);
  // a hole right through that the first side has not made is made here
  const missed = (s, h) => !!real && s === res.setups[0] && h.end === 'open' && h.gap === Infinity && real.hole(h.x, h.y, h.levels[h.levels.length - 1].bottom);
  // (a plain hole right through, far down beside a wall as this side sees it, and near the top for the opposite one, whose turn comes: a short drill makes it from there)
  const back = setup === res.setups[0] && (cam.after || []).includes(otherFace(setup.face)), others = [];
  const saw = cam.saw || null, seen = (is) => { if (is && saw) saw.after = true; return is; };          // (did it matter that a side comes after this one?)
  const fromBack = (s, h) => {
    if (!back || s !== setup || h.end !== 'open' || h.gap !== Infinity || h.levels.length !== 1 || h.levels[0].type !== 'cyl' || h.levels[0].thread || h.levels[0].ream) return false;
    const l = h.levels[0], over = bounds.max[2] - l.top, under = l.bottom - bounds.min[2];
    return seen(over > under + 1 || (over > under + 0.25 && bounds.max[2] - l.bottom > 10 * l.r));
  };
  // so it is with the holes in a side wall, seen through one in the wall across from it: each is made from outside, when both sides have their turn. But two in line are one stroke, which keeps them in line, as far as a drill reaches
  const main = mainSetups(res.setups), across = (s) => { const f = otherFace(s.face), n = res.setups.indexOf(s); return !main.includes(s) && (res.setups.some((q, i) => i > n && q.face === f) || (s === setup && (cam.after || []).includes(f))); };
  const fromAcross = (s, h) => { if (h.levels[0].top > viewOf(res, s).topZ - 0.02 || !across(s)) return false; const v = viewOf(res, s), l = h.levels, low = l[l.length - 1]; return (s === setup && (cam.after || []).length ? seen : (is) => is)(v.topZ - l[0].top > low.bottom - v.bottom + 0.25 && (v.topZ - low.bottom > 24 * low.r || !inLine(s, h))); };
  const inLine = (s, h) => findHoles(res, s).holes.some((q) => q !== h && q.levels[0].top > h.levels[0].top + 0.02 && Math.hypot(q.x - h.x, q.y - h.y) < 0.002);
  const found = holesOfSetup(res, res.setups, setup, (s, h) => (missed(s, h) ? null : fromBack(s, h) || fromAcross(s, h) ? (s === setup && others.push(h), null) : realHole(viewOf(res, s), h)));
  found.missing = found.missing.map((t) => ({ ...t, side: sideOf(res.setups[0], t.face).toLowerCase() }));
  const ends = endingsOf(res, setup, piece, cam.after || [], [...found.holes, ...found.elsewhere, ...others], saw);
  const pockets = pocketsOf(res, setup, guard, real, work, ends).filter((p) => !isHole(p, [...found.holes, ...found.elsewhere, ...others]) && !(work && work.ends && work.ends(p)));
  // (nor is it one of this side's, when all of it is seen through a round hole of its own and lies behind the last metal that is this side's to cut: the wall across from it is made from outside)
  const mine = !main.includes(setup) && owns.get(setup), behind = (p) => { let n = 0; for (let c = 0; c < p.cells.length; c++) if (p.cells[c]) { if (!(mine[c] > p.z + 0.04)) return false; n += 1; } return n > 0; };
  if (mine) pockets.splice(0, pockets.length, ...pockets.filter((p) => !behind(p)));
  // the mouth of a T-slot has upright walls down to its floor, though the floor goes on under them: no ball is needed for its corners
  const mouths = undercutsOf(res, setup).filter((q) => q.side === 0);
  for (const p of pockets) p.mouth = p.corner === Infinity && mouths.some((q) => { const [x, y] = q.F.xy((q.from + q.to) / 2, (q.n0 + q.n1) / 2); return Math.abs(q.floor - p.z) < 0.003 && !!p.cells[p.cellAt(x, y)]; });
  // (how high the metal over each still is: only where it is known how the programs before this one really left it)
  if (work) for (const p of pockets) { p.over = work.metal ? -Infinity : undefined; if (work.metal) for (let c = 0; c < p.cells.length; c++) if (p.cells[c] && work.metal[c] > p.over) p.over = work.metal[c]; }
  // (between two walls it goes down quickly only where it is known that nothing is there)
  const maps = work && Array.isArray(piece) ? piece.map((m) => ({ ...m, setup: res.setups.find((s) => s.name === m.setup) })).filter((m) => m.setup) : null;
  if (maps) for (const p of pockets) if (p.parent && p.parent.next !== undefined && p.parent.next > p.z && p.starts === undefined) p.starts = airIn(res, work.v, setup, maps, p.cells, p.parent.next, p.parent.z) ? p.parent.next + 0.01 : null;
  say(0.16, 'Looking for its edges and its outline');
  const grip = (res.holding || []).filter((h) => h.kind === 'vise' && h.setup === setup.name);
  const jaws = grip.length ? { top: now.min[2] + Math.max(...grip.map((h) => h.grip)) * k, x: grip.some((h) => h.jaws === 'X'), y: grip.some((h) => h.jaws === 'Y') } : null;
  const ground = { view: viewOf(res, setup), stock: now, jaws, guard: held.map((c) => ({ ...boxOf(c.bolt ? { ...c, w: c.bolt, d: c.bolt } : c), top: c.z + c.h })), clamps, holders: cam.machine.holders };
  const bars = barsOf(setup, JSON.stringify([now, jaws, ground.guard, clamps, res.broken, cam.out, cam.material, cam.machine, cam.spindle, cam.maxRpm, cam.spot, cam.fast, cam.finish, cam.tabs, cam.threads, cam.partial, ...(cam.fits ? [cam.fits] : []), ...(cam.cutFree === undefined ? [] : [cam.cutFree]), cam.half || 0, cam.plate ? cam.plate.cutter : 0, cam.over, wordsOf(table)]));
  const marks = engravedHere(res, setup) ? engravingsOf(res, setup, { zero }, k) : [];
  const opts = { ...cam, faced: !!(cam.half && cam.half.faced), ends, bars, say, quick: cam.out === 'ngc', stock: now, high: stock.max[2], later: setup !== res.setups[0], chamfers: chamfersOf(res, setup, !!real), both: (cam.after || []).includes(otherFace(setup.face)), curves: curvesOf(res, setup), bottom: bounds.min[2], top: bounds.max[2], clamps, pockets, jaws, mm: res.units === 'mm', broken: (res.broken || 0) * k, guard, undercuts: (o) => [...undercutCuts(res, setup, o), ...boreGrooveCuts(res, setup, o)], vees: (o) => veeCuts(res, setup, o),
    ...outsideOf(res, setup, k, setup === res.setups[0] ? bounds.min[2] - stock.min[2] : stock.max[2] - bounds.max[2], cam.round ? bounds.max[2] - bounds.min[2] : real ? real.held : 0), stands: real && real.stands, below: real && real.below, gone: ends ? (x, y, z) => ends.under(x, y, z) || !!(work && work.gone(x, y, z)) : work && work.gone, metal: work && work.metal && ((x, y, r) => metalOver(work.v, work.metal, x, y, r)), empty: maps && maps.length ? emptyUnder(res, work.v, setup, maps) : null };
  opts.across = [0, 1].map((a) => bounds.max[a] - bounds.min[a]);
  opts.free = cam.cutFree === undefined || cam.half || cam.plate ? null : freeFor(cam.cutFree, { outline: opts.outline, held, vise: grip.length > 0, one: !mainSetups(res.setups)[1] && setup === res.setups[0] && !piece, high: bounds.max[2] - bounds.min[2], open: (cam.vise || {}).open });
  const plan = roundClamps((q) => planHoles({ ...found, holes: q.holes }, table, { ...opts, marks: q.marks, over: q.over, lost: q.lost, blocked: q.blocked }), { holes: found.holes, marks, over: cam.over, guard, stock: now, box: opts.outline ? opts.outline.box : null, where: (h) => placeOf(h, mmSaid), half: cam.half || false });
  plan.warnings.push(...late);
  plan.errors.push(...engravedNowhere(res));
  planDone(plan);
  say(0.92, 'Checking what is left');
  const round = outsideOf(res, setup, k, 0).outline;
  // (only when a side comes after this one, which has that metal to cut; the look at the whole piece finds it when none did)
  const into = (cam.after || []).length ? found.holes.filter((h) => h.end === 'open' && h.gap < Infinity).map((h) => { const l = h.levels[h.levels.length - 1]; return { x: h.x, y: h.y, r: l.r ?? l.r2, z: l.bottom }; }) : [];
  if (into.length && saw) saw.after = true;
  const look = (plan, guard) => { const left = plan.errors.length ? [] : leftOf(res, setup, plan, { corner: round ? round.corner : Infinity, top: now.max[2], bottom: bounds.min[2], holes: setup === res.setups[0] && !others.length, under: real && real.under, work, ends, into, own: owns.get(setup) || null, rim: () => rimOf(res, setup), drop: curvesOf(res, setup).drop }); return guard.length ? beside({ ...plan, left }, guard) : left; };
  // (of two halves only the whole is looked at: part_moved.js)
  if (!cam.lazy) plan.left = cam.half ? [] : look(plan, guard);
  const out = { ...plan, ...(cam.tight ? { outline: opts.outline } : {}), ...(cam.half ? { look, guard } : {}), ground, held, ends, others: others.length, holes: found.holes, stock, now, under: bounds.min[2], below: Math.max(0, bounds.min[2] - plan.floor) };
  // (only for whoever asks, and before the next one is planned: part_fewer.js)
  if (cam.lazy) { let left = null; Object.defineProperty(out, 'left', { get: () => (left ||= look(plan, guard)), set: (v) => { left = v; }, enumerable: true, configurable: true }); }
  return out;
}

export function writeProgram(plan, res, setup, cam) {
  const origin = plan.many && plan.many.zero ? plan.many.zero : Array.isArray(setup.origin) ? 'X0 Y0 Z0 at the model\'s ' + setup.origin.join(', ') : ORIGIN[setup.origin];
  const info = { name: cam.name, setup: setup.name + ', ' + setup.face + ' up', origin, mm: res.units === 'mm', coolant: cam.coolant && !MATERIALS[cam.material].dry && cam.machine.coolant !== 'none' ? (cam.machine.coolant === 'mist' ? 'M7' : 'M8') : '', spindle: cam.spindle, raw: setup === res.setups[0] && !plan.many ? { corner: setup.origin === 'corner' } : null };
  return cam.out === 'dp' ? writeDp(plan, info) : writeGcode(plan, info);
}

/** the section's HTML; mm: show the script's units */
export function programHtml(plan, cam, mm, busy, sure) {
  const k = mm ? 25.4 : 1;
  const len = (v) => (v * k).toFixed(mm ? 2 : 3);
  const label = (t) => `T${t.tool} ${mm ? (t.diameter * 25.4).toFixed(2) : dia(t.diameter)} ${t.comment.replace(/\[[^\]]*\]/g, '').split(/[,(]/)[0].trim()}`;
  let h = '<div class="part-h">PROGRAM</div>';
  if (!plan.cuts.length && !plan.errors.length) return h + '<div class="part-line dim">Nothing to cut from this side</div>' + plan.warnings.map((w) => `<div class="ed-msg note">${esc(w)}</div>`).join('');
  h += `<div class="seg cam-out"><button data-cam="out:ngc" class="${cam.out === 'ngc' ? 'on' : ''}" title="Moves of its own: spirals, short travel, constant edge feed">G-CODE</button>`
    + `<button data-cam="out:dp" class="${cam.out === 'dp' ? 'on' : ''}" title="The control's own events, to read and edit on PROG 1 and PROG 2">CONVERSATIONAL</button></div>`;
  h += '<div class="cam-opts"><select data-camf="material" aria-label="Material">' + Object.entries(MATERIALS).map(([id, m]) => `<option value="${id}"${id === cam.material ? ' selected' : ''}>${m.name}</option>`).join('') + '</select>'
    + `<label>MAX RPM <input data-camf="maxRpm" inputmode="numeric" value="${cam.maxRpm}"></label>`
    + `<button data-cam="spot" class="${cam.spot ? 'on' : ''}" title="Spot every hole first, when the tool table has a spot drill">SPOT</button>`
    + `<button data-cam="coolant" class="${cam.coolant ? 'on' : ''}" title="M8 while cutting">COOLANT</button>`
    + `<button data-cam="fast" class="${cam.fast ? 'on' : ''}" title="Clear with deep, light and quick cuts where that takes less time. The end mill's edges must be as long as the cut is deep${cam.out === 'dp' ? '. A plain upright pocket stays the control\'s own event' : ''}">FAST</button>`
    + (plan.tabbed ? `<button data-cam="tabs" class="${cam.tabs ? 'on' : ''}" title="Leave small bridges that hold the part in its stock">TABS</button>` : '') + '</div>';
  for (const c of plan.cuts) {
    const id = esc(c.key);
    const z = Math.min(...c.at.map((p) => p.z));
    h += `<div class="cam-cut${c.skip ? ' skip' : c.error ? ' bad' : ''}"><div class="cam-top"><b>${c.at.length}× ${esc(c.title)}</b><span class="dim">to Z${len(z)}</span>`
      + (c.must || c.kind === 'spot' ? '' : `<button data-camskip="${id}" title="${c.skip ? 'Make these again' : 'Leave these out of the program'}">${c.skip ? 'SKIPPED' : 'SKIP'}</button>`) + '</div>';
    if (!c.skip) {
      h += `<div class="cam-set"><select data-camtool="${id}" aria-label="Tool for ${id}">` + (c.tool ? '' : '<option value="">NO TOOL</option>')
        + c.choices.map((t) => `<option value="${t.tool}"${c.tool && t.tool === c.tool.tool ? ' selected' : ''}>${esc(label(t))}</option>`).join('') + '</select>';
      if (c.tool) {
        h += `<label>S <input data-camrpm="${id}" inputmode="numeric" value="${c.rpm}"></label>`
          + `<label title="${mm ? 'mm' : 'inches'} a minute${c.kind === 'tap' ? ': the pitch times the speed' : ''}">F <input data-camfeed="${id}" inputmode="decimal" value="${+(c.feed * k).toFixed(mm ? 0 : 2)}"${c.kind === 'tap' ? ' readonly' : ''}></label>`;
      }
      h += '</div>' + (c.error ? `<div class="cam-err">${esc(c.error)}</div>` : '') + c.notes.map((t) => `<div class="part-line dim">${esc(t)}</div>`).join('');
    }
    h += '</div>';
  }
  if (plan.ground && !plan.errors.length && plan.cuts.some((c) => !c.skip)) { plan.sticks ||= sticksOf(plan.cuts, plan.ground, mm); h += `<div class="part-line">Must stick out of the holder at least, ${mm ? 'mm' : 'in'}: ${plan.sticks.map((t) => `T${t.tool} ${stickOut(t.out, mm)}`).join(', ')}</div>`; }
  for (const t of new Set(plan.handTaps.map((q) => q.name))) h += `<div class="part-line">${plan.handTaps.filter((q) => q.name === t).length}× ${esc(t)} left to tap by hand</div>`;
  const own = new Set(plan.cuts.filter((c) => c.error).map((c) => `${c.title}: ${c.error}`));
  for (const e of plan.errors) if (!own.has(e)) h += `<div class="cam-err">${esc(e)}</div>`;
  for (const w of plan.warnings) h += `<div class="ed-msg note">${esc(w)}</div>`;
  for (const q of plan.left || []) if (!q.small) h += `<div class="cam-err">${esc(q.text)}</div>`;
  if (plan.below > 0.0005) h += `<div class="ed-msg note">Tools go ${len(plan.below)} below the part: keep parallels, the vise and the table clear of the cuts</div>`;
  h += `<div class="part-line dim">${plan.stock.own ? 'Stock: the part\'s own size. A bigger block goes in WORKPIECE.' : 'Stock: the saved WORKPIECE.'} The speeds are starting values for HSS tools: check them.</div>`;
  if (cam.out === 'dp' && consoleOnly(plan)) h += '<div class="ed-msg note">Thread milling uses an extended cycle that only this console has, not the original control</div>';
  const n = plan.cuts.filter((c) => !c.skip).length;
  h += `<div class="cam-make"><input data-camf="name" aria-label="Program name" value="${esc(cam.name)}" spellcheck="false"><span class="dim">.${cam.out}</span>`
    + `<button id="cam-make" class="apply"${plan.errors.length || !n || busy ? ' disabled' : ''} title="${esc(busy || (plan.errors.length ? 'First clear what is red above' : 'Write the program, put it in the catalog and load it'))}">${sure ? 'OVERWRITE?' : 'MAKE PROGRAM'}</button></div>`;
  return h;
}
