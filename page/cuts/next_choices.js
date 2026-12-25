// next_choices.js - the tools an open cut could be made with (next_cuts.js), a line for each: what it is, and what it would mean for the whole job:
// "2 min longer, one tool change less". The program that is there was planned without any of this. What the lines say is worked out only when
// somebody opens a cut, one tool after the other, beside the page (try_worker.js, part_try.js), and thrown away when the cut is closed, another
// one is opened, or the program is made. It never runs beside a program that runs: this page may be open on the machine's own computer. There it is
// one thread that rests as long as it works, and it is ended the moment a program starts.
import { toolUse } from '../../planner/part_cam.js';
import { parseToolCommentProfile } from '../../planner/tools/tool_comment.js';

/** the lines at most, the tool that is in use now among them; how long the first planning may take before somebody is asked; and tools
 *  from here on have no number yet */
const MOST = 5, LONG = 25000, NO_NUMBER = 10000;
const useOf = (t) => toolUse(t.profile ? t : { ...t, profile: parseToolCommentProfile(t.comment, t.diameter) });

/** The few tools that are shown for a cut: the one it has now first. cut: a row of the program's list, tools: [{tool, diameter, comment, profile}] in inches,
 *  those that are in the shop. The planner says which are as good (cut.options, the best first); a program from before it did that has all that
 *  can be picked: of these the ones of the same kind, nearest in size, and no two that are nearly the same */
export function fewOf(cut, tools, most = MOST) {
  const by = new Map(tools.map((t) => [t.tool, t])), can = (n) => n !== cut.tool && n < NO_NUMBER && by.has(n), now = by.get(cut.tool);
  if (Array.isArray(cut.options)) return [cut.tool, ...cut.options.filter(can)].slice(0, most);
  if (!now) return [cut.tool, ...(cut.choices || []).filter(can)].filter(Boolean).slice(0, most);
  const kind = useOf(now), off = (t) => Math.abs(Math.log(t.diameter / now.diameter)), all = (cut.choices || []).filter(can).map((n) => by.get(n)).filter((t) => useOf(t) === kind).sort((a, b) => off(a) - off(b) || a.tool - b.tool);
  const some = [now], apart = (t) => some.every((q) => Math.abs(Math.log(t.diameter / q.diameter)) > 0.08);
  for (const t of all) if (some.length < most && apart(t)) some.push(t);
  for (const t of all) if (some.length < most && !some.includes(t)) some.push(t);
  return [cut.tool, ...some.slice(1).sort((a, b) => a.diameter - b.diameter || a.tool - b.tool).map((t) => t.tool)];
}

/** minutes more or less, as somebody says it */
export function timeWords(m) {
  const a = Math.abs(m), t = a < 0.95 ? `${Math.max(10, Math.round(a * 6) * 10)} s` : a < 2.75 ? `${Math.round(a * 2) / 2} min` : a < 89.5 ? `${Math.round(a)} min` : `${Math.floor(Math.round(a) / 60)} h ${Math.round(a) % 60} min`;
  return a < 0.12 ? 'as quick' : m > 0 ? `${t} longer` : `saves ${t}`;
}
/** what a tool would do to the job, for its line: {says, worse}. r: one of tryTools()'s */
export function wordsOf(r) {
  if (r.failed) return { says: 'Not known', worse: '' };
  if (r.no) return { says: '', worse: `Not with this one${r.worse ? `: ${r.worse}` : ''}` };
  const n = r.by ? r.by.changes : 0, k = Math.abs(n), change = !n ? '' : n < 0 ? `${k === 1 ? 'one tool change' : `${k} tool changes`} less` : k === 1 ? 'one more tool change' : `${k} more tool changes`, far = r.by && r.by.fetch > 0 ? `${Math.round(r.by.fetch)} min to fetch it counted in` : '';
  const says = [timeWords(r.total), change, far, r.better].filter(Boolean).join(', '), up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return { says: up(says), worse: r.worse ? up(r.worse) : '' };
}

/**
 * ctx: {el, colour(tool), toolName(n), tools(): those in the shop, in inches, state(key): all that is changed now but for this cut, as text ('' when nothing is),
 *   program(): which one is loaded and what it is made with (its material), as text, asked often, asked(key, live): {part, of: its script, o, fits(room)} that the program would be made with now, that cut as it is in the program; null: not to be had,
 *   text(): the program's G-code, where it is a program of its own, waits(): null when it may work, else why not, in words or '', gentle(): it is the machine's own computer, pick(cut, n): somebody wants this one,
 *   more(cut, all, now): today's list of every tool, short: {may(n), keep(n)} and job: {may(n), has(n), set(n, on)}: the two things to do with a tool that was chosen, worker(): for tests}
 */
