// height_map.mjs - what test_height_map.py draws without a page: the shaders of the map of heights (simulator/metal/stock_hd.js) and what they are
// given, for cuts of which the true heights are known. node tests/helpers/height_map.mjs > cuts.json, and with a file of maps it judges them.
import fs from 'node:fs';
import { buildInstances, bandMesh, capMesh, hollowIn, profileHeight, toolParams, PIECE } from '../../simulator/metal/stock_hd.js';
import { compareHeights } from '../../planner/part_geom.js';

const N = 512, R = 0.125, TOOLS = { 1: { shape: 'flat', diameter: 0.75 }, 2: { shape: 'round', diameter: 0.625, tipDia: 0.25, cornerRadius: R } };
/** once round a disk of this radius in short chords of the true arc, as the service gives them */
const round = (tool, rho, z, [cx, cy] = [0, 0], n = 120) => Array.from({ length: n }, (_v, k) => { const at = (i) => [cx + rho * Math.cos(2 * Math.PI * i / n), cy + rho * Math.sin(2 * Math.PI * i / n), z]; return { type: 'feed', tool, start: at(k), end: at(k + 1), arc: [cx, cy, rho] }; });
const move = (tool, start, end) => ({ type: 'feed', tool, start, end });
// a disk 2 in wide with a round of 1/8 along its top edge, as it should be, and with a true fault
const disk = (more, at, by = 0) => [...round(1, 1.375, -0.3), ...round(2, 1 + R + by, -R - more, at)];
const CUTS = {
  right: disk(0), aside: disk(0, [0.007, 0]), low: disk(0.007), near: disk(0, [0, 0], -0.007),
  // on a slope and down a helix no planner uses such a cutter: it is drawn right all the same
  slope: [move(2, [-0.6, -0.3, -0.05], [0.5, 0.4, -0.35]), ...round(2, 0.9, -0.1).slice(0, 5).map((s, k) => ({ ...s, start: [s.start[0], s.start[1], -0.1 - 0.02 * k], end: [s.end[0], s.end[1], -0.12 - 0.02 * k] }))],
};
const lo = [-1.2, -1.2, -0.7], span = [2.4, 2.4, 0.7];

if (!process.argv[2]) {
  const src = fs.readFileSync(new URL('../../simulator/metal/stock_hd.js', import.meta.url), 'utf8');
  const text = (name) => { const m = new RegExp(`const ${name} = (\`[^\`]*\`);`).exec(src); return m[1].slice(1, -1).replace(/\$\{([A-Z_]+)\}/g, (_q, n) => text(n)); };
  const shaders = Object.fromEntries(['VS_BAND', 'VS_CAP', 'FS_TAG', 'VS_HOLLOW', 'FS_HOLLOW'].map((n) => [n, text(n)]));
  fs.writeFileSync(1, JSON.stringify({ n: N, lo, span, piece: PIECE, shaders, band: [...bandMesh()], cap: [...capMesh()], cuts: Object.entries(CUTS).map(([name, segs]) => { const i = buildInstances(segs, {}, TOOLS); return { name, data: [...i.data], count: i.count, hollow: hollowIn(i.data, 0, i.count) }; }) }));
} else {
  const b = fs.readFileSync(process.argv[2]), all = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), xy = (c) => [lo[0] + ((c % N) + 0.5) * span[0] / N, lo[1] + (Math.floor(c / N) + 0.5) * span[1] / N];
  const part = new Float32Array(N * N), none = new Uint8Array(N * N), t = toolParams({ ...TOOLS[2], radius: 0.3125 });
  // the part by its formula: how far inside the edge a place is says how high it is there
  for (let c = 0; c < part.length; c++) { const d = 1 - Math.hypot(...xy(c)); part[c] = d < 0 ? -0.3 : d < R ? Math.sqrt(R * R - (R - d) ** 2) - R : 0; }
  const answer = {};
  Object.keys(CUTS).forEach((name, k) => {
    const stock = all.subarray(k * N * N, (k + 1) * N * N);
    if (name !== 'slope') { const r = compareHeights({ stock, part, outside: none, w: N, h: N, lo, span, bottom: -0.3, tol: 0.005 }); answer[name] = { gouge: r.gouge, at: r.gougeAt, left: r.left }; return; }
    // the lowest the cutter gets over a place, asked at very many places of each move
    let off = 0;
    for (let c = 0; c < stock.length; c += 97) {
      const q = xy(c); let z = 0;
      for (const s of CUTS.slope) for (let i = 0; i <= 2000; i++) {
        const u = i / 2000, a = s.arc ? Math.atan2(s.start[1], s.start[0]) + u * 2 * Math.PI / 120 : 0, p = s.arc ? [0.9 * Math.cos(a), 0.9 * Math.sin(a)] : [0, 1].map((x) => s.start[x] + (s.end[x] - s.start[x]) * u), r = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (r <= t[1] - 1e-6) z = Math.min(z, s.start[2] + (s.end[2] - s.start[2]) * u + profileHeight(t, r));
      }
      const high = stock[c] - z; if (Math.abs(high) > Math.abs(off)) off = high;
    }
    answer[name] = { off };
  });
  fs.writeFileSync(1, JSON.stringify(answer));
}
