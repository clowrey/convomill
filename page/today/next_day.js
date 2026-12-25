// next_day.js - today's jobs by the clock, on the page (next_jobs.js shows it in the list): when somebody is needed, what is not finished today, which tool goes into
// which place of the changer, where several parts in one clamping save time, and the hours of the shop. What is reckoned: day_times.js, day_batches.js and the
// service (jobs_order.py). First the words, pure functions, then the page. Nothing is made and nothing starts by itself.
import { longTime } from '../../planner/read-program/next_steps.js';
import { dayTimes, dayRows, aloneWords } from './day_times.js';
import { batches, placesFor } from './day_batches.js';
import { clockAt } from './jobs_facts.js';

const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || ''), some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`, up = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ in words
/** '' today, else 'tomorrow', 'on Monday' */
export function dayWord(ms, now) {
  const d = new Date(ms), n = new Date(now), days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5);
  return days === 0 ? '' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : `on ${d.toLocaleDateString('en-US', days > 0 && days < 7 ? { weekday: 'long' } : { month: 'long', day: 'numeric' })}`;
}
/** '15:40', 'tomorrow at 09:50' */
export const whenWords = (ms, now) => { const d = dayWord(ms, now); return d ? `${d} at ${clockAt(ms)}` : clockAt(ms); };
/** 'About 3 h 20 min left, until about 15:40' */
export function leftNow(day, plan, now) {
  if (!day.jobs.some((j) => j.state === 'to do') || plan.work < 1) return '';
  const blind = day.unknown || [], more = blind.length ? `, without ${blind.length > 1 ? `${blind.length} programs` : blind[0]}, whose time is not known yet` : '';
  return plan.done === null ? `More than a week of work${more}` : `About ${longTime(plan.work)} left${more}${more ? '' : `, until ${dayWord(plan.done, now) ? `${dayWord(plan.done, now)} at ` : ''}about ${clockAt(plan.done)}`}`;
}
/** 'Not finished today: HUB (3 of 5) and COVER. They go on tomorrow at 08:00', or '' */
export function laterWords(plan, now) {
  const { later } = plan;
  if (!later.length) return '';
  const names = later.slice(0, 4).map((q) => (q.left < q.of ? `${q.name} (${q.left} of ${q.of})` : q.name)), all = later.length > 4 ? [...names, `${later.length - 4} more`] : names;
  return `Not finished ${dayWord(plan.ends, now) || 'today'}: ${and(all)}. ${later.length > 1 ? 'They go' : 'It goes'} on ${whenWords(plan.next, now).replace(/^on /, '')}`;
}
/** what somebody does at a job in one stretch: 'new set-up, put in T5, 4 tool changes, clamp 2 more' */
export function doesWords(does) {
  const n = new Map();
  for (const q of does) n.set(q.what, [...(n.get(q.what) || []), q]);
  const say = { setup: () => 'new set-up', zero: () => 'set the zero again', clamp: (q) => (q.length > 1 ? `clamp ${q.length} more` : 'clamp the next one'), over: (q) => (q.length > 1 ? `clamp ${q.length} with the other side up` : 'clamp it with the other side up'), tool: (q) => `put in T${q[0].tool}`,
    load: (q) => `${some(q[0].n, 'tool')} into the changer`, change: (q) => (q.length > 1 ? `${q.length} tool changes` : `change to T${q[0].tool}`), turn: (q) => (q.length > 1 ? `turn the part ${q.length} times` : 'turn the part'), stop: (q) => (q.length > 1 ? `the program waits ${q.length} times` : 'the program waits for you') };
  return [...n].map(([what, list]) => say[what](list)).join(', ');
}
/** one row of the day: {time, text}; names: by the id of a job */
export function rowWords(r, names, now) {
  const time = r.to - r.from < 60000 ? clockAt(r.from) : `${clockAt(r.from)}\u2013${clockAt(r.to)}`, goes = r.cuts ? `. ${names.get(r.cuts.id)} goes on cutting until ${clockAt(r.cuts.to)}` : '';
  if (r.kind === 'there') return { time, text: r.jobs.map((q) => `${names.get(q.id)}: ${doesWords(q.does)}`).join('. ') };
  if (r.kind === 'free') return { time, text: `${names.get(r.id)} cuts by itself` };
  if (r.kind === 'break') return { time, text: `Break${goes}` };
  return { time: r.from > now ? clockAt(r.from) : 'Now', text: `${r.from > now ? 'End of work' : 'Nobody works now'}, until ${whenWords(r.to, now)}${goes}` };
}
/** 'You are needed now, at 11:40 and at 13:10' */
export function neededWords(rows, now) {
  const at = rows.filter((r) => r.kind === 'there').map((r) => (r.from - now < 60000 ? 'now' : `at ${clockAt(r.from)}`));
  return at.length ? `You are needed ${at.length > 4 ? `${at.slice(0, 3).join(', ')} and ${at.length - 3} times more` : and(at)}` : '';
}
/** while it cuts: 'Needed next at about 10:40: change to T7', or '' */
export function nextWords(day, plan, now) {
  const q = plan.busy[0], j = q && day.jobs.find((x) => x.id === q.id), own = j && j.running;
  return !q || q.from - now < 60000 ? '' : `You are needed next ${dayWord(q.from, now) ? whenWords(q.from, now) : `at about ${clockAt(q.from)}`}: ${own ? '' : `${j.name}, `}${doesWords([q])}`;
}
/** which tools go into the changer, job by job: [{id, text, first: that is now}] */
export function changerWords(day) {
  const { moves = [] } = day.changer || {}, by = new Map();
  for (const m of moves) by.set(m[3], [...(by.get(m[3]) || []), m]);
  return [...by].map(([id, list], i) => { const j = day.jobs.find((q) => q.id === id) || { name: '' }, first = i === 0 && id === day.jobs[0].id;
    return { id, first, text: `${first ? (j.running ? 'When it has stopped' : 'Now') : `Before ${j.name}`}: ${and(list.map(([place, tool, out]) => `T${tool} into place ${place}${out ? ` (T${out} comes out)` : ''}`))}` }; });
}
/** what is in the changer when the first of these are done: {place: tool} */
export function placesNow(day) { const { in: there = {}, moves = [] } = day.changer || {}; return { ...there, ...Object.fromEntries(moves.filter((m) => m[3] === (day.jobs[0] || {}).id).map(([place, tool]) => [place, tool])) }; }
/** an offer: {text, button} */
export function offerWords(q, mm = false) {
  const size = q.size ? `, about ${q.size.map((v) => (mm ? Math.round(v * 25.4) : +v.toFixed(1))).join(' \u00d7 ')} ${mm ? 'mm' : 'in'}` : '', [first] = q.of;
  const less = [q.changes > 0 && some(q.changes, 'tool change'), `about ${longTime(q.minutes)}`].filter(Boolean).join(' and '), what = q.way === 'nest' ? `${and(q.of.map((j) => `${j.count} ${j.name}`))} out of one plate${size}` : q.way === 'plate' ? `${first.count} ${first.name} out of one plate${size}` : `${first.name} in ${first.count} vises at a time`;
  return { text: `${up(what)}: ${less} less`, button: q.way === 'nest' ? 'Lay them out' : 'Set it up' };
}

// ------------------------------------------------------------------ the hours, as they are typed
const two = (v) => String(v).padStart(2, '0');
export const timeText = (m) => (m === null || m === undefined ? '' : `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`);
/** '8:00' -> 480, null: that is no time */
export function minutesIn(text) { const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*$/.exec(text || ''); return m && Number(m[1]) < 24 && Number(m[2] || 0) < 60 ? Number(m[1]) * 60 + Number(m[2] || 0) : null; }
export const breaksText = (list) => (list || []).map(([a, b]) => `${timeText(a)}-${timeText(b)}`).join(', ');
/** '12:00-12:30, 15-15:15' -> [[720, 750], [900, 915]], null: that are no breaks */
export function breaksIn(text) {
  const all = String(text || '').split(/[,;]/).map((s) => s.trim()).filter(Boolean).map((s) => { const p = s.split(/\s*(?:-|\u2013|to)\s*/).map(minutesIn); return p.length === 2 && p[0] !== null && p[1] !== null && p[0] < p[1] ? p : null; });
  return all.includes(null) ? null : all;
}

// ------------------------------------------------------------------ on the page
/**
 * ctx: next_jobs.js's own, with: act(body, tell): one thing of the list changes, field(label, type, value, keep): an input, changed(): draw the list again, and from the page, each may be missing:
 *  fits([X, Y, Z]): the machine has room for a block, begin(offer): the program or the plate is opened, inside(): [{name, count}] of the plate that is open, placed({place: tool}): that is in the changer now
 */
export function createDay(ctx) {
  const { el } = ctx, now = () => (ctx.now ? ctx.now() : Date.now()), opened = { clock: false, hours: false };
  let last = { day: null }, offers = { key: '', list: [] }, draft = {}, zoned = false;
  const button = (text, act, title = '', cls = '') => { const b = el('button', cls, text); b.type = 'button'; if (title) b.title = title; b.onclick = act; return b; };
  const zone = () => -new Date(now()).getTimezoneOffset();
  /** the day on the clock, as of this half minute; null: the service has no hours */
  function plan(day) {
    if (!day || !day.hours) return null;
    const half = Math.floor(now() / 30000);
    if (last.day !== day || last.half !== half) last = { day, half, plan: dayTimes(day, now()) };
    return last.plan;
  }
  function offered(day) {
    if (!day.hours || !ctx.begin) return [];
    const key = JSON.stringify([day.jobs.map((j) => [j.id, j.goes, j.each, j.of, j.ask, j.running, j.note, j.minutes, j.setup, (j.put || []).length, j.facts && [j.facts.how, j.facts.size]]), day.change, day.setup, day.next, day.hours.vises, !!ctx.fits]);
    if (key !== offers.key) offers = { key, list: batches(day, { fits: ctx.fits || null }) };
    return offers.list;
  }
  const send = (day, more) => ctx.act({ action: 'hours', ...day.hours, ...more, zone: zone() });
  /** a part of the list that opens; it stays as somebody left it */
  function folded(id, title, inside) {
    const d = el('details', 'lie day-part');
    d.open = opened[id];
    d.ontoggle = () => { opened[id] = d.open; };
    d.append(el('summary', '', title), ...inside);
    return d;
  }
  function clock(day, p) {
    const t = now(), names = new Map(day.jobs.map((j) => [j.id, j.name])), rows = dayRows(p), box = [], line = (cls, time, text) => { const r = el('p', `day-time ${cls}`); r.append(el('time', '', time), el('span', '', text)); return r; };
    const midnight = new Date(t).setHours(0, 0, 0, 0), ran = (day.ran || []).filter((r) => r.end * 1000 > midnight);
    if (ran.length > 6) box.push(line('was', '', `${ran.length - 5} runs before that`));
    box.push(...ran.slice(ran.length > 6 ? -5 : 0).map((r) => line('was', `${clockAt(r.start * 1000)}\u2013${clockAt(r.end * 1000)}`, `${names.get(r.id)}${r.ended === 'finished' ? '' : ', stopped'}`)));
    box.push(...rows.slice(0, 16).map((r) => { const w = rowWords(r, names, t); return line(r.kind, w.time, w.text); }));
    if (rows.length > 16) box.push(line('was', '', `and so on, ${rows.length - 16} times more`));
    const alone = aloneWords(day, t, p);
    if (alone) box.push(el('p', 'dim', `If the machine may cut while nobody is there (${and(alone.names.slice(0, 3))}), all is done ${dayWord(alone.done, t) ? whenWords(alone.done, t) : `at ${clockAt(alone.done)}`}, ${longTime(alone.less)} sooner. That is said under Your hours.`));
    if (!day.places) { const tools = [...new Set(day.jobs.filter((j) => j.state === 'to do').flatMap((j) => ((j.facts || {}).tools || []).map(([n]) => n)))]; if (tools.length > 1) box.push(el('p', 'dim', `Lay the tools out as they come: ${tools.map((n) => `T${n}`).join(', ')}`)); }
    return folded('clock', neededWords(rows, t) || 'By the clock', box);
  }
  function hours(day) {
    const h = day.hours, may = ctx.may(), said = h.from === null ? 'no end' : `${timeText(h.from)} to ${timeText(h.to)}`;
    if (!may) return null;
    const both = (more) => { draft = { from: h.from, to: h.to, ...draft, ...more }; if ((draft.from === null) === (draft.to === null)) { const d = draft; draft = {}; send(day, d); } return true; };
    const time = (label, k) => ctx.field(label, 'time', timeText(k in draft ? draft[k] : h[k]), (v) => { const m = v ? minutesIn(v.slice(0, 5)) : null; return both({ [k]: m }); });
    const tick = (label, k, title) => { const l = el('label', 'keep'), q = el('input'); q.setAttribute('type', 'checkbox'); q.checked = h[k]; q.onchange = () => send(day, { [k]: q.checked }); l.title = title; l.append(q, el('span', '', label)); return l; };
    return folded('hours', `Your hours: ${said}${h.breaks.length ? `, ${some(h.breaks.length, 'break')}` : ''}`, [time('Work begins', 'from'), time('Work ends', 'to'),
      ctx.field('Breaks', 'text', breaksText(h.breaks), (v) => { const list = breaksIn(v); if (!list) { ctx.say('The breaks: from when to when, such as 12:00-12:30, 15:00-15:15'); return false; } send(day, { breaks: list }); return true; }),
      ctx.field('Vises alike on the table', 'text', String(h.vises), (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 9) { ctx.say('How many vises alike are on the table: 1 to 9'); return false; } send(day, { vises: n }); return true; }),
      tick('The machine may cut while nobody is there', 'alone', 'In breaks and after work a program that runs goes on until it needs somebody'), tick('Saturday and Sunday too', 'weekend', 'Else what is left on a Friday goes to Monday')]);
  }
  return {
    plan,
    /** what the list says of itself: changes with the minutes */
    key: (day) => { const p = plan(day); return p ? [leftNow(day, p, now()), laterWords(p, now()), offered(day).length, JSON.stringify(dayRows(p).map((r) => [r.kind, Math.round(r.from / 60000)])), draft] : null; },
    left: (day) => leftNow(day, plan(day), now()),
    next: (day) => nextWords(day, plan(day), now()),
    /** '10:05 to 12:10', the time a job is worked at; '' without hours */
    when(day, j) {
      const r = plan(day) && plan(day).jobs.get(j.id);
      if (!r) return '';
      if (j.running) return r.ends ? `until about ${whenWords(r.ends, now())}` : '';
      return r.begins === null ? '' : `${up(whenWords(r.begins, now()))}${r.ends === null ? '' : dayWord(r.ends, now()) === dayWord(r.begins, now()) ? ` to ${clockAt(r.ends)}` : ` until ${whenWords(r.ends, now())}`}`;
    },
    late(day, j) { const r = plan(day) && plan(day).jobs.get(j.id); return r ? r.late : j.late; },
    /** over the jobs: what goes to the next day, the clock, the changer, the offers */
    above(day) {
      const p = plan(day), rows = [], live = day.jobs.some((j) => j.state === 'to do');
      if (!p || !live) return rows;
      const later = laterWords(p, now()), may = ctx.may(), idle = ctx.idle(), moves = changerWords(day);
      if (later) rows.push(el('p', '', `${later}.`));
      if (moves.length) {
        const box = el('div', 'day-moves');
        box.append(el('h3', '', 'Into the changer'), ...moves.map((m) => { const q = el('p', '', `${m.text}. `); if (m.first && may && ctx.placed) { const b = button('They are in', () => ctx.placed(placesNow(day)), 'Keeps on the Tools page which tool is in which place'); b.disabled = !idle; q.append(b); } return q; }));
        rows.push(box);
      }
      if (may) rows.push(...offered(day).map((q) => { const w = offerWords(q, ctx.mm()), r = el('p', 'day-offer', `${w.text}. `), b = button(w.button, () => ctx.begin(q), 'Opens it with these numbers. It is made when you press Make'); b.disabled = !idle; r.append(b); return r; }));
      rows.push(clock(day, p));
      return rows;
    },
    /** for the page to print (dayHtml() in jobs_facts.js) */
    sheet(day) {
      const p = plan(day), names = new Map(day.jobs.map((j) => [j.id, j.name]));
      return p ? { changer: changerWords(day).map((m) => m.text), clock: dayRows(p).slice(0, 40).map((r) => rowWords(r, names, now())), later: laterWords(p, now()) } : {};
    },
    /** under the jobs */
    below(day) { const h = day.hours && hours(day); return h ? [h] : []; },
    /** the plate that is open can take the place of jobs on the list: {text, act}, or null */
    instead(day, program) {
      const of = ctx.inside && ctx.may() ? placesFor(day, ctx.inside(), program) : null;
      return of ? { text: `Put ${program.replace(/\.[^.]*$/, '')} on the list for ${and(of.map(([id, n]) => `${n} ${day.jobs.find((j) => j.id === id).name}`))}`, act: () => ctx.act({ action: 'instead', name: program, of }, true) } : null;
    },
    /** the shop's clock may be another one than when the hours were said (summer time) */
    sync(day) { if (zoned || !day.hours || !ctx.may() || (day.hours.from === null && !day.hours.breaks.length)) return; zoned = true; if (day.hours.zone !== zone()) send(day, {}); },
  };
}

/**
 * An offer is taken: the parts lie in a new plate, or the program is open with the number filled in. Nothing is made yet.
 * o: {get(url), partIn (next_nest.js), nest, open(file): opens a program, copies (next_copies.js), program(): what is open, say, wait(ms)}
 */
export async function beginBatch(q, o) {
  if (q.way === 'nest') {
    const read = async (j) => { const r = await o.get(`/api/catalog/pack?name=${encodeURIComponent(j.program)}`).catch((e) => ({ ok: false, message: e.message })), p = r.ok ? o.partIn(r.file, r.file.first) : { wrong: r.message || `${j.name} could not be read` }; return p.wrong ? p : { ...p, count: j.count }; };
    await o.nest.start(Promise.all(q.of.map(read)));
    return true;
  }
  const [j] = q.of, stem = (s) => String(s || '').replace(/\.[^.]*$/, '').toLowerCase(), here = () => { const p = o.program(); return !!p && stem(p.file || p.title) === stem(j.program); };
  if (!here()) await o.open(j.program);
  for (let i = 0; i < 100 && !(here() && o.copies.ready); i++) await o.wait(100);
  if (!here()) return false;                    // (somebody wanted to keep what was open)
  if (!o.copies.ready) { o.say(`${j.name} can't be made again here: set the number under How many when its part is there`); return false; }
  o.copies.want(j.count, q.way === 'vises' ? 'zeros' : 'plate');
  return true;
}
