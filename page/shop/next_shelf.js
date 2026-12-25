// next_shelf.js - the shop's shelf on the page: the list of bars, plates and offcuts (from the menu), in 1 Part the piece that a part is best cut from, and
// after a run the question whether it comes off the shelf, with what is left of it going back. Nothing is taken by itself, and without a shelf nothing of this
// is seen. Which piece it is: shop_shelf.js; who keeps it: shop_shelf.py.
import { proposals, nothingFits, pieceSaid, sizeSaid, sawSaid, leftSaid, useOf, sameBlockAs, toAsk } from './shop_shelf.js';
import { heldInOne } from '../../simulator/vise-and-clamps/one_hold.js';
import { labelOf } from '../../planner/speeds-and-feeds/part_materials.js';
import { materialPick } from '../part/next_material.js';
import { typedLength } from '../../planner/read-program/next_steps.js';
import { usual } from '../../planner/usual.js';
import { DENSE } from '../../planner/speeds-and-feeds/part_materials.js';
import { guessOf, poundsOf } from '../money/next_price.js';

const FEW = 4;                          // others that are shown
const EMPTY = { pieces: [], uses: {} };
/** the shelf in what /api/shop says */
export const shelfIn = (shop) => (shop && shop.shelf) || EMPTY;
const some = (s) => s.pieces.length > 0 || Object.keys(s.uses).length > 0;

