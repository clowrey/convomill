// part_make.js - a program for a part, without the page: what MAKE PROGRAM does with nobody there to choose.
// For the page's own use of it, for the assistant and for tests; runs in a browser and in node.
import { ofPocket } from './pockets/pocket_name.js';
import { speedKind } from './speeds-and-feeds/machine_time.js';
import { fewerTools, timesOf, totalOf, lessGood } from './other-ways/part_fewer.js';
import { boundsIn, freshPart, toolsInOrder } from './part_geom.js';
import { spent } from './part_effort.js';
import { cleanCam, planPart, writeProgram } from './part_program.js';
import { parseToolCommentProfile } from './tools/tool_comment.js';
import { specialOf, specialIn, soonestOf } from './tools/part_special.js';
import { levelOf, fetchOf, NO_NUMBER, numbersFor, renumber, withNumbers, loadOf, tooMany } from './other-ways/part_cost.js';
import { likeThese, shortlist, allAtHand, choicesOf, optionsOf } from './tools/part_shortlist.js';
import { tooLong, reachOf } from './several-parts/part_copies.js';
import { holdBlock, movedSaid, clampOn } from './holding/part_clamps.js';
import { planMoved, firstPlaces } from './holding/part_moved.js';
import { holeSizes, carryOver } from './read-program/part_cuts.js';
import { nameFor } from './read-files/step_design.js';
import { stampCuts } from './check/part_check.js';
import { withoutGrooves } from './grooves/part_bore_groove.js';
import { sidesNeeded, sideOf, sideEnd, standWords, afterFirst, neverWords, mainSetups } from './sides/part_sides.js';
import { roomFor } from './holding/part_free.js';
import { stockIn, stockFor } from './part_program.js';
import { sticksOf } from './tools/part_reach.js';
import { otherTools, shortWords, thinWords, tooShort } from './tools/part_holder.js';
import { makeNest } from './several-parts/part_nest_make.js';
import { holeWays } from './holes/part_bored.js';
import { leftOfWhole, checked } from './sides/part_left.js';
import { tightOf, toolsWanted, splitCuts } from './tight-sizes/part_tight.js';
import { easeCuts } from './speeds-and-feeds/part_load.js';
import { quickenCuts } from './speeds-and-feeds/part_quicken.js';
import { shortWays, lowWays } from './speeds-and-feeds/part_travel.js';
import { slowInTime } from './speeds-and-feeds/slow_in_time.js';
import { MATERIALS, edgeOf, finerCuts, forced, toolUse } from './part_cam.js';
import { materialNotes } from './speeds-and-feeds/part_materials.js';

/** a try with fewer tools that takes too much working out */
class TooMuch extends Error {}
/** ... and one that is lost when only its pockets and its outline are planned */
class GivenUp extends Error {}
const giveUp = (peek) => peek && ((cuts) => { if (peek(cuts)) throw new GivenUp(); });
/** How much work the search for fewer tools may be, counted as part_effort.js does (a hundred million: very roughly a second), and never by a clock: so a part
 *  gets the same program on every computer. start: no more than this before it, else it is left out, as each try is another planning; all: after so much no
 *  other try is begun, and one that is under way is broken off at half as much again; second: the same when the clamps are moved halfway, and for a plate of different parts;
 *  swap: as much again for end mills instead of drills, and bigger cutters */
