// next_first.js - "Set up this shop": the first time step by step, later (from the menu) one page that says what this shop has, where each line opens its setting. What
// LinuxCNC or somebody has said already is not asked again; a step that is skipped says what programs count with then. Each answer goes where This shop and
// Tools keep it as well: nothing is kept here but that somebody has been through it, and what could only be confirmed (shop_shelf.py).
// First pure functions (test_next_first.mjs), then the page.
import { cleanSpindle, SPINDLE } from '../../planner/part_cam.js';
import { FALLBACK_RPM } from '../../planner/part_program.js';
import { viseWords, saidLength } from '../part/next_whole.js';
import { viseWithPicture } from './vise_picture.js';
import { typedLength } from '../../planner/read-program/next_steps.js';
import { createToolPick, empties, takeExample, onTab } from './first_tools.js';

/** two ready beginnings: what such a mill usually is. Its vise and tools are asked all the same */
export const BEGINNINGS = [
  { id: 'knee', name: 'A knee mill without a changer', says: 'Tools are changed by hand, about 2 minutes each. 3 hp, flood coolant.', change: 2, places: 0, spindle: { hp: 3, full: 1500, low: 0, top: 3750 }, force: 1, coolant: 'flood' },
  { id: 'centre', name: 'A machining centre with a 21-tool changer', says: 'A changer with 21 places, about 10 seconds a change. 10 hp, 8000 rpm, flood coolant.', change: 0.15, places: 21, spindle: { hp: 10, full: 1500, low: 0, top: 8000 }, force: 1, coolant: 'flood' },
];
/** what a ready beginning still has to say, in this order: [['change', 0.15], ['places', 21], ...]. t: what /api/tools says. What was said before stays */
export function fillOf(b, t) {
  const said = new Set(t.said || []), out = [], changes = !said.has('change') && !((t.places || {}).count > 0);
  if (changes) out.push(['change', b.change], ...(b.places ? [['places', b.places]] : []));
  if (!t.spindle) out.push(['spindle', { ...b.spindle, top: t.max_rpm ? 0 : b.spindle.top }]);          // (its top speed LinuxCNC knows)
  if (!said.has('force')) out.push(['force', b.force]);
  if (!said.has('coolant')) out.push(['coolant', b.coolant]);
  return out;
}

const minutes = (m) => (m < 1 ? `${Math.max(1, Math.round(m * 60))} seconds` : `${+m.toFixed(1)} minute${m === 1 ? '' : 's'}`);
/**
 * What a shop has, a line for each step: [{id, name, said: it is known, words: what it is, or what is assumed}].
 * q: {tools: what /api/tools says, first: {have} of /api/shop, or undefined, unit: 'inch' | 'mm': of new parts, probe, setter: of the state}
 */
