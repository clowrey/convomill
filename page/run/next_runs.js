// next_runs.js - what the machine did before (run_log.py keeps it), and what is better for it the next time: "Cut 3 times" on the
// card, a run that was stopped taken up at its tool, a feed that somebody turned up or down for good, how long things really take
// here. First pure functions, then the box under the card and the list of all runs. Nothing changes a speed without a click.
import { longTime } from '../../planner/read-program/next_steps.js';
import { KIND_WORDS } from '../../planner/speeds-and-feeds/machine_time.js';
import { wordOf } from '../../planner/speeds-and-feeds/part_materials.js';

const AWAY = 8;                     // percent off 100: an override that means something
const FEW = 3;                      // runs before planned minutes are corrected by them
const LAST = 10;                    // and no more than these
const CHANGES = 5;                  // tool changes before their time is worth a word
const stemOf = (name) => String(name || '').replace(/\.[^.]*$/, '').toLowerCase();
const median = (list) => { const s = [...list].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; };
const ended = (r) => r.ended === 'finished';

// ------------------------------------------------------------------ in words
/** 'today', 'yesterday', 'on Tuesday', 'on March 12', with the year when it is another one. seconds: since 1970, as the log has it */
export function dayWords(seconds, now = Date.now()) {
  const d = new Date(seconds * 1000), n = new Date(now), day = (q) => Date.UTC(q.getFullYear(), q.getMonth(), q.getDate()) / 864e5, ago = day(n) - day(d);
  if (ago === 0) return 'today';
  if (ago === 1) return 'yesterday';
  if (ago > 1 && ago < 7) return `on ${d.toLocaleDateString('en-US', { weekday: 'long' })}`;
  return `on ${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(d.getFullYear() === n.getFullYear() ? {} : { year: 'numeric' }) })}`;
}
const two = (n) => String(n).padStart(2, '0');
/** '2026-12-23 14:05', in the time of whoever looks */
export function stamp(seconds) { const d = new Date(seconds * 1000); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; }
const where = (r) => [r.tool ? `T${r.tool}` : '', r.line ? `line ${r.line}` : ''].filter(Boolean).join(', ');
/** how it ended, short: for a table */
export function endWords(r) {
  if (ended(r)) return 'Finished';
  const at = where(r);
  return { stopped: 'Stopped', estop: 'E-stop', off: 'Power off', lost: 'Not known' }[r.ended] + (at ? ` at ${at}` : '');
}
/** Minutes one whole piece took that was finished in run i: with the runs before it that were stopped and that it went on from; null: not all of them are there */
function whole(runs, i) {
  let sum = runs[i].cut;
  for (let j = i; runs[j].from; sum += runs[j].cut) { j += 1; if (j >= runs.length || ended(runs[j]) || runs[j].mark !== runs[i].mark) return null; }
  return sum;
}
/** what is said of a program's runs (its own ones, the newest first): {stopped: of the last one when it did not end well, or '', cut: 'Cut 3 times, last on Tuesday, 41 minutes'}; null: none */
export function saidOf(runs, now = Date.now()) {
  if (!runs.length) return null;
  const [last] = runs, done = runs.filter(ended), at = where(last), day = dayWords(last.end, now);
  const stopped = ended(last) ? '' : last.ended === 'lost' ? `The console went off during the last run${at ? `, at ${at}` : ''}, ${day}. How it ended is not known`
    : `${{ stopped: 'Stopped', estop: 'E-stop', off: 'The power went off' }[last.ended]}${at ? ` at ${at}` : ''}, ${day}`;
  const took = done.length ? `${dayWords(done[0].end, now)}, ${longTime(runs.map((r, i) => (ended(r) ? whole(runs, i) : null)).find((m) => m !== null) ?? done[0].cut)}` : '';
  return { stopped, cut: done.length > 1 ? `Cut ${done.length} times, last ${took}` : done.length ? `Cut once, ${took}` : `Not finished yet, ${runs.length} ${runs.length > 1 ? 'runs' : 'run'}` };
}

