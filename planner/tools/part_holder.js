// part_holder.js - does the holder, or the spindle's nose over it, meet anything while a program is planned? part_reach.js says how far each tool must stick out so that the end of an ordinary
// holder clears all that stands there at that moment; here the tool's own holder (holder.js) is looked at: how far it asks for more, and whether the tool is that long at all. When it is not,
// another tool is looked for (otherTools()), and in part_whole.js another way to hold the piece. Costs next to nothing where the tip is never far below what stands beside it.
// Inches, in the setup's program. No page here (node --test test_holder.mjs).
import { holderOf, ringsOf, canStick } from './holder.js';
import { NOSE, reachOf } from './part_reach.js';
import { THIN } from '../part_cam.js';

const CLEAR = 0.1;           // a usual length is no fact: only what is more than this too short by it gets another tool

/**
 * One cut. at: the ground of part_reach.js as it is while this is cut; o: {deep: how deep it gets, base: how far it must stick out of an ordinary holder, orbit: how far from its place it goes round, air: between holder and metal, holders: cleanHolders()'s, wide(r): told when what stands further out would have to be known}
 * -> {out: how far it must stick out, hit: null or {need, most, sure: how long it is and its holder are both known, name: the holder's, at: [x, y, z] of the tip, what: 'block' | 'part' | 'vise' | 'beside', nose: it is the spindle's nose}}
 */
export function needOf(tool, at, { deep, base, orbit, air, holders, wide }) {
  const holder = holderOf(tool, holders), rings = ringsOf(holder), room = at.high - deep + air;
  let out = base;
  const of = (ring) => { wide(ring.r + orbit); return at.under(ring.r + orbit) + air - ring.up; };
  for (const q of rings) if (q.r > Math.max(NOSE, tool.diameter) / 2 + 1e-6 && room - q.up > out) out = Math.max(out, of(q));
  if (out <= 1) return { out, hit: null };          // (no tool is shorter than that)
  const can = canStick(tool);
  if (out <= can.most + 1e-6) return { out, hit: null };
  // as far out as it goes: does it clear everything then, with the holder it really has?
  let need = 0, worst = null;
  for (const q of rings) if (room - q.up > Math.max(need, can.most)) { const n = of(q); if (n > need) { need = n; worst = { ring: q, ...at.spot(q.r + orbit) }; } }
  if (need <= can.most + 1e-6) return { out: can.sure ? Math.max(need, Math.floor(can.most * 20 + 1e-6) / 20) : out, hit: null };
  return { out: Math.max(out, need), hit: { need, most: can.most, sure: can.sure && holder.sure, long: can.sure, name: holder.name, at: worst.at, what: worst.what, nose: worst.ring === rings[rings.length - 1] && worst.ring.up >= holder.high - 1e-6 } };
}

/** the cuts of a plan whose tool is too short for its holder to stay clear: [{c, need, most, sure, at, what, ...}] */
export const hitsOf = (plan) => (!plan.ground || plan.errors.length ? [] : reachOf(plan.cuts, plan.ground).flatMap((t) => t.cuts.filter((q) => q.hit).map((q) => ({ c: q.c, ...q.hit }))));
const far = (h) => h.need - h.most > (h.long ? 1e-3 : CLEAR);
/** how much is too short, all in all */
const sum = (hits) => hits.filter(far).reduce((n, h) => n + 1 + (h.need - h.most), 0);

/**
 * The same plan with longer tools where a holder would hit something. over: the choices it was made with; o: {again(over) -> a plan or null, own: Set of the keys of cuts whose tool somebody chose, less(plan, was): does it make less}
 * -> {plan, over}: what came in when nothing hits, or no other tool here does it better
 */
export function otherTools(plan, over, { again, own, less }) {
  let hits = hitsOf(plan).filter(far);
  for (let n = 0; n < 3 && hits.length; n++) {
    const next = { ...over };
    let any = false;
    for (const { c, need, most } of hits) {
      if (own.has(c.key) || !c.key || !c.tool) continue;
      // (no bigger than fits: the choices are all that fit somewhere, so what comes of it is looked at below. The nearest size first, and one that is said to be that long before one that mostly is)
      const some = (c.choices || []).filter((q) => q !== c.tool && q.use === c.tool.use && Math.abs(q.diameter - c.tool.diameter) < 0.6 * c.tool.diameter).map((q) => ({ q, can: canStick(q) })).filter(({ can }) => can.most > most + 0.05 && can.most >= need - (can.sure ? 0 : 1e-3));
      const drill = c.tool.use === 'drill', best = some.filter(({ q }) => !drill || Math.abs(q.diameter - c.tool.diameter) < 2e-3).sort((a, b) => b.can.sure - a.can.sure || Math.abs(Math.log(a.q.diameter / c.tool.diameter)) - Math.abs(Math.log(b.q.diameter / c.tool.diameter)) || a.q.tool - b.q.tool)[0];
      if (best) { next[c.key] = { ...next[c.key], tool: best.q.tool }; any = true; }
    }
    if (!any) break;
    const p = again(next);
    if (!p || p.errors.length || less(p, plan)) break;
    const left = hitsOf(p).filter(far);
    if (sum(left) >= sum(hits) - 1e-6) break;
    ({ plan, over, hits } = { plan: p, over: next, hits: left });
  }
  return { plan, over };
}

/** how many cuts of a finished program have a holder in the vise's jaws: another way to hold the piece may help (part_whole.js). made: makeProgram()'s */
export const inVise = (made) => ((made.list || {}).tools || []).filter((t) => t.short && t.short.what === 'vise').length;
/** Is it to be said: where its length and its holder are known, or where nobody has said how long it is and hardly any of its size is long enough */
export const tooShort = ({ sure, long, need, most }) => sure || (!long && need > 1.4 * most);
/** what a program says of such a tool. len(v): a length in words */
export function shortWords(t, len) {
  const { need, most, sure, long, name, what, nose } = t.short, it = { block: 'the block', part: 'the part', vise: 'the vise', beside: 'what stands beside it' }[what] || 'the block';
  return `T${t.tool} is too short: ${nose ? 'the spindle\'s nose' : `its holder (${name.toLowerCase()})`} would hit ${it}. It must stick out ${len(need)}, and it can ${len(most)}${sure ? '' : `, as is usual for its size${long ? '' : ': its length is not said'}`}`;
}

/** what is to be said of an end mill that goes down further beside a wall than one so thin can, or '' */
export function thinWords(c, tools, len) {
  const t = c.tool && ['mill', 'rougher', 'bull', 'ball'].includes(c.use) && tools.find((q) => q.tool === c.tool.tool);
  return t && t.wall > THIN * c.tool.diameter + 1e-6 ? `T${t.tool} has to reach ${Math.floor(t.wall / c.tool.diameter)} times its diameter down beside a wall, ${len(t.wall)}: so long and thin it bends, and breaks easily. Rounder inside corners or wider gaps in the part let a stouter one in` : '';
}
