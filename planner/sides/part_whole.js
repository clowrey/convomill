// part_whole.js - one program for all of a part: which holdings it takes to cut it from every side that is needed, how it is held for each, what each has to cut
// when the ones before it are done, and all of them in one program text with a stop at every turn. No page and no GPU here (tested with node --test);
// it runs in the page, in its worker and in node.
//
// A holding is planned as a program for one side always was (makeProgram() in part_make.js; which sides there are and in what order: part_sides.js), each from the
// piece as the ones before leave it. New here: how it is held (part_hold.js), the text of all of them (part_whole_text.js), and the look at the
// whole piece after the last one.
//
//   makeWhole(part, o, say) -> what makeProgram() gives, for the whole: {ok, program, kind, errors, warnings, tools, clock, block, copies, ...}, and
//     holdings: [{n, side: 'Bottom', face, words: 'Bottom up', stand: how it gets there, how: {kind: 'vise' | 'clamps' | 'rim' | 'soft' | 'bolted' (bolt: planBolts()'s shape, bolted.js) | 'loose', words, jaws, grip, at, stop, fixed, lies, touch, clamps},
//       turn: {axis: 'X' | 'Y', words, rows, shift} from the holding before it, or null, zero: {wcs, from: the holding's zero it counts from, add, sure} against the stop, times: how often it is made one after the other, copies, block: with several at once, where they are in this holding's program and the plate,
//       before, after: how many of `cutBy` have been when it begins and when it ends, cuts: [keys], minutes, changes, tools, lines: [{from, to, stop, change, part}], left: what it says stays, ok, errors}]: what can't be made at all stands at their end, with ok: false
//       fixture: true: soft jaws are cut in this one (soft_jaws.js), for the holding right after it, whose face it has: shape: planJaws()'s, needs: what has to be got ready for it, in words
//     cutBy: [{holding, face, origin, lo, span, w, h, z}]: the heights each holding cuts down to, in its own program: the piece before holding n is the block less those of
//       the ones before it, the piece after it less its own as well
//     list: {cuts, holes, tools}: the cuts of all holdings, each with `holding` and a key that is its own in the whole program (keyIn())
//     ways: [{id, words, holdings, done, taken, why}]: the ways to hold it, for a choice
//     check: {done, words, left: [{text, at: in the first program, size, side}], cell}: what is still uncut after the last one, and why
//
// o: as makeProgram() has it, for the first holding (block, clamps and copies are the first one's). over: {key: ...} with the keys of `list`. And
//     vise: cleanVise() in part_hold.js; begin: the id of one of `ways`, how it is held (way is something else: how it is cut, part_ways.js); without: [faces] that are not to be cut; held: {face: {jaws, grip}}, chosen by hand; show: say() gets {first: {segments, block, tools, profiles}} besides, as soon as the first holding is planned; tall: the block's height was measured
import { makeProgram } from '../part_make.js';
import { Planned } from './planned_once.js';
import { boundsIn, freshPart, setupFrame, otherFace } from '../part_geom.js';
import { stockFor, stockIn, turnBetween } from '../part_program.js';
import { withoutGrooves } from '../grooves/part_bore_groove.js';
import { sidesNeeded, sideOf, standWords, afterFirst, neverWords, hiddenWords, neverWhole, plainBlock, asDrawn } from './part_sides.js';
import { cleanCopies, outOfPlate, tooLong, placesOf } from '../several-parts/part_copies.js';
import { SIDES } from '../read-files/step_design.js';
import { leftOfWhole, checked, ROUNDER } from './part_left.js';
import { cleanVise, pieceIn, inVise, touches, zeroFrom, liesOn, intoJaws, intoStop, roomFor, fitNotes, besideNote, bridgeNote, tallNote, barely, TIPS } from '../holding/part_hold.js';
import { sawnOut } from './part_piece.js';
import { neverOnTop, sharpWords, sharpUnder, UNDER_SHARP } from '../edges/sharp_edges.js';
import { pieceBox, thickOf } from '../holding/piece_size.js';
import { joinPrograms, ZEROS } from './part_whole_text.js';
import { planJaws, jawsPart, barsBox, barsHeld, jawsWords, jawsFace, goesIn, cornersOpen, intoBars, SETUP } from '../holding/soft_jaws.js';
import { plateFrom } from '../holding/block_words.js';
import { planBolts, boltClamps, intoBolts, relieved, boltWords } from '../holding/bolted.js';
import { inVise as holdersIn } from '../tools/part_holder.js';
import { heightsOfPiece } from '../touch-probe/find_piece.js';
import { viewOf } from '../pockets/part_pockets.js';
import { heightsAt } from '../holes/part_holes.js';
import { onSide } from '../part_tally.js';
import { standingOf } from '../speeds-and-feeds/part_load.js';

export { leftOfWhole, checked };

const NOTHING = 'There is nothing to cut from this side', RIM = 0.5625;          // RIM: so much bigger all round a block has to be that a 3/8 cutter leaves a rim of it (outline() in part_cam.js)
const HELD = 0.06;                 // a part with nothing to spare under it is held by no less than this from each side: of a plate of 5 mm the two ways round it still meet
const JAWS = 45;                   // minutes: what soft jaws may take to cut
const TURN = 10;                   // minutes: what one holding more may cost, for turning the part and all that can go wrong with it
/** a cut's key in the whole program: that of the first holding stays as it is, so that choices made for a program of one side go on */
export const keyIn = (first, face, key) => (face === first ? key : `${face} ${key}`);
/** the choices for the cuts of one holding, out of those for the whole */
export function overOf(first, face, over = {}) {
  const other = /^J?[+-][XYZ] /, out = {};
  for (const [k, v] of Object.entries(over || {})) if (face === first ? !other.test(k) : k.startsWith(`${face} `)) out[face === first ? k : k.slice(face.length + 1)] = v;
  return out;
}
const setupFor = (part, first, face) => part.setups.find((s) => s.face === face) || { name: ownName(sideOf(first, face).toLowerCase(), [first, ...part.setups]), face, origin: 'corner' };
/** a setup is found by its name: one that the part's own Python has given to another side is not used again */
const ownName = (name, setups) => (setups.some((s) => s.name === name) ? ownName(`${name} up`, setups) : name);
const sizeWords = (v, mm) => (mm ? `${+(v * 25.4).toFixed(1)} mm` : `${+v.toFixed(3)} in`);

// ------------------------------------------------------------------ the ways to hold it
/** The orders of sides worth a thought: the one that begins with the part's own first side, and those that need fewer holdings.
 *  -> [{id, faces: as far as is known before anything is planned, words, never}] */
export function waysOf(part, block, leave = [], edges = false) {
  const first = part.setups[0], given = part.setups.slice(1).map((s) => s.face), bounds = boundsIn(part, first);
  const slab = (face) => { const setup = face === first.face ? first : { name: 'x', face, origin: 'corner' }, own = boundsIn(part, setup), b = stockIn(part, first, setup, block); return own.min[2] - b.min[2] > 0.002; };
  const of = (face, given) => { const r = sidesNeeded(part, [face], { given, over: edges || slab(face) }); return { faces: [face, ...r.sides.map((s) => s.face)].filter((f) => !leave.includes(f)), never: r.never }; };
  const own = of(first.face, given), out = [{ id: 'own', ...own }], count = (w) => w.faces.length + (w.never.length ? 10 : 0);
  // (a side that comes first has to lie on the opposite one, and stand no higher than it is wide)
  const size = [0, 1, 2].map((a) => bounds.max[a] - bounds.min[a]);
  if (own.faces.length > 1 && !leave.length && !given.length) for (const [face] of SIDES) {
    if (face === first.face) continue;
    const w = of(face, []), turned = stockIn(part, first, { name: 'x', face, origin: 'corner' }, { min: [0, 0, 0], max: size }), [x, y, z] = [0, 1, 2].map((a) => turned.max[a] - turned.min[a]);
    if (count(w) < count(own) && z < 1.5 * Math.min(x, y)) out.push({ id: `from ${face}`, ...w });
  }
  return out.sort((a, b) => count(a) - count(b) || (b.id === 'own') - (a.id === 'own'));
}
const WEAK = 0.45;                // how hard the cuts are of a piece that little is held of, against the usual
const turns = (n) => (n < 2 ? 'held once' : n === 2 ? 'turned once' : `turned ${n - 1} times`);

// ------------------------------------------------------------------ one holding
/** how the piece is held for a setup: {kind, words, ...inVise()'s}; the first one may be held by clamps, or by the rim of a plate */
function heldFor(part, setup, piece, { o, vise, n, prefer, bounds, clamps, mm, deep = 1, not = '', tall = 0, past = false, skim = false }) {
  const asked = (o.held || {})[setup.face], own = (part.holding || []).find((h) => h.kind === 'vise' && h.setup === setup.name), slab = n ? 0 : Math.max(0, bounds.min[2] - piece.min[2]);
  if (clamps) return { kind: 'clamps', words: 'Clamped down on the table' };
  if (o.inPlate) return { kind: 'rim', words: n ? 'The plate as a whole, clamped at its rim. The tabs hold the parts in it' : 'The plate, held at its rim', lies: liesOn(piece) };
  const rim = [0, 1].every((a) => bounds.min[a] - piece.min[a] > RIM && piece.max[a] - bounds.max[a] > RIM), k = part.units === 'mm' ? 1 / 25.4 : 1;
  // (a slab under the part keeps it from being cut free there, and the frame would come loose when the other side takes that off: then it is held by the slab, and all round the part goes)
  // (a vise() in the part's own Python is meant for a block of about its size: round one that is so much bigger its jaws hold what is cut off)
  if (!n && rim && !asked && !o.noRim && !(slab > 0.05)) return { kind: 'rim', words: 'Held at the rim of its block, outside of what is cut', lies: liesOn(piece) };
  let got = inVise(part, setup, piece, { vise, slab: skim ? 0 : slab, prefer: (asked || own || {}).jaws || prefer, deep, not, tall, past, ...(o.bolt ? { share: 0.46 } : {}) });
  if (tall && (!got.jaws || asked || own)) return { kind: '' };
  if ((asked || own) && got.jaws === ((asked || own).jaws || got.jaws)) got = { ...got, ...(asked && asked.grip ? { grip: asked.grip } : own ? { grip: own.grip * k } : {}) };
  // (jaws with its own shape stand in the same vise: they don't make it open further)
  if (!got.jaws && got.wide) return { kind: 'loose', big: true, guard: n > 0 || !!o.bolt, why: got.why, lies: got.lies, words: `Clamped on the table, or in a bigger vise: yours can't hold it, ${got.why}` };
  if (!got.jaws) return { kind: n ? 'soft' : 'loose', why: got.why, lies: got.lies, ...(o.bolt && !n ? { guard: true } : {}), words: n ? `In soft jaws with its own shape: an ordinary vise can't hold it, ${got.why}` : `Clamped down or in soft jaws: an ordinary vise can't hold it, ${got.why}` };
  const over = piece.max[2] - got.lies.z - got.grip;
  return { kind: 'vise', ...got, over, parallels: vise.high - got.grip, words: `In the vise, ${sizeWords(got.grip, mm)} deep in the jaws, on parallels ${sizeWords(vise.high - got.grip, mm)} high`, ...(got.lies.holds && got.lies.share > 0.08 ? {} : { tips: true }) };
}

