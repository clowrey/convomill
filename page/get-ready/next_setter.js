// next_setter.js - a tool's length on a tool setter, in the step "T7 length" of Get ready: the tool goes down on a switch that stands on the table, or
// on a loose plate on the block, and the control works the length out (tool_setter.py in the service, where the arithmetic is explained).
// Here it is said what will move, how far and what to look at first; whether a tool can be measured there; and what comes next:
//   the first tool, whose length is known, touches the setter once ("Setter"), then every other tool is measured on it
//   "Measure the tools of this program now": all of them before the run, one after the other, where tools stay in their holders
//   "Is T7 still as long?": the check after a run or a break
// A tool can always be measured by hand instead. What moves needs the button held; the same button then stops it.
import { createCutButton } from '../run/cut_button.js';
import { touchParts } from './next_touch.js';

const SIDES = ['left', 'right', 'front', 'back'];
/** so near (inches) over the highest thing that is known, the way across is asked about */
export const LOW = 0.5;

/** What to do and what will then move, as paragraphs. q: {name: 'T7', what, way, kind, wide, side, fresh, above, tip, high: {z, what} or null};
 *  how: the numbers of tool_setter.py; show(inches) -> text */
export function words(q, how, show) {
  const T = q.name, near = show(how.look), turn = q.wide ? ['Turn it by hand until one of its teeth is over the setter.'] : [];
  if (q.kind === 'plate') return [`Put the plate ${q.what === 'zero' ? 'on the top of the block' : 'on the surface, at the height below'}, and jog ${T} over it, its point less than ${near} above.`, ...turn.map((t) => t.replace('setter', 'plate')), `It goes down until it touches, at most ${near}, and back up.`];
  if (q.way === 'up') return [`${T} goes straight up, to the top of its travel. Nothing else moves.`];
  if (q.way === 'over') return [`Look now: is the point of ${T} higher than the setter, the vise, the clamps and the block? If not, measure this one by hand.`,
    `At this height it goes across to the setter: first left or right, then to the front or the back.${q.wide ? ` It stops at the ${q.side} of it, with its rim over the setter.` : ''}`];
  if (q.way === 'all') return ['It goes up, across to the setter, down until it touches, and back up.',
    `At the top its point is ${show(q.above)} above the setter${q.tip !== undefined && q.high ? `, and ${show(q.tip - q.high.z)} above ${q.high.what}` : ''}, if it sticks out as before. Does anything stand higher on the way? Take it away first.`];
  if (q.above !== undefined) return [...turn, 'It goes down until it touches, and back up.'];
  return [...(q.fresh ? [] : [`The machine was homed since. Does ${T} stand over the ${q.wide ? 'setter as it should' : 'middle of the setter'}? If not, jog it there.`]),
    `Jog ${T} down until its point is less than ${near} above the setter.`, ...turn, `It goes down until it touches, at most ${near}, and back up.`];
}

/** ctx: {el, keep, mm(), post, say, info, ask, state(), idle(), stop(), version(), redraw(), knows(n), wants(): the program's tools that are not measured
 *  yet, holders(), from(): a run waits to go on, at(): Z of what a plate lies on, inches, top(): Z of the block's top, or null, high(): {z, what}, the highest
 *  thing that is known, or null, zeroed(axes, the work offset), hold(): tell the service that tools stay in their holders} */
