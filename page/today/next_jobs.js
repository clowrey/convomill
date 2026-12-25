// next_jobs.js - "Today's jobs": the programs somebody wants to cut today, how many of each, in the order that takes the least time (jobs.py keeps the list and
// works that out). One line on the page while there is a list: what is next, which tools to change for it, how long is left. The list itself is under
// Programs. First pure functions, then the page. Nothing starts by itself: a job is loaded with a press, as any program is, and Get ready begins as always.
import { longTime } from '../../planner/read-program/next_steps.js';
import { factsOf, sizeWords, dayHtml, clockAt } from './jobs_facts.js';
import { createDay } from './next_day.js';

const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || ''), tees = (list) => and(list.map((t) => `T${t}`));
export const stemOf = (name) => String(name || '').replace(/\.[^.]*$/, '').toLowerCase();

// ------------------------------------------------------------------ in words
/** what the order saves: '7 tool changes and a set-up less', or '' */
function lessWords(q) {
  const less = [q.changes > 0 && some(q.changes, 'tool change'), q.setups > 0 && some(q.setups, 'set-up')].filter(Boolean), more = [q.changes < 0 && some(-q.changes, 'tool change'), q.setups < 0 && some(-q.setups, 'set-up')].filter(Boolean);
  return less.length ? `${less.join(' and ')} less${more.length ? ` and ${more.join(' and ')} more` : ''}` : '';
}
/** the same where a changer holds the tools: 'putting in 5 tools and 2 set-ups', or '' */
const savedWords = (q) => [q.changes > 0 && `putting in ${some(q.changes, 'tool')}`, q.setups > 0 && some(q.setups, 'set-up')].filter(Boolean).join(' and ');
/** one line on the order: {text, take: there is a quicker one to go back to} */
export function orderWords(day) {
  if (day.jobs.filter((j) => j.state === 'to do').length < 2) return { text: '', take: false };
  const about = (q) => (q.minutes >= 1 ? `, about ${longTime(q.minutes)}` : '');
  if (day.hand) {
    if (!day.better) return { text: 'In your own order. No other one is quicker.', take: false };
    const { better } = day, less = day.places ? savedWords(better) : lessWords(better);
    return { text: `In your own order. The quickest one ${less && day.places ? 'saves' : 'takes'} ${less || (better.minutes >= 1 ? `${longTime(better.minutes)} less` : 'less time')}${less ? about(better) : ''}${better.late > 0 ? ', and what is wanted by a time is ready sooner' : ''}.`, take: true };
  }
  const { saves } = day, less = lessWords(saves), saved = day.places ? savedWords(saves) : '';
  if (saves.late > 0) return { text: `What is wanted by a time is ready ${longTime(saves.late)} sooner than in the order you put them in${less && !day.places && saves.minutes > 0 ? `, with ${less}` : ''}.`, take: false };
  if (saved && saves.minutes > 0) return { text: `Saves ${saved} against the order you put them in${about(saves)}.`, take: false };
  if (less && saves.minutes > 0) return { text: `${less} than in the order you put them in${about(saves)}.`, take: false };
  return { text: saves.minutes < 0 ? 'What you want first or by a time comes first. That takes a little longer in all.' : 'The order you put them in is as quick as any.', take: false };
}
export const setupWords = (j) => ({ new: 'new set-up', part: 'another block or zero: set the zero again', same: 'the set-up stays' }[j.setup] || '');
/** which tools to change for a job; inside: the tool in the spindle, where that is known; places: of the changer, 0: none */
export function toolWords(j, places = 0, inside = 0) {
  if (!j.put) return '';
  if (places) return [j.over ? 'It needs more tools than the changer holds' : '', j.put.length ? `into the changer: ${tees(j.put)}${j.out.length ? ` (${tees(j.out)} can come out)` : ''}` : 'all its tools are in the changer'].filter(Boolean).join('. ');
  const [first] = [...j.stay, ...j.put], stays = j.stay.length > 0 || (inside > 0 && inside === first), fresh = (j.fresh || []).filter((t) => t !== first);
  if (!first) return '';
  return `${stays ? `T${first} stays in` : `put in T${first} first`}${fresh.length ? `, ${fresh.length > 4 ? `${fresh.length} tools` : tees(fresh)} ${fresh.length > 1 ? 'are' : 'is'} new for it` : ''}`;
}
const up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** what has to be said before a job is loaded or cut: what the service has noticed, and that a second side has no piece yet to be cut from */
export function warnWords(day, j) {
  const first = j.side_of ? day.jobs.find((q) => stemOf(q.program) === j.side_of.toLowerCase() && q.state === 'to do') : null;
  return [j.note, first && first.done <= j.done ? `Its first side, ${first.name}, comes before it and is not cut yet` : ''].filter(Boolean);
}
/** 'by 12:00', 'by 12:00 yesterday' */
export function byWords(by, now = Date.now()) {
  const d = new Date(by * 1000), n = new Date(now), days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  return `by ${clockAt(by * 1000)}${days === 0 ? '' : days === 1 ? ' yesterday' : days === -1 ? ' tomorrow' : ` on ${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`}`;
}
/** a time of today as somebody picks it, '12:00' -> seconds since 1970; null: none */
export function timeToday(text, now = Date.now()) {
  const m = /^(\d{1,2}):(\d{2})/.exec(text || '');
  if (!m) return null;
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return Math.round(d.getTime() / 1000);
}
/** the day of a time, '2026-12-23', and the same time on another day; null: that is no day */
export const dateOf = (by) => { const d = new Date(by * 1000); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
export function onDay(by, text) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || ''), d = new Date(by * 1000); return m ? Math.round(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), d.getHours(), d.getMinutes()).getTime() / 1000) : null; }
/** 'About 3 h 20 min left, until about 15:40' */
export function leftWords(day, now = Date.now()) {
  if (!day.jobs.some((j) => j.state === 'to do')) return '';
  const more = day.unknown.length ? `, without ${day.unknown.length > 1 ? `${day.unknown.length} programs` : day.unknown[0]}, whose time is not known yet` : '';
  return day.left >= 1 ? `About ${longTime(day.left)} left${more}${more ? '' : `, until about ${clockAt(now + day.left * 60000)}`}` : '';
}
/** how many are done: '2 of 5', '6, 5 were wanted' */
export const doneWords = (j) => (j.done > j.many ? `${j.done}, ${j.many} wanted` : `${j.done} of ${j.many}`);
/** the job that is open on the page, and the one that is next: {open, next, all: {done, many} parts in all} */
export function whereAt(day, program) {
  const stem = stemOf(program), list = day.jobs.filter((j) => j.state === 'to do'), open = day.jobs.find((j) => j.state !== 'gone' && stemOf(j.program) === stem) || null;
  const sum = (k) => day.jobs.filter((j) => j.state !== 'gone').reduce((n, j) => n + (k === 'done' ? Math.min(j.done, j.many) : j.many), 0);
  return { open, next: list.find((j) => j !== open) || null, all: { done: sum('done'), many: sum('many') } };
}

