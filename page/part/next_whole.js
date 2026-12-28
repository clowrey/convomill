// next_whole.js - what the page shows of a program for a whole part (part_whole.js): the ways to hold it, a heading for each holding in the list of cuts, the vise of this
// shop, what is still to do before the start and at a turn, and its pages on the setup sheet. How it is drawn: next_stage.js and whole_view.js.
import { usual } from '../../planner/usual.js';
import { KINDS } from '../../planner/holding/vise_body.js';
import { typedLength, clock } from '../../planner/read-program/next_steps.js';
import { cleanVise, fitsBlock, TIPS } from '../../planner/holding/part_hold.js';
import { rawLies } from '../../planner/holding/block_words.js';

const lower = (s) => String(s || '').charAt(0).toLowerCase() + String(s || '').slice(1);
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** where a piece is held, in a few words */
export const HOLDS = { vise: 'In the vise', clamps: 'Clamped on the table', rim: 'Held at its rim', soft: 'In soft jaws', bolted: 'Bolted on a plate', loose: 'Clamped or in soft jaws' };
/** '2. In the vise, bottom up' */
export const titleOf = (h) => (h.fixture ? `${h.n}. Soft jaws for ${lower(h.side)} up` : `${h.n}. ${h.how.big ? HOLDS.clamps : HOLDS[h.how.kind] || 'Held'}, ${lower(h.words)}`);
/** The holdings that somebody has to make a holder for, which the program does not cut: '. Holding 2 needs soft jaws of its own shape, which this program does not cut: the bars with it take 7.375 in and the vise opens 6 in', or '' */
export function toMake(whole) {
  const own = whole.holdings.filter((h) => h.ok && !h.fixture && !h.how.cut && h.how.kind === 'soft'), plate = whole.holdings.find((h) => h.ok && h.how.bolt), why = own.length === 1 && own[0].how.no ? `: ${own[0].how.no}` : '';
  return own.length ? `. Holding${own.length > 1 ? 's' : ''} ${own.map((h) => h.n).join(' and ')} need${own.length > 1 ? '' : 's'} soft jaws with the part's own shape, which this program does not cut${why}` : plate ? `. Holding ${plate.n} needs a plate of its own, with a pad${plate.how.bolt.finds.some((f) => f.by === 'spigot') ? ', a spigot' : ''} and threads: Make this plate is under 2 Cuts` : '';
}
/** The zero of a holding in words: what sets it. files: {mm}: the program goes to another LinuxCNC as a file for each side (take_along.js), all of them from G54, which is set anew for each. The words are those of that file */
export function zeroWords(h, files = null) {
  if (!h.zero || h.n < 2) return '';
  if (files) {
    if (h.how.cut) return 'G54, left as it was for the jaws: they were cut from there.';
    const n = (v) => String(+(v * (files.mm ? 25.4 : 1)).toFixed(files.mm ? 2 : 3) || 0), { add } = h.zero;
    return `G54, set anew for this file.${h.zero.where ? ` It is ${h.zero.where}.` : ''} ${rawLies(h, n).join('. ')}.${add && h.zero.from === 'G54' ? ` Only if vise and stop have not moved: it is at X${n(add[0])} Y${n(add[1])} Z${n(add[2])} from the first side's zero.` : ''}`;
  }
  if (h.how.cut) return `Its zero, ${h.zero.wcs}, is that of the jaws: nothing has to be found.`;
  if (h.fixture) return h.zero.add ? `Their zero, ${h.zero.wcs}, follows from the stop and the bed of the vise, and that is good enough: the shape is cut where the zero is.` : `Their zero, ${h.zero.wcs}, has to be set there, on the bars: to 1/32 in is good enough.`;
  if (!h.zero.add) return `Its zero, ${h.zero.wcs}, has to be found there: with the probe or by hand.${h.zero.where ? ` It is ${h.zero.where}.` : ''}`;
  const open = Object.values(h.zero.sure || {}).find(Boolean);
  return open ? `Its zero, ${h.zero.wcs}: ${open}.` : `Its zero, ${h.zero.wcs}, follows from the stop.`;
}

// ------------------------------------------------------------------ the list of cuts
/**
 * The headings of the list of cuts, and the ways to hold it over it.
 * ctx: {el, whole(): what is kept with the program (keptWhole()), or null, hold(): what somebody has chosen, {way, without} (cleanHold() in part.js), or null, make(hold): the program again, held like that, busy(), go(k): the view shows
 *       that holding's beginning, minutes(m): as they are said on the page, takes(n): what holding n of the loaded program takes on the time line, or all of it, 0: not known, doubted(): the check of the cut itself says otherwise (that stands over the list), vise(): the shop's, or null: nobody has said, tellVise(): where to say it, runs(): may somebody change it here, files(): zeroWords()'s, for a program that is taken along as files, or null,
 *       jaws(h): soft jaws for that holding are made}
 */