// ------------------------------------------------------------------ a run that was stopped
/** the tool change to begin with again after a run that was stopped in the middle: {tool, line}, or null. mark: of the program as it
 *  is now; stops: the changes it can be begun at (lengths.stops of the service); moved: the line where the clamps are moved, 0: they are not. A run that ended
 *  there goes on with the first tool after it: they are at the second places by then, or on their way */
export function takeUp(run, mark, stops, moves = 0) {
  if (!run || ended(run) || !mark || run.mark !== mark) return null;       // changed since: its lines are other ones
  const last = [...(stops || [])].reverse().find((s) => s.line <= run.ngc) || null;
  // (several lines: where the part is turned, too)
  const moved = [].concat(moves || []).filter((m) => m && run.ngc >= m).sort((a, b) => a - b).pop() || 0;
  return moved && (!last || last.line < moved) ? (stops || []).find((s) => s.line > moved) || last : last;
}

// ------------------------------------------------------------------ feeds and speeds that were turned up or down
/** what an override was for most of a tool's cutting time, when that is not about 100: percent, else 0. [average, the last it settled on, share of the time away from 100] */
export function awayBy([average, last, share] = [100, 100, 0]) {
  if (!(share > 0.5)) return 0;
  const side = average >= 100 ? 1 : -1;
  return (last - 100) * side >= AWAY ? last : (average - 100) * side >= AWAY ? average : 0;
}
const nice = (v) => (v < 10 ? +v.toFixed(2) : +v.toFixed(1));
/**
 * What the last run has shown of each tool, the longest first. run: it ended well, with the program as it is now; cutsOf(tool) -> its cuts
 * [{key, kind, group, rpm, feed: inches a minute, minutes}]; material: 'aluminum'
 * -> [{tool, feed, speed: percent, 0: as planned, ask: the question, whom: 'T7 in aluminum, clearing', cuts: [{key, rpm, feed}] for this
 *     program, always: [{tool, material, group, rpm, feed: so many times the planned ones, 0: as planned}] for new ones}]
 */
export function learned(run, cutsOf, material) {
  const times = (v, planned) => (v > 0 && Math.abs(v / planned - 1) > 0.01 ? +(v / planned).toFixed(3) : 0);
  if (!run || !ended(run)) return [];
  const out = [];
  for (const t of [...run.tools].sort((a, b) => b.cut - a.cut)) {
    if (t.said || !(t.cut >= 0.1)) continue;
    const cuts = cutsOf(t.t), taps = cuts.length > 0 && cuts.every((c) => c.kind === 'tap'), feed = taps ? 0 : awayBy(t.feed), speed = awayBy(t.speed);       // (a tap's feed is its thread)
    if (!cuts.length || !(feed || speed)) continue;
    const now = cuts.map((c) => ({ ...c, rpm: Math.round(c.rpm * (speed || 100) / 100), feed: c.kind === 'tap' ? 0 : nice(c.feed * (feed || 100) / 100) }));
    // one kind of work with several feeds: the one that takes longest speaks for it
    const groups = [...new Set(now.map((c) => c.group).filter(Boolean))].map((g) => now.filter((c) => c.group === g).reduce((a, b) => (b.minutes > a.minutes ? b : a)));
    const names = groups.map((c) => KIND_WORDS[c.group]).filter(Boolean);
    const ran = [feed ? `${feed} % of its feed` : '', speed ? `${speed} % of its speed` : ''].filter(Boolean).join(' and ');
    out.push({ tool: t.t, feed, speed, ask: `T${t.t} ran at ${ran}. Use that from now on in ${wordOf(material)}?`, whom: `T${t.t} in ${wordOf(material)}${names.length && names.length < 3 ? `, ${names.join(' and ')}` : ''}`,
      cuts: now.map(({ key, rpm, feed: f }) => ({ key, rpm, ...(f ? { feed: f } : {}) })), always: groups.filter((c) => c.plan).map((c) => ({ tool: t.t, material, group: c.group, rpm: times(c.rpm, c.plan[0]), feed: times(c.feed, c.plan[1]) })) });
  }
  return out;
}