export function partsOf({ tools: t, first, unit, probe, setter }) {
  const said = new Set(t.said || []), have = new Set((first || {}).have || []), m = t.machine || {}, mm = t.units === 'mm', count = (t.places || {}).count || 0, change = m.change ?? 2, sp = cleanSpindle(t.spindle), out = new Set(t.out || []), inShop = t.tools.filter((q) => !out.has(q.tool)).length;
  const touch = [probe && probe.tool ? `a touch probe, T${probe.tool}` : '', setter && setter.kind ? (setter.kind === 'fixed' ? 'a tool setter on the table' : 'a loose plate for tool lengths') : ''].filter(Boolean).join(' and ');
  return [
    { id: 'change', name: 'Tool changes', said: said.has('change') || count > 0, words: count ? `A changer with ${count} places, ${minutes(change)} a change` : change < 0.5 ? `A changer, ${minutes(change)} a change` : `By hand, about ${minutes(change)} each` },
    { id: 'spindle', name: 'Spindle', said: !!t.spindle && !t.spindle.assumed, words: `${sp.hp} hp, all of it from ${sp.full} rpm on, ${(t.spindle || {}).top || t.max_rpm || FALLBACK_RPM} rpm at most` },
    { id: 'cuts', name: 'How sound it is', said: said.has('force') || said.has('against'), words: `${m.force < 1 ? 'Light or worn: it cuts gently' : m.force > 1 ? 'Stout: it cuts hard' : 'Sound: it cuts as usual'}${m.against ? ', and its screws have play' : ''}` },
    { id: 'vise', name: 'Vise', said: !!m.vise, words: m.vise ? `${viseWords(m.vise, mm).replace(/^a/, 'A')}, opens ${saidLength(m.vise.open, mm)} ${mm ? 'mm' : 'in'}` : 'An ordinary 6 in one, stop on the left, the back jaw stands still' },
    { id: 'tools', name: 'Tools', said: have.has('tools'), words: `${inShop} of the ${t.tools.length} in the tool table` },
    { id: 'work', name: 'Units and coolant', said: have.has('work') || said.has('coolant'), words: `New parts in ${unit === 'mm' ? 'millimetres' : 'inches'}, ${{ mist: 'mist or air', none: 'no coolant' }[m.coolant] || 'flood coolant'}` },
    // (without LinuxCNC there is nothing to touch with)
    ...((probe && probe.can) || (setter && setter.can) ? [{ id: 'touch', name: 'Touch probe and tool setter', said: !!touch || have.has('touch'), words: touch ? touch.charAt(0).toUpperCase() + touch.slice(1) : 'None: zero and tool lengths are found by hand' }] : []),
  ];
}
/** has nobody ever said anything of this shop? Then it is the first time. t: null as long as it has not arrived */
export const isNew = (t, shop) => !!t && Array.isArray(t.said) && !!shop && !shop.first && !t.said.length && !t.levels && !((t.places || {}).count > 0) && !((t.library || {}).count > 0);
/** what LinuxCNC says of the machine, so that nobody is asked: travel: [x, y, z] in inches, or null */
export function machineSays(t, travel) {
  const mm = t.units === 'mm', k = mm ? 25.4 : 1, m = t.machine || {}, parts = [travel ? `it travels ${travel.map((v) => +(v * k).toFixed(mm ? 0 : 1)).join(' \u00d7 ')} ${mm ? 'mm' : 'in'}` : '', m.rapid ? `moves up to ${Math.round(m.rapid * k)} ${mm ? 'mm' : 'in'} a minute` : '', t.max_rpm && !(t.spindle || {}).top ? `turns ${t.max_rpm} rpm at most` : ''].filter(Boolean);
  return parts.length ? `Known from LinuxCNC: ${parts.join(', ')}.` : '';
}

/**
 * box: the page of it; offer: a line for a copy without a machine, where it does not open by itself.
 * ctx: {el, tools(), shop(), unit(), setUnit(u), state(), real(): LinuxCNC is behind it, travel(): Promise([x, y, z] or null), may(), say, info, vise: what viseForm() takes, set: {change, places, spindle, force, against, coolant}: each (value) -> Promise,
 *  keep(said): {done, have} for the service -> Promise, setup(body): POST /api/setup -> Promise(answer), openTools(what: 'sets' | 'file' | 'add' | ''), shelf: {words(), show()}, close(), show(): the panel shows it}
 */