/** The moves of a plan as the 3D view draws them, for a look at a holding before the program is written: {type, start, end, tool, line}, inches. cuts: makeProgram()'s `paths` */
export function movesOfPlan(cuts) {
  const out = [], put = (type, start, end, tool, line) => out.push({ index: out.length, type, start, end, tool, line, feed_ipm: 20 });
  cuts.forEach((c, n) => {
    if (c.skip || !c.tool) return;
    for (const p of c.at) {
      if (!p.path) { put('rapid', [p.x, p.y, 1], [p.x, p.y, 0.1], c.tool.tool, n + 1); put('feed', [p.x, p.y, Math.max(0.1, p.from || 0)], [p.x, p.y, p.z], c.tool.tool, n + 1); continue; }
      let at = p.start && p.start.x != null ? [p.start.x, p.start.y, p.start.z] : null;
      for (const m of p.path) {
        const to = [m.x ?? (at || [p.x])[0], m.y ?? (at || [0, p.y])[1], m.z ?? (at || [0, 0, 0.1])[2]];
        if (at && m.g > 1) {
          const r = Math.hypot(at[0] - m.cx, at[1] - m.cy), w = Math.atan2(at[1] - m.cy, at[0] - m.cx), all = Math.atan2(to[1] - m.cy, to[0] - m.cx) - w, sweep = m.g === 3 ? (all <= 1e-9 ? all + 2 * Math.PI : all) : (all >= -1e-9 ? all - 2 * Math.PI : all), k = Math.max(2, Math.ceil(Math.abs(sweep) / 0.3)), z0 = at[2];
          for (let i = 1; i <= k; i++) { const t = w + sweep * i / k, q = i === k ? to : [m.cx + r * Math.cos(t), m.cy + r * Math.sin(t), z0 + (to[2] - z0) * i / k]; put('feed', at, q, c.tool.tool, n + 1); at = q; }
        } else if (at) put(m.g ? 'feed' : 'rapid', at, to, c.tool.tool, n + 1);
        at = to;
      }
    }
  });
  return out;
}
/** the tool that is in the spindle after these holdings, 0: none */
const lastOf = (holdings) => { const made = holdings.filter((h) => h.made.ok), cuts = made.length ? made[made.length - 1].made.cuts.filter((c) => c.tool) : []; return cuts.length ? cuts[cuts.length - 1].tool : 0; };
/** how many tool changes they take one after the other: what is still in after a turn is none */
const changesIn = (holdings) => holdings.reduce((n, h, i) => { const first = (h.made.cuts || []).find((c) => c.tool); return n + (h.made.clock ? h.made.clock.changes - (first && first.tool === lastOf(holdings.slice(0, i)) ? 1 : 0) : 0); }, 0);
/** which cuts could not be made because of the jaws */
const jawed = (made) => made.warnings.concat(made.errors).filter((w) => /vise jaw|jaws stand/.test(w)).length;

