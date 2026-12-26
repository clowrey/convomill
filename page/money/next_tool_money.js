// next_tool_money.js - the money of tools on the page: what each costs (in its form on the Tools page, or for many at once), why a cutter was taken out, what it adds to the
// price of a part, what breaks often, and the month's report. The sums are tool_money.js's, what somebody says is kept by tool_costs.py in shop.json, nowhere else. Only who
// may run the machine gets it at all (/api/shop). Nothing here changes a program by itself: a gentler setting takes a click.
import { longTime } from '../../planner/read-program/next_steps.js';
import { dayWords } from '../run/next_runs.js';
import { worthOf, money, numberIn } from './next_price.js';
import { wordOf } from '../../planner/speeds-and-feeds/part_materials.js';
import { KIND_WORDS } from '../../planner/speeds-and-feeds/machine_time.js';
import { FAILS, WORK_WORDS, actualOf, addCosts, csvOfReport, edgeOfTool, gentler, guessPrice, hasInserts, kindOf, lifeOf, lostOf, moneyFor, reportOf, toOrder, toolsCost, troubleWords, troubles, usageOf, worksOf } from '../../planner/other-ways/tool_money.js';
/** the first second of a month, back: 0: this one, 1: the one before */
export function monthOf(back = 0, now = Date.now()) { const d = new Date(now), a = new Date(d.getFullYear(), d.getMonth() - back, 1), b = new Date(d.getFullYear(), d.getMonth() - back + 1, 1); return { from: a.getTime(), to: b.getTime(), name: a.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) }; }