export function createChoices(ctx) {
  const { el } = ctx, all1 = (cut) => cut.like || [cut.key];          // (cut.like: the keys of all that are changed together with it)
  let kept = new Map();      // the state and the cut -> {all: Map(tool -> what it would do), long: that would take a while, wrong: it can't be worked out}
  let bases = new Map();     // the state -> the job as it is now (jobOf())
  let of = '', table = null; // what all of that is for
  let shown = null;          // {cut, key, base, says: Map(tool -> its words), foot, tools}
  let next = null;           // the same, as it was drawn last
  let work = null;           // {id, key, began, heard, worker}: what is being worked out
  let spare = null;          // {worker, part}: a worker that has nothing to do, and the part it has
  let ids = 0, tid = 0, sleep = 0, others = '';
  let none = false, sure = false;          // this browser can't work beside the page; somebody wants it also when it takes long

  /** ends what is being worked out, at once */
  function stop() {
    if (work && work.worker) work.worker.terminate();
    work = null;
  }
  function rest() { clearTimeout(sleep); if (spare) spare.worker.terminate(); spare = null; }
  function fresh() {
    const now = ctx.program(), tools = ctx.tools();
    if (now === of && tools === table) return;
    [of, table] = [now, tools];
    stop();
    rest();
    kept = new Map();
    bases = new Map();
    sure = false;
  }
  const at = (key) => { if (!kept.has(key)) kept.set(key, { all: new Map() }); return kept.get(key); };

  function begin(q, need) {
    const here = at(q.key), mine = work = { id: (ids += 1), key: q.key, began: Date.now(), heard: false, worker: null }, live = () => work === mine;
    // (what a program that starts breaks off is no failure: it is asked for again when that has ended)
    const failed = () => { here.wrong = ctx.waits() === null; stop(); tell(); };
    Promise.resolve(ctx.asked(q.cut.key, live)).then((got) => {
      if (!live()) return;
      if (!got) { failed(); return; }
      const had = spare && spare.part === got.of ? spare.worker : null;
      if (!had) rest();
      clearTimeout(sleep);
      spare = null;
      let w = had;
      if (!w) try { w = ctx.worker ? ctx.worker() : new Worker(new URL('../../planner/background/try_worker.js', import.meta.url), { type: 'module' }); } catch { none = true; stop(); tell(); return; }
      Object.assign(mine, { worker: w, began: Date.now() });
      w.onerror = () => { none = !mine.heard && !had; if (live()) failed(); };
      w.onmessage = ({ data }) => {
        if (!live() || data.id !== mine.id) return;
        mine.heard = true;
        if (data.now) { bases.set(q.base, data.now); if (!data.now.ok) here.wrong = true; }
        // (many of them can be too much for the machine with a wider cutter between them: "Make it" refuses that, too)
        if (data.one) { here.all.set(data.one.tool, !data.one.no && data.one.room && got.fits && got.fits(data.one.room) ? { ...data.one, no: true, worse: 'so many are too big for this machine then' } : data.one); tell(); }
        if (data.error) { failed(); return; }
        if (!data.done) return;
        // (the job can't be made as it is, and that was known: it is not asked for again and again)
        if (need.some((n) => !here.all.has(n))) here.wrong = true;
        work = null;
        spare = { worker: w, part: got.of };
        sleep = setTimeout(rest, 60000);
        tell();
        tick();
      };
      const now = bases.get(q.base);
      w.postMessage({ id: mine.id, ...(had ? {} : { part: got.part }), o: { ...got.o, ...(now ? { now } : {}) }, key: q.cut.like || q.cut.key, tools: need, text: q.base || !ctx.text ? '' : ctx.text(), gentle: !!ctx.gentle() });
    }).catch((e) => { console.warn('other tools:', e); if (live()) failed(); });
  }
  /** begins, goes on or stops, by what is open now and whether it may work */
  function tick() {
    clearTimeout(tid);
    // (another material or tool table: nothing is drawn for that by itself)
    if (shown) fresh();
    if (!shown || none) { stop(); rest(); tell(); return; }
    const here = at(shown.key), why = ctx.waits(), need = shown.tools.filter((n) => n !== shown.cut.tool && !here.all.has(n)), on = work && work.key === shown.key;
    if (work && (!on || why !== null)) stop();
    if (why !== null) rest();
    // (a part with very many round faces: nobody has asked for minutes of work)
    if (work && work.worker && !work.heard && !sure && Date.now() - work.began > LONG) { here.long = true; stop(); }
    if (why === null && !work && need.length && !here.wrong && !here.long) begin(shown, need);
    tell();
    tid = setTimeout(tick, work ? 200 : 600);
  }
  /** the words that are known by now, into the lines that are there */
  function tell() {
    if (!shown) return;
    const here = at(shown.key), why = ctx.waits(), waiting = !none && !here.wrong && !here.long && why === null;
    let open = 0;
    for (const [n, { em, b }] of shown.says) {
      const r = here.all.get(n);
      if (n === shown.cut.tool) continue;
      if (!r) { b.disabled = false; open += !shown.cut.skip; em.replaceChildren(waiting && !shown.cut.skip ? '\u2026' : '\u00a0'); continue; }
      const { says, worse } = wordsOf(r);
      em.replaceChildren(...(says ? [says] : []), ...(worse ? [...(says ? ['. '] : []), el('span', 'warn', worse)] : []));
      if (r.no && b.getAttribute('aria-checked') !== 'true') b.disabled = true;
    }
    const foot = [];
    if (open && why) foot.push(el('p', 'dim', why));
    else if (open && (none || here.wrong)) foot.push(el('p', 'dim', none ? 'This browser can\'t work out what each would change' : 'What each would change can\'t be worked out now'));
    else if (open && here.long) {
      const b = el('button', 'quiet', 'Work it out all the same');
      b.onclick = () => { for (const q of kept.values()) q.long = false; sure = true; tick(); };
      foot.push(el('p', 'dim', 'This part takes long to plan: what each would change is not worked out by itself'), b);
    } else if (open && sure && waiting) foot.push(el('p', 'dim', 'This can take minutes for each tool. It goes on while this cut is open'));
    else if (!open && shown.base && shown.says.size > 1) foot.push(el('p', 'dim', 'Counted with your other changes'));
    // (a program from an earlier planner: what is said has to be what comes out)
    const again = (bases.get(shown.base) || {}).again || 0;
    if (!shown.base && Math.abs(again) > 0.25 && shown.says.size > 1) foot.push(el('p', 'dim', `Made again, even with the tools it has, this program is ${timeWords(Math.abs(again)).replace(/ longer$/, '')} ${again > 0 ? 'longer' : 'quicker'}. That comes on top`));
    const text = foot.map((q) => q.textContent).join('|');
    if (text !== shown.said) { shown.said = text; shown.foot.replaceChildren(...foot); }
  }

  /** the lines of the cut that is open. now: the tool that is chosen for it. (One that the program leaves out has nothing to be compared with) */
  function rows(cut, now) {
    const there = (n) => ctx.tools().some((t) => t.tool === n), few = fewOf(cut, ctx.tools()), tools = [...new Set([...few, now])].filter(Boolean), base = ctx.state(cut.key), key = `${base}\n${all1(cut).join('|')}`, says = new Map(), foot = el('div', 'ways-foot'), box = el('div', 'ways');
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', 'The tool for this cut');
    for (const n of tools) {
      const b = el('button', `way${n === now ? ' on' : ''}`), dot = el('i'), what = el('span', 'what'), em = el('em', '', n === cut.tool && !cut.skip ? `In the program now${there(n) ? '' : ', but not in the shop any more'}` : '\u00a0');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(n === now));
      dot.style.background = n === now ? ctx.colour(n) : 'none';
      what.append(el('b', '', `T${n} ${ctx.toolName(n)}`), em);
      b.append(dot, what);
      b.onclick = () => { if (n !== now) ctx.pick(cut, n); };
      says.set(n, { em, b });
      box.append(b);
      if (n === now) box.append(...links(n));
    }
    next = { cut, key, base, says, foot, said: '', tools: cut.skip ? [] : tools };
    const out = [box, foot], all = (cut.choices || []).filter((n) => n < NO_NUMBER && there(n));
    if (all.some((n) => !tools.includes(n))) {
      if (others === cut.key) out.push(ctx.more(cut, all, now));
      else {
        const b = el('button', 'quiet ways-more', 'Other tools');
        b.onclick = () => { others = cut.key; b.replaceWith(ctx.more(cut, all, now)); };
        out.push(b);
      }
    }
    return out;
  }
  /** what else can be said of the chosen one, where the service keeps such things */
  function links(n) {
    const out = [], add = (text, act) => { const b = el('button', 'quiet', text); b.type = 'button'; b.onclick = act; out.push(b); };
    if (ctx.job && ctx.job.has(n)) add('Only here, not wherever it fits', () => ctx.job.set(n, false)); else if (ctx.job && ctx.job.may(n)) add('Use it for this job wherever it fits', () => ctx.job.set(n, true));
    if (ctx.short && ctx.short.may(n)) add('Keep it on the short list', () => ctx.short.keep(n));
    if (!out.length) return [];
    const bar = el('div', 'extras');
    bar.append(...out);
    return [bar];
  }
  /** after the list was drawn: is a cut open, with its lines in sight? */
  function look(open) {
    fresh();
    shown = open ? next : null;
    if (!open) next = null;
    tick();
  }
  return { rows, look, /** another cut is open, or none: what couldn't be worked out is tried again */ closed() { others = ''; none = false; for (const q of kept.values()) q.wrong = false; for (const [k, q] of bases) if (!q.ok) bases.delete(k); }, get busy() { return !!work; } };
}
