// next_air.js - "Run it in the air first" under Get ready: the whole program so much higher that nothing is touched. The page asks how high
// it has to be and says it; air_run.py in the service raises the heights, and puts them back. As long as they are raised, a line over
// every view says so, by what the service reads in the machine.
import { typedLength } from '../../planner/read-program/next_steps.js';

/** what the line over every view says, "" for none. show(inches) -> text */
export function banner(air, show, live) {
  if (!air) return '';
  if (air.up) return `In the air: the tool goes up first, then everything runs ${show(air.h)} higher`;
  if (air.h) return live ? `In the air: everything runs ${show(air.h)} higher` : `Still in the air: everything runs ${show(air.h)} higher. ${air.err ? `It could not be put back: ${air.err}` : 'It is put back as soon as the machine is on and homed'}`;
  return Math.abs(air.shift) > 1e-4 ? `Everything runs ${show(Math.abs(air.shift))} ${air.shift > 0 ? 'higher' : 'lower'} than the zeros say` : '';
}
/** the highest of these clamps, [{z, h}], inches; null: there are none */
export const topOf = (clamps) => (clamps.length ? Math.max(...clamps.map((c) => c.z + c.h)) : null);

/** ctx: {el, box: the line's element, mm(), show(inches), post(url, body), say(text), state(), version(): of the program the page shows, clamps(): all of the program's, from(): the
 *  G-code line the next start begins at, live(s), redraw(), places(): where zero and tool lengths are: with others there is another room over it} */
export function createAir(ctx) {
  const { el } = ctx;
  let chosen = false, plan = null, key = '', text = '', why = '', asked = 0;
  const of = (s) => (s && s.air) || { h: 0, shift: 0, done: null };
  /** the run in the air was ended to measure a tool: the rest of it is no start for real */
  const only = (s) => !!of(s).from;
  const now = () => JSON.stringify([ctx.version(), ctx.from(), topOf(ctx.clamps()), ctx.mm(), ctx.places ? ctx.places() : 0]);
  const wants = (s) => chosen || only(s), on = (s) => wants(s) && !!plan && key === now();
  const unit = () => (ctx.mm() ? 25.4 : 1), short = (v) => String(+(v * unit()).toFixed(ctx.mm() ? 1 : 3));

  async function ask() {
    const mine = ++asked, of1 = now();
    key = of1;
    plan = null;
    why = '';
    const r = await ctx.post('/api/setup', { action: 'air', do: 'plan', line: ctx.from(), top: topOf(ctx.clamps()), mm: ctx.mm() });
    if (mine !== asked) return;
    if (r.ok && r.plan) { plan = r.plan; text = short(plan.h); } else { why = r.message || 'Not possible now'; chosen = false; }
    ctx.redraw();
  }
  /** the height that is typed, in inches; null: it is none that will do */
  function height() {
    const v = typedLength(text);
    return plan && v !== null && v / unit() >= plan.least - 1e-4 && v / unit() <= plan.most + 1e-4 ? Math.min(plan.most, Math.max(plan.least, v / unit())) : null;
  }

  /** the end of the list when everything is set: the second choice, and when it is taken, how high */
  function rows(s) {
    const li = el('li', 'extras air'), quiet = (t, act) => { const b = el('button', 'quiet', t); b.onclick = act; return b; };
    if (wants(s) && key !== now()) ask();
    if (!on(s)) {
      if (why && key === now()) li.append(el('p', '', why));
      else if (!wants(s)) li.append(quiet('Run it in the air first', () => { chosen = true; ctx.redraw(); }));
      return li;
    }
    const row = el('label', 'two'), inp = el('input'), bad = el('p', 'verdict bad', `It takes ${ctx.show(plan.least)} to ${ctx.show(plan.most)}.`);
    Object.assign(inp, { inputMode: 'decimal', autocomplete: 'off', value: text });
    bad.hidden = height() !== null;
    inp.oninput = () => { text = inp.value; bad.hidden = height() !== null; };
    row.append(el('span', 'lbl', `Higher by, ${ctx.mm() ? 'mm' : 'in'}`), inp);
    li.append(row, bad, el('p', '', 'Every move of the program, that much higher: nothing is touched. The spindle turns as in the program, the coolant stays off. Your zero stays as it is.'));
    if (!only(s)) li.append(quiet('Cut it for real instead', () => { chosen = false; ctx.redraw(); }));
    return li;
  }

  return {
    on, rows,
    /** it is to run in the air, and how high is not known yet, or it can't: nothing starts meanwhile */
    waits: (s) => wants(s) && !on(s),
    /** redrawn when this changes */
    key: (s) => [chosen, plan, why, key === now(), of(s).done, of(s).shift, of(s).h, only(s)],
    line(s) { const t = banner(of(s), ctx.show, ctx.live(s)); if (ctx.box.textContent !== t) ctx.box.textContent = t; ctx.box.hidden = !t; },
    /** what the state is called, or null: as for any other run */
    says(s, waits) {
      const a = of(s);
      if (!a.h) return null;
      if (a.up) return ['Going up', 'amber', 'Then the program runs in the air'];
      if (!ctx.live(s) || s.tool_change) return null;
      if (s.paused) return ['Stopped', 'amber', waits ? 'Here the clamps will be moved. In the air they can stay: hold to go on' : 'Hold to go on in the air, or reset to give up this run'];
      return ['In the air', 'amber', `Everything runs ${ctx.show(a.h)} higher. Nothing is cut`];
    },
    /** a shift that is no run of ours: first of all it goes away */
    steps(s) {
      const a = of(s);
      if (a.h || !(Math.abs(a.shift) > 1e-4)) return [];
      return [{ id: 'air', name: 'Heights', done: false, tell: `${banner(a, ctx.show)} (a shift with G92 or G52 in the machine). A cut would run at the wrong height.`,
        act: ['Put it back', async () => { const r = await ctx.post('/api/setup', { action: 'air', do: 'back' }); if (!r.ok) ctx.say(r.message); }] }];
    },
    /** how the last run in the air of this program ended, in words; "" when there is nothing to say */
    said(s) { const d = of(s).done; return !d || d.version !== s.prog_version || of(s).h ? '' : d.ok ? 'The run in the air is done. Now for real?' : `The run in the air did not come to its end, and nothing is cut. ${d.text}.`; },
    /** what is added to the start; null: it can't start */
    start(s) { if (!wants(s)) return {}; if (!on(s)) return null; const h = height(); if (h === null) { ctx.say(`Higher by ${ctx.show(plan.least)} to ${ctx.show(plan.most)}`); return null; } return { air: h, top: topOf(ctx.clamps()), mm: ctx.mm() }; },
    /** this state is the end of a run in the air: the next start is for real again */
    over(was, s) { if (!of(was).h || ctx.live(s)) return false; chosen = false; return true; },
  };
}