// ------------------------------------------------------------------ the online copy starts anew each time: its browser keeps the shelf and the first set-up
/** what to keep of what the service says now; was: what it said before. {'shop-shelf': text, 'shop-first': text}: only what has changed, and nothing is written over with nothing that was never seen */
export function toKeep(was, now) {
  const out = {};
  if (some(shelfIn(now)) || some(shelfIn(was))) out['shop-shelf'] = some(shelfIn(now)) ? JSON.stringify(shelfIn(now)) : '';
  if (now && now.first) out['shop-first'] = JSON.stringify(now.first);
  return out;
}
/** what to tell the service again: bodies for /api/shop. get(key): what the browser has kept */
export function toTell(now, get) {
  const read = (k) => { try { const v = JSON.parse(get(k) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };
  const shelf = some(shelfIn(now)) ? null : read('shop-shelf'), first = now && now.first ? null : read('shop-first');
  return [...(shelf ? [{ action: 'shelf', all: shelf }] : []), ...(first ? [{ action: 'first', done: !!first.done, have: first.have || [] }] : [])];
}

// ------------------------------------------------------------------ on the page
/**
 * at: {piece: the box in 1 Part, done: the one in 3 Program, list: the page of the shelf}
 * ctx: {el, mm(): lengths are typed and said in millimetres, post, say, info, ask, shop(), took(shop), vise(): or null, travel(): Promise([x, y, z] or null), may(): somebody may change it here, show(): opens the shelf,
 *  need(): the part on the card, {of: its drawing, part: [x, y, z], under, material, held, mm}, or null, make(of, block): its program with that block, busy(),
 *  patience: ms until a program that takes another block is one (for tests), now(): the loaded program, {name, block: {min, max}, version, material, whole: for more than one holding, program}, or null, run(): the newest run of it, or null}
 */
export function createShelf(at, ctx) {
  const { el } = ctx;
  let travel = null, asked = false, drawn = '', drawnDone = '', open = false, going = false, wish = null, typed = { kind: 'bar', material: 'aluminum' };          // wish: {use, of: the drawing, version}: the piece whose program is being made
  let held = { of: null, why: '' };
  const shelf = () => shelfIn(ctx.shop()), byId = (id) => shelf().pieces.find((q) => q.id === id), button = (text, act, cls = '', title = '') => { const b = el('button', cls, text); b.type = 'button'; b.title = title; b.onclick = act; return b; };
  async function send(body) {
    if (going) return false;
    going = true;
    try {
      const r = await ctx.post('/api/shop', { action: 'shelf', ...body });
      if (!r.ok) ctx.say(r.message); else if (r.message) ctx.info(r.message);
      if (r.shop) ctx.took(r.shop);
      return !!r.ok;
    } finally { going = false; render(); }
  }
  const money = (v) => { const sign = ((ctx.shop() || {}).price || {}).sign || '$', n = v < 10 ? v.toFixed(2) : String(Math.round(v)); return sign.length > 1 ? `${n} ${sign}` : sign + n; };

  // ---- which piece the loaded program is cut from
  const usedBy = (now) => { const use = now ? shelf().uses[now.name] : null, piece = use && byId(use.id); return piece && piece.material === (now.material || piece.material) && sameBlockAs(use, now.block) ? use : null; };
  /** the program that was asked for with a piece of the shelf has come: it is kept with it, when it is cut from that very block */
  function arrived(now) {
    if (!wish || going || !now || now.version === wish.version) return;
    const { use, of } = wish;
    if (sameBlockAs(use, now.block)) { wish = null; send({ use, program: now.name }); return; }
    // (what is known of its block can come a moment after the program itself)
    if (!wish.seen) { Object.assign(wish, { seen: now.version, until: Date.now() + (ctx.patience ?? 8000) }); setTimeout(render, (ctx.patience ?? 8000) + 50); return; }
    if (wish.seen === now.version && Date.now() < wish.until) return;
    const mine = wish.seen === now.version && (ctx.need() || {}).of === of;
    wish = null;
    if (mine) ctx.info('This program is not cut from that piece: it takes another block');
  }
  function take(p, need) {
    const now = ctx.now(), use = useOf(p);
    // (it has that block already)
    if (now && need.made && sameBlockAs(use, now.block)) { send({ use, program: now.name }); return; }
    wish = { use, of: need.of, version: now ? now.version : null };
    ctx.make(need.of, p.block);
  }
  /** for a program of one holding: can the vise hold the block as it is cut? '' or why not */
  function whyNot(now) {
    if (held.of !== now.program) {
      const { result, workpiece, tool_table: table } = now.program, segments = (result && result.segments) || [];
      held = { of: now.program, why: now.whole || !segments.length ? '' : heldInOne({ segments, workpiece, tool_table: table }, ctx.vise()).why || '' };
    }
    return held.why;
  }
  function row(p, need, first) {
    const d = el('div', 'shelf-row'), mm = need.mm, says = [sawSaid(p, mm), leftSaid(p, mm), p.cost ? `About ${money(p.cost)} of it.` : ''].filter(Boolean).join(' ');
    d.append(el('b', '', pieceSaid(p.piece, mm)), el('p', 'dim', says), ...p.says.map((t) => el('p', p.holds ? 'dim' : 'verdict bad', `${t}.`)));
    if (ctx.may()) { const b = button('Use it', () => take(p, need), first ? '' : 'quiet', `The program is made for a block of ${sizeSaid(p.block, mm)}`); b.disabled = ctx.busy(); d.append(b); }
    return d;
  }
  function renderPiece() {
    const { pieces } = shelf(), now = ctx.now(), use = usedBy(now), need = pieces.length ? ctx.need() : null, key = JSON.stringify([pieces, use, need && { ...need, of: 0 }, now && [now.name, now.version, now.block, now.material], ctx.vise(), travel, ctx.busy(), ctx.may()]);
    if (key === drawn) return;
    drawn = key;
    const box = at.piece;
    box.hidden = !need;
    if (box.hidden) { box.replaceChildren(); return; }
    if (!asked) { asked = true; ctx.travel().then((t) => { travel = t; render(); }).catch(() => {}); }
    if (use && need.made) {
      const piece = byId(use.id), p = { piece, saw: use.saw[0] || null, left: use.left }, why = need.held === 'clamps' ? '' : whyNot(now), bar = el('div', 'extras');
      box.replaceChildren(el('h3', '', 'From your shelf'), el('b', '', `${pieceSaid(piece, need.mm)}${piece.many > 1 ? `, one of ${piece.many}` : ''}`), el('p', 'dim', [sawSaid(p, need.mm), leftSaid(p, need.mm)].filter(Boolean).join(' ')),
        ...(why ? [el('p', 'dim', `The vise alone can't hold it like that: ${why}. Use clamps, or a thicker piece.`)] : []), bar);
      if (ctx.may()) bar.append(button('It is cut: take it off', () => send({ take: true, program: now.name, keep: use.left.map((_q, i) => i) }), 'quiet', use.left.length ? 'One less on the shelf, and what is left goes back' : 'One less on the shelf'), button('Not from the shelf', () => send({ use: null, program: now.name }), 'quiet', 'The program stays as it is'));
      return;
    }
    const all = proposals(pieces, need, { vise: ctx.vise(), travel }), [best, ...more] = all;
    if (!best) { box.replaceChildren(el('p', 'dim', `${nothingFits(pieces, need.material)}.`)); return; }
    const rest = el('details', 'lie');
    rest.open = open;
    rest.ontoggle = () => { open = rest.open; };
    rest.append(el('summary', '', `${Math.min(FEW, more.length)} other${more.length > 1 ? 's' : ''}`), ...more.slice(0, FEW).map((p) => row(p, need, false)));
    box.replaceChildren(el('h3', '', 'On your shelf'), row(best, need, true), ...(more.length ? [rest] : []));
  }
  function renderDone() {
    const now = ctx.now(), use = usedBy(now), run = ctx.run(), on = ctx.may() && toAsk(use, run), key = on ? JSON.stringify([now.name, use, run.id, byId(use.id)]) : '';
    if (key === drawnDone) return;
    drawnDone = key;
    at.done.hidden = !on;
    if (!on) { at.done.replaceChildren(); return; }
    const mm = ctx.mm(), piece = byId(use.id), bar = el('div', 'extras'), back = use.left.map((q) => { const l = el('label', 'keep'), c = el('input'); c.type = 'checkbox'; c.checked = true; l.append(c, el('span', '', `Put back what is left: ${sizeSaid(q.size, mm)}`)); return { l, c }; });
    bar.append(button('Take it off', () => send({ take: true, program: now.name, run: run.id, keep: back.flatMap((q, i) => (q.c.checked ? [i] : [])) }), 'solid'), button('No, leave it', () => send({ take: false, program: now.name, run: run.id }), 'quiet'));
    at.done.replaceChildren(el('p', '', `This was cut from your shelf: ${pieceSaid(piece, mm)}${piece.many > 1 ? `, one of ${piece.many}` : ''}. Take it off?`), ...back.map((q) => q.l), bar);
  }
  function render() { arrived(ctx.now()); renderPiece(); renderDone(); }

  // ---- the page of the shelf
  function form() {
    const f = el('form', 'shelf-form'), mm = ctx.mm(), k = mm ? 25.4 : 1, unit = mm ? 'mm' : 'in', two = (name, ...x) => { const r = el('div', 'two'); r.append(el('span', 'lbl', name), ...x); f.append(r); };
    const kind = el('select'), trio = el('div', 'trio'), field = (name, holder, key) => { const q = el('input'); Object.assign(q, { value: typed[key] || '', placeholder: holder, inputMode: 'text', autocomplete: 'off' }); q.setAttribute('aria-label', name); q.oninput = () => { typed[key] = q.value; }; return q; };
    kind.append(...[['bar', 'Bar, sawn to length'], ['plate', 'Plate'], ['off', 'Offcut']].map(([v, t]) => { const o = el('option', '', t); o.value = v; return o; }));
    kind.value = typed.kind;
    const sizes = () => usual('shelf', typed.kind + (mm ? '_mm' : ''));             // (in grey: what counts until somebody types another)
    kind.onchange = () => { typed.kind = kind.value; trio.querySelectorAll('input').forEach((q, i) => { q.placeholder = String(sizes()[i]); }); };
    trio.append(...['Long', 'Wide', 'Thick'].map((name, i) => field(name, String(sizes()[i]), name.toLowerCase())));
    two('What it is', kind);
    two(`Its size, ${unit}`, trio);
    two('Material', materialPick(el, typed.material, (v) => { typed.material = v; }));
    two('How many', field('How many', '1', 'many'));
    two('One costs', field('What one costs', 'by its weight', 'price'));
    f.append(el('button', 'solid', 'Put it on the shelf'));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const size = ['long', 'wide', 'thick'].map((q, i) => { const v = typedLength((typed[q] || '').trim() || String(sizes()[i])); return v > 0 ? v / k : NaN; }), many = (typed.many || '').trim() ? Number(typed.many) : 1, price = (typed.price || '').trim() ? Number(typed.price.replace(',', '.').replace(/[^\d.]/g, '')) : null;
      if (!size.every(Number.isFinite)) { ctx.say(`Its size: type three numbers, such as ${mm ? '300, 100 and 12' : '12, 4 and 1/2'}`); return; }
      if (price !== null && !(price >= 0)) { ctx.say('What one costs: a number, or nothing'); return; }
      const plate = typed.kind !== 'bar', bySize = plate ? [...size].sort((a, b) => b - a) : size;          // (a plate is thinnest where it is thick)
      if (await send({ piece: { kind: plate ? 'plate' : 'bar', off: typed.kind === 'off', size: bySize, material: typed.material, many, ...(price ? { price } : {}) } })) { typed = { kind: typed.kind, material: typed.material }; list(); }
    };
    return f;
  }
  /** what a piece costs by its weight and the shop's price of the metal, or the usual one */
  function byWeight(q) {
    const price = (ctx.shop() || {}).price || {}, own = (price.per || {})[q.material], per = own ? (own[1] === 'kg' ? own[0] * 0.45359237 : own[0]) : guessOf('', q.material, price.sign);
    return DENSE[q.material] ? poundsOf({ min: [0, 0, 0], max: q.size }, DENSE[q.material]) * per : 0;
  }
  /** for a shelf nobody has written down yet: the bars and plates that most shops have */
  async function fill() {
    const k = ctx.mm() ? 25.4 : 1;
    for (const [kind, material, size] of usual('shelf', ctx.mm() ? 'stock_mm' : 'stock')) if (!(await send({ piece: { kind, material, size: size.map((v) => v / k), many: 1 } }))) break;
    list();
  }
  function list() {
    const mm = ctx.mm(), { pieces } = shelf(), rows = [], vol = (q) => q.size[0] * q.size[1] * q.size[2];
    for (const m of [...new Set(pieces.map((q) => q.material))].sort()) {
      rows.push(el('h3', '', labelOf(m)));
      for (const q of pieces.filter((x) => x.material === m).sort((a, b) => vol(b) - vol(a))) {
        const d = el('div', 'shelf-piece'), b = el('span', 'grow', pieceSaid(q, mm)), { id, ...rest } = q;
        d.append(b, ...(q.price || byWeight(q) ? [el('span', 'dim', q.price ? money(q.price) : `about ${money(byWeight(q))}`)] : []));
        if (ctx.may()) d.append(button('\u2212', async () => { if (q.many > 1) { if (await send({ piece: { ...rest, id, many: q.many - 1 } })) list(); } else if (await ctx.ask(`Take the last one off the shelf: ${pieceSaid(q, mm)}?`, 'Take it off') && await send({ drop: id })) list(); }, 'quiet', 'One less'));
        d.append(el('b', '', String(q.many)));
        if (ctx.may()) d.append(button('+', async () => { if (await send({ piece: { ...rest, id, many: q.many + 1 } })) list(); }, 'quiet', 'One more'));
        rows.push(d);
      }
    }
    at.list.replaceChildren(el('p', 'dim', pieces.length ? 'For each part the page proposes the piece that wastes least.' : 'Say what bars, plates and offcuts you have. For each part the page then proposes the piece that wastes least and that your vise can hold.'), ...rows, ...(ctx.may() && !pieces.length ? [button('Put a usual stock on it', fill, '', 'The bars and plates that most small shops have, one of each. Take off what you have not got')] : []), ...(ctx.may() ? [el('h3', '', 'Another piece'), form()] : []));
  }
  return {
    render, list,
    /** for the menu and the page of the shop */
    words() { const n = shelf().pieces.reduce((a, q) => a + q.many, 0); return n ? `${n} piece${n > 1 ? 's' : ''}` : 'nothing on it yet'; },
  };
}