const list = (some) => (some.length < 2 ? some.join('') : `${some.slice(0, -1).join(', ')} and ${some.at(-1)}`), names = (some, most = 6) => list([...some.slice(0, most).map((n) => `T${n}`), ...(some.length > most ? [`${some.length - most} more`] : [])]);
const plural = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`, mins = (m) => `${m < 10 ? +m.toFixed(1) : Math.round(m)}`;
const FROM = { guess: 'a guess', here: 'as they lasted here', said: 'as you said', good: 'as you said' };

/**
 * ctx: {el, post, say, info, shop(): what /api/shop said last, took(shop), tools(): those of the table in inches, [{tool, diameter, comment, edge}], out(): numbers that are not in the shop, name(n): a tool's words, needs(): Map(tool -> minutes) of the loaded program,
 *  cutsOf(tool): its cuts as they are planned now, cutAt(line): {title, group}, material(), runs(): all of this machine, own(): those of the loaded program as it is now, real(minutes, mark), program(), always(q, words): a speed for good, mine(tool, material, group): [rpm, feed] that somebody has said,
 *  piece(minutes): what one piece has cost by then, or 0, measured(n): its length is known, prices(): shows the Tools page with its prices, redraw(): the list of tools, save(name, text), now(): only for tests}
 */
export function createToolMoney(ctx) {
  const { el } = ctx, costs = () => (ctx.shop() || {}).costs || {}, there = () => !!(ctx.shop() || {}).costs, sign = () => ((ctx.shop() || {}).price || {}).sign || '$', cash = (v) => money(Math.round(v * 100), sign()), now = () => (ctx.now ? ctx.now() : Date.now());
  let quick = false, wanted = [], back = 0, unfolded = false;           // wanted: the tools whose price is asked for, on top of the list
  const button = (text, act, cls = '', title = '') => { const b = el('button', cls, text); b.type = 'button'; b.title = title; b.onclick = act; return b; };
  /** what the sums go by, as it is now */
  function book() { const by = new Map(ctx.tools().map((t) => [t.tool, t])), s = ctx.shop() || {}; return { costs: s.costs || {}, wear: s.wear || {}, tool: (n) => by.get(n) || null }; }
  async function tell(body, words = '') {
    const r = await ctx.post('/api/shop', body);
    if (r.shop) ctx.took(r.shop);
    if (!r.ok) ctx.say(r.message); else if (words || r.message) ctx.info(words || r.message);
    return r.ok;
  }

  // ---------------------------------------------------------------- what a tool costs: fields
  const whole = (v) => Number.isInteger(v);
  function fieldsOf(t, q, short = false) {
    const ins = t ? hasInserts(q) || kindOf(t).made === 'insert' : false;
    return [['new', ins ? 'Its body costs' : 'A new one costs'], ...(ins ? [['insert', 'An insert costs'], ['inserts', 'How many inserts', whole], ['corners', 'Corners of each', whole]] : short ? [] : [['grind', 'A regrind costs'], ['grinds', 'Regrinds it takes', whole]]),
      ['drawer', ins ? 'Inserts in the drawer' : 'In the drawer', whole], ['order', 'Order at', whole]];
  }
  /** one of them: {input, was, wrong(), value()} */
  function field(id, label, value, right = null) {
    const l = el('label', '', label), i = el('input');
    Object.assign(i, { value: value === undefined ? '' : String(value), autocomplete: 'off', inputMode: right ? 'numeric' : 'decimal' });
    i.dataset.id = id;
    l.append(i);
    return { l, i, id, label, value: () => numberIn(i.value), wrong: () => { const v = numberIn(i.value); return Number.isNaN(v) || (v !== null && ((right && !right(v)) || v < 0)); }, changed: () => numberIn(i.value) !== (value === undefined ? null : value) };
  }
  /** In a tool's form; null where nothing is kept. t: null: a new one. -> {box, wrong(): '' or what is wrong, body(n): what to say of it, or null} */
  function form(t) {
    if (!there()) return null;
    const q = (t && (costs().tools || {})[t.tool]) || {}, box = el('details', 'money wide'), b = book(), mine = t && b.tool(t.tool), some = fieldsOf(mine, q).map(([id, label, right]) => field(id, label, q[id], right)), says = el('summary'), lives = [];
    const edge = edgeOfTool(q), typical = mine && edge === null && sign() === '$' ? guessPrice(mine) : null;
    says.textContent = edge === null ? 'What it costs: not said' : `What it costs: ${cash(hasInserts(q) ? q.insert : q.new)}${hasInserts(q) ? ' an insert' : ''}${q.guess ? ', a guess' : ''}${q.drawer === undefined ? '' : `, ${q.drawer} in the drawer`}`;
    box.append(says, ...some.map((f) => f.l));
    if (typical) box.append(button('Put in a typical price', (e) => { for (const f of some) if (typical[f.id] !== undefined && !f.i.value) f.i.value = String(typical[f.id]); e.target.remove(); guessed = true; }, 'quiet', 'By its kind and size. It is marked as a guess until you type your own'));
    let guessed = false;
    for (const f of some) f.i.oninput = () => { guessed = false; };
    if (edge !== null) box.append(el('p', 'dim', `${hasInserts(q) ? `One corner of its ${plural(q.inserts, 'insert')}` : q.grinds ? 'One life, with its regrinds shared out' : 'One life'}: ${cash(edge)}.${q.turn && !hasInserts(q) ? ` This one was reground ${q.turn === 1 ? 'once' : `${q.turn} times`}.` : ''}`));
    if (mine) {
      const w = (b.wear || {})[t.tool] || {}, seen = [...new Set([ctx.material(), ...Object.keys(w.by || {}), ...(b.costs.events || []).filter((e) => e.t === t.tool && !e.gone).map((e) => e.material), ...Object.keys(b.costs.life || {}).filter((k) => k.startsWith(`${t.tool} `)).map((k) => k.split(' ')[1]), 'aluminum', 'steel'].filter(Boolean))].slice(0, 4);
      box.append(el('p', 'dim', 'How many minutes it lasts. Empty: the number that stands there in gray counts'));
      for (const m of seen) for (const work of worksOf(mine)) {
        const l = lifeOf(b, t.tool, m, work), f = field(`${t.tool} ${m} ${work}`, `In ${wordOf(m)}${work === 'hole' ? '' : `, ${WORK_WORDS[work]}`}`, (b.costs.life || {})[`${t.tool} ${m} ${work}`]);
        f.i.placeholder = String(Math.round(l.minutes));
        f.i.title = `${Math.round(l.minutes)} minutes: ${FROM[l.from]}`;
        lives.push(f);
        box.append(f.l);
      }
    }
    return { box, wrong() { const bad = [...some, ...lives].find((f) => f.wrong()); return bad ? `${bad.label}: type a number, or nothing` : ''; },
      body(n) {
        // (with another cutter typed in the same form the service has just forgotten what the old one cost: all that stands here is said)
        const tools = Object.fromEntries(some.filter((f) => f.changed() || f.value() !== null).map((f) => [f.id, f.value()])), life = Object.fromEntries(lives.filter((f) => f.changed() || f.value() !== null).map((f) => [f.id.replace(/^\d+/, String(n)), f.value()]));
        if (![...some, ...lives].some((f) => f.changed() || f.value() !== null)) return null;
        return { action: 'costs', tools: { [n]: { ...tools, ...(guessed || (q.guess && !some.some((f) => ['new', 'insert', 'grind'].includes(f.id) && f.changed())) ? { guess: true } : {}) } }, life };
      } };
  }
  async function save(n, f) { const body = f && f.body(n); return body ? tell(body) : true; }

  /** under a tool of the list: with Prices on, the few fields to fill for many at once; else what is to be ordered, and what breaks often */
  function row(t) {
    if (!there()) return [];
    const b = book(), mine = b.tool(t.tool), q = (b.costs.tools || {})[t.tool] || {}, out = [];
    if (!mine) return [];
    if (quick) {
      const p = el('div', 'quick');
      for (const [id, label, right] of fieldsOf(mine, q, true)) {
        const f = field(id, label, q[id], right);
        f.i.setAttribute('aria-label', `T${t.tool}: ${label}`);
        let was = q[id] === undefined ? null : q[id];
        f.i.onchange = async () => { const v = f.value(); f.i.classList.toggle('bad', f.wrong()); if (f.wrong() || v === was) return; was = v; if (await tell({ action: 'costs', tools: { [t.tool]: { [id]: v } } }) && ['new', 'insert'].includes(id)) { const g = p.querySelector('.guess'); if (g) g.remove(); } };
        f.i.onfocus = () => f.i.select();
        // Enter: the same field of the next tool
        f.i.onkeydown = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const all = [...(p.parentNode || p).querySelectorAll(`.quick [data-id="${id}"]`)], next = all[all.indexOf(f.i) + 1]; if (next) next.focus(); else f.i.blur(); };
        p.append(f.l);
      }
      if (q.guess) p.append(el('em', 'guess', 'a guess'));
      return [p];
    }
    const o = toOrder(b).find((x) => x.tool === t.tool);
    if (o) out.push(el('p', 'dim wear', `Order it: ${o.drawer ? `${o.drawer} left in the drawer` : 'none left in the drawer'}`));
    for (const x of troubles(b)) if (x.tool === t.tool) out.push(trouble(x));
    return out;
  }
  /** what breaks often, with a gentler setting to try */
  function trouble(x) {
    const p = el('p', 'verdict next', `${troubleWords(x)}. `), next = x.group && x.material ? gentler(x.group, ctx.mine(x.tool, x.material, x.group) || [0, 0]) : null, tap = x.group === 'tap';
    if (!next) { p.append(el('span', '', x.group && x.material ? 'It is slow already: try a stouter one, let it stick out less, or cut less deep.' : 'Try a stouter one, let it stick out less, or a lower feed.')); return p; }
    const whom = `T${x.tool} in ${wordOf(x.material)}${KIND_WORDS[x.group] ? `, ${KIND_WORDS[x.group]}` : ''}`;
    p.append(button(`Try ${Math.round((tap ? next.rpm : next.feed) * 100)} % of its ${tap ? 'speed' : 'feed'}`, async () => { if (await ctx.always({ tool: x.tool, material: x.material, group: x.group, ...next }, whom) !== false) await tell({ action: 'costs', tried: `${x.tool} ${x.material}` }, `New programs take that for ${whom}. Make the program again to use it`); }, '', `For new programs, with ${whom}. The planned one is 100 %`));
    return p;
  }
  /** the bar over the list while many are filled in */
  function bar() {
    if (!there() || !quick) return [];
    const b = book(), out = new Set(ctx.out()), bare = ctx.tools().filter((t) => !out.has(t.tool) && edgeOfTool((b.costs.tools || {})[t.tool] || {}) === null).map((t) => [t.tool, guessPrice(t)]).filter(([, g]) => g), d = el('div', 'bar');
    d.append(el('span', 'dim grow', 'Enter goes to the next tool'));
    if (bare.length && sign() === '$') d.append(button(`Typical prices for ${plural(bare.length, 'tool')} without one`, () => tell({ action: 'costs', tools: Object.fromEntries(bare.map(([n, g]) => [n, { ...g, guess: true }])) }, `${plural(bare.length, 'price')} put in. They are guesses by kind and size: type your own over them`).then(() => ctx.redraw()), '', 'In dollars, by kind and size, marked as guesses'));
    const some = wanted.map((n) => ctx.tools().find((t) => t.tool === n)).filter(Boolean).slice(0, 20);
    return [d, ...some.flatMap((t) => [el('p', 'for', `T${t.tool} ${ctx.name(t.tool)}`), ...row(t)])];
  }

  // ---------------------------------------------------------------- a cutter is taken out
  /** Why is it taken out? A few buttons, and for one that broke what else it cost. run: the run it broke in, or null; done(): it is said */
  function why(n, done = () => {}, run = null) {
    const box = el('div', 'why'), b = book(), t = b.tool(n), q = (b.costs.tools || {})[n] || {}, ins = hasInserts(q) || (!!t && kindOf(t).made === 'insert');
    if (!run) run = ctx.runs().find((r) => r.tool === n && r.ended !== 'finished' && now() / 1000 - r.end < 86400 && !(b.costs.events || []).some((e) => e.run === r.id)) || null;
    const send = async (reason, more = {}) => {
      const at = run && FAILS.has(reason) ? { run: run.id, program: run.program, line: run.line || 0, ...(ctx.own().some((r) => r.id === run.id) ? (({ title = '', group = '' }) => ({ cut: title, group }))(ctx.cutAt(run.ngc) || {}) : {}), material: run.material || '' } : { material: reason === 'new' ? '' : ctx.material() || '' };
      if (await tell({ action: 'new', tool: n, ...(reason === 'new' ? {} : { why: reason }), ...at, ...more })) done();
    };
    const ground = el('input'), sharp = el('label', '', '');
    ground.type = 'checkbox';
    sharp.append(ground, el('span', '', 'The same one, reground'));
    function fails(reason) {
      const rows = [el('p', '', run ? `T${n} ${reason === 'broken' ? 'broke' : 'chipped'} in ${run.program.replace(/\.[^.]*$/, '')}${run.line ? `, line ${run.line}` : ''}.` : `T${n} ${reason === 'broken' ? 'broke' : 'chipped'}.`)], tick = (text) => { const l = el('label', ''), i = el('input'); i.type = 'checkbox'; l.append(i, el('span', '', text)); rows.push(l); return i; };
      const body = ins && reason === 'broken' ? tick('The body is gone, too') : null, scrap = tick('The piece is scrap'), cost = el('input'), worth = run ? ctx.piece(run.cut + run.held) : 0, l = el('label', 'num'), lost = el('p', 'dim');
      Object.assign(cost, { value: worth > 0 ? (Math.round(worth * 100) / 100).toFixed(2) : '', inputMode: 'decimal', autocomplete: 'off' });
      cost.setAttribute('aria-label', 'What the piece had cost');
      l.append('It had cost', cost);
      l.hidden = true;
      const say = () => { const v = lostOf(b, n, reason, { body: !!body && body.checked }), known = edgeOfTool(q) !== null; lost.textContent = known ? `Lost with the cutter: ${cash(v)}, over what its cutting was reckoned at.` : `What T${n} costs is not said: only that it ${reason === 'broken' ? 'broke' : 'chipped'} is written down.`; };
      scrap.onchange = () => { l.hidden = !scrap.checked; };
      if (body) body.onchange = say;
      say();
      const keep = button('A new one is in', () => { const v = scrap.checked ? numberIn(cost.value) : 0; if (Number.isNaN(v)) { ctx.say('What the piece had cost: type a number, or nothing'); return; } send(reason, { cost: Math.round(100 * lostOf(b, n, reason, { body: !!body && body.checked })) / 100, scrap: v || 0, ...(body && body.checked ? { body: true } : {}) }); }, 'solid');
      const end = el('div', 'extras');
      end.append(keep, button('Back', begin, 'quiet'));
      box.replaceChildren(...rows, l, lost, end);
    }
    function begin() {
      const all = el('div', 'extras'), ins1 = ins ? 'The next corner or a new set is in' : `What was wrong with the old T${n}?`;
      all.append(button('Worn', () => send('worn', ground.checked ? { ground: true } : {}), '', 'It did its work. How long it lasted corrects how long the next ones are reckoned to last'), button('Chipped', () => fails('chipped')), button('Broken', () => fails('broken')), button('Nothing, just a new one', () => send('new', ground.checked ? { ground: true } : {}), 'quiet'));
      box.replaceChildren(el('p', 'dim', `${ins1}${ins ? `: what was wrong with the old one?` : ''} Its minutes start at 0${ctx.measured(n) ? ', and its length has to be set again' : ''}.`), all, ...(ins ? [] : [sharp]));
    }
    begin();
    return box;
  }
  /** under a run that was stopped: did its tool break? null: nothing to ask */
  function broke(run) {
    if (!run || !there() || !(ctx.shop() || {}).wear || !(run.tool > 0) || !/^(stopped|estop)$/.test(run.ended) || now() / 1000 - run.end > 7 * 86400 || (costs().events || []).some((e) => e.run === run.id) || !book().tool(run.tool)) return null;
    const p = el('div', 'broke'), b = button(`T${run.tool} broke or chipped`, () => p.replaceChildren(why(run.tool, () => p.remove(), run)), 'quiet', 'It is written down with what it cost, and counted for later jobs');
    p.append(b);
    return p;
  }

  // ---------------------------------------------------------------- in the price of a part
  /** the cutters of one go of a program, open or not. work: of sideWork() (next_price.js), material: what it is cut from */
  const cost = (work, material) => (there() ? toolsCost(book(), usageOf(work.needs, (n) => work.kinds.get(n) || [], (m) => ctx.real(m, work.mark)), material, { usual: worthOf(sign()) }) : null);
  /** what the line "Tools" is made of. sides: [[cost, how often]]; many: parts wanted. -> elements */
  function rows(sides, many) {
    const c = addCosts(sides), out = [], b = book(), allGuess = c.rows.every((r) => r.edge === null || (r.guess && r.work.every((w) => w.from === 'guess')));
    if (!c.rows.length) return [];
    const d = el('details', 'price-tools'), t = el('table', 'price-of'), line = (text, sum, title = '') => { const r = el('tr'); r.title = title; r.append(el('td', '', text), el('td', '', sum)); t.append(r); };
    d.open = unfolded;
    d.ontoggle = () => { unfolded = d.open; };
    for (const r of c.rows) {
      if (r.edge === null) continue;
      line(`T${r.tool} ${ctx.name(r.tool)}: ${r.work.map((w) => `${mins(w.minutes)} of ${Math.round(w.life)} min${r.work.length > 1 || w.work !== 'hole' ? ` ${WORK_WORDS[w.work]}` : ''}`).join(', ')}, at ${cash(r.edge)}${r.guess && !allGuess ? ' (a guess)' : ''}`, cash(r.sum), r.work.map((w) => `${WORK_WORDS[w.work]}: ${Math.round(w.life)} minutes, ${FROM[w.from]}`).join('\n'));
      if (r.broke && r.broke.share > 0) line(`T${r.tool} broke or chipped ${plural(r.broke.n, 'time')} in ${plural(Math.max(1, Math.round(r.broke.minutes)), 'minute')} here, ${cash(r.broke.sum)} in all: a share of that`, cash(r.broke.share), 'By the minute, over what it has cut in this material and one life more');
    }
    d.append(el('summary', '', 'What the tools are made of'), t);
    if (t.childElementCount) out.push(d);
    if (c.unknown.length) { const p = el('p', 'dim', `Not in it: what ${names(c.unknown)} cost${c.unknown.length > 1 ? '' : 's'} is not said. `); p.append(button('Say it', () => { quick = true; wanted = c.unknown; ctx.prices(); }, 'quiet')); out.push(p); }
    if (c.guess) out.push(el('p', 'dim', allGuess ? 'What tools cost and how long they last: usual numbers. Your own go on the Tools page.' : 'How long tools last, or what they cost, is partly a guess.'));
    const real = actualOf(b, ctx.own(), ctx.material() || ''), here = sides.find(([q]) => q && q.here), plan = here ? here[0].wear : 0;
    if (real && plan > 0) out.push(el('p', 'dim', `Tools in one run of this program: ${cash(plan)} planned, ${cash(real.each)} in ${real.n > 1 ? `the last ${real.n} runs` : 'the last run'}${real.broke ? `, and ${cash(real.broke)} lost with what broke` : ''}.`));
    for (const x of troubles(b)) if (c.rows.some((r) => r.tool === x.tool) && x.material === ctx.material()) out.push(trouble(x));
    return out;
  }

  // ---------------------------------------------------------------- the month
  function render(into) {
    const b = book(), m = monthOf(back, now()), runs = ctx.runs(), rep = reportOf(b, runs, m.from, m.to), orders = toOrder(b), out = [], pick = el('div', 'extras');
    for (const [k, text] of [[0, 'This month'], [1, 'Last month']]) { const q = button(text, () => { back = k; render(into); }, back === k ? 'on' : 'quiet'); q.setAttribute('aria-pressed', String(back === k)); pick.append(q); }
    out.push(pick);
    const table = (heads, lines) => { const t = el('table', 'runs costs'), r = (tag, cells) => { const x = el('tr'); x.append(...cells.map((c) => { const y = el(tag); y.append(c); return y; })); return x; }; t.append(r('th', heads), ...lines.map((c) => r('td', c))); return t; };
    out.push(el('p', 'price-one', cash(rep.sum)), el('p', 'dim', `${m.name}: ${cash(rep.wear)} worn${rep.broke ? `, ${cash(rep.broke)} broken` : ''}${rep.guess ? '. Partly by guesses' : ''}.`));
    if (rep.unknown.length) { const p = el('p', 'dim', `Not in it: ${names(rep.unknown)}, whose price nobody has said. `); p.append(button('Say it', () => { quick = true; wanted = rep.unknown; ctx.prices(); }, 'quiet')); out.push(p); }
    if (rep.short) out.push(el('p', 'dim', 'The list of runs does not go back to the beginning of that month: what was cut before is not in it.'));
    if (orders.length) out.push(el('h3', '', 'To order'), ...orders.map((o) => el('p', '', `T${o.tool} ${ctx.name(o.tool)}: ${o.drawer} ${o.inserts ? 'inserts ' : ''}left, order at ${o.order}`)));
    for (const x of troubles(b)) out.push(trouble(x));
    if (rep.tools.length) out.push(el('h3', '', 'By tool'), table(['Tool', 'Cut', 'Worn', 'Broken', 'In all'], rep.tools.map((q) => [`T${q.tool} ${b.tool(q.tool) ? ctx.name(q.tool) : 'not in the table now'}`, longTime(q.minutes), rep.unknown.includes(q.tool) ? 'not said' : cash(q.wear), q.n ? `${q.n} × ${cash(q.broke)}`.replace(/^1 × /, '') : '', cash(q.sum)])));
    if (rep.jobs.length) out.push(el('h3', '', 'By job'), table(['Job', 'Runs', 'Worn', 'Broken', 'In all'], rep.jobs.map((q) => [q.name, String(q.runs), cash(q.wear), q.broke ? cash(q.broke) : '', cash(q.sum)])));
    if (!rep.tools.length) out.push(el('p', 'dim', 'Nothing was cut in that month'));
    const taken = (b.costs.events || []).filter((e) => e.id >= m.from && e.id < m.to).reverse().slice(0, 60);
    if (taken.length) out.push(el('h3', '', 'Taken out'), table(['Tool', 'When', 'Why', 'Lost', ''], taken.map((e) => [`T${e.t}`, dayWords(e.id / 1000, now()), [{ new: 'A new one', worn: e.ground ? 'Reground' : 'Worn', chipped: 'Chipped', broken: 'Broken' }[e.why], [e.program ? e.program.replace(/\.[^.]*$/, '') : '', e.line ? `line ${e.line}` : '', e.cut || '', e.material ? wordOf(e.material) : ''].filter(Boolean).join(', ')].filter(Boolean).join(': '), (e.cost || 0) + (e.scrap || 0) ? `${cash((e.cost || 0) + (e.scrap || 0))}${e.scrap ? ', with the piece' : ''}` : '', button('Not so', async () => { if (await tell({ action: 'drop', id: e.id }, `T${e.t}: that is taken back. Its minutes stay as they are`)) render(into); }, 'quiet', 'It was written down by mistake')])));
    into.replaceChildren(...out);
  }
  const csv = () => { const m = monthOf(back, now()), b = book(); return csvOfReport(reportOf(b, ctx.runs(), m.from, m.to), toOrder(b), (n) => (b.tool(n) ? ctx.name(n) : ''), m.name); };

  return {
    form, save, row, bar, why, broke, cost, rows, render, csv,
    /** what goes along to where whole ways are worked out, or null */
    ways(material = ctx.material() || '') { const hour = ((ctx.shop() || {}).price || {}).hour, out = new Set(ctx.out()); return there() && hour !== undefined ? moneyFor(book(), hour, material, ctx.tools().filter((t) => !out.has(t.tool)).map((t) => t.tool)) : null; },
    cash,
    /** the planned minutes of each tool by the kind of work, kept with the run that starts now: how fast it wears */
    work() { const out = {}; for (const u of usageOf(ctx.needs(), ctx.cutsOf)) if (u.group) (out[u.tool] = out[u.tool] || {})[u.group] = +u.minutes.toFixed(3); return out; },
    /** This shop: programs are chosen by their time or by what they cost */
    get byCost() { return costs().by === 'cost'; },
    choose: (by) => tell({ action: 'costs', by }, by ? 'New programs are chosen by what they cost, where the hour and the tools have a price' : 'New programs are chosen by their time'),
    get quick() { return quick; }, set quick(v) { quick = v; if (!v) wanted = []; }, get any() { return there(); },
    /** a field of the list is being typed in: it is not drawn anew under the fingers */
    busy: () => quick && !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('.quick')),
  };
}
