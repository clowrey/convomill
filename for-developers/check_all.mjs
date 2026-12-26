// check_all.mjs - every maker at all of its sizes and every example, whole parts, through check_load.mjs, check_sides.mjs and check_ribs.mjs, several at a time: a short table, what is dangerous first.
//   ~/build123d-venv/bin/python for-developers/all_parts.py FOLDER      builds the parts (once: again only when their sources change)
//   node for-developers/check_all.mjs FOLDER [NAME or KIND ...]          JOBS=10: so many at a time; OUT=out.json: all that was found; KEEP=folder: their programs
//   MINUTES=11: no part is begun after that, and which ones that leaves out is said (gears and sprockets with very many teeth: one of them takes minutes). The next time those come first, so that two looks are
//   one at all of them; MINUTES=0: all at once, however long it takes.
//   HALF=1 and then HALF=2: all of them in two runs that take about as long as each other, under 15 minutes with 10 threads
//   AIR=10: so many of the cuts that spend the most minutes in the air, too (OUT has all of them: `air` of each part)
//   LIMIT=180: seconds that one part may take, 420 in a half, which begins with the longest ones. TIMES=file: where it keeps how long each took (FOLDER/times.json)
//   HEAVY=150, in a half 60: a part that took longer than that the last time is planned without the search for fewer tools, which is more than half of its time (few: false), and looked at with cells a third bigger; how many is said. HEAVY=0: none
// Each part is planned once, as the page does it (makeWhole(): all sides, a stop at each turn), and that one program goes through all three. What comes out, the worst first:
//   DANGER   a cutter breaks or the part is spoiled: metal in the way of a rapid move, a thin rib too, straight down into metal, cut into the part, more load than the cutter or the spindle stands, a tap without its hole
//   WRONG    no harm, but not the part: metal stays and nobody says so, a thread is missing or its hole is not its size, no program at all
//   SLOW     cuts in the air, cuts that find nothing
// It ends with 1 when anything is dangerous or wrong.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import { fork } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkPart, modules } from './check_load.mjs';
import { cellFor, cutAll, ofWhole, verdict } from './check_sides.mjs';
import { ribsWhole } from './check_ribs.mjs';

const HERE = fileURLToPath(import.meta.url), SLOW = ['air', 'nothing'], WRONG = ['narrow', 'wide', 'held'];

/** one part through all of it. coarse: with cells about a third bigger, for one that takes minutes -> {minutes, seconds, rows: [{how: 'DANGER' | 'WRONG' | 'SLOW', kind, bad, words}]} */
export function checkAll(m, { part, options }, tools, keep = null, coarse = false) {
  const t0 = performance.now(), took = [], lap = () => took.push(+((performance.now() - t0) / 1000 - took.reduce((n, v) => n + v, 0)).toFixed(1)), rows = [], add = (how, kind, bad, words) => rows.push({ how, kind, bad: +bad.toFixed(2), words });
  tools = tools.map((t) => ({ ...t, comment: t.comment || '', profile: m.parseToolCommentProfile(t.comment || '', t.diameter) }));
  const w = m.makeWhole(part, { ...options, tools, out: 'ngc', partial: true });
  lap();
  // (so many cells, and no more, or it takes hours: what looks too heavy for a thin cutter check_load.mjs looks at again with finer ones by itself)
  const vol = w.block ? w.block.min.reduce((n, v, i) => n * (w.block.max[i] - v), 1) : 1, cells = (n) => Math.cbrt(vol / n);
  const r = checkPart(m, part, { ...options, tools }, { made: w, cell: Math.max(0.004, Math.min(0.02, cells(coarse ? 5e6 : 1.2e7))) }), minutes = r.cuts.reduce((n, c) => n + c.minutes, 0);
  lap();
  if (keep) keep(w);
  if (r.error) { add('WRONG', 'none', 9, `no program: ${r.error}`); return { minutes, rows, took, seconds: (performance.now() - t0) / 1000 }; }
  for (const f of r.finds) add(SLOW.includes(f.kind) ? 'SLOW' : WRONG.includes(f.kind) ? 'WRONG' : 'DANGER', f.kind, f.bad, `H${f.holding} T${f.tool} ${f.title}, line ${f.line}: ${f.words}`);
  const { part: at, all } = ofWhole(part, w), s = cutAll(m, at, all, tools, { cell: Math.max(cellFor(part), cells(coarse ? 3.5e6 : 8e6)) }), v = verdict(part, all, s);
  lap();
  const place = (p) => (p ? p.join(' ') : '');
  if (s.gouge) add('DANGER', 'gouge', 1 + s.gouge / 100, `${s.gouge} cells of ${s.cell.toFixed(4)} cut out of the part, at ${place(s.gougeAt)}`);
  if (s.rapid > 1.5 * s.cell) add('DANGER', 'rapid', 1 + s.rapid / 0.05, `a rapid move ${s.rapid.toFixed(3)} deep into metal, ${place(s.rapidAt)}`);
  if (s.neck > 1.5 * s.cell) add('DANGER', 'neck', 1 + s.neck / 0.05, `a neck goes through ${s.neck.toFixed(3)} of metal, ${place(s.neckAt)}`);
  if (v.stays && !v.said) add('WRONG', 'left', 1 + s.left / 1000, `${v.stays} cells of ${s.cell.toFixed(4)} stay on, at ${place(s.leftAt)}, and nobody says so`);
  if (v.made !== v.threads) add('WRONG', 'threads', 2, `${v.made} of ${v.threads} threads`);
  if (!v.all) add('WRONG', 'side', 2, `not made: ${w.holdings.filter((h) => !h.ok).map((h) => `${h.side}: ${h.errors[0]}`).join('; ')}`);
  // (the squares are looked at at scattered places, so that a rib thinner than they are is seen all the same)
  for (const q of ribsWhole(m, part, w, tools, coarse ? 0.011 : 0.008)) if (q.worst > 1e-3) add('DANGER', 'rib', 1 + q.worst / 0.05, `H${q.holding} a rapid move ${q.worst.toFixed(3)} deep into a rib, ${q.cells} squares, at ${q.at.join(' ')}`);
  lap();
  return { minutes, rows, took, air: r.cuts.filter((c) => c.minutes > 0.05).map((c) => ({ title: c.title, tool: c.tool, holding: c.holding, minutes: +c.minutes.toFixed(3), air: +c.air.toFixed(3) })), straight: r.cuts.filter((c) => c.straight > 0.01).map((c) => ({ title: c.title, tool: c.tool, holding: c.holding, long: +c.straight.toFixed(3), at: c.straightAt })), seconds: (performance.now() - t0) / 1000 };          // (took: planned, check_load, check_sides, check_ribs)
}

