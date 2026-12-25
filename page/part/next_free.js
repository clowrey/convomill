// next_free.js - "Cut free at the end" on the card of a drawing, under how it is held: tabs, a thin skin, or all the way through; for a part that no vise holds the clamps and a block with
// room for them; and what is said of it on the page and the setup sheet. How it is cut: part_free.js.
import { HOLDS, SKIN, TAB, noVise, blockFor, afterwards, cleanFree } from '../../planner/holding/part_free.js';
import { findOutline } from '../../planner/outside/part_outline.js';
import { placePart } from '../../planner/part_geom.js';
import { blockSize, blockWith } from '../../planner/read-files/step_design.js';
import { typedLength } from '../../planner/read-program/next_steps.js';

const TITLE = /^CUT IT FREE /;
/** how a program cuts its part free, by its list of cuts: {hold, words: what holds it, after: what to do then}; null: not by a ring */
export function ringOf(cuts) {
  const c = (cuts || []).find((q) => TITLE.test(q.title || '') && !q.skip), notes = (c && c.notes) || [], n = notes.map((x) => /^(\d+) tabs /.exec(x)).find(Boolean), skin = notes.map((x) => /^a skin of ([\d.]+) /.exec(x)).find(Boolean);
  if (!c) return null;
  const hold = n ? 'tabs' : skin ? 'skin' : 'through';
  return { hold, words: n ? `${n[1]} tabs hold the part at the end` : skin ? `A skin of ${skin[1]} holds the part at the end` : 'Nothing but what holds it inside keeps the part at the end', after: afterwards(hold) };
}
/** for "Held" on the page and the setup sheet; clamped: clamps are said besides */
export const heldFree = (ring, clamped) => (ring ? `${clamped ? '. They stand' : ' on a board, with clamps or tape'} outside of the ring that is cut round the part. ${ring.words}. ${ring.after}` : '');

/** A new part on the card that no vise holds and that is cut from the top alone: clamps, and a block with room for the ring and for them. d: the drawing, nothing said of how it is held; r: the part, as built, alone(): is it cut from the top only?
 *  -> {size: the block's, in the drawing's units, words: why}, or null */
export async function proposed(d, r, { open = 6, alone }) {
  if (d.name || d.heldSaid || d.grip || d.clamps || d.way === 'own') return null;
  const setup = r.setups[0], b = placePart({ ...r, edges: [] }, setup, 'inch').bounds, k = d.units === 'mm' ? 25.4 : 1, outline = findOutline(r, setup);
  const why = noVise(outline, b.max[2] - b.min[2], open);
  if (!why || !await alone()) return null;
  const part = [0, 1, 2].map((a) => +((b.max[a] - b.min[a]) * k).toFixed(4)), size = blockWith(d.way || 'part', part, d.units, blockFor(outline.box, 0.5).map((v) => v * k));
  return { size: size || blockSize(d.way, part, d.units), words: `${{ round: 'It has no two flat sides for a vise', thin: 'It is too thin for a vise', wide: 'It is too wide for the vise' }[why]}: so clamps hold a bigger block, and only a ring is cut round the part, last of all. Other ways: Held, with the block` };
}

/** ctx: {el, cuts(d): the list of cuts of its program, or null, redraw(): the card} */
export function createFree({ el, cuts, redraw }) {
  const short = (v, d) => String(+(v * (d.units === 'mm' ? 25.4 : 1)).toFixed(d.units === 'mm' ? 2 : 4));
  return {
    /** the lines under how it is held; hidden where a vise holds it */
    rows(d) {
      const all = el('div', 'clamps'), ring = ringOf(cuts(d)), now = cleanFree(d.cutFree) || { hold: 'tabs' }, inch = d.units === 'mm' ? 25.4 : 1;
      all.hidden = !!d.grip || !(d.clamps || ring || cleanFree(d.cutFree));
      if (all.hidden) return all;
      const row = (name, x) => { const q = el('div', 'two'); q.append(el('span', 'lbl', name), x); all.append(q); }, set = (more) => { d.cutFree = { ...now, ...more }; d.open = true; redraw(); };
      const pick = el('select');
      pick.append(...HOLDS.map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; }));
      pick.value = now.hold;
      pick.setAttribute('aria-label', 'Cut free at the end');
      pick.onchange = () => { d.cutFree = { hold: pick.value }; d.open = true; redraw(); };
      row('Cut free at the end', pick);
      const input = (label, value, none, take) => { const q = el('input'); Object.assign(q, { value, placeholder: none, inputMode: 'decimal', autocomplete: 'off', spellcheck: false }); q.setAttribute('aria-label', label); q.onchange = () => { const v = q.value.trim() ? typedLength(q.value) : undefined; if (v === null || (v !== undefined && !(v > 0))) { q.classList.add('bad'); return; } take(v); }; return q; };
      const unit = d.units === 'mm' ? 'mm' : 'in';
      if (now.hold === 'tabs') {
        const pair = el('div', 'pair'), had = ring && ring.hold === 'tabs' ? (/^\d+/.exec(ring.words) || [''])[0] : '';
        pair.append(input('How many tabs', now.count || '', had || 'by itself', (v) => set({ count: v })), input('How high the tabs are', now.high ? short(now.high, d) : '', short(TAB, d), (v) => set({ high: v && v / inch })));
        row(`Tabs: how many, how high, ${unit}`, pair);
        all.append(el('p', 'dim', 'Small bridges to the rim. Saw them through at the end and file them off.'));
      } else if (now.hold === 'skin') {
        row(`The skin, ${unit}`, input('How thick the skin is', now.thick ? short(now.thick, d) : '', String(SKIN[d.units === 'mm' ? 'mm' : 'inch']), (v) => set({ thick: v && v / inch })));
        all.append(el('p', 'dim', 'For thin plates and small parts. Break the part out at the end and sand the skin off.'));
      } else all.append(el('p', 'verdict bad', 'The part comes loose at the end, and the cutter can throw it. Only with a screw or a clamp through a hole in the part that holds it by itself.'));
      return all;
    },
    /** what makeProgram() takes for it; before: what its program was made with */
    ask: (d, before) => { const v = cleanFree(d.cutFree) || cleanFree(before); return v ? { cutFree: { ...(v.hold === 'skin' && !v.thick && d.units === 'mm' ? { thick: SKIN.mm / 25.4 } : {}), ...v } } : {}; },
    wish: (d) => cleanFree(d.cutFree) || 0,
  };
}