// ------------------------------------------------------------------ how long things really take
/** a run's minutes against the planned ones. What was turned up and is planned like that by now counts at that feed */
function ratio(r) {
  const taken = (r.tools || []).filter((t) => t.said === 'program' || t.said === 'always').reduce((n, t) => n + t.cut * (t.feed[0] / 100 - 1), 0);
  return (r.cut + taken) / r.plan;
}
/** How many times as long as planned a program takes here, by the last runs: its own ones, when there are enough of them. 1: as planned, or not known yet */
export function realFactor(runs, mark = '') {
  const good = runs.filter((r) => ended(r) && r.plan > 0.2 && r.cut > 0), own = good.filter((r) => mark && r.mark === mark), some = (own.length >= FEW ? own : good).slice(0, LAST);
  if (some.length < FEW) return 1;
  const f = +Math.max(0.5, Math.min(3, median(some.map(ratio)))).toFixed(2);
  return Math.abs(f - 1) < 0.05 ? 1 : f;
}
export const factorWords = (f) => (f === 1 ? '' : f < 1 ? `Usually takes ${f} of that time here` : `Usually takes ${f} times as long here`);
/** the minutes planned from a G-code line on, 0: all; line: next_steps.js's timeline() of these segments */
export function plannedFrom(line, segments, from = 0) {
  const i = from ? segments.findIndex((s) => s.line >= from) : 0;
  return i < 0 ? 0 : line.total - line.at[i];
}
/** What tool changes really take, when that is something else than what is counted with: {minutes, count}, or null. said: minutes, as on the Tools page */
export function changeTime(runs, said) {
  const took = runs.flatMap((r) => [...(r.changes || [])].reverse()).filter(([tool, m]) => tool > 0 && m >= 0.02).map(([, m]) => m).slice(0, 30);
  if (took.length < CHANGES) return null;
  const m = Math.min(30, median(took)), minutes = m < 1 ? +m.toFixed(2) : +m.toFixed(1);
  return Math.abs(minutes - said) > 0.3 * said && Math.abs(minutes - said) >= 0.05 ? { minutes, count: took.length } : null;
}
/** a change that takes as long as was measured is one of the choices on the Tools page */
export function keepOption(select, minutes, el) {
  const all = [...select.querySelectorAll('option')], own = all.find((o) => o.dataset.own);
  if (all.some((o) => o !== own && Math.abs(o.value - minutes) < 0.051)) { if (own) own.remove(); return; }
  const o = own || el('option');
  Object.assign(o, { value: String(minutes), textContent: `As it was here, about ${aboutMinutes(minutes)}` });
  o.dataset.own = '1';
  if (!own) select.append(o);
}
const aboutMinutes = (m) => (m < 1 ? `${Math.max(1, Math.round(m * 60))} seconds` : `${m} minute${m === 1 ? '' : 's'}`);

