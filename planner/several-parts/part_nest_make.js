// part_nest_make.js - one program for different parts out of one plate. Each part is planned alone, as one in a plate that goes on round it, so that
// all its cuts stay within what is cut round it; then they are laid out by that (part_nest.js) and one program does them all, each tool every
// part before the next one comes in. For makeProgram() in part_make.js, which has the same answer for one part. No page here.
import { ofPocket } from '../pockets/pocket_name.js';
import { planPart, writeProgram, cleanCam } from '../part_program.js';
import { placePart, freshPart } from '../part_geom.js';
import { shortest } from '../part_cam.js';
import { reachOf, tooLong, clampPlate } from './part_copies.js';
import { tabsOf, tabPair } from '../outside/part_outline.js';
import { ROOM, boxOf } from '../holding/part_clamps.js';
import { fewerTools, timesOf } from '../other-ways/part_fewer.js';
import { sticksOf } from '../tools/part_reach.js';
import { sidesNeeded, sideOf } from '../sides/part_sides.js';
import { holeSizes, carryOver } from '../read-program/part_cuts.js';
import { sizeOf, numberOf, budget, saidOf, SEARCH, SWAPS, toolsFor } from '../part_make.js';
import { choicesOf, optionsOf } from '../tools/part_shortlist.js';
import { levelOf, NO_NUMBER } from '../other-ways/part_cost.js';
import { speedKind } from '../speeds-and-feeds/machine_time.js';
import { cleanNest, partsOf, namesOf, nestWords, sidesSaid, layOut, boxesOf, cutAt, runsOf, together, RIM, LEAST, MOST } from './part_nest.js';

const FAR = 4;                     // a part is planned as if the plate had no end near it
const WIDE = 0.03;                 // the plate's top is milled off a little further than the cutters reach
const HELD = ROOM + 0.52 + WIDE;   // the rim where clamps stand, besides what the cutters reach
const SAME = 0.002;                // parts and plates of one thickness

/** an error of one part as it is meant in a plate, which nobody can make shorter */
const inPlateSaid = (e) => e.replace(/The block goes on too far outside the slot's open end.*$/s, 'It is open at the part\'s edge, and in a plate the cutter can\'t get in there. Make this part out of a block of its own');

/** the cutters that go round all of them, the first one that is tried first: a wide one is much sooner done, a thin one takes less plate */
const CUTTERS = (T) => (T < 0.2 ? [0.25] : T < 0.3 ? [0.375, 0.25] : [0.5, 0.375, 0.25]);
/** what planHoles() asks of a plate (createPlate() in part_copies.js), for a part w x h with a slot of its own round it, made with such a cutter. all: the plate as it is to be faced, once that is known */
const plateFor = (w, h, cutter, all = null) => ({
  cutter,
  tabs(p, D) { const width = Math.max(0.12, Math.min(0.25, 0.2 * Math.min(w, h))); return tabsOf(p, width, tabPair(p.box, width, D / 2)); },
  settle: () => all || { stock: { x0: -FAR, y0: -FAR, x1: w + FAR, y1: h + FAR }, box: { x0: 0, y0: 0, x1: w, y1: h }, guard: null },
});

/**
 * res: what the engine makes of a plate's Python (plate() in mill.py); o: makeProgram()'s, with nest: how many of each and the plate (part_nest.js), and
 * own: for each part null, or what was changed in the cuts of its own program: {over, was: the list of its cuts}.
 * named: toolsFor() in part_make.js: the tools to plan with, and what is said of them
 * -> what makeProgram() gives, and nest: the same with the places, to be kept with the program; block: the plate; sides: [{i, name, sides}] of the parts
 *    that are refused because they have work on another side
 */