export function createHolds(box, ctx) {
  const { el } = ctx, takes = (n) => (ctx.takes && ctx.takes(n)) || 0;
  const button = (cls, text, act, title = '') => { const b = el('button', cls, text); b.disabled = ctx.busy(); b.onclick = act; if (title) b.title = title; return b; };
  function render() {
    const w = ctx.whole(), ways = w ? w.ways.filter((q) => q.taken || q.planned || q.id === 'one' || q.done || q.may) : [];
    box.hidden = !w;
    if (!w) { box.replaceChildren(); return; }
    const d = el('div', 'holds');
    d.append(el('h3', '', 'How it is held'));
    // (the program that is there takes what its time line says, on this machine. The others were reckoned together with it: they change by as much)
    const taken = ways.find((q) => q.taken), real = taken && taken.minutes > 0 && takes() > 0 ? takes() / taken.minutes : 1;
    if (ways.length > 1) for (const q of ways) {
      const b = button('way-to-hold' + (q.taken ? ' on' : ''), '', () => { if (!q.taken) ctx.make({ ...ctx.hold(), way: q.id, ...(q.id === 'one' ? { without: [] } : {}) }); });
      b.setAttribute('aria-pressed', !!q.taken);
      const says = q.taken || q.planned ? [many(q.holdings, 'holding'), q.minutes === null || q.minutes === undefined ? '' : `${ctx.minutes(q.minutes * real)} of cutting`, q.done ? (q.taken && ctx.doubted && ctx.doubted() ? '' : 'all of it made') : 'not all of it made'] : [q.id === 'one' ? 'what is on its other sides stays' : `about ${many(q.holdings, 'holding')}, not planned yet`];
      b.append(el('b', '', String(q.words).split(', ').slice(0, 2).join(', ')), el('em', '', says.filter(Boolean).join(', ')));
      if (q.why && !q.done && q.id !== 'one') b.append(el('em', 'warn', q.why));
      d.append(b);
    }
    if (w.holdings.some((h) => h.how.kind === 'vise') && !ctx.vise()) {
      const p = el('p', 'dim', 'An ordinary 6 in vise with its stop on the left is assumed. ');
      if (ctx.runs()) p.append(button('quiet', 'Say what yours is', ctx.tellVise));
      d.append(p);
    }
    if (!w.check.done && w.check.words) d.append(el('p', 'verdict', w.check.words));
    box.replaceChildren(d);
  }
  /** what stands over the cuts of holding n: how it gets there, and how it is held */
  function heading(n) {
    const w = ctx.whole(), h = w && w.holdings[n - 1], out = [];
    if (!h) return out;
    if (h.stand) out.push(el('p', 'turned', h.stand));
    const d = el('div', 'holding'), head = el('button', 'head', '');
    head.append(el('b', '', titleOf(h)), el('span', 'time', h.ok ? `${clock(takes(h.n) || h.minutes)}${h.times > 1 ? ` × ${h.times}` : ''}` : ''));
    head.title = 'Shows the piece as it goes in for this';
    head.onclick = () => ctx.go(h.n - 1);
    d.append(head, el('p', 'dim', [h.how.kind === 'vise' ? h.how.words.replace(/^In the vise, /, '').replace(/^./, (c) => c.toUpperCase()) : h.how.words, ...(h.how.notes || []), h.how.along || '', h.how.tips ? TIPS : '', h.needs || h.how.needs ? `Get ready ${h.needs || h.how.needs}` : '', zeroWords(h, ctx.files ? ctx.files() : null).replace(/\.$/, '')].filter(Boolean).join('. ') + '.'));
    if (!h.ok) d.append(el('p', 'verdict bad', `Not made: ${h.errors[0] || 'nothing here cuts it'}`));
    // (jaws with its own shape: that shape is there once the side below has been cut)
    if (h.ok && h.how.kind === 'soft' && !h.how.cut && ctx.jaws && ctx.runs() && w.holdings.slice(0, n - 1).some((q) => q.ok && q.face[1] === h.face[1])) d.append(button('quiet', 'Make the soft jaws', () => ctx.jaws(h), 'A program beside this one, for aluminum jaws with the part\'s own shape in them'));
    if (h.ok && h.how.bolt && ctx.plate && ctx.runs()) d.append(button('quiet', 'Make this plate', () => ctx.plate(h), 'A part of its own: the plate with its pad, spigot and threads, to look at, change and cut. This program stays as it is'));
    const leave = (face) => { const now = ctx.hold() || {}; ctx.make({ ...now, without: [...new Set([...(now.without || []), face])] }); };
    if (h.fixture && ctx.runs()) d.append(button('quiet', 'I have these jaws already', () => leave(`J${h.face}`), 'The program is made without cutting them. Their zero has to be found then'));
    else if (n > 1 && ctx.runs()) d.append(button('quiet', 'Leave this holding out', () => leave(h.face), 'The rest is made without it, and the check says what stays'));
    out.push(d);
    return out;
  }
  /** what is left out, at the end of the list */
  function leftOut(nameOf) {
    const now = ctx.hold(), faces = (now && now.without) || [];
    return faces.map((f) => { const d = el('div', 'holding off'); d.append(el('p', 'dim', /^J/.test(f) ? 'Its soft jaws are not cut: you have them' : `Left out: ${lower(nameOf(f))} up`), button('quiet', /^J/.test(f) ? 'Cut them here' : 'Cut it again', () => ctx.make({ ...now, without: faces.filter((q) => q !== f) }))); return d; });
  }
  return { render, heading, leftOut };
}

