// next_probe.js - zero with a touch probe, in the zero step of Get ready: the control itself finds the block's top, a side, a corner,
// its middle, or the middle of a hole or a round boss. Here it is asked what is to be found, and said where the tip has to stand,
// what will move and how far; touch_probe.py in the service does the measuring and sets the zero.
// What moves the machine needs its button held, as every start of this page; the same button then stops it.
import { createCutButton } from '../run/cut_button.js';
import { touchParts } from './next_touch.js';

export const KINDS = [['corner', 'Corner'], ['middle', 'Middle'], ['edge', 'One side'], ['top', 'Top'], ['hole', 'Hole'], ['boss', 'Round boss']];
const CORNERS = [['left', 'front'], ['right', 'front'], ['left', 'back'], ['right', 'back']], SIDES = ['left', 'right', 'front', 'back'];
const AXES = [['XY', 'All four sides'], ['X', 'Left and right'], ['Y', 'Front and back']];
const big = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const near = (a, b) => Math.abs(a - b) < 1e-3;

/** What is offered first, by where the program's zero is: at a corner (or a bit inside it, with a block that is bigger than the part), in the middle,
 *  or somewhere inside the block, which is a hole's middle as a rule. block: {min, max} in the program's coordinates, or null; set: the axes that are
 *  set already: with one of X and Y, what finds the other */
export function suggest(block, set = '') {
  if (!block) return { kind: 'hole' };
  const by = (i, v) => Math.abs(v) <= Math.min(0.3, (block.max[i] - block.min[i]) / 4) + 1e-6;
  const at = [0, 1].map((i) => (near(block.min[i] + block.max[i], 0) ? 0 : by(i, block.min[i]) ? -1 : by(i, block.max[i]) ? 1 : null)), [x, y] = at;
  const corner = [x === 1 ? 'right' : 'left', y === 1 ? 'back' : 'front'], left = /X/.test(set) === /Y/.test(set) ? -1 : /X/.test(set) ? 1 : 0;
  if (left >= 0 && at[left] !== null) return at[left] ? { kind: 'edge', side: corner[left], corner } : { kind: 'middle', axes: 'XY'[left], corner };
  if (x === 0 && y === 0) return { kind: 'middle', axes: 'XY', corner };
  if (x === 0 || y === 0) return { kind: 'middle', axes: x === 0 ? 'X' : 'Y', corner, side: x === 0 ? corner[1] : corner[0] };
  const inside = [0, 1].every((i) => block.min[i] < 0 && block.max[i] > 0);
  return { kind: inside && (x === null || y === null) ? 'hole' : 'corner', corner };
}
/** The tip's end goes this far below the top beside the block: at least so far that the ball's middle is below the edge */
export const beside = (down, tip) => Math.max(down, tip / 2 + 0.04);
/** how high the block's top is in the program, inches; null: not known. A size guessed from the tool path counts when that puts the zero on
 *  top, as most programs have it; what is left on a piece that was sawn out of a plate does not */
