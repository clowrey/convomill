// load_table.mjs - where do the minutes of the examples go? Each is opened in a demo of the console, as somebody opens it on the page, and its cuts are looked at with
// planner/speeds-and-feeds/load_along.js: minutes, minutes in the air (rapid and at feed), minutes at feed under a quarter of what the cutter stands, by kind of cut. And of those
// two what a changed feed could win: light work at under half of the bite that such an end mill usually takes, and the air in stretches of over half an inch at feed.
//   bash run.sh --demo --no-window      in another window, then:
//   BASE=http://127.0.0.1:8090 node for-developers/load_table.mjs [NAME ...]      WITHOUT=name,name; CUTS=1: a line for every cut; JSON=out.json: all numbers; SAVE=folder: what each was reckoned from, for tries
import fs from 'node:fs';
import { programOf } from '../page/program/moves.js';
import { stationsOf } from '../planner/read-program/whole_view.js';
import { timeline, programSteps } from '../planner/read-program/next_steps.js';
import { linesOfCuts } from '../planner/read-program/part_cuts.js';
import { linesByHolding } from '../page/part/next_whole.js';
import { holdingsIn } from '../planner/read-program/whole_view.js';
import { materialOf, speedsOf, MATERIALS } from '../planner/part_cam.js';
import { packMoves, loadAlong, sumOf, classOf, AIR, EASY } from '../planner/speeds-and-feeds/load_along.js';
import { placesFor } from '../planner/background/load_away.js';

