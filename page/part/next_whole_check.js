// next_whole_check.js - what the card's check says of a program for a whole part (part_whole.js), beside the look from above at each holding: under the ledges of its
// T-slots and grooves, holding by holding (undercut_check.js), its clamps (next_clamps.js), the vise it stands in, and what is still uncut at the end. That last one comes
// with the plan; once somebody has changed the program's text by hand it is worked out anew from its moves (whole_now.js), beside the page.
import { checkUndercuts, undercutFaults, undercutAsks, lookingAt, sayUnder } from '../../planner/check/undercut_check.js';
import { intoVise, unlike, partIn } from '../../planner/read-program/whole_now.js';
import { placesOf, ofMany } from '../../planner/several-parts/part_copies.js';

const upper = (t) => t.charAt(0).toUpperCase() + t.slice(1), lower = (t) => (/^T\d/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));
/** The checks of all holdings, as underAll() has them, one with each step */
export function* underEach({ res, whole, stations, segments, tools }) {
  const all = partIn(res, whole);
  for (const s of stations) {
    if (s.h.fixture || stations.findIndex((q) => q.h === s.h) !== s.k) continue;      // (one that is made part by part is the same each time)
    const setup = all.setups.find((q) => q.face === s.h.face), mine = segments.slice(s.from, s.to), row = { k: s.k, h: s.h, under: null };
    // (what another holding gets to straight from above is none of this one's)
    try { row.under = checkUndercuts({ res: { ...all, setups: [...all.setups.filter((q) => q !== setup), setup] }, setup, segments: mine, tools, block: s.k ? null : { min: s.box.min, max: s.box.max }, places: placesOf(s.h.copies) }); } catch (e) { console.warn('undercut:', e); row.under = { failed: true }; }
    yield row;
  }
}
/** The checks of all holdings: [{k, h, under: checkUndercuts()'s or null, failed}]. o: {res: the part, whole, stations, segments, tools} */
export const underAll = (o) => [...underEach(o)];
/** the names of the cuts that were left out of a holding, as that has them: the first one's have no side in front (keyIn() in part_whole.js) */
export const keysOf = (keys, h, first) => keys.filter((k) => (h.face === first ? !/^J?[+-][XYZ] /.test(k) : k.startsWith(`${h.face} `))).map((k) => (h.face === first ? k : k.slice(3)));

/** ctx: {program(), whole(), stations(), made(): the part as built, or null, tools(): in inches, len(v), mm(), table(): the unit of the tool table, leftKeys(): cuts left out, cuts(): the list of cuts, without(): faces left out,
 *  worker(what, ...): leftAway() in make_away.js, stage, show(what)} */