// ------------------------------------------------------------------ the vise
/** '1 1/4, 1 1/2 1.75' -> [1.25, 1.5, 1.75]; null: something there is no length */
export function lengthsIn(text) {
  const words = String(text || '').split(/[,;]/).map((q) => q.trim()).filter(Boolean), out = words.map((q) => typedLength(q));
  return out.every((v) => v > 0) ? out : null;
}
/** the lengths as somebody reads them: 1 1/4 for 1.25, in mm as they are */
export function saidLength(v, mm) {
  if (mm) return String(+(v * 25.4).toFixed(2));
  const n = Math.round(v * 16);
  if (Math.abs(n / 16 - v) > 1e-4) return String(+v.toFixed(4));
  let [a, b] = [n % 16, 16];
  while (a && !(a % 2)) { a /= 2; b /= 2; }
  return a ? `${n >= 16 ? `${Math.floor(n / 16)} ` : ''}${a}/${b}` : String(n / 16);
}
/** The vise as a form. ctx: {el, mm(), vise(): what is kept, or null, save(vise) -> '' or what is wrong} */
export function viseForm(ctx, done = () => {}) {
  const { el } = ctx, mm = ctx.mm(), now = cleanVise(ctx.vise()), k = mm ? 25.4 : 1, form = el('form', 'vise-form'), fields = {};
  const row = (name, q) => { const l = el('label', 'two'); l.append(el('span', 'lbl', name), q); form.append(l); return q; };
  const pick = (name, key, list) => { const q = el('select'); q.append(...list.map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; })); q.value = now[key]; fields[key] = row(name, q); };
  const type = (name, key, value, holder = '') => { const q = el('input'); Object.assign(q, { value, placeholder: holder, inputMode: 'text', autocomplete: 'off' }); fields[key] = row(`${name}, ${mm ? 'mm' : 'in'}`, q); };
  pick('Which one', 'kind', Object.entries(KINDS).map(([v, q]) => [v, q.name]));
  fields.kind.value = now.kind || '';
  // (its sizes come along, and can still be typed over)
  fields.kind.onchange = () => { const q = KINDS[fields.kind.value]; if (q.open) for (const key of ['open', 'wide', 'high']) fields[key].value = saidLength(q[key], mm); };
  pick('Its stop is', 'stop', [['left', 'On the left'], ['right', 'On the right']]);
  pick('The jaw that stands still', 'fixed', [['back', 'At the back'], ['front', 'At the front']]);
  type('It opens', 'open', saidLength(now.open, mm));
  type('Its jaws are wide', 'wide', saidLength(now.wide, mm));
  type('Their height over its bed', 'high', saidLength(now.high, mm));
  type('Your parallels, their heights', 'parallels', now.parallels.map((p) => saidLength(p, mm)).join(', '), mm ? '30, 35, 40' : '1 1/4, 1 1/2, 1 5/8');
  type('T-slots of the table, left to right: one to the next', 'slots', now.slots ? saidLength(now.slots, mm) : '', saidLength(usual('table', 'slots'), mm));
  form.fields = fields;            // (for the drawing over it: vise_picture.js)
  const oops = el('p', 'verdict bad'), b = el('button', 'solid', 'Keep it');
  oops.hidden = true;
  form.append(el('p', 'dim', 'How deep a piece sits in the jaws is their height less that of the parallels under it. After a turn the program counts on that, on the stop and on the jaw that stands still.'), oops, b);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const inches = (key) => { const v = typedLength(fields[key].value); return v === null ? NaN : v / k; }, heights = lengthsIn(fields.parallels.value);
    const wrong = !heights ? 'Your parallels: type their heights with commas between them, such as 1 1/4, 1 1/2' : await ctx.save({ ...(fields.kind.value ? { kind: fields.kind.value } : {}), stop: fields.stop.value, fixed: fields.fixed.value, open: inches('open'), wide: inches('wide'), high: inches('high'), parallels: heights.map((v) => v / k), ...(fields.slots.value.trim() ? { slots: inches('slots') } : {}) });
    oops.hidden = !wrong;
    oops.textContent = wrong || '';
    if (!wrong) done();
  };
  return form;
}
/** the vise in a few words, for the menu */
export const viseWords = (v, mm) => (v ? `a vise ${saidLength(v.wide, mm)}${mm ? ' mm' : ' in'} wide, stop ${v.stop === 'left' ? 'on the left' : 'on the right'}` : '');