export function createFirst(box, offer, ctx) {
  const { el } = ctx;
  let at = 'begin', queue = [], total = 0, travel = null, form = {}, busy = false;          // queue: the steps that are still to come, this one first
  const now = () => partsOf({ tools: ctx.tools(), first: (ctx.shop() || {}).first, unit: ctx.unit(), probe: (ctx.state() || {}).probe, setter: (ctx.state() || {}).setter }), have = () => ((ctx.shop() || {}).first || {}).have || [], mm = () => ctx.tools().units === 'mm', unit = () => (mm() ? 'mm' : 'in');
  const button = (text, act, cls = '', title = '') => { const b = el('button', cls, text); b.type = 'button'; b.title = title; b.disabled = busy; b.onclick = act; return b; };
  const row = (name, ...x) => { const r = el('div', 'two'); r.append(el('span', 'lbl', name), ...x); return r; }, p = (text, cls = 'dim') => el('p', cls, text);
  const input = (key, holder = '', label = '') => { const q = el('input'); Object.assign(q, { value: form[key] ?? '', placeholder: holder, inputMode: 'text', autocomplete: 'off' }); q.setAttribute('aria-label', label); q.oninput = () => { form[key] = q.value; }; return q; };
  const seg = (key, list) => { const d = el('div', 'seg'); for (const [v, text] of list) { const b = button(text, () => { form[key] = v; draw(); }, form[key] === v ? 'on' : ''); b.setAttribute('aria-pressed', form[key] === v); d.append(b); } return d; };
  const choices = (key, list) => list.map(([v, name, says]) => { const b = button('', () => { form[key] = v; draw(); }, `way-to-hold${form[key] === v ? ' on' : ''}`); b.setAttribute('aria-pressed', form[key] === v); b.append(el('b', '', name), el('em', '', says)); return b; });
  const number = (v) => { const n = Number(String(v ?? '').trim().replace(',', '.')); return String(v ?? '').trim() && Number.isFinite(n) ? n : NaN; };
  /** one thing at a time: what was typed goes to the service, then the page is drawn anew */
  async function work(f) { if (busy) return; busy = true; draw(); try { await f(); } finally { busy = false; draw(); } }

  const pick = createToolPick({ el, tools: () => ctx.tools(), have: (some, on) => ctx.haveTools(some, on) });

  // ---- the steps. fill(): the fields as they are now, draw(): what is asked, keep(): '' or why not
  const STEPS = {
    change: {
      ask: 'How do tools get into the spindle?', without: 'by hand, 2 minutes each. Programs use few tools then',
      fill: (t) => { const m = (t.machine || {}).change ?? 2, n = (t.places || {}).count || 0; return { by: n || m < 0.5 ? 'changer' : 'hand', places: n ? String(n) : '', hand: String(m < 0.5 ? 2 : +m.toFixed(1)), quick: String(m < 0.5 ? Math.round(m * 60) : 9) }; },
      draw: () => [seg('by', [['hand', 'By hand'], ['changer', 'A changer does it']]), ...(form.by === 'changer' ? [row('It holds, tools', input('places', '21', 'How many tools the changer holds')), row('A change takes, seconds', input('quick', '9', 'Seconds a tool change takes'))] : [row('A change takes, minutes', input('hand', '2', 'Minutes a tool change takes'))]), p(form.by === 'changer' ? 'With a changer programs take the quickest tool for each cut.' : 'The longer a change takes, the fewer tools a program uses.')],
      async keep() {
        const changer = form.by === 'changer', m = changer ? number(form.quick) / 60 : number(form.hand), n = changer && form.places.trim() ? number(form.places) : 0;
        if (!(m >= 0 && m <= 30)) return `How long a change takes: a number, such as ${changer ? '9' : '2'}`;
        if (!Number.isInteger(n) || n < 0) return 'How many tools the changer holds: a number, such as 21';
        await ctx.set.change(changer ? Math.min(0.49, m) : Math.max(0.5, m));
        if (n !== ((ctx.tools().places || {}).count || 0)) await ctx.set.places(n);
        return '';
      },
    },
    spindle: {
      ask: 'How strong is the spindle, and how fast does it turn?', without: `${SPINDLE.hp} hp, and ${FALLBACK_RPM} rpm at most`,
      fill: (t) => { const s = t.spindle || {}; return { hp: s.hp && !s.assumed ? String(s.hp) : '', top: s.top || t.max_rpm ? String(s.top || t.max_rpm) : '', full: s.full ? String(s.full) : '', low: s.low ? String(s.low) : '' }; },
      draw: () => [row('Motor, hp', input('hp', String(SPINDLE.hp), 'Horsepower of the motor')), row('Top speed, rpm', input('top', String(FALLBACK_RPM), 'Top speed')), row('Full power from, rpm', input('full', String(SPINDLE.full), 'Full power from this speed on')), p('The plate on the motor says the first. If you don\'t know the last one, leave it: 1500 is usual.')],
      async keep() {
        const hp = number(form.hp || SPINDLE.hp), full = number(form.full || SPINDLE.full), top = form.top.trim() ? number(form.top) : 0;
        if (!(hp >= 0.05 && hp <= 200)) return 'The motor: its horsepower as a number, such as 3';
        if (!(full >= 20 && full <= 100000) || !(top === 0 || (top >= 20 && top <= 100000))) return 'Its speeds: turns a minute, such as 3750';
        // (what LinuxCNC says itself is not written down a second time)
        await ctx.set.spindle({ hp, full, low: number(form.low) || 0, top: top === ctx.tools().max_rpm && !(ctx.tools().spindle || {}).top ? 0 : top });
        return ctx.tools().spindle && Math.abs(ctx.tools().spindle.hp - hp) < 1e-6 ? '' : 'It was not kept';
      },
    },
    cuts: {
      ask: 'Is it a sound machine, or a worn one?', without: 'a sound one without play in its screws',
      fill: (t) => { const f = (t.machine || {}).force || 1; return { force: f < 1 ? 0.6 : f > 1 ? 1.35 : 1, against: !!(t.machine || {}).against }; },
      draw: () => [...choices('force', [[1, 'Sound', 'An ordinary mill in good order'], [0.6, 'Light or worn', 'Programs cut less deep, with smaller bites'], [1.35, 'Stout', 'A heavy machine: deeper, with bigger bites']]), row('Its table screws', seg('against', [[false, 'No play'], [true, 'Have play']])), p('Turn a handwheel back: if the table waits before it follows, the screws have play. All milling goes against the feed then.')],
      async keep() { await ctx.set.force(form.force); await ctx.set.against(form.against); return ''; },
    },
    vise: { ask: 'What is the vise like?', without: 'an ordinary 6 in vise, its stop on the left, the back jaw stands still', fill: () => ({}), own: true, draw: () => [viseWithPicture(ctx.vise, () => next())] },
    tools: {
      ask: 'Which tools do you have?', without: 'all the tools in the tool table that are ticked', next: 'These are the ones we have', fill: () => ({}),
      draw() {
        const t = ctx.tools(), bar = el('div', 'extras');
        bar.append(button('Common sets', () => ctx.openTools('sets'), '', 'The cutters that small shops buy, by what they are for'), button('A list of our own', () => ctx.openTools('file'), '', 'A tool table, a spreadsheet, or a CAM program\'s tool library'), button('Type them', () => ctx.openTools('add')), button('Look at the list', () => ctx.openTools('')));
        return [p(t.tools.length ? 'Tick what you have. Programs are planned with these.' : 'The tool table is empty.', ''), ...(t.tools.length ? [pick.box(), p('Something is missing? Bring it in here. Close there brings you back.')] : []), bar];
      },
      async keep() { await ctx.keep({ have: [...new Set([...have(), 'tools'])] }); return ''; },
    },
    work: {
      ask: 'Inches or millimetres, and which coolant?', without: 'as it is ticked here',
      fill: (t) => ({ unit: ctx.unit(), cool: (t.machine || {}).coolant || 'flood' }),
      draw: () => [row('New parts are in', seg('unit', [['inch', 'Inches'], ['mm', 'Millimetres']])), row('Coolant', seg('cool', [['flood', 'Flood'], ['mist', 'Mist or air'], ['none', 'None']])), p('Drawings keep their own unit.')],
      async keep() { ctx.setUnit(form.unit); await ctx.set.coolant(form.cool); await ctx.keep({ have: [...new Set([...have(), 'work'])] }); return ''; },
    },
    touch: {
      ask: 'Is there a touch probe, or something to measure tools with?', without: 'none: zero and tool lengths are found by hand',
      fill() { const { probe: a = {}, setter: b = {} } = ctx.state() || {}, l = (v) => (v ? String(+(v * (mm() ? 25.4 : 1)).toFixed(mm() ? 2 : 4)) : ''); return { probe: a.tool ? 'yes' : 'no', tool: a.tool ? String(a.tool) : '', tip: l(a.tip), setter: b.kind || '', d: l(b.d), thick: l(b.thick) }; },
      draw: () => [row('Touch probe', seg('probe', [['no', 'None'], ['yes', 'We have one']])), ...(form.probe === 'yes' ? [row('Its tool number', input('tool', '99', 'The probe\'s tool number')), row(`Its tip is wide, ${unit()}`, input('tip', mm() ? '6' : '0.236', 'How wide the probe\'s tip is'))] : []),
        row('Tool setter', seg('setter', [['', 'None'], ['fixed', 'On the table'], ['plate', 'Loose plate']])), ...(form.setter ? [row(`Its top is wide, ${unit()}`, input('d', mm() ? '20' : '0.75', 'How wide its top is'))] : []), ...(form.setter === 'plate' ? [row(`The plate is thick, ${unit()}`, input('thick', mm() ? '20' : '0.75', 'How thick the plate is'))] : []),
        p('Where it stands on the table is asked when it is used the first time.')],
      async keep() {
        const { probe: a = {}, setter: b = {} } = ctx.state() || {}, inches = (v) => { const n = typedLength(String(v || '')); return n > 0 ? n / (mm() ? 25.4 : 1) : null; }, same = (x, y) => Math.abs((x || 0) - (y || 0)) < 1e-4;
        if (form.probe === 'yes') {
          const tool = number(form.tool), tip = inches(form.tip);
          if (!Number.isInteger(tool) || !(tip > 0)) return 'The probe: its tool number, and how wide its tip is';
          if (tool !== a.tool || !same(tip, a.tip)) { const r = await ctx.setup({ action: 'probe', do: 'settings', tool, tip }); if (!r.ok) return r.message; }
        }
        if (form.setter) {
          const d = inches(form.d), thick = inches(form.thick);
          if (!(d > 0) || (form.setter === 'plate' && !(thick > 0))) return form.setter === 'plate' ? 'The plate: how wide and how thick it is' : 'The setter: how wide its top is';
          if (form.setter !== b.kind || !same(d, b.d) || (form.setter === 'plate' && !same(thick, b.thick))) { const r = await ctx.setup({ action: 'setter', do: 'settings', kind: form.setter, d, ...(thick ? { thick } : {}) }); if (!r.ok) return r.message; }
        }
        await ctx.keep({ have: [...new Set([...have(), 'touch'])] });
        return '';
      },
    },
  };

  function goTo(id) { at = id; form = STEPS[id] ? STEPS[id].fill(ctx.tools()) : {}; box.scrollTop = 0; draw(); }
  /** begins with these steps, one after the other */
  function ask(ids) { queue = ids; total = ids.length; if (ids.length) goTo(ids[0]); else end(); }
  function next() { queue = queue.slice(1); if (queue.length) goTo(queue[0]); else end(); }
  function end() { goTo('end'); if (!((ctx.shop() || {}).first || {}).done) ctx.keep({ done: true }); }
  const open1 = () => now().filter((q) => !q.said).map((q) => q.id);
  function begins() {
    return BEGINNINGS.map((b) => { const q = button('', () => work(async () => { for (const [k, v] of fillOf(b, ctx.tools())) await ctx.set[k](v); }).then(() => ask(open1())), 'way-to-hold'); q.append(el('b', '', b.name), el('em', '', b.says)); return q; });
  }
  function begin() {
    const says = ctx.real() ? machineSays(ctx.tools(), travel) : '', bar = el('div', 'extras');
    bar.append(button('Neither: ask me', () => ask(open1())), button('Not now', () => { ctx.keep({ done: true }); ctx.info('It is in the menu: Set up this shop'); ctx.close(); }, 'quiet'));
    return [p('Programs go by what this shop has. A few questions, about two minutes: each can be skipped, and changed later.', ''), ...(says ? [p(says)] : []), el('h3', '', 'Which is most like yours?'), ...begins(), p('It fills in the usual numbers for such a mill. The rest is asked, and at the end you see all of it.'), bar];
  }
  function step(id) {
    const s = STEPS[id], bar = el('div', 'extras'), oops = p('', 'verdict bad'), out = [p(total > 1 ? `${total - queue.length + 1} of ${total}` : 'One setting', 'dim first-at'), el('h3', '', s.ask)];
    oops.hidden = true;
    if (!s.own) bar.append(button(s.next || (queue.length > 1 ? 'Next' : 'Keep it'), () => work(async () => { const wrong = await s.keep(); form.wrong = wrong || ''; if (!wrong) next(); }), 'solid'));
    if (!s.own) { grey = button('Take the grey numbers', () => { for (const q of empties(box)) takeExample(q); draw(); }, '', 'They are examples. Tab takes the one you are in'); bar.append(grey); }
    bar.append(button(total > 1 ? 'Skip' : 'Leave it as it is', next, 'quiet'));
    if (form.wrong) { oops.textContent = form.wrong; oops.hidden = false; }
    const known = now().find((q) => q.id === id);
    out.push(...s.draw(), oops, bar, ...(known && !known.said ? [p(`Skipped, programs count with this: ${s.without}.`)] : []));
    return out;
  }
  function all() {
    const list = now(), rows = list.map((q) => { const b = button('', () => ask([q.id]), 'first-row'); b.append(el('b', '', q.name), el('span', q.said ? '' : 'dim', q.said ? q.words : `Assumed: ${q.words}`)); b.title = 'Change it'; return b; }), left = open1(), bar = el('div', 'extras');
    const shelf = button('', () => ctx.shelf.show(), 'first-row');
    shelf.append(el('b', '', 'Shelf'), el('span', 'dim', `${ctx.shelf.words().replace(/^./, (c) => c.toUpperCase())}. Bars, plates and offcuts, if you like`));
    const says = ctx.real() ? machineSays(ctx.tools(), travel) : '';
    bar.append(button('Done', () => ctx.close(), 'solid'), ...(left.length > 1 ? [button(`Ask me the ${left.length} that are assumed`, () => ask(left))] : []));
    return [p(left.length ? 'This is what programs count with. A press on a line changes it.' : 'All of it is said. A press on a line changes it.', ''), ...rows, shelf, ...(says ? [p(says)] : []), bar];
  }
  let grey = null;
  const greyed = () => { if (grey) grey.hidden = !empties(box).length; };
  box.addEventListener('keydown', onTab);
  box.addEventListener('input', greyed);
  function draw() {
    grey = null;
    box.replaceChildren(...(!ctx.may() ? [p('Only somebody who may run the machine can change this.')] : at === 'begin' ? begin() : at === 'end' ? all() : step(at)));
    greyed();
    if (ctx.real() && !travel) ctx.travel().then((t) => { if (t && !travel) { travel = t; if (at === 'begin' || at === 'end') draw(); } }).catch(() => {});
  }
  return {
    /** the panel shows it: where it was left (somebody was at Tools), or from the start. anew: from the menu */
    open(anew = true) { if (anew || !queue.length) { queue = []; at = isNew(ctx.tools(), ctx.shop()) ? 'begin' : 'end'; } draw(); },
    get isNew() { return isNew(ctx.tools(), ctx.shop()); },
    get at() { return at; },
    /** under the tools in 2 Cuts, for a copy without a machine: there it does not open by itself. (Where a part is looked at nobody asks for it) */
    offer() {
      const on = !ctx.real() && ctx.may() && isNew(ctx.tools(), ctx.shop());
      if (offer.hidden !== on) return;
      offer.hidden = !on;
      if (!on) { offer.replaceChildren(); return; }
      const bar = el('div', 'extras');
      bar.append(button('Set up this shop', () => ctx.show()), button('Not now', () => { ctx.keep({ done: true }); offer.hidden = true; ctx.info('It is in the menu: Set up this shop'); }, 'quiet'));
      offer.replaceChildren(p('These tools are out of a usual list. Say which ones, which vise and which machine you have, and the cuts fit them.', ''), bar);
    },
  };
}
