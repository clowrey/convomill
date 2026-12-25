// holder_check.js - does a holder, or the spindle's nose, hit anything in a program that is there, whoever wrote it? Every move of it, rapid ones too, against the block as the moves before
// have left it, the vise as it is drawn, the clamps, and other pieces that stand beside it. The planner's own look (part_holder.js) is made on the cuts before there is a text;
// this one knows nothing of that. A program whose tools never get so far down costs one look at each move. Inches, in the program of each holding. No page here (node --test test_holder.mjs).
import { holderOf, ringsOf, canStick } from '../tools/holder.js';
import { bent } from './undercut_check.js';

const TOUCH = 0.01;          // nearer than this is a hit; so much and more the plan keeps clear (0.03 in part_reach.js)
const CELLS = 200;           // squares along the longer side of the block
const LOOKS = 1e8;           // squares looked at, at most: of a program that is all wrong enough is known by then

/** what sits over each tool of a program: Map(number -> {holder, rings, out: how far it sticks out, can, asked: how far it would have to by the program, 0: it doesn't say}). tools: [{tool, diameter, comment, profile}] in inches; asked(n): what the program says, or 0 */
export function setTools(tools, holders, asked = () => 0) {
  return new Map(tools.filter((t) => t.diameter > 0).map((t) => { const holder = holderOf(t, holders), can = canStick(t), want = asked(t.tool) || 0; return [t.tool, { tool: t, holder, rings: ringsOf(holder), can, asked: want, out: want > 0 ? Math.min(want, can.most) : can.most }]; }));
}

/** what a cutter takes away at a distance from its middle: how much higher than its tip, or null: nothing is counted (then more stands than really does) */
function shapeOf(t) {
  const shape = (t.profile || {}).shape || 'flat', R = t.diameter / 2, cr = shape === 'ball' ? R : shape === 'bull' ? (t.profile.corner_radius || 0) : 0;
  if (['chamfer', 'tslot', 'round'].includes(shape) || /\btap\b|thread|engrav|dovetail/i.test(t.comment || '')) return null;
  return { R, up: (d) => (d <= R - cr ? 0 : cr - Math.sqrt(Math.max(0, cr * cr - (d - R + cr) ** 2))) };
}

/**
 * o: {segments: the program's moves, set: setTools(), places: [{from, to: which moves, block: {min, max} or null: what lies there at first, boxes: [{lo, hi, tone}] what stands there}]}
 * -> {hits: [{tool, need: how far it would have to stick out, out, at: [x, y, z] of the tip, i: which move, what: 'block' | 'vise' | 'clamp' | 'piece', nose, rapid, place, moves}], the worst first, one for each tool,
 *     bad: Set of all moves where one hits, more: there may be others: it was too much to look at, looked: how many places had to be looked at}
 */
export function checkHolders({ segments, set, places }) {
  const worst = new Map(), bad = new Set();
  let spent = 0, more = false, looked = 0;
  places.forEach((place, n) => {
    const { block, boxes = [], from, to } = place, tops = boxes.map((b) => b.hi[2]), top = Math.max(block ? block.max[2] : -Infinity, ...tops);
    if (top === -Infinity) return;
    /** could anything of it be low enough at all */
    const low = (s) => { const q = set.get(s.tool); return !!q && s.type !== 'probe' && Math.min(s.start[2], s.end[2]) + q.out < top - TOUCH; };
    let last = -1;
    for (let i = from; i < to; i++) if (low(segments[i])) last = i;
    if (last < 0) return;
    const map = block ? mapOf(block) : null;
    for (let i = from; i <= last && !more; i++) {
      const s = segments[i], q = set.get(s.tool);
      if (!q || s.type === 'probe') continue;
      // (the move that leads into a holding begins in the one before it)
      const pts = i === from && from ? [s.end, s.end] : s.points && s.points.length > 1 ? s.points : s.arc ? bent(s) : [s.start, s.end], look = low(s), cut = map && s.type !== 'rapid' ? (q.shape === undefined ? (q.shape = shapeOf(q.tool)) : q.shape) : null;
      const step = map ? map.cell : 0.04;
      for (let k = 1; k < pts.length; k++) {
        const [a, b] = [pts[k - 1], pts[k]], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        // (down to where it is at the end: what it takes on the way is higher)
        if (look) { const m = Math.max(1, Math.ceil(L / (2 * step))); for (let j = k > 1 ? 1 : 0; j <= m; j++) test(a.map((v, c) => v + (b[c] - v) * j / m), s, i, q, n, L); }
        // (a wide cutter in longer steps: what stays between them at its rim is thinner than a square)
        if (cut) { const flat = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(flat / Math.max(step, Math.sqrt(2 * cut.R * step)))); if (map.reaches(a, b, cut.R)) for (let j = 0; j <= m; j++) spent += map.cut(a.map((v, c) => v + (b[c] - v) * j / m), cut); }
        if (spent > LOOKS) { more = true; break; }
      }
    }
    function test(p, s, i, q, n) {
      looked += 1;
      for (const ring of q.rings) {
        const z = p[2] + q.out + ring.up + TOUCH;
        if (z >= top) break;
        let high = -Infinity, what = '';
        const r = ring.r - TOUCH;
        boxes.forEach((b) => { if (b.hi[2] <= Math.max(z, high)) return; const dx = Math.max(b.lo[0] - p[0], 0, p[0] - b.hi[0]), dy = Math.max(b.lo[1] - p[1], 0, p[1] - b.hi[1]); if (dx * dx + dy * dy < r * r) { high = b.hi[2]; what = ['jaw', 'bed', 'parallel', 'stop'].includes(b.tone) ? 'vise' : b.tone === 'piece' ? 'piece' : 'clamp'; } });
        if (map && block.max[2] > Math.max(z, high)) { const h = map.highest(p[0], p[1], r); spent += map.count; if (h > Math.max(z, high)) { high = h; what = 'block'; } }
        if (high <= z) continue;
        const need = high - p[2] - ring.up + 0.03, was = worst.get(s.tool);
        bad.add(i);
        if (!was || need > was.need) worst.set(s.tool, { tool: s.tool, need, out: q.out, at: p, i, what, nose: ring === q.rings[q.rings.length - 1] && ring.up >= q.holder.high - 1e-6, rapid: s.type === 'rapid', place: n });
      }
    }
  });
  return { hits: [...worst.values()].sort((a, b) => (b.need - b.out) - (a.need - a.out)), bad, more, looked };
}

