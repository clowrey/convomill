// day_batches.js - today's jobs: where cutting several parts in one clamping saves time. The same part in several vises or out of one plate (part_copies.js), or
// different small parts out of one plate (part_nest.js). Only an offer, reckoned from what the list knows of each program: whether it can be made like that, and what it
// takes then, is known when it is made, and that is a press of somebody's. Pure functions: no page (test_day_batches.mjs). Minutes, and inches.
import { arrange } from '../../planner/several-parts/part_copies.js';
import { layOut, together, RIM, LEAST } from '../../planner/several-parts/part_nest.js';

export const WORTH = 5;             // minutes it has to save to be worth a word
const THICK = 1.01;                 // a block up to this is a plate that parts can be cut out of all round
const SMALL = 12;                   // the longest side of a small part
const SLOT = 0.75;                  // between two parts in a plate, about
const PLATE = 24;                   // the plate, where nobody has said how far the machine goes
const MANY = 40, KINDS = 6;         // parts, and different ones, in one plate

const todo = (day) => day.jobs.filter((j) => j.state === 'to do');
/** a program's tools one after another, each time another one comes */
export const toolRow = (j) => { const f = j.facts || {}, row = f.cuts && f.cuts.length ? f.cuts.map(([t]) => t) : (f.tools || []).map(([t]) => t); return row.filter((t, i) => !i || t !== row[i - 1]); };
/** how often a tool goes in when a program with this row of tools runs so often, one after the other */
export const turnsOf = (row, goes) => (!goes || !row.length ? 0 : row.length === 1 ? 1 : row.length * goes - (row[0] === row[row.length - 1] ? goes - 1 : 0));
const minutesOf = (day, kind) => ({ new: day.setup, part: day.setup / 2, same: 0 }[kind] ?? day.setup);

/** the same part, k at a time in vises: {minutes, changes, stops: how often fewer somebody clamps, goes}. Each vise has a zero of its own, which is set once: half a set-up */
function inVises(day, j, k) {
  const row = toolRow(j), goes = Math.ceil(j.goes / k), changes = turnsOf(row, j.goes) - turnsOf(row, goes), extra = goes * k - j.goes;
  return { minutes: changes * day.change - (k - 1) * day.setup / 2 - extra * ((j.minutes || 0) + day.next), changes, stops: j.goes - goes, goes };
}
/** k of them out of one plate */
function fromPlate(day, j, k) {
  const row = toolRow(j), goes = Math.ceil(j.goes / k), changes = turnsOf(row, j.goes) - turnsOf(row, goes), extra = goes * k - j.goes;
  return { minutes: changes * day.change + (j.goes - goes) * day.next - extra * (j.minutes || 0), changes, stops: j.goes - goes, goes };
}
const plateOf = (k, [w, h]) => { const { nx, ny } = arrange(k, w, h, SLOT); return [nx * w + (nx + 1) * SLOT, ny * h + (ny + 1) * SLOT]; };

/** different parts out of one plate. list: jobs -> {minutes, changes, setups, size} or null: no room */
function nested(day, list, fits) {
  const parts = list.map((j) => ({ w: j.facts.size[0], h: j.facts.size[1], count: j.goes, out: [SLOT, SLOT, SLOT, SLOT].map((v) => v - 0.05) }));
  const lie = layOut(parts, { gap: 0, edge: 0, plate: null, rim: RIM, least: LEAST, fine: (v) => v, nice: (v) => Math.ceil(v * 4 - 1e-6) / 4 });
  if (!fits([...lie.size, list[0].facts.size[2]])) return null;
  // one by one: every set-up, every block, every tool that is not there already; together: one set-up, and each tool does all of the parts
  const apart = list.reduce((n, j) => n + turnsOf(toolRow(j), j.goes) - ((j.put || []).length ? 0 : 1), 0), once = together(list.map((j) => toolRow(j).map((tool) => ({ tool, cuts: [], late: false })))).length, changes = apart - once;
  const setups = list.reduce((n, j) => n + minutesOf(day, j.setup), 0) - day.setup, blocks = list.reduce((n, j) => n + j.goes - 1, 0);
  return { minutes: changes * day.change + setups + blocks * day.next, changes, stops: list.reduce((n, j) => n + j.goes, 0) - 1, size: lie.size };
}