/** A line that says, while a block is typed, whether it goes into this shop's vise. ctx: {el, mm, vise(): or null: nobody has said, held(): '' | 'vise' | 'clamps', size(): [x, y, z] in inches, or null}
 *  -> the line, with update() */
export function viseLine(ctx) {
  const p = ctx.el('p', 'dim'), len = (v) => (ctx.mm ? `${+(v * 25.4).toFixed(1)} mm` : `${+v.toFixed(3)} in`);
  p.update = () => {
    const v = ctx.vise(), size = v && ctx.held() !== 'clamps' ? ctx.size() : null, r = size && size.every((n) => n > 0) ? fitsBlock(size, cleanVise(v), len) : { ok: true, says: [] };
    p.textContent = r.says.map((t) => `${t}.`).join(' ');
    p.className = r.ok ? 'dim' : 'verdict bad';
    p.hidden = !r.says.length;
  };
  p.update();
  return p;
}

// ------------------------------------------------------------------ before the start, and at a turn
/** The first holding's stock, in words: what goes in and how */
export function firstWords(whole, size, material) {
  const h = whole.holdings[0], block = `${size}${material ? ` of ${material}` : ''}`, bars = whole.holdings.filter((q) => q.fixture && q.ok).map((q) => ` For holding ${q.n}, the soft jaws, have ready ${q.needs}.`).join('');
  if (h.how.kind === 'vise') return `The block, ${block}, goes into the vise, ${h.how.words.replace(/^In the vise, /, '')}. Push it against the stop.${h.how.along ? ` ${h.how.along}.` : ''}${bars}`;
  return `Hold a block of ${block}: ${lower(h.how.words)}.${bars}`;
}
/** Where X and Y zero have to be touched off so that the turns can count on them; '' when nothing counts on them */
export function countsOn(whole) {
  const ref = whole.holdings.find((h) => h.zero && h.zero.add);
  if (!ref || whole.holdings[0].how.kind !== 'vise') return '';
  const { how } = whole.holdings[0];
  return `The holdings after this one count on it: touch X off at the side by the stop (${how.stop === 'right' ? 'right' : 'left'}) and Y at the jaw that stands still (${how.fixed === 'front' ? 'front' : 'back'}), and measure how high the block is.`;
}
/** Which of the service's holdings (state.turns) the next start is at, or the machine waits at: {k, t: its entry, h: ours}, or null */
export function turnNow(state, whole, key = 'waiting') {
  const t = state && state.turns, k = t ? t[key] : null;
  return k === null || k === undefined || !t.holdings[k] ? null : { k, t: t.holdings[k], h: whole ? whole.holdings[t.holdings[k].n - 1] || null : null, goes: t.goes_on === true };
}
const plainSay = (s) => { const t = String(s || '').toLowerCase(); return t.replace(/(^|[.:] )([a-z])/g, (_q, a, b) => a + b.toUpperCase()).replace(/\bz\b/g, 'Z'); };
/** what to do there, in one or two lines */
export const turnSays = (q) => (q.t.part > 1 ? 'Take this part out and put the next one in, in the same way.' : (q.h && q.h.say) || plainSay(q.t.say));
/**
 * What the page says while the machine waits at a turn: into `box`. q: turnNow()'s, or null; ctx: {el, photo: how it was clamped here the last time (next_photos.js), or null, end(how): the run is ended here so that the zero can be found, 'probe' or 'hand'}
 */
