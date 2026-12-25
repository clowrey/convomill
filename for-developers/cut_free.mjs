// cut_free.mjs - what is no longer there when a part has been cut free of its block: the frame round it and what fell out of its windows. For the models of check_sides.mjs and
// check_load.mjs, which would else let the frame stand for ever, and find every later cutter that comes down beside the part to go through it.
// It takes nobody's word for it: a frame that is held by more than tabs stays where it is, and that is said (`held`).

/** Where the part is, seen along one axis: a 1 for each column of cells that it stands in. -> {over, high: how high it is along that axis} */
function shadowOf(tri, ax, lo, D, N) {
  const [u, v] = [0, 1, 2].filter((a) => a !== ax), over = new Uint8Array(N[u] * N[v]);
  let [low, top] = [Infinity, -Infinity];
  for (let t = 0; t < tri.length; t += 9) {
    const p = [0, 3, 6].map((o) => [(tri[t + o + u] - lo[u]) / D[u] - 0.5, (tri[t + o + v] - lo[v]) / D[v] - 0.5]), [[ax1, ay], [bx, by], [cx, cy]] = p, d = (bx - ax1) * (cy - ay) - (cx - ax1) * (by - ay);
    for (const o of [0, 3, 6]) { low = Math.min(low, tri[t + o + ax]); top = Math.max(top, tri[t + o + ax]); }
    if (Math.abs(d) < 1e-12) continue;
    for (let j = Math.max(0, Math.ceil(Math.min(ay, by, cy))); j <= Math.min(N[v] - 1, Math.max(ay, by, cy)); j++) for (let i = Math.max(0, Math.ceil(Math.min(ax1, bx, cx))); i <= Math.min(N[u] - 1, Math.max(ax1, bx, cx)); i++) {
      const a = ((i - ax1) * (cy - ay) - (cx - ax1) * (j - ay)) / d, b = ((bx - ax1) * (j - ay) - (i - ax1) * (by - ay)) / d;
      if (a >= -1e-9 && b >= -1e-9 && a + b <= 1 + 1e-9) over[j * N[u] + i] = 1;
    }
  }
  return { over, high: top - low };
}

/**
 * Takes out of `metal` what no longer hangs on the part. metal: a number for each cell, x first, then y, then z; full: that of a whole one; lo, D, N: where the cells begin, how big and how many they are;
 * tri: the part's skin in the same coordinates; ax: the axis that the cutters stood along; tabs: true: the part hangs in its frame by tabs, which are sawn through and filed off; 'skin': or by a skin all round it, that was left on purpose
 * look: nothing is taken out, it is only looked at
 * -> {gone: how many cubic inches, ring: those of them that reach the block's edge, held: the block's rim still hangs on the part by more than that}
 */
export function cutFree(metal, { full = 1, lo, D, N, tri, ax, tabs = false, look = false }) {
  const [u, v] = [0, 1, 2].filter((a) => a !== ax), step = [1, N[0], N[0] * N[1]], { over, high } = shadowOf(tri, ax, lo, D, N), n = N[u] * N[v], thick = new Float32Array(n), mine = new Uint8Array(n), go = [];
  // (a tab is no higher than 0.075, part_piece.js, and of a thin part no more than half of it, part_free.js)
  const thin = Math.min(0.08, 0.8 * high);
  for (let c = 0; c < n; c++) { const at = (c % N[u]) * step[u] + Math.floor(c / N[u]) * step[v]; let s = 0; for (let l = 0; l < N[ax]; l++) s += metal[at + l * step[ax]]; thick[c] = s / full * D[ax]; if (over[c] && s) { mine[c] = 1; go.push(c); } }
  // (tabs are here and there. What is left nearly all of the way round is a cut that did not go deep enough)
  let [round, low] = [0, 0];
  if (tabs === true) for (let c = 0; c < n; c++) { if (over[c]) continue; const i = c % N[u], j = (c - i) / N[u]; if ((i && over[c - 1]) || (i < N[u] - 1 && over[c + 1]) || (j && over[c - N[u]]) || (j < N[v] - 1 && over[c + N[u]])) { round += 1; if (thick[c] > 0.1 * thin && thick[c] <= thin) low += 1; } }
  const most = tabs && !(low > 0.8 * round) ? thin : 0;
  let held = false;
  while (go.length) {
    const c = go.pop(), i = c % N[u], j = (c - i) / N[u];
    if (!over[c] && (!i || !j || i === N[u] - 1 || j === N[v] - 1)) held = true;
    for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) { if (a < 0 || b < 0 || a >= N[u] || b >= N[v]) continue; const q = b * N[u] + a; if (!mine[q] && thick[q] > most) { mine[q] = 1; go.push(q); } }
  }
  let [gone, ring] = [0, 0];
  // what hangs on the block's edge instead
  const edge = new Uint8Array(n), put = (i, j) => { const c = j * N[u] + i; if (!edge[c] && !mine[c] && thick[c]) { edge[c] = 1; go.push(c); } };
  for (let i = 0; i < N[u]; i++) { put(i, 0); put(i, N[v] - 1); }
  for (let j = 0; j < N[v]; j++) { put(0, j); put(N[u] - 1, j); }
  while (go.length) { const c = go.pop(), i = c % N[u], j = (c - i) / N[u]; ring += thick[c] * D[u] * D[v]; if (i) put(i - 1, j); if (j) put(i, j - 1); if (i < N[u] - 1) put(i + 1, j); if (j < N[v] - 1) put(i, j + 1); }
  for (let c = 0; c < n; c++) { if (mine[c] || !thick[c]) continue; gone += thick[c] * D[u] * D[v]; if (look) continue; const at = (c % N[u]) * step[u] + Math.floor(c / N[u]) * step[v]; for (let l = 0; l < N[ax]; l++) metal[at + l * step[ax]] = 0; }
  return { gone, ring, held };
}
/** how wide a cutter is so high over its tip: what is further out than that where the metal's top is, is over all metal. p: its profile, r: its radius */
export function wideAt(p, r, h) {
  if (h <= 0) return 0;
  const c = p.shape === 'ball' ? r : p.shape === 'bull' ? p.corner_radius || 0 : 0;
  if (c) return h >= c ? r : Math.min(r, r - c + Math.sqrt(c * c - (c - h) ** 2) + 1e-6);
  return p.tip_angle ? Math.min(r, (p.tip_dia || 0) / 2 + h * Math.tan(p.tip_angle * Math.PI / 360) + 1e-6) : r;
}
/** does this holding begin with a part that is sawn out of its frame: what the program says at the stop before it */
export const sawnOut = (say) => /\bsaw it out of its block\b/i.test(say || '');