export function createSetter(ctx) {
  const { el } = ctx, P = touchParts(ctx, 'setter', () => ctx.redraw()), { k, show, inches, text, act, seg, unit, quiet } = P;
  const now = () => (ctx.state() || {}).setter || { can: false }, byHand = new Set();
  const tool = (n) => (now().tools || {})[n] || { how: 'hand', next: 'hand', why: '' };
  let boxes = [], tooth = false, all = false, check = 0, skip = 0, changing = false, placing = false, seen = null, said = null, count = 0;
  let form = null;                       // what is typed: {kind, d, thick, side, limit}
  const fixed = () => now().kind === 'fixed', ready = () => now().can && !!now().kind && (!fixed() || now().placed);
  const usable = (n) => ready() && tool(n).how !== 'hand' && (!fixed() || now().tied) && !byHand.has(n);
  const inside = () => (ctx.state() || {}).tool || 0;
  const again = () => { count += 1; ctx.redraw(); };

  // ---- the button, here or in the dock
  function face(what, n) {
    const s = now(), t = tool(n), T = `T${n}`;
    if (s.busy) return { kind: 'stop', text: 'Stop' };
    const label = t.next === 'up' ? `Hold: ${T} goes up` : t.next === 'over' ? `Hold: ${T} to the setter` : what === 'check' ? `Hold to check ${T}` : what === 'zero' ? 'Hold to set Z' : `Hold to measure ${T}`;
    return { kind: 'hold', text: label, off: !s.tested || s.on || !!s.ask || !ctx.idle() || t.how === 'hand' || (t.how === 'side' && t.next === 'down' && !tooth), start: () => start(what, n) };
  }
  async function start(what, n) {
    const t = tool(n), high = ctx.high(), over = t.tip !== undefined && high ? t.tip - high.z : LOW, at = fixed() ? 0 : what === 'zero' ? ctx.top() : ctx.at();
    if (t.next !== 'down' && over < LOW && !await ctx.ask(`At the top the point of T${n} is only ${show(over)} above ${high.what}. Is the way to the setter free?`, 'YES: THE WAY IS FREE')) return;
    if (at === null) { ctx.say('Type how high the surface is that the plate lies on'); return; }
    said = null;
    const r = await act({ do: 'start', what, tool: n, way: t.next, tooth, at, mm: ctx.mm(), version: ctx.version() });
    if (r.ok) byHand.delete(n);
  }

  // ---- what is drawn
  /** the lines that change without the list being drawn again */
  function tell() {
    const s = now();
    for (const b of boxes) {
      const t = tool(b.n), q = { name: `T${b.n}`, what: b.what, way: t.next, kind: s.kind, wide: t.how === 'side', side: s.side, fresh: s.fresh, above: t.above, tip: t.tip, high: ctx.high() };
      if (b.light) P.light(b.light, s.on);
      if (b.words) { const w = words(q, s.how, show); b.words.forEach((p, i) => { text(p, w[i] || ''); p.hidden = !w[i]; }); }
      if (b.tooth) b.tooth.hidden = t.next !== 'down';
      text(b.now, s.busy ? s.text : s.on ? 'The setter says it is touched. Is something on it, or the wire off?' : said && !said.ok ? said.text : said && b.what === 'check' ? said.text : '');
      b.now.className = `now${s.busy || (said && said.ok) ? '' : ' bad'}`;
      if (b.button) b.button.render();
    }
  }
  /** own: with a button of its own (else it is the one in the dock) */
  function box(what, n, own = false) {
    const s = now(), d = el('div', 'setter'), b = { what, n, now: el('p', 'now') }, t = tool(n);
    boxes.push(b);
    const bar = el('div', 'bar');
    b.light = el('span', 'touch-light');
    bar.append(el('b', '', what === 'check' ? `Is T${n} still as long?` : what === 'zero' ? 'Z with the plate' : 'On the setter'), b.light);
    if (what === 'check') bar.append(quiet('Close', () => { check = 0; again(); }));
    d.append(bar, el('p', 'dim', 'Tried in simulation only, never yet on a real machine. Keep a hand at the E-stop.'));
    if (s.ask) {
      const row = el('div', 'extras'), yes = el('button', '', 'It is the right one: set it');
      yes.onclick = () => act({ do: 'take' });
      row.append(yes, quiet('Leave it as it was', () => act({ do: 'drop' })));
      d.append(el('p', 'now bad', `${s.ask} Nothing is set yet.`), row);
    } else if (!s.tested && !s.busy) {
      d.append(el('p', '', fixed() ? 'Press the setter with a finger: the light must go on, and off again. So you know that it is connected.' : `Clip the wire to T${n}, and touch it with the plate: the light must go on, and off again.`));
      if (s.pretend) d.append(quiet('A finger presses it (simulator)', () => act({ do: 'finger' })));
    } else {
      b.words = [el('p'), el('p'), el('p'), el('p')];
      d.append(...b.words);
      if (t.how === 'side') {
        const row = b.tooth = el('label', 'keep'), c = el('input');
        c.type = 'checkbox';
        c.checked = tooth;
        c.onchange = () => { tooth = c.checked; tell(); ctx.dock(); };
        row.append(c, el('span', '', 'One tooth is over it'));
        d.append(row);
      }
      if (s.pretend && !fixed()) d.append(quiet('Put a pretend plate here (simulator)', () => act({ do: 'plate' })));
      if (s.pretend && what === 'check') d.append(quiet('Pretend it broke, 0.03 in (simulator)', async () => { const r = await act({ do: 'break' }); if (r.ok) ctx.info(r.message); }));
    }
    if (own) {
      const hold = el('button', 'hold-go');
      hold.append(el('span'));
      b.button = createCutButton(hold, { now: () => face(what, n), start: () => face(what, n).start(), stop: () => ctx.stop() });
      d.append(hold);
    }
    d.append(b.now);
    tell();
    return d;
  }
  function settings(d) {
    const s = now();
    if (!form) form = { kind: s.kind || 'fixed', d: s.kind ? String(+(s.d * k()).toFixed(3)) : '', thick: s.thick ? String(+(s.thick * k()).toFixed(4)) : '', side: s.side, limit: String(+(s.limit * k()).toFixed(4)), mm: ctx.mm() };
    if (form.mm !== ctx.mm()) { form = null; settings(d); return; }
    const f = (name, key) => P.field(`${name}, ${unit()}`, form[key], (t) => { form[key] = t; }), row = el('div', 'extras'), b = el('button', '', 'Keep it');
    d.append(seg([['fixed', 'Fixed on the table'], ['plate', 'Loose plate']], ([id]) => form.kind === id, ([, name]) => name, ([id]) => { form.kind = id; count += 1; }));
    d.append(el('p', 'dim', form.kind === 'fixed' ? 'A switch that stays at its place on the table.' : 'A plate of a known thickness with a wire, put on the block each time.'), f('How wide its top is', 'd'));
    if (form.kind === 'plate') d.append(f('How thick it is', 'thick'));
    else {
      d.append(el('p', 'dim', 'A cutter that is wider than the setter stands beside it. On which side is there room?'), seg(SIDES, (x) => x === form.side, (x) => x.charAt(0).toUpperCase() + x.slice(1), (x) => { form.side = x; count += 1; }));
      d.append(f('A tool may get shorter by', 'limit'));
    }
    b.onclick = async () => {
      const r = await act({ do: 'settings', kind: form.kind, side: form.side, d: inches(form.d), thick: inches(form.thick), limit: inches(form.limit) });
      if (r.ok) { form = null; changing = false; again(); }
    };
    row.append(b);
    if (s.kind) row.append(quiet('Leave it as it was', () => { form = null; changing = false; again(); }));
    d.append(row);
  }
  /** the folded box below a tool's step: what the setter is, and why this tool is not measured on it */
  function about(n) {
    const d = el('details', 'lie setter'), s = now(), t = tool(n);
    d.open = ctx.keep.get('setter', '') === '1';
    d.ontoggle = () => ctx.keep.set('setter', d.open ? '1' : '');
    d.append(el('summary', '', usable(n) ? 'The tool setter' : 'With a tool setter'));
    if (!s.can) { d.append(el('p', 'dim', 'This needs a machine: LinuxCNC with a tool setter. There is none behind this page.')); return d; }
    if (!s.kind || changing) {
      if (!s.kind) d.append(el('p', '', 'A switch that the tool goes down on: the control then finds each tool\'s length by itself.'));
      settings(d);
      return d;
    }
    const bar = el('div', 'bar');
    bar.append(el('span', '', `${fixed() ? 'Fixed' : `Loose plate, ${+(s.thick * k()).toFixed(4)} ${unit()} thick`}, ${+(s.d * k()).toFixed(3)} ${unit()} wide`), quiet('Change', () => { changing = true; again(); }));
    d.append(bar);
    if (fixed() && (!s.placed || placing)) {
      const b = el('button', '', 'It is here');
      b.onclick = async () => { if ((await act({ do: 'here' })).ok) { placing = false; ctx.info('The setter\'s place is kept'); again(); } };
      d.append(el('p', '', 'Show its place once: jog a narrow tool over its middle, a little above it.'), b);
      if (placing) d.append(quiet('Leave it as it was', () => { placing = false; again(); }));
      return d;
    }
    if (fixed()) d.append(quiet('It stands somewhere else now', () => { placing = true; again(); }));
    if (t.how === 'hand') d.append(el('p', '', `T${n} ${t.why || 'can\'t be measured on it'}: measure it by hand.`));
    else if (byHand.has(n)) d.append(quiet('On the setter after all', () => { byHand.delete(n); again(); }));
    else if (fixed() && !s.tied) d.append(el('p', '', `Measure T${n} by hand this time, as above. Then it touches the setter once, and the tools after it are measured there.`));
    return d;
  }

  return {
    face, box, about, usable,
    /** the step that gives tool n its length, on the setter when that is possible */
    step: (it, n) => (it.done || !usable(n) ? it : { ...it, tell: it.put, what: 'length', hold: () => face('length', n), also: ['By hand instead', () => { byHand.add(n); }] }),
    /** what else is to be done: the plate taken away, the known tool on the setter */
    steps() {
      const s = now(), n = inside(), out = [];
      if (s.can && s.left) out.push({ id: 'plate', name: 'Plate', done: false, tell: 'Take the plate away, and its clip off the tool.', act: ['It is away', () => act({ do: 'away' })] });
      if (ready() && fixed() && !s.tied && n && tool(n).ties && tool(n).how !== 'hand' && ctx.wants().length && skip !== ctx.version()) {
        out.push({ id: 'tie', name: 'Setter', done: false, what: 'tie', n, tell: `Now T${n} touches the setter once. Then the other tools are measured there, and not on the block.`, hold: () => face('tie', n), also: ['Without the setter this time', () => { skip = ctx.version(); }] });
      }
      return out;
    },
    /** below the list: what can be measured now besides; null: nothing */
    extras() {
      const n = inside(), row = el('div', 'extras');
      if (!ready() || !fixed() || !now().tied) return said && !said.ok ? el('p', 'now bad', said.text) : null;
      if (check && check !== n) check = 0;
      if (check) return box('check', n, true);
      if (!all && !ctx.from() && ctx.wants().length) row.append(quiet('Measure the tools of this program now', async () => {
        if (!ctx.holders()) {
          if (!await ctx.ask('Do your tools stay in their holders? Only then can they be measured before the run', 'YES: THEY STAY')) return;
          if (!await ctx.hold()) return;
        }
        all = true;
        again();
      }));
      if (n && ctx.knows(n) && tool(n).how !== 'hand') row.append(quiet(`Is T${n} still as long?`, () => { check = n; said = null; again(); }));
      return row;
    },
    /** Z zero with a plate, in the zero step; null: there is none */
    zero: (n) => (ready() && !fixed() && n && ctx.top() !== null && tool(n).how !== 'hand' ? box('zero', n, true) : null),
    get all() { return all; },
    /** the list is drawn anew */
    clear() { boxes = []; },
    /** another program, or another piece */
    forget() { all = false; check = skip = 0; tooth = false; byHand.clear(); said = null; },
    onState() {
      const s = now();
      if (seen === null) seen = s.done ? s.done.n : 0;                     // (what ended before this page was opened is not its own)
      if (s.done && s.done.n !== seen) {
        seen = s.done.n;
        const went = s.done.ok && ['up', 'over'].includes(s.done.way);
        if (!went) tooth = false;
        said = went ? null : s.done;
        if (s.done.ok && !went) {
          ctx.info(s.done.text);
          if (s.done.what === 'zero') ctx.zeroed(s.done.axes, s.done.index);
        } else if (!s.done.ok && !s.ask) ctx.say(s.done.text);
        count += 1;
      }
      tell();
    },
    /** what the list is drawn from, besides its steps */
    key(s) { const q = s.setter || {}; return [q.can, q.kind, q.placed, q.fresh, q.tested, q.busy, q.tied, q.ask, q.d, q.thick, q.side, q.limit, Object.entries(q.tools || {}).map(([n, t]) => [n, t.how]), q.left, count, all, check, skip, [...byHand]]; },
  };
}
