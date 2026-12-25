// shop_shelf.js - which piece of the shop's shelf a part is cut from: every bar, plate and offcut of its material, laid every way it can lie, with what is
// sawn off and what is left over; the one that wastes least comes first, of those that the vise can hold. No page here (test_shop_shelf.mjs); the page:
// next_shelf.js, who keeps it: shop_shelf.py. Lengths are inches.
//
// A piece: {id, kind: 'bar' | 'plate', off: an offcut, size: [long, wide, thick], material, many, price}. A bar is sawn to length only, a plate (and an offcut
// of one) both ways. What was sawn is rough, so there the block is bigger than the part all round; the other sides may be just as big as the part.
import { fitsBlock, cleanVise } from '../../planner/holding/part_hold.js';
import { sizeWords } from '../tools/tool_lists.js';

const KERF = 0.1;                       // what a saw turns to chips
const ROUGH = 0.125;                    // on each side that was sawn: comes off when the part is cut
const WORTH = 0.5;                      // less than that is milled off, not sawn off
const KEEP = 1;                         // a piece narrower or shorter than this is no offcut, it is scrap
const NEAR = 1e-3;
const vol = (s) => s[0] * s[1] * s[2];
const LAY = [[0, 1, 2], [1, 0, 2], [0, 2, 1], [2, 0, 1], [1, 2, 0], [2, 1, 0]];        // which side of the piece lies along X, Y and Z
const saws = (piece, i) => (piece.kind === 'bar' ? i === 0 : i < 2);
/** sawn to an eighth of an inch, or a millimetre */
const up = (v, mm) => (mm ? Math.ceil(v * 25.4 - 1e-6) / 25.4 : Math.ceil(v * 8 - 1e-6) / 8);

/** what is left of a piece when a block of `take` (along its own long, wide and thick side) has been sawn off: the way that leaves the biggest piece. [{kind, size}], without what is only scrap */
export function leftOver(piece, take) {
  const [L, W, T] = piece.size, [a, b] = take, cutL = L - a > NEAR, cutW = W - b > NEAR, one = (l, w) => (l >= KEEP && w >= Math.min(KEEP, W) ? [{ kind: piece.kind, size: [Math.max(l, w), Math.min(l, w), T].map((v) => +v.toFixed(3)) }] : []);
  if (piece.kind === 'bar') return cutL && L - a - KERF >= KEEP ? [{ kind: 'bar', size: [+(L - a - KERF).toFixed(3), W, T] }] : [];
  const ends = L - a - KERF, sides = W - b - KERF;
  const ways = [[...(cutL ? one(ends, W) : []), ...(cutW ? one(a, sides) : [])], [...(cutW ? one(L, sides) : []), ...(cutL ? one(ends, b) : [])]].map((w) => w.sort((p, q) => vol(q.size) - vol(p.size)));
  const [p, q] = ways, big = (w) => (w[0] ? vol(w[0].size) : 0);
  // (an offcut has to stay thinner than it is wide, or it is no plate any more)
  return (big(q) > big(p) + 1e-6 ? q : p).filter((x) => x.size[1] >= T - 1e-6);
}

/**
 * Every piece that a part can be cut from, the best first: [{piece, block: [x, y, z], saw: what is sawn off, along the piece's own sides, or null: it goes in as it is, left: leftOver()'s, waste: cubic inches that become chips or
 * scrap, holds: the vise can hold it, says: [what there is to see to], cost: what is used up of it, or null}]
 * need: {part: [x, y, z] as it lies, under: how much of the block stands under it for the jaws, material, held: '' | 'vise' | 'clamps', mm}; vise: the shop's; travel: [x, y, z] the machine reaches, or null
 */
