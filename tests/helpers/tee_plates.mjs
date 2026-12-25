// tee_plates.mjs - random plates with T-slots as somebody puts them together on the page (page/build-by-hand/build_design.js), for test_undercut_check.py:
//   node tee_plates.mjs HOW_MANY [FIRST SEED] > scripts.json      {name: its Python}
import fs from 'node:fs';
import { buildScript, look, newForm, newShape } from '../../page/build-by-hand/build_design.js';

const [, , many = '6', first = '1'] = process.argv, out = {};
function dice(seed) {
  let a = seed * 7919 + 13;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
for (let seed = Number(first); seed < Number(first) + Number(many); seed++) {
  const rnd = dice(seed), one = (list) => list[Math.floor(rnd() * list.length)], mm = rnd() < 0.4, f = newForm(mm ? 'mm' : 'inch'), n = mm ? 2 : 16;
  const say = (a, b) => String(+(Math.round((a + rnd() * (b - a)) * (mm ? 25.4 : 1) * n) / n).toFixed(4)), add = (make) => { for (let t = 0; t < 30; t++) { const s = make(); if (look({ ...f, shapes: [...f.shapes, s] }).wrong.length) continue; f.shapes.push(s); return; } };
  f.from = one(['corner', 'middle']);
  Object.assign(f.plate, { form: 'rect', w: say(3, 7), h: say(3, 6), t: say(0.8, 1.4), r: rnd() < 0.3 ? say(0.1, 0.3) : '' });
  const way = one(['x', 'y']), nut = one(['1/4', '1/4', '5/16', '3/8']);
  for (let i = 1 + Math.floor(rnd() * 3); i > 0; i--) add(() => ({ ...newShape('tee', f), way, nut, ...(rnd() < 0.7 ? { [way === 'x' ? 'y' : 'x']: f.from === 'middle' ? say(-2, 2) : say(0.5, 5) } : {}), ...(rnd() < 0.6 ? { depth: say(0.4, 0.9) } : {}) }));
  for (let i = Math.floor(rnd() * 3); i > 0; i--) add(() => newShape(one(['hole', 'hole', 'pocket', 'slot']), f));
  if (f.shapes.some((q) => q.kind === 'tee')) out[`P${seed}`] = buildScript(f);
}
fs.writeFileSync(1, JSON.stringify(out));