/** all of the holdings of one way, one after the other. -> {holdings, maps, all: the part with its setups, block, is, never} */
function planWay(part, way, o, say) {
  const own = part.setups[0], mm = part.units === 'mm', vise = cleanVise(o.vise), copies = cleanCopies(o.copies), k = mm ? 25.4 : 1;
  const first = way.faces[0] === own.face || !way.faces.length || way.id === 'own' ? own : setupFor(part, own, way.from || way.id.slice(5));
  const block0 = stockFor(boundsIn(part, own), o.block || null), given = first === own ? part.setups.slice(1) : part.setups;
  let block = first === own ? block0 : { ...stockIn(part, own, first, block0), own: block0.own }, bounds = boundsIn(part, first);
  const all = { ...part, everySide: true, setups: [first], holding: [...(part.holding || [])] }, plate = !!copies && copies.way === 'plate', leave = o.without || [];
  const maps = [], now = [], holdings = [], bare = new Map(), used = new Set(), numbered = new Map();
  let later = way.faces.filter((f) => f !== first.face && !leave.includes(f));               // the sides that come after the one that is planned: what is behind a wall may be theirs (part_ends.js)
  let free = o.free ? [...o.free] : null, prefer = 'Y', told = 0, left = block, raised = false;          // left: the block as far as it is still round the part
  // (a tool that is in the shop's hands by now costs nothing to fetch, and one of the library has its number)
  const toolsNow = () => (o.tools || []).map((t) => (t.lib !== undefined && numbered.has(t.lib) ? { ...t, lib: undefined, tool: numbered.get(t.lib), level: 'here' } : used.has(t.tool) && t.level && t.level !== 'here' ? { ...t, level: 'here' } : t));
  const one = (setup, more, how, say) => {
    const sits = (how.shape ? how.shape.deep : o.bolt ? Math.min(0.125, 0.4 * (bounds.max[2] - bounds.min[2])) : 0.125) * k, grip = how.kind === 'vise' ? [{ kind: 'vise', setup: setup.name, jaws: how.jaws, grip: how.grip * k }] : how.kind === 'soft' || how.guard ? ['X', 'Y'].map((jaws) => ({ kind: 'vise', setup: setup.name, jaws, grip: sits })) : [];
    const at = { ...all, holding: [...all.holding.filter((h) => !(h.kind === 'vise' && h.setup === setup.name)), ...grip] };
    const { shelf, ...o1 } = o, after = o.alone ? [] : later.slice();
    return { at, made: shelf.make(at, after, { ...o1, ...(way.faces.length > 1 && how.kind !== 'clamps' ? { cutFree: false } : {}), ...more, ...(after.length ? { after } : {}), tools: more.not && more.not.length ? toolsNow().filter((t) => !more.not.includes(t.tool)) : toolsNow(), ...(free ? { free } : {}), setup: setup.name, over: overOf(first.face, setup.face, o.over), heights: true, clock: true, paths: true, last: how.shape ? 0 : lastOf(holdings), ...(o.measure || o.sized ? { measure: false, sized: null } : {}), partial: o.partial || more.partial || Object.values(overOf(first.face, setup.face, o.over)).some((q) => q && q.skip) }, ['alone', 'low'], say) };
  };
  const len = (v) => sizeWords(v, mm);
  /** soft jaws for a piece that an ordinary vise can't hold: what they are like, in how.shape; `no`: why there are none in the program */
  const softly = (how, setup, piece) => {
    if (how.kind !== 'soft') return how;
    if (leave.includes(jawsFace(setup.face))) return { ...how, words: 'In the soft jaws you have for it' };
    const round = holdings.flatMap((h) => h.made.cuts).filter((c) => /^outline/.test(c.key || '') && c.tool).map((c) => ((o.tools || []).find((t) => t.tool === c.tool) || {}).diameter / 2).filter((r) => r > 0);
    // (how far down the side across from it has cut round it: jaws deeper than that keep this side's way round from meeting it. 0.03: how far over them that ends)
    const across = holdings.filter((h) => !h.fixture && h.made.ok && h.face === otherFace(setup.face)).flatMap((h) => h.made.cuts.filter((c) => /^(outline|trim|edge)/.test(c.key || '') && c.tool).map((c) => h.bounds.max[2] - c.z)), reach = across.length && Math.max(...across) < bounds.max[2] - bounds.min[2] - 0.002 ? Math.max(...across) - 0.04 : Infinity;
    const wish = { vise, prefer, mm, len, reach, R: Math.min(0.5, Math.max(0.2, ...(round.length ? round : [0.375]))) }, { shape, why } = planJaws(all, setup, piece, wish);
    return shape ? { ...how, shape, wish } : { ...how, no: why };
  };
  /** the holding that cuts them, planned once it is known what comes after it; false: they can't be cut here, and why is in how.no */
  const cutJaws = (how, setup, piece, made, more) => {
    const no = (why) => { delete how.shape; delete how.wish; how.no = why; return false; };
    let shape = how.shape, held, says, box, cut;
    // (corners that no cutter here gets into are drilled out wider)
    for (const relief of [1, 1.6]) {
      if (relief > 1) { const p = planJaws(all, setup, piece, { ...how.wish, relief }); if (!p.shape) return no(p.why); shape = p.shape; }
      [held, says, box] = [barsHeld(shape, vise), jawsWords(shape, len), barsBox(shape)];
      // (they are only to hold it: cutters that get into the round holes behind its corners are thin enough, and hours go into thinner ones. Those come when it is not to be done without)
      const tools = toolsNow(), stout = tools.filter((t) => t.diameter >= 1.2 * shape.r || !/end mill|\[BALL\]|\[BULL/i.test(t.comment || '')), open = () => cut.ok && cornersOpen(shape, cut.paths);
      for (const some of stout.length < tools.length ? [stout, tools] : [tools]) {
        cut = o.shelf.jaws(jawsPart(shape, part.units), { ...o, block: box, material: 'aluminum', setup: SETUP, clamps: null, was: null, piece: null, copies: more.copies || null, tools: some, ...(free ? { free } : {}), over: overOf(first.face, jawsFace(setup.face), o.over), heights: true, clock: true, paths: true, last: lastOf(holdings), partial: false }, ['shelf', 'alone', 'low', 'show', 'plain']);          // (plain: that is about curved faces, and they have none)
        if (open()) break;
      }
      if (!cut.ok) return no(`they can't be cut here: ${cut.errors[0]}`);
      // (hours with a thin cutter in their corners: these jaws are only to hold it once. Drilled out wider there it goes sooner, or somebody makes them in another way)
      if (cut.clock && cut.clock.minutes > JAWS) { if (relief > 1) return no(`they would take ${Math.round(cut.clock.minutes)} minutes to cut`); continue; }
      if (open()) break;
      if (relief > 1) return no('no cutter here gets into the corners');
    }
    delete how.wish;
    if (intoJaws(cut.paths, held)) return no('a cutter would run into the vise');
    if (goesIn(shape, cut.heights, piece) > 0.004) return no('the piece would not go all the way down in them');
    // (what stays in the round holes behind the corners is in nobody's way)
    if (shape.corners.length) cut.warnings = cut.warnings.filter((w) => !/stays uncut|leaves its radius/.test(w));
    const into = made.heights ? intoBars(shape, made.heights) : { wall: 0, floor: 0 }, notes = [];
    if (into.wall > 0.004) notes.push(`A cutter passes ${len(into.wall)} deep over the top of the soft jaws: that does no harm to the part`);
    if (into.floor > 0.004) notes.push(`Its drills go ${len(into.floor)} into the floor of the soft jaws: that is meant`);
    if (notes.length) how.notes = notes;
    delete cut.paths;
    delete cut.heights;
    for (const t of cut.take || []) { numbered.set(t.lib, t.tool); if (free) free = free.filter((q) => q !== t.tool); }
    for (const t of cut.tools || []) used.add(t);
    how.words = `In the soft jaws just cut, ${len(shape.deep)} deep: an ordinary vise can't hold it, ${how.why}`;
    how.cut = shape.deep;
    delete how.shape;
    holdings.push({ fixture: true, shape, needs: says.needs, says, setup: { name: SETUP, face: setup.face, origin: setup.origin }, of: setup, face: setup.face, side: sideOf(own, setup.face), made: cut, how: { ...held, words: says.held }, piece: { ...box, solid: () => true }, times: 1, bounds: box, opposite: false, before: maps.length, after: maps.length });
    return true;
  };
  /** bolted down on a plate of its own: the first of the ways to do that with which all of it is cut, else the one that leaves the least; null: none, and why is said in `noBolt` */
  const bolted = (setup, piece, more, say) => {
    // (the edge of the raw block that Y zero was touched off from is known to a hair, the one across from it only as well as the block was sawn)
    const h1 = holdings.find((h) => !h.fixture), on = h1 && h1.how.touch ? h1.how.touch.at[1] : h1 ? h1.piece.max[1] : 0, { rows, shift } = turnBetween(all, first, setup), there = rows[1][1] * on + shift[1], side = there < (piece.min[1] + piece.max[1]) / 2 ? 'front' : 'back';
    const sets = planBolts(all, setup, piece, { mm, side, open: vise.open, slots: vise.slots });
    let best = null, last = null, why = sets.why || '';
    for (const s of sets) for (const round of [0, 1, 2]) {
      // (all of the way round it once more, right through: where the first side did not get into a narrow gap between two teeth, this one has to go deeper than that has left. Then with thinner cutters than those that have hardly room there, or beside the screw)
      if (round && !(last && last.s === s && last.stays && !last.blocked)) continue;
      const wide = (n) => ((o.tools || []).find((t) => t.tool === n) || { diameter: 0 }).diameter, by = (key) => (round < 2 ? [] : last.made.cuts.filter((c) => c.tool && key.test(c.key || '')).map((c) => c.tool)), ball = Math.max(0, ...by(/^ball\b/).map(wide));
      const not = [...by(/^edge$/), ...(ball ? (o.tools || []).filter((t) => /\[BALL\]/i.test(t.comment || '') && t.diameter > 0.55 * ball).map((t) => t.tool) : [])];
      const how = { kind: 'bolted', bolt: s, lies: { z: s.pad.z, share: 1, holds: true } }, { at, made } = one(setup, { ...more, bolts: boltClamps(s), ...(round ? { round: true, not } : {}) }, how, say);
      if (!made.ok) { if (made.errors[0] === NOTHING) return { how, at, made }; why ||= made.errors[0]; continue; }
      how.bolt = relieved(made.paths, s);
      const hit = intoBolts(made.paths, how.bolt);
      if (hit.deep) { why ||= `a cutter would run into the ${hit.what}`; continue; }
      const stays = (made.stays || 0) + made.warnings.filter((w) => /^Not made|is not (?:cut|faced)|stands in it|the screw at .* is over it/.test(w)).length;
      last = { s, stays, made, blocked: made.warnings.some((w) => /stands in it/.test(w)) };
      if (!best || stays < best.stays) best = { how, at, made, stays };
      if (!stays) break;
    }
    if (!best) { noBolt = why; return null; }
    const says = boltWords(best.how.bolt, len);
    if (best.how.bolt.edge && h1) h1.how.notes = [...(h1.how.notes || []), `Touch Y off at its ${h1.how.touch ? (on < (h1.piece.min[1] + h1.piece.max[1]) / 2 ? 'front' : 'back') : 'back'} edge: that edge tells later how it is turned on its plate`];
    Object.assign(best.how, { words: says.held, needs: says.needs, does: says.doIt, zero: says.zero, clamps: boltClamps(best.how.bolt).map((c) => ({ ...c, w: c.bolt, d: c.bolt })) });
    return best;
  };
  let noBolt = '';
  /** the smallest cutter that went round the part last from the opposite side, 0: none has */
  const finishedBy = (face) => { const all = holdings.filter((h) => !h.fixture && h.face === otherFace(face) && h.made.round < Infinity).map((h) => h.made.round); return all.length ? Math.min(...all) : 0; };
  /** plans a holding, and puts it on the list when it cuts something */
  const hold = (setup, more, { bounds, times = 1, deep = 1, opposite = false }, share) => {
    const n = maps.length ? 1 : 0, piece = pieceIn(all, first, left, now, setup), say1 = (s, words, more) => say(share[0] + (share[1] - share[0]) * s, words, more);
    // (what a cutter really finds in the block or in the piece: part_load.js)
    let seen = null;
    more = { ...more, standing: n ? Object.assign(() => (seen ||= standingOf(piece, heightsOfPiece)), { of: ['standing', left, setup, now] }) : null, finished: finishedBy(setup.face) };
    const ask = { deep, o: { ...o, inPlate: plate && times < 2 }, vise, n, prefer, bounds, clamps: !n && !!o.clamps, mm, skim: !n && skim };
    // worse: cuts that are left out because of the jaws, a cutter that would run into them, or a holder. Then less deep in them, then the other way round, then not in a vise like that
    const worse = (made, how) => (how.kind === 'vise' ? jawed(made) + holdersIn(made) + (made.paths && intoJaws(made.paths, how) ? 100 : 0) : 0);
    // how much the tools are too short for their holders, all told: what they meet first may be the part with little in the jaws, and the vise with more
    const short = (made) => ((made.list || {}).tools || []).reduce((n, t) => n + (t.short ? t.short.need - t.short.most : 0), 0);
    const unmade = (made) => (made.ok ? made.warnings.filter((w) => /^Not made/.test(w)).length : 1e3);
    let how, at, made, bad = 0, why = '', also = null;
    const onPlate = !!o.bolt && opposite;
    // (a piece that stands high sits as deep in the jaws as no cut comes near them. The way round the part always ends at the jaws in the first holding, and the other side cuts the rest: of a part that
    // is higher than it is wide that one gets more of it, up to half. That goes for the corners of a block of the part's own size, too: whether any are cut is seen by the first plan, and the other side has to have its turn anyway)
    let ends = !n && round && !spare;
    const share1 = Math.max(HELD, tall / 2 - 0.04), [wx, wy, wz] = piece.max.map((v, i) => v - piece.min[i]), isWay = (c) => ['outline', 'trim', 'edge'].includes(c.kind), way1 = (c) => ends && isWay(c), upTo = o.low || wz - 0.25 < 1.2 * Math.min(wx, wy) ? 0 : share1;
    for (let most = ends ? upTo : Infinity, k = 0; !onPlate && most > 0.26 && k < 3; k++) {
      const next = heldFor(all, setup, piece, { ...ask, tall: most });
      if (next.kind !== 'vise') break;
      const { at: at1, made: m } = one(setup, more, next, say1);
      if (!n && !spare && !ends && later.includes(otherFace(first.face)) && m.paths && m.paths.some(isWay)) { ends = true; most = upTo; k = -1; if (next.grip > most) continue; }
      const none = !m.ok && m.errors[0] === NOTHING, its = worse(m, next), room = m.paths ? roomFor(m.paths.filter((c) => !way1(c)), next, piece.max[2]) : 0;
      // (a holder that is too short may be that with less in the jaws as well: it is seen then)
      const good = m.ok && !room && !jawed(m) && its < 100;
      if (none || (good && !its && !unmade(m))) { [how, at, made, why] = [next, at1, m, '']; raised ||= ends; break; }
      if (good && !(also && also.its <= its && unmade(also.made) <= unmade(m))) also = { how: next, at: at1, made: m, its };
      why = 'cuts';
      most = Math.min(next.grip - 0.05, room || Infinity);
    }
    if (o.bolt && opposite) { const b = bolted(setup, piece, more, say1); if (b) ({ how, at, made } = b); }
    if (!how) {
      how = softly(heldFor(all, setup, piece, ask), setup, piece);
      ({ at, made } = one(setup, more, how, say1));
      bad = worse(made, how);
      // (what is not made with less in the jaws either is not their fault)
      if (also && (bad > also.its || (unmade(made) >= unmade(also.made) && (bad === also.its || short(made) > short(also.made) - 1e-6)))) { ({ how, at, made } = also); bad = Math.min(bad, also.its); raised ||= ends; }
    }
    // (with the block's rest under the part in the jaws all of the way round it is cut from here: where little is held of a high piece like that, or the cutter for the way round would have to
    // stick out too far for its holder, it sits deeper, and the other side cuts what is left of that, as it does out of a block with nothing to spare)
    if (!n && spare && round && !o.low && how.kind === 'vise' && made.ok && made.paths && bad < 100 && later.includes(otherFace(first.face)) && made.paths.some(isWay)
      && (wz - 0.25 >= 1.2 * Math.min(wx, wy) || ((made.list || {}).tools || []).some((t) => t.short && /^(outline|trim|edge)/.test(t.short.key)))) {
      const next = heldFor(all, setup, piece, { ...ask, tall: share1 + bounds.min[2] - piece.min[2], past: true });
      if (next.kind === 'vise' && next.grip > how.grip + 0.05) {
        const { at: at1, made: m } = one(setup, more, next, say1), its = worse(m, next);
        if (m.ok && !jawed(m) && its < 100 && its <= bad && unmade(m) <= unmade(made) && !roomFor(m.paths.filter((c) => !isWay(c)), next, piece.max[2])) { [how, at, made, bad, why] = [next, at1, m, its, '']; ends = raised = true; }
      }
    }
    for (const other of bad ? [{ deep: Math.min(deep, 0.125) }, { not: how.jaws }, { not: how.jaws, deep: Math.min(deep, 0.125) }] : []) {
      const next = heldFor(all, setup, piece, { ...ask, ...other });
      if (next.kind !== 'vise' || (next.jaws === how.jaws && Math.abs(next.grip - how.grip) < 1e-3)) continue;
      const again = one(setup, more, next, say1), its = worse(again.made, next);
      if (its < bad) { how = next; ({ at, made } = again); bad = its; }
      if (!bad) break;
    }
    if (also && how === also.how) why = '';
    if (bad >= 100) { how = { kind: n ? 'soft' : 'loose', why: 'a cutter would run into its jaws', lies: how.lies, words: `${n ? 'In soft jaws with its own shape' : 'Clamped down or in soft jaws'}: in an ordinary vise a cutter would run into its jaws` }; if (n) how = softly(how, setup, piece); ({ at, made } = one(setup, more, how, say1)); }
    // (somebody looks on: the first holding is shown as soon as it is planned)
    if (o.show && !n && !maps.length && made.ok && made.paths) say1(1, 'The first holding is planned', { first: { segments: movesOfPlan(made.paths), block: { min: (made.block || piece).min, max: (made.block || piece).max }, tools: Object.fromEntries(made.paths.filter((c) => c.tool).map((c) => [c.tool.tool, c.tool.diameter])), profiles: Object.fromEntries(made.paths.filter((c) => c.tool).map((c) => [c.tool.tool, { ...c.tool.profile, diameter: c.tool.diameter }])) } });
    all.holding = at.holding;
    if (how.kind === 'vise') {
      how.touch = touches(how, piece, vise); how.stop = vise.stop; how.fixed = vise.fixed; how.wide = vise.wide; how.high = vise.high; prefer = how.jaws;
      const { deep, low } = made.paths ? intoStop(made.paths, how) : { deep: 0 };
      if (deep) how.low = low;
      // (as big as it is by now, not as the raw block was)
      const real = made.copies || times > 1 ? piece : pieceBox(piece, bounds);
      how.thick = thickOf(how, piece);
      const notes = fitNotes(how, real, vise, (v) => sizeWords(v, mm), copies && copies.way === 'vises' && !copies.wcs ? [copies.nx > 1 ? copies.stepX : 0, copies.ny > 1 ? copies.stepY : 0] : undefined);
      const high = tallNote(how, piece, (v) => sizeWords(v, mm), ((o.held || {})[setup.face] || {}).grip || (part.holding || []).some((h) => h.kind === 'vise' && h.setup === setup.name) ? 'asked' : ends || (!n && spare) ? 'round' : why);
      if (high) {
        // (little of it is held: its cuts are lighter then, as a machinist would take them, wherever that leaves none of them out)
        let eased = false;
        for (let i = 0, not = []; i < 4 && made.ok && made.paths && !n; i++) {
          const light = one(setup, { ...more, not, machine: { ...(o.machine || {}), force: ((o.machine || {}).force || 1) * WEAK } }, how, say1);
          // (a cutter that is picked only now, and is too short for its holder: once more without it)
          const short1 = ((light.made.list || {}).tools || []).filter((t) => t.short && !(made.tools || []).includes(t.tool)).map((t) => t.tool);
          if (!light.made.ok || unmade(light.made) > unmade(made) || worse(light.made, how) > worse(made, how)) { if (!short1.length) break; not = [...not, ...short1]; continue; }
          // (a hole that would be hours in the making then is no help: what pushes a piece over is the way round it)
          if (light.made.clock && made.clock && light.made.clock.minutes > 1.6 * made.clock.minutes + 2) break;
          ({ at, made } = light);
          eased = true;
          break;
        }
        notes.push(eased ? high.replace('With this one take light cuts', 'With this one the cuts are light').replace(', and take light cuts', '. The cuts are light for that') : high);
      }
      const bridge = bridgeNote(how, piece);
      if (bridge) notes.push(bridge);
      if (o.bolt && !n && piece.max[2] - piece.min[2] < 0.3 && how.at[1] - how.at[0] > 10 * (piece.max[2] - piece.min[2])) notes.push('So thin a plate bends when it is squeezed: put parallels under its middle too, and close the vise only lightly');
      if (notes.length) how.notes = notes;
      const along = besideNote(how, vise, (v) => sizeWords(v, mm), real);
      if (along) how.along = along;
    }
    // (wider than the vise, on the table: where clamps may be)
    if (how.big && !n && made.paths) {
      const over = made.paths.filter((c) => !c.skip && !c.error && (isWay(c) || c.kind === 'face')).flatMap((c) => c.at.map((p) => p.z)), free = Math.min(...over) - piece.min[2];
      if (Number.isFinite(free) && over.length) how.notes = [...(how.notes || []), free > 0.1 ? `No clamp on top: the cutters go all over it and round it. Clamp it at its sides, no higher than ${len(Math.floor((free - 0.03) * 100) / 100)} above its underside` : 'No clamp on top: the cutters go all over it and round it. Clamp it at its sides, below where they end', ...(o.bolt && piece.max[2] - piece.min[2] < 0.3 ? ['It is thin: stuck down flat with double-sided tape it lies better than between clamps'] : [])];
    }
    if (how.shape && made.ok) cutJaws(how, setup, piece, made, more);
    if (how.no) how.words += `. They are not cut in this program: ${how.no}`;
    made.round = Math.min(...(made.paths || []).filter((c) => c.kind === 'edge' && c.tool && !c.error && !c.skip).map((c) => c.tool.diameter));
    delete made.paths;
    const none = !made.ok && made.errors[0] === NOTHING;
    if (made.heights && (made.ok || !n)) { maps.push({ ...made.heights, setup, under: !!made.list && made.list.cuts.some((c) => c.kind === 'under' && !c.skip) }); now.push(maps[maps.length - 1]); }
    for (const t of made.take || []) { numbered.set(t.lib, t.tool); if (free) free = free.filter((q) => q !== t.tool); }
    for (const t of made.tools || []) used.add(t);
    // (a side of which every cut is left out by hand is not held. Its cuts stay on the list, or nobody could have them cut again)
    for (const c of none && made.list ? made.list.cuts : []) if (c.skip && !c.error) { const { at: _at, ...row } = c, key = keyIn(first.face, setup.face, c.key); bare.set(key, { face: setup.face, row: { ...row, key, title: `${sideOf(own, setup.face)} UP: ${c.title}`.toUpperCase() } }); }
    if (!none) holdings.push({ setup, face: setup.face, side: sideOf(own, setup.face), made, how, piece, times, bounds, opposite, before: made.ok || !n ? maps.length - 1 : maps.length, after: maps.length });
    return { made, none };
  };
  const total = Math.max(1, way.faces.length);
  // (skim: too little to spare under a high part to stand on: then it sits as deep as if there were none)
  // round a part that has no metal to spare under it both grip a part of what the other one cuts: together they leave it all when there is a little more than both between them
  const tall = bounds.max[2] - bounds.min[2], under = bounds.min[2] - block.min[2], skim = under > 0.15 && under - 0.05 < 0.2 * (tall + under) && tall > 1.2 * Math.min(...[0, 1].map((a) => bounds.max[a] - bounds.min[a])) && !o.low && !plate && !o.clamps && !leave.includes(otherFace(first.face)), spare = under > 0.15 && !skim, round = [0, 1].some((a) => block.min[a] < bounds.min[a] - 0.002 || block.max[a] > bounds.max[a] + 0.002) || block0.own, half = o.bolt && !spare && tall < 0.15 ? 0.0508 : spare || !round ? 1 : Math.max(HELD, tall / 2 - 0.04);
  raised = skim;
  onSide(1, total);
  const { made: m1, none } = leave.includes(first.face) && first === own ? { made: null, none: true } : hold(first, { copies, ...(o.bolt ? { partial: true } : {}), block: first === own ? o.block : block0.own ? null : block, clamps: first === own ? o.clamps : null }, { bounds, deep: half }, [0, 1 / total]);
  if (m1 && !m1.ok && !none) return { first, all, holdings, maps, block, never: '', bare };
  told = 1;
  // one of the parts of a plate, sawn out of it
  if (plate && m1 && m1.copies) block = outOfPlate(m1.copies, m1.block, bounds, false);
  const mills = (o.tools || []).filter((t) => /end mill|\[BALL\]/i.test(t.comment || '')).map((t) => t.diameter), empty = () => ({ lo: [block.min[0], block.min[1], block.min[2] - 0.25], span: block.max.map((v, i) => v - block.min[i] + (i === 2 ? 0.25 : 0)), w: 2, h: 2, z: new Float32Array(4).fill(block.max[2]), bottom: block.min[2] });
  // Cut free but for its tabs, the part is sawn out of its block before it is turned: from then on there is no frame round it, neither for the jaws nor for a cutter (now: the maps as the next holdings find the piece)
  const free1 = m1 && m1.ok && !copies && maps.length && m1.cuts.some((c) => [...c.notes].some((t) => /tabs /.test(t))) ? sawnOut(maps[0], viewOf(all, first)) : null;
  if (free1) now[0] = free1;
  const heights = now[0] || empty(), is = afterFirst(all, first, heights, block, Math.min(0.125, ...mills) / 2);
  // the plate as it lies when it is turned over as a whole, X0 Y0 at its left front corner again. (Off a slab under them the parts would come loose when that is faced)
  const over = plate && m1 && m1.ok && m1.block.min[2] > bounds.min[2] - 0.002 && !is.left && m1.cuts.some((c) => [...c.notes].some((t) => /tabs /.test(t))) ? (() => {
    const back = { name: 'x', face: otherFace(first.face), origin: (setupFor({ setups: given }, own, otherFace(first.face))).origin }, { rows } = turnBetween(all, first, back), q = stockIn(all, first, back, m1.block), put = (v, m) => rows.slice(0, 2).map((r, a) => r[0] * v[0] + r[1] * v[1] - (m ? q.min[a] : 0));
    return { from: put(m1.copies.from, true), step: put([m1.copies.stepX, m1.copies.stepY], false).map((v) => v), plate: { min: [0, 0, q.min[2]], max: [q.max[0] - q.min[0], q.max[1] - q.min[1], q.max[2]] } };
  })() : null;
  const { sides, never } = sidesNeeded(all, [first.face], { given: given.map((s) => s.face), over: is.needed || !!o.edges });
  // (out of a block that is much bigger the part is taken before it is turned)
  left = is.block;
  const todo = sides.filter((s) => !leave.includes(s.face));
  for (const { face } of todo) {
    const setup = setupFor({ setups: given }, own, face), other = face === is.face, many = copies && !plate ? copies : null;
    all.setups = [...all.setups, setup];
    later = todo.slice(todo.findIndex((s) => s.face === face) + 1).map((s) => s.face);
    const mine = other ? stockIn(all, first, setup, is.block) : boundsIn(all, setup), skipped = m1 && m1.list && m1.list.cuts.some((c) => c.skip);
    const piece = !other ? now.map(({ setup: s, ...m }) => ({ ...m, setup: s.name })) : is.left || skipped ? heights : null;
    onSide(told + 1, todo.length + 1);
    const at = Math.min(0.96, told / (todo.length + 1)), whole = other && over && !skipped;
    let r = whole ? hold(setup, { copies: { ...m1.copies, turned: over }, clamps: null, was: null, block: null, piece: null }, { bounds: mine, times: 1, opposite: true }, [at, Math.min(0.97, (told + 1) / (todo.length + 1))]) : null;
    // (beside the parts, or not at all: then one after the other, out of the plate)
    if (r && !r.made.ok) { if (!r.none) { holdings.pop(); r = null; } }
    r ||= hold(setup, { copies: many, clamps: null, was: null, block: other ? { min: mine.min, max: mine.max } : null, piece, partial: o.partial || !other || is.left },
      { bounds: boundsIn(all, setup), times: plate ? copies.count : 1, opposite: other, deep: other ? half : 1 }, [at, Math.min(0.97, (told + 1) / (todo.length + 1))]);
    told += 1;
    if (other && r.made.ok) left = { min: [is.block.min[0], is.block.min[1], bounds.min[2]], max: is.block.max };
    if (!r.made.ok) all.setups = all.setups.filter((s) => s !== setup);
  }
  return { first, all, holdings, maps, block, never: neverWords(never), raised, noBolt, sawn: !!free1, bare };
}

/** The way with a plate of its own under the part (bolted.js), for a flat part with a hole for a screw, else null. Nothing may have to come off under the washer: the block lies so that its underside is the part's */
function boltedWay(part, own, block, way) {
  const bounds = boundsIn(part, own), size = bounds.max.map((v, i) => v - bounds.min[i]), all = { ...part, setups: [own] };
  if (size[2] > 0.4 * Math.min(size[0], size[1]) || size[2] > 1.5) return null;
  const setup = setupFor(all, own, otherFace(own.face)), v = viewOf(all, setup), wide = Math.max(0, bounds.min[1] - block.min[1]);
  const solid = (x, y, z) => { if (y > v.Y1 || y < v.Y0) return true; const zs = heightsAt(v.tri, x, y); return zs.length ? zs.filter((q) => q > z).length % 2 === 1 : y > v.Y1 - 0.02 || y < v.Y0 + 0.02; };
  if (!planBolts(all, setup, { min: [v.X0, v.Y0, v.bottom], max: [v.X1, v.Y1 + wide, v.topZ], solid }, { mm: part.units === 'mm' }).length) return null;
  // (out of plate as it is sold, not out of a high block: what is so thin can't be held in a vise while much is faced off it, and nobody would do that)
  const mm = part.units === 'mm', back = otherFace(own.face), sold = plateFrom(size[2], mm), high = block.max[2] - block.min[2], plate = sold && high > sold + 0.03 ? sold : 0;
  return { ...way, id: 'bolted', plate, faces: [own.face, back, ...way.faces.filter((f) => f !== own.face && f !== back)], block: { min: [block.min[0], block.min[1], bounds.min[2]], max: [block.max[0], block.max[1], bounds.min[2] + (plate || high)] },
    // (begun from underneath: what is to spare is on that side then)
    other: { min: [block.min[0], block.min[1], bounds.max[2] - (plate || high)], max: [block.max[0], block.max[1], bounds.max[2]] } };
}

/** the part's own way out of a block with as much to spare underneath as a vise needs to hold it, rounded up to a height that is easily sawn */
function higherWay(way, bounds, block, mm) {
  const high = bounds.max[2] - bounds.min[2], step = mm ? 1 / 25.4 : 1 / 16, higher = Math.ceil((high + 0.31) / step - 1e-6) * step - high;
  return { ...way, higher, block: { min: [block.min[0], block.min[1], bounds.min[2] - higher], max: [...block.max] } };
}

// ------------------------------------------------------------------ all of it
const axisOf = (rows) => ['X', 'Y', 'Z'][[0, 1, 2].find((i) => Math.abs(rows[i][i] - 1) < 1e-6) ?? 2];
/** the share of its time that stays when better tools are searched for, at the least (a third did in some eighty parts) */
const SURE = 0.3;
/** makeWhole()'s answer when there is no program, and why */
const noProgram = (own, o, errors) => ({ ok: false, program: '', kind: o.out === 'dp' ? 'dp' : 'ngc', setup: own ? own.name : '', errors, warnings: [], tools: [], cuts: [], holdings: [], cutBy: [], ways: [], list: { cuts: [], holes: [] }, check: { done: false, words: errors[0], left: [] } });
/** The plan of the whole part: see the top of this file. planned: Planned, with what is known already */
export function makeWhole(part, { planned, ...o } = {}, say = () => {}) {
  part = freshPart(withoutGrooves(part));
  const own = part.setups[0], mm = part.units === 'mm', kind = o.out === 'dp' ? 'dp' : 'ngc', none = (errors) => noProgram(own, o, errors);
  if (part.nest) return { ...makeProgram(part, o, say), holdings: [], cutBy: [], ways: [], check: null };          // (a plate with different parts in it is cut from one side)
  const bounds = boundsIn(part, own), block = stockFor(bounds, o.block || null);
  if (o.block && block.own) return none(['The part does not fit in the block']);
  say(0.01, 'Looking from which sides it is cut');
  const plate = !!o.copies && cleanCopies(o.copies) && cleanCopies(o.copies).way === 'plate', ways = waysOf(part, block, o.without || [], !!o.edges).filter((w) => w.id === 'own' || !(o.clamps || plate));
  // the first that finishes the part with the fewest holdings
  const order = o.begin && o.begin !== 'one' ? [...ways.filter((w) => w.id === o.begin), ...ways.filter((w) => w.id !== o.begin)] : [...ways];
  // (when there is another one with fewer, both are planned: a turn saved is no gain when the cutting takes much longer for it, or an ordinary vise can't hold it that way)
  let best = null;
  const tried = new Map(), most = o.begin || ways.length < 2 ? 1 : 2, change = (o.machine && Number(o.machine.change)) || 2;
  const held = (p) => p.holdings.reduce((s, h) => s + TURN + (h.how.kind === 'loose' || h.how.kind === 'soft' ? TURN : 0) + (h.made.clock ? h.made.clock.minutes : 0), change * changesIn(p.holdings));
  const good = (p) => p.holdings.length > 0 && p.holdings.every((h) => h.made.ok), worth = (p) => (good(p) ? 0 : 1e6) + (p.check.done ? 0 : 1e5) + held(p);
  if (most > 1) order.splice(0, order.length, ways[0], ways.find((w) => w.id === (ways[0].id === 'own' ? ways[1].id : 'own')), ...ways.slice(1).filter((w) => w.id !== 'own'));
  const shelf = planned || new Planned(), leave = o.begin === 'one' ? SIDES.map(([f]) => f).filter((f) => f !== own.face) : o.without || [], two = order.slice(0, most), about = new Map();
  // (each of the two first without the search for better tools: the one that is done sooner like that gets it at once. All that is worked out for it is there for the search)
  if (most > 1) {
    for (const [i, w] of two.entries()) { const p = planWay(part, w, { ...o, without: leave, few: false, show: false, shelf }, (share, words) => say((i + share) * 0.2, words)); about.set(w, good(p) ? held(p) : Infinity); }
    if (about.get(two[1]) < about.get(two[0])) two.reverse();
  }
  /** the whole part with its other side cut on a plate, begun from its top or from underneath, or null */
  const boltable = !(o.clamps || plate || o.copies || (o.without || []).length) ? boltedWay(part, own, block, ways.find((w) => w.id === 'own')) : null;
  const room = boltable && !o.begin ? 0.75 : 0.95;          // (how far it says it is without that one)
  const onPlate = () => {
    let mine = null;
    for (const w of [boltable, ...(part.setups.length < 2 ? [{ ...boltable, from: otherFace(own.face), block: boltable.other, faces: [otherFace(own.face), own.face, ...boltable.faces.filter((f) => f !== own.face && f !== otherFace(own.face))] }] : [])]) {
      const p = planWay(part, w, { ...o, without: leave, shelf, bolt: true, block: w.block }, (share, words) => say(o.begin ? share * 0.95 : room + (0.95 - room) * share, o.begin ? words : `On a plate of its own: ${words}`));
      p.check = good(p) ? checked(leftOfWhole(p.all, p.first, p.block, p.maps), p, p.all, own, mm, leave) : checked({ places: [], cell: 0 }, p, p.all, own, mm, leave);
      p.way = w;
      // (only when it really came to that)
      if (!p.holdings.some((h) => h.how.kind === 'bolted')) { boltable.why ||= p.noBolt; continue; }
      if (!mine || worth(p) < worth(mine) - 1) mine = p;
      if (mine.check.done) break;
    }
    if (mine) tried.set('bolted', mine);
    return mine;
  };
  if (boltable && o.begin === 'bolted') best = onPlate();
  if (best) two.length = 0;
  for (const [i, w] of two.entries()) {
    // no search makes up for that
    if (i && best.check.done && good(best) && SURE * about.get(w) > held(best)) continue;
    let p = planWay(part, w, { ...o, without: leave, shelf }, (share, words, more) => say(most > 1 ? 0.4 + (i + share) * (room - 0.41) / 2 : share * room, most > 1 && i ? `Another way to hold it: ${words}` : words, i ? undefined : more));
    p.check = good(p) ? checked(leftOfWhole(p.all, p.first, p.block, p.maps), p, p.all, own, mm, leave) : checked({ places: [], cell: 0 }, p, p.all, own, mm, leave);
    // (a later side did not get to what was left to it behind a wall: then each goes as deep as it can)
    if (!p.check.done && p.maps.some((m) => m.ends || m.others)) {
      const q = planWay(part, w, { ...o, without: leave, shelf, alone: true }, (share, words) => say(0.95, words));
      q.check = good(q) ? checked(leftOfWhole(q.all, q.first, q.block, q.maps), q, q.all, own, mm, leave) : checked({ places: [], cell: 0 }, q, q.all, own, mm, leave);
      if (worth(q) < worth(p) - 1e4) p = q;
    }
    // (the other side can't cut all that was left to it, as the first one sat deeper: then as little as can be is left)
    if (!p.check.done && p.raised) {
      const q = planWay(part, w, { ...o, without: leave, shelf, low: true }, (share, words) => say(0.95, words));
      q.check = good(q) ? checked(leftOfWhole(q.all, q.first, q.block, q.maps), q, q.all, own, mm, leave) : checked({ places: [], cell: 0 }, q, q.all, own, mm, leave);
      if (worth(q) < worth(p) - 1e4) p = q;
    }
    // (a strip beside the jaws is cut for a part that gets finished by it. Where much stays all the same, and hardly less of it, those minutes are for nothing)
    if (!p.check.done && good(p) && p.holdings.some((h) => h.made.lowered)) {
      const q = planWay(part, w, { ...o, without: leave, shelf, plain: true }, (share, words) => say(0.95, words)), was = leftOfWhole(p.all, p.first, p.block, p.maps).metal, now = good(q) ? leftOfWhole(q.all, q.first, q.block, q.maps) : null;
      if (now && was > 0 && now.metal < 1.1 * was) { q.check = checked(now, q, q.all, own, mm, leave); p = q; }
    }
    p.way = w;
    tried.set(w.id, p);
    if (!best || worth(p) < worth(best)) best = p;
  }
  // (flat, and its other side is in nobody's reach as it is held: then on a plate of its own)
  if (boltable && !o.begin && (!best.check.done || !good(best) || best.holdings.some((h) => (h.how.kind === 'soft' && !h.how.cut) || h.how.kind === 'loose'))) { const mine = onPlate(); if (mine && worth(mine) < worth(best)) best = mine; }
  // (no metal to spare under it, and something slopes down to where the jaws hold it, as the foot of a dome does: neither side gets to that. Out of a block that is a little higher, held by what is to spare, all of it is cut from above,
  // and the other side faces that off. It is looked at without the long search first: most parts that are not finished are that for another reason)
  const higher = !best.check.done && good(best) && (!o.begin || o.begin === 'own') && !(o.clamps || plate || o.copies || o.bolt || leave.length || Object.keys(o.held || {}).length) && bounds.min[2] - block.min[2] < 0.002 && best.first === own && best.holdings[0].how.kind === 'vise' && best.check.left.some((q) => q.at && q.at[2] < bounds.min[2] + best.holdings[0].how.grip + 0.1) && higherWay(ways.find((w) => w.id === 'own'), bounds, block, mm);
  if (higher) {
    const plan = (way, more) => {
      const p = planWay(part, way, { ...o, without: leave, shelf, ...more }, (share, words) => say(0.95, `Out of a higher block: ${words}`));
      p.check = good(p) ? checked(leftOfWhole(p.all, p.first, p.block, p.maps), p, p.all, own, mm, leave) : checked({ places: [], cell: 0 }, p, p.all, own, mm, leave);
      p.way = way;
      return p;
    };
    // (whether it needs that block is the part's business, not that of a cut that is left out by hand, or gets another cutter)
    const hand = byHand(o.over), bare = { over: {}, few: false };
    if (!hand || !plan(ways.find((w) => w.id === 'own'), bare).check.done) {
      let p = plan(higher, { ...bare, block: higher.block });
      if (p.check.done && (hand || o.few !== false)) p = plan(higher, { block: higher.block });
      if (good(p) && (hand ? p.holdings.length > 1 : p.check.done && worth(p) < worth(best))) { best = p; tried.set('own', p); }
    }
  }
  // (a side that can't be cut with the tools here cuts nothing: when what can be made is enough, the others do without it)
  const { first, maps, all } = best, vise = cleanVise(o.vise), holdings = [...best.holdings.filter((h) => h.made.ok), ...best.holdings.filter((h) => !h.made.ok)], some = o.partial && !!holdings.length && holdings[0].made.ok;
  if (!holdings.length) return none([NOTHING]);
  const copies = holdings.map((h) => h.made.copies).find(Boolean) || null, vises = copies && copies.wcs ? copies.count : 1, soFar = [];
  const out = { ...none([]), errors: [], setup: first.name, block: holdings[0].made.block || { min: best.block.min, max: best.block.max }, ...(copies ? { copies, room: holdings[0].made.room } : {}) };
  const ref = holdings.findIndex((h) => h.how.touch && !h.fixture), parts = [];
  let [minutes, changes, last] = [0, 0, null];
  const adds = [], zeros = [], sides = new Set(holdings.filter((h) => h.made.ok).map((h) => h.side.toLowerCase()));
  // (much metal that a side sees standing in its hollow, and that a later side has cut when all of the part is made, is nothing to be warned of)
  const later = (w, n) => { const q = /^([\d.]+) stays uncut at X/.exec(w); return !!q && n < holdings.length - 1 && !!best.check && best.check.done === true && (+q[1] > (mm ? 2.5 : 0.1) || (best.way || {}).id === 'bolted'); };
  // (nor a through thread that is said to be made from the other end, when all of that name are made in one holding or another)
  const names = (t) => t.thread || t.name, wanted = [...(part.threads || []), ...(part.reams || [])].map(names), done = (name) => holdings.flatMap((h) => (h.made.ok ? h.made.cuts : [])).filter((c) => !c.skip && c.title.endsWith(` ${name}`)).reduce((s, c) => s + c.count, 0);
  const madeHere = (w) => { const q = /^(.+): made from the \w+, by a program of its own$/.exec(w); return !!q && q[1].split(', ').every((t) => { const name = t.replace(/^\d+ × /, ''), n = wanted.filter((x) => x === name).length; return n > 0 && done(name) >= n; }); };
  out.holdings = holdings.map((h, n) => {
    const { made, how, setup } = h, before = holdings[n - 1], cut = before && before.fixture ? before : null, was = holdings.slice(0, n).reverse().find((q) => !q.fixture), turn = cut ? { rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], shift: [0, 0, 0] } : was ? turnBetween(all, was.setup, h.of || setup) : null, same = ref >= 0 && holdings.slice(ref, n + 1).every((q) => !q.how.touch || q.how.jaws === holdings[ref].how.jaws), z = n > ref && same && how.touch ? { ...zeroFrom(holdings[ref].how, how, { tall: !!o.tall, parallels: holdings[ref].how.grip - how.grip }), from: ZEROS[ref * vises], of: ref * vises } : cut ? { sure: { x: '', y: '', z: '' }, ...(zeros[n - 1] ? { add: zeros[n - 1].add, from: zeros[n - 1].from, of: zeros[n - 1].of } : { add: [0, 0, 0], from: ZEROS[(n - 1) * vises], of: (n - 1) * vises }) } : null;
    zeros[n] = z;
    if (h.fixture && z) delete z.height;
    const real = h.fixture || made.copies || h.times > 1 || !n ? h.piece : pieceBox(h.piece, h.bounds), size = real.max.map((v, i) => v - real.min[i]);
    // (the part's own corner, somewhere inside of what stands in the vise: whoever touches off the metal has to know how far)
    const [offX, offY] = [0, 1].map((a) => -real.min[a]), where = n && !(z && z.add) && !h.fixture && setup.origin !== 'center' && Math.max(offX, offY) > 0.002 && Math.min(offX, offY) > -0.002 && how.kind !== 'bolted' ? `${sizeWords(offX, mm)} to the right of its left side and ${sizeWords(offY, mm)} behind its front, as it goes in` : how.zero || '';
    // (its sides go by their names as it is drawn, whichever comes first; turned over is turned over)
    const stand = h.fixture || (!n && setup.face === own.face) ? '' : standWords(n && setup.face === otherFace(first.face) ? first : own, setup.face, size, mm), words = h.fixture ? 'Soft jaws' : `${h.side} up`, face = h.fixture ? jawsFace(setup.face) : setup.face;
    const cuts = made.list ? made.list.cuts.map((c) => ({ ...c, key: keyIn(first.face, face, c.key), holding: n + 1 })) : [], used = made.cuts.map((c) => c.tool).filter(Boolean);
    // a tool that is still in after the turn is no change
    const mine = made.clock ? made.clock.changes - (used.length && used[0] === last ? 1 : 0) : 0;
    if (used.length) last = used[used.length - 1];
    minutes += (made.clock ? made.clock.minutes : 0) * h.times;
    changes += made.clock ? made.clock.changes * h.times - (mine < made.clock.changes ? 1 : 0) : 0;
    out.list.cuts.push(...cuts);
    if (!h.fixture) out.list.holes.push(...((made.list && made.list.holes) || []).map((q) => ({ ...q, holding: n + 1 })));
    for (const t of (made.list && made.list.tools) || []) { const q = (out.list.tools ||= []).find((x) => x.tool === t.tool); if (!q) out.list.tools.push({ ...t }); else { if (t.out > q.out) Object.assign(q, t); if (t.short) q.short ||= t.short; } }
    // (how high the metal round it still stands is measured at its highest, which may be no more than what a round cutter leaves in a corner: when the check of the whole finds nothing left, nothing is)
    const allMade = !!best.check && best.check.done === true;
    out.cuts.push(...made.cuts.map((c) => ({ ...c, holding: n + 1, ...(allMade ? { notes: [...(c.notes || [])].filter((t) => !/ in the middle stays uncut: /.test(t)) } : {}) })));
    if (made.list && made.list.tight) (out.list.tight ||= { sizes: [] }).sizes.push(...made.list.tight.sizes.map((q) => ({ ...q, holding: n + 1 })));
    for (const t of made.tools) if (!out.tools.includes(t)) out.tools.push(t);
    // (what another holding of this very program makes is nothing to be warned of)
    // (nor that a tight size is made in another one)
    for (const w of made.warnings) if (!later(w, n) && !(/^Not held: /.test(w) && holdings.some((q) => q.made.ok && !q.made.warnings.includes(w))) && !/ (?:is|are) (?:made|cut|drilled) in an earlier setup(?:$|, from its other end$)/.test(w) && !sides.has((/: made from the (\w+), by a program of its own$/.exec(w) || [])[1]) && !madeHere(w)) soFar.push([n, w]);
    for (const e of made.errors) (some ? out.warnings : out.errors).push(some ? `Not made: ${words}: ${e}` : holdings.length > 1 ? `${words}: ${e}` : e);
    for (const key of ['load', 'take']) for (const q of made[key] || []) if (!(out[key] ||= []).some((x) => (q.lib !== undefined ? x.lib === q.lib : x.tool === q.tool))) out[key].push(q);
    if (made.over) out.over = { ...out.over, ...Object.fromEntries(Object.entries(made.over).map(([key, v]) => [keyIn(first.face, face, key), v])) };
    if (made.clamps && how.kind !== 'bolted') { out.clamps = made.clamps; how.clamps = made.clamps; }
    if (made.second) out.second = made.second;
    if (made.need) out.need = made.need;
    const row = { n: n + 1, ...(h.fixture ? { fixture: true, shape: h.shape, needs: h.needs } : {}), side: h.side, face: setup.face, setup: setup.name, origin: setup.origin, words, stand, how, ...(made.copies ? { copies: made.copies, block: made.block } : {}), turn: turn ? { ...turn, axis: axisOf(turn.rows), words: stand } : null,
      zero: { wcs: ZEROS[n * vises], all: ZEROS.slice(n * vises, (n + 1) * vises), add: z ? z.add : null, sure: z ? z.sure : null, from: z ? z.from : null, ...(where ? { where } : {}), ...(z && z.height ? { height: z.height } : {}) }, times: h.times, before: h.before, after: h.after, box: { min: h.piece.min, max: h.piece.max }, size, cuts: cuts.filter((c) => !c.skip).map((c) => c.key), minutes: made.clock ? made.clock.minutes : 0, changes: mine, tools: made.tools, ok: made.ok, errors: made.errors, left: made.warnings.filter((w) => !later(w, n) && (/stays uncut|leaves its radius|point leaves/.test(w) || ROUNDER.test(w))), lines: [] };
    if (made.ok) {
      const p = before && before.piece, row1 = copies && copies.way === 'vises' && !copies.wcs ? placesOf(copies) : [[0, 0]], far = [0, 1].map((a) => Math.max(...row1.map((q) => q[a]))), dz = z ? z.add[2] - (adds[n - 1] || 0) : 0;
      adds[n] = z ? z.add[2] : 0;
      const out0 = n > 1 && !cut && holdings[n - 2].fixture ? 'Take the part and the aluminum bars out of the vise. ' : '', first1 = ref >= 0 && holdings[ref].how.grip !== how.grip;
      const doIt = h.fixture ? (out0 ? h.says.put.replace(/^Take the part out\. Stand the two/, 'Stand two new') : h.says.put) : cut ? 'Lay it into the pocket, down on its floor, and clamp it.' : how.kind === 'vise' ? `${how.tips ? `${TIPS}. ` : ''}Push it against the stop, down on the parallels${first1 || out0 ? `, now ${sizeWords(how.parallels, mm)} high`: ''}, and clamp it.` : how.kind === 'bolted' ? how.does : how.kind === 'soft' ? 'Lay it into its soft jaws and clamp it.' : 'Clamp it.', tabs = was && !was.before && best.sawn && holdings[0] === was ? 'Saw it out of its block and file off what is left of the tabs. ' : '', apart = h.times > 1 && (n < 2 || before.times < 2) ? `Take the ${h.times} parts out of their plate. This is done with one after the other. ` : '';
      const jaws0 = (holdings.slice(0, n).reverse().find((q) => q.how.jaws) || { how: {} }).how.jaws;
      const toTurn = jaws0 && how.jaws && jaws0 !== how.jaws ? `Turn the vise first, so that its jaws close ${how.jaws === 'X' ? 'left to right' : 'front to back'}. Its zero is found anew then` : '';
      if (toTurn) how.notes = [toTurn, ...(how.notes || [])];
      // (what has to be done before the piece goes in is said before that)
      const see = [...(how.notes || []).filter((t) => t !== toTurn), ...(how.along ? [how.along] : [])].map((t) => ` ${t}.`).join('');
      const open = `${cut ? cut.says.lay : out0}${toTurn ? `${toTurn}. ` : ''}`;
      row.say = `${apart || tabs}${open}${stand ? `${stand} ` : ''}${doIt}${see}`;
      parts.push({ row, program: made.program, title: words, times: h.times, zero: z && z.add ? z : null, notes: [how.words, ...(where ? [`Its zero is ${where}`] : []), ...(p ? [] : [...(how.notes || []), ...(how.tips ? [TIPS] : []), ...(how.along ? [how.along] : [])]), ...(h.times > 1 ? [`This holding is made ${h.times} times, once for each part`] : [])],
        again: `Take this part out and put the next one in, in the same way. ${doIt}`, stop: p ? { x: vise.stop === 'left' ? p.max[0] + far[0] : p.min[0], y: p.max[1] + far[1], up: Math.max(p.max[2], h.piece.max[2] + dz) + 1, words: `${apart || tabs}${open}${stand}${stand ? ' ' : ''}${doIt}${see}${vises > 1 || (copies && copies.way === 'vises') ? ' So in every vise.' : ''}`, ...(h.fixture ? { short: 'Put the bars for the soft jaws in as it is said above' } : cut ? { short: 'Put the part into its soft jaws as it is said above' } : {}) } : null });
    }
    return row;
  });
  out.list.cuts.push(...[...best.bare.values()].map((q) => q.row).filter((c) => !out.list.cuts.some((q) => q.key === c.key)));
  // (a warning is said once, with the holding it is of)
  for (const w of new Set(soFar.map((q) => q[1]))) { const ns = [...new Set(soFar.filter((q) => q[1] === w).map((q) => q[0]))]; out.warnings.push(holdings.length > 1 && ns.length === 1 && ns[0] ? `${holdings[ns[0]].fixture ? 'Soft jaws' : `${holdings[ns[0]].side} up`}: ${w}` : w); }
  for (const r of out.holdings) for (const t of r.how.notes || []) out.warnings.push(`${r.words}: ${t.charAt(0).toLowerCase()}${t.slice(1)}`);
  for (const r of out.holdings) if (r.how.tips) out.warnings.push(`${r.words}: ${TIPS.charAt(0).toLowerCase()}${TIPS.slice(1)}`);
  // (the drawing says that all of them are broken)
  const sharp = part.broken > 0 && out.list.cuts.some((c) => c.kind === 'broken' && !c.skip) ? sharpWords(neverOnTop(part, out.holdings.filter((r) => r.ok && !r.fixture).map((r) => r.face))) : '';
  if (sharp) out.warnings.push(sharp);
  if (best.way && best.way.plate) out.warnings.unshift(`It is cut out of plate ${sizeWords(best.way.plate, mm)} thick, not out of the higher block: take that. Its underside stays as it comes`);
  else if (best.way && best.way.higher) out.warnings.unshift(`It is cut out of a block ${sizeWords(bounds.max[2] - bounds.min[2] + best.way.higher, mm)} high, ${sizeWords(best.way.higher, mm)} more than the part: take that. The vise holds it by what is to spare, and the other side takes that off`);
  else if (best.way && best.way.id === 'bolted') out.warnings.unshift('The underside of its plate stays as it comes');
  out.cutBy = maps.map(({ setup, ends, under: _u, ...m }) => ({ ...m, face: setup.face, origin: setup.origin, holding: (out.holdings.find((r) => r.face === setup.face && !r.fixture) || { n: 0 }).n }));
  out.raw = { min: [...block.min], max: [...block.max] };                                     // (as the part's own first side has it, whichever side is begun from)
  // (what stands there of the vise was said for one way to hold it: by now all of them have been tried)
  const tried1 = (w) => String(w).replace(/It runs out over a vise jaw: grip less, or turn the part/, 'It runs out where the jaws have to hold it, whichever way they close. For this, hold it with clamps from above');
  for (const list of [out.warnings, out.errors]) list.forEach((w, i) => { list[i] = tried1(w); });
  best.check = { ...best.check, words: tried1(best.check.words), left: (best.check.left || []).map((q) => ({ ...q, text: tried1(q.text) })) };
  out.check = best.check;
  out.never = best.never;
  if (best.never) out.warnings.push(best.never);
  const lies = asDrawn(part);
  if (lies && !best.check.done) out.warnings.unshift(lies);
  out.clock = { minutes, changes };
  if (o.machine && o.machine.places > 0 && out.tools.length > o.machine.places) out.places = { needs: out.tools.length, has: o.machine.places };
  if (out.holdings.some((r) => r.fixture)) out.warnings.push(`Get ready for the soft jaws: ${out.holdings.filter((r) => r.fixture).map((r) => r.needs).join('; ')}`);
  const many = holdings.length, saysWay = (id, p, w) => ({ id, holdings: p ? p.holdings.length : w.faces.length, done: p ? p.check.done : !w.never.length, taken: p === best && o.begin !== 'one', planned: !!p, minutes: p ? p.holdings.reduce((s, h) => s + (h.made.clock ? h.made.clock.minutes : 0) * h.times, 0) : null, why: p && !p.check.done ? p.check.words : '',
    words: `${id === 'bolted' ? 'Its other side on a plate, bolted down' : id === 'own' ? 'Begun from its top' : `Begun from its ${sideOf(own, id.slice(5)).toLowerCase()}`}, ${turns(p ? p.holdings.filter((h) => !h.fixture).length : w.faces.length)}${p ? (p.check.done ? ', all of it made' : ', not all of it made') : ''}` });
  out.ways = ways.map((w) => saysWay(w.id, tried.get(w.id), w));
  if (boltable) out.ways.push({ ...saysWay('bolted', tried.get('bolted'), boltable), may: true, ...(tried.get('bolted') || !boltable.why ? {} : { why: boltable.why }) });
  if (many > 1 || o.begin === 'one') out.ways.push({ id: 'one', holdings: 1, done: false, taken: o.begin === 'one', planned: o.begin === 'one', minutes: holdings[0].made.clock ? holdings[0].made.clock.minutes : null, words: 'Only from its top, held once', why: 'What is cut from the other sides stays as it is' });
  if (out.errors.length) return out;
  say(0.98, 'Writing the program');
  const { text, marks, error } = joinPrograms(parts, { kind, mm, vises }), long = error || tooLong(text, kind, copies);
  if (long) { out.errors.push(long); return out; }
  for (const m of marks) parts[m.holding - 1].row.lines.push({ from: m.from, to: m.to, stop: m.stop, change: m.change, part: m.part });
  out.program = text;
  out.ok = true;
  return out;
}

