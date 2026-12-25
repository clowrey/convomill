// vise_body.js - the kinds of vise that can be chosen under This shop, and what each looks like beside its jaws: base, bed, jaw castings, screw, as solid boxes for the 3D view (clamp_view.js draws
// them, vise_view.js puts them in place). A kind brings its sizes along: how far it opens, how wide and high its jaws are. No page and no GPU here. Inches.

/** '' is an ordinary one: its body follows from how wide its jaws are. body: long and across: its base, bed: how high the bed is over the table, back: how far the base goes on behind the jaw that stands still, plate: how thick the hard jaw plates are */
export const KINDS = {
  '': { name: 'An ordinary one, gray' },
  six9: { name: '6 in machine vise, opens 9 in, blue', open: 9, wide: 6, high: 1.735, body: { long: 16.81, across: 7.391, bed: 2.875, back: 2.9, plate: 0.73 } },
};
export const kindOf = (kind) => (Object.hasOwn(KINDS, kind) ? kind : '');

/**
 * at: {still, moves: where the faces of the jaw that stands still and of the other one are along the way they close, out: 1 | -1: which way it goes from the piece to the one that stands still, mid: the middle of the jaws along them, top: of the jaws, bed: where the parallels stand, wide: its jaws, for an ordinary one}
 * -> [{along: [from, to], across: [from, to], zs: [from, to], tone, aside: true where the view need not make room for it}]
 */
export function bodyOf(kind, { still, moves, out, mid, top, bed, wide = 6 }) {
  const k = KINDS[kindOf(kind)], b = k.body || { long: 2.6 * wide, across: 1.2 * wide, bed: 0.46 * wide, back: 0.48 * wide, plate: 0.1 * wide }, tones = k.body ? {} : { steel: 'jaw', blue: 'cast', foot: 'bed' };
  const { long, across, bed: up, back, plate } = b, w = (k.wide || wide) / 2, u = w / 3, list = [], table = bed - up, end = back - long;
  const add = (tone, [u0, u1], [v0, v1], zs, from = still, way = out, aside = true) => { const p = [from + way * u0, from + way * u1].sort((a, b) => a - b); list.push({ tone: tones[tone] || tone, along: p, across: [mid + v0, mid + v1], zs, aside }); };
  // the jaws: hard plates on their castings
  add('steel', [0, plate], [-w, w], [bed, top], moves, -out, false);
  add('steel', [0, plate], [-w, w], [bed, top], still, out, false);
  add('blue', [plate, 3.1 * u], [-w + 0.03, w - 0.03], [bed + 0.01, top - 0.08], moves, -out, false);
  add('blue', [3.1 * u, 3.9 * u], [-0.72 * w, 0.72 * w], [bed + 0.01, top - 0.43 * (top - bed)], moves, -out);
  add('blue', [plate, 2.4 * u], [-w + 0.03, w - 0.03], [bed - 0.02, top - 0.08], still, out, false);
  // the base with its foot, and the two ways the jaw slides on, with the screw between them
  add('foot', [end, back], [-across / 2, across / 2], [table, table + 0.29565 * up]);
  add('blue', [end, back], [-0.88 * w, 0.88 * w], [table + 0.29565 * up, bed - 0.3 * u]);
  for (const s of [-1, 1]) add('rail', [end + 0.6 * u, 0], [Math.min(s * 0.36 * w, s * 0.88 * w), Math.max(s * 0.36 * w, s * 0.88 * w)], [bed - 0.3 * u, bed]);
  add('rail', [end - 0.9 * u, end], [-0.36 * u, 0.36 * u], [bed - 0.52 * up, bed - 0.27 * up]);
  return list;
}