export const SEARCH = { start: 32e8, all: 12e8, second: 7.5e8, swap: 8e8 };
/** are the cutters that take most of the time tried bigger ones, too, and the holes with end mills? 'levels': only in a shop that has said which tools are at hand; true: always. (o.swap says it for one program) */
export const SWAPS = true;
/** what is left of that. may(): is there room for another try? watch(): throws when a try is far too much; broke(e): was it that? */
export function budget(limit) {
  let from = spent();
  const over = () => spent() - from > 1.5 * limit;
  return { may: () => spent() - from <= limit, over, /** so much work more, from now on */ grow: (n) => { from = spent(); limit = n; }, watch: () => { if (over()) throw new TooMuch(); }, broke: (e) => e instanceof TooMuch };
}
/** how much work the first planning of a part was */
const works = new WeakMap();
/** a cut's tool by its number: null when it has none, or none yet */
export const numberOf = (c) => (c.tool && c.tool.tool < NO_NUMBER ? c.tool.tool : null);
/** what of a cut can be measured on the part: how wide it is in X and Y, or its diameter, in inches */
export const sizeOf = (c) => (c.comes ? (c.comes.length ? { size: c.comes } : {}) : c.kind === 'bore' ? { size: [+c.d.toFixed(5)] } : (c.kind === 'walls' || c.kind === 'pocket') && c.of && c.of.box && !c.of.open ? { size: [c.of.box.x1 - c.of.box.x0, c.of.box.y1 - c.of.box.y0].map((v) => +v.toFixed(5)) } : {});
/**
 * part: what mill.py's collect() gives (part_engine.js's answer is the same)
 * o: {tools: [{tool, diameter, comment, profile?, level?: 'here' | 'reserve' | 'rest', lib?: the id of a tool of the library, whose number is 10000 or more until it gets one, place?: in the changer}] in inches,
 *     free: the numbers that tools of the library can get, job: {first: [tool numbers or ids], only: nothing but these}: the tools somebody named for this job (part_cost.js), swap: SWAPS, block: {min, max} in inches in the setup's program
 *     coordinates (none: the part's own size), material: 'aluminum' | ... (part_cam.js MATERIALS), maxRpm, spindle, machine: {rapid, accel, change, fetch: {reserve, rest}, places} (machine_time.js), out: 'ngc' | 'dp',
 *     setup: its name (none: the first), name: the program's, partial: true: metal that stays is a warning, not an error, and what can't be made is left out,
 *     leave: true: only the first of these; the answer has leaves: true where some stays,
 *     clock: true: the answer has clock: timesOf()'s {minutes: of all its cutting, changes, by, cuts} (part_try.js, tool_money.js),
 *     piece: for a second side whose first one leaves metal, the piece as it was cut (planPart), and cleanCam()'s spot, coolant, tabs, over,
 *     bolts: the washers and heads of a part that is bolted down, as clamps (boltClamps() in bolted.js),
 *     round: true: the second side goes all of the way round the part right through, not only as deep as the first one has left it,
 *     cutFree: how a part that no vise holds is cut free at the end: {hold: 'tabs' | 'skin' | 'through', count, high, thick} (part_free.js), none: tabs; false: as if a vise held it,
 *     clamps: {size: [across, long, high], at: [[x, y], ...], null: they are put where there is room} in inches: held with these, whatever its Python says,
 *       second: {at: the same, or null}: they are moved there halfway (part_moved.js); the answer has second: where they stand then,
 *     nest: for the Python of a plate with different parts in it: how many of each, and the plate (part_nest.js),
 *     measure: true: the program ends before the last cuts of its tight sizes, sized: {id: [what each of its sizes was measured there, or null]}: only what comes after that (part_tight.js; the answer has sizes: all that has a tolerance, stop: it ends there, mayStop: it could),
 *     way: 'drills': plain holes keep their drills | 'mill': all of them with one end mill | 'few': fewest tool changes | 'quick': quickest cutting; none: least time in all (part_ways.js),
 *     last: the number of the tool that is in the spindle when it begins, from the holding before it (part_whole.js): a program that begins with that one has a change less,
 *     after: the faces that are cut after this one, by the same program: the room behind a wall is left to them (part_ends.js),
 *     asPlanned: for tests: true: each feed is written where it was planned to begin, not in time for it (slow_in_time.js),
 *     steady: for tests: true: no feed is higher where there is nothing to cut, or little; 'slices': only where there is nothing (part_quicken.js),
 *     few: false: each cut keeps the tool that is quickest for it, however many changes that takes (part_fewer.js); a number: how much work the search for fewer may be (SEARCH.all),
 *     fresh: true: this part is freshPart()'s already, and nobody else's: what is worked out for one planning is there for the next one of the same whole part (part_whole.js),
 *     twin(text, whole): for tests: called for each try of that search with its program and the one that a planning from nothing gives,
 *     copies: several of them in one go (part_copies.js); block is then all of the plate, or one part's box with the plate's bottom and top: its size is worked out}
 * say(share, words): how far it is, 0 to 1, for whoever waits
 * -> {ok, program: its text or '', kind, setup, errors, warnings, tools: [the numbers it uses], cuts: [{title, count, tool, rpm, feed, z, notes}],
 *     list: {cuts, holes}: all cuts, those left out too, with what may be chosen for each, and the sizes of its round holes: for the page (next_cuts.js);
 *     clamps: with clamps, where they stand (part_clamps.js), need: the size [x, y] of the block that has room for them, when this one hasn't,
 *     and of several: copies: what was asked for with all that was worked out, to be kept with the program, block: the plate, or one vise's block, room: all the place they take}
 * stays: at how many places metal stays that is no round corner,
 * and load: [{tool, lib, level, place, why}]: its tools in the order they are first used, and why one that is not at hand is among them, take: [{lib, tool}]: those of the library that got a number,
 *     places: {needs, has} when it needs more tools than the changer holds.
 * With an error there is no program: all it can't make is in errors, each with the feature's name or its place.
 * The same part with the same options always gives the same program, to the letter: nothing here looks at a clock, and nothing that was worked out for an
 * earlier program is used again (what is kept while this one is planned hangs on the part's own objects, and those are made anew).
 */
