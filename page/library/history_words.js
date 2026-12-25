// history_words.js - what is different between two states of a part, in plain words: "height 0.75 to 0.8", "one end mill for the holes", "G-code changed by hand".
// A state is as /api/history/state gives it (part_history.py). No page here (node --test test_history.mjs).
import { scriptSizes, specSizes } from '../part/part_sizes.js';
import { undressed } from '../../planner/read-files/step_design.js';
import { cleanCopies, saysCopies } from '../../planner/several-parts/part_copies.js';
import { wordOf } from '../../planner/speeds-and-feeds/part_materials.js';
import { sameText } from '../../planner/letters/text_on_part.js';

const WAY = { '': 'the planner\'s own pick of tools', drills: 'a drill for each size of hole', mill: 'one end mill for the holes', few: 'the fewest tool changes', quick: 'the quickest cutting' };
const TIMES = ['', 'once', 'twice'], SIDE = { '+Z': 'top', '-Z': 'bottom', '+X': 'right side', '-X': 'left side', '+Y': 'back', '-Y': 'front' }, FINE = { smooth: 'curved faces smooth', normal: 'curved faces as usual', quick: 'curved faces quick' };
const low = (s) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s), text = (v) => JSON.stringify(v ?? null), num = (v, d = 4) => String(+Number(v).toFixed(d));
const title = (s) => { const t = String(s || '').toLowerCase().replace(/\bnpt\b/g, 'NPT').replace(/\br(?=\d)/g, 'R').replace(/\bm(?=\d)/g, 'M'); return t || 'a cut'; };
const several = (list, most, what) => (list.length > most ? [...list.slice(0, most), `${list.length - most} more ${what}`] : list);
/** all sizes of a state that have a name: Map id -> {label, text} */
function sizesOf(s) {
  const out = new Map();
  for (const g of s.spec && !/\S/.test(s.script || '') ? specSizes(s.spec) : s.script ? scriptSizes(s.script) : []) for (const r of g.rows) for (const c of r.cells) out.set(c.id, { label: low([g.title, r.label, c.name].filter(Boolean).join(', ')), text: c.text });
  return out;
}
const upOf = (script) => { const a = /^part = step\(([^)\n]*)\)/m.exec(script || ''); return a ? { up: (/\bup="([-+][XYZ])"/.exec(a[1]) || [])[1] || '+Z', turn: Number((/\bturn=(\d+)/.exec(a[1]) || [])[1] || 0), body: (/\bbody=(\d+)/.exec(a[1]) || [])[1] || '1', size: (/\bsize=([^,)]+)/.exec(a[1]) || [])[1] || '1' } : null; };
/** the script without everything that is said of it elsewhere: what is left is the shape itself */
const bare = (script) => String(script || '').replace(/^part = step\([^\n]*$/m, '').replace(/^(\w+\s*=\s*)(?:[-+\d./ ]+|"[^"\n]*")(?=\s*(?:#|$))/gm, '$1').replace(/^setup\([^\n]*$/gm, '').replace(/#[^\n]*/g, '').replace(/\s+/g, ' ').trim();
/** how it is held, by the script: '' | 'vise' | 'clamps' */
const heldBy = (u) => (u.clamps ? 'clamps' : u.grip ? 'vise' : '');
const blockOf = (s) => (s.block ? ['x', 'y', 'z'].map((a) => num(s.block[a][1] - s.block[a][0], s.units === 'mm' ? 2 : 3)) : null);

/** The sizes that are different: [{label, was, now}], '' where there was none */
export function sizesApart(was, now) {
  const a = sizesOf(was), b = sizesOf(now), out = [];
  for (const [id, q] of b) if (!a.has(id) || a.get(id).text !== q.text) out.push({ label: q.label, was: a.has(id) ? a.get(id).text : '', now: q.text });
  for (const [id, q] of a) if (!b.has(id)) out.push({ label: q.label, was: q.text, now: '' });
  return out;
}

/** What was changed from one state to the next, the most important first; ['made again'] when nothing that has a name. was, now: {script, spec, cam, cuts, holdings, material, units, block, kind, hand, mark, drawing, how} */
export function whatChanged(was, now) {
  const out = [], a = was.cam || {}, b = now.cam || {}, say = (x) => out.push(x), code = now.kind === 'dp' ? 'program' : 'G-code';
  if ((now.hand || now.how === 'hand') && was.mark !== now.mark) say(`${code} changed by hand`);
  if (!now.hand && was.hand) say('without the changes that were made by hand');
  if (was.kind !== now.kind) say(now.kind === 'dp' ? 'as a conversational program' : 'as G-code');
  if (was.units && now.units && was.units !== now.units) say(`${was.units === 'mm' ? 'millimetres' : 'inches'} to ${now.units === 'mm' ? 'millimetres' : 'inches'}`);
  const sizes = sizesApart(was, now);
  if (was.drawing !== now.drawing) say(was.drawing && now.drawing ? 'another version of the drawing' : now.drawing ? 'made from a drawing' : 'without its drawing');
  const both = sizes.filter((q) => q.was !== '' && q.now !== '');
  out.push(...several(both.map((q) => `${q.label} ${q.was} to ${q.now}`), 4, 'sizes'));
  const u = undressed(was.script || ''), v = undressed(now.script || ''), p = upOf(was.script), q = upOf(now.script);
  if (p && q) {
    if (p.body !== q.body) say(`body ${q.body} of the drawing`);
    if (p.up !== q.up) say(`its ${SIDE[q.up] || q.up} up`); else if (p.turn !== q.turn) say(`turned by ${((q.turn - p.turn) % 360 + 360) % 360}\u00b0`);
    if (p.size !== q.size) say(`drawn size times ${q.size}`);
  }
  if (!both.length && was.drawing === now.drawing && (sizes.some((s) => !/^engraving/.test(s.label)) || bare(u.script) !== bare(v.script)) && was.script && now.script) say('the shape of the part');
  if (text(u.holes) !== text(v.holes)) {
    const had = new Map(u.holes), has = new Map(v.holes), name = (w) => (!w ? 'plain' : w === 'ream' ? 'reamed' : w.split('|')[0]);
    out.push(...several([...new Set([...had.keys(), ...has.keys()])].filter((d) => had.get(d) !== has.get(d)).map((d) => `holes \u2300${d} ${name(has.get(d))}`), 3, 'holes'));
  }
  if (u.broken !== v.broken) say(v.broken ? `sharp edges broken ${v.broken}` : 'sharp edges as drawn');
  if (!sameText(u.text, v.text) && !both.some((s) => /text/i.test(s.label))) say(v.text ? `text \u201c${v.text.text ?? v.text}\u201d` : 'no text');
  // how it is held, and out of what
  if ((a.material || was.material) !== (b.material || now.material) && (b.material || now.material)) say(`${b.material ? wordOf(b.material) : now.material}${a.material || was.material ? ` instead of ${a.material ? wordOf(a.material) : was.material}` : ''}`);
  const m = blockOf(was), n = blockOf(now), many = text(cleanCopies(a.copies)) !== text(cleanCopies(b.copies));
  if (m && n && was.units === now.units && text(m) !== text(n) && !many) say(`block ${m.join(' \u00d7 ')} to ${n.join(' \u00d7 ')}`);
  if (many) say(b.copies ? saysCopies(b.copies) : 'one at a time');
  if (text(a.nest) !== text(b.nest) && (a.nest || b.nest)) say('other places on the plate');
  if (heldBy(u) !== heldBy(v)) say({ vise: 'held in a vise', clamps: 'held with clamps', '': 'not said how it is held' }[heldBy(v)]);
  else if (text(u.clamps) !== text(v.clamps)) say('clamps in other places');
  else if (u.grip !== v.grip) say(`gripped ${num(u.grip)} to ${num(v.grip)}`);
  const turns = (s) => Math.max(0, (s.holdings || 0) - 1);
  if (turns(was) !== turns(now)) say(turns(now) ? `held turned ${TIMES[turns(now)] || `${turns(now)} times`}` : 'cut in one holding');
  else if (text(a.hold) !== text(b.hold)) say('held another way');
  // the cuts
  if ((a.way || '') !== (b.way || '')) say(WAY[b.way || ''] || 'another way to make it');
  const name = new Map([...(was.cuts || []), ...(now.cuts || [])].map((c) => [c.key, title(c.title)])), called = (key) => name.get(key) || 'a cut', cuts = [], k = now.units === 'mm' ? 25.4 : 1;
  for (const key of new Set([...Object.keys(a.over || {}), ...Object.keys(b.over || {})])) {
    const x = (a.over || {})[key] || {}, y = (b.over || {})[key] || {}, tool = ((now.cuts || []).find((c) => c.key === key) || {}).tool;
    if (!!x.skip !== !!y.skip) cuts.push(y.skip ? `${called(key)} left out` : `${called(key)} cut again`);
    if (y.skip) continue;
    if ((x.tool || 0) !== (y.tool || 0)) cuts.push(y.tool || tool ? `T${y.tool || tool} for ${called(key)}` : `another tool for ${called(key)}`);
    if ((x.rpm || 0) !== (y.rpm || 0)) cuts.push(y.rpm ? `${called(key)} at ${Math.round(y.rpm)} rpm` : `${called(key)} at the planner's speed`);
    if (Math.abs((x.feed || 0) - (y.feed || 0)) > 1e-6) cuts.push(y.feed ? `${called(key)} fed ${num(y.feed * k, k > 1 ? 0 : 1)} ${k > 1 ? 'mm/min' : 'in/min'}` : `${called(key)} at the planner's feed`);
  }
  out.push(...several(cuts, 4, 'changes in the cuts'));
  if ((a.finish || 'normal') !== (b.finish || 'normal')) say(FINE[b.finish || 'normal'] || 'curved faces');
  if (text(a.threads || {}) !== text(b.threads || {})) say('threads made another way');
  if (text(a.job) !== text(b.job)) say(b.job ? 'other tools named for this job' : 'no tools named for this job');
  if (!out.length && now.how === 'found' && was.mark !== now.mark) say('changed outside this list');
  if (!out.length) {
    const tools = (s) => [...new Set((s.cuts || []).filter((c) => !c.skip).map((c) => c.tool))].sort((x, y) => x - y).join();
    say(was.mark === now.mark && was.mark ? 'the same cuts' : tools(was) !== tools(now) && tools(was) && tools(now) ? 'made again, with other tools' : 'made again');
  }
  return out;
}

/** A state beside the present one: {words: what is different in the present one, tools: {then: only that one has them, now}, cuts: {then, now}}. thenTools, nowTools: [[number, words]] as the list has them, null: not known */
export function besides(then, now, thenTools = null, nowTools = null) {
  const only = (x, y, key) => x.filter((q) => !y.some((p) => key(p) === key(q))), cut = (c) => c.key, on = (s) => (s.cuts || []).filter((c) => !c.skip), said = (list) => several(list.map((c) => title(c.title)), 5, 'cuts');
  const tool = ([n, words]) => `T${n}${words ? ` ${words}` : ''}`;
  return { words: whatChanged(then, now), tools: thenTools && nowTools ? { then: only(thenTools, nowTools, tool).map(tool), now: only(nowTools, thenTools, tool).map(tool) } : { then: [], now: [] }, cuts: { then: said(only(on(then), on(now), cut)), now: said(only(on(now), on(then), cut)) } };
}

/** What a row says of itself. s: one of /api/history, date(id): when another one was */
export function rowWords(s, date = () => '') {
  const what = (s.what || []).join(', '), up = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  if (s.how === 'back') return `Back to ${date(s.from) || 'an earlier one'}`;
  if (s.of && s.how !== 'copy') return up([`from ${s.of}`, what].filter(Boolean).join(': '));
  return up(what || { first: 'as it was when it was first opened here', made: 'made', hand: 'changed by hand', copied: 'a numbered copy', found: 'changed outside this list', side: 'its block or its Python changed', ran: 'run with changes that were not saved', copy: `a copy of ${s.of}` }[s.how] || 'changed');
}