export function createWholeCheck(ctx) {
  let of = [], found = null, anew = { of: null, check: null };
  let todo = null;          // what has to be looked at for `found`, null: nothing, or it was
  function news() {
    const p = ctx.program(), whole = ctx.whole(), res = ctx.made(), key = [p, whole, res, p ? JSON.stringify(ctx.tools().map((t) => t.comment)) : ''];
    if (of.length && key.every((v, i) => v === of[i])) return;
    of = key;
    found = null;
    todo = p && p.result && whole && res ? { res, whole, stations: ctx.stations(), segments: p.result.segments, tools: ctx.tools() } : null;
  }
  const foundOf = (o, rows) => ({ rows, vise: intoVise(o.stations, o.segments, o.tools), unlike: unlike(o.stations, o.segments) });
  /** what is found holding by holding, for the program and the part that are there now */
  function look() {
    news();
    if (todo) { const o = todo; todo = null; found = foundOf(o, underAll(o)); }
    return found;
  }
  /** brings a place of one holding into view */
  async function show(k, f = null) {
    const { stage } = ctx, s = stage.stations[k];
    if (!s) return;
    stage.scrubTo(stage.startOf(k));
    await ctx.show(f ? 'part' : 'stock');
    requestAnimationFrame(() => requestAnimationFrame(() => { if (f) stage.lookAt(f.at, { ...lookingAt(f), ...(f.i >= 0 ? { seg: s.from + f.i } : {}) }); }));
  }
  const by = (h) => (h.fixture ? 'Where the soft jaws are cut' : `With its ${h.side.toLowerCase()} up`);
  return {
    look, show,
    /** look() in steps, each after breath() */
    async lookSoon(breath) {
      news();
      const o = todo, rows = [];
      if (!o) return;
      for (const row of underEach(o)) { rows.push(row); await breath(); if (todo !== o) return; }
      found = foundOf(o, rows);
      todo = null;
    },
    /** what was found under the ledges in the holding at this place, for COMPARE's words: all of them at the last one, where it shows the whole piece */
    unders(k) { const r = look(), rows = r ? r.rows : [], last = k === ctx.stations().length - 1; return rows.filter((q) => q.under && (last || q.k === k)).map((q) => q.under); },
    /** The check that came with the plan, or the one of the program as it is since somebody changed it: {check, anew: true}; {check, stale: true}: it could not be worked out */
    async left() {
      const p = ctx.program(), whole = ctx.whole(), res = ctx.made();
      if (!p || !p.by_hand || !whole) return { check: whole && whole.check };
      if (anew.of === p) return anew.check ? { check: anew.check, anew: true } : { check: whole.check, stale: true };
      anew = { of: p, check: null };
      try { anew.check = res ? await ctx.worker({ res, whole, stations: ctx.stations().map((s) => ({ ...s })), segments: p.result.segments, tools: ctx.tools(), cuts: ctx.cuts(), without: ctx.without() }) : null; } catch (e) { console.warn('what is left:', e); }
      return anew.check ? { check: anew.check, anew: true } : { check: whole.check, stale: true };
    },
    /** the same holdings with that check, for the list of cuts */
    as: (whole) => (whole && anew.of === ctx.program() && ctx.program().by_hand ? { ...whole, check: anew.check || { ...whole.check, done: false, words: STALE } } : whole),
    /** The card's verdict ({ok, text, show, look, asked}) with what is wrong in one of the holdings said first */
    judge(verdict) {
      const r = look(), mm = ctx.mm(), first = ctx.whole().holdings[0].face;
      if (!r) return verdict;
      const bad = [], asks = [], out = [];
      let unsure = false;
      for (const q of r.vise) bad.push({ k: q.k, h: q.h, text: `a cutter goes ${ctx.len(q.deep)} into ${{ jaws: 'a jaw of its vise', stop: 'where its stop stands', bolt: 'a bolt that holds its plate on the table' }[q.what] || `the ${q.what}${/^(washer|screw)$/.test(q.what) ? ' that holds it' : ' under it'}`}${q.n > 1 ? `, in vise ${q.n}` : ''}` });
      for (const q of r.unlike) bad.push({ k: q.k, h: q.h, text: `vise ${q.n} is cut otherwise than the first` });
      for (const { k, h, under } of r.rows) {
        if (!under) continue;
        for (const f of undercutFaults(under, ctx.len, mm, keysOf(ctx.leftKeys(), h, first))) (f.kind === 'out' ? out : bad).push({ k, h, f, text: f.text });
        const a = undercutAsks(under, ctx.len, mm, ctx.table());
        if (a) asks.push(a);
        unsure ||= !!under.failed || (under.blind || []).length > 0 || (under.other || []).length > 0;
      }
      let v = verdict;
      if (out.length && !bad.length && !v.asked && v.ok !== false) v = { ...v, ok: null, asked: true, text: `${upper(out[0].text)}: you left ${/ are not/.test(out[0].text) ? 'them' : 'it'} out. ${v.text}`, show: true, look: () => show(out[0].k, out[0].f) };
      if (bad.length) {
        const said = `${by(bad[0].h)}${/^(cuts|leaves) /.test(bad[0].text) ? ' it' : ','} ${bad[0].text}${bad.length > 1 ? `, and ${bad.length - 1} more like that` : ''}`;
        v = { ...v, ok: false, asked: false, show: true, text: v.ok === false ? `${v.text}. Besides, ${lower(said)}` : said, look: v.ok === false && v.look ? v.look : () => show(bad[0].k, bad[0].f || null) };
      }
      if (!bad.length && !out.length && !unsure && v.ok) v = { ...v, text: sayUnder(v.text, r.rows.map((q) => q.under)) };
      // (a look that broke off has not found that all is made)
      if (r.rows.some((q) => q.under && q.under.failed)) v = { ...v, text: v.text.replace(/^All of it is made/, 'By its plan all of it is made') };
      if (asks.length) v = { ...v, unsure, ok: unsure && v.ok ? null : v.ok, text: `${v.text.replace(/\.$/, '')}. ${[...new Set(asks)].join('. ')}` };
      // (what is looked at of several in vises is the first one)
      const many = (ctx.whole().holdings.find((h) => h.copies && h.copies.way === 'vises') || {}).copies;
      return many ? ofMany(v, many) : v;
    },
  };
}
export const STALE = 'The program was changed by hand since it was planned. What is left on is not known';