export function renderTurn(box, q, ctx) {
  box.hidden = !q;
  if (!q) { box.replaceChildren(); return; }
  const { el } = ctx, jaws = q.h && q.h.fixture, bar = el('div', 'extras'), add = (text, title, act) => { const b = el('button', 'quiet', text); b.title = title; b.onclick = act; bar.append(b); };
  add('Find it with the probe', 'Ends the run here. The probe finds where it lies, then the rest is started', () => ctx.end('probe'));
  add('Touch it off by hand', 'Ends the run here. You set its zero, then the rest is started', () => ctx.end('hand'));
  box.replaceChildren(el('h2', '', `${q.t.words}${q.t.part ? `, part ${q.t.part} of ${q.t.parts}` : ''}`), el('p', '', turnSays(q)),
    el('p', 'dim', q.goes ? `Holding ${q.t.n} of ${q.t.of}. ${jaws ? 'Their zero is set already, from the stop, the jaw and the bed of the vise. Bars that are screwed on in the place of the jaws stand somewhere else: touch that zero off by hand.' : q.h && q.h.how.cut ? 'Its zero is that of the jaws just cut.' : 'Its zero is set already, from the stop, the jaw and the parallels.'}` : `Holding ${q.t.n} of ${q.t.of}. Where its zero is has to be found: end the run here and find it.`), bar, ...(ctx.photo ? [ctx.photo] : []));
}
/**
 * The steps before a start in the middle, at a holding: that it lies there, and its zero. q: turnNow(state, whole, 'next')
 * ctx: {ready: {seat}: what is ticked, where(): where its zero is on the piece, in words, act(body) -> true when the service did it, find(q)}
 */
export function turnSteps(q, ctx) {
  if (!q || !q.t.stop) return [];
  const where = ctx.where ? ctx.where() : '', id = `${q.k} ${q.t.words}`, done = q.t.zero === 'stop' || q.t.zero === 'found', seated = ctx.ready.seat === id || (!!ctx.ready.same && ctx.ready.same === q.t.tool);          // (same: the run was ended only to measure this tool, so it lies there already)
  const against = [q.h && q.h.how.cut ? 'It sits in its jaws' : q.h && q.h.fixture ? 'They stand at the stop' : 'It sits against the stop', () => ctx.act({ action: 'turn_zero', holding: q.k, how: 'stop' })], found = ['Take it as I set it', () => ctx.act({ action: 'turn_zero', holding: q.k, how: 'found' })];
  return [{ id: 'seat', name: q.t.words, done: seated, tell: `${turnSays(q)} All that comes before that has to be cut already.`, act: [q.h && q.h.fixture ? 'They are in, and clamped' : 'It is in, and clamped', () => { ctx.ready.seat = id; }] },
    { id: 'turned', name: `Its zero, ${q.t.wcs}`, turned: q.k, done: seated && done, tell: q.t.against ? `${q.h && q.h.how.cut ? 'Its zero is that of its soft jaws' : 'Against the stop its zero is known'}: nothing has to be touched. Or find it below, with the probe or by hand, X, Y and Z, and say so.${where ? ` It is ${where}.` : ''}` : `Find its zero below, with the probe or by hand: X, Y and Z. ${where ? `It is ${where}. ` : ''}Then say so.`,
      act: q.t.against && (ctx.ready.axes || '').length < 3 ? against : found, ...(q.t.against ? { also: (ctx.ready.axes || '').length < 3 ? found : against } : {}) }];
}
/** the steps of the first start: the vise, asked once, and the program made again when it was made for another one. ctx: {vise(), keep(): it is as the form says, again()} */
export function viseSteps(whole, ctx) {
  if (!whole || !whole.holdings.some((h) => h.how.kind === 'vise')) return [];
  if (!ctx.vise()) return [{ id: 'vise', name: 'Your vise', done: false, tell: 'Asked once, and kept for this shop. Where the piece is after a turn follows from it.', form: true, act: ['It is as it says here', ctx.keep] }];
  const other = viseChanged(whole, ctx.vise());
  return other ? [{ id: 'vise', name: 'Your vise', done: false, tell: `This program was made for another vise: ${other} is not the same. Make it again for yours.`, act: ['Make it again', ctx.again] }] : [];
}

