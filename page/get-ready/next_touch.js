// next_touch.js - what the boxes share in which the control measures by touching (next_probe.js: a zero with a touch probe; next_setter.js: a tool's
// length on a setter): lengths as they are typed and shown, a field, a row of choices, the light of the input, an order to the service.
// Whatever moves the machine there is started with a button that is held (cut_button.js), and stopped with the same one.
import { typedLength } from '../../planner/read-program/next_steps.js';

/** ctx: {el, mm(), post, say}; action: the box's name for the service; draw(): draw the box again */
export function touchParts(ctx, action, draw) {
  const { el } = ctx, k = () => (ctx.mm() ? 25.4 : 1);
  return {
    k,
    unit: () => (ctx.mm() ? 'mm' : 'in'),
    show: (v) => `${+(v * k()).toFixed(ctx.mm() ? 1 : 3)} ${ctx.mm() ? 'mm' : 'in'}`,
    /** what was typed, in inches; null: no number */
    inches: (t) => { const v = typedLength(String(t)); return v === null || !Number.isFinite(v) ? null : v / k(); },
    text: (e, t) => { if (e && e.textContent !== t) e.textContent = t; },
    act: async (q, whose = action) => { const r = await ctx.post('/api/setup', { action: whose, ...q }); if (!r.ok) ctx.say(r.message); return r; },
    seg: (list, now, name, set) => { const row = el('div', 'seg'); for (const v of list) { const b = el('button', '', name(v)); b.classList.toggle('on', now(v)); b.onclick = () => { set(v); draw(); }; row.append(b); } return row; },
    field(name, value, typed, placeholder = '') {
      const row = el('label', 'two'), q = el('input');
      q.inputMode = 'decimal';
      q.value = value;
      q.placeholder = placeholder;
      q.oninput = () => typed(q.value);
      row.append(el('span', 'lbl', name), q);
      return row;
    },
    /** a button that asks nothing and moves nothing */
    quiet: (name, act) => { const b = el('button', 'quiet', name); b.onclick = act; return b; },
    /** the light: on while the input is */
    light(e, on) { e.classList.toggle('on', !!on); const t = on ? 'touches' : 'free'; if (e.textContent !== t) e.textContent = t; },
  };
}
