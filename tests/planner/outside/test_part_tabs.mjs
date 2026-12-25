// Round a part that tabs hold in a big block: when the finishing cut comes, nothing may stand beside the part any more but the tabs and the
// short slopes beside them. The paths are cut in a map of heights here; what the planner thinks is gone does not count. And a cutter that
// comes down in the slot of a neighbour, out of one plate, is asked of every place under its edge whether that is gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planPart, cleanCam } from '../../../planner/part_program.js';
import { placePart } from '../../../planner/part_geom.js';
import { follow } from '../../../planner/pockets/part_pockets.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';

const tool = (n, d, comment) => ({ tool: n, diameter: d, comment, profile: parseToolCommentProfile(comment, d) });
const TOOLS = [tool(3, 0.25, '1/4 end mill'), tool(9, 0.5, '1/2 carbide end mill'), tool(12, 0.625, '5/8 end mill'), tool(17, 0.125, '1/8 end mill')];

/** an upright part T high round these points, counterclockwise; the sides from one round point to the next are one round face */
function upright(points, T) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), n = points.length;
  const res = { units: 'inch', bounds: { min: [Math.min(...xs), Math.min(...ys), -T], max: [Math.max(...xs), Math.max(...ys), 0] }, faces: [], verts: [], tris: [], edges: [], threads: [], setups: [{ name: 'top', face: '+Z', origin: 'model' }], holding: [] };
  const add = (f, v, t) => { res.faces.push({ ...f, v: v.length, t: t.length }); res.verts.push(...v.flat()); res.tris.push(...t.flat()); };
  // (seen from the middle of its box no side hides another one)
  const mid = [(res.bounds.min[0] + res.bounds.max[0]) / 2, (res.bounds.min[1] + res.bounds.max[1]) / 2];
  for (const z of [0, -T]) add({ type: 'PLANE' }, [[...mid, z], ...points.map(([x, y]) => [x, y, z])], points.map((_p, i) => (z ? [0, 1 + (i + 1) % n, 1 + i] : [0, 1 + i, 1 + (i + 1) % n])));
  for (let i = 0; i < n;) {
    const on = points[i][2]; let k = i + 1; while (on && k < n && points[k][2] === on) k += 1;
    const line = Array.from({ length: k - i + 1 }, (_v, j) => points[(i + j) % n]), m = line.length;
    add(on ? { type: 'CYLINDER', hole: false, radius: on[2], axis: [on[0], on[1], 0, 0, 0, 1] } : { type: 'PLANE' }, [...line.map(([x, y]) => [x, y, -T]), ...line.map(([x, y]) => [x, y, 0])], line.slice(1).flatMap((_p, j) => [[j, j + 1, m + j], [j + 1, m + j + 1, m + j]]));
    i = k;
  }
  return res;
}
/** round points: from angle a to angle b round x, y */
const bow = (x, y, r, a, b, n) => { const c = [x, y, r]; return Array.from({ length: n }, (_v, i) => { const t = a + (b - a) * i / n; return [x + r * Math.cos(t), y + r * Math.sin(t), c]; }); };
const disc = (d) => bow(d / 2, d / 2, d / 2, 0, 2 * Math.PI, 48);
const link = (w, h) => [...bow(w - h / 2, h / 2, h / 2, -Math.PI / 2, Math.PI / 2, 24), [w - h / 2, h], ...bow(h / 2, h / 2, h / 2, Math.PI / 2, 1.5 * Math.PI, 24), [h / 2, 0]];

/** a plate with round corners */
const plate = (w, h, r) => [[w - r, 0, -1], [w, h - r, 0], [r, h, 1], [0, r, 2]].flatMap(([x, y, q]) => { const c = [[w - r, r], [w - r, h - r], [r, h - r], [r, r]][q + 1], a = q * Math.PI / 2; return [...bow(...c, r, a, a + Math.PI / 2, 12), [c[0] + r * Math.cos(a + Math.PI / 2), c[1] + r * Math.sin(a + Math.PI / 2)]]; });

