// next_holder.js - tool holders on the page: the look whether one hits anything in the open program (holder_check.js) and what the card says of it, with "Show me"; what the 3D view draws
// over the cutter (holder_view.js); the holder of a tool in its form on the Tools page, and the spindle's nose under This shop. What a holder is: holder.js.
import { SHAPES, holderOf, usualShape, rowsFrom, rowsText, NOSE_USUAL } from '../../planner/tools/holder.js';
import { setTools, checkHolders, hitWords } from '../../planner/check/holder_check.js';
import { lengthsOf } from '../../planner/tools/part_reach.js';
import { typedLength } from '../../planner/read-program/next_steps.js';

const MOST = 3;              // tools named on the card

/** ctx: {el, mm(), len(v): in words, stage, program(), tools(): of the open program, in inches with their words, holders(): what the shop has said (tools.machine.holders), asked(n): how far the program says it sticks out, inches, or 0,
 *  name(n), open(n): its form on the Tools page, show(what), found(): something new to say, idle(): nothing runs, save(body) -> '' or what is wrong, later(f): run it when the page has drawn} */
export function createHolders(ctx) {
  const { el, stage } = ctx;
  let of = '', at = null, set = new Map(), found = null, waits = false;
  const key = () => { const p = ctx.program(); return JSON.stringify([ctx.holders() || null, ctx.tools().map((t) => [t.tool, t.diameter, t.comment, ctx.asked(t.tool)]), stage.holds().map((h) => [h.from, h.to, h.block, h.boxes.length, h.boxes.map((b) => [b.lo, b.hi])]), p && p.version]); };
  /** what is over each tool in the view: as far out as the program says, or as its edges are long, and never further than it can */
  function dress() {
    const bad = new Set(found ? found.hits.map((h) => h.tool) : []);
    stage.setHolders((n) => { const q = set.get(n); if (!q) return null; const { holder } = q; return { up: bad.has(n) ? q.out : Math.min(q.can.most, Math.max(q.out, q.asked ? lengthsOf(q.tool).edge : 0)), rows: [...holder.rows, [holder.nose.d, holder.nose.d, holder.nose.long]] }; }, found ? found.bad : new Set());
  }
  function work() {
    waits = false;
    const p = ctx.program();
    if (!p || !p.result || !ctx.idle()) return;
    const now = key();
    if (p === at && now === of) return;
    at = p;
    of = now;
    set = setTools(ctx.tools(), ctx.holders(), ctx.asked);
    try { found = checkHolders({ segments: p.result.segments, set, places: stage.holds() }); } catch (e) { console.warn('holders:', e); found = { hits: [], bad: new Set(), failed: true }; }
    dress();
    ctx.found();
  }
  const me = {
    /** looks again when anything it hangs on is another; after the page has drawn */
    look() { if (waits) return; waits = true; ctx.later(work); },
    now: work,
    get found() { return at === ctx.program() ? found : null; },
    /** how far tool n must stick out so that its holder hits nothing, inches: {need, can: does it reach that far, what: that it would hit, as text}, or null: it hits nothing as it is */
    needs(n) { const h = ((me.found || {}).hits || []).find((q) => q.tool === n), q = h && set.get(n); return q ? { need: h.need, can: h.need <= q.can.most, what: h.nose ? 'the spindle\'s nose hits' : 'its holder hits' } : null; },
    /** for the card */
    rows() {
      const f = me.found;
      if (!f) return [];
      if (f.failed) return [el('p', 'verdict', 'Whether a tool holder hits anything could not be looked at')];
      const out = f.hits.slice(0, MOST).map((h) => {
        const q = set.get(h.tool), known = q.can.sure && q.holder.sure && (!h.nose || q.holder.nose.sure), p = el('p', known ? 'verdict bad' : 'verdict', hitWords(h, q, ctx.name(h.tool), ctx.len)), b = el('button', '', 'Show me');
        b.onclick = () => me.show(h);
        p.append(b);
        if (!known) { const c = el('button', '', 'Say what it is'); c.title = 'Its length and its holder, on the Tools page'; c.onclick = () => ctx.open(h.tool); p.append(c); }
        return p;
      });
      if (f.hits.length > MOST) out.push(el('p', 'dim', `The holders of ${f.hits.length - MOST} more tools hit something`));
      if (f.more) out.push(el('p', 'dim', 'The holders were not looked at to the end: this program is too long'));
      return out;
    },
    async show(h) {
      await ctx.show('stock');
      const go = () => stage.lookAt(h.at, { seg: h.i, az: -0.6, el: 0.25, half: Math.max(1.2, 0.8 * h.need) });
      // (the first look brings its holding into the view, the second one the place)
      go();
      ctx.later(() => ctx.later(go));
    },
    /** the field in a tool's form. t: the row of the tool table, or null: a new one -> {read(): what is said: {is}, or {wrong}, keep(tool, d) -> '' or what is wrong} */
    field(t, form) {
      const mm = ctx.mm(), d = t ? t.diameter / (mm ? 25.4 : 1) : 0, tool = t ? { ...t, diameter: d } : null, mine = tool ? holderOf(tool, ctx.holders()) : null, l = el('label', 'wide', 'Its holder'), pick = el('select'), own = el('input');
      const opt = (v, text) => { const o = el('option', '', text); o.value = v; pick.append(o); };
      opt('', tool ? `Not said: ${SHAPES[usualShape(tool)].name.toLowerCase()} assumed` : 'Not said');
      for (const [id, s] of Object.entries(SHAPES)) opt(id, s.name);
      opt('own', 'Another one: type its size');
      const was = mine && mine.sure ? mine.is : '', text = was === 'own' ? rowsText(mine.rows, mm) : '';
      pick.value = was;
      Object.assign(own, { value: text, autocomplete: 'off', placeholder: mm ? '34 x 24, 34 to 45 x 15' : '1.34 x 0.95, 1.34 to 1.75 x 0.6', title: `Wide x high in ${mm ? 'mm' : 'inches'}, from the tool's end upwards, with commas between` });
      own.setAttribute('aria-label', 'The size of its holder: wide x high, from the tool\'s end upwards');
      own.hidden = was !== 'own';
      pick.onchange = () => { own.hidden = pick.value !== 'own'; };
      l.append(pick, own);
      form.append(l);
      const read = () => { if (pick.value !== 'own') return { is: pick.value || null }; const rows = rowsFrom(own.value, mm); return rows ? { is: rows } : { wrong: `Its holder: type wide x high from the tool's end upwards, such as ${own.placeholder}` }; };
      return { read, async keep(n, wide) {
        const now = read(), same = pick.value === was && (was !== 'own' || own.value.trim() === text), moved = mine && mine.sure && Math.abs(wide - d) > 1e-6;
        if (now.wrong || (same && !moved)) return now.wrong || '';
        return ctx.save({ action: 'holder', tool: n, d: wide, is: now.is });
      } };
    },
    noseWords() { const n = (ctx.holders() || {}).nose || NOSE_USUAL; return `${ctx.len(n.d)} wide${(ctx.holders() || {}).nose ? '' : ' (assumed: say what yours is)'}`; },
    /** the form of the spindle's nose */
    noseForm(done = () => {}) {
      const mm = ctx.mm(), k = mm ? 25.4 : 1, n = (ctx.holders() || {}).nose, f = el('form', 'vise-form'), oops = el('p', 'verdict bad'), b = el('button', 'solid', 'Keep it');
      const field = (name, v, usual) => { const l = el('label', 'two'), i = el('input'), say = (x) => String(+(x * k).toFixed(mm ? 1 : 3)); Object.assign(i, { value: v ? say(v) : '', placeholder: say(usual), inputMode: 'text', autocomplete: 'off' }); l.append(el('span', 'lbl', `${name}, ${mm ? 'mm' : 'in'}`), i); f.append(l); return i; };
      const wide = field('Its nose is wide', n && n.d, NOSE_USUAL.d), long = field('It is that wide up to', n && n.long, NOSE_USUAL.long);
      oops.hidden = true;
      f.append(el('p', 'dim', 'The end of the spindle over the tool holder, and how far up nothing is wider. What is above that is not looked at.'), oops, b);
      f.onsubmit = async (e) => {
        e.preventDefault();
        const [d, l] = [wide, long].map((i) => typedLength(i.value.trim())), wrong = d > 0 && l > 0 ? await ctx.save({ action: 'holder', nose: { d: d / k, long: l / k } }) : !wide.value.trim() && !long.value.trim() ? await ctx.save({ action: 'holder', nose: null }) : 'Type both, such as 3.5 and 3';
        oops.hidden = !wrong;
        oops.textContent = wrong || '';
        if (!wrong) done();
      };
      return f;
    },
  };
  return me;
}
