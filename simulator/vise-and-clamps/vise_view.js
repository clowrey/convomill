// vise_view.js - the vise as solid boxes for the 3D view (clamp_view.js draws them): the bed, both jaws, the parallels under the piece, the stop beside it and the spacer it asks for, for
// one holding of a program (part_hold.js says how it is held). In that holding's own program, inches. No page and no GPU here (tested with node --test).
// Soft jaws (soft_jaws.js) are no boxes: those have a `mesh` of their own. So have the washers and screws of a part that is bolted down (bolted.js).
import { barsBox, barsMesh } from '../../planner/holding/soft_jaws.js';
import { boltBoxes } from '../../planner/holding/bolted.js';
import { stopAt } from '../../planner/holding/part_hold.js';
import { bodyOf } from '../../planner/holding/vise_body.js';

/** what is drawn of a holding's vise. h: the holding as it is kept ({how, box, copies}); o: {place: [x, y] of this one in a row of vises, open: how far its jaws are open (inches), middle: where the
 *  middle of its jaws is along them, when another holding has said it already, kind: which vise the shop has (vise_body.js)}
 *  -> [{lo, hi, tone}]; [] when it is not held in an ordinary vise */
export function viseBoxes(h, { place = [0, 0], open = 0, middle = null, kind = '' } = {}) {
  const how = h && h.how;
  if (!how || how.kind !== 'vise' || !how.at || !how.lies) return [];
  const a = how.jaws === 'Y' ? 1 : 0, b = 1 - a, { box } = h, high = how.high || 1.75, wide = how.wide || 6, z = how.touch && how.touch.at ? how.touch.at[2] : how.lies.z, top = z + how.grip, bed = top - high, mid = middle ?? middleOf(h);
  const out = [];
  const add = (tone, along, across, zs) => { const lo = [0, 0, zs[0]], hi = [0, 0, zs[1]]; lo[a] = along[0] + place[a]; hi[a] = along[1] + place[a]; lo[b] = across[0] + place[b]; hi[b] = across[1] + place[b]; if (hi.every((v, i) => v > lo[i] + 1e-4)) out.push({ lo, hi, tone }); };
  const fixed = how.fixed === 'front' ? 0 : 1, at = how.at.map((v, i) => (i === fixed && how.touch && how.touch.at ? how.touch.at[a] : v)), jaw = [at[0] - (fixed ? open : 0), at[1] + (fixed ? 0 : open)], jaws = [mid - wide / 2, mid + wide / 2];
  const body = bodyOf(kind, { still: jaw[fixed], moves: jaw[1 - fixed], out: fixed ? 1 : -1, mid, top, bed, wide });
  for (const q of body) { const n = out.length; add(q.tone, q.along, q.across, q.zs); if (q.aside && out.length > n) out[n].aside = true; }
  // the parallels stand at the jaws, or side by side under a thin piece
  const gap = how.at[1] - how.at[0], t = Math.min(0.125, gap / 4), long = [Math.max(jaws[0], mid - 3), Math.min(jaws[1], mid + 3)];
  add('parallel', [how.at[0] + 0.02 * gap, how.at[0] + 0.02 * gap + t], long, [bed, z]);
  add('parallel', [how.at[1] - 0.02 * gap - t, how.at[1] - 0.02 * gap], long, [bed, z]);
  // a short piece that sits off the middle of the jaws: the spacer at their other end, as thick as it is, so that the jaw does not tilt (besideNote() in part_hold.js says it in words)
  const off = (how.from + how.to) / 2 - mid;
  if (how.along && Math.abs(off) > 0.02 * wide) {
    const free = off > 0 ? how.from - jaws[0] : jaws[1] - how.to, w = Math.min(1, 0.5 * free), end = off > 0 ? jaws[0] + 0.05 : jaws[1] - 0.05;
    if (w > 0.2) add('spacer', how.at, off > 0 ? [end, end + w] : [end - w, end], [z, top]);
  }
  if (how.touch && how.touch.at) {
    // the stop: below the top of the jaws, so that no cutter gets near it
    const s = how.stop === 'right' ? 1 : -1, face = how.touch.at[b], m = how.touch.beside ? stopAt(how.touch.beside, how.at) : (how.at[0] + how.at[1]) / 2, w = how.touch.beside ? Math.min(0.3, 0.3 * gap, (how.touch.beside[1] - how.touch.beside[0]) / 2) : Math.min(0.3, 0.3 * gap), end = Math.max(0.5, s * (jaws[s > 0 ? 1 : 0] - face) + 0.35), t1 = top - 0.05, t0 = Math.max(bed + 0.02, Math.min(z, t1 - 0.4));
    add('stop', [m - w, m + w], s > 0 ? [face, face + 0.3] : [face - 0.3, face], [t0, t1]);
    add('stop', [m - 0.12, m + 0.12], s > 0 ? [face + 0.3, face + end] : [face - end, face - 0.3], [t0 + 0.08, Math.max(t0 + 0.16, Math.min(t1 - 0.02, t0 + 0.32))]);
  }
  return out;
}
/** the middle of the jaws along them: the vise is not moved, so all holdings after the first take that one's */
export const middleOf = (h) => { const b = h.how.jaws === 'Y' ? 0 : 1; return (h.box.min[b] + h.box.max[b]) / 2; };