/** the outline's cuts of this part out of a block that much bigger all round: what stands when the finishing comes, and what goes wrong */
function cutRound(points, { T = 0.6, by = 1, material = 'aluminum', cam = {}, cell = 0.0125 } = {}) {
  const r = upright(points, T), b = r.bounds, wp = { min: [b.min[0] - by, b.min[1] - by, -T], max: [b.max[0] + by, b.max[1] + by, 0], estimated: false };
  const p = planPart(r, r.setups[0], placePart({ ...r, edges: new Float64Array() }, r.setups[0], 'inch').bounds, TOOLS, cleanCam({ material, ...cam }), wp);
  assert.deepEqual(p.errors, []);
  const nx = Math.round((wp.max[0] - wp.min[0]) / cell), ny = Math.round((wp.max[1] - wp.min[1]) / cell), high = new Float32Array(nx * ny), out = { rapid: 0, plan: p };
  const X = (i) => wp.min[0] + (i + 0.5) * cell, Y = (j) => wp.min[1] + (j + 0.5) * cell;
  const cuts = p.cuts.filter((c) => ['outline', 'trim', 'edge'].includes(c.kind)), last = cuts.find((c) => c.kind === 'edge'), first = cuts[0];
  assert.ok(first.kind === 'outline' && last && !cuts.some((c) => c.error));
  // the sides of the part itself, to ask how far a place is from it
  const near = (x, y) => { let d = Infinity; points.forEach(([ax, ay], i) => { const [bx, by1] = points[(i + 1) % points.length], [u, v] = [bx - ax, by1 - ay], t = Math.max(0, Math.min(1, ((x - ax) * u + (y - ay) * v) / (u * u + v * v))); d = Math.min(d, Math.hypot(ax + u * t - x, ay + v * t - y)); }); return d; };
  for (const c of cuts) {
    if (c === last) {
      // beside the part, as wide as the first cutter is, everything is down but where a tab is or its slope
      const D = first.tool.diameter; let most = 0, where = null;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const h = high[j * nx + i]; if (h < -T + 0.075) continue; const [x, y] = [X(i), Y(j)], d = near(x, y); if (d < 0.02 || d > D || Math.hypot(Math.max(b.min[0] - x, 0, x - b.max[0]), Math.max(b.min[1] - y, 0, y - b.max[1])) > D) continue; if (inside(points, x, y)) continue; if (h + T > most) { most = h + T; where = [+x.toFixed(2), +y.toFixed(2)]; } }
      Object.assign(out, { stands: most, where });
    }
    const R = c.tool.diameter / 2; let was = new Map();
    for (const at of c.at) follow(at.path, (m) => {
      if (m.g) was = new Map();
      if (m.z >= 0) return;
      for (let j = Math.max(0, Math.ceil((m.y - R - wp.min[1]) / cell - 0.5)); j < ny && Y(j) <= m.y + R; j++) for (let i = Math.max(0, Math.ceil((m.x - R - wp.min[0]) / cell - 0.5)); i < nx && X(i) <= m.x + R; i++) {
        const k = j * nx + i; if (high[k] <= m.z || Math.hypot(X(i) - m.x, Y(j) - m.y) > R - (m.g ? 0 : 2e-3)) continue;
        if (!m.g) { if (!was.has(k)) was.set(k, high[k]); if (was.get(k) - m.z > out.rapid) Object.assign(out, { rapid: was.get(k) - m.z, at: [c.kind, +m.x.toFixed(3), +m.y.toFixed(3), +m.z.toFixed(3)] }); }
        high[k] = m.z;
      }
    }, 0.01);
  }
  return { ...out, tabs: (first.notes || []).join().includes(' tabs ') };
}
const inside = (points, x, y) => { let on = false; points.forEach(([ax, ay], i) => { const [bx, by] = points[(i + 1) % points.length]; if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) on = !on; }); return on; };

// (a round end touches the part's box in one place only: the way round it begins there, over the tab)
for (const [name, points] of [['a small round part', disc(0.8)], ['a round part', disc(1)], ['a link with round ends', link(3, 0.8)]]) {
  test(`out of a big block, ${name}: all beside it is gone when the finishing cut comes`, () => {
    for (const [material, T] of [['aluminum', 0.3], ['aluminum', 0.6], ['steel', 0.3], ['steel', 0.6]]) {
      const s = cutRound(points, { material, T, cam: { out: 'ngc' } }), says = `${material} ${T} thick: ${s.stands.toFixed(3)} stands at ${s.where}, a rapid into ${s.rapid.toFixed(4)} at ${s.at}`;
      assert.ok(s.tabs, 'it is held by tabs');
      assert.ok(s.stands < 1e-3, says);
      assert.ok(s.rapid < 1e-3, says);
    }
  });
}

test('beside the slot of a neighbour the cutter comes down quickly only where that slot really is, not into the hair of metal at its edge', () => {
  const [w, h, T] = [7.376, 3.751, 0.625];
  for (const [way, nx, ny] of [['left', 2, 1], ['front', 1, 2]]) for (const material of ['aluminum', 'steel']) {
    // (how far apart they are is a round number: the neighbour's slot is a hair further off than this one's own would be)
    const r = upright(plate(w, h, 0.375), T), b = { min: [0, 0, -T], max: [w, h, 0], estimated: false };
    const p = planPart(r, r.setups[0], placePart({ ...r, edges: new Float64Array() }, r.setups[0], 'inch').bounds, TOOLS, cleanCam({ material, out: 'ngc', fast: false, copies: { way: 'plate', nx, ny } }), b), c = p.cuts.find((q) => q.kind === 'outline');
    assert.deepEqual(p.errors, []);
    const R = c.tool.diameter / 2, [dx, dy] = way === 'left' ? [-p.copies.stepX, 0] : [0, -p.copies.stepY], been = [];
    follow(c.at[0].path, (m) => { if (m.g) been.push([m.x + dx, m.y + dy, m.z]); }, 0.005);
    assert.ok(c.after && c.after[way], 'some of the way is left out');
    const steps = []; let downs = 0;
    follow(c.after[way], (m) => steps.push({ ...m }), 0.005);
    steps.forEach((m, i) => {
      if (m.g) { been.push([m.x, m.y, m.z]); return; }
      const from = steps[i - 1], next = steps[i + 1];
      if (!(m.z < -1e-6) || (next && next.line === m.line) || (from && from.line !== m.line && from.z <= m.z)) return;
      downs += 1;
      const here = been.filter((q) => q[2] < m.z + 1e-6 && Math.hypot(q[0] - m.x, q[1] - m.y) < 2 * R);
      for (let a = 0; a < 360; a += 2) { const [x, y] = [m.x + (R - 1e-3) * Math.cos(a * Math.PI / 180), m.y + (R - 1e-3) * Math.sin(a * Math.PI / 180)]; assert.ok(here.some((q) => Math.hypot(q[0] - x, q[1] - y) < R), `${way}, ${material}: T${c.tool.tool} comes down at rapid to ${m.z.toFixed(3)} at ${m.x.toFixed(3)}, ${m.y.toFixed(3)}, where metal stands at ${x.toFixed(4)}, ${y.toFixed(4)}`); }
    });
    assert.ok(downs > 2, `${downs}`);
  }
});