// ------------------------------------------------------------------ what the page asks for
/** One program for all that has to be cut: makeWhole()'s when that takes more than one holding, or when somebody has chosen among them (o.begin, o.without, o.held);
 *  a part that is done from the top alone gets makeProgram()'s, as ever: no `holdings` then. But for one that would lie loose at the end, cut out of a block that is only a little bigger:
 *  that one is held in the vise twice, when the vise holds it both ways: what the jaws have in the first holding is cut away in the second. So is one whose sharp edges are all to be broken (part.broken):
 *  those of its underside are never on top otherwise. Where the vise can't hold it both ways it is said that they stay (o.edges: makeWhole() turns it for them, too).
 *  Whether it is held twice is the part's business: a cut that is left out by hand, or gets another cutter, is only that cut (o.over) */
export function makeNeeded(part, o = {}, say = () => {}) {
  // (no work for a mill: that is known at once, and nobody waits minutes for a program that makes half of it. Who wants that half gets it, without a long search for better tools)
  const hidden = part.nest ? '' : hiddenWords(part);
  if (!hidden) {
    const { made } = needed(part, !part.nest && neverWhole(part) ? { ...o, few: false } : o, say);
    return !made.ok && !o.partial && made.errors[0] === NOTHING && plainBlock(part) ? { ...made, errors: ['There is nothing to cut: the part is a plain block, as big as the one it is made of. Out of a bigger block it is cut to size'] } : made;
  }
  if (!o.partial) return noProgram(part.setups[0], o, [hidden]);
  const { made } = needed(part, { ...o, few: false }, say);
  return made.ok ? { ...made, warnings: [hidden, ...made.warnings.filter((w) => w !== made.never)] } : made;
}
/** -> {made, twice: it is held twice, although it could be made from its top alone} */
function needed(part, o, say) {
  const chosen = (o.begin && o.begin !== 'own') || (o.without || []).length || Object.keys(o.held || {}).length;
  // (planned from the top alone first, and then for all of its sides: how far it is goes on through both)
  const told = say; let from = 0, size = 1, was = 0;
  say = (share, ...words) => { if (share < was - 0.5) { from += size * was; size = 1 - from; } was = share; told(from + size * share, ...words); };
  if (part.nest) return { made: makeProgram(part, o, say) };
  const p = freshPart(part), own = p.setups[0], bounds = boundsIn(p, own), block = stockFor(bounds, o.block || null);
  if (o.block && block.own) return { made: makeProgram(part, o, say) };
  let top = null, planned = null;               // its program from the top alone, when it was planned
  const under1 = otherFace(own.face), edges = sharpUnder(p, own);
  /** ... with what stays sharp underneath, when nothing has that side on top: the others that stay so are counted without them */
  const tell = (made) => {
    const faces = (made.holdings || []).filter((h) => h.ok && !h.fixture).map((h) => h.face);
    if (!edges || !made.ok || faces.includes(under1)) return made;
    const others = sharpWords(neverOnTop(p, [...faces, under1]));
    return { ...made, warnings: [...made.warnings.map((t) => (/never on top and stay/.test(t) ? others : t)).filter(Boolean), UNDER_SHARP] };
  };
  const turns = !(o.clamps || o.copies || o.cutFree || o.measure || o.sized || (p.holding || []).length), refused = (made) => [...new Set(made.warnings.filter((q) => /^Not made: /.test(q)))].map((q) => q.replace(/^Not made: /, ''));
  // (with only some of it made nobody is content unless that was said)
  const whole = ({ cutBy, ...made }) => { const errors = refused(made); return made.ok && !o.partial && errors.length && !made.check.done ? { ...made, ok: false, program: '', errors } : tell(made); };
  if (!chosen) {
    say(0.01, 'Looking from which sides it is cut');
    const under = bounds.min[2] - block.min[2] > 0.002;
    if (!sidesNeeded(p, [own.face], { given: p.setups.slice(1).map((s) => s.face), over: under }).sides.length) {
      size = 0.8;
      const all = makeProgram(part, { ...o, heights: true, clock: true, paths: true }, say), { clock, paths, ...made } = all, { heights, ...rest } = made, { uncut, known, ...plain } = rest;
      if (o.clock) made.clock = rest.clock = plain.clock = clock;
      if (o.paths) made.paths = rest.paths = plain.paths = paths;
      planned = new Planned();
      planned.start(part, { ...o, heights: true, clock: true, paths: true }, all);
      top = o.heights ? made : plain;
      const does = made.ok ? !heights || !afterFirst(p, own, heights, block, Math.min(0.125, ...(o.tools || []).filter((t) => /end mill|\[BALL\]/i.test(t.comment || '')).map((t) => t.diameter)) / 2).needed : !made.errors.some((e) => /stays uncut/.test(e)), two = does && turns ? twice(part, o, rest, say, edges) : null;
      if (two) return { made: two, twice: true };
      if (turns && (edges || !block.own) && byHand(o.over)) {
        const all = needed(freshPart(part), { ...o, over: {}, show: false }, (share, words) => say(0.95, words));
        // (held as it is with all of its cuts: what is left out now is no reason to look for another way)
        const w = all.twice ? makeWhole(part, { ...o, ...TWICE, edges, begin: all.made.ways.find((q) => q.taken).id }, (share, words, more) => say(0.95, words, more)) : null;
        if (w && w.ok && inVises(w)) return { made: whole(whyTwice(w)), twice: true };
      }
      if (does) return { made: tell(rest) };
    }
  }
  // (what one side leaves the next ones may get: whether anything is missing is known at the end)
  const w = makeWhole(part, { ...o, partial: true, ...(edges && chosen && turns ? { edges } : {}), ...(planned ? { planned } : {}) }, say);
  return { made: w.ok && !chosen && w.holdings.length < 2 && w.check.done ? tell(top || makeProgram(part, o, say)) : whole(w) };
}
/** does somebody say what is cut, or with what? */
const byHand = (over) => Object.values(over || {}).some((q) => q && (q.skip || q.tool));
const TWICE = { partial: true, clock: true, noRim: true };           // (noRim: no cutter here leaves any)
const whyTwice = (w) => { for (const q of w.ways) if (q.id === 'one') q.why = 'What the vise holds stays on, underneath'; return w; };
const inVises = (w) => w.holdings.every((h) => h.how.kind === 'vise' && !barely(h.how.grip, h.how.over));

