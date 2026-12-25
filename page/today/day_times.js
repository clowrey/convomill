// day_times.js - when today's jobs are done, and when somebody is needed for them: the list as jobs.py gives it, laid out on the clock with the breaks and the end
// of work (jobs_hours.py keeps those). It always begins at this moment with what is left, so a job that took longer moves all that comes after it. Pure
// functions: no page (test_day_times.mjs). Times are ms since 1970, lengths are minutes. The words for it: next_day.js.

const MIN = 60000, DAY = 1440;
export const FREE = 15;             // minutes the machine cuts by itself from which on somebody can do something else
const FAR = 8, MOST = 40000;        // days and steps that are looked at: a list for weeks needs no clock

// ------------------------------------------------------------------ the shop's clock
/** when somebody is there: {there(t): the first moment from t on, spend(t, minutes): [[from, to]] of work from t on, off(from, to): [{from, to, kind: 'break' | 'home'}] in between,
 *  ends: when work ends today and next: when it begins again, or null both} */
export function clockOf(hours, now) {
  const h = hours || {}, day = !(h.from === null || h.from === undefined), a = day ? h.from : 0, b = day ? h.to + (h.to <= h.from ? DAY : 0) : DAY, d0 = new Date(now), today = [d0.getFullYear(), d0.getMonth(), d0.getDate()];
  // (by the calendar, so that a day on which the clocks change is as long as it is)
  const at = (d, m) => new Date(today[0], today[1], today[2] + d, 0, m).getTime();
  const works = (d) => { const w = new Date(today[0], today[1], today[2] + d).getDay(); return d === 0 || !day || h.weekend || (w > 0 && w < 6); };
  const list = [], off = [];         // the stretches of work, the breaks
  let seen = -1;
  const more = () => {
    const d = seen;
    seen += 1;
    if (!works(d)) return;
    let from = a;
    for (const [p, q] of [...(h.breaks || []), ...(h.breaks || []).map((x) => x.map((v) => v + DAY))].sort((x, y) => x[0] - y[0])) {
      if (q <= from || p >= b) continue;
      if (p > from) list.push([at(d, from), at(d, p)]);
      off.push([at(d, Math.max(p, from)), at(d, Math.min(q, b))]);
      from = q;
    }
    if (from < b) list.push([at(d, from), at(d, b)]);
  };
  const upTo = (i) => { while (list.length <= i && seen < 400) more(); return list[i]; };
  let k = 0;
  const find = (t) => { while (k && list[k - 1] && list[k - 1][1] > t) k -= 1; while (upTo(k) && list[k][1] <= t) k += 1; return list[k]; };
  const there = (t) => { const w = find(t); return w ? Math.max(t, w[0]) : t; };
  function spend(t, minutes) {
    const out = [];
    let left = Math.round(minutes * MIN), from = there(t);
    if (!left) return [[from, from]];
    while (left > 0) {
      const w = find(from);
      if (!w) { out.push([from, from + left]); break; }
      from = Math.max(from, w[0]);
      const to = Math.min(w[1], from + left);
      left -= to - from;
      const last = out[out.length - 1];
      if (last && last[1] === from) last[1] = to; else out.push([from, to]);
      from = to;
    }
    return out;
  }
  // the day that this moment belongs to: a shift from yesterday that still goes on, else today's
  let [ends, next] = [null, null];
  if (day) {
    const d = b > DAY && now < at(-1, b) && works(-1) ? -1 : 0;
    ends = at(d, b);
    let n = d + 1;
    while (!works(n)) n += 1;
    next = at(n, a);
  }
  return { there, spend, ends, next,
    off(from, to) {
      there(to);
      const out = off.filter(([p, q]) => q > from && p < to).map(([p, q]) => ({ from: p, to: q, kind: 'break' }));
      if (day && ends < to && next > from) out.push({ from: ends, to: next, kind: 'home' });
      return out.sort((x, y) => x.from - y.from);
    } };
}