export const makeProgram = (part, o = {}, say = () => {}) => noted(makeOne(part, o, say), o);
function makeOne(part, o, say) {
  // (what is worked out hangs on it: the plannings with and without some cutters share that)
  part = withoutGrooves(part);
  if (!o.timed && !o.fresh) part = freshPart(part);
  // (what is best then: a change that takes very long, or none at all)
  if (!o.timed && (o.way === 'few' || o.way === 'quick')) o = { ...o, machine: { ...o.machine, change: o.way === 'few' ? Math.min(30, Math.max(10, 4 * ((o.machine || {}).change || 1))) : 0 } };
  if (o.piece) o = { ...o, piece: freshPart(o.piece) };
  // (with cutters that are quick at one thing only it is planned without them too, and the program is the one that is done soonest)
  if (!part.nest && !o.timed && ((o.tools || []).some(specialOf) || (o.out === 'dp' && o.fast !== false))) return soonestOf((without, tell) => makeOne(part, { ...o, without, timed: true }, tell), say);
  // (a program for a mill that nobody knows is meant for a few usual tools: here they may have other numbers)
  const meant = o.gentle && Array.isArray(o.gentle.tools) && o.gentle.tools.length && !(o.job || {}).first ? likeThese(o.gentle.tools, o.tools || []) : null;
  if (meant && meant.job) o = { ...o, job: meant.job };
  const named = toolsFor(o);
  if (o.job && o.job.only) o = { ...o, partial: true };
  if (part.nest) return makeNest(part, o, say, named);
  const setup = o.setup ? part.setups.find((s) => s.name === o.setup) : part.setups[0];
  const said = setup && !o.clamps && o.clamps !== null ? movedSaid(part, setup) : null;
  if (said && !said.error) o = { ...o, clamps: said };
  const cam = Object.assign(cleanCam({ ...o, name: o.name || 'PART' }, 'PART', o.maxRpm || 0), o.plain ? { plain: true } : {}), halfway = !!(o.clamps && o.clamps.second) && !cam.copies;          // (several at once keep them where they are)
  if (o.without) cam.without = o.without;
  if (o.last) cam.last = o.last;
  if (o.after) cam.after = o.after;
  if (o.saw) cam.saw = o.saw;
  // (the times of a program; the tool that is in the spindle already is no change)
  const timed = (p, text) => { const t = timesOf(text, cam.machine), first = o.last && p.cuts.find((c) => !c.skip && c.tool && c.at.length); return first && first.tool.tool === o.last ? { ...t, changes: t.changes - 1 } : t; };
  // (a part that no vise holds is cut free by a ring with tabs, unless something else is said: part_free.js)
  cam.cutFree ??= {};
  if (o.vise) cam.vise = o.vise;
  if (o.bolts) cam.held = o.bolts;
  if (o.round) cam.round = true;
  const tight = tightOf(part);
  if (tight) Object.assign(cam, { tight: true, fits: tight.fits });
  const out = { ok: false, program: '', kind: cam.out, setup: setup ? setup.name : o.setup, errors: [], warnings: [], tools: [], cuts: [] };
  if (meant && !meant.job) out.warnings.push(`It is meant for ${meant.lacks.map(([d, use]) => `${use === 'spot' ? 'a 90° spot drill' : `${use === 'drill' ? 'a drill' : 'an end mill'} of ${part.units === 'mm' ? `${+(d * 25.4).toFixed(2)} mm` : `${+d.toFixed(4)} in`}`}`).join(' and ')}, which ${meant.lacks.length > 1 ? 'are' : 'is'} not in the tool table: other tools are taken`);
  if (!setup || (said && said.error)) { out.errors.push(setup ? said.error : `The part has no setup called ${o.setup}`); return out; }
  const placed = { bounds: boundsIn(part, setup) };
  const block = o.block ? { ...o.block, estimated: false } : null;
  const ringed = cam.cutFree !== false && !cam.copies && setup === part.setups[0] && !mainSetups(part.setups)[1] && !(part.holding || []).some((h) => h.kind === 'vise' && h.setup === setup.name);
  // with cuts to leave out it is planned again, faster: the bar goes on from where it is
  let from = 0, size = o.partial || o.few !== false ? 0.6 : 0.97;
  const tell = (share, words) => say(from + size * share, words);
  // (each half is planned by itself, and once more without any clamps where the second places are looked for: the bar goes on through all of it)
  let tools = named.tools;
  const planWith = (cam, say, n = 0, part1 = part, setup = part1.setups.find((s) => s.name === out.setup)) => (cam.second ? planMoved((held, half = {}) => { const k = n; n += 1; return planPart(part1, setup, placed.bounds, tools, { ...cam, held, half }, block, (share, words) => say(Math.min(1, (k + share) / (cam.second.at ? 2.3 : 3.3)), words), o.piece); }, cam.held, cam.second, { res: part1, setup, part: placed.bounds, size: o.clamps.size, mm: part.units === 'mm' }) : planPart(part1, setup, placed.bounds, tools, cam, block, say, o.piece));
  const planned = () => planWith(cam, tell), plate = !!cam.copies && cam.copies.way === 'plate';
  let plan;
  const began = spent();
  if (o.clamps && plate) { if (o.clamps.at) cam.held = o.clamps.at.map(([x, y]) => ({ x, y, z: 0, w: o.clamps.size[0], d: o.clamps.size[1], h: o.clamps.size[2] })); else cam.place = o.clamps.size; } else if (o.clamps) {
    const given = halfway && o.clamps.at, on = stockFor(placed.bounds, block);
    let r = given ? { list: given.map(([x, y]) => clampOn(x, y, o.clamps.size, on)) } : holdBlock(o.clamps, { bounds: placed.bounds, stock: stockFor(placed.bounds, block), mm: part.units === 'mm', reach: reachOf, room: ringed ? roomFor(placed.bounds) : null, plan: (held) => { cam.held = held; return planned(); } });
    if (r.error && halfway) { cam.held = []; const list = firstPlaces({ block: stockFor(placed.bounds, block), part: placed.bounds, size: o.clamps.size, mm: part.units === 'mm' }, planned()); if (list) r = { list }; }
    if (r.error) { Object.assign(out, { errors: [r.error], need: r.need }); return out; }
    cam.held = r.list;
    if (halfway) { cam.second = { at: (o.clamps.second.at || []).length ? o.clamps.second.at : null }; r.plan = planned(); if (r.plan.second) cam.second = { at: r.plan.second.map((c) => [c.x, c.y]) }; }
    plan = r.plan;
  }
  plan ||= planned();
  // was: the cuts as they were in another block, or with other sizes: what was chosen for them goes along
  if (o.was && Object.keys(cam.over).length) {
    const r = carryOver(cam.over, o.was, plan.cuts.filter((c) => c.key));
    if (tight) for (const [key, v] of Object.entries(cam.over)) if (/^size /.test(key)) r.over[key] = v;       // (the last cuts are put in later)
    if (JSON.stringify(r.over) !== JSON.stringify(cam.over)) { cam.over = r.over; plan = planned(); }
    for (const name of new Set(r.lost)) out.warnings.push(`${name} was left out, and is not found any more. All that is there now is cut: look at the list of cuts`);
    out.over = { ...cam.over };          // (what is left out below, as no tool here makes it, is nobody's choice)
  }
  // partial: a cut that can't be made is left out and named, and the rest is planned again without it. A chamfer that can't be cut is never a reason to make nothing
  const leaves = (c) => c.error && !c.skip && c.key && (o.partial || c.leave);
  const made = { ...cam.over };
  let whole = null;
  for (let n = 0; n < 6 && plan.cuts.some(leaves); n++) {
    // (with nothing but the tools that were named: what would make it)
    if (named.only && !whole) { tools = named.whole; whole = new Map(planWith({ ...cam, over: made }, () => {}).cuts.filter((c) => c.tool && !c.error).map((c) => [c.key, c.tool])); tools = named.tools; for (const [key, t] of [...whole]) { const other = key.replace(/^(drill|bore) /, (_all, w) => (w === 'drill' ? 'bore ' : 'drill ')); if (!whole.has(other)) whole.set(other, t); } }
    for (const c of plan.cuts) if (leaves(c)) { cam.over[c.key] = { ...cam.over[c.key], skip: true }; out.warnings.push(`Not made: ${c.title}: ${c.error.replace(/, or skip this too$/, '')}${named.only && whole.has(c.key) ? `. ${wouldDo(whole.get(c.key))}` : ''}`); }
    from += size;
    size = (0.97 - from) / 2;
    plan = planned();
  }
  if (o.way === 'mill' || o.way === 'drills') plan = holesBy(o.way);
  let unheld = new Map();
  if (tight) hold(cam.over);
  const had = o.timed ? specialIn(plan, cam.over, cam.out === 'dp') : [];
  const holdable = !o.piece || !!o.standing, how = { mat: forced(MATERIALS[cam.material] || MATERIALS.aluminum, cam.machine.force || 1), limit: cam.maxRpm, spindle: cam.spindle, machine: cam.machine, out: cam.out, standing: o.standing || null, finished: o.finished || 0 };
  // fewer tools, where that is done sooner with the changes counted in; not after a planning that was very much work: each try is another one
  // (one that has to be fetched is looked at also when it is the only one, and where changes take no time)
  const used = new Set(plan.cuts.filter((c) => !c.skip && c.tool).map((c) => c.tool)), far = [...used].some((t) => levelOf(t) !== 'here'), swap = o.swap ?? (SWAPS === true || (SWAPS === 'levels' && named.levels));
  let why = new Map(), overNow = cam.over;
  // (what was planned before with this very part comes from the shelf: it is as much work as it was then)
  const work = Math.max(spent() - began, works.get(part) || 0);
  works.set(part, work);
  if (o.few !== false && work < SEARCH.start && (cam.machine.change >= 0.3 || far || swap) && !plan.errors.length && (used.size > 1 || far || swap)) {
    // (on a part that is much work one try can be more than all of them should: it is broken off then)
    const b = budget(Number(o.few) > 1 ? Number(o.few) : cam.second ? SEARCH.second : SEARCH.all), written = (p) => writeProgram(p, part, setup, { ...cam, out: 'ngc' });
    const lazy = !cam.second && !cam.copies, again = (over, peek = null) => { try { return planWith({ ...cam, over, lazy, peek: lazy ? giveUp(peek) : null }, b.watch); } catch (e) { if (b.broke(e)) return null; if (e instanceof GivenUp) return { given: true }; throw e; } };
    const twinOf = (again) => (over, peek) => { const p = again(over, peek); if (p && !p.given) o.twin(saidOf(p, written), saidOf(planWith({ ...cam, over }, () => {}, 0, freshPart(part)), written)); return p; };
    const trying = { change: cam.machine.change, machine: cam.machine, levels: named.levels, swap, strict: cam.machine.change < 0.3, bored: !o.way || o.way === 'few' || o.way === 'quick', say: (q, n) => say(from + size + (0.97 - from - size) * q, `Trying it with fewer tools, try ${n}`), last: o.last, clock: (p) => timed(p, written(p)) };
    // (how the planner would have it where a change costs nothing, and where it costs a lot)
    const offers = cam.second || cam.copies ? [] : [0, 4].map((k) => (over) => { try { return planWith({ ...cam, over, lazy, flat: true, machine: { ...cam.machine, change: Math.min(30, k * cam.machine.change) } }, b.watch); } catch (e) { if (b.broke(e)) return null; throw e; } });
    let r = fewerTools(plan, cam.over, { ...trying, offers, may: b.may, grow: () => b.grow(SEARCH.swap), again: o.twin ? twinOf(again) : again });
    // (the search knows the feeds that were planned, not yet where a cutter has to go slower for what it takes, or goes faster where there is nothing. A thin one in deep narrow places can take half as long again by that: so what was found is held against
    //  the plan it began with once more, as both will really be cut)
    if (r.plan !== plan && !named.levels && holdable && trying.clock(r.plan).minutes > 10) {
      const really = (p) => { const q = { ...p, cuts: p.cuts.map((c) => ({ ...c, at: c.at.map((e) => ({ ...e })) })) }; easeCuts(q, how); quickenCuts(q, how); return totalOf(q, trying.clock(q), trying); };
      if (really(r.plan) > really(plan) + 0.05) r = { ...r, plan, over: cam.over, saved: 0, minutes: 0 };
    }
    // the same from the other end: the program as it would be with all tools at hand, and what it needs of those that have to be fetched is tried without: what was picked cut by cut, the near one first, can take longer than that
    const total = named.levels ? totalOf(r.plan, trying.clock(r.plan), trying) : 0, nearest = named.levels ? Math.min(...tools.map((t) => fetchOf(t, cam.machine) || Infinity)) : Infinity;
    if (!(o.job || {}).first && total > cam.machine.change + nearest) {
      const mine = tools, must = [...r.why].filter(([, q]) => q.needed).length ? r.plan.cuts.filter((q) => !q.skip && q.tool && (r.why.get(q.tool.tool) || {}).needed).map((q) => q.tool) : [];
      tools = named.blind(new Set(r.plan.cuts.filter((c) => c.tool).map((c) => c.tool.tool)));
      const over = cam.over, from = planWith({ ...cam, over }, () => {}), least = from.errors.length ? Infinity : trying.clock(from).minutes + cam.machine.change + [...new Set(must)].reduce((n, t) => n + fetchOf(t, cam.machine), 0), c = budget(cam.second ? SEARCH.second : SEARCH.all);
      if (least < total - 0.05) {
        const anew = (over, peek = null) => { try { return planWith({ ...cam, over, lazy, peek: lazy ? giveUp(peek) : null }, c.watch); } catch (e) { if (c.broke(e)) return null; if (e instanceof GivenUp) return { given: true }; throw e; } }, s = fewerTools(from, over, { ...trying, most: 12, may: c.may, grow: () => c.grow(SEARCH.swap), again: o.twin ? twinOf(anew) : anew });
        if (totalOf(s.plan, trying.clock(s.plan), trying) < total - 0.05 && !lessGood(s.plan, r.plan)) { s.minutes = r.minutes + total - totalOf(s.plan, trying.clock(s.plan), trying); s.saved = 0; r = s; }
      }
      tools = mine;
    }
    ({ plan, why, over: overNow } = r);
    if (tight) cam.over = overNow;
    if ((r.saved > 0 || (named.levels && r.minutes > 0.05)) && !cam.way) out.fewer = { changes: r.saved, minutes: r.minutes };
  }
  if (tight) { hold(cam.over); overNow = cam.over; }
  // (where its holder would hit something and the tool can't stick out that far: a longer one, when there is one)
  if (!plan.errors.length) {
    const b = budget(cam.second ? SEARCH.second : SEARCH.swap), anew = (over) => { try { return planWith({ ...cam, over }, b.watch); } catch (e) { if (b.broke(e)) return null; throw e; } };
    const longer = otherTools(plan, overNow, { again: anew, own: new Set(Object.entries(o.over || {}).filter(([, v]) => v && v.tool).map(([key]) => key)), less: lessGood });
    plan = longer.plan;
    if (tight && longer.over !== overNow) { cam.over = longer.over; hold(cam.over); }
  }
  if (o.timed) out.special = [...new Set([...had, ...specialIn(plan, cam.over, cam.out === 'dp')])];
  if (o.block && plan.stock.own) plan.errors.push('The part does not fit in the block');
  // (more tools of the library than there are free numbers: without them, then)
  const given = named.number(plan, plan.cuts.filter((c) => !c.skip), out);
  if (!given && named.only && !withoutLib(o.job)) { out.errors.push('The tools named for this job have no number yet, and none is free: delete tools in the table that you don\'t use'); return out; }
  if (!given) return { ...makeProgram(part, { ...o, tools: o.tools.filter((t) => !(t.tool >= NO_NUMBER)), job: withoutLib(o.job) }, say) };
  why = given.why(why);
  if (tight && !plan.errors.length) {
    const r = splitCuts(plan, tight, { over: o.over, measure: !!o.measure, sized: o.sized || null, mm: part.units === 'mm', copies: !!plan.copies, halves: !!plan.second, why: unheld });
    out.sizes = r.sizes; out.warnings.push(...r.warnings); plan.errors.push(...r.errors); Object.assign(out, r.ends ? { stop: true } : r.stop && !o.sized ? { mayStop: true } : {});
  }
  finerCuts(plan);
  // the last look at what each cutter has to take (part_load.js). Where it is not known what earlier programs left, nothing is said of it
  if (holdable) {
    easeCuts(plan, how);
    // (less way through the air: part_travel.js)
    shortWays(plan, how);
    lowWays(plan, how);
    // (and faster where there is nothing to cut, or next to nothing: part_quicken.js)
    if (o.steady !== true) quickenCuts(plan, { ...how, slices: o.steady !== 'slices' });
  }
  if (!o.asPlanned) slowInTime(plan, { accel: cam.machine.accel });
  const cuts = plan.cuts.filter((c) => !c.skip), many = (c) => (plan.copies && !c.once ? plan.copies.count : 1);
  // (all of it left out, as no tool here cuts any of it: that is said, with why. For another side of a part there is nothing then)
  const lost = o.piece ? [] : out.warnings.filter((w) => /^Not made: /.test(w)).map((w) => w.slice(10));
  if (!cuts.length && !plan.errors.length && lost.length && !plan.blocked) plan.errors.push(`None of it can be cut with the tools here. ${lost[0]}`, ...lost.slice(1, 5));
  // (nothing can be cut, and yet something is left: that is said besides)
  const stays = plan.errors.length ? [] : plan.left.filter((q) => !q.small && !q.clamp);
  if (stays.length) out.stays = stays.length;
  if (!cuts.length && !plan.errors.length && !plan.blocked) out.warnings.push(...stays.map((q) => q.text));
  if (!cuts.length && !plan.errors.length) plan.errors.push(...(plan.blocked ? plan.warnings.filter((w) => /\bclamps?\b/.test(w)).slice(0, 4) : ['There is nothing to cut from this side']));
  Object.assign(out, { errors: [...new Set(plan.errors)], warnings: [...out.warnings, ...plan.warnings], cuts: cuts.map((c) => ({ title: c.title, ...(c.key ? { key: c.key } : {}), count: c.at.length * many(c), tool: numberOf(c), rpm: c.rpm, feed: c.feed, z: Math.min(...c.at.map((p) => p.z)), notes: c.notes })) });
  out.list = { cuts: plan.cuts.filter((c) => c.key).map((c) => ({ key: c.key, title: c.title, kind: c.kind, n: c.at.length, z: Math.min(...c.at.map((p) => p.z ?? Infinity)), tool: numberOf(c), ...sizeOf(c), rpm: c.rpm || 0, feed: c.feed || 0, skip: !!c.skip, ...(c.skip ? { at: c.at.slice(0, 60).map((p) => [p.x, p.y].map((v) => +v.toFixed(4))) } : {}), must: !!c.must || c.kind === 'spot', group: speedKind(c.kind, !!c.light), ...(c.plain && c.plain() ? { plain: true } : {}), ...(c.mine ? { mine: true } : {}), ...(c.plan ? { plan: c.plan } : {}),
    choices: choicesOf(c, tools), options: optionsOf(c), ...(c.tap && c.kind === 'thread' ? { tap: c.tap, thread: c.title.replace(/^THREAD MILL /, '') } : {}), notes: [...c.notes].slice(0, 4), ...(c.skip && c.error ? { error: c.error } : {}) })), holes: holeSizes(plan.holes || []), ...(plan.ground ? { tools: sticksOf(plan.cuts, plan.ground, part.units === 'mm').filter((t) => t.tool < NO_NUMBER) } : {}) };
  if (out.sizes) out.list.tight = { sizes: out.sizes, ...(out.stop ? { stop: true } : {}), ...(out.mayStop ? { mayStop: true } : {}), ...(o.sized ? { last: true } : {}) };
  // (what goes on after the clamps are moved is one and the same cut, with one tool and one speed)
  if (plan.second) { const seen = new Map(); out.list.cuts = out.list.cuts.filter((c) => { const q = seen.get(c.key); if (!q) { seen.set(c.key, c); return true; } q.notes = [...new Set([...q.notes, 'goes on when the clamps are moved'])]; q.n = Math.max(q.n, c.n); return false; }); }
  // whatever stays uncut is said, with its place; what a round cutter leaves in a corner is no reason to make nothing
  const left = plan.errors.length ? [] : plan.left;
  if (o.leave && !o.partial && (left.some((q) => !q.small && !q.clamp) || cuts.some((c) => c.lacks))) out.leaves = true;
  for (const q of left) (q.small || q.clamp || o.partial || o.leave ? out.warnings : out.errors).push(q.text);
  // (thinner than the map of heights has cells, and still metal: worked out from where the cutter may go)
  const rests = plan.errors.length || left.some((q) => !q.small) ? [] : (plan.rests || []).sort((a, b) => b.by - a.by), mm1 = part.units === 'mm', len1 = (v) => (v * (mm1 ? 25.4 : 1)).toFixed(mm1 ? 2 : 3);
  if (rests.length) { const [q] = rests; out.warnings.push(`${len1(q.by)} stays uncut at X${len1(q.x)} Y${len1(q.y)}, ${len1(q.w)} × ${len1(q.h)} wide${rests.length > 1 ? ` and at ${rests.length - 1} more place${rests.length > 2 ? 's' : ''}` : ''}: T${q.tool} can go no lower there`); }
  for (const c of cuts) if (c.beside) out.warnings.push(c.beside);
  const far1 = (v) => (part.units === 'mm' ? `${+(v * 25.4).toFixed(1)} mm` : `${+v.toFixed(2)} in`), thin = new Map(cuts.filter((c) => c.tool).map((c) => [c.tool.tool, thinWords(c, out.list.tools || [], far1)]).filter(([n, says]) => says && !out.warnings.some((w) => w.includes(`T${n} has to reach`))));
  out.warnings.push(...thin.values());
  for (const t of out.list.tools || []) if (t.short && !thin.has(t.tool) && tooShort(t.short)) out.warnings.push(shortWords(t, far1));
  for (const c of cuts) if (c.lacks) (o.partial || o.leave ? out.warnings : out.errors).push(`${ofPocket(c.title).replace(/^WALLS OF |^FINISH THE /, '')}: ${c.lacks}`);
  if (plan.lowered) out.lowered = true;
  if (o.heights && plan.now) { out.heights = heightsOf(plan); out.uncut = left.filter((q) => !q.small && !q.clamp).flatMap((q) => q.places || []).concat(rests.map((q) => ({ ...q, much: q.by })));
    // (what is no fault, and COMPARE sees it: a ball's radius all along the foot of a curved face, and the drill's size under the depth that is reamed)
    out.known = [...(plan.errors.length ? [] : plan.feet || []),
      ...plan.cuts.filter((c) => c.kind === 'ream' && !c.skip && !c.error).flatMap((c) => c.at.filter((p) => p.short > 0.005).map((p) => ({ x0: p.x - c.d / 2, y0: p.y - c.d / 2, w: c.d, h: c.d, by: p.short, ream: true })))].map((q) => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(4) : v])));
  }          // (whether another side takes that: checked() in part_left.js)
  if (o.paths) out.paths = cuts;          // (where every cutter goes, to be held against the vise's jaws: part_whole.js)
  if (plan.held && plan.held.length) out.clamps = plan.held;
  if (plan.second) out.second = plan.second;
  if (plan.ring) { const { far, out: _out, box, ...ring } = plan.ring; out.ring = ring; }
  if (o.clamps && o.clamps.second && cam.copies) out.warnings.push('With several parts at once the clamps stay where they are');
  if (plan.need) out.need = plan.need;
  if (out.errors.length) return out;
  plan.sticks = out.list.tools;
  Object.assign(out, named.loads(plan, cuts.filter((c) => c.at.length), cam, why, given, out, (c) => !!(o.over && o.over[c.key] && o.over[c.key].tool === c.tool.tool)));
  say(0.98, 'Writing the program');
  if (plan.copies) Object.assign(out, { copies: plan.copies, block: { min: plan.stock.min, max: plan.stock.max }, room: plan.room });
  const text = writeProgram(plan, part, setup, cam), long = tooLong(text, cam.out, plan.copies);
  if (o.clock) out.clock = timesOf(cam.out === 'ngc' ? text : writeProgram(plan, part, setup, { ...cam, out: 'ngc' }), cam.machine);
  if (long) { out.errors.push(long); return out; }
  if (o.timed) out.takes = totalOf(plan, timed(plan, cam.out === 'ngc' ? text : writeProgram(plan, part, setup, { ...cam, out: 'ngc' })), { change: cam.machine.change, machine: cam.machine });
  out.program = text;
  out.tools = [...new Set(cuts.map((c) => c.tool.tool))];
  out.ok = true;
  return out;

  /** other tools where a tight size asks for them (part_tight.js), and planned again with those */
  function hold(over) {
    const mine = o.over || {};
    for (let n = 0; n < 3 && !plan.errors.length; n++) {
      const r = toolsWanted(plan, tight, over, mine);
      unheld = r.why;
      if (!r.changed) return;
      const p = planWith({ ...cam, over: r.over }, () => {});
      if (p.errors.length) { unheld = new Map([...unheld, ...plan.cuts.map((c) => [c.key, p.errors[0]])]); return; }
      over = r.over;
      cam.over = over;
      plan = p;
    }
  }
  /** the plain holes all with one end mill, the one with which the program is done soonest, or each size with its drill, as somebody wants it */
  function holesBy(way) {
    const own = new Set(Object.entries(cam.over).filter(([, v]) => v.tool || v.skip).map(([key]) => key)), over = cam.over;
    if (way === 'drills') {
      const bored = plan.cuts.filter((c) => c.kind === 'bore' && /^drill /.test(c.key || '') && !own.has(c.key));
      if (bored.length) { cam.over = { ...over, ...Object.fromEntries(bored.map((c) => [c.key, { ...over[c.key], mill: false }])) }; return planned(); }
      return plan;
    }
    let best = null;
    for (const { cuts, tools: mills } of plan.errors.length ? [] : holeWays(plan, { change: cam.machine.change, machine: cam.machine, own, all: true })) {
      const next = { ...over, ...Object.fromEntries(cuts.map((c, i) => [c.key, { ...over[c.key], tool: mills[i].tool }])) }, p = planWith({ ...cam, over: next }, () => {});
      if (p.errors.length || lessGood(p, plan)) continue;
      const total = totalOf(p, timesOf(writeProgram(p, part, setup, { ...cam, over: next, out: 'ngc' }), cam.machine), { change: cam.machine.change, machine: cam.machine });
      if (!best || total < best.total - 0.05) best = { p, next, total };
    }
    if (!best) return plan;
    cam.over = best.next;
    return best.p;
  }
}

