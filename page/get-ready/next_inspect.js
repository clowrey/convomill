// next_inspect.js - "Measure it with the probe": the finished part, still clamped, measured by the machine itself; and find(), the same box for a piece that
// was clamped anew (find_piece.js), for the page of a program over all sides. What is measured and how the tip gets there: part_measures.js; the moves and
// the sizes: part_probe.py in the service. What moves needs its button held, and the same button stops it.
import { createCutButton } from '../run/cut_button.js';
import { touchParts } from './next_touch.js';
import { measuresOf, chosen, resultRows, forCutters } from '../../planner/touch-probe/part_measures.js';
import { minutesFor, orderFor, seenFrom, putAt } from '../../planner/touch-probe/touch_plan.js';
import { findPiece, foundPiece, sharedPiece } from '../../planner/touch-probe/find_piece.js';

const least = (v) => Math.max(1, Math.round(v));

/** ctx: {el, keep, mm(), post, say, info, ask, state(), idle(), stop(), version(), redraw(), dock(),
 *  job(): {res, setup, map: the piece as it is cut, at: [x, y] where the first of several lies, boxes, sure, list} (part_measures.js) of the program that has just been cut, or {why},
 *  measured(rows): what was measured goes into "Measured, and it is a little off", noted()} */
export function createInspect(ctx) {
  const { el } = ctx, P = touchParts(ctx, 'inspect', () => again()), { k, show: shortly, inches, text, act, seg, unit, quiet } = P;
  const now = () => (ctx.state() || {}).inspect || { can: false, rows: [] }, probe = () => (ctx.state() || {}).probe || {};
  const show = (v) => `${+(v * k()).toFixed(ctx.mm() ? 2 : 4)} ${ctx.mm() ? 'mm' : 'in'}`, exactly = (v) => (v * k()).toFixed(ctx.mm() ? 3 : 4);
  let on = '', plan = null, key = '', ticked = {}, count = 0, seen = null, said = null, line = null, wants = null;
  let stem = '', tip = null, noted = '';           // tip: {in, size}: its true width is looked for
  let tol = null;                                  // the text in the field
  let own = null, last = null;                     // the part that is measured: {setup, at}; and what came of it, for the measuring report (next_drawing.js)
  const again = () => { count += 1; ctx.redraw(); }, tolerance = () => inches(tol) ?? 0;
  const items = () => (on === 'piece' ? (plan.items || []) : chosen(plan, ticked));
  const ready = () => probe().in && probe().tested && now().stem > 0;

  /** worked out once for a piece, a tip and what it is measured with */
  function work() {
    const s = now(), q = probe(), n = JSON.stringify([on, ctx.version(), q.tip, s.stem, ctx.mm(), wants && wants.n]);
    if (n === key && plan && !plan.again) return;         // (again: the cut was not shown here yet)
    key = n;
    said = null;
    const t = { d: q.tip, stem: s.stem };
    try {
      if (on === 'piece') plan = findPiece(wants.piece, { ...wants.o, tip: t, show });
      else { const j = ctx.job(); const at = j.at || [0, 0]; own = j.why ? null : { setup: j.setup, at }; const q = j.why ? null : seenFrom(j.map, j.boxes, at); plan = j.why ? { why: j.why, again: true } : putAt(measuresOf(j.res, j.setup, q.map, t, { ...j, boxes: q.boxes, show }), at); }
    } catch (e) { console.error(e); plan = { why: `It could not be worked out: ${e.message}` }; }
    if (on === 'part') ticked = Object.fromEntries((plan.items || []).filter((g) => g.tick).map((g) => [g.id, true]));
  }
  /** is the tip over the place of the first touch? */
  function there() {
    const s = ctx.state(), p = s && s.pos_work, q = s && s.machine_metric ? 25.4 : 1;
    return !!(p && plan && plan.first && Math.hypot(p[0] / q - plan.first.x, p[1] / q - plan.first.y) <= plan.first.near);
  }

  // ---- the button, here or in the dock
  function face() {
    const s = now();
    if (!on) return null;
    if (s.busy) return { kind: 'stop', text: 'Stop' };
    const off = !ready() || probe().on || !ctx.idle();
    if (tip) return { kind: 'hold', text: 'Hold to measure the tip', off: off || !(inches(tip.size) > 0), start: () => go({ do: 'tip', in: tip.in, size: inches(tip.size) }) };
    if (ready()) work();
    if (!plan || plan.why) return { kind: 'hold', text: 'Hold to measure', off: true };
    const list = items(), order = orderFor(on, plan, list);
    if (!there()) return { kind: 'hold', text: 'Hold: the tip goes over it', off: off || !list.length, start: () => over(order) };
    return { kind: 'hold', text: on === 'piece' ? 'Hold to find it' : `Hold to measure ${list.length} size${list.length === 1 ? '' : 's'}`, off: off || !list.length, start: () => go({ do: 'start', ...order }) };
  }
  async function go(q) { said = null; noted = ''; return act({ ...q, mm: ctx.mm(), version: ctx.version() }); }
  async function over(order) {
    if (!await ctx.ask('The tip goes straight up first, to the top of its travel, then across. Is it higher there than everything on the way?', 'YES: THE WAY IS FREE')) return;
    go({ do: 'there', ...order });
  }

  // ---- what is drawn
  function tell() {
    if (!line) return;
    const s = now();
    if (line.light) P.light(line.light, probe().on);
    if (line.put && plan && plan.first) text(line.put, there() ? `Bring the tip down to less than ${shortly(s.how.down)} above the top. Then it measures by itself.` : `The tip begins over X${exactly(plan.first.x)} Y${exactly(plan.first.y)}, at the part's top. It can go there by itself, or jog it.`);
    text(line.now, s.busy ? s.text : probe().on ? 'The probe says it touches something: jog it free.' : said && !said.ok ? said.text : '');
    line.now.className = `now${s.busy ? '' : ' bad'}`;
    if (line.button) line.button.render();
  }
  function hold(d) {
    const b = el('button', 'hold-go');
    b.append(el('span'));
    line.button = createCutButton(b, { now: () => face(), start: () => face().start(), stop: () => ctx.stop() });
    d.append(b);
  }
  /** the probe in the spindle, the finger, its stem: one after the other; true: all of it is there */
  function before(d) {
    const s = now(), q = probe();
    if (!q.tool) { d.append(el('p', '', 'The probe is not known yet: Get ready, the step Zero, "With a touch probe".')); return false; }
    if (!q.in) {
      const b = el('button', '', `T${q.tool}, the probe, is in the spindle`);
      b.onclick = () => P.act({ do: 'in' }, 'probe');
      d.append(el('p', '', 'Blow the chips off. Put the probe in the spindle and connect it.'), b);
      return false;
    }
    if (!q.tested && !s.busy) {
      d.append(el('p', '', 'Touch the tip with a finger: the light must go on, and off again.'));
      if (q.pretend) d.append(quiet('A finger touches it (simulator)', () => P.act({ do: 'finger' }, 'probe')));
      return false;
    }
    if (!(s.stem > 0)) {
      const b = el('button', '', 'Keep it');
      b.onclick = () => act({ do: 'stem', stem: inches(stem) });
      d.append(el('p', '', 'How far does the thin stem reach, from the tip up to where the probe gets wide? It never goes deeper than that.'), P.field(`Length of the stem, ${unit()}`, stem, (t) => { stem = t; }), b);
      return false;
    }
    return true;
  }
  function choose(d) {
    const s = now(), minutes = () => `about ${least(minutesFor(plan, items(), s.how))} min`, time = el('p', 'dim', minutes());
    const list = el('div', 'sizes-list');
    for (const g of plan.items) {
      const row = el('label', 'keep'), c = el('input');
      c.type = 'checkbox';
      c.checked = !!ticked[g.id];
      c.onchange = () => { if (c.checked) ticked[g.id] = true; else delete ticked[g.id]; text(time, minutes()); tell(); ctx.dock(); };
      row.append(c, el('span', '', `${g.what}${g.n > 1 ? `, one of ${g.n}` : ''}${g.ask ? ', if both sides stand free' : ''}`), el('span', 'dim', g.where));
      list.append(row);
      if (g.n > 1) row.append(quiet(ticked[g.id] === 'all' ? 'One of them' : `All ${g.n}`, (e) => { if (e && e.preventDefault) e.preventDefault(); ticked[g.id] = ticked[g.id] === 'all' ? true : 'all'; again(); }));
    }
    d.append(list, time);
    if (plan.left.length) {
      const f = el('details', 'lie');
      f.append(el('summary', '', `Not measured: ${plan.left.length}`), ...plan.left.map((q) => el('p', 'dim', `${q.what}: ${q.why}`)));
      d.append(f);
    }
  }
  function table(d) {
    const s = now(), rows = resultRows(plan, s.rows || [], tolerance()), t = el('table', 'measured'), head = el('tr');
    const of = plan.items.flatMap((g) => [g, ...g.more]);
    if (own) last = { version: ctx.version(), setup: own.setup, rows: rows.map((r) => { const q = of.find((x) => x.id === r.id); return { kind: r.kind, want: r.want, got: r.got, at: q.at.map((v, i) => v - own.at[i]), moved: r.moved || null, axis: 'XY'.indexOf(q.touches[0].axis) }; }) };
    head.append(...['', 'Wanted', 'Measured', 'Off by', ''].map((x) => el('th', '', x)));
    t.append(head);
    for (const r of rows) {
      const tr = el('tr', r.good ? '' : 'bad');
      tr.append(el('td', '', `${r.what.replace(/ [\d.]+ (in|mm)$/, '')}${r.where ? ` ${r.where}` : ''}`), el('td', '', exactly(r.want)), el('td', '', exactly(r.got)), el('td', '', `${r.off >= 0 ? '+' : '\u2212'}${exactly(Math.abs(r.off))}`), el('td', '', r.good ? 'good' : 'not good'));
      t.append(tr);
    }
    const field = P.field(`Good within, ${unit()}`, tol, (v) => { tol = v; clearTimeout(field.wait); field.wait = setTimeout(() => { ctx.keep.set('good-within', String(inches(v) || '')); again(); }, 700); });
    d.append(t, field);
    return rows;
  }
  /** what the measured sizes say of the cutters, and the line in the run log */
  function after(d, rows) {
    const some = forCutters(rows).filter((r) => Math.abs(r.got - r.want) > 0.0002), bar = el('div', 'extras');
    if (some.length) { const b = el('button', '', 'Put the cutters right with that'); b.title = 'Their true width goes into the tool table, and the program is made again'; b.onclick = () => { close(); ctx.measured(some); }; bar.append(b); }
    if (ctx.tight && ctx.tight.wants()) { const b = el('button', '', 'Keep them for the sizes that must be right'); b.onclick = () => { close(); ctx.tight.take(rows); }; bar.append(b); }
    bar.append(quiet('Measure again', () => { said = null; act({ do: 'drop' }).then(again); }));
    d.append(bar);
    const note = JSON.stringify(rows.map((r) => [r.what, r.off, r.good]));
    if (note !== noted) { noted = note; ctx.post('/api/setup', { action: 'inspect', do: 'note', mm: ctx.mm(), rows: rows.map((r) => ({ what: r.what, off: r.off, good: r.good })) }).catch(() => {}); }
  }
  function tipBox(d) {
    const f = (t) => { tip.size = t; tell(); ctx.dock(); };
    d.append(el('p', '', 'A ring, a bore or a block whose size is known exactly shows how wide the tip really is.'), seg([['hole', 'Ring or bore'], ['block', 'Block, left to right']], ([id]) => tip.in === id, ([, n]) => n, ([id]) => { tip.in = id; }), P.field(`How wide it is, ${unit()}`, tip.size, f),
      el('p', '', tip.in === 'hole' ? 'Jog the tip down into it, about to its middle.' : 'Jog the tip above its middle, less than half an inch over the top. Its sides must stand free.'));
    line.now = el('p', 'now');
    hold(d);
    d.append(line.now, quiet('Leave it as it is', () => { tip = null; again(); }));
  }
  /** the whole box; null: nothing is measured now */
  function box() {
    if (!on) return null;
    const s = now(), d = el('div', 'setter inspect'), bar = el('div', 'bar');
    line = { light: el('span', 'touch-light'), now: el('p', 'now') };
    bar.append(el('b', '', on === 'piece' ? `Find it with the probe${wants.o.title ? `: ${wants.o.title}` : ''}` : 'Measure it with the probe'));
    if (probe().in) bar.append(line.light);
    if (!s.busy) bar.append(quiet('Close', () => close()));
    d.append(bar, el('p', 'dim', 'Tried in simulation only, never yet on a real machine. Keep a hand at the E-stop.'));
    if (!s.can) { d.append(el('p', 'dim', 'This needs a machine: LinuxCNC with a touch probe. There is none behind this page.')); return d; }
    if (!before(d)) return d;
    if (tip) { tipBox(d); tell(); return d; }
    work();
    if (plan.why) { d.append(el('p', '', plan.why)); return d; }
    if (tol === null) { const v = Number(ctx.keep.get('good-within', '')) || (ctx.mm() ? 0.1 / 25.4 : 0.005); tol = String(+(v * k()).toFixed(4)); }
    const came = s.what === on && s.of === ctx.version() && (s.rows || []).length;
    if (on === 'part' && came && (s.busy || (said && said.ok) || resultRows(plan, s.rows, 1).length)) {
      const rows = table(d);
      if (!s.busy) after(d, rows); else hold(d);
      d.append(line.now);
      tell();
      return d;
    }
    if (on === 'piece' && came && said && said.ok) {
      const f = foundPiece(plan, s.rows, { show }), row = el('div', 'extras');
      // (one that shares the zero of the first vise: nothing is put right for it)
      if (wants.o.shared) { const q = sharedPiece(f, wants.o.shared, show); Object.assign(f, { text: q.text, far: !q.ok, say: q.ok ? 'fits' : 'seat', take: null }); }
      d.append(el('p', f.say === 'fits' ? 'verdict ok' : 'verdict', f.text), ...f.lines.filter((q) => q.say !== 'fits' && f.lines.length > 1).map((q) => el('p', 'dim', q.text)));
      if (f.off.Z === undefined) d.append(el('p', 'dim', 'Its height was not compared, as the probe\'s length is not known here: Z stays as it is.'));
      const end = (name, how) => { const b = el('button', '', name); b.onclick = how; row.append(b); };
      if (f.say === 'fits') end('Go on', () => finish({ ...f, taken: false }));
      else {
        if (f.take && s.take) end('Take the measured one', async () => { const r = await act({ do: 'take', axes: f.take, mm: ctx.mm() }); if (r.ok) { ctx.info(r.message); finish({ ...f, taken: true }); } });
        row.append(quiet(wants.o.shared ? 'Go on all the same' : 'Leave the computed one', () => finish({ ...f, taken: false })));
      }
      row.append(quiet('Seat it and find it again', () => { said = null; act({ do: 'drop' }).then(again); }));
      d.append(row);
      return d;
    }
    if (on === 'part') choose(d); else d.append(...plan.says.map((t) => el('p', '', t)));
    line.put = el('p');
    d.append(line.put, el('p', 'dim', `Every move ends at a touch: ${shortly(s.how.go)} a minute from place to place, ${shortly(s.how.fast)} to find a wall, ${shortly(s.how.slow)} for the touch that counts.`));
    if (probe().pretend) d.append(quiet(`Put a pretend ${on} here (simulator)`, async () => { if (!there()) { ctx.say('Bring the tip over its first place first'); return; } if ((await act({ do: 'pretend', ...orderFor(on, plan, items()) })).ok) ctx.info('A pretend one lies there now, a little off its sizes'); }));
    hold(d);
    d.append(line.now, quiet('Find the tip\'s true width', () => { tip = { in: 'hole', size: '' }; again(); }));
    tell();
    return d;
  }
  function close() { on = ''; wants = null; plan = null; key = ''; tip = null; said = null; line = null; again(); }
  function finish(f) { const w = wants; close(); if (w && w.done) w.done(f); }

  return {
    get on() { return !!on; },
    face, box, close,
    /** the finished part */
    open() { on = 'part'; plan = null; key = ''; said = null; again(); },
    /** A piece that was just clamped. piece, o: find_piece.js's findPiece(), without its tip: that of the probe is taken; done({off, turned, say, text, taken}):
     *  called once, when the operator has decided. The box is then this module's box(), its button face(); close() ends it without an answer. */
    find(piece, o = {}, done = null) { on = 'piece'; wants = { piece, o, done, n: (count += 1) }; plan = null; key = ''; said = null; again(); },
    /** what was measured of the loaded program's part, in its setup: {setup, rows: [{kind, want, got, at, moved, axis}]}, inches, or null */
    get measured() { return last && last.version === ctx.version() ? last : null; },
    /** the line on the card: is there anything to measure? */
    can: () => now().can,
    onState() {
      const s = now();
      if (seen === null) seen = s.done ? s.done.n : 0;                       // (what ended before this page was opened is not its own)
      if (s.done && s.done.n !== seen) {
        seen = s.done.n;
        said = s.done;
        if (s.done.ok) { ctx.info(s.done.text); if (s.what === 'tip') tip = null; } else ctx.say(s.done.text);
        again();                          // (nothing may move for a while now, and then no other state comes)
      }
      tell();
    },
    key(s) { const q = s.inspect || {}, p = s.probe || {}; return [on, count, q.can, q.busy, q.stem, q.what, (q.rows || []).length, q.take, p.in, p.tested, p.tool, p.tip, on && !q.busy && there()]; },
  };
}
