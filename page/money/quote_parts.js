// quote_parts.js - a part on a quote: what one costs when so many are wanted, worked out as Price does it (next_price.js), for any number and without the program being
// open again. A part keeps what the shop reckoned with in "own": minutes, what an hour costs, what is put on top. That is for the shop, and on the paper only where it says so (madeOf()).
// Pure functions, no page (test_next_papers.mjs). What a whole paper comes to is worked out by the service (papers.py).
import { changesIn, costOf, guessOf, handlingOf, heavyOf, money, numberIn, stuffOf, timeWords, withUsual } from './next_price.js';
import { timeline } from '../../planner/read-program/next_steps.js';
import { usual } from '../../planner/usual.js';

const POUND = 0.45359237;              // kilograms

/** an amount as somebody types it, in cents; null: nothing was typed, NaN: it is none */
export function centsIn(text) {
  const v = numberIn(text);
  if (v === null || Number.isNaN(v)) return v;
  const c = Math.round(v * 100);
  return Math.abs(c - v * 100) < 1e-4 && c <= 1e11 ? c : NaN;
}
export const centsText = (c) => (c === null || c === undefined ? '' : `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`);
/** '1, 10, 50' -> [1, 10, 50]; null: that can't be read */
export function numbersIn(text) {
  const list = String(text || '').split(/[\s,;/]+/).filter(Boolean).map(Number);
  return list.length && list.length <= 12 && list.every((n) => Number.isInteger(n) && n >= 1 && n <= 1e6) ? [...new Set(list)] : null;
}

/** what setting up for it costs once, with what is put on top. 0: nobody has said how long that takes */
export const setupOf = (own) => costOf({ hour: own.hour, setup: own.setup, percent: own.percent }, { many: 1, change: 0, sides: own.sides.map((s) => ({ minutes: 0, changes: 0, many: 1, plate: false, jaws: s.jaws })), pounds: 0, per: null }).all;
/** so many of them: {one, all, lines: of costOf()}, in cents. apart: the set-up stands on a line of its own, and is not in it */
export const reckon = (own, many, apart = false) => costOf({ hour: own.hour, setup: apart ? 0 : own.setup, next: own.next, percent: own.percent }, { many, change: own.change || 0, sides: own.sides, pounds: own.pounds || 0, per: own.per ?? null });
/** its prices worked out anew; those that somebody typed stay */
export function priced(p) {
  if (p.own) for (const s of p.steps) if (!s.hand) s.one = reckon(p.own, s.many, p.setup > 0).one;
  return p;
}
/** other numbers of it; what was there for one of them stays */
export function withNumbers(p, list) {
  const was = p.steps[p.pick], old = new Map(p.steps.map((s) => [s.many, s]));
  p.steps = list.map((many) => old.get(many) || { many, one: null, hand: false });
  p.pick = Math.max(0, list.indexOf(was ? was.many : -1));
  return priced(p);
}

/** what a part without a program costs until somebody types it, in cents: so long of the shop's hour */
export const byHand = (shop) => Math.round(withUsual(shop).hour * usual('paper', 'by_hand') / 60 * 100);
/** is this price a made-up one: neither typed nor worked out */
export const madeUp = (p, s) => !p.own && !s.hand && s.one !== null;
/** a part on a paper. item: {name, program, material, size, picture, many, own, one: a price without that, without: the material is not in it} */
export const partOf = (item) => priced({ name: item.name || '', program: item.program || '', picture: item.picture || '', size: item.size || '', material: item.material || '', note: item.without ? 'Without the material' : '', steps: [{ many: item.many || 1, one: item.one ?? null, hand: false }], pick: 0, setup: 0, own: item.own || null });

/**
 * the item for a program that is not open. got: of /api/papers?program=; previews: of /api/catalog/preview, one for each of got.sides, or null; shop: its prices (shop_facts.py); how: {machine: how fast it is, real(minutes)}
 * -> {item, unread: programs that can't be read}
 */
export function itemOf(got, previews, shop, { machine, real }) {
  const price = shop || {}, sides = [], unread = [], kept = (price.parts || {})[got.name.slice(0, 120)] || {};
  let wp = null;
  got.sides.forEach((q, i) => {
    const r = previews[i], segs = r && r.ok && r.result ? r.result.segments : null;
    if (!segs || !segs.length) { unread.push(q.name); return; }
    if (!wp) wp = r.workpiece || null;
    sides.push({ minutes: real(timeline(segs, machine).total), ...changesIn(segs), many: q.many || 1, plate: !!q.plate, ...handlingOf(r.whole) });
  });
  const words = (wp && wp.material) || got.material, stuff = stuffOf(words, ''), cost = (price.per || {})[stuff.key], guess = cost ? 0 : guessOf(words, '', price.sign), heavy = kept.weight;
  const per = cost ? (cost[1] === 'kg' ? cost[0] * POUND : cost[0]) : guess || null, pounds = (stuff.density ? heavyOf(wp, stuff.density) : 0) || (heavy ? (heavy[1] === 'kg' ? heavy[0] / POUND : heavy[0]) : 0) || heavyOf(wp, 0);
  const shop1 = withUsual(price), own = !sides.length || unread.length ? null : { hour: shop1.hour, setup: shop1.setup || 0, next: shop1.next || 0, percent: shop1.percent || 0, change: (machine || {}).change ?? 2, per, pounds, guess: !!guess, sides };
  return { item: { name: got.name, program: got.sides[0].file, material: words ? stuff.name : '', many: kept.many || got.sides[0].many || 1, own, without: !!own && (per === null || !pounds) }, unread };
}

/** what is on the paper below a part when the shop shows its costs there: {title, rows: [[words, cents]]}, or null: nobody has reckoned it. at: the part in the service's sums(). The rows
 *  always add up to what the paper asks for it: cents that are rounded, and a price that somebody typed, have a row for the difference */
export function madeOf(own, at, sign) {
  if (!own || !at) return null;
  const words = lineWords(own, at.many), rows = reckon(own, at.many).lines.filter((l) => l.what !== 'rounded').map((l) => [words[l.what](l), l.sum]), rest = at.sum - rows.reduce((n, r) => n + r[1], 0);
  if (!rows.length) return null;
  if (rest) rows.push([Math.abs(rest) < at.many + 5 ? 'Rounding' : 'Adjusted to the price agreed', rest]);
  return { title: `Cost breakdown: ${money(at.sum, sign)} for ${at.many}${own.hour ? `, at ${money(Math.round(own.hour * 100), sign)} an hour` : ''}`, rows };
}
const lineWords = (own, many) => ({ ...timeWords(many), tools: () => 'Tools', material: () => 'Material', percent: () => `${own.percent} % on top`, rounded: () => 'Rounded up to a price for one' });

/** what the shop sees of a price in the panel: [[words, money]]. at: the step that counts; apart: the set-up has a line of its own */
export function ownLines(own, at, apart, sign) {
  const c = reckon(own, at.many, false), words = lineWords(own, at.many);
  const rows = c.lines.map((l) => [words[l.what](l), money(l.sum, sign)]), one = reckon(own, at.many, apart).one;
  rows.push([`Reckoned for ${at.many}${c.lines.length ? `, at ${money(Math.round((own.hour || 0) * 100), sign)} an hour` : ''}`, money(c.all, sign)]);
  if (at.one !== null && at.one !== one) rows.push([`The price on the paper is another one: ${at.one > one ? 'more' : 'less'} by`, money(Math.abs(at.one - one) * at.many, sign)]);
  return rows;
}