export const topOf = (block, sawn) => (!block || sawn ? null : !block.estimated ? block.max[2] : near(block.max[2], 0) ? 0 : null);
/** Where the tip has to stand, and what then moves, how far and which way: [put, goes]. how: the numbers of touch_probe.py; show(inches) -> text */
export function words(q, how, tip, show, block = null) {
  const r = tip / 2, down = show(beside(q.down, tip)), stem = q.down > how.down + 1e-6 ? ` The tip's stem must be longer than ${down}.` : '', look = show(how.look), wide = (i) => block.max[i] - block.min[i];
  if (q.kind === 'top') return [`Above the block, at most ${look} above its top.`, `It goes straight down until it touches, at most ${look}, and back up.`];
  if (q.kind === 'edge') return [`Beside the ${q.side} of the block, at most ${look} away from it, its end ${show(beside(0, tip) + how.higher)} or more below the top.`, `It goes ${{ left: 'right', right: 'left', front: 'to the back', back: 'to the front' }[q.side]} until it touches, at most ${look}, touches once more ${show(how.higher)} higher, and goes back.`];
  if (q.kind === 'corner') return [`Above the ${q.corner[1]} ${q.corner[0]} corner, at most ${show(how.inset)} inside both sides and ${look} above the top.`,
    `It touches the top. Then it goes ${show(how.inset + r + how.clear)} out to the ${q.corner[0]}, ${down} down beside the block, touches, and comes back over the block; then the same at the ${q.corner[1]}.${stem}`];
  if (q.kind === 'hole') return [`Down in the hole, its end ${show(beside(0, tip))} or more below the hole's edge, about in the middle.`, `It goes right, left, back and front until it touches, at most ${show(Math.max(0, (q.dia - tip) / 2) + how.clear)} each way. It does not go up or down.`];
  const half = (w) => show(w / 2 + r + how.clear);
  const ways = q.kind === 'boss' ? `${half(q.dia)} to the left, right, front and back` : [q.axes !== 'Y' && `${half(wide(0))} to the left and to the right`, q.axes !== 'X' && `${half(wide(1))} to the front and to the back`].filter(Boolean).join(', then ');
  return [`Above about the middle of the ${q.kind === 'boss' ? 'boss' : 'block'}, at most ${look} above its top.`, `It touches the top. Then it goes ${ways}, each time ${down} down beside it to touch, and back over the top.${stem}`];
}
const SVG = (inside) => `<svg viewBox="0 0 160 100" aria-hidden="true">${inside}</svg>`;
const arrow = (x, y, dx, dy) => { const [X, Y, u, v] = [x + dx, y + dy, 5 * Math.sign(dx), 5 * Math.sign(dy)], [a, b] = [v ? 5 : 0, u ? 5 : 0]; return `<path class="go" d="M${x} ${y}L${X} ${Y}M${X - u - a} ${Y - v - b}L${X} ${Y}L${X - u + a} ${Y - v + b}"/>`; };
/** a small picture: the block (from above; the top from the side), where the tip stands (dot) and where it touches (arrows) */
export function picture(q) {
  const dot = (x, y) => `<circle class="tip" cx="${x}" cy="${y}" r="5"/>`, box = '<rect class="block" x="40" y="25" width="80" height="50"/>';
  const at = { left: [arrow(18, 50, 20, 0), 14, 50], right: [arrow(142, 50, -20, 0), 146, 50], front: [arrow(80, 96, 0, -19), 80, 92], back: [arrow(80, 4, 0, 19), 80, 8] };
  if (q.kind === 'top') return SVG(`<rect class="block" x="40" y="50" width="80" height="40"/>${arrow(80, 22, 0, 26)}${dot(80, 16)}`);
  if (q.kind === 'edge') return SVG(box + at[q.side][0] + dot(at[q.side][1], at[q.side][2]));
  if (q.kind === 'corner') {
    const [l, f] = [q.corner[0] === 'left', q.corner[1] === 'front'], x = l ? 54 : 106, y = f ? 61 : 39;
    return SVG(box + arrow(l ? 18 : 142, y, l ? 20 : -20, 0) + arrow(x, f ? 96 : 4, 0, f ? -19 : 19) + dot(x, y));
  }
  if (q.kind === 'hole') return SVG(`${box}<circle class="hole" cx="80" cy="50" r="21"/>${arrow(87, 50, 13, 0)}${arrow(73, 50, -13, 0)}${arrow(80, 43, 0, -13)}${arrow(80, 57, 0, 13)}${dot(80, 50)}`);
  const shape = q.kind === 'boss' ? `${box}<circle class="boss" cx="80" cy="50" r="13"/>` : box, x = q.kind === 'boss' ? 44 : 18, y = q.kind === 'boss' ? 30 : 4;
  return SVG(shape + (q.kind === 'boss' || q.axes !== 'Y' ? arrow(x, 50, 20, 0) + arrow(160 - x, 50, -20, 0) : '') + (q.kind === 'boss' ? arrow(80, 27, 0, 8) + arrow(80, 73, 0, -8) : q.axes !== 'X' ? arrow(80, y, 0, 19) + arrow(80, 100 - y, 0, -19) : '') + dot(80, 50));
}

/** ctx: {el, keep, mm(), block(), sawn(), version(): the program's, index(): the vise whose zero it is (0: the program's own), state(), idle(), post, say, info, ask, stop(),
 *  set(): the axes that are set already, zeroed(axes, the work offset they were set in)} -> the box to put in the step, with onState(s), key(s) (what it is drawn from),
 *  said() (what was measured) and forget() */
