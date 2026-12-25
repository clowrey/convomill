// blocks_on_sides.mjs - parts with one's own building blocks on several sides (page/build-by-hand/own_blocks.js), for test_own_sides.py:
//   node blocks_on_sides.mjs HOW_MANY [FIRST SEED]  > parts.json      {name: {script, wrong, volume: what stays, counted in cells, threads: [[side, x, y, z on the part]], back: the script brings the form back, same: the part it was kept from}}
import fs from 'node:fs';
import { buildScript, look, newForm, newShape, readScript, takenApart } from '../../page/build-by-hand/build_design.js';
import { cleanBlock, keepOf, newOwn, partOfBlock, rowOf } from '../../page/build-by-hand/own_blocks.js';
import { SIX, onPart } from '../../page/build-by-hand/build_sides.js';
import { sideForm, staysOf } from './side_forms.mjs';

const [, , many = '8', first = '1'] = process.argv, out = {};
const say = (name, form, same = '') => {
  const r = look(form), wrong = r.wrong.filter((q) => !q.warn).map((q) => q.text), k = form.units === 'mm' ? 25.4 : 1;
  if (wrong.length) { out[name] = { wrong }; return; }
  const script = buildScript(form), back = readScript(script), mid = form.from === 'middle' ? r.plate.block.slice(0, 2).map((v) => v / 2) : [0, 0];
  out[name] = { wrong, script, same, back: !!back && buildScript(back) === script, all: r.plate.block.reduce((a, v) => a * v, 1), k, ...staysOf(form, 110),
    threads: (r.flat || r).all.filter((q) => q.ok && q.s.type === 'thread').flatMap((q) => q.items.map((i) => { const [x, y, z] = onPart(r.plateOf(q.on), i.fig.at, i.z); return [q.on, x - mid[0], y - mid[1], z]; })) };
};
for (let seed = Number(first); seed < Number(first) + Number(many); seed += 1) {
  // a pattern, on two sides of a big block, turned and mirrored; and the same taken apart
  const units = seed % 3 ? 'inch' : 'mm', k = units === 'mm' ? 25.4 : 1, n = (v) => String(+(v * k).toFixed(4)), form = { ...newForm(units), from: 'middle' }, s = (kind, more) => ({ ...newShape(kind, form), ...more });
  Object.assign(form.plate, { w: n(4), h: n(3), t: n(0.6) });
  form.shapes = [s('pocket', { w: n(1.1), h: n(0.6), r: n(0.12), x: n(-0.8), y: n(0.5), depth: n(0.3) }), s('hole', { lay: 'one', type: 'cbore', x: n(0.9), y: n(0.8), deep: 'through' }), s('hole', { lay: 'row', way: 'x', n: '3', gap: n(0.5), type: 'thread', thread: units === 'mm' ? 'M5x0.8' : '10-24', x: n(-1.2), y: n(-0.7), deep: 'depth', depth: n(0.5) }), s('slot', { w: n(0.9), h: n(0.2), angle: '30', x: n(0.9), y: n(-0.5), depth: n(0.2) })];
  const { block } = keepOf(form, [0, 1, 2, 3], { name: `Pattern ${seed}` }), big = newForm(seed % 2 ? 'inch' : 'mm'), b = seed % 2 ? 1 : 25.4;
  Object.assign(big.plate, { w: String(8 * b), h: String(7 * b), t: String(6 * b) });
  for (const [on, angle, flip] of [[SIX[seed % 6][0], (seed * 37) % 360, seed % 2], [SIX[(seed + 2) % 6][0], 90 * (seed % 4), !(seed % 2)]]) { const f = { ...big, on, shapes: [] }, P = look(f).plate; big.shapes.push({ ...newOwn(f, rowOf(cleanBlock(block)), { T: P.T, mid: P.mid }), angle: angle ? String(angle) : '', flip: flip ? 'yes' : '' }); }
  say(`${seed}`, big);
  say(`${seed} apart`, takenApart(takenApart(big, 1).form, 0).form, `${seed}`);
  // a part with all sorts on its sides, kept as a whole and put again
  const part = sideForm(seed);
  say(`${seed} part`, part);
  const got = keepOf(part, part.shapes.map((_q, i) => i), { name: `Part ${seed}`, all: true });
  say(`${seed} part again`, partOfBlock(cleanBlock(JSON.parse(JSON.stringify(got.block))), 'corner'), `${seed} part`);
}
fs.writeFileSync(1, JSON.stringify(out));
