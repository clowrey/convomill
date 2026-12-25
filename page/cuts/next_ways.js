// next_ways.js - "Ways to make it" on the page, a few rows over the list of cuts: with a drill for each size of hole, with one end mill for all, with the fewest tool
// changes, with the quickest cutting. Each is a whole program that is there already (part_ways.js, worked out by ways_worker.js once the program is loaded), so one press takes it. Under them
// all plain holes at once: a drill for each, or all with one end mill. The box is this module's own and can stand anywhere: createWays() gives it as box.
// Nothing is shown when there is no real choice. It never works beside a program that runs, and ends the moment one starts.
import { holesAtOnce } from '../../planner/other-ways/part_ways.js';

const LONG = 60000;          // how long the first planning may take before it is given up: nobody has asked for it
const low = (s) => s.charAt(0).toLowerCase() + s.slice(1), up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** minutes as somebody says them */
export const minutesSaid = (m) => (m < 0.95 ? `${Math.max(5, Math.round(m * 12) * 5)} s` : m < 9.95 ? `${+m.toFixed(1)} min` : m < 89.5 ? `${Math.round(m)} min` : `${Math.floor(Math.round(m) / 60)} h ${Math.round(m) % 60} min`);
/** a row's words: {name, says, worse} */
export function wayWords(r) {
  const n = (k, one) => `${k} ${one}${k === 1 ? '' : 's'}`;
  return { name: r.same.length ? `${r.name}: ${r.same.map(low).join(', ')}` : r.name, says: [n(r.tools, 'tool'), n(r.changes, 'tool change'), `${minutesSaid(r.cutting)} cutting`, ...(r.fetch ? [`${minutesSaid(r.fetch)} to fetch tools`] : []), ...(r.better ? [r.better] : [])].join(', '), worse: r.worse ? up(r.worse) : '' };
}
/** what a program is planned with, as text, without which of these ways it is: two that are the same give the same program */
export const wishOf = (o) => JSON.stringify({ ...o, way: '', whole: '', begin: '', tools: (o.tools || []).map((t) => [t.tool, t.diameter, t.comment, t.level]) });
/** The same of a program that was just made and of what the loaded one would be made with now: alike, and it is that one. What only the making had to know is left out: how it was cut before, its name, what was shown meanwhile */
const plainWish = (o) => { const { was, show, clock, leave, name, ...rest } = o; return JSON.stringify(Object.entries(JSON.parse(wishOf(rest))).filter(([, v]) => v !== null && v !== '' && v !== false).sort(([a], [b]) => (a < b ? -1 : 1))); };
let last = null;
/** the program that the page has made for this part with these wishes: it need not be planned a second time to hold others against it (ways_worker.js) */
export const madeJust = (part, o, made) => { last = made && made.ok && made.clock ? { shape: shapeOf(part), wish: plainWish(o), way: made.way || o.way || '', made } : null; };
const shapeOf = (part) => JSON.stringify([part.volume, part.bounds, part.setups, part.holding, part.threads, part.reams, part.faces.length, part.tris.length]);
export const wasMade = (part, o) => (last && last.wish === plainWish(o) && last.way === (o.way || '') && last.shape === shapeOf(part) ? last.made : null);

/**
 * ctx: {el, program(): which one is loaded and what it is made with, as text ('': none that has ways), asked(live) -> {part, o, ...} that the program would be made with now, or null, waits(): null when it may work, else why not, later(): something else is being worked out: not begun now,
 *   gentle(): it is the machine's own computer, takes(): minutes of the loaded program on the time line, 0: not known, changed(): something is changed in the list and not made yet, take(way, made, wish): makes it the program, toolName(n), tools(): those in the shop, in inches, holes(): the list's cuts, money(): moneyFor() of tool_money.js or null, words(money): '$12.40',
 *   pick(over): these tools for these cuts, worker(): for tests}
 */