/** the block's heights while it is cut. {cell, cut(p, shape), highest(x, y, r), reaches(a, b, r), count: squares the last look took} */
function mapOf({ min, max }) {
  const cell = Math.max(0.01, Math.max(max[0] - min[0], max[1] - min[1]) / CELLS), nx = Math.max(1, Math.ceil((max[0] - min[0]) / cell)), ny = Math.max(1, Math.ceil((max[1] - min[1]) / cell)), z = new Float32Array(nx * ny).fill(max[2]);
  const span = (c, r, o, n) => [Math.max(0, Math.ceil((c - r - o) / cell - 0.5)), Math.min(n - 1, Math.floor((c + r - o) / cell - 0.5))];
  // (how high a square of 16 x 16 can still be at most: most of them are looked at once and never again)
  const B = 16, bx = Math.ceil(nx / B), by = Math.ceil(ny / B), up = new Float32Array(bx * by).fill(max[2]), old = new Uint8Array(bx * by);
  const roof = (b) => { if (old[b]) { let h = -Infinity; const i0 = (b % bx) * B, j0 = Math.floor(b / bx) * B; for (let j = j0; j < Math.min(ny, j0 + B); j++) for (let i = i0; i < Math.min(nx, i0 + B); i++) if (z[j * nx + i] > h) h = z[j * nx + i]; up[b] = h; old[b] = 0; me.count += B * B; } return up[b]; };
  const me = {
    cell, count: 0,
    reaches: (a, b, r) => Math.min(a[2], b[2]) < max[2] && Math.max(a[0], b[0]) + r > min[0] && Math.min(a[0], b[0]) - r < max[0] && Math.max(a[1], b[1]) + r > min[1] && Math.min(a[1], b[1]) - r < max[1],
    cut([x, y, tip], { R, up: rise }) {
      const [j0, j1] = span(y, R, min[1], ny);
      let n = 0;
      for (let j = j0; j <= j1; j++) {
        const dy = min[1] + (j + 0.5) * cell - y, [i0, i1] = span(x, Math.sqrt(Math.max(0, R * R - dy * dy)), min[0], nx);
        for (let i = i0; i <= i1; i++) { const h = tip + rise(Math.hypot(min[0] + (i + 0.5) * cell - x, dy)), c = j * nx + i; if (z[c] > h) { z[c] = h; old[Math.floor(j / B) * bx + Math.floor(i / B)] = 1; } }
        n += Math.max(0, i1 - i0 + 1);
      }
      return n;
    },
    highest(x, y, r) {
      me.count = 0;
      let h = -Infinity;
      const [i0, i1] = span(x, r, min[0], nx), [j0, j1] = span(y, r, min[1], ny);
      if (i0 > i1 || j0 > j1) return h;
      for (let J = Math.floor(j0 / B); J <= Math.floor(j1 / B); J++) for (let I = Math.floor(i0 / B); I <= Math.floor(i1 / B); I++) {
        if (roof(J * bx + I) <= h) continue;
        for (let j = Math.max(j0, J * B); j <= Math.min(j1, J * B + B - 1); j++) {
          const dy = min[1] + (j + 0.5) * cell - y, w = r * r - dy * dy;
          if (w < 0) continue;
          for (let i = Math.max(i0, I * B); i <= Math.min(i1, I * B + B - 1); i++) { const dx = min[0] + (i + 0.5) * cell - x; if (dx * dx <= w && z[j * nx + i] > h) h = z[j * nx + i]; }
          me.count += B;
        }
      }
      return h;
    },
  };
  return me;
}

const THINGS = { block: 'the block', vise: 'the vise', clamp: 'a clamp', piece: 'the piece beside it' };
/** one of them in words, for the card. name: the tool's; len(v): a length in words; q: setTools()'s for it */
export function hitWords(h, q, name, len) {
  const what = h.nose ? 'the spindle\'s nose' : `its holder (${q.holder.name.toLowerCase()})`, guess = [...(q.can.sure ? [] : ['how long it is']), ...(q.holder.sure ? [] : ['its holder']), ...(h.nose && !q.holder.nose.sure ? ['the spindle\'s nose'] : [])];
  // (it can stick out further than the program says: then that is all there is to do)
  const say = h.need <= q.can.most ? `Let it stick out ${len(h.need)} or more` : `It would have to stick out ${len(h.need)}, and it can ${len(q.can.most)}`;
  return `${name}: ${what} hits ${THINGS[h.what]}${h.rapid ? ' on a rapid move' : ''}. ${say}${guess.length ? `. Assumed: ${guess.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : ''}`;
}
