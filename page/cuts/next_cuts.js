// next_cuts.js - the cuts of the loaded part under its card: which tool makes each, how long it takes, and what may be
// changed: another tool (next_choices.js), speed or feed, a cut left out, a thread or a fit for a plain hole, how smooth curved faces get.
// The program is made again by next_sizes.js, together with new sizes. What the rows are made of: part_cuts.js.
import { linesOfCuts, minutesOf, threadsFor, holesSaid, sayHoles, edgesSaid, sayEdges, textSaid, sayText, faceUp } from '../../planner/read-program/part_cuts.js';
import { lacksOf, letterChoices, sameText } from '../../planner/letters/text_on_part.js';
import { openFont } from '../../planner/letters/sign_text.js';
import { clock } from '../../planner/read-program/next_steps.js';
import { ringOf } from '../part/next_free.js';
import { HOLDS } from '../../planner/holding/part_free.js';
import { inPlain } from '../plain_texts.js';
import { byOf, KIND_WORDS } from '../../planner/speeds-and-feeds/machine_time.js';
import { createChoices } from './next_choices.js';
import { createWays } from './next_ways.js';
import { wordOf } from '../../planner/speeds-and-feeds/part_materials.js';

const HOWS = [['machine_tap', (t) => `${t} with a tap`], ['thread_mill', (t) => `${t} with a thread mill`], ['hand_tap', (t) => `Drill only, ${t} tapped by hand`]];
const FINISHES = [['smooth', 'Smooth'], ['normal', 'Normal'], ['quick', 'Quick']];
export const sentence = (s) => { const t = String(s).toLowerCase().replace(/\bnpt\b/g, 'NPT').replace(/\br(?=\d)/g, 'R').replace(/\bm(?=\d)/g, 'M'); return t.charAt(0).toUpperCase() + t.slice(1); };
/** a planner's note as it goes on the page: the cut it is about not in capitals */
export const noteWords = (x) => inPlain(x).replace(/^((?:Not made: )?)([A-Z][A-Z0-9 \u00d7.,/\u00b0#-]{3,}): /, (_, a, title) => `${a}${sentence(title)}: `);

/** ctx: {el, keep, part, program(), sections(), line(), mm(), colour(tool), toolName(n), mark(lines), make(), changed(), covered(), busy(), always({tool, material, group, rpm, feed: so many times the planned ones}, words): a speed for good, 0: no more,
 *  whole: {heading(n), leftOut()}: what stands over the cuts of each holding of a whole part (next_whole.js), linesOf(cuts, sections): which lines are whose, where that isn't linesOfCuts(),
 *  hard(lines): how hard its cutter works, {text, colour}, or null (next_load.js),
 *  here: {render(), on(): is it open}: the panel in the view (next_here.js) shows the fields of the open cut, not this list,
 *  tries: {asked(changed, live), waits(), gentle(), worker()} as next_choices.js takes them, job(): the tools somebody named for this program, {first, only}, or null, levels(): what the service says of short lists: undefined: it has none, short(n): this tool goes on it} */
export function createCuts(box, ctx) {
  const { el, part } = ctx;
  let key = '', timed = false;         // timed: the minutes are those of its own moves
  let rows = [];             // [{cut, lines, minutes}]
  let holes = [];
  let over = {};             // key -> what is changed now: {tool, rpm, feed, skip}
  let threads = {};          // a thread's name -> how it is made, where the part declares it itself and that is changed now
  let said = new Map();      // a hole's size as written -> '' | 'ream' | a thread's name, where it is changed now
  let finish = '';
  let broken = null;         // how wide sharp edges are broken, where it is changed now
  let free = '';             // what holds a part to the end that is cut free by a ring, where it is changed now
  let text = null;           // what is engraved, where it is changed now
  let job;                   // the tools for this job, where they are changed now
  let open = '';             // the key of the cut whose fields are open
  let like = [];             // the cuts that are changed together with that one (in the view's panel: all that are alike)
  let more = null;           // wishes for the whole plan that no field here has: {cam, words, script(s), how: what next_sizes.js takes besides, free: [keys whose tool is no longer one that was picked]} (next_plan.js)

  const mm = ctx.mm;
  const up = () => faceUp(part.script, part.setup);          // the side this program cuts
  /** what is changed: {cam: for the plan, script(s)}; null: nothing. but: a cut that is taken as it is in the program */
  function choices(but = '') {
    const out = but ? withIt(but) : [], mine = Object.entries(over).filter(([k]) => !out.includes(k));
    if (!mine.length && !more && !said.size && !finish && broken === null && !free && text === null && job === undefined && !Object.keys(threads).length) return null;
    const all = { ...part.cam.over };
    for (const k of (more && more.free) || []) if (all[k]) { const { tool, rpm, feed, by, ...rest } = all[k]; if (Object.keys(rest).length) all[k] = rest; else delete all[k]; }
    for (const [k, o] of mine) all[k] = { ...all[k], ...o };
    // (what is chosen for the holes of a thread is said in the script: nothing else speaks for that one then)
    const ways = { ...part.cam.threads, ...threads };
    for (const what of said.values()) delete ways[what.split('|')[0]];
    return { cam: { over: all, threads: ways, ...(finish ? { finish } : {}), ...(free ? { cutFree: { hold: free } } : {}), ...(job === undefined ? {} : { job }), ...(more ? more.cam : {}) }, how: more ? more.how : {}, script: (s0) => { const s = more && more.script ? more.script(s0) : s0, t = [...said].reduce((q, [size, what]) => sayHoles(q, size, what), s); const u = broken === null ? t : sayEdges(t, broken); return text === null ? u : sayText(u, text, up()); } };
  }
  /** a cut and those that are changed together with it */
  const withIt = (k) => (like.includes(k) ? like : [k]);
  function drop() { more = null; over = {}; threads = {}; said = new Map(); finish = free = ''; broken = text = null; job = undefined; render(); ctx.changed(); }
  const minutesFor = (lines) => (timed && lines.length ? minutesOf(lines, ctx.program().result.segments, ctx.line()) : null);
  /** again: the times are other ones now. The view may take the program later than this list does: then it has no minutes until it is asked for them once more */
  async function load(again = false) {
    const p = ctx.program();
    await part.known().catch(() => {});
    if (p !== ctx.program()) return;
    const c = part.cuts, now = p && p.title ? JSON.stringify([p.title, p.version, c]) : '', was = timed;
    timed = !!(p && p.result) && ctx.line().at.length === p.result.segments.length + 1;
    if (now === key) {
      if (again !== true && timed === was) return;
      rows = rows.map((r) => ({ ...r, minutes: minutesFor(r.lines) }));
      render();
      if (ctx.loaded) ctx.loaded();
      return;
    }
    key = now;
    if (ctx.here) ctx.here.away();
    over = {}; threads = {}; said = new Map(); finish = free = ''; broken = text = null; job = undefined; open = ''; like = []; more = null;
    const list = (c && c.cuts) || [], lines = (ctx.linesOf || linesOfCuts)(list, ctx.sections());
    rows = list.map((cut, i) => ({ cut, lines: lines[i], minutes: minutesFor(lines[i]) }));
    // changed by hand so far that none of it is found: these are not its cuts any more
    if (!rows.some((r) => r.lines.length)) rows = [];
    holes = rows.length && !part.spec ? (c.holes || []) : [];
    render();
    if (ctx.loaded) ctx.loaded();
    ctx.changed();
  }
  /** which letters the text is in */
  function lettersOf(now, words, say) {
    const all = el('div'), row = el('div', 'size'), oops = el('em', 'bd-oops', lacksOf(now));
    const pick = choice(letterChoices(now), now.font || '', (v) => {
      if (v !== '+') { say(v ? { text: words, font: v, ...(v === now.font ? { kept: now.kept } : {}) } : words); return; }
      const file = Object.assign(el('input'), { type: 'file', accept: '.ttf,.otf,.ttc' });
      file.onchange = async () => { if (file.files && file.files[0]) try { say({ text: words, font: openFont(await file.files[0].arrayBuffer()) }); } catch (e) { oops.textContent = e.message; } };
      pick.value = now.font || '';
      file.click();
    }, 'Letters');
    row.append(el('span', '', 'Letters'), pick);
    all.append(row, oops);
    return all;
  }
  const set = (cut, o) => {
    for (const k of withIt(cut.key)) set1((rows.find((r) => r.cut.key === k) || { cut }).cut, o);
    render();
    ctx.changed();
  };
  const set1 = (cut, o) => {
    const was = part.cam.over[cut.key] || {}, next = { ...over[cut.key], ...o };
    // as it was: nothing is changed
    for (const f of Object.keys(next)) if (next[f] === undefined || (f === 'skip' ? next.skip === !!cut.skip : f === 'tool' ? next.tool === cut.tool && !was.tool : false)) delete next[f];
    if (Object.keys(next).length) over[cut.key] = next; else delete over[cut.key];
  };
  /** another tool for a cut, with the planner's speed for it; the one it has now: as it was */
  function pick(cut, n) {
    for (const k of withIt(cut.key)) { const c = (rows.find((r) => r.cut.key === k) || { cut }).cut; if (n !== c.tool || c.skip) set1(c, { tool: n, rpm: 0, feed: 0 }); else delete over[k]; }
    render();
    ctx.changed();
  }
  const jobNow = () => (job === undefined ? (ctx.job && ctx.job()) || null : job), setJob = (first) => { const now = jobNow(), next = first.length ? { first, only: !!(now && now.only) } : null, was = (ctx.job && ctx.job()) || null; job = JSON.stringify(next) === JSON.stringify(was) ? undefined : next; render(); ctx.changed(); };
  const ways = createChoices({
    el, colour: ctx.colour, toolName: ctx.toolName, tools: () => part.tools, ...ctx.tries,
    program: () => `${key}\n${JSON.stringify([part.cam, (ctx.job && ctx.job()) || null])}\n${part.script}`,
    text: () => { const p = ctx.program(); return p && !p.is_dp ? p.gcode || '' : ''; },
    state: (k) => { const c = choices(k); return c ? JSON.stringify([c.cam, c.script(part.script)]) : ''; },
    asked: (k, live) => ctx.tries.asked(() => choices(k), live),
    pick,
    more: (cut, all, now) => choice([...new Set([...all, ...(now ? [now] : [])])].sort((a, b) => ctx.toolSize(a) - ctx.toolSize(b) || a - b).map((n) => [n, `T${n} ${ctx.toolName(n)}`]), now, (v) => { ways.closed(); pick(cut, Number(v)); }, 'Tool'),
    // (the first tool on a short list makes all others ones to be fetched: that list is begun on the Tools page, not here)
    short: { may: (n) => { const l = ctx.levels && ctx.levels(); return !!l && !(l.here || []).includes(n); }, keep: (n) => ctx.short(n) },
    job: { may: () => !!ctx.levels && ctx.levels() !== undefined, has: (n) => ((jobNow() || {}).first || []).includes(n), set: (n, on) => setJob([...(on ? [n] : []), ...((jobNow() || {}).first || []).filter((q) => q !== n)]) },
  });
  // whole ways to make it, over the list (its own box: next_ways.js)
  const whole = ctx.take ? createWays({
    el, toolName: ctx.toolName, tools: () => part.tools, take: ctx.take, waits: () => (ctx.tries.wholeWaits && !ctx.tries.gentle() ? ctx.tries.wholeWaits() : ctx.tries.waits()), later: () => ways.busy, gentle: ctx.tries.gentle, changed: () => !!choices(), worker: ctx.tries.waysWorker, money: ctx.money, words: ctx.moneyWords,
    takes: () => (ctx.line() || {}).total || 0,
    program: () => (rows.length && !part.spec && !part.cam.nest ? `${key}\n${JSON.stringify([part.cam, (ctx.job && ctx.job()) || null])}\n${part.script}` : ''),
    asked: (live) => ctx.tries.asked(() => null, live), holes: () => rows.map((r) => r.cut),
    pick: (all) => { for (const { cut } of rows) if (cut.plain) delete over[cut.key]; for (const [k, o] of Object.entries(all || {})) { const cut = rows.find((r) => r.cut.key === k).cut; if (o.tool !== cut.tool) over[k] = { tool: o.tool, rpm: 0, feed: 0 }; } render(); ctx.changed(); },
  }) : null;
  function number(name, value, unit, act) {
    const l = el('label', 'num'), q = el('input');
    Object.assign(q, { value, inputMode: 'decimal', autocomplete: 'off' });
    q.onchange = () => { const v = Number(q.value.replace(',', '.')); if (v > 0) act(v); else render(); };
    q.onkeydown = (e) => { if (e.key === 'Enter') { q.blur(); ctx.make(); } };
    l.append(el('i', '', name), q, el('i', '', unit));
    return l;
  }
  function choice(list, now, act, name) {
    const q = el('select');
    q.setAttribute('aria-label', name);
    q.append(...list.map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; }));
    q.value = now;
    q.onchange = () => act(q.value);
    return q;
  }
  function cutRow({ cut, lines, minutes }) {
    const o = over[cut.key] || {}, tool = o.tool || cut.tool, off = o.skip ?? cut.skip, d = el('div', 'cut' + (off ? ' off' : '') + (over[cut.key] ? ' new' : ''));
    d.dataset.tool = tool;
    const head = el('button', 'head'), dot = el('i');
    dot.style.background = off ? 'none' : ctx.colour(tool);
    const words = el('span', 'what');
    words.append(el('b', '', `${cut.n > 1 && !/^BALL|^SPOT/.test(cut.title) ? `${cut.n} × ` : ''}${sentence(cut.title)}`), el('em', '', off ? 'Left out' : tool ? `T${tool} ${ctx.toolName(tool)}` : ''));
    const hard = !off && !over[cut.key] && ctx.hard && lines.length ? ctx.hard(lines) : null;
    if (hard) { const q = el('em', 'hard', hard.text), i = el('i'); i.style.background = hard.colour; q.prepend(i); words.append(q); }
    head.append(dot, words, el('span', 'time', off || minutes === null || over[cut.key] ? '' : clock(minutes)));
    const above = here();
    head.setAttribute('aria-expanded', open === cut.key && !above);
    head.onclick = () => { open = open === cut.key && !above ? '' : cut.key; like = []; ways.closed(); if (above) ctx.here.away(); render(); ctx.mark(open ? lines : []); };
    d.append(head);
    if (open !== cut.key) return d;
    d.dataset.open = '';
    // (pressed in the view: what can be changed stands there)
    if (!above) d.append(fields(cut));
    return d;
  }
  const here = () => !!ctx.here && ctx.here.on();
  /** what can be changed for a cut, for the list or for the panel in the view */
  function fields(cut, plain = false) {
    const o = over[cut.key] || {}, tool = o.tool || cut.tool, off = o.skip ?? cut.skip, f = el('div', 'set'), k = mm() ? 25.4 : 1;
    if (!off && cut.choices.length > 1) f.append(...ways.rows(like.length > 1 && like.includes(cut.key) ? { ...cut, like } : cut, tool));
    if (plain) return f;
    if (!off && !o.tool && cut.rpm) {
      f.append(number('Speed', o.rpm || cut.rpm, 'rpm', (v) => set(cut, { rpm: Math.round(v), by: whose(tool) })));
      if (cut.kind !== 'tap') f.append(number('Feed', +((o.feed || cut.feed) * k).toFixed(mm() ? 0 : 1), mm() ? 'mm/min' : 'in/min', (v) => set(cut, { feed: v / k, by: whose(tool) })));
    }
    // a speed that was typed, for good
    const said = { ...part.cam.over[cut.key], ...o }, whom = `T${tool} in ${wordOf(part.cam.material)}${KIND_WORDS[cut.group] ? `, ${KIND_WORDS[cut.group]}` : ''}`;
    if (!off && !o.tool && cut.group && cut.plan && (said.rpm || said.feed) && ctx.always) {
      const b = el('button', 'quiet', `Always for ${whom}`);
      b.title = 'New programs take this speed and feed for it from now on';
      b.onclick = () => ctx.always({ tool, material: part.cam.material, group: cut.group, rpm: said.rpm ? said.rpm / cut.plan[0] : 0, feed: said.feed ? said.feed / cut.plan[1] : 0 }, whom);
      f.append(b);
    } else if (!off && cut.mine && !o.tool && ctx.always) {
      const b = el('button', 'quiet', 'Back to the planner\'s speed');
      b.onclick = () => ctx.always({ tool, material: part.cam.material, group: cut.group, rpm: 0, feed: 0 }, whom);
      f.append(el('p', 'dim', `Your own speed for ${whom}`), b);
    }
    if (!cut.must) {
      const b = el('button', 'quiet', off ? 'Cut it again' : 'Leave it out');
      b.onclick = () => set(cut, { skip: !off });
      f.append(b);
    }
    for (const x of cut.notes || []) f.append(el('p', 'dim', inPlain(x).replace(/\. COMPARE looks from above: the undercut is not checked$/, '')));          // (kept with a program from before it was)
    return f;
  }
  function holeRow(h, now) {
    const k = mm() ? 25.4 : 1, size = String(+(h.d * k).toFixed(mm() ? 3 : 4)), written = [...now.keys()].find((s) => Math.abs(Number(s) - h.d * k) < 0.0006 * k) || size;
    const mine = now.has(written), row = el('div', 'size');
    row.append(el('span', '', `${h.n} ${h.over ? 'counterbore' : 'hole'}${h.n > 1 ? 's' : ''} ⌀${size}`));
    // threads that the Python makes itself are its own business
    // (what no tool here makes was left out: then it is somebody's work by hand)
    const out = ((part.cuts || {}).cuts || []).filter((c) => c.skip && c.error).map((c) => c.key);
    if (h.ream && !mine) { row.append(el('span', '', out.some((key) => /^ream /.test(key) && Math.abs(Number(key.slice(5)) - h.d) < 6e-4) ? 'Under size, to be reamed by hand' : 'Reamed')); return row; }
    if (h.thread && !mine) {
      const now1 = part.cam.threads[h.thread] || '', at = threads[h.thread] ?? now1;
      // (a program from elsewhere, or with no tool for the shop's way, may have it made the other way: then it says what it does)
      const shop = ctx.taps && ctx.taps() ? 'tapped' : 'milled', made = (rows.map((r) => /^(TAP|THREAD MILL) (.*)$/.exec(r.cut.title || '')).find((m) => m && m[2] === h.thread) || [])[1], does = made ? { TAP: 'tapped' }[made] || 'milled' : shop;
      row.append(choice([['', does !== shop && !now1 ? `${h.thread}, ${does} in this program` : `${h.thread}, the shop's way: ${shop}`], ...HOWS.map(([how, say]) => [how, say(h.thread)])], at, (v) => { if (v === now1) delete threads[h.thread]; else threads[h.thread] = v; render(); ctx.changed(); }, `How ${h.thread} is made`));
      row.classList.toggle('new', h.thread in threads);
      return row;
    }
    const is = said.has(written) ? said.get(written) : now.get(written) || '', list = threadsFor(h.d, mm()).slice(0, 4).flatMap((t) => HOWS.map(([how, say]) => [`${t}|${how}`, say(t)]));
    if (is && is !== 'ream' && !list.some(([v]) => v === is)) { const [t, how] = is.split('|'); list.unshift([is, how ? HOWS.find(([q]) => q === how)[1](t) : `Thread ${t}`]); }
    row.append(choice([['', 'Plain'], ...list, ['ream', 'Reamed']], is, (v) => { if (v === (now.get(written) || '')) said.delete(written); else said.set(written, v); render(); ctx.changed(); }, `Holes of ${size}`));
    row.classList.toggle('new', said.has(written));
    return row;
  }
  /** what holds the part while the ring round it goes through; null: no ring is cut round it */
  function freeRow() {
    const now = (ringOf((part.cuts || {}).cuts) || {}).hold, is = free || now;
    if (!now) return null;
    const row = el('div', 'size'), all = el('div', '');
    row.append(el('span', '', 'Cut free at the end'), choice(HOLDS, is, (v) => { free = v === now ? '' : v; render(); ctx.changed(); }, 'Cut free at the end'));
    row.classList.toggle('new', !!free);
    all.append(row, el('p', is === 'through' ? 'verdict bad' : 'dim', { tabs: 'Small bridges to the rim hold it. Saw them through and file them off.', skin: 'A skin about 0.01 in thick stays under it. Break the part out and sand it off.', through: 'The part comes loose, and the cutter can throw it. Only where a screw or a clamp through a hole holds it by itself.' }[is]));
    return all;
  }
  /** how wide sharp edges are broken; drawings mostly leave them sharp */
  function edgesRow() {
    const now = edgesSaid(part.script), unit = /^units\("inch"\)/m.test(part.script) ? 'in' : 'mm', sizes = unit === 'mm' ? ['0.2', '0.4', '0.8'] : ['0.008', '0.015', '0.03'], is = broken ?? now;
    const list = [['', 'As drawn'], ...[...new Set([...sizes, ...(is ? [is] : [])])].sort((a, b) => a - b).map((v) => [v, `Broken, ${v} ${unit}`])], row = el('div', 'size');
    row.append(el('span', '', 'Sharp edges'), choice(list, is, (v) => { broken = v === now ? null : v; render(); ctx.changed(); }, 'Sharp edges'));
    row.classList.toggle('new', broken !== null);
    return row;
  }
  function curvesRow() {
    const row = el('div', 'size');
    row.append(el('span', '', 'Curved faces'), choice(FINISHES, finish || part.cam.finish, (v) => { finish = v === part.cam.finish ? '' : v; render(); ctx.changed(); }, 'How smooth curved faces get'));
    row.classList.toggle('new', !!finish);
    return row;
  }
  function render() {
    box.hidden = !rows.length || ctx.covered();
    if (box.hidden) { box.replaceChildren(); if (here()) ctx.here.away(); ways.look(false); return; }
    const d = el('details', 'lie');
    d.open = ctx.keep.get('cuts', '1') === '1';
    // (a list that was drawn before this one may still say that it was opened)
    const lines = () => { const c = (rows.find((r) => r.cut.key === open) || {}).cut; if (d.isConnected) ways.look((d.open || here()) && !!c && !((over[open] || {}).skip ?? c.skip) && c.choices.length > 1); };
    d.ontoggle = () => { ctx.keep.set('cuts', d.open ? '1' : ''); lines(); };
    const n = rows.filter((r) => !r.cut.skip).length;
    d.append(el('summary', '', `How it is cut, ${n} cut${n === 1 ? '' : 's'}`));
    if (whole) d.append(whole.box);
    if (holes.length) { const now = holesSaid(part.script); d.append(el('h3', '', 'Holes'), ...holes.map((h) => holeRow(h, now)), el('h3', '', 'Cuts')); }
    d.append(...rows.flatMap((r, i) => [...(ctx.whole && r.cut.holding && r.cut.holding !== (rows[i - 1] || { cut: {} }).cut.holding ? ctx.whole.heading(r.cut.holding) : []), cutRow(r)]), ...(ctx.whole ? ctx.whole.leftOut() : []));
    if (!part.spec && !part.cam.nest) {
      { const q = freeRow(); if (q) d.append(q); }
      d.append(edgesRow());
      const words = el('div', 'size'), q = el('input'), was = textSaid(part.script, up());
      const now1 = text ?? was, say = (t) => { text = sameText(t, was) ? null : t; render(); ctx.changed(); };
      Object.assign(q, { value: now1.text ?? now1, placeholder: 'PN 1042', autocomplete: 'off', spellcheck: false, maxLength: 60 });
      q.setAttribute('aria-label', 'Text to engrave');
      q.onchange = () => { const t = q.value.trim(); say(now1.font && t ? { ...now1, text: t } : t); };
      q.onkeydown = (e) => { if (e.key === 'Enter') { q.blur(); ctx.make(); } };
      words.append(el('span', '', 'Text on it'), q);
      words.classList.toggle('new', text !== null);
      d.append(words);
      if (now1) d.append(lettersOf(now1, now1.text ?? now1, say));
    }
    if (rows.some((r) => r.cut.kind === 'surface')) d.append(curvesRow());
    if (more) d.append(el('p', 'dim', more.words));
    if (choices()) {
      const bar = el('div', 'extras'), make = el('button', 'solid', 'Make it'), back = el('button', 'quiet', 'Leave it as it was');
      make.disabled = back.disabled = ctx.busy();
      make.onclick = () => ctx.make();
      back.onclick = drop;
      bar.append(make, back);
      d.append(bar);
    }
    box.replaceChildren(d);
    if (ctx.drawn) ctx.drawn();
    if (here()) ctx.here.render();
    if (whole) whole.look(d.open || !ctx.tries.gentle());
    lines();
  }
  /** the cut with this G-code line in it is opened, as by a press on it; false: it is on no line of the list */
  function openAt(line) {
    const r = rows.find((q) => q.lines.includes(line));
    if (!r || box.hidden) return false;
    open = r.cut.key;
    ctx.keep.set('cuts', '1');
    ways.closed();
    render();
    ctx.mark(r.lines);
    const d = box.querySelector('[data-open]');
    if (d) d.scrollIntoView({ block: 'nearest' });
    return true;
  }
  /** The same choices for the panel in the view (next_here.js): what is shown there is what the list says */
  const touched = {
    get rows() { return rows; },
    get holes() { return holes; },
    get open() { return open; },
    /** this cut is open, there and in the list, and changed together with those: keys */
    look(k, keys = []) { const other = open !== k; open = k; like = keys.length > 1 ? keys : []; if (other) ways.closed(); render(); const r = rows.find((q) => q.cut.key === k); ctx.mark(r ? r.lines : [], true); },
    fields,
    /** a hole's thread or fit, as a row to choose from; null: its size is not in the list */
    hole(h) { return holes.includes(h) ? holeRow(h, holesSaid(part.script)) : null; },
    /** what is chosen for a cut: {tool, skip, changed} */
    now(cut) { const o = over[cut.key] || {}; return { tool: o.tool || cut.tool, skip: !!(o.skip ?? cut.skip), changed: !!over[cut.key] }; },
    /** some cuts are left out, or cut again */
    leave(keys, off) { for (const k of keys) { const r = rows.find((q) => q.cut.key === k); if (r) set1(r.cut, { skip: off }); } render(); ctx.changed(); },
    /** all cuts that are changed and not made yet: [{cut, lines, off}]; for a thread or fit the cuts of its size */
    get waiting() {
      const sizes = holes.filter((h) => h.thread in threads || [...said.keys()].some((s) => Math.abs(Number(s) / (mm() ? 25.4 : 1) - h.d) < 6e-4));
      return rows.filter(({ cut }) => over[cut.key] || sizes.some((h) => /^(?:[+-][XYZ] )?(?:drill|bore) /.test(cut.key) && Math.abs(Number(cut.key.split(' ').pop()) - h.d) < 6e-4)).map(({ cut, lines }) => ({ cut, lines, off: !!((over[cut.key] || {}).skip ?? cut.skip) }));
    },
    edges: () => (part.cam.nest ? null : edgesRow()),
    curves: curvesRow,
    drop,
  };
  /** what somebody has said in words (next_plan.js), as if it were chosen here: {over: {key: {tool} or {skip}}, holes: [[size as written, what]], finish, broken, job, cam, how, script, words, free} */
  function put(q) {
    for (const [k, o] of Object.entries(q.over || {})) { const r = rows.find((c) => c.cut.key === k); if (r) set1(r.cut, 'tool' in o ? { rpm: 0, feed: 0, ...o } : o); }
    for (const [size, what] of q.holes || []) said.set(size, what);
    if (q.finish) finish = q.finish === part.cam.finish ? '' : q.finish;
    if (q.broken !== undefined && q.broken !== null) broken = q.broken === edgesSaid(part.script) ? null : q.broken;
    if (q.job !== undefined) job = q.job;
    if ([q.cam, q.how].some((v) => Object.keys(v || {}).length) || q.script || (q.free || []).length) more = { cam: q.cam || {}, how: q.how || {}, script: q.script || null, free: q.free || [], words: q.words };
    render();
    ctx.changed();
  }
  /** threads that are milled where a tap of the table would do and that takes long: {names, count, minutes, share: of the program}, or null */
  function slowThreads() {
    const slow = rows.filter((r) => r.cut.tap && r.minutes), minutes = slow.reduce((n, r) => n + r.minutes, 0), total = ctx.line().total;
    return minutes > 4 && minutes > 0.3 * total && !choices() ? { names: slow.map((r) => r.cut.thread), count: slow.reduce((n, r) => n + r.cut.n, 0), minutes, total, one: [...new Set(slow.map((r) => r.cut.tool))].filter((n) => { const t = ctx.tools().find((q) => q.tool === n); return t && !(t.profile || {}).flutes; }) } : null;
  }
  /** and tapped instead */
  function tapThem() {
    // by the script's own line for these holes, where there is one, so that the list says the same
    const now = [...holesSaid(part.script)];
    for (const r of rows) if (r.cut.tap) { const mine = now.filter(([, what]) => what.split('|')[0] === r.cut.thread); if (mine.length) for (const [size] of mine) said.set(size, `${r.cut.thread}|machine_tap`); else threads[r.cut.thread] = 'machine_tap'; }
    render();
    ctx.make();
  }
  /** what a speed is typed for */
  const whose = (n) => byOf(ctx.tools().find((t) => t.tool === n) || { tool: n, diameter: ctx.toolSize(n) }, part.cam.material);
  /** the cuts one tool makes, as they are planned now ([{key, kind, group, rpm, feed, minutes}]); none while something else is being changed */
  const madeBy = (tool) => (choices() ? [] : rows.filter((r) => r.cut.tool === tool && !r.cut.skip && r.cut.rpm).map((r) => ({ ...r.cut, minutes: r.minutes || 0 })));
  /** the cut with this G-code line, {title, group, tool}, or null */
  const cutAt = (line) => { const r = rows.find((q) => q.lines.includes(line)); return r ? { title: r.cut.title, group: r.cut.group || '', tool: r.cut.tool } : null; };
  /** speeds for some of the cuts, as if they were typed, and the program made again with them: [{key, rpm, feed}] */
  function speeds(list) {
    for (const { key: k, ...v } of list) { const r = rows.find((q) => q.cut.key === k); if (r) set(r.cut, { ...v, by: whose(r.cut.tool) }); }
    return ctx.make();
  }
  /** the cuts that are left out because somebody said so */
  const leftOut = () => rows.filter((r) => r.cut.skip && (part.cam.over[r.cut.key] || {}).skip).map((r) => sentence(r.cut.title));
  /** and their names */
  const leftKeys = () => rows.filter((r) => r.cut.skip && (part.cam.over[r.cut.key] || {}).skip).map((r) => r.cut.key);
  /** what is chosen and not made yet, or null (next_waiting.js) */
  const waiting = { get: () => (choices() ? { over, threads, said: [...said], finish, broken, free, text, ...(job === undefined ? {} : { job }) } : null), put(v) {
    if (!v) { drop(); return true; }
    if (!rows.length || ctx.busy()) return false;
    over = Object.fromEntries(Object.entries(v.over || {}).filter(([k]) => rows.some((r) => r.cut.key === k)));
    [threads, said, finish, broken, text, job] = [{ ...v.threads }, new Map(v.said || []), v.finish || '', v.broken ?? null, v.text ?? null, v.job];
    free = v.free || '';
    render();
    ctx.changed();
    return true;
  } };
  return { load, render, waiting, openAt, choices, touched, put, leftOut, leftKeys, slowThreads, tapThem, madeBy, cutAt, speeds, get dirty() { return !!choices(); }, /** other ways are being worked out */ get working() { return !!whole && whole.busy; } };
}