export function createProbe(ctx) {
  const { el } = ctx, P = touchParts(ctx, 'probe', () => draw()), { k, show, inches, text, act, seg, unit } = P;
  const p = () => (ctx.state() || {}).probe || { can: false };
  let pick = null;                   // what was chosen, for this block: {key, kind, corner, side, axes, z}
  let changing = false, inMm = null, seen = null, measured = '', light = null, line = null;
  const typed = { tool: '', tip: '', dia: '', x: '0', y: '0', down: '' };

  /** the block's sides are where the program has them */
  const known = () => { const b = ctx.block(); return b && !b.estimated && !ctx.sawn() ? b : null; };
  const top = () => topOf(ctx.block(), ctx.sawn());
  /** what is to be found, as the service takes it, or {why}: what is missing */
  function asked() {
    const b = known(), q = { kind: pick.kind, down: inches(typed.down) ?? p().how.down, block: b ? { min: [...b.min], max: [...b.max] } : null };
    if (q.kind === 'corner') q.corner = pick.corner;
    if (q.kind === 'edge') q.side = pick.side;
    if (q.kind === 'middle') q.axes = pick.axes;
    if (q.kind === 'hole' || q.kind === 'boss') {
      q.dia = inches(typed.dia);
      q.at = [inches(typed.x), inches(typed.y)];
      if (!(q.dia > 0)) return { ...q, dia: 0, why: `Type how wide the ${q.kind} is` };
      if (q.at.includes(null)) return { ...q, why: 'Type where its middle is in the program' };
      if (q.kind === 'hole' && q.dia <= p().tip) return { ...q, why: 'The tip has no room in that hole' };
    }
    q.z = q.kind === 'top' || (pick.z && !p().no_z && top() !== null && ['corner', 'middle', 'boss'].includes(q.kind));
    if (!['corner', 'middle', 'boss'].includes(q.kind)) q.down = p().how.down;              // (the field is not there)
    if (!(q.down >= 0.02 && q.down <= 1)) return { ...q, down: p().how.down, why: `Type how far down it may go beside the block: at most ${show(1)}, and less than the tip's stem is long` };
    if (q.kind === 'top' && p().no_z) return { ...q, why: p().no_z };
    return q;
  }
  const hold = el('button', 'hold-go');
  hold.append(el('span'));
  const button = createCutButton(hold, {
    now() {
      if (p().busy) return { kind: 'stop', text: 'Stop' };
      const q = pick && p().tested ? asked() : { why: '-' };
      return { kind: 'hold', text: 'Hold to probe', off: !!q.why || p().on || !ctx.idle() };
    },
    async start() {
      const q = asked(), index = ctx.index();
      measured = '';
      const r = await ctx.post('/api/setup', { action: 'probe', do: 'start', ...q, mm: ctx.mm(), version: ctx.version(), ...(index ? { index } : {}) });
      if (!r.ok) ctx.say(r.message);
    },
    stop() { ctx.stop(); },
  });
  const field = (name, key) => P.field(name, typed[key], (t) => { typed[key] = t; tell(); });
  const zed = (z) => (near(z, 0) ? 'Z zero' : `Z ${show(z)}`);

  function settings(d) {
    const s = p();
    if (!typed.tool) typed.tool = s.tool ? String(s.tool) : '99';
    if (!typed.tip && s.tip) typed.tip = String(+(s.tip * k()).toFixed(3));              // (none is suggested: a wrong size puts every side in the wrong place)
    const b = el('button', '', 'Keep it');
    b.onclick = async () => {
      const q = { do: 'settings', tool: Math.round(Number(typed.tool)) || 0, tip: inches(typed.tip) };
      let r = await ctx.post('/api/setup', { action: 'probe', ...q });
      if (!r.ok && /something else/.test(r.message) && await ctx.ask(`T${q.tool} is something else in the tool table. Is it the probe all the same?`, 'YES: IT IS THE PROBE')) r = await ctx.post('/api/setup', { action: 'probe', ...q, sure: true });
      if (!r.ok) { ctx.say(r.message); return; }
      changing = false;
      Object.assign(typed, { tool: '', tip: '' });
      draw();
    };
    d.append(el('p', '', 'Give the probe a tool number of its own, one that no cutter has.'), field('Tool number', 'tool'), field(`Width of its tip, ${unit()}`, 'tip'));
    if (!s.tool) { d.append(b); return; }
    const row = el('div', 'extras'), no = el('button', 'quiet', 'Leave it as it was');
    no.onclick = () => { changing = false; Object.assign(typed, { tool: '', tip: '' }); draw(); };
    row.append(b, no);
    d.append(el('p', 'dim', 'After a new tip press "Keep it" too, even with one of the same size: it may be longer, so each cutter is asked for again.'), row);
  }
  let box = null;
  /** the lines that change without the box being drawn again: typing goes on in its fields */
  function tell() {
    const s = p();
    if (light) P.light(light, s.on);
    if (line && line.put && pick) {
      const q = asked(), [put, goes] = q.dia === 0 ? ['', ''] : words(q, s.how, s.tip, show, q.block);
      text(line.put, put && `Jog the tip there: ${put.charAt(0).toLowerCase()}${put.slice(1)}`);
      text(line.goes, q.why || goes);
      text(line.now, s.busy ? s.text : s.on ? 'The probe says it touches something: jog it free.' : s.done && !s.done.ok && s.done.n === shown ? s.done.text : '');
      line.now.className = `now${s.busy ? '' : ' bad'}`;
    }
    button.render();
  }
  let shown = 0;                     // the last end that belongs to this page
  function chooser(d) {
    const s = p(), b = known(), high = top(), set = ctx.set(), xy = /X.*Y|Y.*X/.test(set), key = JSON.stringify([b && [b.min, b.max], high, ctx.index(), /X/.test(set), /Y/.test(set)]);
    if (!pick || pick.key !== key) {
      const first = xy && !s.no_z && high !== null ? { kind: 'top' } : suggest(b, set);
      if (pick && pick.of !== JSON.stringify(b && b.min)) Object.assign(typed, { dia: '', x: '0', y: '0' });       // the hole of another program
      pick = { key, of: JSON.stringify(b && b.min), corner: ['left', 'front'], side: 'left', axes: 'XY', z: pick ? pick.z : !!s.z_good, ...first };         // (with all lengths known one find does it all)
    }
    if (!typed.down) typed.down = String(+(s.how.down * k()).toFixed(2));
    d.append(seg(KINDS.filter(([id]) => (id === 'top' ? high !== null : b || id === 'hole' || id === 'boss')), ([id]) => pick.kind === id, ([, name]) => name, ([id]) => { pick.kind = id; }));
    if (!b) d.append(el('p', 'dim', ctx.sawn() ? 'This piece was sawn out of its plate: its sides are not known.' : 'The size of this program\'s block is not known, so its sides are not offered.'));
    if (pick.kind === 'corner') d.append(seg(CORNERS, (c) => c.join() === pick.corner.join(), ([x, y]) => `${big(y)} ${x}`, (c) => { pick.corner = c; }));
    if (pick.kind === 'edge') d.append(seg(SIDES, (x) => x === pick.side, big, (x) => { pick.side = x; }));
    if (pick.kind === 'middle') d.append(seg(AXES, ([a]) => a === pick.axes, ([, name]) => name, ([a]) => { pick.axes = a; }));
    const pic = el('div', 'pic');
    pic.innerHTML = picture(pick);
    d.append(pic);
    if (pick.kind === 'hole' || pick.kind === 'boss') d.append(field(`How wide, ${unit()}`, 'dia'), field('Its X in the program', 'x'), field('Its Y in the program', 'y'));
    if (['corner', 'middle', 'boss'].includes(pick.kind)) {
      d.append(field(`Down beside, ${unit()}`, 'down'));
      if (s.no_z) d.append(el('p', 'dim', s.no_z));
      else if (high !== null) {
        const row = el('label', 'keep'), c = el('input');
        c.type = 'checkbox';
        c.checked = pick.z;
        c.onchange = () => { pick.z = c.checked; draw(); };
        row.append(c, el('span', '', `Set Z too: the top, before any cut, is ${zed(high)}`));
        d.append(row);
        if (pick.z) d.append(el('p', 'dim', s.z));
      }
    }
    if (pick.kind === 'top') d.append(el('p', '', b ? `In this program the top, before any cut, is ${zed(high)}.` : 'The top is taken for Z zero, as the cuts of this program look.'), ...(s.no_z ? [] : [el('p', 'dim', s.z)]));
    line = { put: el('p'), goes: el('p'), now: el('p', 'now') };
    if (s.pretend) {
      const b = el('button', 'quiet', 'Put a pretend block here (simulator)');
      b.onclick = async () => { const q = asked(); if (q.why) ctx.say(q.why); else if ((await act({ do: 'block', ...q })).ok) ctx.info('A pretend block lies there now, a bit off its place and its size'); };
      d.append(b);
    }
    d.append(line.put, line.goes, el('p', 'dim', `At ${show(s.how.go)} a minute from place to place, ${show(s.how.fast)} to find a side, ${show(s.how.slow)} for the touch that counts. Any touch stops it at once. Keep clamps and jaws out of its way.`), hold, line.now);
  }
  function draw() {
    if (!box) return;
    const s = p(), d = box;
    light = line = null;
    if (inMm !== ctx.mm()) { inMm = ctx.mm(); Object.assign(typed, { tip: '', dia: '', x: '0', y: '0', down: '' }); }        // 0.2 in is no depth in mm
    d.replaceChildren(el('summary', '', 'With a touch probe'));
    if (!s.can) { d.append(el('p', 'dim', 'This needs a machine: LinuxCNC with a touch probe. There is none behind this page.')); return; }
    d.append(el('p', 'dim', 'Tried in simulation only, never yet on a real machine. Keep a hand at the E-stop.'));
    if (!s.tool || changing) { settings(d); return; }
    const head = el('div', 'bar');
    head.append(el('span', '', `T${s.tool}, tip ${+(s.tip * k()).toFixed(3)} ${unit()}`));
    if (s.in) { light = el('span', 'touch-light'); head.append(light); }
    const other = el('button', 'quiet', 'Change');
    other.disabled = s.busy;
    other.onclick = () => { changing = true; Object.assign(typed, { tool: '', tip: '' }); draw(); };
    head.append(other);
    d.append(head);
    if (!s.in) {
      const b = el('button', '', `T${s.tool}, the probe, is in the spindle`);
      b.onclick = () => act({ do: 'in' });
      d.append(el('p', '', 'Put it in the spindle and connect it.'), b);
    } else if (s.ask) {
      const row = el('div', 'extras'), yes = el('button', '', 'It is the right one: set it'), no = el('button', 'quiet', 'Leave the zero as it was');
      yes.onclick = () => act({ do: 'take' });
      no.onclick = () => act({ do: 'drop' });
      row.append(yes, no);
      d.append(el('p', 'now bad', `${s.ask} Nothing is set yet.`), row);
    } else if (!s.tested && !s.busy) {
      d.append(el('p', '', 'Touch the tip with a finger: the light must go on, and off again. So you know that the probe is connected.'));
      if (s.pretend) { const b = el('button', 'quiet', 'A finger touches it (simulator)'); b.onclick = () => act({ do: 'finger' }); d.append(b); }
    } else chooser(d);
    tell();
  }
  function make() {
    const d = el('details', 'lie probe');
    d.open = ctx.keep.get('probe', '') === '1';
    d.ontoggle = () => ctx.keep.set('probe', d.open ? '1' : '');
    box = d;
    draw();
    return d;
  }
  return Object.assign(make, {
    /** every state of the machine: the light, the button, and what came of the last find */
    onState() {
      const s = p();
      if (seen === null) seen = s.done ? s.done.n : 0;                     // (what ended before this page was opened is not its own)
      if (s.done && s.done.n !== seen) {                                   // (while the next one runs there is none)
        seen = shown = s.done.n;
        if (s.done.ok) {
          measured = `Measured with the probe: ${s.done.text}`;
          ctx.info(s.done.text);
          ctx.zeroed(s.done.axes, s.done.index);
        } else if (!s.ask) ctx.say(s.done.text);
      }
      if (box) tell();
    },
    key(s) { const q = s.probe || {}; return [q.can, q.tool, q.tip, q.in, q.tested, q.ask, q.busy, q.no_z, q.z, (q.done || {}).n]; },
    said: () => measured,
    forget() { measured = ''; },
  });
}
