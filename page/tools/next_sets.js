// next_sets.js - "Common sets" at Tools, Bring in: the cutters that small shops buy (tool_sets.js), by what they are for. One press takes a set into the
// tool table the way any list goes in (tool_lists.js): free numbers, nothing written over. What is there already is named, ticked where it was not, and
// not added again. First pure functions (test_next_sets.mjs), then the list.
// A shop that has a short list (tools.levels.here) gets a set into the reserve: in the shop, but not at hand. Without a short list all tools are at
// hand, and so is a set. Where there is a library (tools.library) it can also go there, without numbers.
import { SETS, groups, toolsOf, sizesOf, otherUnit } from './tool_sets.js';
import { besides } from './tool_lists.js';
import { toolUse, edgeOf, threadIn } from '../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../planner/tools/tool_comment.js';
import { lengthsOf } from '../../planner/tools/part_reach.js';

const SOLID = ['mill', 'ball', 'bull', 'insert'], degrees = (text) => Number((/(\d+(?:\.\d+)?)\s*-?\s*deg\b/i.exec(text) || [])[1]) || 0;
/** what a tool is, to be held against another one; k: the table's unit in inches */
function made(t, k, mills) {
  const q = { comment: String(t.comment || ''), diameter: Number(t.diameter) / k, edge: mills }, p = parseToolCommentProfile(q.comment, q.diameter), whole = { ...q, profile: p }, use = toolUse(whole);
  return { use, d: q.diameter, r: p.corner_radius / k, h: p.head_height / k, angle: p.tip_angle, lead: degrees(q.comment), flutes: p.flutes, carbide: edgeOf(whole) === 'carbide', long: lengthsOf(whole).edge, thread: threadIn(q.comment), dives: !/\bno center\b|\bindexable\b|\binserts?\b/i.test(q.comment) };
}
/** would somebody take the one out of the drawer for the other? a: of the set, b: of the table */
function alike(a, b) {
  if (!a.use || a.use !== b.use || Math.abs(a.d - b.d) > 4e-4) return false;
  if (a.use === 'tap') return !!a.thread && !!b.thread && Math.abs(a.thread.pitch - b.thread.pitch) < 1e-4;
  if (SOLID.includes(a.use)) return a.dives === b.dives && a.carbide === b.carbide && Math.abs(a.r - b.r) < 0.002 && (!a.flutes || !b.flutes || a.flutes === b.flutes) && a.long < 1.3 * b.long && a.long > 0.6 * b.long;
  if (['chamfer', 'spot', 'engrave'].includes(a.use)) return a.angle === b.angle;
  if (['dovetail', 'face'].includes(a.use)) return !a.lead || !b.lead || a.lead === b.lead;
  if (['undercut', 'threadmill'].includes(a.use)) return Math.abs(a.h - b.h) < 0.002;
  return true;
}
/** the tools of a set against a table (GET /api/tools): {more: what is to be added, with free numbers, had: [{words, tool: the one that is there, out: it is unticked}], short: so many find no number} */
export function setFor(set, metric, tools) {
  const mm = tools.units === 'mm', k = mm ? 25.4 : 1, out = new Set(tools.out || []), there = tools.tools.map((t) => ({ t, is: made(t, k, tools.mills) })), had = [], add = [];
  for (const q of toolsOf(set, metric, mm)) {
    const is = made(q, k), all = there.filter((o) => alike(is, o.is)).sort((a, b) => Math.abs(a.is.d - is.d) - Math.abs(b.is.d - is.d)), one = all.find((o) => !out.has(o.t.tool)) || all[0];
    if (one) had.push({ words: q.comment, tool: one.t.tool, out: out.has(one.t.tool) }); else add.push({ diameter: q.diameter, comment: q.comment });
  }
  // (in the order of the set, from the lowest free number on)
  const free = besides(add.map((q, i) => ({ ...q, tool: i + 1 })), new Set(tools.tools.map((t) => t.tool))).map((t) => t.tool).sort((a, b) => a - b), more = add.slice(0, free.length).map((q, i) => ({ tool: free[i], ...q }));
  return { more, had, short: add.length - more.length };
}
/** "T4, T7 to T9" */
export function numbers(list) {
  const rows = [];
  for (const n of [...new Set(list)].sort((a, b) => a - b)) { const r = rows.at(-1); if (r && n === r[1] + 1) r[1] = n; else rows.push([n, n]); }
  return rows.map(([a, b]) => (a === b ? `T${a}` : b === a + 1 ? `T${a}, T${b}` : `T${a} to T${b}`)).join(', ');
}
/** what came of it, in plain words */
export function wentIn({ more, had }, reserve = false) {
  const ticked = had.filter((q) => q.out).map((q) => q.tool), kept = had.filter((q) => !q.out).map((q) => q.tool);
  return [more.length ? `Added${reserve ? ' to the reserve' : ''}: ${numbers(more.map((t) => t.tool))}.` : 'Nothing to add.', kept.length ? `In the table already: ${numbers(kept)}.` : '', ticked.length ? `There already, and ticked now: ${numbers(ticked)}.` : ''].filter(Boolean).join(' ');
}

