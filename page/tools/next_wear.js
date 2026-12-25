// next_wear.js - how long each tool has been cutting, by the log of runs (run_log.py) and what only the shop can say: that a new cutter is in,
// and how long one is good for (shop_facts.py). A line under the tool on the Tools page, a field in its form, and a word under Get ready
// before a program that needs more than is left. Counted are the minutes a tool moved at a feed, not the rapid moves; nothing is blocked.
import { longTime } from '../../planner/read-program/next_steps.js';
import { dayWords } from '../run/next_runs.js';
import { wordOf } from '../../planner/speeds-and-feeds/part_materials.js';

const LEAST = 0.05;                 // minutes that are worth a word
/** the minutes each tool cuts in a program from a G-code line on (0: all): Map(tool -> minutes). line: next_steps.js's timeline() of these segments */
export function needsOf(line, segments, from = 0) {
  const out = new Map(), first = from ? segments.findIndex((s) => s.line >= from) : 0;
  for (let i = first < 0 ? segments.length : first; i < segments.length; i++) {
    const s = segments[i], m = line.at[i + 1] - line.at[i];
    if (s.type !== 'rapid' && s.tool > 0 && m > 0) out.set(s.tool, (out.get(s.tool) || 0) + m);
  }
  return out;
}
/** '2 h 10 min cut since it was new', and in what, when that is known: {text, in: '1 h 40 min in steel, 30 minutes in aluminum'} */
export function wearWords(w) {
  const by = Object.entries(w.by || {}).filter(([, m]) => m >= LEAST).sort((a, b) => b[1] - a[1]), known = by.some(([k]) => k);
  return { text: w.cut >= LEAST ? `${longTime(w.cut)} cut ${w.new ? 'since it was new' : 'so far'}` : 'New, nothing cut yet', in: !known ? '' : by.length === 1 ? `all of it in ${wordOf(by[0][0])}` : by.map(([k, m]) => `${longTime(m)} ${k ? `in ${wordOf(k)}` : 'not known in what'}`).join(', ') };
}
/** what a program asks more of a tool than is left in it: {left, need, whole: one new cutter is enough, tell}, or null. w: {cut, good} */
export function shortOf(n, w, need) {
  if (!w || !(w.good > 0) || !(need > 0)) return null;
  const left = Math.max(0, w.good - w.cut);
  if (need <= left + LEAST) return null;
  const a = Math.floor(left + 1e-6), b = Math.max(a + 1, Math.ceil(need - 1e-6)), whole = need <= w.good + LEAST, some = (m) => `${m} minute${m === 1 ? '' : 's'}`;
  return { left, need, whole, tell: !whole ? `T${n} is good for ${some(Math.floor(w.good))}, this program needs ${Math.max(Math.floor(w.good) + 1, b)}: have another one ready.`
    : `T${n} has ${a ? some(a) : 'nothing'} left, this program needs ${a ? b : some(b)}: put a new one in.` };
}

/**
 * ctx: {el, post, say, info, ask(message, yes): Promise, shop(): what /api/shop said last, took(shop): it has said something new, program(), line(): its time line,
 *  why(n, done): the box that asks why the old one is taken out (next_tool_money.js), instead of a plain question, from(): the G-code line the next start is at, real(minutes): as they turn out here, measured(tool): its length is known}
 */
export function createWear(ctx) {
  const { el } = ctx, ticked = new Set();
  let needs = { line: null, from: 0, by: new Map() };
  const of = (n) => ((ctx.shop() || {}).wear || {})[n] || null, there = () => !!(ctx.shop() || {}).wear;
  async function tell(body) {
    const r = await ctx.post('/api/shop', body);
    if (r.shop) ctx.took(r.shop);
    if (!r.ok) ctx.say(r.message);
    return r;
  }
  async function fresh(n) { const r = await tell({ action: 'new', tool: n }); if (r.ok) ctx.info(r.message); return r.ok; }
  const api = {
    /** under a tool of the list on the Tools page: [] or [line] */
    row(t) {
      const w = of(t.tool);
      if (!w || !(w.cut >= LEAST || w.new)) return [];
      const p = el('p', 'dim wear'), words = wearWords(w), left = w.good > 0 ? Math.floor(Math.max(0, w.good - w.cut) + 1e-6) : null;
      p.title = `${w.since ? `It went in ${dayWords(w.since)}` : 'Nobody has said when it went in: this is since the first run in the log'}. Counted are the minutes it moved at a feed in programs that were run from here, not its rapid moves`;
      p.append(el('span', '', [words.text, left === null ? '' : `${left} of ${w.good} minutes left`].filter(Boolean).join(', ')), ...(words.in ? [el('small', '', words.in)] : []));
      if (w.cut >= LEAST) {
        const b = el('button', 'quiet', 'New one in');
        b.type = 'button';
        b.title = 'A new cutter is in this number: its minutes start at 0';
        b.onclick = async () => { if (await ctx.ask(`Is a new T${t.tool} in? Its minutes start at 0${ctx.measured(t.tool) ? ', and its length has to be set again' : ''}`, 'It is new') && await fresh(t.tool) && p.parentNode) p.replaceWith(...api.row(t)); };
        if (ctx.why) b.onclick = () => { const had = p.querySelector('.why'); if (had) had.remove(); else p.append(ctx.why(t.tool, () => { if (p.parentNode) p.replaceWith(...api.row(t)); })); };
        p.append(b);
      }
      return [p];
    },
    /** in a tool's form; null where no runs are kept. put(name, value, wide, hint) makes the field */
    field(t, put) {
      if (!there()) return null;
      const w = t && of(t.tool), q = put('Good for, minutes', w && w.good ? String(w.good) : '', false, '');
      q.inputMode = 'decimal';
      q.title = 'How long one of these cuts before it is changed. Empty: nothing is said';
      return q;
    },
    /** what was typed there: false when it is no number. Kept once the tool itself is */
    right: (q) => !q || !q.value.trim() || Number(q.value.trim().replace(',', '.')) > 0,
    async good(n, q) {
      if (!q) return;
      const now = Number(q.value.trim().replace(',', '.')) || 0;
      // (what stands there is said each time: with another diameter in the same form the service has just forgotten it)
      if (now || (of(n) || {}).good) await tell({ action: 'good', tool: n, minutes: now || null });
    },
    /** the steps under Get ready to cut: one for a tool with less left than the program needs */
    steps() {
      const wear = (ctx.shop() || {}).wear, p = ctx.program();
      if (!wear || !p || !p.result || !Object.values(wear).some((w) => w.good > 0)) return [];
      const line = ctx.line(), from = ctx.from() || 0;
      if (needs.line !== line || needs.from !== from) needs = { line, from, by: line.at.length === p.result.segments.length + 1 ? needsOf(line, p.result.segments, from) : new Map() };
      const out = [];
      for (const [n, minutes] of needs.by) {
        const s = shortOf(n, of(n), ctx.real(minutes));
        if (!s) continue;
        const { cut, good } = of(n), key = [p.title, n, cut, good, s.tell].join(' '), put = ['New one is in', () => fresh(n)], go = [s.whole ? 'Cut with it anyway' : 'All right', () => { ticked.add(key); }];         // (for this cut: after it there is less left, and it is asked again)
        out.push({ id: `worn${n}`, name: `T${n} is worn`, done: ticked.has(key), tell: s.tell, ...(s.whole ? { act: put, also: go } : { name: `T${n} wears out`, act: go, ...(cut >= LEAST ? { also: put } : {}) }) });
      }
      return out;
    },
  };
  return api;
}