// ------------------------------------------------------------------ one job
/** one go of a job, from the start of its program to the end: [{cut: minutes} or {what: 'change' | 'turn' | 'stop', tool}]. byHand: somebody changes the tools; change: minutes the changer takes for it */
export function courseOf(j, byHand, change = 0) {
  const f = j.facts, plain = [...new Set(((f && f.tools) || []).map(([t]) => t))], cuts = f && f.cuts && f.cuts.length ? f.cuts : plain.map((t) => [t, 1]), all = cuts.reduce((n, [, m]) => n + m, 0), took = j.minutes || 0, k = all > 0 ? took / all : 0;
  // (minutes of each tool that nobody has worked out: as if they were all alike)
  const stops = ((f && f.cuts && f.cuts.length && f.stops) || []).map(([m, what]) => [m * k, what]).sort((a, b) => a[0] - b[0]), out = [];
  const cut = (m) => { const last = out[out.length - 1]; if (!(m > 0)) return; if (last && last.cut) last.cut += m; else out.push({ cut: m }); };
  if (!cuts.length || !(all > 0)) { cut(took); return out; }
  let at = 0;
  cuts.forEach(([tool, m], i) => {
    if (i && tool !== cuts[i - 1][0]) { if (byHand) out.push({ what: 'change', tool }); else cut(change); }
    const end = at + m * k, last = i === cuts.length - 1;
    while (stops.length && (stops[0][0] < end - 1e-6 || last)) { const [when, what] = stops.shift(); cut(Math.min(end, when) - at); at = Math.max(at, Math.min(end, when)); out.push({ what }); }
    cut(end - at);
    at = end;
  });
  return out;
}

/** what is left of a go after so many minutes of cutting */
function after(course, gone) {
  let left = gone;
  const out = [];
  for (const s of course) {
    if (left > 1e-6) { if (s.cut) { const m = Math.min(left, s.cut); left -= m; if (s.cut - m > 1e-6) out.push({ cut: s.cut - m }); } continue; }
    out.push(s);
  }
  return out;
}

// ------------------------------------------------------------------ the day
/**
 * day: /api/jobs; now: this moment
 * -> {jobs: Map(id -> {begins, ends, late: minutes, or 0, goes: how often it runs, today: how often of these before work begins again on the next day}), busy: [{id, what: 'setup' | 'zero' | 'clamp' | 'over' (the piece is turned) | 'tool' |
 *     'change' | 'load' | 'turn' | 'stop', tool, n, from, to}]: when somebody is needed, cuts: [{id, from, to}]: when it cuts, done: when all is done, null: later than in a week, work: minutes of all that,
 *     later: [{id, name, left, of}] parts that are not made today, ends, next, off: [{from, to, kind}]: breaks and nights until it is done}
 */
export function dayTimes(day, now, hours = day.hours) {
  const clock = clockOf(hours, now), alone = !!(hours || {}).alone, byHand = !day.places, jobs = new Map(), busy = [], cuts = [], list = day.jobs.filter((j) => j.state === 'to do'), far = now + FAR * DAY * MIN;
  let t = now, work = 0, steps = 0, over = false;
  const person = (id, what, minutes, more = {}) => {
    const some = clock.spend(t, Math.max(0, minutes || 0));
    busy.push({ id, what, ...more, from: some[0][0], to: some[some.length - 1][1] });
    t = busy[busy.length - 1].to;
    work += Math.max(0, minutes || 0);
  };
  /** live: it runs just now, whoever is there */
  const machine = (id, minutes, live) => {
    const some = alone || live ? [[t, t + Math.round(minutes * MIN)]] : clock.spend(t, minutes);
    for (const [from, to] of some) { const last = cuts[cuts.length - 1]; if (last && last.id === id && last.to === from) last.to = to; else cuts.push({ id, from, to }); }
    t = some[some.length - 1][1];
    work += minutes;
  };
  for (const j of list) {
    const { id } = j, turned = !!j.side_of, course = courseOf(j, byHand, day.change), used = course.length ? ((j.facts || {}).cuts || []).map(([q]) => q) : [], first = used[0] || (((j.facts || {}).tools || [])[0] || [])[0] || 0, last = used[used.length - 1] || first, row = { begins: null, ends: null, late: 0, goes: j.goes, today: 0 };
    jobs.set(id, row);
    if (over) continue;
    if (j.running) row.begins = now;
    else {
      const at = busy.length;
      if (j.setup === 'same') person(id, turned ? 'over' : 'clamp', day.next); else person(id, turned ? 'over' : j.setup === 'part' ? 'zero' : 'setup', j.setup === 'part' ? day.setup / 2 : day.setup);
      if ((j.put || []).length) person(id, byHand ? 'tool' : 'load', byHand ? day.change : j.put.length * (day.load || 0), byHand ? { tool: j.put[0] } : { n: j.put.length });
      row.begins = busy[at].from;
    }
    for (let g = 0; g < j.goes; g++) {
      if (g) {
        person(id, turned ? 'over' : 'clamp', day.next);
        if (byHand && first !== last) person(id, 'change', day.change, { tool: first });
      }
      const live = j.running && !g;
      if (!byHand && !live && used.some((n) => n !== first) && (!g || first !== last)) machine(id, day.change, false);          // (the changer fetches the first one)
      let run = live;
      for (const s of live ? after(course, day.gone || 0) : course) { if (s.cut) machine(id, s.cut, run); else { person(id, s.what, s.what === 'change' ? day.change : day.next, s.tool ? { tool: s.tool } : {}); run = false; } }
      if (clock.next === null || t <= clock.next) row.today += 1;
      steps += course.length + 2;
      if (t > far || steps > MOST) { over = true; break; }
    }
    row.ends = over ? null : t;
    if (j.by && row.ends > j.by * 1000) row.late = (row.ends - j.by * 1000) / MIN;
  }
  const later = clock.next === null ? [] : list.map((j) => { const r = jobs.get(j.id), made = Math.min(j.many, j.done + r.today * j.each); return { id: j.id, name: j.name, left: j.many - made, of: j.many }; }).filter((q) => q.left > 0);
  return { jobs, busy, cuts, work, done: over ? null : t, later, ends: clock.ends, next: clock.next, off: clock.off(now, over ? far : t) };
}