export function createSets({ el, tools, say, bring, have, send, show }) {
  let metric = null, busy = false, shown = null, place = null;           // place: where the list stood before the table was drawn anew
  const open = new Set(), went = new Map(), levels = () => (((tools().levels || {}).here) || []).length > 0, shelf = () => !!tools().library;
  async function take(set) {
    if (busy) return;
    const it = setFor(set, metric, tools());
    if (it.short) { say(`${it.short} of its tools find no free number in the tool table${shelf() ? ': put the set into the library' : ''}`); return; }
    busy = true;
    place = shown ? shown.scrollTop : 0;
    try {
      if (it.more.length) {
        await bring(it.more);
        const now = new Map(tools().tools.map((t) => [t.tool, t.comment]));
        if (!it.more.every((t) => now.get(t.tool) === t.comment)) return;                // (why not has been said)
      }
      const tick = [...new Set(it.had.filter((q) => q.out).map((q) => q.tool))], fresh = [...it.more.map((t) => t.tool), ...tick];
      if (tick.length) await have(tick, true);
      if (levels() && fresh.length) { const r = await send({ action: 'level', tools: fresh, level: 'reserve' }); if (!r.ok && r.message) say(r.message); }
      went.set(set.id, wentIn(it, levels()));
      show(true);
    } finally { busy = false; place = null; }
  }
  function render(box) {
    const mm = tools().units === 'mm', at = place ?? box.scrollTop, act = (words, run, kind = '', title = '') => { const b = el('button', kind, words); b.type = 'button'; b.title = title; b.onclick = run; return b; };
    shown = box;
    metric ??= mm;
    const unit = el('span', 'seg');
    unit.append(...[['Inch', false], ['Metric', true]].map(([name, is]) => { const b = act(name, () => { metric = is; render(box); }, metric === is ? 'on' : ''); b.setAttribute('aria-pressed', metric === is); return b; }));
    const bar = el('div', 'bar'), list = el('div', 'sets');
    bar.append(unit, el('span', 'grow'), act('Done', () => { went.clear(); show(false); }, 'quiet'));
    for (const [group, name] of groups) {
      list.append(el('h3', '', name));
      for (const set of SETS.filter((s) => s.group === group)) {
        const row = el('div', 'set'), more = el('details'), head = el('summary'), all = toolsOf(set, metric, mm), other = otherUnit(set, metric);
        head.append(el('span', '', set.name), el('small', '', `${all.length} tools: ${sizesOf(set, metric)}${other ? `. Only in ${metric ? 'inches' : 'millimetres'}` : ''}`), el('small', '', set.about));
        more.open = open.has(set.id);
        const inside = () => { if (more.children.length > 1) return; const ul = el('ul'); ul.append(...all.map((t) => el('li', '', t.comment))); more.append(...(set.look ? [el('p', '', set.look)] : []), ul, ...(shelf() ? [act('Into the library', () => bring([], all), '', 'Without numbers: a tool gets one when a program takes it')] : [])); };
        more.ontoggle = () => { if (more.open) { open.add(set.id); inside(); } else open.delete(set.id); };
        if (more.open) inside();
        more.prepend(head);
        row.append(more, act('Bring in', () => take(set), '', levels() ? 'Into the reserve: in the shop, but not on the short list' : 'Into the tool table, with free numbers'));
        list.append(row, ...(went.has(set.id) ? [el('p', 'went', went.get(set.id))] : []));
      }
    }
    box.replaceChildren(el('p', '', 'Cutters that small shops buy, by what they are for. Bring in only what you have or will buy.'), el('p', 'dim', `The sizes are the usual ones: measure yours, and change the tool where it differs.${levels() ? ' They go into the reserve: star those that are at hand.' : ''}`), bar, list);
    box.scrollTop = at;
  }
  return { render };
}