const base = process.env.BASE || 'http://127.0.0.1:8090', only = new Set(process.argv.slice(2).map((n) => n.toLowerCase())), rows = [], ask = async (url, body) => (await fetch(base + url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)).json();
const named = fs.readdirSync(new URL('../examples/programs/', import.meta.url)).filter((n) => /\.(dp|ngc)$/.test(n)).map((n) => n.replace(/\.\w+$/, ''));
const n1 = (v) => v.toFixed(1).padStart(6);
{
  const { items } = await ask('/api/catalog'), { tools, units, machine } = await ask('/api/tools'), k = units === 'mm' ? 1 / 25.4 : 1;
  for (const name of named) {
    if ((only.size && !only.has(name)) || (process.env.WITHOUT || '').split(',').includes(name)) continue;
    const file = items.find((f) => f.name.replace(/\.\w+$/, '').toLowerCase() === name);
    if (!file) { console.log(`${name}: not in the list`); continue; }
    const r = await ask('/api/catalog', { action: 'load', name: file.name });
    if (!r.ok) { console.log(`${name}: ${r.message}`); continue; }
    const p = programOf(await ask('/api/program?short=1')), part = await ask('/api/part'), segs = p.result.segments, whole = (part.cuts || {}).whole || null, stations = whole ? stationsOf({ ...p, whole }, whole) : [];
    const mine = Object.entries(p.tool_table || {}).map(([n, d]) => { const t = tools.find((q) => q.tool === Number(n)) || {}; return { tool: Number(n), diameter: Number(d), comment: t.comment || '', profile: (p.tool_profiles || {})[n] || {} }; });
    const o = { moves: await packMoves(segs), places: await placesFor({ segments: segs, workpiece: p.workpiece, stations }), tools: mine, material: ((part.cam || {}).material) || materialOf(part.material) || 'aluminum', spindle: part.spindle, maxRpm: part.max_rpm, force: (machine || {}).force };
    if (process.env.SAVE) fs.writeFileSync(`${process.env.SAVE}/${name}.json`, JSON.stringify({ ...o, moves: Object.fromEntries(Object.entries(o.moves).map(([q, v]) => [q, v.length === undefined ? v : [...v]])) }));
    const t0 = performance.now(), found = loadAlong(o), ms = performance.now() - t0, line = timeline(segs, machine), rapid = segs.map((s) => s.type === 'rapid'), list = ((part.cuts || {}).cuts || []).filter((c) => !c.skip), heads = holdingsIn(p.gcode), sections = programSteps(p);
    const lines = heads.length ? linesByHolding(list, sections, heads, linesOfCuts) : linesOfCuts(list, sections), byLine = new Map();
    segs.forEach((s, i) => { if (!byLine.has(s.line)) byLine.set(s.line, []); byLine.get(s.line).push(i); });
    const say = (sum) => ({ minutes: sum.minutes, rapid: sum.rapid, air: sum.air, light: sum.by[1], works: sum.by[2], full: sum.by[3], over: sum.by[4], peak: sum.peak });
    const usual = new Map(mine.map((t) => [t.tool, speedsOf(MATERIALS[o.material], 'mill', t.diameter, { ...t, use: 'mill' }, o.maxRpm || 3750, o.spindle || undefined).tooth * ((t.profile || {}).flutes || 2)]));
    /** {slow: light at under half the usual bite, far: in the air at feed for over half an inch} */
    const won = (moves) => { const w = { slow: 0, far: 0 }; for (const i of moves) { const s1 = segs[i], min = line.at[i + 1] - line.at[i], long = Math.hypot(...s1.end.map((e, a) => e - s1.start[a])); if (rapid[i] || !(min > 0)) continue; let f = 0; for (let q = found.first[i]; q < found.first[i + 1]; q++) { const part1 = found.till[q] - f, is = classOf(found.load[q]); f = found.till[q]; if (is === EASY && s1.feed_ipm / s1.rpm < 0.5 * usual.get(s1.tool)) w.slow += part1 * min; if (is === AIR && part1 * long > 0.5) w.far += part1 * min; } } return w; };
    const cuts = list.map((c, i) => { const moves = [...new Set(lines[i])].flatMap((l) => byLine.get(l) || []); return { title: c.title, kind: c.kind, tool: c.tool, ...say(sumOf(found, line.at, rapid, moves)), ...won(moves) }; }), all = say(sumOf(found, line.at, rapid));
    rows.push({ name, ms, moves: segs.length, material: o.material, cell: found.cell, ...all, cuts });
    console.log(`${name.padEnd(22)} ${n1(all.minutes)} min ${n1(all.rapid)} rapid ${n1(all.air)} air ${n1(all.light)} light ${n1(all.works)} works ${n1(all.full)} full ${n1(all.over)} over  peak ${all.peak.toFixed(2)}  ${segs.length} moves ${Math.round(ms)} ms, squares ${found.cell.toFixed(4)}`);
    if (process.env.CUTS) for (const c of cuts) console.log(`    ${c.title.slice(0, 44).padEnd(44)} ${c.kind.padEnd(9)} T${c.tool} ${c.minutes.toFixed(2)} min: ${c.rapid.toFixed(2)} rapid ${c.air.toFixed(2)} air ${c.light.toFixed(2)} light, ${c.works.toFixed(2)} ${c.full.toFixed(2)} ${c.over.toFixed(2)} peak ${c.peak.toFixed(2)}`);
  }
}
const kinds = new Map();
const parts = rows.filter((r) => r.cuts.length);
for (const c of parts.flatMap((r) => r.cuts)) { const q = kinds.get(c.kind) || { kind: c.kind, n: 0, minutes: 0, rapid: 0, air: 0, light: 0, slow: 0, far: 0 }; q.n += 1; for (const f of ['minutes', 'rapid', 'air', 'light', 'slow', 'far']) q[f] += c[f]; kinds.set(c.kind, q); }
console.log(`\n${parts.length} programs that were made from a part\nkind       cuts    min  rapid    air  light | light at a small bite, air in long stretches`);
for (const q of [...kinds.values()].sort((a, b) => b.light + b.air - a.light - a.air)) console.log(`${q.kind.padEnd(10)} ${String(q.n).padStart(4)} ${n1(q.minutes)} ${n1(q.rapid)} ${n1(q.air)} ${n1(q.light)} | ${n1(q.slow)} ${n1(q.far)}`);
const all1 = [...kinds.values()].reduce((s, q) => { for (const f of ['n', 'minutes', 'rapid', 'air', 'light', 'slow', 'far']) s[f] = (s[f] || 0) + q[f]; return s; }, {});
console.log(`all        ${String(all1.n).padStart(4)} ${n1(all1.minutes)} ${n1(all1.rapid)} ${n1(all1.air)} ${n1(all1.light)} | ${n1(all1.slow)} ${n1(all1.far)}`);
if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify(rows));