export function proposals(pieces, need, { vise = null, travel = null } = {}) {
  const { part, under = 0, material, held = '', mm = false } = need, v = cleanVise(vise), len = (n) => (mm ? `${+(n * 25.4).toFixed(1)} mm` : `${+n.toFixed(3)} in`), out = [];
  if (!part || !part.every((n) => n > 0 && Number.isFinite(n))) return out;
  const wants = [part[0], part[1], part[2] + under];
  for (const piece of pieces) {
    if (piece.material !== material || !(piece.many > 0)) continue;
    let best = null;
    for (const lay of LAY) {
      const block = [0, 0, 0], take = [...piece.size];
      let ok = true;
      for (const axis of [0, 1, 2]) {
        const i = lay[axis], have = piece.size[i], rough = saws(piece, i), want = wants[axis] + (rough ? 2 * ROUGH : 0);
        if (have < want - NEAR) { ok = false; break; }
        const to = rough ? up(want, mm) : have;
        // (a bit too long is milled off: nobody saws that)
        take[i] = rough && have - to > KERF + WORTH ? to : have;
        block[axis] = take[i];
      }
      if (!ok || (travel && block.some((n, a) => travel[a] > 0 && n > travel[a] + NEAR))) continue;
      const fits = held === 'clamps' ? { ok: true, says: [] } : fitsBlock(block, v, len);
      if (held === 'vise' && !fits.ok) continue;
      const saw = take.some((n, i) => piece.size[i] - n > NEAR) ? take : null, left = saw ? leftOver(piece, take) : [], gone = vol(piece.size) - left.reduce((n, q) => n + vol(q.size), 0);
      const p = { piece, block: block.map((n) => +n.toFixed(4)), saw, left, waste: gone - vol(part), holds: fits.ok, says: fits.says, cost: piece.price > 0 ? piece.price * gone / vol(piece.size) : null };
      if (!best || before(p, best) < 0) best = p;
    }
    if (best) out.push(best);
  }
  return out.sort(before);
}
/** which of two is the better one: what can be held first, then what wastes less; of two that waste about the same an offcut, and the smaller piece: the big one is good for something else */
function before(a, b) {
  if (a.holds !== b.holds) return a.holds ? -1 : 1;
  const rank = (p) => p.waste * (p.piece.off ? 0.9 : 1) + 1e-3 * p.left.reduce((n, q) => n + vol(q.size), 0);
  const d = rank(a) - rank(b);
  return Math.abs(d) > 1e-6 ? d : vol(a.piece.size) - vol(b.piece.size) || (a.piece.id < b.piece.id ? -1 : 1);
}
/** the biggest pieces of a material don't do either: why, or '' when nothing of it is there */
export const nothingFits = (pieces, material) => (pieces.some((q) => q.material === material && q.many > 0) ? 'Nothing on the shelf is big enough for it' : pieces.length ? 'Nothing of this material is on the shelf' : '');

// ------------------------------------------------------------------ in words
const one = (v, mm) => (mm ? String(+(v * 25.4).toFixed(1)) : sizeWords(v, false).replace(/ in$/, ''));
/** '12 × 6 × 1/2 in' */
export const sizeSaid = (size, mm) => `${size.map((v) => one(v, mm)).join(' \u00d7 ')} ${mm ? 'mm' : 'in'}`;
export const kindSaid = (q) => (q.off ? (q.kind === 'bar' ? 'Offcut of a bar' : 'Offcut') : q.kind === 'bar' ? 'Bar' : 'Plate');
export const pieceSaid = (q, mm) => `${kindSaid(q)}, ${sizeSaid(q.size, mm)}`;
/** what is sawn off, in a sentence */
export function sawSaid({ piece, saw }, mm) {
  if (!saw) return 'It goes in as it is.';
  if (piece.kind === 'bar') return `Saw ${one(saw[0], mm)} ${mm ? 'mm' : 'in'} off it.`;
  const [l, w] = [0, 1].map((i) => piece.size[i] - saw[i] > NEAR);
  return l && w ? `Saw ${sizeSaid(saw.slice(0, 2).sort((a, b) => b - a), mm)} out of it.` : `Saw ${one(saw[l ? 0 : 1], mm)} ${mm ? 'mm' : 'in'} off its ${l ? 'length' : 'width'}.`;
}
export const leftSaid = ({ left }, mm) => (left.length ? `Left over: ${left.map((q) => sizeSaid(q.size, mm)).join(' and ')}.` : '');

// ------------------------------------------------------------------ a program and its piece
/** what is kept with a program (shop_shelf.py): p: one of proposals() */
export const useOf = (p) => ({ id: p.piece.id, block: p.block, saw: p.saw ? [p.saw] : [], left: p.left });
/** is this still the block that was chosen? block: {min, max} of the loaded program */
export const sameBlockAs = (use, block) => !!use && !!block && !block.estimated && use.block.every((v, i) => Math.abs(v - (block.max[i] - block.min[i])) < 4e-3);
/** has a run ended well that nobody has been asked about? run: the newest one of this program (run_log.py), or null */
export const toAsk = (use, run) => !!use && !!run && run.ended === 'finished' && run.id > use.run;