export function createWays(ctx) {
  // (with other prices the ways are looked at anew: another one may be the cheapest)
  const program = () => { const p = ctx.program(), m = p && ctx.money ? ctx.money() : null; return m ? `${p}\n${JSON.stringify(m)}` : p; };
  const { el } = ctx, box = el('div', 'mways'), kept = new Map();          // kept: a program -> {rows, done, wish, off: it can't be worked out}
  let work = null, tid = 0, none = false, ids = 0, drawn = '', open = true;
  function stop() { if (work && work.worker) work.worker.terminate(); work = null; }
  function begin(key) {
    const mine = work = { id: (ids += 1), key, began: Date.now(), heard: false, worker: null }, live = () => work === mine, here = { rows: [], done: false, wish: '', off: false };
    kept.set(key, here);
    // (the last few: somebody goes back and forth between two of them)
    for (const k of [...kept.keys()].slice(0, -6)) kept.delete(k);
    const failed = () => { here.off = true; stop(); draw(); };
    Promise.resolve(ctx.asked(live)).then((got) => {
      if (!live()) return;
      if (!got || got.o.nest) { failed(); return; }
      here.wish = wishOf(got.o);
      let w;
      try { w = ctx.worker ? ctx.worker() : new Worker(new URL('../../planner/background/ways_worker.js', import.meta.url), { type: 'module' }); } catch { none = true; failed(); return; }
      Object.assign(mine, { worker: w, began: Date.now() });
      w.onerror = () => { if (live()) failed(); };
      w.onmessage = ({ data }) => {
        if (!live() || data.id !== mine.id) return;
        mine.heard = true;
        if (data.error) { failed(); return; }
        if (data.rows) here.rows = data.rows.map((r) => (r.made.room && got.fits && got.fits(r.made.room) ? null : r)).filter(Boolean);
        if (data.done) { here.done = true; stop(); }
        draw();
      };
      w.postMessage({ id: mine.id, part: got.part, o: got.o, made: wasMade(got.part, got.o), gentle: !!ctx.gentle(), ...(ctx.money ? { money: ctx.money() } : {}) });
    }).catch((e) => { console.warn('ways:', e); if (live()) failed(); });
  }
  /** begins, goes on or stops, by what is loaded and whether it may work */
  function tick() {
    clearTimeout(tid);
    const key = open && box.isConnected ? program() : '', here = kept.get(key), may = ctx.waits() === null;
    if (work && (work.key !== key || !may)) { if (!(kept.get(work.key) || {}).done) kept.delete(work.key); stop(); }
    if (work && work.worker && !work.heard && Date.now() - work.began > LONG) { kept.get(work.key).off = true; stop(); }
    if (key && may && !here && !work && !none && !ctx.changed() && !(ctx.later && ctx.later())) begin(key);
    if (key !== drawn) draw();
    if (box.isConnected) tid = setTimeout(tick, 700);
  }
  /** the rows as they are said: the program that is there takes what its time line says, on this machine, and the others, which were reckoned together with it, change by as much */
  function asTimed(rows) {
    const now = rows.find((r) => r.now), real = now && now.cutting > 0 && ctx.takes && ctx.takes() > 0 ? ctx.takes() / now.cutting : 1;
    return rows.map((r) => ({ ...r, cutting: r.cutting * real, total: r.total + r.cutting * (real - 1) }));
  }
  function wayRow(r, here) {
    const { name, says, worse } = wayWords(r), b = el('button', `way${r.now ? ' on' : ''}`), what = el('span', 'what'), em = el('em', '', says);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(!!r.now));
    b.disabled = !r.now && (ctx.changed() || ctx.waits() !== null);
    if (worse) em.append('. ', el('span', 'warn', worse));
    what.append(el('b', '', name), em);
    if (r.money && ctx.words) { em.append(`, ${ctx.words(r.money.time + r.money.tools)}`); em.title = `One go: ${ctx.words(r.money.time)} of time, ${ctx.words(r.money.tools)} of cutters. By the lives and prices that somebody has said, or plain guesses, not by what is worn today`; }
    b.append(el('i'), what, el('span', 'time', minutesSaid(r.total)));
    b.onclick = () => { if (!r.now) ctx.take(r.way, r.made, here.wish); };
    return b;
  }
  function holesRow() {
    const h = holesAtOnce(ctx.holes(), ctx.tools());
    if (!h) return null;
    const row = el('div', 'size'), pick = el('select'), list = [...(h.now === '' ? [['', 'As the program has them']] : []), ...(h.drills ? [['drills', 'A drill for each size']] : []), ...h.mills.map((m) => [String(m.tool), `All with T${m.tool} ${ctx.toolName(m.tool)}${m.exact ? '' : ', a little less exact'}`])];
    // (made with one that is not among the few that are shown)
    if (h.now && !list.some(([v]) => v === String(h.now))) list.unshift([String(h.now), `All with T${h.now} ${ctx.toolName(h.now)}`]);
    pick.setAttribute('aria-label', 'All plain holes');
    pick.append(...list.map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; }));
    pick.value = String(h.now);
    pick.onchange = () => { const over = pick.value === 'drills' ? h.drills : (h.mills.find((m) => String(m.tool) === pick.value) || {}).over; ctx.pick(over || null); };
    // (the list under it has each step of a hole by itself: the wide ones are not counted here)
    row.append(el('span', '', `All ${h.n} plain holes${ctx.holes().some((c) => !c.skip && /^COUNTERBORE\b/.test(c.title || '')) ? ', not the counterbores' : ''}`), pick);
    return row;
  }
  function draw() {
    const key = program(), here = kept.get(key), out = [], holes = key ? holesRow() : null;
    drawn = key;
    if (here && here.rows.length > 1) {
      const rows = el('div', 'ways');
      rows.setAttribute('role', 'radiogroup');
      rows.setAttribute('aria-label', 'Ways to make it');
      rows.append(...asTimed(here.rows).map((r) => wayRow(r, here)));
      out.push(el('h3', '', 'Ways to make it'), rows);
    }
    if (holes) out.push(holes);
    box.replaceChildren(...out);
    box.hidden = !out.length;
  }
  return { box, /** after the list was drawn; on: may it work now */ look(on = true) { open = on; draw(); clearTimeout(tid); tid = setTimeout(tick, 0); }, get busy() { return !!work; }, get rows() { return (kept.get(program()) || { rows: [] }).rows; } };
}