/** "T434, Q drill, would make it" */
const wouldDo = (t) => `${t.tool >= NO_NUMBER ? '' : `T${t.tool}, `}${String(t.comment).replace(/\[[^\]]*\]/g, '').split(/[,(]/)[0].trim()}${t.tool >= NO_NUMBER ? ' out of the library' : ''}, would make it`;
/** a job without the tools of the library */
const withoutLib = (job) => { const first = ((job || {}).first || []).filter((q) => Number.isInteger(q) && q < NO_NUMBER); return first.length ? { ...job, first } : undefined; };
/**
 * The tools a program is planned with, and what is said of them after it: {tools: the list to plan with (part_shortlist.js), levels: does it matter where they are, only, whole: with only, all the others too,
 * blind(keep): the same tools for a planning as if all were at hand, number(plan, cuts, out): gives those of the library numbers -> {take, said(text), why(map)} or null: there are not enough, loads(plan, cuts, cam, why, given, out, own) -> load, take, places}
 */
export function toolsFor(o) {
  const { first = [], only = false } = o.job || {}, want = new Set(first), hand = new Set(Object.values(o.over || {}).map((v) => Number(v && v.tool)).filter((n) => n > 0));
  const all = toolsInOrder(o.tools, parseToolCommentProfile).map((t) => (want.has(t.tool) || (t.lib && want.has(t.lib)) ? { ...t, named: true } : t)), some = only && want.size ? all.filter((t) => t.named || hand.has(t.tool)) : all;
  const tools = shortlist(some, hand), far = all.some((t) => levelOf(t) !== 'here');
  tools.exact = tools.uneven || o.swap === true || (o.swap === undefined && SWAPS === true);
  return {
    tools, levels: tools.uneven, blind: (keep) => allAtHand(tools, keep), only: some !== all, get whole() { return shortlist(all, hand); },
    number(plan, cuts, out) {
      // (no program, no numbers: then its tools are said by what they are)
      const used = [...new Map(cuts.filter((c) => c.tool).map((c) => [c.tool.tool, c.tool])).values()], r = plan.errors.length ? { take: [], names: new Map() } : numbersFor(used, o.free, all);
      if (!r) return null;
      if (all.some((t) => t.tool >= NO_NUMBER)) { renumber(plan, r.names); out.warnings = out.warnings.map((w) => withNumbers(w, r.names)); }
      return { take: r.take, said: (w) => withNumbers(w, r.names), why: (map) => new Map([...map].map(([n, q]) => [r.names.get(n) ?? n, q])) };
    },
    loads(plan, cuts, cam, why, given, out, own) {
      const load = loadOf(cuts, { machine: cam.machine, why, all, own }), many = tooMany(load, cam.machine);
      if (many) out.warnings.push(many.warning);
      if (far) plan.load = load;                  // (its program says it at its head)
      return { load, ...(given.take.length ? { take: given.take } : {}), ...(many ? { places: many.places } : {}) };
    },
  };
}