/** The same part held twice, in the vise from both sides, instead of cut free where nothing holds it or where a ring takes ever so long as the rim is so narrow, or with the edges of its underside left sharp; null: as it is (also when the vise
 *  would get hold of a high part by a low boss only: stuck down flat it is held better than that) */
function twice(part, o, made, say, edges) {
  const loose = made.ok && made.warnings.some((t) => /^Nothing holds the part at the end/.test(t)), stuck = made.ok && !loose && made.warnings.some((t) => /^There is no room for clamps outside of the ring/.test(t));
  const free = made.ok && !loose && !stuck && made.cuts.some((c) => [...(c.notes || [])].some((t) => /tabs |A skin of|a skin of/.test(t)));
  if (!(loose || stuck || (made.ok && edges && !free))) return null;
  const { cutBy, ...w } = makeWhole(part, { ...o, ...TWICE, edges }, say);
  if (!w.ok || !w.check.done || w.holdings.length < 2 || !inVises(w) || w.warnings.some((t) => /^Not made: /.test(t)) || (stuck && !(made.clock && w.clock.minutes + TURN < made.clock.minutes))) return null;
  return whyTwice(w);
}

/** what the page keeps of how somebody wants it held (cleanHold() in part.js), as makeWhole() takes it */
export const heldAs = (hold) => { const { way, ...rest } = hold || {}; return { ...rest, ...(way ? { begin: way } : {}) }; };