// ------------------------------------------------------------------ the setup sheet
/** One page for each holding: [{title, facts: [[name, text]], picture, says, cuts: [text]}]. o: {whole, picture(k), photos(n): of holding n for the sheet, cuts: the list of cuts as it is kept, name(tool), len(v), sentence(title), size(box), takes(n): minutes of holding n on the time line, or 0, files: zeroWords()'s, mind(n): what else there is to see to when holding n is clamped, or ''} */
export function pagesOf({ whole, stations, picture, photos = () => [], cuts, name, sentence, size, takes = () => 0, files = null, mind = () => '' }) {
  return whole.holdings.filter((h) => h.ok).map((h) => {
    const k = stations.findIndex((s) => s.h === h || s.h.n === h.n), mine = cuts.filter((c) => c.holding === h.n && !c.skip);
    return { title: titleOf(h), says: h.say || '', picture: k >= 0 ? picture(k) : '', photos: photos(h.n), cuts: mine.map((c) => `${c.n > 1 ? `${c.n} × ` : ''}${sentence(c.title)}${c.tool ? `, T${c.tool} ${name(c.tool)}` : ''}`),
      facts: [['Held', [h.how.words, mind(h.n)].filter(Boolean).join('. ')], h.needs || h.how.needs ? ['Get ready', h.needs || h.how.needs] : null, h.fixture ? null : ['Goes in', size(h.size ? { min: [0, 0, 0], max: h.size } : h.box)], ['Zero', h.n < 2 ? h.zero.wcs : zeroWords(h, files)], ['Tools', h.tools.map((t) => `T${t}`).join(', ')], ['Time', `${clock(takes(h.n) || h.minutes)}${h.times > 1 ? ` for each of ${h.times} parts` : ''}`]].filter((q) => q && q[1]) };
  });
}
// ------------------------------------------------------------------ which lines of the program are which cut's
/** linesOfCuts() (part_cuts.js) for each holding by itself: the same name may stand in two of them, and one that is made part by part has its cuts again for each.
 *  holdings: holdingsIn(the G-code) */
export function linesByHolding(cuts, sections, holdings, linesOf) {
  const out = cuts.map(() => []), last = holdings.length - 1;
  for (const [k, h] of holdings.entries()) {
    const from = h.stop || 0, to = k < last ? holdings[k + 1].stop : Infinity, mine = cuts.map((c, i) => [c, i]).filter(([c]) => c.holding === h.n);
    const own = sections.map((s) => ({ ...s, steps: s.steps.map((q) => ({ ...q, ngc: q.ngc.filter((l) => l > from && l < to) })).filter((q) => q.ngc.length) })).filter((s) => s.steps.length);
    linesOf(mine.map(([c]) => c), own).forEach((lines, j) => out[mine[j][1]].push(...lines));
  }
  return out;
}
/** Choices for cuts when another side comes first: the keys of the first holding's have no side in them (keyIn() in part_whole.js) */
export function overTurned(over, was, now) {
  if (was === now) return over;
  return Object.fromEntries(Object.entries(over || {}).map(([k, v]) => (/^J[+-][XYZ] /.test(k) ? [k, v] : /^[+-][XYZ] /.test(k) ? [k.startsWith(`${now} `) ? k.slice(3) : k, v] : [`${was} ${k}`, v])));
}
/** Does the vise of this shop still hold the pieces as this program has them? '' or what is another one now */
export function viseChanged(whole, vise) {
  if (!whole || !vise) return '';
  const v = cleanVise(vise), list = whole.holdings.filter((h) => h.how.kind === 'vise');            // (soft jaws stand on its bed)
  if (list.some((h) => Math.abs((h.how.high || 0) - v.high) > 1e-4)) return 'the height of its jaws';
  if (list.some((h) => h.how.fixed !== v.fixed)) return 'the jaw that stands still';
  if (list.some((h) => h.how.stop !== v.stop)) return 'the side of its stop';
  if (list.some((h) => h.how.open > v.open)) return 'how far it opens';
  if (v.parallels.length && list.some((h) => !h.fixture && !v.parallels.some((p) => Math.abs(p - h.how.parallels) < 2e-3))) return 'your parallels';
  return '';
}
/** the big button while the machine waits at a turn. q: turnNow()'s */
export const turnButton = (q) => (q.h && q.h.fixture ? 'The bars are clamped: hold' : q.h && q.h.how.cut ? 'It is in its jaws: hold' : 'It is turned: hold');
