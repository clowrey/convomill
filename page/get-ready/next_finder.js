// next_finder.js - X and Y zero with an edge finder (or any round pin, or the cutter itself): touch a side of the block, say
// which one it is, and half the finder's size is counted. With both sides touched it is the middle between them, whatever the
// block really measures. Used in the zero step of Get ready.
import { typedLength } from '../../planner/read-program/next_steps.js';

/** two touches whose width is this far from the block's: more than a saw leaves. One of them was not of this block, or not of that side */
export const farOff = (wide, want, size) => wide !== null && Math.abs(wide - want) > Math.max(size, 0.1);
export const SIDES = [['X', 'left', -1], ['X', 'right', 1], ['Y', 'front', -1], ['Y', 'back', 1]];
/**
 * Where the spindle's middle is in the program when a finder of this size touches a side of the block from outside.
 * block: {min, max} in the program's coordinates; before: {side: -1 | 1, pos} the other side's touch, pos: the machine's place now
 * (all in inches) -> {at, wide: how wide the block really is, null with one side only}
 */
export function touched(block, axis, side, size, pos, before = null) {
  const i = axis === 'X' ? 0 : 1, [lo, hi] = [block.min[i], block.max[i]];
  if (before && before.side === -side) return { at: (lo + hi) / 2 + (pos - before.pos) / 2, wide: Math.abs(pos - before.pos) - size };
  return { at: side < 0 ? lo - size / 2 : hi + size / 2, wide: null };
}

/** ctx: {el, keep, mm(), block(), place(axis): the machine's position in inches, index(): the vise whose zero it is (0: the program's own), post, say, info, ask, zeroed(axis),
 *  sawn(): the block's sides are not known} -> the box to put in the step. Its forget(): touches from before are of another block, or of another machine zero */
export function createFinder(ctx) {
  const { el } = ctx;
  let last = {};             // axis -> {side, pos, key}
  const k = () => (ctx.mm() ? 25.4 : 1), show = (v) => `${+(v * k()).toFixed(ctx.mm() ? 2 : 3)} ${ctx.mm() ? 'mm' : 'in'}`;
  function box() {
    const b = ctx.block();
    const d = el('details', 'lie');
    d.open = ctx.keep.get('finder', '') === '1';
    d.ontoggle = () => ctx.keep.set('finder', d.open ? '1' : '');
    d.append(el('summary', '', 'With an edge finder'));
    if (b && ctx.sawn()) { d.append(el('p', 'dim', 'This piece was sawn out of its plate: what is left on its sides is not known. Set X and Y above, at the finished part.')); return d; }
    if (!b || b.estimated) { d.append(el('p', 'dim', 'The size of this program\'s block is not known: set X and Y above.')); return d; }
    const row = el('label', 'two'), q = el('input');
    q.inputMode = 'decimal';
    const kept = `finder-size-${ctx.mm() ? 'mm' : 'in'}`;          // 0.375 is no size in mm
    q.value = ctx.keep.get(kept, '') || (ctx.mm() ? '10' : '0.2');
    q.oninput = () => { if (typedLength(q.value) > 0) ctx.keep.set(kept, q.value.trim()); };
    row.append(el('span', 'lbl', `Its size, ${ctx.mm() ? 'mm' : 'in'}`), q);
    const seg = el('div', 'seg'), key = JSON.stringify([b.min, b.max, ctx.index()]);
    for (const [axis, name, side] of SIDES) {
      const c = el('button', '', name.charAt(0).toUpperCase() + name.slice(1));
      const was = last[axis];
      c.classList.toggle('on', !!was && was.key === key && was.side === side);
      c.title = `The finder touches the ${name} of the block`;
      c.onclick = async () => {
        const size = typedLength(q.value) / k(), pos = ctx.place(axis);
        if (!(size > 0 && size < 2)) { ctx.say('Type the size of the finder\'s tip'); return; }
        const now = last[axis], i = axis === 'X' ? 0 : 1, want = b.max[i] - b.min[i];
        const r = touched(b, axis, side, size, pos, now && now.key === key ? now : null);
        if (farOff(r.wide, want, size) && !await ctx.ask(`Between the two sides it measures ${show(r.wide)}, but the block should be ${show(want)}. Is it this block, and is ${axis} zero to be in its middle?`, 'YES: SET IT')) { delete last[axis]; return; }
        const out = await ctx.post('/api/setup', { action: 'touch_edge', axis, at: r.at, ...(ctx.index() ? { index: ctx.index() } : {}) });
        if (!out.ok) { ctx.say(out.message); return; }
        last = { ...last, [axis]: { side, pos, key } };
        ctx.info(r.wide === null ? `${axis} is set from the ${name} of the block. Touch the other side too for its middle` : `${axis} is set to the middle between both sides. The block measures ${show(r.wide)}, ${show(want)} was expected`);
        ctx.zeroed(axis);
      };
      seg.append(c);
    }
    d.append(row, el('div', 'lbl', 'It touches this side of the block now'), seg);
    return d;
  }
  box.forget = () => { last = {}; };
  return box;
}
