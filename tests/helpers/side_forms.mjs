// side_forms.mjs - random parts with something on several sides, as somebody would put them together on the page (page/build-by-hand/build_design.js), for test_build_sides.py:
//   node side_forms.mjs HOW_MANY [FIRST SEED]  > parts.json      {name: {script, volume: what stays, counted in cells, cell, threads: [[side, x, y, z on the part]], form}}
import fs from 'node:fs';
import { buildScript, look, newForm, newShape, readScript } from '../../page/build-by-hand/build_design.js';
import { SIX, farFrom, onPart, piecesLeft } from '../../page/build-by-hand/build_sides.js';

const [, , many = '20', first = '1'] = process.argv;
function dice(seed) {
  let a = seed * 7919 + 13;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function sideForm(seed) {
  const rnd = dice(seed), one = (list) => list[Math.floor(rnd() * list.length)], mm = rnd() < 0.3, k = mm ? 25.4 : 1, say = (lo, hi) => String(+(Math.round((lo + rnd() * (hi - lo)) * (mm ? 25.4 : 20)) / (mm ? 1 : 20)).toFixed(3) || (mm ? 1 : 0.05));
  const form = newForm(mm ? 'mm' : 'inch');
  form.from = one(['corner', 'middle']);
  Object.assign(form.plate, { w: say(2, 5), h: say(1.5, 4), t: say(1, 2.5), r: rnd() < 0.3 ? say(0.2, 0.5) : '' });
  for (let n = 0, tries = 0; n < 3 + 5 * rnd() && tries < 80; tries += 1) {
    form.on = one(SIX.map(([on]) => on));
    const kind = one(['hole', 'hole', 'hole', 'pocket', 'slot', 'step', 'vee']), s = newShape(kind, { ...form, shapes: [] }), P = look({ ...form, shapes: [] }).plate, at = (lo, hi) => say(lo / k + 0.2, hi / k - 0.2);
    Object.assign(s, { x: at(P.left, P.right), y: at(P.front, P.back), deep: one(['through', 'depth']), depth: say(0.15, 0.8 * P.T / k) });
    if (kind === 'hole') Object.assign(s, { lay: one(['one', 'row', 'corners']), way: one(['x', 'y']), n: '2', gap: say(0.5, 1.2), type: one(['drill', 'thread', 'cbore', 'csink', 'ream']), dia: say(0.1, 0.6) });
    if (kind === 'pocket') Object.assign(s, { form: one(['rect', 'round']), w: say(0.4, 1.8), h: say(0.4, 1.4), r: say(0.05, 0.2), dia: say(0.3, 1.2) });
    if (kind === 'slot') Object.assign(s, { w: say(0.5, 1.8), h: say(0.15, 0.45), angle: one(['', '90', '30']) });
    if (kind === 'step') Object.assign(s, { where: one(['front', 'back', 'left', 'right', 'front left', 'back right']), w: say(0.2, 0.8), h: say(0.2, 0.8), r: '' });
    if (kind === 'vee') Object.assign(s, { way: one(['x', 'y']), w: say(0.2, 0.5) });
    form.shapes.push(s);
    // (what ends just at the edge of the plate is warned of: there the wall is nowhere thick, and build123d can lose a later cut)
    const r = look(form);
    if (r.ok && !r.wrong.some((q) => /ends just at the edge/.test(q.text)) && piecesLeft(r.plate, r.cuts()) < 2) n += 1; else form.shapes.pop();
  }
  delete form.on;
  return form;
}
/** the volume that stays, counted in cells; what a drill's point takes under a hole is not in it */
export function staysOf(form, cells = 130) {
  const r = look(form), [L, W, T] = r.plate.block, c = Math.max(L, W, T) / cells, [nx, ny, nz] = [L, W, T].map((v) => Math.max(1, Math.round(v / c))), cuts = r.cuts();
  let stays = 0;
  for (let i = 0; i < nx; i += 1) for (let j = 0; j < ny; j += 1) for (let l = 0; l < nz; l += 1) { const m = [(i + 0.5) * L / nx, (j + 0.5) * W / ny, -(l + 0.5) * T / nz]; if (!cuts.some((q) => farFrom(q, m) < 0)) stays += 1; }
  return { volume: stays * L * W * T / nx / ny / nz, cell: c };
}
if (process.argv[1].endsWith('side_forms.mjs')) {
  const out = {};
  for (let seed = Number(first); seed < Number(first) + Number(many); seed += 1) {
    const form = sideForm(seed), r = look(form), script = buildScript(form), back = readScript(script);
    out[`seed ${seed}`] = { script, form, ...staysOf(form), back: !!back && buildScript(back) === script, says: r.all.map((q) => `${q.on}: ${q.title}, ${q.says}`),
      threads: r.all.filter((q) => q.ok && q.s.type === 'thread').flatMap((q) => q.items.map((i) => [q.on, ...onPart({ ...look({ ...form, on: q.on }).plate }, i.fig.at, i.z)])), middle: form.from === 'middle' ? r.plate.block.slice(0, 2) : null };
  }
  fs.writeFileSync(1, JSON.stringify(out));
}
