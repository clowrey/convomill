// part_shortlist.js - a shop's list can have thousands of tools, and most of them are there many times: the same 1/4 end mill from five makers, in three
// lengths, one of them on the short list. Planning looks at every tool again and again, so before it begins the list is made shorter: a tool goes when another
// one is the same in all that the planner picks by, reaches as far, and comes before it anyway (part_cost.js: where it is, then its number). So the program
// from the short list is the very same as from the long one, to the letter (test_part_levels.mjs). What went is still there to be picked by hand: all().
// Nothing here looks at the part or at a clock. No page.
import { toolUse, edgeOf, threadIn, screwOf } from '../part_cam.js';
import { lengthsOf, neckOf } from './part_reach.js';
import { parseToolCommentProfile } from './tool_comment.js';
import { insertOf } from './part_inserts.js';
import { roundIn, pilotIn } from './tool_forms.js';
import { orderOf, levelOf, hasLevels, thin, NO_NUMBER } from '../other-ways/part_cost.js';

const said = new Map();
/** {kind: all that the planner picks by, as one text, lengths: lengthsOf()'s, neck: neckOf()'s} of a tool */
function factsOf(t) {
  const p = t.profile || {}, key = `${t.diameter}|${t.comment}|${t.edge || ''}|${p.shape} ${p.tip_angle} ${p.tip_dia} ${p.corner_radius} ${p.head_height} ${p.neck_dia} ${p.flutes}`;
  if (!said.has(key)) {
    if (said.size > 60000) said.clear();
    const use = toolUse(t), low = String(t.comment || '').toLowerCase(), thread = use === 'tap' || use === 'threadmill' ? threadIn(t.comment) : null;
    said.set(key, { lengths: lengthsOf(t), neck: neckOf(t), kind: JSON.stringify([use, t.diameter, p.shape || '', p.tip_angle || 0, p.tip_dia || 0, p.corner_radius || 0, p.head_height || 0, p.neck_dia || 0, p.flutes || 0, edgeOf(t),
      thread && [thread.major, thread.pitch, thread.npt], use === 'threadmill' && /single/.test(low), use === 'counterbore' && [screwOf(t), pilotIn(t)], insertOf(t), use === 'round' && roundIn(t.comment, t.diameter), use === 'ream' && [/\d\s*mm\b|\bh7\b/.test(low), /\bh7\b/.test(low)], use === 'undercut' && /\bsaw\b/.test(low), use === 'dovetail' && ((low.match(/(\d+(?:\.\d+)?)\s*(?:-?\s*deg\b|\u00b0)/) || [])[1] || '')]) });
  }
  return said.get(key);
}
/** does a reach wherever b does, and is it never found too short where b would not be? */
function reaches(a, b) {
  const [p, q] = [a.lengths, b.lengths], [m, n] = [a.neck, b.neck];
  if (m.shank > n.shank + 1e-9 || (m.neck !== n.neck && (!n.neck || m.neck < n.neck) && m.neck)) return false;
  if (p.wide === q.wide && p.said === q.said && p.neck === q.neck && p.edge === q.edge && p.free === q.free && p.shank === q.shank) return true;
  return p.said === q.said && p.wide === q.wide && p.neck === q.neck && p.edge >= q.edge && p.free >= q.free && p.shank <= q.shank;
}

/**
 * tools: toolsInOrder()'s; keep: numbers that stay in any case (chosen by hand)
 * -> the same list without those that would never be picked, with uneven: whether it matters where they are, and all(number): the tools that this one stands for, itself first
 */