// ------------------------------------------------------------------ the list as a file
/** all runs for a spreadsheet, a line each */
export function csvOf(runs) {
  // (a name that begins like a formula would be one)
  const cell = (v) => { const s = String(v ?? ''), t = typeof v === 'string' && /^[=+\-@\t]/.test(s) ? `'${s}` : s; return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const tool = (t) => `T${t.t} ${t.min} min${t.feed[0] !== 100 ? ` feed ${t.feed[0]}%` : ''}${t.speed[0] !== 100 ? ` spindle ${t.speed[0]}%` : ''}`;
  const rows = [['Program', 'Started', 'Ended', 'How it ended', 'Tool', 'Line', 'Minutes cutting', 'Minutes held', 'Of these for tools', 'Minutes planned', 'Tools', 'Minutes of each tool change', 'Machine']];
  for (const r of runs) rows.push([r.program, stamp(r.start), stamp(r.end), { finished: 'Finished', stopped: 'Stopped', estop: 'E-stop', off: 'Power off', lost: 'Not known' }[r.ended], ended(r) || !r.tool ? '' : `T${r.tool}`, ended(r) ? '' : r.line || '', r.cut, r.held, r.waited, r.plan ?? '', r.tools.map(tool).join('; '), (r.changes || []).map(([n, m]) => `T${n} ${m}`).join('; '), r.sim ? 'Simulator' : 'Mill']);
  return `${rows.map((q) => q.map(cell).join(',')).join('\r\n')}\r\n`;
}

// ------------------------------------------------------------------ on the page
/**
 * box: under the card of the loaded program. ctx: {el, get(url), post(url, body), program(), idle(): nothing is running, covered(): something else is on the card,
 *  stops(): changes it can begin at, begun(): the next start is at one already, begin(stop), cutsOf(tool), material(), use(cuts): the program made again with
 *  these speeds, always(q, words): one for good, false: not kept, line(): the time line, change(): minutes a tool change is said to take, takes(minutes): from now on, all(): shows the list of all runs, open(name): a program, changed(): the minutes are other ones now,
 *  broke(run): a row that asks whether the tool of a run that was stopped broke (next_tool_money.js), or null}
 */
export function createRuns(box, ctx) {
  const { el } = ctx;
  let runs = [], mill = [], now = { program: '', mark: '' }, no = 0, open = false, drawn = '', busy = false;       // mill: those of a machine like this one
  const own = () => { const p = ctx.program(); return p && p.title && stemOf(p.file || p.title) === stemOf(now.program) ? mill.filter((r) => stemOf(r.program) === stemOf(now.program)) : []; };
  /** the program that is loaded has arrived, or a run has ended */
  let newest = null;
  const load = () => (newest = loadNow(no += 1));
  async function loadNow(mine) {
    let got = null;
    try { got = await ctx.get('/api/runs'); } catch { /* a service without a log */ }
    if (mine !== no) return newest;           // (whoever waits for this one waits for the answer that counts)
    runs = got && Array.isArray(got.runs) ? got.runs : [];
    mill = runs.filter((r) => !!r.sim === !!got.sim);              // what a simulated machine did says nothing about a real one
    now = (got && got.now) || { program: '', mark: '' };
    render();
    ctx.changed();
    return null;
  }
  const factor = (mark = now.mark) => realFactor(mill, mark);
  function button(text, act, title = '', cls = '') { const b = el('button', cls, text); b.title = title; b.onclick = act; return b; }
  function table(list, named) {
    const t = el('table', 'runs'), row = (tag, ...cells) => { const r = el('tr'); r.append(...cells.map((c) => { if (typeof c !== 'string') { const d = el(tag); d.append(c); return d; } return el(tag, '', c); })); return r; };
    t.append(row('th', ...(named ? ['Program'] : []), 'When', 'Cutting', 'How it ended'));
    for (const r of list) {
      const name = String(r.program).replace(/\.[^.]*$/, ''), q = row('td', ...(named ? [button(name, () => ctx.open(r.program), 'Open this program', 'quiet')] : []), stamp(r.start), longTime(r.cut), endWords(r) + (r.measured ? `. ${r.measured}` : '') + (r.sim && named && mill.length < runs.length ? ', simulator' : ''));
      q.title = [r.held >= 0.1 ? `held ${longTime(r.held)}` : '', ...r.tools.map((o) => `T${o.t} ${longTime(o.min)}${o.feed[0] !== 100 ? `, feed ${o.feed[0]} %` : ''}${o.speed[0] !== 100 ? `, spindle ${o.speed[0]} %` : ''}`)].filter(Boolean).join('\n');
      t.append(q);
    }
    return t;
  }
  async function answer(run, one, as) {
    if (busy) return;
    busy = true;
    try {
      run.tools.find((t) => t.t === one.tool).said = as;             // it does not come back, whatever becomes of the rest
      render();
      await ctx.post('/api/runs', { action: 'said', id: run.id, tool: one.tool, as });
      if (as === 'always') for (const q of one.always) if (!await ctx.always(q, one.whom)) return;
      if (as !== 'no') await ctx.use(one.cuts);
    } finally { busy = false; }
  }
  function render() {
    const real = ctx.covered() ? [] : own(), said = saidOf(real), stop = ctx.idle() && !ctx.begun() ? takeUp(real[0], now.mark, ctx.stops(), ctx.moved ? ctx.moved() : 0) : null;
    const [one] = ctx.idle() && real.length && real[0].mark === now.mark ? learned(real[0], ctx.cutsOf, ctx.material()) : [];
    const broke = ctx.broke && ctx.idle() && real.length ? ctx.broke(real[0]) : null;
    const key = JSON.stringify([said, !!broke, real.length, real[0] && real[0].id, stop, one]);
    if (key === drawn) return;                   // (a button that is being pressed stays where it is)
    drawn = key;
    box.hidden = !said;
    if (!said) { box.replaceChildren(); return; }
    const rows = [];
    if (said.stopped) {
      const p = el('p', 'verdict next', said.stopped);
      if (stop) p.append(button(`Begin with T${stop.tool}`, () => ctx.begin(stop), 'For the piece that is still clamped as it was: it goes on where this tool began'));
      rows.push(p, ...(broke ? [broke] : []));
    }
    if (one) {
      const p = el('p', 'verdict next', one.ask), bar = el('div', 'extras');
      bar.append(button('Yes, for this program', () => answer(real[0], one, 'program'), 'The program is made again with these speeds'));
      if (one.always.length) bar.append(button(`Always for ${one.whom}`, () => answer(real[0], one, 'always'), 'This program is made again with these speeds, and new ones take them from now on'));
      bar.append(button('No', () => answer(real[0], one, 'no'), 'Everything stays as it is', 'quiet'));
      p.append(bar);
      rows.push(p);
    }
    const d = el('details', 'lie');
    d.open = open;
    d.ontoggle = () => { open = d.open; };
    d.append(el('summary', '', said.cut), table(real.slice(0, 12), false));
    const bar = el('div', 'extras');
    bar.append(button('All runs', () => ctx.all(), 'Everything this machine has cut', 'quiet'));
    d.append(bar);
    rows.push(d);
    box.replaceChildren(...rows);
  }
  /** what tool changes really take, with a button that counts with it from now on; null: nothing to say */
  function changeRow() {
    const t = changeTime(mill, ctx.change());
    if (!t) return null;
    const p = el('p', 'dim', `The last ${t.count} tool changes took about ${aboutMinutes(t.minutes)} each. `);
    p.append(button('Count with that', () => ctx.takes(t.minutes), 'New programs use as many tools as that is worth'));
    return p;
  }
  return {
    load, render, changeRow,
    get any() { return runs.length > 0; },
    /** the last run of the program that is loaded, on a machine like this one; null: none */
    get newest() { return own()[0] || null; },
    /** those of a machine like this one, the newest first; own: of the loaded program as it is now */
    get mill() { return mill; }, get own() { return own().filter((r) => r.mark === now.mark); },
    csv: () => csvOf(runs),
    /** all runs, the newest first, into another box */
    renderAll(into) {
      const said = [factorWords(factor()), changeRow()].filter(Boolean).map((x) => (typeof x === 'string' ? el('p', 'dim', x) : x));
      into.replaceChildren(...said, ...(runs.length ? [table(runs, true)] : [el('p', 'dim', 'Nothing was cut yet')]));
    },
    /** planned minutes as they really turn out here; mark: of a program that is not the open one */
    real: (minutes, mark) => minutes * factor(mark),
    words: () => factorWords(factor()),
    /** what is planned from this line on, to be kept with the run that starts now */
    plan: (from) => { const p = ctx.program(); return +plannedFrom(ctx.line(), (p && p.result && p.result.segments) || [], from).toFixed(3); },
  };
}
