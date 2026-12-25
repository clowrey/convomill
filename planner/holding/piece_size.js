// piece_size.js - how big the piece is that goes into the vise at a holding (part_whole.js): not the raw block any more when the holdings before have cut its sides away. For the words
// beside a holding, and for the setup sheet. No page here (test_piece_size.mjs).
const GRID = 40, NEAR = 0.004;

/**
 * piece: pieceIn()'s of part_hold.js {min, max: the raw block as it lies here, solid(x, y, z), exact(axis, v)}; own: {min, max}: the part itself there. Inches.
 * All of the part is still in the piece, so only what stands out beyond it is looked for: from outside, layer by layer, to the first metal. Layers are a hundredth apart, and what is
 * thinner than a fortieth of the piece is not seen.
 * -> {min, max}: the box round what is there
 */
export function pieceBox(piece, own) {
  const { min, max, solid } = piece, out = { min: [...min], max: [...max] };
  if (!own) return out;
  const layer = (axis, v) => {
    const [b, c] = [0, 1, 2].filter((a) => a !== axis), p = [0, 0, 0];
    p[axis] = v;
    for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) { p[b] = min[b] + (i + 0.5) / GRID * (max[b] - min[b]); p[c] = min[c] + (j + 0.5) / GRID * (max[c] - min[c]); if (solid(...p)) return true; }
    return false;
  };
  for (const axis of [0, 1, 2]) for (const [key, way] of [['min', 1], ['max', -1]]) {
    const from = piece[key][axis], to = own[key][axis], far = (to - from) * way, n = Math.ceil(far / 0.01);
    if (!(far > NEAR)) continue;
    let i = 0;
    while (i < n && !layer(axis, from + way * Math.min(far - NEAR / 2, (i + 0.5) / n * far))) i += 1;
    if (!i) continue;
    if (i === n) { out[key][axis] = to; continue; }
    // (between the last empty layer and this one)
    let [a, b] = [from + way * (i - 0.5) / n * far, from + way * (i + 0.5) / n * far];
    for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (layer(axis, m)) b = m; else a = m; }
    const flat = piece.exact ? piece.exact(axis, b) : null;
    out[key][axis] = flat ?? b;
  }
  return out;
}
/** how thick it is between the jaws: at the very faces they touch, where those are known, and not as fine as the map that they were found on. how: inVise()'s in part_hold.js */
export function thickOf(how, piece) {
  const axis = how.jaws === 'X' ? 0 : 1, at = how.at.map((v) => (piece.exact && piece.exact(axis, v)) ?? v);
  return at[1] - at[0];
}