/**
 * The day in a few rows, until work ends today: [{kind: 'there': somebody is needed most of the time, 'free': the machine cuts by itself, 'break', 'home': the end of work, from, to,
 *  jobs: [{id, does: [busy as above]}] of 'there', id: the job that is cut, of 'free', cuts: {id, to}: what goes on cutting meanwhile, or null, of 'break' and 'home'}]
 */
export function dayRows(plan, free = FREE) {
  const until = plan.next === null ? Infinity : plan.next, off = plan.off.filter((o) => o.from < until), cuts = plan.cuts.filter((c) => c.from < until), rows = [];
  // (what is begun before a break and ended after it stands on both sides of it)
  const without = (from, to, holes) => holes.reduce((all, o) => all.flatMap(([p, q]) => (o.to <= p || o.from >= q ? [[p, q]] : [[p, Math.max(p, o.from)], [Math.min(q, o.to), q]].filter(([x, y]) => y > x))), [[from, to]]);
  const busy = plan.busy.flatMap((q) => without(q.from, q.to, off).map(([from, to]) => ({ ...q, from, to }))).filter((q) => q.from < until);
  const blocks = [];
  let now = null;
  for (const q of busy) {
    const parted = now && (q.from - now.to >= free * MIN || off.some((o) => o.from >= now.to && o.to <= q.from));
    if (!now || parted) blocks.push(now = { kind: 'there', from: q.from, to: q.to, jobs: [] });
    now.to = Math.max(now.to, q.to);
    const last = now.jobs[now.jobs.length - 1];
    if (last && last.id === q.id) last.does.push(q); else now.jobs.push({ id: q.id, does: [q] });
  }
  rows.push(...blocks);
  // what is cut outside of these, without the breaks
  for (const c of cuts) {
    for (const [from, to] of without(c.from, c.to, [...blocks, ...off])) {
      const before = blocks.find((b) => b.to === from);
      if (to - from < free * MIN && before) before.to = to; else if (to - from >= MIN) rows.push({ kind: 'free', id: c.id, from, to });
    }
  }
  for (const o of off) {
    const c = cuts.filter((q) => q.from < o.to && q.to > o.from).pop();
    rows.push({ ...o, cuts: c ? { id: c.id, to: Math.min(c.to, o.to) } : null });
  }
  // (one stretch of the same job after another is one)
  const order = { there: 0, free: 1, break: 2, home: 3 };
  return rows.sort((a, b) => a.from - b.from || order[a.kind] - order[b.kind]).reduce((out, r) => { const last = out[out.length - 1]; if (last && r.kind === 'free' && last.kind === 'free' && last.id === r.id && last.to === r.from) last.to = r.to; else out.push(r); return out; }, []);
}

/** what it would bring if the machine might cut while nobody is there: {done: when all is done then, names: what is cut meanwhile, today}, or null when that is no quarter of an hour */
export function aloneWords(day, now, plan) {
  const h = day.hours;
  if (!h || h.alone || plan.done === null || !plan.off.length) return null;
  const q = dayTimes(day, now, { ...h, alone: true }), less = plan.done - q.done, until = plan.next === null ? Infinity : plan.next;
  const ids = new Set(q.cuts.filter((c) => c.from < until && q.off.some((o) => c.from < o.to && c.to > o.from)).map((c) => c.id));
  return less >= FREE * MIN && ids.size ? { done: q.done, less: less / MIN, names: day.jobs.filter((j) => ids.has(j.id)).map((j) => j.name) } : null;
}