/** all that a plan says, as text: its program, and what it leaves, warns of and can't do */
export const saidOf = (p, written) => { let text; try { text = written(p); } catch (e) { text = `can't be written: ${e.message}`; } return [text, ...p.errors, ...(p.left || []).map((q) => q.text), ...p.warnings, ...p.cuts.map((c) => `${c.key} ${c.skip ? 'left out' : ''} ${c.tool ? c.tool.tool : 0} ${[c.error, c.lacks, c.rubs, ...c.notes].filter(Boolean).join('; ')}`)].join('\n'); };

/** the piece as a plan leaves it, over its block: {lo, span, w, h, z: heights, bottom} in the setup's program */
function heightsOf(plan) {
  const { min, max } = plan.now, cell = Math.max(max[0] - min[0], max[1] - min[1]) / 500, w = Math.max(1, Math.round((max[0] - min[0]) / cell)), h = Math.max(1, Math.round((max[1] - min[1]) / cell));
  const g = { nx: w, ny: h, cx: (max[0] - min[0]) / w, cy: (max[1] - min[1]) / h, X0: min[0], Y0: min[1] };
  const z = stampCuts(new Float32Array(w * h).fill(max[2]), g, plan.whole || plan.cuts, max[2]), b = plan.ring && plan.ring.box;
  // (cut free by a ring: what stands outside of the part then, tabs and rim, goes with the block)
  if (b) for (let i = 0; i < z.length; i++) { const [x, y] = [min[0] + (i % w + 0.5) * g.cx, min[1] + (Math.floor(i / w) + 0.5) * g.cy]; if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && plan.ring.out(x, y)) z[i] = min[2] - 0.02; }
  return { lo: [min[0], min[1], min[2] - 0.25], span: [max[0] - min[0], max[1] - min[1], max[2] - min[2] + 0.25], w, h, z, bottom: min[2], ...(plan.ends ? { ends: plan.ends } : {}), ...(plan.others ? { others: plan.others } : {}) };         // (ends, others: walls and holes that are left to a later side. When that does not get to them, all is planned again without)
}