/**
 * What is worth offering, the most useful first; no job is in two of them.
 * day: /api/jobs; o: {fits([X, Y, Z]): the machine has room for such a plate, most: so many at the most}
 * -> [{way: 'vises' | 'plate' | 'nest', of: [{id, name, program, count: at a time}], goes: how often it runs then, size: of the plate, about, minutes, changes: tool changes less, stops: how often fewer somebody has to clamp}]
 */
export function batches(day, { fits = null, most = 3 } = {}) {
  const room = fits || (([x, y]) => Math.max(x, y) <= PLATE), jobs = todo(day), vises = ((day.hours || {}).vises) || 1, out = [];
  const can = (j) => !!j.facts && j.facts.can === true && !j.ask && !j.running && !j.note && j.each === 1 && !j.plate && j.goes > 0 && j.minutes !== null && toolRow(j).length > 0;
  const second = new Set(day.jobs.map((j) => (j.side_of || '').toLowerCase()).filter(Boolean));
  // (a part with work on another side is turned over after this: in a plate that is another way to go, which its own card has)
  const flat = (j) => { const s = (j.facts || {}).size || []; return can(j) && !j.side_of && !second.has(j.name.toLowerCase()) && s.length === 3 && !j.facts.guess && s[2] <= THICK && Math.max(s[0], s[1]) <= SMALL; };
  const say = (j, count) => ({ id: j.id, name: j.name, program: j.program, count });
  for (const j of jobs.filter((q) => can(q) && q.goes > 1)) {
    let best = null;
    const see = (way, k, q, size) => { if (q.minutes >= WORTH && (!best || q.minutes > best.minutes + 1e-9)) best = { way, of: [say(j, k)], goes: q.goes, size, minutes: q.minutes, changes: q.changes, stops: q.stops }; };
    if (!/^with /.test(j.facts.how || '')) for (let k = 2; k <= Math.min(vises, j.goes); k++) see('vises', k, inVises(day, j, k), null);
    if (flat(j)) for (let k = Math.min(MANY, j.goes); k > 1; k--) { const size = plateOf(k, j.facts.size); if (room([...size, j.facts.size[2]])) see('plate', k, fromPlate(day, j, k), size); }
    if (best) out.push(best);
  }
  // different parts: of one material and one thickness
  const kinds = new Map();
  for (const j of jobs.filter((q) => flat(q) && q.facts.material)) { const key = `${j.facts.material.toLowerCase()} ${j.facts.size[2].toFixed(2)}`; kinds.set(key, [...(kinds.get(key) || []), j]); }
  for (const all of kinds.values()) {
    // (what does not fit any more stays by itself, the largest first)
    let list = [...all].sort((a, b) => a.facts.size[0] * a.facts.size[1] * a.goes - b.facts.size[0] * b.facts.size[1] * b.goes || a.id - b.id).slice(0, KINDS);
    for (; list.length > 1; list = list.slice(0, -1)) {
      if (list.reduce((n, j) => n + j.goes, 0) > MANY) continue;
      const mine = jobs.filter((j) => list.includes(j)), q = nested(day, mine, room);
      if (!q) continue;
      if (q.minutes >= WORTH) out.push({ way: 'nest', of: mine.map((j) => say(j, j.goes)), goes: 1, ...q });
      break;
    }
  }
  const taken = new Set();
  return out.sort((a, b) => b.minutes - a.minutes || a.of[0].id - b.of[0].id).filter((q) => { if (q.of.some((j) => taken.has(j.id))) return false; for (const j of q.of) taken.add(j.id); return true; }).slice(0, most);
}

/** The plate that is open cuts parts of jobs that are on the list: [[id, how many]] it can take the place of, or null. inside: [{name, count}] of the plate; not when it is on the list itself */
export function placesFor(day, inside, program) {
  const stem = (s) => String(s || '').replace(/\.[^.]*$/, '').toLowerCase();
  if (!day || !inside || !inside.length || day.jobs.some((j) => stem(j.program) === stem(program))) return null;
  const of = inside.flatMap(({ name, count }) => { const j = todo(day).find((q) => q.name.toLowerCase() === String(name).toLowerCase() && !q.side_of && !q.running), n = j ? Math.min(count, j.many - j.done) : 0; return n > 0 ? [[j.id, n]] : []; });
  return of.length ? of : null;
}