/** The vises of a program's stations (whole_view.js), each in its own program. The first in an ordinary vise says where that stands; one whose jaws close the other way, or whose zero is not known, has its own middle.
 *  -> (k, open) => boxes; open: 0 to 1 */
export function visesOf(stations, placesOf = () => [[0, 0]], kind = '') {
  const mids = [];
  let room = null;              // {jaws, middle: as the first station's program has it}
  let zero = [0, 0, 0];
  for (const [k, s] of stations.entries()) {
    // (in soft jaws: the vise as it holds those)
    if (s.h.how.cut && k && stations[k - 1].h.fixture) { zero = zero.map((v, a) => v + s.off[a]); mids.push(mids[k - 1]); continue; }
    zero = zero.map((v, a) => v + s.off[a]);
    const { how } = s.h, b = how.jaws === 'Y' ? 0 : 1;
    if (how.kind !== 'vise') { mids.push(null); continue; }
    const known = room && room.jaws === how.jaws && s.h.zero && s.h.zero.add;
    if (!known) room = { jaws: how.jaws, middle: middleOf(s.h) + zero[b] };
    mids.push(room.middle - zero[b]);
  }
  // (in the other vises of a row the pieces stand as plain blocks, as high and as wide as they go in: only the first one is shown as it is cut)
  const piece = (s, [x, y]) => ({ lo: s.h.box.min.map((v, a) => v + [x, y, 0][a]), hi: s.h.box.max.map((v, a) => v + [x, y, 0][a]), tone: 'piece' });
  return (k, open = 0) => {
    const s = stations[k], jaws = s && (s.h.fixture ? s : s.h.how.cut && stations[k - 1]);
    if (jaws && jaws.h.shape) return (s.h.copies && !s.h.copies.wcs ? placesOf(s.h.copies) : [[0, 0]]).flatMap((place, n) => [...viseBoxes(jaws.h, { place, middle: mids[k], open: 0.35 * open, kind }), ...barsShown(jaws.h, s.h.fixture, place, 0.35 * open, n), ...(n && !open && !s.h.fixture ? [piece(s, place)] : [])]);
    if (s && s.h.how.bolt) return boltsShown(s.h.how.bolt, open);
    return s && mids[k] !== null ? (s.h.copies && !s.h.copies.wcs ? placesOf(s.h.copies) : [[0, 0]]).flatMap((place, n) => [...viseBoxes(s.h, { place, middle: mids[k], open: 0.35 * open, kind }), ...(n && !open ? [piece(s, place)] : [])]) : [];
  };
}
/** soft jaws beside what is cut: the spacer while they are cut themselves (they are the stock then), else the bars with their pocket; n: which vise, in the others they stand as they come out */
function barsShown(h, cutting, place, open, n) {
  const s = h.shape, { min, max } = barsBox(s), a = s.jaws === 'Y' ? 1 : 0, put = (p) => p.map((v, i) => v + (place[i] || 0));
  if (cutting && !n) { const lo = [...min], hi = [...max]; lo[a] = min[a] + s.bar[2]; hi[a] = max[a] - s.bar[2]; hi[2] = s.bottom + s.low; return open ? [] : [{ lo: put(lo), hi: put(hi), tone: 'stop' }]; }
  // (each bar is made once and moved: made anew for each picture while they open, it took longer than the picture)
  let kept = meshes.get(s);
  if (!kept) meshes.set(s, kept = [0, 1].map((side) => barsMesh(s, { side })));
  return kept.map((mesh, side) => { const by = [place[0], place[1], 0]; if (side !== (h.how.fixed === 'front' ? 0 : 1)) by[a] += side ? open : -open; return { lo: put(min), hi: put([max[0], max[1], s.top]), tone: 'bars', mesh, by }; });
}
/** a plate with a part bolted down on it; open: how far washers and screws are off, 0 to 1, as when the part comes and goes: they go up a little, and out of the picture (gone: how much of them) */
const boltsShown = (shape, open) => boltBoxes(shape).filter((b) => open < 1 || !b.off).map((b) => (!open || !b.off ? b : { ...b, gone: open, lo: raised(b.lo, open), hi: raised(b.hi, open), by: raised([0, 0, 0], open) }));
const raised = ([x, y, z], open) => [x, y, z + 0.4 * open];
const meshes = new WeakMap();
