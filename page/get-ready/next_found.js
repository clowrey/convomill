// next_found.js - "Find it with the probe" after every new clamping of a program for a whole part: at a turn, where it takes the place of "it sits against the stop",
// and after the first clamping, as a check of the zero. What is there to touch follows from the piece as the program has cut it by then (whole_now.js, find_piece.js); the
// box with its buttons is next_inspect.js's; here one follows the other: each vise with a zero of its own in turn, then the holding's zero is taken, and the list of
// Get ready goes on with the next tool, which comes into the spindle in the place of the probe.
import { pieceToFind, partIn, setupOf } from '../../planner/read-program/whole_now.js';
import { placesOf } from '../../planner/several-parts/part_copies.js';
import { placePart } from '../../planner/part_geom.js';

/** how far a piece may be off where several vises share one zero: what is cut then has to fit what was cut before; round a raw block only the metal to spare counts */
export const SHARED = 0.005;
export function roomFor(h, part) {
  if (h.n > 1 || !part) return { X: SHARED, Y: SHARED, Z: SHARED };
  const spare = (a) => Math.max(SHARED, Math.min(part.min[a] - h.box.min[a], h.box.max[a] - part.max[a]) - 0.01);
  return { X: spare(0), Y: spare(1) };
}

/** what to do when the zero of a holding is known from nothing: the probe would not know where to begin */
export const NOWHERE = 'Where it lies now can\'t be computed: set X, Y and Z below, with the probe on a corner or by hand';
/**
 * ctx: {el, inspect: next_inspect.js's, stations(): of the open program (stationsOf()), program(), whole(), made(): the part as built, or null, tools(): [{tool, diameter, comment, profile}] in inches,
 *  post(path, body), turned(body) -> true: what the service does at a turn, say, info, state(), show(): the list of Get ready, set(): the first zero is set, redraw()}
 */
export function createFound(ctx) {
  let note = '', at = null;
  const names = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59', 'G59.1', 'G59.2', 'G59.3'];
  /** the piece of station k; {why}: it can't be worked out */
  function pieceOf(k, nth = 0) {
    const all = ctx.stations(), p = ctx.program(), w = ctx.whole(), made = ctx.made();
    if (!p || !p.result || !all[k]) return { why: 'What lies there is not known: this program has no part behind it' };
    try { return pieceToFind(all, k, p.result.segments, ctx.tools(), made && w ? partIn(made, w) : null, nth); } catch (e) { console.error(e); return { why: `It could not be worked out: ${e.message}` }; }
  }
  /** Finds the piece of the service's holding k in each vise that has a zero of its own, then done(). false: it can't be found like that, which is said */
  async function open(k) {
    const st = ctx.state(), t = st.turns && st.turns.holdings[k], first = !(t && t.stop), all = ctx.stations(), got = pieceOf(k);
    note = '';
    if (!t) return false;
    if (got.why) { ctx.say(got.why); return false; }
    if (!first && !t.against && t.zero !== 'found') { ctx.say(NOWHERE); return false; }
    // (its zero as the stop has it: where the probe begins to look. After a run that was ended there it is that already)
    if (!first && t.against) { const r = await ctx.post('/api/setup', { action: 'turn_zero', holding: k, how: 'stop' }); if (!r.ok) { ctx.say(r.message); return false; } }
    const zeros = (all[k].h.zero && all[k].h.zero.all) || [t.wcs], said = [], taken = [], wrong = [], many = all[k].h.copies, row = zeros.length < 2 && many && many.way === 'vises' && !many.wcs ? placesOf(many).length : 1;
    at = { k, version: ctx.program().version };
    const one = async (n) => {
      if (row > 1 && n && n < row) {
        // (the others are cut with the same zero: they are only looked at)
        const next = pieceOf(k, n), made = ctx.made(), h = all[k].h;
        if (next.why) { said.push(`Vise ${n + 1}: ${next.why}`); one(n + 1); return; }
        ctx.inspect.find(next.piece, { ...next.o, title: `${t.words}, vise ${n + 1} of ${row}`, shared: roomFor(h, made && placePart(made, setupOf(h), 'inch').bounds) }, (f) => { said.push(`Vise ${n + 1}: ${f.text}`); if (f.far) wrong.push(n + 1); one(n + 1); });
        ctx.show();
        return;
      }
      if (n >= Math.max(zeros.length, row)) { await end(k, t, first, said, taken, wrong); return; }
      if (st.wcs !== zeros[n] || n) { const r = await ctx.post('/api/setup', { action: 'select_wcs', index: names.indexOf(zeros[n]) + 1 }); if (!r.ok) { ctx.say(r.message); return; } }
      ctx.inspect.find(got.piece, { ...got.o, title: `${t.words}${zeros.length > 1 ? `, vise ${n + 1} (${zeros[n]})` : row > 1 ? `, vise 1 of ${row}` : ''}` }, (f) => { said.push(`${Math.max(zeros.length, row) > 1 ? `Vise ${n + 1}: ` : ''}${f.taken ? f.text.replace(/: take the measured.*$/, ', put right') : f.text}`); if (f.taken) taken.push(n); one(n + 1); });
      ctx.show();
    };
    await one(0);
    return true;
  }
  /** all vises are looked at: the zero is taken as it was measured, or as it is computed against the stop */
  async function end(k, t, first, said, taken, wrong = []) {
    const zeros = names.indexOf(t.wcs) + 1;
    note = said.join('. ');
    if (first) { if (ctx.state().wcs !== t.wcs) await ctx.post('/api/setup', { action: 'select_wcs', index: zeros }); ctx.set(); } else if (!await ctx.turned({ action: 'turn_zero', holding: k, how: taken.length || !t.against ? 'found' : 'stop' })) return;
    ctx.info(`${note}. ${taken.length ? 'Its zero is where it was measured' : 'Its zero stays as it was'}. Take the probe out: the next tool comes in`);
    if (wrong.length) ctx.say(`Vise ${wrong.join(' and ')} is too far off for the zero that all of them share`);
    ctx.redraw();
  }
  /** the service's holding that the next start is at: 0 the first */
  const next = (s) => (s.turns ? s.turns.next ?? 0 : null);
  return {
    open,
    /** what was found for that holding, in words, while the same program is open */
    said: (k) => (at && note && at.k === k && ctx.program() && at.version === ctx.program().version ? note : ''),
    /** the line below the list of Get ready: at a turn always, after the first clamping where there is a probe and its zero is set; null: nothing to offer. zero: the first zero is set */
    row(s, zero) {
      const k = next(s), t = k === null ? null : s.turns.holdings[k];
      if (!t || !(s.inspect || {}).can || (k ? !t.against : !zero || !((s.probe || {}).tool > 0))) return null;
      const li = ctx.el('li', 'extras'), b = ctx.el('button', 'quiet', k ? 'Find it with the probe' : 'Check with the probe how it lies'), text = this.said(k);
      b.title = 'The probe touches it and says how far it is from where it should be';
      b.onclick = () => open(k);
      li.append(b, ...(text ? [ctx.el('p', 'dim', `With the probe: ${text}`)] : []));
      return li;
    },
    key: (s) => [next(s), !!(s.inspect || {}).can, (s.probe || {}).tool, note, at && at.k],
  };
}