export function makeNest(res, o = {}, say = () => {}, named = toolsFor(o)) {
  const cam = cleanCam({ ...o, name: o.name || 'PLATE' }, 'PLATE', o.maxRpm || 0), asked = cleanNest(o.nest), mm = res.units === 'mm', k = mm ? 25.4 : 1;
  const out = { ok: false, program: '', kind: cam.out, setup: res.setups[0].name, errors: [], warnings: [], tools: [], cuts: [] }, no = (...why) => { out.errors.push(...new Set(why)); return out; };
  const subs = partsOf(res), names = namesOf(subs.map((s) => s.name));
  if (!asked || asked.parts.length !== subs.length) return no('How many of each part? The numbers don\'t belong to these parts');
  const live = subs.map((_s, i) => i).filter((i) => asked.parts[i].count > 0), total = live.reduce((n, i) => n + asked.parts[i].count, 0);
  if (!live.length) return no('How many of each part? There is none to make');
  if (total > MOST) return no(`${total} parts are too many for one program: ${MOST} at most`);
  const text = (v) => String(+(v * k).toFixed(mm ? 1 : 3)), fine = (v) => (mm ? Math.round(v * 25400) / 25400 : Math.round(v * 1e4) / 1e4), nice = (v) => (mm ? Math.ceil(v * 25.4 - 1e-6) / 25.4 : Math.ceil(v * 20 - 1e-6) / 20);
  const { tools } = named;
  const boxes = subs.map((s) => placePart({ ...s, edges: [] }, s.setups[0], 'inch').bounds), size = boxes.map((b) => [b.max[0], b.max[1]]), thick = boxes.map((b) => -b.min[2]);

  // one plate has one thickness: what most of them have, when none was typed
  const often = [...live].sort((a, b) => live.filter((i) => Math.abs(thick[i] - thick[b]) < SAME).length - live.filter((i) => Math.abs(thick[i] - thick[a]) < SAME).length || a - b)[0], T = thick[often];
  const others = live.filter((i) => Math.abs(thick[i] - T) >= SAME);
  if (others.length) return no(`Out of one plate come only parts of one thickness. ${others.map((i) => `${names[i]} is ${text(thick[i])} thick`).join(', ')}, ${live.length - others.length > 1 ? 'the others' : names[often]} ${text(T)}: make ${others.length > 1 ? 'those' : 'it'} out of another plate`);
  if (asked.thick && asked.thick < T - SAME) return no(`The plate is ${text(asked.thick)} thick, and the parts are ${text(T)}`);
  const over1 = asked.thick - T > SAME ? asked.thick - T : 0;
  // what is under a part or in its side can't be cut before it is out of the plate
  const sided = live.map((i) => { const s = subs[i], first = s.setups[0]; return { i, name: names[i], sides: sidesNeeded(s, [first.face], { given: s.made.slice(1).map((q) => q.face) }).sides.map((q) => sideOf(first, q.face).toLowerCase()) }; }).filter((q) => q.sides.length), sides = sided.filter((q) => !asked.parts[q.i].only);
  if (sides.length) { out.sides = sides; return no(...sides.map((q) => `${q.name} has work on its ${sidesSaid(q.sides)} too. Out of a plate only its top side can be made`)); }
  // (said, and kept with the plate, for the check of the cut: that looks from above, and would call such a part right)
  for (const p of asked.parts) delete p.undone;
  for (const q of sided) asked.parts[q.i].undone = q.sides;
  const undone = sided.map((q) => `${q.name}: the work on its ${sidesSaid(q.sides)} is not in this program. Do it when the part is out of the plate`);

  // ---- each part alone
  const sizeC = o.clamps ? o.clamps.size : null, tall = sizeC ? over1 + sizeC[2] : -Infinity, kept = new Map(), overOf = (over, i) => Object.fromEntries(Object.entries(over).filter(([key]) => key.startsWith(`${i}|`)).map(([key, v]) => [key.slice(String(i).length + 1), v]));
  let base = 0.02, cutter = 0;
  const planIt = (part, i, over, tell) => { const [w, h] = size[i]; return planPart(part, part.setups[0], boxes[i], tools, { ...cam, over, copies: null, nest: null, plate: plateFor(w, h, cutter), tall }, { min: [-FAR, -FAR, -T], max: [w + FAR, h + FAR, 0] }, tell); };
  const planOne = (i, over, tell) => {
    const key = JSON.stringify([i, over, cutter]);
    if (!kept.has(key)) {
      const plan = planIt(subs[i], i, over, tell), way = plan.cuts.find((c) => c.kind === 'outline');
      if (!plan.errors.length && (!way || way.skip)) plan.errors.push('The way round it is not cut, and without that it does not come out of the plate');
      kept.set(key, plan);
    }
    return kept.get(key);
  };
  /** all of them planned with one cutter round them: {plans, over: with what is left out, said, wrong} */
  const planAll = (width, room) => {
    const plans = [], over = { ...cam.over }, said = [], share = room / live.length;
    cutter = width;
    for (const i of live) {
      const tell = (q, words) => say(base + share * q, `${names[i]}: ${words.charAt(0).toLowerCase()}${words.slice(1)}`);
      let plan = planOne(i, overOf(over, i), tell);
      // partial: what can't be made is left out and named, as for one part
      for (let n = 0; (o.partial || asked.parts[i].only) && n < 6 && plan.cuts.some((c) => c.error && !c.skip && c.key); n++) {
        for (const c of plan.cuts) if (c.error && !c.skip && c.key) { over[`${i}|${c.key}`] = { ...over[`${i}|${c.key}`], skip: true }; said.push(`Not made: ${names[i]}: ${c.title}: ${c.error}`); }
        plan = planOne(i, overOf(over, i), tell);
      }
      plans[i] = plan;
      base += share;
    }
    return { plans, over, said, width, wrong: live.flatMap((i) => plans[i].errors.map((e) => `${names[i]}: ${inPlateSaid(e)}`)) };
  };

  // ---- where they lie, and all of them together
  const laid = new Map(), lostOf = [];
  const lay = (all) => {
    const outs = live.map((i) => { const r = reachOf(all[i].cuts, all[i].clear), [w, h] = size[i]; return [-r.x0, -r.y0, r.x1 - w, r.y1 - h].map((v) => (Number.isFinite(v) ? Math.max(0, v) : 0)); }), key = JSON.stringify(outs);
    if (!laid.has(key)) laid.set(key, { ...layOut(live.map((i, n) => ({ w: size[i][0], h: size[i][1], count: asked.parts[i].count, out: outs[n] })), { gap: asked.gap, edge: asked.edge, plate: asked.plate, rim: sizeC ? HELD : RIM, least: sizeC ? HELD : LEAST, fine, nice }), outs });
    return laid.get(key);
  };
  // what was changed in a part's own program holds here too. (A pocket's key is its place, and that is another one)
  [cutter] = CUTTERS(T);
  for (const i of live) {
    const own = (o.own || [])[i];
    if (!own || !Object.keys(own.over || {}).length) continue;
    const r = carryOver(cleanCam({ over: own.over }).over, own.was || [], planOne(i, {}).cuts.filter((c) => c.key));
    for (const [key, v] of Object.entries(r.over)) cam.over[`${i}|${key}`] = v;
    if (r.lost.length) lostOf.push(`${names[i]}: ${r.lost.join(', ')} was left out in its own program, and is not found here. All that is there is cut: look at the list of cuts`);
  }
  // a plate of a size of its own may be too small with the wide cutter, and not with the next one
  let first = null;
  for (const width of CUTTERS(T)) {
    const next = planAll(width, first ? 0.1 : 0.6), free = next.wrong.length ? Infinity : lay(next.plans).missing.reduce((n, q) => n + q.n, 0);
    if (!first || free < first.free) first = { ...next, free };
    if (!asked.plate || next.wrong.length || !free) break;
  }
  const { plans, over, wrong } = first;
  cutter = first.width;
  out.warnings.push(...first.said);
  /** the cuts of all plans at their places, in the order they are made */
  const inOrder = (all, l) => {
    const lists = live.map((i) => runsOf(all[i].cuts.filter((c) => !c.skip && c.at.length && c.tool))), low = cam.spindle.low, cuts = [];
    // one tool stays in one gear, whichever part it is at: that is changed by hand. (And it is one tool, though each plan has its own word for it)
    const gear = new Map(), one = new Map();
    for (const r of lists.flat()) for (const c of r.cuts) { if (!one.has(r.tool)) one.set(r.tool, c.tool); if (low && c.rpm <= low) gear.set(r.tool, Math.max(gear.get(r.tool) || 0, c.rpm)); }
    const geared = (c0) => { const c = { ...c0, tool: one.get(c0.tool.tool) }, g = gear.get(c.tool.tool); if (!g || c.rpm <= low) return c; const f = g / c.rpm; return { ...c, rpm: g, feed: c.feed * f, ...(c.plunge ? { plunge: c.plunge * f } : {}) }; };
    let at = [0, 0];
    const middle = (q) => ({ q, x: q.x + (q.turn === 90 ? -size[live[q.i]][1] : size[live[q.i]][0]) / 2, y: q.y + size[live[q.i]][q.turn === 90 ? 0 : 1] / 2 }), places = live.map((_i, n) => l.places.filter((q) => q.i === n).map(middle)), far = (n) => Math.min(...places[n].map((p) => Math.hypot(p.x - at[0], p.y - at[1])));
    for (const { of } of together(lists)) {
      const wait = [...of];
      while (wait.length) {
        const [n, run] = wait.splice(wait.reduce((b, q, j) => (far(q[0]) < far(wait[b][0]) - 1e-9 ? j : b), 0), 1)[0], i = live[n], way = shortest(places[n], at);
        way.forEach((p, m) => run.cuts.forEach((c, j) => {
          const { tell, ...rest } = cutAt(geared(c), p.q);
          cuts.push({ ...rest, title: `${names[i]}: ${c.title}`, ...(tell && !m ? { tell } : {}), ...(!j && way.length > 1 ? { ahead: `PART ${m + 1} OF ${way.length}` } : {}) });
        }));
        at = [way[way.length - 1].x, way[way.length - 1].y];
      }
    }
    return cuts;
  };
  const clearOf = (all) => Math.max(...live.map((i) => all[i].clear));
  const written = (all, l, more = {}) => ({ cuts: inOrder(all, l), errors: [], handTaps: live.flatMap((i, n) => l.places.filter((q) => q.i === n).flatMap((q) => all[i].handTaps.map((t) => ({ ...t, ...cutAt({ at: [t] }, q).at[0] })))), clear: clearOf(all), ...more });
  const setup = { ...res.setups[0], name: 'plate' };

  // fewer tools, where that is done sooner: what one part has in the spindle anyway may do for another one too
  const far = live.some((i) => plans[i].cuts.some((c) => !c.skip && c.tool && levelOf(c.tool) !== 'here')), swap = o.swap ?? (SWAPS === true || (SWAPS === 'levels' && named.levels));
  let why = new Map();
  if (!wrong.length && o.few !== false && (cam.machine.change >= 0.3 || far || swap)) {
    const b = budget(Number(o.few) > 1 ? Number(o.few) : SEARCH.second);
    const both = (all, own) => ({ all, over: own, cuts: live.flatMap((i) => all[i].cuts.map((c) => (c.key ? { ...c, key: `${i}|${c.key}` } : c))), errors: live.flatMap((i) => all[i].errors.map((e) => `${i} ${e}`)), left: live.flatMap((i) => all[i].left.map((q) => ({ ...q, of: i, text: `${i} ${q.text}` }))), lost: live.flatMap((i) => all[i].lost || []) });
    // (the cutter that goes round them stays: a wider one takes more plate)
    const fixed = Object.fromEntries(live.map((i) => [`${i}|outline`, plans[i].cuts.find((c) => c.kind === 'outline')]).filter(([key, c]) => c.key === 'outline' && !(over[key] || {}).tool).map(([key, c]) => [key, { ...over[key], tool: c.tool.tool }]));
    const bare = (next) => Object.fromEntries(Object.entries(next).flatMap(([key, v]) => (!fixed[key] ? [[key, v]] : over[key] ? [[key, over[key]]] : [])));
    const r = fewerTools(both(plans, over), { ...over, ...fixed }, { change: cam.machine.change, machine: cam.machine, levels: named.levels, swap, strict: cam.machine.change < 0.3, may: b.may, grow: () => b.grow(SEARCH.swap), say: (q, n) => say(0.8 + 0.06 * q, `Trying it with fewer tools, try ${n}`),
      again: (next) => { if (b.over()) return null; const all = [...plans]; for (const i of live) { const over1 = overOf(bare(next), i); all[i] = planOne(i, over1); if (o.twin) { const text = (p) => saidOf(p, (q) => writeProgram(q, subs[i], subs[i].setups[0], { ...cam, out: 'ngc' })), whole = planIt(freshPart(subs[i]), i, over1); o.twin(text({ ...all[i], errors: all[i].errors.filter((e) => !/^The way round it is not cut/.test(e)) }), text(whole)); } } return both(all, next); },
      clock: (p) => { const l = lay(p.all); return l.missing.length ? { minutes: 1e6, changes: 0 } : timesOf(writeProgram(written(p.all, l), res, setup, { ...cam, out: 'ngc' }), cam.machine); } });
    for (const i of live) plans[i] = r.plan.all[i];
    why = r.why;
    if (r.saved > 0 || (named.levels && r.minutes > 0.05)) out.fewer = { changes: r.saved, minutes: r.minutes };
  }

  // tools out of the library get their numbers in the order they are first used: so the plate is laid out before anything is said of them
  let given = null;
  if (!wrong.length) {
    const now = lay(plans);
    if (!now.missing.length) {
      given = named.number({ cuts: live.flatMap((i) => plans[i].cuts), errors: [], warnings: [] }, inOrder(plans, now), out);
      if (!given && (o.job || {}).only && !o.job.first.some((q) => Number.isInteger(q) && q < NO_NUMBER)) return no('The tools named for this job have no number yet, and none is free: delete tools in the table that you don\'t use');
      if (!given) return makeNest(res, { ...o, tools: o.tools.filter((t) => !(t.tool >= NO_NUMBER)), job: o.job && { ...o.job, first: (o.job.first || []).filter((q) => Number.isInteger(q) && q < NO_NUMBER) } }, say);
      why = given.why(why);
      for (const i of live) for (const k of ['warnings', 'left']) plans[i][k] = plans[i][k].map((q) => (k === 'left' ? { ...q, text: given.said(q.text) } : given.said(q)));
    }
  }

  // ---- what is said of them
  const cutsOf = (i) => plans[i].cuts.filter((c) => !c.skip), row = (i, c, title = `${names[i]}: ${c.title}`, key = `${i}|${c.key}`, n = asked.parts[i] ? asked.parts[i].count : 1) => ({ key, title, kind: c.kind, n: c.at.length * n, z: Math.min(...c.at.map((p) => p.z ?? Infinity)), tool: numberOf(c), ...sizeOf(c), rpm: c.rpm || 0, feed: c.feed || 0, skip: !!c.skip, must: !!c.must || c.kind === 'spot', group: speedKind(c.kind, !!c.light), ...(c.mine ? { mine: true } : {}), ...(c.plan ? { plan: c.plan } : {}),
    choices: choicesOf(c, tools), options: optionsOf(c), ...(c.tap && c.kind === 'thread' ? { tap: c.tap, thread: c.title.replace(/^THREAD MILL /, '') } : {}), notes: [...c.notes].slice(0, 4), ...(c.skip && c.error ? { error: c.error } : {}) });
  for (const i of live) {
    const may = o.partial || asked.parts[i].only, say1 = (t) => `${names[i]}: ${t}`;
    for (const w of plans[i].warnings) out.warnings.push(say1(w));
    if (plans[i].errors.length) continue;
    for (const q of plans[i].left) (q.small || may ? out.warnings : wrong).push(say1(q.text));
    for (const c of cutsOf(i)) { if (c.beside) out.warnings.push(say1(c.beside)); if (c.lacks) (may ? out.warnings : wrong).push(say1(`${ofPocket(c.title).replace(/^WALLS OF |^FINISH THE /, '')}: ${c.lacks}`)); }
  }
  out.cuts = live.flatMap((i) => cutsOf(i).map((c) => ({ title: `${names[i]}: ${c.title}`, count: c.at.length * asked.parts[i].count, tool: numberOf(c), rpm: c.rpm, feed: c.feed, z: Math.min(...c.at.map((p) => p.z)), notes: c.notes })));
  out.list = { cuts: live.flatMap((i) => plans[i].cuts.filter((c) => c.key).map((c) => row(i, c))), holes: [], holesOf: plans.map((p) => (p ? holeSizes(p.holes || []) : [])) };
  if (wrong.length) return no(...wrong);

  say(0.86, 'Laying them out');
  const l = lay(plans);
  if (l.missing.length) {
    out.need = l.need;
    return no(`${total - l.missing.reduce((s, q) => s + q.n, 0)} of the ${total} parts fit in this plate. No room for ${l.missing.map((q) => `${q.n} ${names[live[q.i]]}`).join(' and ')}. All of them need ${l.need.map(text).join(' \u00d7 ')}${mm ? ' mm' : ''} or more`);
  }
  const nest = { ...asked, clamps: undefined, size: l.size, places: l.places.map((q) => ({ ...q, i: live[q.i] })) }, plate = { min: [0, 0, -T], max: [...l.size, over1] };
  // as far as anything is cut round the parts
  const each = boxesOf({ parts: live.map((i) => asked.parts[i]), places: l.places }, live.map((i) => size[i]));
  const area = each.reduce((a, b, n) => { const p = l.places[n], m = l.outs[p.i], [w, f, e, r] = p.turn === 90 ? [m[3], m[0], m[1], m[2]] : m; return { x0: Math.min(a.x0, b.x0 - w), y0: Math.min(a.y0, b.y0 - f), x1: Math.max(a.x1, b.x1 + e), y1: Math.max(a.y1, b.y1 + r) }; }, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  let held = [];
  if (sizeC) {
    const errors = [], r = clampPlate({ plate, from: [0, 0], box: area, out: [WIDE, WIDE] }, [], { size: sizeC, list: (o.clamps.at || []).map(([x, y]) => ({ x, y })), mm }, errors);
    if (errors.length) { out.need = r.need; return no(...errors); }
    held = r.held;
    if (r.moved) out.warnings.push('The clamps are put on the rim of the plate');
  }
  if (held.length) nest.clamps = held.map(({ x, y, z, w, d, h }) => ({ x, y, z, w, d, h })); else delete nest.clamps;
  const plan = written(plans, l, { held });
  // the plate is thicker than the parts: what stands over them comes off first, all of it at once
  if (over1) {
    const i = live[0], [w, h] = size[i], own = over.face ? { face: over.face } : {}, all = { stock: { x0: 0, y0: 0, x1: l.size[0], y1: l.size[1] }, box: area, margin: WIDE - 0.005, guard: held.length ? held.map((c) => ({ ...boxOf(c), name: 'a clamp' })) : null };
    // (a tool of the library that has no number yet is not taken for this alone; one that has got its number for the parts is)
    const got = new Map(given.take.map((q) => [q.lib, q.tool])), some = tools.some((t) => t.tool >= NO_NUMBER) ? Object.assign(tools.flatMap((t) => (t.tool < NO_NUMBER ? [t] : got.has(t.lib) ? [{ ...t, tool: got.get(t.lib) }] : [])), { uneven: tools.uneven }) : tools;
    const p = planPart(subs[i], subs[i].setups[0], boxes[i], some, { ...cam, over: { ...overOf(over, i), ...own }, copies: null, nest: null, plate: plateFor(w, h, cutter, all), tall }, { min: [-FAR, -FAR, -T], max: [w + FAR, h + FAR, over1] }), c = p.cuts.find((q) => q.kind === 'face');
    if (!c || c.skip || c.error) return no(`The plate is ${text(over1)} thicker than the parts, and that can't be milled off: ${c && c.error ? c.error : 'the cut is left out'}`);
    // (the same cutter goes on with the parts: it is not changed for itself, but for the spindle's other gear, which is said at a change)
    const next = plan.cuts.find((q) => q.tool.tool === c.tool.tool), low1 = cam.spindle.low, gear = (q) => !!low1 && q.rpm <= low1;
    plan.cuts.unshift({ ...c, ...(next && gear(next) === gear(c) ? { tool: next.tool } : {}), clear: p.clear, title: `THE PLATE: ${c.title}` });
    plan.clear = Math.max(plan.clear, p.clear);
    out.cuts.unshift({ title: `THE PLATE: ${c.title}`, count: 1, tool: c.tool.tool, rpm: c.rpm, feed: c.feed, z: 0, notes: c.notes });
    out.list.cuts.unshift(row(-1, c, `THE PLATE: ${c.title}`, 'face', 1));
    out.warnings.unshift(`The plate is ${text(over1)} thicker than the parts: that is milled off first. Set Z zero ${text(over1)} under its top`);
    plans.push(null);                      // (its tool counts below)
  }
  // how far the tools have to stick out: over the clamps beside each of the parts too
  const sticks = new Map(), seen = (q, b) => { const back = (x, y) => (q.turn === 90 ? [y - q.y, q.x - x] : [x - q.x, y - q.y]), [a, c] = [back(b.x0, b.y0), back(b.x1, b.y1)]; return { x0: Math.min(a[0], c[0]), y0: Math.min(a[1], c[1]), x1: Math.max(a[0], c[0]), y1: Math.max(a[1], c[1]) }; };
  for (const i of live) {
    if (!plans[i].ground) continue;
    const guard = nest.places.filter((q) => q.i === i).flatMap((q) => held.map((c) => ({ ...seen(q, boxOf(c)), top: c.z + c.h }))).filter((b) => b.x0 < size[i][0] + 3 && b.x1 > -3 && b.y0 < size[i][1] + 3 && b.y1 > -3);
    for (const t of sticksOf(plans[i].cuts, { ...plans[i].ground, guard }, mm)) { const was = sticks.get(t.tool); sticks.set(t.tool, was ? { tool: t.tool, out: Math.max(was.out, t.out), deep: Math.max(was.deep, t.deep), say: was.out >= t.out ? was.say || t.say : t.say || was.say } : t); }
  }
  out.list.tools = plan.sticks = [...sticks.values()];
  Object.assign(out, named.loads(plan, plan.cuts.filter((c) => c.at.length), cam, why, given, out, (c) => { const v = /^\d+\|/.test(c.key || '') && over[c.key]; return !!v && v.tool === c.tool.tool; }));
  const words = `${nestWords(asked, names)} out of one plate`, part = l.size.some((v, a) => l.whole[a] < v - 0.5);
  out.warnings.unshift(words, `The plate: ${l.size.map(text).join(' \u00d7 ')} \u00d7 ${text(T + over1)}${asked.plate ? '' : ' or bigger'}${asked.plate && part ? `. They take ${l.whole.map((v, a) => text(Math.min(v, l.size[a]))).join(' \u00d7 ')} of it, from its left front corner` : ''}. Tabs hold each part: saw them through`);
  plan.many = { words, zero: `X0 Y0 at the left front corner of the plate, Z0 ${over1 ? `${text(over1)} under its top` : 'on top of it'}` };
  // (what a round cutter leaves in the corners: once a tool, whichever parts have them)
  const round = new Map(), rest = [], deep = -T - Math.min(...plan.cuts.flatMap((c) => c.at.map((p) => p.z)));
  for (const w of new Set(out.warnings)) { const m = /^([^:]+): .*?\b(T\d+) leaves its radius in the inside corners/.exec(w); if (!m) rest.push(w); else round.set(m[2], (round.get(m[2]) || new Set()).add(m[1])); }
  // (the page keeps ten of them: what is not made comes first, and many of those are counted)
  const [lost, zero, other] = [0, 1, 2].map((is) => rest.slice(2).filter((w) => (/^Not made: /.test(w) ? 0 : /Set Z zero/.test(w) ? 1 : 2) === is));
  out.warnings = [...rest.slice(0, 2), ...zero, ...undone, ...lostOf, ...(deep > 0.002 ? [`The tools go ${text(deep)} under the plate: lay it on a board that may be cut into`] : []), ...(lost.length > 4 ? [...lost.slice(0, 3), `Not made: ${lost.length - 3} more. The list of cuts has them`] : lost),
    ...[...round].map(([t, of]) => `${t} leaves its radius in the inside corners of ${[...of].join(', ').replace(/, ([^,]*)$/, ' and $1')}`), ...other];
  if (Object.keys(over).length) out.over = over;
  Object.assign(out, { nest, block: plate, room: plate, ...(held.length ? { clamps: held } : {}) });
  say(0.96, 'Writing the program');
  const program = writeProgram(plan, res, setup, cam), long = tooLong(program, cam.out, { count: total });
  if (long) return no(long);
  return Object.assign(out, { program, tools: [...new Set(plan.cuts.map((c) => c.tool.tool))], ok: true });
}