if (process.argv[2] === '--one') {          // (one of several workers: a name comes in, what was found goes out)
  const [, , , folder] = process.argv, m = await modules(pathToFileURL(path.resolve(path.dirname(HERE), '..')).href), tools = JSON.parse(fs.readFileSync(path.join(folder, 'tools.json')).toString());
  process.on('message', ({ name, few }) => {
    let r;
    try { const job = JSON.parse(fs.readFileSync(path.join(folder, name, 'job.json')).toString())[0]; if (!few) job.options.few = false; r = checkAll(m, job, tools, process.env.KEEP ? ({ cutBy, ...w }) => fs.writeFileSync(path.join(process.env.KEEP, `${name}.json`), JSON.stringify(w)) : null, !few); } catch (e) { r = { minutes: 0, seconds: 0, rows: [{ how: 'WRONG', kind: 'failed', bad: 10, words: e.stack.split('\n').slice(0, 3).join(' | ') }] }; }
    process.send({ name, ...r, big: process.memoryUsage().rss > 1.6e9 });
  });
  process.send({ ready: true });
} else if (process.argv[1] && fs.realpathSync(process.argv[1]) === HERE) {
  v8.setFlagsFromString('--no-maglev-osr');
  const [, , folder, ...names] = process.argv, JOBS = Number(process.env.JOBS) || 4, HALF = Number(process.env.HALF) || 0, LIMIT = (Number(process.env.LIMIT) || (HALF ? 420 : 180)) * 1000, MINUTES = Number(process.env.MINUTES || (HALF ? 14 : 11)) || Infinity, HEAVY = Number(process.env.HEAVY || (HALF ? 60 : 150)) || Infinity, t0 = Date.now(), done = [], low = (pid) => { try { os.setPriority(pid, os.constants.priority.PRIORITY_LOW); } catch { /* it has ended */ } };
  low(0);
  if (process.env.KEEP) fs.mkdirSync(process.env.KEEP, { recursive: true });
  // those that there was no time for the last time, and then the quick ones first (as they were then, else by how big their file is): so most kinds and sizes are looked at whatever the time
  const timed = process.env.TIMES || path.join(folder, 'times.json'), { took: was = {}, missed: late1 = [], first: firsts = [] } = fs.existsSync(timed) ? JSON.parse(fs.readFileSync(timed).toString()) : {}, long = (n) => was[n] ?? fs.statSync(path.join(folder, n, 'job.json')).size / 2e4;
  const todo = fs.readdirSync(folder).filter((n) => fs.existsSync(path.join(folder, n, 'job.json')) && (!names.length || names.some((q) => n === q || n.startsWith(`${q}_`)))).sort((a, b) => late1.includes(b) - late1.includes(a) || long(a) - long(b));
  // the two halves: the long ones dealt out in turn, so that both take as long; which is which is kept from the first one for the second
  let first = firsts;
  if (HALF) {
    if (HALF === 1) { first = []; const sum = [0, 0]; for (const n of [...todo].sort((a, b) => long(b) - long(a))) { const h = sum[0] <= sum[1] ? 0 : 1; sum[h] += long(n); if (!h) first.push(n); } }
    const mine = new Set(first), keep = todo.filter((n) => mine.has(n) === (HALF === 1)).sort((a, b) => long(b) - long(a));
    todo.splice(0, todo.length, ...keep);
  }
  const all = todo.length, heavy = new Set(todo.filter((n) => was[n] > HEAVY));
  const names1 = [...todo], late = () => Date.now() - t0 > MINUTES * 60000;
  await Promise.all(Array.from({ length: Math.min(JOBS, all) }, () => new Promise((end) => {
    const start = () => {
      if (late()) todo.length = 0;
      if (!todo.length) { end(); return; }
      const c = fork(HERE, ['--one', folder], { execArgv: ['--no-maglev-osr', '--max-old-space-size=4096'], windowsHide: true });
      let now = null, clock = 0;
      const next = () => { now = (!late() && todo.shift()) || null; if (!now) { c.removeAllListeners(); c.kill(); end(); return; } c.send({ name: now, few: !heavy.has(now) }); clock = setTimeout(() => { done.push({ name: now, minutes: 0, seconds: LIMIT / 1000, rows: [{ how: 'WRONG', kind: 'time', bad: 10, words: `not done in ${LIMIT / 1000} s` }] }); now = null; c.kill(); }, LIMIT); };
      low(c.pid);
      c.on('message', ({ ready, big, ...r }) => { clearTimeout(clock); if (!ready) { done.push(r); now = null; if (process.env.OUT && done.length % 20 === 0) { fs.writeFileSync(process.env.OUT, JSON.stringify(done)); console.error(`${done.length} of ${all}`); } } if (big) { c.kill(); return; } next(); });
      c.on('exit', (code) => { clearTimeout(clock); if (now) done.push({ name: now, minutes: 0, seconds: 0, rows: [{ how: 'WRONG', kind: 'dead', bad: 10, words: `its process ended with ${code}` }] }); start(); });
    };
    start();
  })));
  const seen = new Set(done.map((q) => q.name)), missed = names1.filter((n) => !seen.has(n));
  fs.writeFileSync(timed, JSON.stringify({ took: { ...was, ...Object.fromEntries(done.filter((r) => !heavy.has(r.name)).map((r) => [r.name, +r.seconds.toFixed(1)])) }, first, missed: [...missed, ...late1.filter((n) => !names1.includes(n))] }));
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(done));
  let bad = 0;
  for (const how of ['DANGER', 'WRONG', 'SLOW']) {
    const list = done.map((r) => ({ ...r, rows: r.rows.filter((q) => q.how === how).sort((a, b) => b.bad - a.bad) })).filter((r) => r.rows.length).sort((a, b) => b.rows[0].bad - a.rows[0].bad);
    if (how !== 'SLOW') bad += list.length;
    console.log(`${how}: ${list.length} of ${done.length} parts`);
    for (const r of list) for (const [i, q] of r.rows.slice(0, how === 'SLOW' ? 1 : 3).entries()) console.log(`  ${(i ? '' : r.name).padEnd(30)} ${q.kind.padEnd(8)} ${q.bad.toFixed(1).padStart(5)}  ${q.words.slice(0, 200)}${i === 2 && r.rows.length > 3 ? ` (and ${r.rows.length - 3} more)` : ''}`);
  }
  if (process.env.AIR) {
    const cuts = done.flatMap((r) => (r.air || []).map((c) => ({ name: r.name, ...c }))), sum = (k) => cuts.reduce((n, c) => n + c[k], 0);
    console.log(`IN THE AIR AT FEED: ${sum('air').toFixed(0)} of ${sum('minutes').toFixed(0)} minutes`);
    for (const c of cuts.sort((a, b) => b.air - a.air).slice(0, +process.env.AIR)) console.log(`  ${c.name.padEnd(30)} ${c.air.toFixed(1).padStart(6)} of ${c.minutes.toFixed(1).padStart(6)}  H${c.holding} T${c.tool} ${c.title}`);
  }
  if (missed.length) console.log(`NOT LOOKED AT, no time was left (they come first the next time): ${missed.length}: ${missed.join(' ')}`);
  if (heavy.size) console.log(`${heavy.size} that take long were planned without the search for fewer tools and looked at with bigger cells (HEAVY=0: as the others)`);
  const slow = [...done].sort((a, b) => b.seconds - a.seconds)[0];
  console.log(`${done.length} of ${all} parts, ${done.reduce((n, r) => n + r.minutes, 0).toFixed(0)} minutes of milling, looked at in ${((Date.now() - t0) / 60000).toFixed(1)} minutes${slow ? `; the longest was ${slow.name}, ${slow.seconds.toFixed(0)} s` : ''}`);
  process.exitCode = bad ? 1 : 0;
}