export function shortlist(tools, keep = new Set()) {
  const kinds = new Map(), gone = new Set(), stands = new Map();
  for (const t of tools) { const f = factsOf(t); if (!kinds.has(f.kind)) kinds.set(f.kind, []); kinds.get(f.kind).push({ t, f, o: orderOf(t) }); }
  for (const list of kinds.values()) {
    if (list.length < 2) continue;
    const some = [];
    for (const q of list.sort((a, b) => a.o - b.o || a.t.tool - b.t.tool)) {
      const by = some.find((s) => reaches(s.f, q.f));
      if (!by) { some.push(q); continue; }
      if (!stands.has(by.t.tool)) stands.set(by.t.tool, []);
      stands.get(by.t.tool).push(q.t.tool);
      if (!keep.has(q.t.tool)) gone.add(q.t);
    }
  }
  return Object.assign(tools.filter((t) => !gone.has(t)), { uneven: hasLevels(tools), all: (n) => [n, ...(stands.get(n) || [])] });
}
/** The same list for a planning as if all of it were at hand. Of end mills and balls that have to be fetched not every size of a catalog: some of them, a tenth apart, in all their lengths, and keep: these numbers */
export function allAtHand(tools, keep = new Set()) {
  const far = (t) => levelOf(t) !== 'here', use = new Map(tools.filter(far).map((t) => [t, toolUse(t)])), sizes = (u) => new Set(thin([...new Set(tools.filter((t) => use.get(t) === u).map((t) => t.diameter))].sort((a, b) => b - a).map((diameter) => ({ diameter })), () => true).map((q) => q.diameter));
  const [mill, ball] = ['mill', 'ball'].map(sizes);
  return Object.assign(tools.filter((t) => keep.has(t.tool) || !use.has(t) || !(use.get(t) === 'mill' ? !mill.has(t.diameter) : use.get(t) === 'ball' && !ball.has(t.diameter))), { uneven: false, exact: true, all: tools.all });
}
/** the tools a cut can be made with, by number, with those that went; none of the library's: those can't be picked for one cut */
export function choicesOf(c, tools) {
  const own = c.choices.map((t) => t.tool), all = tools.all ? [...new Set(own.flatMap(tools.all))] : own;
  return (all.length > own.length ? all.sort((a, b) => a - b) : all).filter((n) => n < NO_NUMBER);
}
/** up to five that make it as accurately as the one that was taken, the best first: where they are, then what is picked by, then the lower number. Nothing is planned for it */
export function optionsOf(c) {
  if (!c.tool) return [];
  // (where nobody has said what does as well: the same shape, and no bigger, as a bigger one leaves more in the corners)
  const p = c.tool.profile || {}, alike = (q) => Math.abs((q.tip_angle || 0) - (p.tip_angle || 0)) < 1 && (q.tip_dia || 0) <= (p.tip_dia || 0) + 1e-5 && Math.abs((q.corner_radius || 0) - (p.corner_radius || 0)) < 5e-5;
  const some = c.like ? c.like(c.tool) : c.choices.filter((t) => t.use === c.tool.use && (c.kind === 'under' || (t.diameter <= c.tool.diameter + 1e-6 && alike(t.profile || {})))).sort((a, b) => Math.abs(Math.log(a.diameter / c.tool.diameter)) - Math.abs(Math.log(b.diameter / c.tool.diameter)));
  const out = some.map((t) => [t, orderOf(t, t === c.tool)]).sort((a, b) => a[1] - b[1]).map(([t]) => t.tool).filter((n) => n < NO_NUMBER), here = (list) => list.filter((t) => t.tool < NO_NUMBER);
  // a drill's plain holes: two end mills that make them as well; and the other way round the drill
  if (c.kind === 'drill' && c.instead) { const q = c.instead(), seen = new Set(), mills = q ? here(q.mills.sort((a, b) => orderOf(a.tool) - orderOf(b.tool) || a.minutes - b.minutes || a.tool.tool - b.tool.tool).map((m) => m.tool)).filter((t) => !seen.has(t.diameter) && seen.add(t.diameter)).slice(0, 2) : []; return [...out.slice(0, 5 - mills.length), ...mills.map((t) => t.tool)]; }
  const drill = /^drill /.test(c.key || '') && c.kind !== 'drill' ? here(c.choices.filter((t) => t.use === 'drill')).sort((a, b) => Math.abs(a.diameter - c.d) - Math.abs(b.diameter - c.d) || a.tool - b.tool)[0] : null;
  return drill ? [...out.slice(0, 4), drill.tool] : out.slice(0, 5);
}
/**
 * The tools of this shop that are like those a program was meant for, whatever their numbers are here. wanted: [[diameter in inches, use as toolUse() has it], ...]; tools: the shop's, in inches.
 * A mill and a drill have to be of that size, a spot drill only as pointed: it goes no deeper than the hole is wide. -> {job: {first, only: true} with nothing but them, or null, lacks: [what is not here]}
 */
export function likeThese(wanted, tools) {
  const first = [], lacks = [], known = tools.map((t) => ({ t, p: t.profile || parseToolCommentProfile(t.comment, t.diameter) })).map(({ t, p }) => ({ t, p, use: toolUse({ ...t, profile: p }) }));
  for (const [d, use] of wanted) {
    const spot = use === 'spot', off = ({ t }) => Math.abs(t.diameter - d), fits = known.filter((q) => q.use === use && (spot ? Math.abs((q.p.tip_angle || 90) - 90) < 1 && q.t.diameter > 0.2 : off(q) < 0.003)).sort((a, b) => off(a) - off(b) || a.t.tool - b.t.tool);
    if (fits.length) first.push(fits[0].t.lib && fits[0].t.tool >= NO_NUMBER ? fits[0].t.lib : fits[0].t.tool); else lacks.push([d, use]);
  }
  return { job: lacks.length ? null : { first, only: true }, lacks };
}