/**
 * The programs of all the sides a part needs, in their order: each is for the piece as those before it leave it.
 * o: as makeProgram() has it, for the first one; the block is the first one's too
 * -> {ok: all of them are made, programs: [{...what makeProgram() gives, name, face, side: 'Front', stand: how the part stands for it,
 *     block: {min, max} in its own program}], never: what no side gets to, in words, or '', block: the first setup's,
 *     check: {done, words, left: [{text, at, size, side}]}: what is still uncut when all of them are done, and why (part_left.js)}
 * Each is planned to stand by itself, and goes as deep as the part is open there. Where metal stays like that, as another side makes the room behind a wall, that is left to those that come after it (part_ends.js).
 * One part at a time: copies are left aside. A side whose program can't be made is in the list with its errors, and the others do without it.
 */
export function makeAll(part, o = {}, say = () => {}) {
  part = { ...withoutGrooves(part), everySide: true };
  const first = part.setups[0], name = o.name || 'PART', bounds = boundsIn(part, first), block = stockFor(bounds, o.block || null);
  let shop = { tools: o.tools, free: o.free, job: o.job };
  // what a side took out of the library has a number for the sides after it, and that one is not free any more
  const taken = (p) => { const got = new Map((p.take || []).map((q) => [q.lib, q.tool])), gone = new Set(got.values()); if (got.size) shop = { tools: shop.tools.map((t) => { if (!got.has(t.lib)) return t; const { lib, ...rest } = t; return { ...rest, tool: got.get(lib), level: 'reserve' }; }), free: (shop.free || []).filter((n) => !gone.has(n)), job: shop.job && { ...shop.job, first: (shop.job.first || []).map((q) => got.get(q) ?? q) } }; return p; };
  const nothing = (p) => !p.ok && p.errors[0] === 'There is nothing to cut from this side', given = part.setups.slice(1).map((s) => s.face);
  /** a side's program; when metal stays: the same once more, with the room behind walls left to the sides after it, if less stays then */
  const better = (part, o, after, say) => {
    const alone = makeProgram(part, o, say);
    if (!alone.stays || !after().length) return alone;
    const p = makeProgram(part, { ...o, after: after() }, say);
    return p.ok && p.heights && (p.heights.ends || p.heights.others) && (!alone.ok || (p.stays || 0) < alone.stays) ? p : alone;
  };
  const one = { ...taken(better(part, { ...o, copies: null, heights: true }, () => sidesNeeded(part, [first.face], { given }).sides.map((s) => s.face), (share, words) => say(share / 2, words))), name, face: first.face, side: sideOf(first, first.face), stand: '', block: { min: block.min, max: block.max } };
  if (!one.ok && !nothing(one)) return { ok: false, programs: [one], never: '', block };
  const mills = (o.tools || []).filter((t) => /end mill|\[BALL\]/i.test(t.comment || '')).map((t) => t.diameter), is = afterFirst(part, first, one.heights, block, Math.min(0.125, ...mills) / 2);
  const { sides, never } = sidesNeeded(part, [first.face], { given, over: is.needed }), programs = one.ok ? [one] : [], done = [one], all = { ...part, setups: [first] };
  sides.forEach(({ face }, n) => {
    const setup = part.setups.find((s) => s.face === face) || { name: sideOf(first, face).toLowerCase(), face, origin: 'corner' }, other = face === is.face;
    all.setups.push(setup);
    const mine = other ? stockIn(all, first, setup, is.block) : boundsIn(part, setup);
    const piece = !other ? done.map((p) => ({ ...p.heights, setup: p.setup })) : is.left || (one.list && one.list.cuts.some((c) => c.skip)) ? one.heights : null;
    const made = taken(better(all, { ...o, ...shop, copies: null, clamps: null, over: {}, block: other ? { min: mine.min, max: mine.max } : null, setup: setup.name, name: nameFor(name, sideEnd(first, face), o.out === 'dp' ? 'dp' : 'ngc'), piece, partial: o.partial || (other && is.left), heights: true }, () => sides.slice(n + 1).map((s) => s.face),
      (share, words) => say(0.5 + (n + share) / sides.length / 2, words)));
    if (made.ok) done.push(made); else all.setups.pop();
    if (!nothing(made)) programs.push({ ...made, name: nameFor(name, sideEnd(first, face), o.out === 'dp' ? 'dp' : 'ngc'), face, side: sideOf(first, face), stand: standWords(first, face, mine.max.map((v, i) => v - mine.min[i]), part.units === 'mm'), block: { min: mine.min, max: mine.max } });
  });
  // the whole piece after the last one. What stays is said, whoever only reads the programs' own warnings finds it there
  const ok = programs.length > 0 && programs.every((p) => p.ok), words = neverWords(never), way = { first, never: words, holdings: programs.map((p) => ({ face: p.face, side: p.side, setup: all.setups.find((s) => s.face === p.face), made: p, opposite: p.face === is.face })) };
  const maps = done.filter((p) => p.ok && p.heights).map((p) => ({ ...p.heights, setup: all.setups.find((s) => s.name === p.setup) })), check = checked(ok ? leftOfWhole(all, first, block, maps) : { places: [], cell: 0 }, way, all, first, part.units === 'mm');
  if (ok && check.left.length && !programs.some((p) => p.warnings.some((w) => /^Not made: |stays uncut|leaves its radius/.test(w)))) programs[programs.length - 1].warnings.push(`Not all of it is made: ${check.left[0].text}`);
  return { ok, programs, never: words, block: { min: block.min, max: block.max }, check };
}

/** What the material needs goes into the notes of a program that was made: once, whichever way it was made. out: what makeProgram() gives; o: what it was asked with. The materials without a line of their own change nothing */
function noted(out, o) {
  const used = new Set((out.cuts || []).map((c) => c.tool));
  const tools = (o.tools || []).filter((t) => used.has(t.tool)).map((t) => ({ ...t, comment: t.comment || '', profile: t.profile || parseToolCommentProfile(t.comment, t.diameter) }));
  const notes = used.size ? materialNotes(o.material, tools.map((t) => ({ tool: t.tool, use: toolUse(t), hss: edgeOf(t) === 'hss' })), (o.machine || {}).coolant) : [];
  // (of several at once the first two lines say how many and how they are held)
  if (notes.length) out.warnings.splice(out.copies || out.nest ? 2 : 0, 0, ...notes);
  return out;
}
