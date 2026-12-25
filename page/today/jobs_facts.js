// jobs_facts.js - what today's jobs (next_jobs.js) need to know of a program that is not open: its minutes, its tools and how far each sticks out, its block, how
// that is held, where its zero is; worked out with the same functions as the setup sheet of the open one. And "Get these ready", one page for the whole
// day, to print. Pure functions: no DOM (test_next_jobs.mjs).
import { timeline, zeroParts, longTime } from '../../planner/read-program/next_steps.js';
import { toolUse, sticksOut } from '../program/setup_sheet.js';
import { NOSE, stickOut as roundOut } from '../../planner/tools/part_reach.js';
import { clampsBack, clampOn, clampWords, stickOut } from '../../planner/holding/part_clamps.js';
import { FROM_PLATE } from '../../planner/several-parts/part_nest.js';
import { holdingsIn, stationsOf } from '../../planner/read-program/whole_view.js';

const isMm = (units) => String(units || '').toLowerCase().startsWith('mm');
/** a length in inches, in words: '0.25 in', '6.4 mm' */
const long = (mm) => (v, d = mm ? 2 : 3) => `${+(v * (mm ? 25.4 : 1)).toFixed(d)}${mm ? ' mm' : ' in'}`;

/** the clamps a program's Python says in plain numbers: [the first ones, those from halfway on], inches */
function clampsOf(script, wp) {
  const b = wp && clampsBack(script);
  if (!b) return [[], []];
  const k = /^units\(["']inch["']\)/m.test(script) ? 1 : 1 / 25.4, on = (list) => list.map((c) => clampOn(c.x * k, c.y * k, b.size.map((v) => v * k), wp));
  return [on(b.list), b.second ? on(b.second.list) : []];
}
/** where a program stops by itself and waits: for the next holding of a whole part, for clamps that are moved, or for what its text says; halfway: that is known, but not at which line */
function stopsOf(p, segs, line, halfway) {
  const turns = holdingsIn(p.gcode).map((h) => h.stop).filter((n) => n > 0), text = p.gcode ? String(p.gcode).split('\n') : p.kind === 'ngc' ? p.lines || [] : [];
  const all = text.flatMap((l, i) => (/^\s*(?:N\d+\s*)?M0?0(?!\d)/i.test(l) ? [i + 1] : [])), out = all.map((n) => { const i = segs.findIndex((s) => Number(s.line) > n); return [line.at[i < 0 ? segs.length : i], turns.includes(n) ? 'turn' : 'stop']; });
  return out.length || !halfway ? out.slice(0, 200) : [[line.total / 2, 'stop']];
}
/**
 * p: the program as /api/catalog/preview gives it (units, workpiece, tool_changes, result), q: the rest of it, from /api/jobs/program, machine: how fast it speeds up (machine_time.js), or null
 * -> as jobs.py keeps it (read_facts()): {minutes, order, cuts: [[T, minutes]] one after the other, stops: [[minutes from the start, 'turn' | 'stop']]: where it waits for somebody, can: its part can be made again, tools: [[T, sticks out at least or 0, goes down, what else]], with: what these tools were when it was made, size, guess, mm, material, held, how: the jaws' way or the clamps' places, for which a set-up has to be made anew, zero}, lengths in inches
 */
export function factsOf(p, q, machine = null) {
  const segs = (p.result && p.result.segments) || [], wp = p.workpiece && p.workpiece.min && p.workpiece.max ? p.workpiece : null, mm = isMm(p.units), line = timeline(segs, machine);
  const [first, second] = q.other_side ? [[], []] : clampsOf(q.script || '', wp), far = new Map();
  for (const t of first.length ? stickOut(segs, [...first, ...second], NOSE / 2) : []) far.set(t.tool, t.out + 0.03);
  const order = (p.tool_changes || []).map(([, t]) => t).filter((t) => t > 0), used = new Map(toolUse({ result: { segments: segs }, workpiece: wp }, line, p.whole ? stationsOf({ gcode: p.gcode, result: { segments: segs } }, p.whole) : []).map((t) => [t.tool, t]));
  const tools = [...new Set([...order, ...used.keys()])].map((n) => { const plan = (q.tools || []).find((t) => t.tool === n) || null; return [n, sticksOut(used.get(n), plan, far.get(n)) || 0, (used.get(n) || { reach: 0 }).reach, (plan && plan.say) || '']; });
  const vise = q.other_side ? null : /^vise\(jaws="([XY])", grip=([\d.]+)/m.exec(q.script || '');
  const held = vise ? `in the vise, ${+vise[2]} ${/^units\("inch"\)/m.test(q.script) ? 'in' : 'mm'} deep in the jaws, which close ${vise[1] === 'Y' ? 'front to back' : 'left to right'}`
    : first.length ? `with ${clampWords(first, mm)}${second.length ? `. Halfway they are moved: have ${second.length} more ready` : ''}` : '';
  const cuts = line.bands.filter((b) => b.tool > 0).map((b) => [b.tool, line.at[b.to] - line.at[b.from]]), script = String(q.script || '');
  return { minutes: line.total, order: order.length ? order : [...used.keys()], cuts, stops: stopsOf(p, segs, line, second.length > 0), can: !!script.trim() && !script.startsWith(FROM_PLATE) && !p.whole, tools, with: Object.fromEntries(Object.entries(q.with || {}).filter(([n]) => tools.some(([t]) => t === Number(n)))), size: wp ? [0, 1, 2].map((i) => wp.max[i] - wp.min[i]) : [], guess: !!(wp && wp.estimated), mm: wp && wp.units ? isMm(wp.units) : mm, material: (wp && wp.material) || q.material || '', held, how: vise ? `vise ${vise[1]}` : first.length ? `with ${clampWords(first, false)}` : '', zero: wp ? zeroParts(wp, long(mm), q.sawn || null).join(', ') : '' };
}

export const sizeWords = (f) => (f && f.size.length ? `${f.size.map((v) => String(+(v * (f.mm ? 25.4 : 1)).toFixed(f.mm ? 1 : 3))).join(' \u00d7 ')} ${f.mm ? 'mm' : 'in'}` : '');
const todo = (day) => day.jobs.filter((j) => j.state === 'to do');

/** all tools of the day in the order they come in: [{tool, out: how far it sticks out at least, the longest that any job asks for, in inches, sure: that was worked out for all of them, jobs: their names, say: what else it has to be}] */
export function dayTools(day) {
  const by = new Map();
  for (const j of todo(day)) for (const [tool, out, deep, say] of (j.facts || {}).tools || []) {
    if (!by.has(tool)) by.set(tool, { tool, out: 0, sure: true, jobs: [], say: [] });
    const t = by.get(tool);
    t.out = Math.max(t.out, out || deep);
    if (!out) t.sure = false;
    t.jobs.push(j.name);
    if (say && !t.say.includes(say)) t.say.push(say);
  }
  return [...by.values()];
}
/** the blocks to have ready: {blocks: [{count, size, material, plate, guess, jobs}], pieces: [{name, count, from, here: that is on the list too}]}; pieces: a second side takes what its first one left */
export function dayBlocks(day) {
  const blocks = new Map(), pieces = [], names = new Set(day.jobs.map((j) => j.name.toLowerCase()));
  for (const j of todo(day)) {
    const f = j.facts, count = j.goes * (j.plate ? 1 : j.each);
    if (j.side_of) { pieces.push({ name: j.name, count, from: j.side_of, here: names.has(j.side_of.toLowerCase()) }); continue; }
    const size = sizeWords(f), key = `${size}|${f ? f.material.toLowerCase() : ''}|${j.plate}|${size ? '' : j.name}`;
    if (!blocks.has(key)) blocks.set(key, { count: 0, size, material: f ? f.material : '', plate: j.plate, guess: !!f && f.guess, jobs: [] });
    const b = blocks.get(key);
    b.count += count;
    b.jobs.push(j.name);
  }
  return { blocks: [...blocks.values()], pieces };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** One page for the day. day: what /api/jobs says; o: {date, mm: the shop's units, name(T): what the tool is, others(job): tools that are others now than when it was made, in words, left: how long it takes, in words, changer: which tools go into which place, a line for each job, clock: [{time, text}]: the day by the clock, later: what is not finished today}; inside: it is shown in the interface, which has the button to print it */
export function dayHtml(day, o, inside = false) {
  const jobs = todo(day), tools = dayTools(day), { blocks, pieces } = dayBlocks(day), cell = (v, right) => `<td${right ? ' class="r"' : ''}>${esc(v)}</td>`, bare = tools.some((t) => !t.sure), blind = jobs.filter((j) => !j.facts).map((j) => j.name), old = jobs.filter((j) => j.facts && j.ask).map((j) => j.name);
  const table = (heads, rows) => `<table><thead><tr>${heads.map((h) => (h.startsWith('>') ? `<th class="r">${esc(h.slice(1))}</th>` : `<th>${esc(h)}</th>`)).join('')}</tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table>`;
  const up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Get these ready</title>
<style>
body { font: 15px/1.45 "Segoe UI", system-ui, sans-serif; color: #111; background: #fff; max-width: 820px; margin: 24px auto; padding: 0 16px; }
h1 { font-size: 26px; margin: 0; } h2 { font-size: 16px; margin: 22px 0 6px; } p { margin: 2px 0; } .dim { color: #555; } .warn { font-weight: 600; margin-top: 12px; }
table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 12px; color: #555; font-weight: 600; } th, td { padding: 5px 10px 5px 0; border-bottom: 1px solid #ccc; vertical-align: top; overflow-wrap: anywhere; } tr { break-inside: avoid; } .r { text-align: right; white-space: nowrap; } td:first-child { font-weight: 700; }
.box { display: inline-block; width: 13px; height: 13px; margin-right: 8px; border: 1.5px solid #555; border-radius: 3px; vertical-align: -2px; } button { font: 600 15px system-ui; padding: 10px 18px; margin-bottom: 18px; }
@media (max-width: 600px) { table { font-size: 13px; } } @media print { button { display: none; } body { margin: 0; } }
</style></head><body>
${inside ? '' : '<button onclick="print()">Print</button>\n'}<h1>Get these ready</h1><p class="dim">${esc([o.date, `${jobs.length} job${jobs.length === 1 ? '' : 's'}`, o.left].filter(Boolean).join(', '))}</p>
<h2>Tools</h2>
${table(['Tool', '', `>Sticks out at least, ${o.mm ? 'mm' : 'in'}`, 'For'], tools.map((t) => `<tr><td style="white-space: nowrap"><span class="box"></span>T${t.tool}</td><td>${esc(o.name(t.tool))}${t.say.length ? `<br><span class="dim">${esc(t.say.join(', '))}</span>` : ''}</td>${cell(t.out > 0 ? `${roundOut(t.out, o.mm)}${t.sure ? '' : ' *'}` : '', 1)}${cell(t.jobs.join(', '))}</tr>`))}
<p class="dim">In the order they come. Sticks out: from the end of the holder to the tip, the longest that any of these jobs asks for.${bare ? ' *: that is how deep it goes for one of them. How long it has to be to stay clear of the part and the clamps was not worked out.' : ''}</p>
${(o.changer || []).length ? `<h2>Into the changer</h2>\n${o.changer.map((t) => `<p><span class="box"></span>${esc(t)}</p>`).join('\n')}\n` : ''}<h2>Blocks</h2>
${table(['How many', 'Size', 'Material', 'For'], [...blocks.map((b) => `<tr><td><span class="box"></span>${b.count}${b.plate ? ` plate${b.count === 1 ? '' : 's'}` : ''}</td>${cell(b.size ? b.size + (b.guess ? ' (a guess from the tool path)' : '') : 'not known')}${cell(b.material)}${cell(b.jobs.join(', '))}</tr>`), ...pieces.map((q) => `<tr><td>${q.count}</td><td colspan="2">${esc(`piece${q.count === 1 ? '' : 's'} from ${q.from}${q.here ? '' : ', which is not on this list'}`)}</td>${cell(q.name)}</tr>`)])}
<h2>In this order</h2>
${table(['', 'Program', '>How many', 'How it is held, and where zero is', '>Each'], jobs.map((j, i) => `<tr><td>${i + 1}</td><td><b>${esc(j.name)}</b>${j.by ? `<br><span class="dim">by ${esc(clockAt(j.by * 1000))}</span>` : ''}</td>${cell(`${Math.max(0, j.many - j.done)}${j.each > 1 ? `, ${j.each} at a time` : ''}`, 1)}<td>${esc([up((j.facts && j.facts.held) || (j.side_of ? 'its other side up' : 'not said in the program')), j.facts && j.facts.zero && `zero: ${j.facts.zero}`].filter(Boolean).join('. '))}${j.setup === 'same' && i ? '<br><span class="dim">The set-up stays as it is</span>' : ''}${[j.note, ...((o.others && o.others(j)) || [])].filter(Boolean).map((t) => `<br><b>${esc(t)}</b>`).join('')}</td>${cell(j.minutes === null ? '' : longTime(j.minutes), 1)}</tr>`))}
${(o.clock || []).length ? `<h2>By the clock</h2>\n${table(['', ''], o.clock.map((r) => `<tr><td style="white-space: nowrap">${esc(r.time)}</td>${cell(r.text)}</tr>`))}\n` : ''}${o.later ? `<p>${esc(o.later)}.</p>\n` : ''}${blind.length ? `<p class="warn">Not in the tools and blocks above: ${esc(blind.join(', '))}. What ${blind.length > 1 ? 'they need' : 'it needs'} is not known yet.</p>\n` : ''}${old.length ? `<p class="warn">Changed since the tools and blocks above were worked out: ${esc(old.join(', '))}. Look at this page again when the machine stands still.</p>\n` : ''}<p class="warn">Made by experimental software, without any warranty. Each program has a setup sheet of its own, and is checked again when it is loaded.</p>
</body></html>`;
}
/** '15:40', in the time of whoever looks */
export function clockAt(ms) { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
