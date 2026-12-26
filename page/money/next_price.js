// next_price.js - "Price" on the card of the loaded part: what it costs to make so many of it here. The page knows the minutes, the tool
// changes, the sides and the block; the shop says once what an hour and a pound cost (shop_facts.py keeps it, on this service only). First
// pure functions, then the box. Every number is shown with what it is made of. Nothing of it is on the setup sheet or in a program.
import { materialOf } from '../../planner/part_cam.js';
import { DENSE, MATERIALS, ROUGH, kindOf, wordOf } from '../../planner/speeds-and-feeds/part_materials.js';
import { longTime, programSteps, timeline } from '../../planner/read-program/next_steps.js';
import { linesOfCuts } from '../../planner/read-program/part_cuts.js';
import { holdingsIn } from '../../planner/read-program/holdings.js';
import { linesByHolding } from '../part/next_whole.js';
import { needsOf } from '../tools/next_wear.js';
import { askTill } from '../link.js';
import { usual as usualOf } from '../../planner/usual.js';

const POUND = 0.45359237, CUBE = 0.0361273;       // kilograms; pounds a cubic inch for 1 g/cm³

/** a number as people type it: '90', '4,50', '1,250.00'; NaN: it is none, null: nothing was typed */
export function numberIn(text) {
  let s = String(text ?? '').trim().replace(/[\s']/g, '').replace(/^[^\d.,-]+|[^\d.,]+$/g, '');
  if (!s) return String(text ?? '').trim() ? NaN : null;
  if (/,.*\./.test(s)) s = s.replace(/,/g, ''); else if (/^[1-9]\d{0,2}(,\d{3})+$/.test(s)) s = s.replace(/,/g, ''); else s = s.replace(',', '.');
  return /^\d*\.?\d+$|^\d+\.$/.test(s) && Number.isFinite(Number(s)) ? Number(s) : NaN;
}
/** how much of this money makes a dollar, roughly */
export const worthOf = (sign) => { const of = usualOf('price', 'worth'), k = String(sign || '$').trim().toLowerCase(); return Object.hasOwn(of, k) ? of[k] : 1; };
/** What a small job shop usually reckons with, until this one says its own: an hour of machine and person, minutes to set up a side and to clamp the next piece, percent on top (usual.js) */
const KEYS = ['hour', 'setup', 'next', 'percent'], usualIn = (sign) => ({ hour: Math.round(usualOf('price', 'hour') * worthOf(sign)), setup: usualOf('price', 'setup'), next: usualOf('price', 'next'), percent: usualOf('price', 'percent') });
/** price as the shop has said it -> the same with the usual numbers, as long as it has said none of them (what it left empty then is nothing, but for the hour: without one there is no price); assumed: their names */
export function withUsual(price) {
  const p = price || {}, bare = (k) => p[k] === undefined || p[k] === null, some = KEYS.every(bare) ? KEYS : KEYS.filter((k) => k === 'hour' && bare(k)), of = usualIn(p.sign);
  return { ...p, ...Object.fromEntries(some.map((k) => [k, of[k]])), assumed: some };
}
/** what a pound of it costs, roughly, in that money */
export const guessOf = (words, cut, sign) => +((roughOf(words, cut) || usualOf('price', 'other')) * worthOf(sign)).toPrecision(3);
/** what the block weighs in pounds; of a metal that nobody knows here: as if it were steel. 0: nobody knows how big it is */
export const heavyOf = (wp, density) => poundsOf(wp, density || usualOf('price', 'dense'));
/** cents as money: '$1,250.00', '250.00 kr' */
export function money(cents, sign = '$') {
  const n = (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return /^[\p{L}.]+$/u.test(sign) ? `${n} ${sign}` : `${sign}${n}`;
}
/** what the block is of: {key: of the price list, name, density: g/cm³ or 0 when it has to be weighed}. words: as somebody named it; cut: the planner's material, '' when nobody has said */
export function stuffOf(words, cut) {
  const w = String(words || '').trim(), of = w ? materialOf(w) : cut || null, key = of && cut && DENSE[cut] ? cut : of;
  if (!key || !DENSE[key]) return { key: (w || 'material').toLowerCase().slice(0, 60), name: w || 'material', density: 0 };
  const own = of === key && w ? kindOf(key, w) : null;
  return { key: own ? w.toLowerCase().slice(0, 60) : key, name: w && of === key && !MATERIALS[w] ? w : wordOf(key), density: own || DENSE[key] };
}
/** dollars a pound, roughly, for that block: until the shop says what it pays. 0: nobody knows */
export function roughOf(words, cut) { const of = words ? materialOf(words) : cut; return (of && ROUGH[DENSE[cut] ? cut : of]) || 0; }
const volumeOf = (wp) => (wp && wp.min && wp.max ? [0, 1, 2].reduce((v, i) => v * Math.max(0, wp.max[i] - wp.min[i]), 1) : 0);
/** a block's weight in pounds */
export const poundsOf = (wp, density) => volumeOf(wp) * density * CUBE;
const pounds = ([v, unit]) => (unit === 'kg' ? v / POUND : v), perPound = ([v, unit]) => (unit === 'kg' ? v * POUND : v);
/** [value, unit] in the other unit, as it is shown: exact when it is the one it was typed in */
const shown = (pair, unit, heavy) => (!pair ? '' : pair[1] === unit ? String(pair[0]) : String(+(heavy ? (unit === 'kg' ? pair[0] * POUND : pair[0] / POUND) : (unit === 'kg' ? pair[0] / POUND : pair[0] * POUND)).toFixed(heavy ? 3 : 2)));

const counted = new WeakMap();
/** how often a tool goes in: {changes: in one go of the program, as the page says it everywhere (0 with one tool), stays: 1 when it ends with the tool it begins with: that one is in already when the next go begins} */
export function changesIn(segments) {
  if (!segments) return { changes: 0 };
  if (counted.has(segments)) return counted.get(segments);
  const order = [];
  for (const s of segments) if (s.tool > 0 && s.tool !== order.at(-1)) order.push(s.tool);
  const n = order.length < 2 ? { changes: 0 } : { changes: order.length, ...(order[0] === order.at(-1) ? { stays: 1 } : {}) };
  counted.set(segments, n);
  return n;
}
/** What there is to do by hand in one go of a program for a whole part (part_whole.js), besides the first set-up. whole: what is kept with it, or null: any other program
 *  -> {turns: how often a piece is taken out and clamped again: after each holding but the last, every piece of them, and a plate once as long as it is whole; jaws: soft jaws that are to be made} */
export function handlingOf(whole) {
  const made = ((whole && whole.holdings) || []).filter((h) => h.ok), own = made.filter((h) => !h.fixture), each = (h) => (h.times > 1 ? h.times : h.copies && h.copies.way === 'vises' ? h.copies.count || 1 : 1);
  return { turns: own.slice(1).reduce((n, h) => n + each(h), 0), jaws: made.length - own.length };
}
const worked = new WeakMap();
/**
 * What one go of a program asks for, the one way to know it: open or not, on this side of the part or another, its price is the same. program: as /api/program has it, or /api/catalog/preview with &cuts=1;
 * kept: what is kept of its part, {cuts, whole, material, mark}; machine: how fast it is; line: its time line, where somebody has it already
 * -> {minutes, changes, stays: changesIn()'s, turns, jaws: handlingOf()'s, needs: Map(tool -> minutes at a feed), kinds: Map(tool -> [{group: the kind of work, minutes}]) (usageOf() in tool_money.js), wp: its block, cut: the planner's word for its metal or '', mark}, or null: it has no moves
 */
export function sideWork(program, kept, machine, line = null) {
  const segs = ((program || {}).result || {}).segments || [], { cuts = null, whole = null, material = '', mark } = kept || {}, had = worked.get(segs), pace = JSON.stringify(machine || null);
  if (!segs.length) return null;
  if (had && had.cuts === cuts && had.pace === pace && had.material === material && had.program === program) return had.is;
  const time = line && line.at && line.at.length === segs.length + 1 ? line : timeline(segs, machine), list = cuts || [], holdings = whole ? holdingsIn(program.gcode) : [], sections = list.length ? programSteps(program) : [];
  const by = new Map(), minutes = list.map(() => 0), kinds = new Map();
  (holdings.length ? linesByHolding(list, sections, holdings, linesOfCuts) : linesOfCuts(list, sections)).forEach((lines, i) => { for (const n of new Set(lines)) { if (!by.has(n)) by.set(n, []); by.get(n).push(i); } });
  segs.forEach((s, i) => { for (const c of by.get(s.line) || []) minutes[c] += time.at[i + 1] - time.at[i]; });
  list.forEach((c, i) => { if (c.skip || !c.rpm) return; if (!kinds.has(c.tool)) kinds.set(c.tool, []); kinds.get(c.tool).push({ group: c.group || '', minutes: minutes[i] }); });
  const is = { minutes: time.total, ...changesIn(segs), ...handlingOf(holdings.length ? whole : null), needs: needsOf(time, segs), kinds, wp: program.workpiece || null, cut: material, mark };
  worked.set(segs, { cuts, pace, material, program, is });
  return is;
}
/** a side as costOf() takes it. o: sideWork()'s; q: {many, plate}; real(minutes, mark): as they turn out here; tools(o, material): what its cutters cost, toolsCost()'s, or null */
export function sideFor(o, q, real, tools) {
  const { minutes, changes, stays, turns, jaws, wp, cut, mark } = o, cutters = tools ? tools(o, cut || (wp && wp.material && materialOf(wp.material)) || '') : null;
  return { cutters, minutes: real(minutes, mark), changes, ...(stays ? { stays } : {}), turns, jaws, many: q.many || 1, plate: !!q.plate, tools: cutters ? cutters.sum : 0 };
}
/** and as a quote keeps it: only what there is */
export const plainSide = ({ minutes, changes, stays, many, plate, turns, jaws, tools }) => ({ minutes, changes, many, plate: !!plate, ...(stays ? { stays } : {}), ...(tools > 0 ? { tools } : {}), ...(turns ? { turns } : {}), ...(jaws ? { jaws } : {}) });
/** What the first side's block is of: stuffOf()'s, {rough: a pound of it, roughly, taken: nobody has said it: aluminum, and that is said, strange: a metal that nobody knows here. A program whose block nobody knows has to be weighed}. wp: that block, cut: the planner's word for its metal */
export function blockOf(wp, cut, sign) {
  const words = wp && wp.material, taken = !words && !cut, of = cut || (taken ? 'aluminum' : ''), stuff = { ...stuffOf(words, of), rough: guessOf(words, of, sign), taken };
  if (!(volumeOf(wp) > 0)) stuff.density = 0; else if (!stuff.density) stuff.strange = true;
  return stuff;
}
/** {per: what a pound of it costs, null: nobody knows, guess, pounds: of a block, 0: not known}. cost: [money, 'lb' or 'kg'] as the shop has said it, weight: the same of the block, or null */
export function blockCosts(stuff, wp, cost, weight) {
  const guess = cost ? 0 : stuff.rough;
  return { per: cost ? perPound(cost) : guess || null, guess: !!guess, pounds: stuff.density ? poundsOf(wp, stuff.density) : weight ? pounds(weight) : stuff.strange ? heavyOf(wp, 0) : 0 };
}
/** its name on a quote */
export const stuffName = (stuff) => (stuff.density || stuff.name !== 'material' ? stuff.name : '');
/** the programs a part is made with, one for each side. family: the service's part_sides(); loaded: the open program's name -> [{name, file, at, many, plate, stale}], the first side first */
export function programsOf(family, loaded) {
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase(), by = new Map();
  // (of two for one side the one that is open, else one that fits, else the newest: as part_sides.js has it)
  const better = (a, b) => (same(b.name, loaded) - same(a.name, loaded) || !!a.stale - !!b.stale || b.at - a.at) > 0;
  for (const q of family.there || []) if (!by.has(q.face || '') || better(by.get(q.face || ''), q)) by.set(q.face || '', q);
  return [...(family.file ? [{ name: family.name, file: family.file, at: 0, many: family.many || 1, plate: !!family.plate, first: true }] : []), ...by.values()];
}
/**
 * price: {hour, setup, next, percent}; job: {many: wanted, change: minutes a tool change takes, sides: [{minutes, changes, stays: changesIn()'s, many: in one go, plate, tools: money for the cutters of one go, turns, jaws: handlingOf()'s}], the first one first,
 *  pounds: of a block or plate, 0: not known, per: price of a pound, null: nobody has said}
 * -> in cents {lines: [{what: setup|jaws|cutting|changes|turns|next|tools|material|percent|rounded, minutes, count, sum, stays: tool changes less, as the first tool is in already}], all, one, goes: [how often each side is clamped], weight: pounds in all}. One part costs a whole number of cents, so that
 *    so many of them are what is said for all; the lines add up to that. A turn takes as long as clamping the next piece, soft jaws as long as a set-up, once for all of them
 */
export function costOf(price, job) {
  const cents = (minutes) => Math.round(minutes * (price.hour || 0) / 60 * 100), goes = job.sides.map((s) => Math.ceil(job.many / s.many)), sum = (f) => job.sides.reduce((n, s, i) => n + f(s, goes[i]), 0), jaws = sum((s) => s.jaws || 0), turns = sum((s, n) => (s.turns || 0) * n), stays = sum((s, n) => (s.stays || 0) * (n - 1)), changes = sum((s, n) => s.changes * n) - stays;
  const time = { setup: (price.setup || 0) * job.sides.length, jaws: (price.setup || 0) * jaws, cutting: sum((s, n) => s.minutes * n), changes: changes * job.change, turns: (price.next || 0) * turns, next: (price.next || 0) * sum((s, n) => n - 1) }, count = { setup: job.sides.length, jaws, cutting: 0, changes, turns, next: sum((s, n) => n - 1) };
  // the metal of whole clampings: the ones that are over take a block as well
  const first = job.sides[0], weight = (first ? goes[0] * (first.plate ? 1 : first.many) : job.many) * (job.pounds || 0);
  const lines = Object.keys(time).filter((k) => time[k] > 0).map((what) => ({ what, minutes: time[what], count: count[what], sum: cents(time[what]), ...(what === 'changes' && stays ? { stays } : {}) }));
  const cutters = Math.round(100 * sum((s, n) => (s.tools || 0) * n));
  if (cutters > 0) lines.push({ what: 'tools', minutes: 0, count: 0, sum: cutters });
  if (weight > 0 && job.per !== null) lines.push({ what: 'material', minutes: 0, count: 0, sum: Math.round(weight * job.per * 100) });
  const plain = lines.reduce((n, l) => n + l.sum, 0), more = Math.round(plain * (price.percent || 0) / 100);
  if (more) lines.push({ what: 'percent', minutes: 0, count: 0, sum: more });
  const one = Math.max(0, Math.ceil((plain + more) / job.many - 1e-9)), all = one * job.many;       // (never -0)
  if (all > plain + more) lines.push({ what: 'rounded', minutes: 0, count: 0, sum: all - plain - more });
  return { lines, all, one, goes, weight };
}
/** the block and the planner's word for its metal, of the first side that has them. works: sideWork()'s, the first side first */
export const firstOf = (works) => ({ wp: (works.find((o) => o.wp) || {}).wp || null, cut: (works.find((o) => o.cut) || {}).cut || '' });
/** where the service gives a program that is not open, with what its price goes by */
export const previewOf = (file) => `/api/catalog/preview?name=${encodeURIComponent(file)}&cuts=1`;
const often = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** what the lines of costOf() that take time are for, in words; many: how many parts they are for */
export const timeWords = (many) => ({
  setup: (l) => `Setting up${l.count > 1 ? ` ${l.count} sides` : ''}, ${longTime(l.minutes)}`, jaws: (l) => `Making ${l.count > 1 ? `${l.count} pairs of ` : ''}soft jaws, ${longTime(l.minutes)}`, cutting: (l) => `Cutting, ${longTime(l.minutes)}`,
  changes: (l) => `${often(l.count, 'tool change')}, ${longTime(l.minutes)}${l.stays ? ': the first tool stays in from the part before' : ''}`, turns: (l) => `Turning ${many > 1 ? 'them' : 'it'} over ${often(l.count, 'time')}, ${longTime(l.minutes)}`, next: (l) => `Clamping ${l.count} more, ${longTime(l.minutes)}`,
});
/** for an offer: what it is, how many, what they cost. What the price is made of stays in the shop */
export function offerText({ name, material, many, one, all, sign, without }) {
  return [`${name}${material ? `, ${material}` : ''}`, ...(many > 1 ? [`${many} pieces at ${money(one, sign)} each`, `Total: ${money(all, sign)}`] : [`1 piece: ${money(all, sign)}`]), ...(without ? ['Without the material'] : [])].join('\n');
}
/** pages on a plain address in the shop have no navigator.clipboard */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* the old way */ }
  try {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.position = 'fixed';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok === true;
  } catch { return false; }
}

/**
 * box: under the card of the loaded program. ctx: {el, get(url), post(url, body), say, info, shop(): what /api/shop said last, took(shop), program(), block(): its workpiece, line(): its time line, machine(): of the Tools page,
 *  real(minutes, mark): as they turn out here, for the open program or the one of that mark, kept(): what is kept of the open program's part, {cuts, whole, material: the planner's word for it, '' when nobody has said}, or null: not all of that has arrived yet, family(): of next_sides.js, missing(): sides without a program, quote(item): puts it on a quote (partOf() in quote_parts.js), copies(): {count, way} or null, mm(), covered(), copy(text): only for tests,
 *  tools: {cost(work: sideWork()'s, material), rows(sides, many)}: what its cutters cost (next_tool_money.js); none: they are not counted}
 */
export function createPrice(box, ctx) {
  const { el } = ctx, stem = (p) => String((p && (p.file || p.title)) || '').replace(/\.[^.]*$/, ''), same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  let open = false, shopOpen = false, key = '', drawn = '', fields = {}, typed = {}, no = 0;
  let others = { of: null, by: new Map() };          // programs of the other sides, as they were when this one was opened and with the machine as it is: file and time -> {minutes, changes, wp} or 'wait' or 'none'
  const price = () => (ctx.shop() || {}).price || {}, usual = () => withUsual({ ...price(), ...(typed.sign ? { sign: typed.sign } : {}) }), unit = () => (ctx.mm() ? 'kg' : 'lb'), unitWord = () => (ctx.mm() ? 'kilogram' : 'pound');
  const programs = () => {
    const p = ctx.program(), f = ctx.family(), mine = stem(p), c = ctx.copies(), here = { name: mine, file: '', at: 0, many: 1, plate: false };
    const list = f && same(f.title, p.file || p.title) && (f.file || (f.there || []).length) ? programsOf(f, mine) : [], all = list.some((q) => same(q.name, mine)) ? list : [here];
    return all.map((q) => (same(q.name, mine) ? { ...q, here: true, many: c ? c.count : 1, plate: !!c && c.way === 'plate' } : q));
  };
  const partName = (list) => list[0].name.slice(0, 120), part = (list) => (price().parts || {})[partName(list)] || {};
  /** what the other sides' programs take, asked for once each */
  async function look(list) {
    const p = ctx.program(), mine = (no += 1), at = JSON.stringify([p.title, p.version, ctx.machine() || null]);
    if (others.of !== at) others = { of: at, by: new Map() };
    const { by } = others, want = list.filter((q) => !q.here && !by.has(q.file + q.at));
    for (const q of want) by.set(q.file + q.at, 'wait');
    for (const q of want) {
      const got = await askTill(() => ctx.get(previewOf(q.file)), (r) => !!r, () => others.by === by);
      by.set(q.file + q.at, (got && got.ok && sideWork(got, got.kept, ctx.machine())) || 'none');
    }
    if (want.length && mine === no) draw();
  }
  /** all that is known now: {list, sides, wait: '' or what is waited for, unread: names, wp, stuff, many} */
  function known() {
    const list = programs(), sides = [], unread = [], works = [], kept = ctx.kept();
    let wait = '';
    for (const q of list) {
      const o = q.here ? kept && (sideWork(ctx.program(), kept, ctx.machine(), ctx.line()) || 'none') : others.by.get(q.file + q.at);
      if (!o || o === 'wait') { wait ||= q.here ? 'One moment' : 'Looking at its other sides'; continue; }
      if (o === 'none') { unread.push(q.name); continue; }
      const side = sideFor(o, q, ctx.real, ctx.tools && ctx.tools.cost);
      works.push(o);
      sides.push({ ...side, cutters: side.cutters && { ...side.cutters, here: !!q.here } });
    }
    const { wp, cut } = works.length ? firstOf(works) : { wp: ctx.block() || null, cut: (kept || {}).material || '' };
    return { list, sides, wait, unread, wp, stuff: blockOf(wp, cut, typed.sign || price().sign) };
  }
  async function tell(body) {
    const r = await ctx.post('/api/shop', { action: 'price', ...body });
    if (r.shop) ctx.took(r.shop);
    if (!r.ok) ctx.say(r.message);
    draw();
  }
  // the fields: how each is read, shown and kept. A number counts while it is typed, and is kept when the field is left
  const FIELDS = {
    many: { label: 'How many are wanted', of: (k) => part(k.list).many || k.list[0].many || 1, keep: (v, k) => ({ parts: { [partName(k.list)]: { many: v } } }), right: (v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 100000), wrong: 'a whole number from 1 on' },
    weight: { label: (k) => `The ${k.list[0].plate ? 'plate' : 'block'} weighs, ${unit()}`, of: (k) => shown(part(k.list).weight, unit(), true), keep: (v, k) => ({ parts: { [partName(k.list)]: { weight: v ? [v, unit()] : null } } }) },
    hour: { label: 'An hour costs', of: () => price().hour ?? '', keep: (v) => ({ hour: v }) },
    per: { label: (k) => `${k.stuff.name.charAt(0).toUpperCase()}${k.stuff.name.slice(1)}, a ${unitWord()}`, of: (k) => shown((price().per || {})[k.stuff.key], unit(), false), keep: (v, k) => ({ per: { [k.stuff.key]: v === null ? null : [v, unit()] } }) },
    setup: { label: 'To set up, minutes', of: () => price().setup ?? '', keep: (v) => ({ setup: v }) },
    next: { label: 'To clamp the next one or turn one over, minutes', of: () => price().next ?? '', keep: (v) => ({ next: v }) },
    percent: { label: 'On top, %', of: () => price().percent ?? '', keep: (v) => ({ percent: v }) },
    sign: { label: 'Currency', of: () => price().sign || '$', keep: (v) => ({ sign: v }), text: true },
  };
  function row(id, k) {
    const f = FIELDS[id], r = el('label', 'two'), q = el('input'), label = typeof f.label === 'function' ? f.label(k) : f.label, read = () => (f.text ? q.value.trim() || null : numberIn(q.value)), right = (v) => !Number.isNaN(v) && (f.text || (f.right ? f.right(v) : true));
    Object.assign(q, { value: String(f.of(k)), autocomplete: 'off', spellcheck: false, inputMode: f.text ? 'text' : id === 'many' ? 'numeric' : 'decimal' });
    if (id === 'per') q.placeholder = `about ${ctx.mm() ? Math.round(k.stuff.rough / POUND) : k.stuff.rough}`;
    if (id === 'weight') q.placeholder = k.stuff.strange ? `about ${shown([+heavyOf(k.wp, 0).toPrecision(2), 'lb'], unit(), true)}` : '';
    if (KEYS.includes(id) && usual().assumed.includes(id)) q.placeholder = String(usual()[id]);
    q.dataset.id = id;
    q.setAttribute('aria-label', label);
    q.oninput = () => { const v = read(); q.classList.toggle('bad', !right(v)); if (right(v)) typed[id] = v; draw(); };
    q.onchange = () => {
      const v = read();
      if (!right(v)) { ctx.say(`${label}: ${f.wrong || 'a number'}. What stands there is not counted`); return; }
      const now = known(), was = numberIn(f.of(now));
      delete typed[id];
      if (f.text ? (v || '$') !== f.of(now) : (id === 'many' ? v ?? (now.list[0].many || 1) : v) !== was) tell({ ...(KEYS.includes(id) && usual().assumed.length > 1 ? usualIn(price().sign) : {}), ...f.keep(v, now) }); else draw();          // (the first of the shop's own numbers: the usual ones beside it are its own from then on)
    };
    q.onfocus = () => q.select();
    q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); q.blur(); if (typed[id] !== undefined) q.onchange(); } };
    r.append(el('span', 'lbl', label), q);
    fields[id] = { q, r, f };
    return r;
  }
  const out = el('div', 'price-out'), shopSays = el('span');
  /** the numbers as they count now: what is kept, and over it what is being typed */
  function numbers(k) {
    const p = usual(), t = (id, kept) => (typed[id] !== undefined && !(typed[id] === null && p.assumed.includes(id)) ? typed[id] : kept), per = (p.per || {})[k.stuff.key], kept = part(k.list), weight = typed.weight !== undefined ? typed.weight && [typed.weight, unit()] : kept.weight;
    const cost = typed.per !== undefined ? (typed.per === null ? null : [typed.per, unit()]) : per, sign = t('sign', p.sign) || '$';
    return { assumed: p.assumed.filter((k) => typed[k] === undefined || typed[k] === null), hour: t('hour', p.hour) ?? usualIn(sign).hour, setup: t('setup', p.setup), next: t('next', p.next), percent: t('percent', p.percent), sign, many: t('many', kept.many) || k.list[0].many || 1, ...blockCosts(k.stuff, k.wp, cost, weight) };
  }
  /** as a quote takes it: with all that the shop reckoned with, so that other numbers of it can be worked out there */
  function forQuote() {
    const k = known(), n = numbers(k), p = ctx.program();
    return { name: partName(k.list), program: k.list[0].file || p.file || p.title, material: stuffName(k.stuff), many: n.many, sign: n.sign, without: !(n.pounds > 0) || n.per === null,
      own: { hour: n.hour, setup: n.setup || 0, next: n.next || 0, percent: n.percent || 0, change: (ctx.machine() || {}).change ?? 2, per: n.per, pounds: n.pounds, guess: n.guess, sides: k.sides.map(plainSide) } };
  }
  const heavy = (lb) => { const v = ctx.mm() ? lb * POUND : lb; return `${v < 1 ? +v.toPrecision(2) : +v.toFixed(v < 100 ? 1 : 0)} ${unit()}`; };
  /** the price and what it is made of; the fields stay as they are */
  function draw() {
    if (box.hidden || !open) return;
    const k = known(), n = numbers(k), rows = [], say = (text, cls = 'dim') => rows.push(el('p', cls, text));
    for (const [id, { q, f }] of Object.entries(fields)) if (typed[id] === undefined && document.activeElement !== q && !q.classList.contains('bad')) q.value = String(f.of(k));
    const goes = k.sides.map((s) => Math.ceil(n.many / s.many));
    fields.next.r.hidden = !goes.some((g) => g > 1) && !k.sides.some((s) => s.turns);
    fields.weight.r.hidden = !!k.stuff.density;
    fields.hour.r.parentElement.hidden = !ctx.shop();           // (its numbers are not known yet)
    const said = [`${money(Math.round(n.hour * 100), n.sign)} an hour`, n.per === null ? '' : `${n.guess ? 'about ' : ''}${money(Math.round((ctx.mm() ? n.per / POUND : n.per) * 100), n.sign)} a ${unitWord()}`, n.setup ? `${n.setup} min to set up` : '', n.percent ? `${n.percent} % on top` : ''].filter(Boolean).join(', ');
    shopSays.textContent = `${n.assumed.includes('hour') ? 'By usual numbers' : 'This shop'}: ${said}. Change`;
    if (k.wait) say(k.wait, 'verdict wait');
    else {
      const c = costOf(n, { many: n.many, change: (ctx.machine() || {}).change ?? 2, sides: k.sides, pounds: n.pounds, per: n.per }), lacks = !(n.pounds > 0) || n.per === null;
      rows.push(el('p', 'price-one', n.many > 1 ? `${money(c.one, n.sign)} each, ${money(c.all, n.sign)} for ${n.many}` : money(c.all, n.sign)));
      const words = { ...timeWords(n.many), tools: () => 'Tools',
        material: () => `${heavy(c.weight)} of ${k.stuff.name}`, percent: () => `${n.percent} % on top`, rounded: () => 'Rounded up to a price for one' };
      const t = el('table', 'price-of');
      for (const l of c.lines) { const r = el('tr'); r.append(el('td', '', words[l.what](l)), el('td', '', money(l.sum, n.sign))); t.append(r); }
      rows.push(t, ...(ctx.tools ? ctx.tools.rows(k.sides.map((s, i) => [s.cutters, c.goes[i]]), n.many) : []));
      if (lacks) say(k.stuff.density ? `Without the material: ${heavy(c.weight)} of ${k.stuff.name}, and what a ${unitWord()} costs is not said.` : `Without the material: ${n.pounds > 0 ? `what a ${unitWord()} costs` : 'what it weighs'} is not said.`);
      if (k.stuff.strange && !(typed.weight || part(k.list).weight)) say(`${k.stuff.name} is not in the list of materials here: reckoned as heavy as steel.`);
      k.sides.forEach((s, i) => { if (s.many > 1) { const made = c.goes[i] * s.many, over = made - n.many; say(`${k.sides.length > 1 ? `${k.list.filter((q) => !k.unread.includes(q.name))[i].name}: ` : ''}${s.many} at a time, clamped ${c.goes[i] === 1 ? 'once' : `${c.goes[i]} times`}${over ? `. That makes ${over} more than ${n.many === 1 ? 'the one' : 'those'} wanted` : ''}.`); } });
      if (k.stuff.taken && n.pounds > 0) say('Nobody has said what it is cut from: reckoned as aluminum.');
      if (k.wp && k.wp.estimated && !lacks) say('The size of the block is a guess from the tool path.');
      const open1 = ctx.missing(), old = k.list.filter((q) => q.stale).map((q) => q.name);
      if (open1.length) say(`Not in it: ${open1.map((x) => x.toLowerCase()).join(', ')}. There is no program for ${open1.length > 1 ? 'them' : 'it'} yet.`, 'verdict next');
      if (old.length) say(`${old.join(' and ')} ${old.length > 1 ? 'were' : 'was'} made for the part as it was.`);
      if (k.unread.length) say(`Not in it: ${k.unread.join(' and ')}, which can't be read.`, 'verdict bad');
      const bar = el('div', 'extras'), b = el('button', '', 'Copy as text');
      b.title = 'For an offer: the part, how many, and what they cost';
      b.onclick = async () => {
        const text = offerText({ name: partName(k.list), material: stuffName(k.stuff), many: n.many, one: c.one, all: c.all, sign: n.sign, without: lacks });
        if (await (ctx.copy || copyText)(text)) { ctx.info('Copied'); return; }
        const t2 = el('textarea');
        t2.value = text;
        t2.rows = 4;
        t2.setAttribute('aria-label', 'The text, to copy by hand');
        bar.replaceWith(t2);
        t2.select();
      };
      bar.append(b);
      if (ctx.quote) { const q = el('button', '', 'Put in a quote'); q.title = 'On a paper for the customer, with your shop\'s name: one part or several'; q.onclick = () => ctx.quote(forQuote()); bar.append(q); }
      rows.push(bar);
    }
    const now = rows.map((q) => `${q.className} ${q.textContent}`).join('\n');
    if (now === drawn) return;                   // (a button that is being pressed, or a text to copy, stays where it is)
    drawn = now;
    out.replaceChildren(...rows);
  }
  function render() {
    const p = ctx.program();
    box.hidden = !p || !p.title || ctx.covered();
    if (box.hidden) { key = ''; body.replaceChildren(); return; }
    if (!box.firstElementChild) box.append(shell);
    if (!open) return;
    const k = known(), at = JSON.stringify([partName(k.list), unit(), k.stuff.key, k.stuff.name, k.list[0].plate]);
    if (at !== key) {
      if (last !== partName(k.list)) typed = {};
      last = partName(k.list);
      key = at;
      fields = {};
      const shop = el('details', 'price-shop'), says = el('summary');
      says.append(shopSays);
      says.onclick = () => { shopOpen = !shop.open; };
      shop.open = shopOpen || usual().hour === undefined;
      shop.append(says, ...['hour', 'per', 'setup', 'next', 'percent', 'sign'].map((id) => row(id, k)));
      body.replaceChildren(row('many', k), row('weight', k), out, shop);
    }
    draw();
    look(k.list).catch(() => {});
  }
  const shell = el('details', 'lie'), body = el('div');
  let last = '';
  shell.append(el('summary', '', 'Price'), body);
  shell.ontoggle = () => { open = shell.open; render(); };
  return { render, get open() { return open; },
    /** the open part as a quote takes it, at the same price as here; null: not all of it is known yet */
    item() { const p = ctx.program(); if (!p || !p.title) return null; const k = known(); return k.wait || k.unread.length || !k.sides.length ? null : forQuote(); },
    /** to where the shop says its own numbers */
    change() { shopOpen = true; key = ''; shell.open = open = true; render(); const f = fields.hour; if (f) { f.r.scrollIntoView({ block: 'center' }); f.q.focus(); } },
    /** what a piece has cost when it has been on the machine that long: the block, and the time. In the shop's money, 0: nothing of it is known */
    piece(minutes) { const p = ctx.program(); if (!p || !p.title) return 0; const n = numbers(known()); return (n.hour || 0) * minutes / 60 + (n.pounds > 0 && n.per !== null ? n.pounds * n.per : 0); } };
}