// ------------------------------------------------------------------ on the page
/**
 * line: the box over the card; list: the box of the page under Programs. ctx: {el, get(url), post(url, body), say, info, ask(question, yes): Promise, state(), program(), idle(): nothing runs, may(): the person may change things, machine(): of the Tools
 *  page, undefined: it has not come yet, mm(): the shop's units, toolName(T), others(with, tools): the tools of a program that are others now than when it was made, in words, open(file): loads a program, asking first about what is not saved, show(): shows the list, sheet({title, file, html(inside)}): a page to look at and print, fits, begin, inside, placed: next_day.js, changed(): there is something new to say elsewhere, now(): ms}
 */
export function createJobs({ line, list }, ctx) {
  const { el } = ctx, now = () => (ctx.now ? ctx.now() : Date.now());
  let day = null, no = 0, open = 0, drawnLine = '', drawnList = '', dragging = null, waits = false, working = false, seen = '', known = null;
  const tried = new Set(), tryOf = (j) => `${j.id} ${j.of}`;       // jobs whose program was looked at, as it is now
  const doc = line.ownerDocument;
  const button = (text, act, title = '', cls = '') => { const b = el('button', cls, text); b.type = 'button'; if (title) b.title = title; b.onclick = act; return b; };
  const others = (j) => (j.facts && j.facts.with && ctx.others ? ctx.others(j.facts.with, j.facts.tools) : []);
  const has = () => !!day && day.jobs.length > 0;
  const clock = createDay({ ...ctx, act, field }), left = () => (clock.plan(day) ? clock.left(day) : leftWords(day, now()));          // by the clock: next_day.js

  function took(got) {
    if (!got || !Array.isArray(got.jobs)) return;
    day = got;
    render();
    ctx.changed();
    work().catch(() => {});
    clock.sync(day);
  }
  async function load() {
    const mine = (no += 1), got = await ctx.get('/api/jobs').catch(() => null);          // (a service without a list)
    if (mine === no) took(got);
  }
  async function act(body, tell = false) {
    no += 1;                                                        // (an older answer that is still on its way says less than this one)
    const mine = no, r = await ctx.post('/api/jobs', body);
    if (mine === no) took(r);
    if (!r.ok) ctx.say(r.message || 'That did not work'); else if (tell && r.message) ctx.info(r.message);
    return r.ok;
  }
  /** what the list does not know yet of a program is worked out here, one after the other, and never while something is cut */
  async function work() {
    if (working || !day || !ctx.may() || ctx.machine() === undefined) return;       // (how fast the machine is comes with the tools: before that every time would be too short)
    working = true;
    try {
      for (let j; ctx.idle() && (j = day.jobs.find((q) => q.ask && !tried.has(tryOf(q))));) {
        const mine = tryOf(j), again = (e) => { tried.delete(mine); throw e; };        // (no answer at all: it is tried again later)
        tried.add(mine);
        const at = `name=${encodeURIComponent(j.program)}`, q = await ctx.get(`/api/jobs/program?${at}`).catch(again), p = q.ok ? await ctx.get(`/api/catalog/preview?${at}`).catch(again) : null;
        if (p && p.ok && p.result) await act({ action: 'facts', id: j.id, of: q.of, facts: factsOf(p, q, ctx.machine()) });
      }
    } finally { working = false; }
  }
  const add = (name) => act({ action: 'add', name }, true);

  // ---- the line over the card
  function renderLine() {
    const p = ctx.program(), file = p && p.title ? p.file || p.title : '';
    line.hidden = !has();
    if (line.hidden) { drawnLine = ''; line.replaceChildren(); return; }
    const { open: here, next, all } = whereAt(day, file), idle = ctx.idle(), rows = [], s = ctx.state() || {}, may = ctx.may();
    const going = here && here.state === 'to do' ? here : null, then = going ? null : next, inside = s.tool || 0;
    const key = JSON.stringify([day, file, idle, may, inside, day.jobs.map(others), left(), !!(p && p.result), clock.instead(day, file)]);
    if (key === drawnLine) return;
    drawnLine = key;
    const head = el('div', 'day-now'), what = el('p');
    if (going) {
      const left = going.goes - (going.running ? 1 : 0);
      what.append(el('b', '', going.name), `: ${doneWords(going)} done${going.running || !left || !going.done ? '' : going.each > 1 ? '. Clamp the next ones' : '. Clamp the next one'}`);
    } else if (then) what.append('Next: ', el('b', '', then.name), then.minutes === null ? '' : `, ${longTime(then.minutes)}${then.goes > 1 ? ` each, ${doneWords(then)} done` : ''}`);
    else what.append(el('b', '', all.done >= all.many ? 'Today\u2019s jobs are all done' : 'Nothing on the list can be cut now'));
    head.append(what);
    if (then && may) {
      const b = button('Load it', () => ctx.open(then.program), idle ? 'Opens this program. Nothing starts by itself' : 'When the machine has stopped', 'solid');
      b.disabled = !idle;
      head.append(b);
    }
    rows.push(head);
    if (going || then) rows.push(...[...warnWords(day, going || then), ...(going ? [] : others(then))].map((t) => el('p', 'verdict bad', t)));
    const say = going ? (next ? `Next: ${next.name}. ${up([setupWords(next), toolWords(next, day.places)].filter(Boolean).join(', '))}` : 'It is the last one on the list') : then ? up([setupWords(then), toolWords(day.places || !inside ? then : { ...then, stay: [], put: [...then.stay, ...then.put] }, day.places, inside)].filter(Boolean).join(', ')) : '';
    if (say) rows.push(el('p', 'dim', say));
    const need = going && going.running && clock.plan(day) ? clock.next(day) : '', plate = here ? null : clock.instead(day, file);
    if (need) rows.push(el('p', 'dim', need));
    const foot = el('div', 'day-foot');
    foot.append(el('span', 'dim', [`Today: ${all.done} of ${all.many} done`, left()].filter(Boolean).join('. ')), button('The list', ctx.show, 'Today\u2019s jobs in their order', 'quiet'));
    if (plate) foot.append(button(plate.text, plate.act, 'It cuts these parts out of one plate', 'quiet'));
    else if (!here && may && file && p.result && p.result.segments.length) foot.append(button(`Add ${file.replace(/\.[^.]*$/, '')}`, () => add(file), 'Puts the open program on today\u2019s list', 'quiet'));
    if (!going && !then && may) foot.append(button('Empty the list', () => act({ action: 'clear', what: 'all' }, true), '', 'quiet'));
    rows.push(foot);
    line.replaceChildren(...rows);
  }

  // ---- the list
  const typing = () => { const a = doc.activeElement; return !!a && /^input$/i.test(a.tagName) && list.contains(a); };
  function field(label, type, value, keep) {
    const l = el('label', 'two'), q = el('input');
    q.setAttribute('type', type);
    Object.assign(q, { value, autocomplete: 'off' });
    if (type === 'text') q.inputMode = 'numeric';
    q.dataset.was = value;
    q.setAttribute('aria-label', label);
    q.onfocus = () => { if (type === 'text') q.select(); };
    q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); q.blur(); } };
    // (only what somebody has changed here is sent: another page may have changed it meanwhile)
    q.onchange = () => { if (q.value !== q.dataset.was && keep(q.value) !== false) q.dataset.was = q.value; else q.value = q.dataset.was; };
    q.onblur = () => { if (waits) setTimeout(render, 0); };
    l.append(el('span', 'lbl', label), q);
    return l;
  }
  function more(j, at, count) {
    const box = el('div', 'day-more'), f = j.facts, facts = [];
    if (ctx.may() && j.state !== 'gone') {
      box.append(field('How many are wanted', 'text', String(j.many), (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) { ctx.say('How many are wanted: a whole number from 1 on'); return false; } act({ action: 'many', id: j.id, many: n }); return true; }));
      const d = el('div', 'two'), bar = el('span', 'day-done');
      const less = button('\u2212', () => act({ action: 'done', id: j.id, by: -1 }), 'One was no good, or was counted too many'), plus = button('+', () => act({ action: 'done', id: j.id, by: 1 }), 'One more is done');
      less.disabled = !j.done;
      less.setAttribute('aria-label', 'One less done');
      plus.setAttribute('aria-label', 'One more done');
      bar.append(less, el('b', '', String(j.done)), plus);
      d.append(el('span', 'lbl', 'Done'), bar);
      box.append(d);
      if (j.state === 'to do') box.append(field('Wanted by', 'time', j.by ? clockAt(j.by * 1000) : '', (v) => { act({ action: 'by', id: j.id, at: timeToday(v, j.by ? Math.max(j.by * 1000, now()) : now()) }); return true; }));
      if (j.state === 'to do' && j.by) box.append(field('On', 'date', dateOf(j.by), (v) => { const at = onDay(j.by, v); if (at) act({ action: 'by', id: j.id, at }); return !!at; }));
    }
    if (f) {
      const size = sizeWords(f);
      facts.push(size ? `${j.side_of ? `The piece from ${j.side_of}` : `${j.plate ? 'Plate' : 'Block'} ${size}${f.material ? `, ${f.material}` : ''}`}${f.held ? `, ${f.held}` : ''}` : '', f.zero && `Zero: ${f.zero}`, f.tools.length && `Tools: ${f.tools.map(([t]) => `T${t} ${ctx.toolName(t)}`.trim()).join(', ')}`);
    } else if (j.state !== 'gone') facts.push(tried.has(tryOf(j)) && !working ? 'What it needs could not be worked out' : 'What it needs is not known yet');
    box.append(...facts.filter(Boolean).map((t) => el('p', 'dim', t)));
    if (ctx.may()) {
      const bar = el('div', 'extras');
      if (j.state === 'to do') {
        const l = button('Load it', () => ctx.open(j.program), 'Opens this program. Nothing starts by itself'), first = button(j.first ? 'Not first any more' : 'This one first', () => act({ action: 'first', id: j.id, on: !j.first })), upper = button('Up', () => act({ action: 'move', id: j.id, before: ids()[at - 1] })), lower = button('Down', () => act({ action: 'move', id: j.id, before: ids()[at + 2] ?? null }));
        l.disabled = !ctx.idle();
        upper.disabled = !at;
        lower.disabled = at >= count - 1;
        bar.append(l, first, upper, lower);
      }
      bar.append(button('Take it off', () => act({ action: 'drop', id: j.id }, true), 'Off this list. The program stays', 'quiet'));
      box.append(bar);
    }
    return box;
  }
  const ids = () => day.jobs.filter((j) => j.state === 'to do').map((j) => j.id);
  /** what a row says under its name */
  function underWords(j, i) {
    if (j.state === 'gone') return '';
    if (j.state === 'done') return 'Done';
    const behind = clock.late(day, j), at = clock.when(day, j), late = behind >= 1 ? `, ${longTime(behind)} late` : '', before = day.jobs.findIndex((q) => stemOf(q.program) === j.side_of.toLowerCase() && q.state === 'to do');
    return [j.running ? `Running now${at ? `, ${at}` : ''}` : at, j.running ? '' : up([setupWords(j), toolWords(j, day.places)].filter(Boolean).join(', ')), j.minutes === null ? '' : `${longTime(j.minutes)}${j.goes > 1 ? ' each' : ''}${j.each > 1 ? `, ${j.each} at a time` : ''}`, j.by ? `Wanted ${byWords(j.by, now())}${late}` : j.first ? 'You want this one first' : '',
      j.side_of ? `Second side of ${j.side_of}${before > i ? ', which comes after it here' : ''}` : ''].filter(Boolean).join('. ');
  }
  function rowOf(j, i, count) {
    const r = el('div', `day-row ${j.state === 'to do' ? '' : 'over'}${open === j.id ? ' open' : ''}`), head = el('div', 'day-head'), b = button('', () => { open = open === j.id ? 0 : j.id; drawnList = ''; render(); }, '', 'day-what');
    r.dataset.id = j.id;
    if (j.state === 'to do' && count > 1 && ctx.may()) {
      const g = el('span', 'day-grip no-drag-scroll', '\u2261');
      g.title = 'Drag it to another place';
      g.setAttribute('aria-hidden', 'true');
      drag(g, r, j);
      head.append(g);
    }
    b.setAttribute('aria-expanded', String(open === j.id));
    b.append(el('b', '', j.name), el('em', '', underWords(j, i)));
    head.append(b, el('span', 'day-count', doneWords(j)));
    r.append(head);
    if (j.note) {
      const p = el('p', 'verdict bad', `${j.note}. `);
      if (ctx.may()) p.append(j.state === 'gone' ? button('Take it off', () => act({ action: 'drop', id: j.id }, true)) : /^(It was made for|What is open)/.test(j.note) ? button('Load it', () => ctx.open(j.program)) : button('All right', () => act({ action: 'seen', id: j.id }), 'Cut it as it is now'));
      r.append(p);
    }
    if (j.state === 'to do') r.append(...others(j).map((t) => el('p', 'verdict bad', t)));
    if (open === j.id) r.append(more(j, i, count));
    return r;
  }
  /** the grip g moves row r among the others; it is let go where it is to be. (The others go round it: a row that is taken out of the page, if only for a moment, is out of the hand) */
  function drag(g, r, j) {
    const row = (q) => (q && q.classList.contains('day-row') && !q.classList.contains('over') ? q : null), half = (q) => { const b = q.getBoundingClientRect(); return b.top + b.height / 2; };
    const end = (keep) => {
      if (!dragging) return;
      dragging = null;
      r.classList.remove('drag');
      g.onpointermove = null;
      const after = row(r.nextElementSibling), was = ids(), before = after ? Number(after.dataset.id) : null;
      drawnList = '';
      if (keep && (was[was.indexOf(j.id) + 1] ?? null) !== before) act({ action: 'move', id: j.id, before }); else render();
    };
    g.onpointerdown = (e) => {
      e.preventDefault();
      dragging = j.id;
      r.classList.add('drag');
      g.setPointerCapture(e.pointerId);
      g.onpointermove = (m) => {
        for (let q; (q = row(r.previousElementSibling)) && m.clientY < half(q);) r.after(q);
        for (let q; (q = row(r.nextElementSibling)) && m.clientY > half(q);) r.before(q);
      };
    };
    g.onpointerup = () => end(true);
    g.onpointercancel = () => end(false);
  }
  function renderList() {
    if (!list.offsetParent) return;
    if (dragging || typing()) { waits = true; return; }
    waits = false;
    const key = JSON.stringify([day, open, day && day.jobs.map(others), ctx.may(), ctx.idle(), day && left(), day && clock.key(day)]);
    if (key === drawnList) return;
    drawnList = key;
    if (!has()) { const now = ctx.may() && ctx.program(), go = now && now.title ? button(`Put ${String(now.file || now.title).replace(/\.[^.]*$/, '')} on it`, () => add(now.file || now.title), 'The program that is open') : null; list.replaceChildren(el('p', 'dim', 'Nothing is on the list yet. Pick a program in the list of programs and press \u201cFor today\u201d: how many you want of it, and in which order they are cut, is said here.'), ...(go ? [go] : [])); return; }
    const live = day.jobs.filter((j) => j.state === 'to do'), gone = day.jobs.filter((j) => j.state === 'gone'), done = day.jobs.filter((j) => j.state === 'done'), { all } = whereAt(day, ''), rows = [], order = orderWords(day);
    rows.push(el('p', '', [`${all.done} of ${all.many} done`, left()].filter(Boolean).join('. ')));
    if (order.text) {
      const p = el('p', 'dim', order.text);
      if (order.take && ctx.may()) p.append(' ', button('Take the quickest', () => act({ action: 'quickest' }), 'The order goes back to the one that takes the least time'));
      rows.push(p);
    }
    rows.push(...clock.above(day), ...live.map((j, i) => rowOf(j, i, live.length)), ...gone.map((j) => rowOf(j, 0, 1)));
    if (done.length) rows.push(el('h3', '', 'Done'), ...done.map((j) => rowOf(j, 0, 1)));
    rows.push(...clock.below(day));
    if (ctx.may()) {
      const bar = el('div', 'extras');
      if (done.length && live.length) bar.append(button('Clear the finished ones', () => act({ action: 'clear', what: 'done' }, true), '', 'quiet'));
      bar.append(button('Empty the list', async () => { if (!live.length || await ctx.ask(`Take all ${day.jobs.length} jobs off the list? The programs stay.`, 'Empty the list')) act({ action: 'clear', what: 'all' }, true); }, '', 'quiet'));
      rows.push(bar);
    }
    if (day.assumed.length && live.length) rows.push(el('p', 'dim small', `Counted with ${[`${+day.setup.toFixed(1)} minutes for a set-up`, `${+day.next.toFixed(1)} to clamp the next block`, `${+day.change.toFixed(1)} for a tool change`].join(', ')}. The first two are a guess until you say them under Price.`));
    list.replaceChildren(...rows);
  }
  /** anew: also when nothing on the list has changed (the tools' names may have) */
  function render(anew = false) { if (anew === true) drawnList = ''; renderLine(); renderList(); }

  function sheet() {
    if (!has()) return;
    const said = left(), o = { ...clock.sheet(day), date: new Date(now()).toLocaleDateString(), mm: ctx.mm(), name: ctx.toolName, others, left: said.charAt(0).toLowerCase() + said.slice(1) };
    ctx.sheet({ title: 'Get these ready', file: 'get_these_ready.html', html: (inside) => dayHtml(day, o, inside) });
  }
  return {
    load, render, renderLine, add, sheet,
    /** the tools have come, or are others now */
    tools() { render(true); work().catch(() => {}); },
    get day() { return day; },
    get any() { return has(); },
    /** the job of this program, or null */
    of: (name) => (day ? day.jobs.find((j) => stemOf(j.program) === stemOf(name)) || null : null),
    /** the machine's state has come. (What was asked for last is remembered here: the end of a run and its row in the log can come in one and the same state) */
    onState(s) {
      const tool = ctx.idle() || !known ? s.tool : known.tool;            // (one that was put in between two programs may change the order)
      if (!known || tool !== known.tool || s.runs_version !== known.runs || (s.jobs_version !== known.jobs && !(day && s.jobs_version === day.version))) load();
      known = { runs: s.runs_version, jobs: s.jobs_version, tool };
      const key = `${s.tool} ${ctx.idle()} ${ctx.may()}`;
      if (key === seen) return;
      seen = key;
      if (has()) { render(); work().catch(() => {}); }
    },
  };
}
