#!/usr/bin/env python3
"""Somebody's own building blocks (page/build-by-hand/own_blocks.js) in real build123d: a part with one of everything, kept as a block and put into other plates, turned, mirrored, in a row and in the other
unit. What is cut out of the plate there has to be what was cut out of the first one: as much of it, its middle where that lies now, and turned with it.
Skipped without build123d or node."""
from __future__ import annotations

import json
import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm
from test_build_free import run

ASK = r"""
import { buildScript, look, newForm, newShape, takenApart } from './page/build-by-hand/build_design.js';
import { STARTERS, cleanBlock, keepOf, newOwn, rowOf } from './page/build-by-hand/own_blocks.js';
import { newMade } from './page/build-by-hand/shapes.js';
import { ROWS } from './page/build-by-hand/shapes_data.js';
const K = { inch: 1, mm: 25.4 }, out = {};
const plate = (units, long = 14, from = 'middle') => ({ ...newForm(units), from, plate: { ...newForm(units).plate, w: String(long * K[units]), h: String(long * K[units]), t: String(K[units]) } });
for (const units of ['inch', 'mm']) {
  const form = plate(units), n = (v) => String(+(v * K[units]).toFixed(6)), s = (kind, more) => ({ ...newShape(kind, form), ...more }), made = (id, x, y, more) => ({ ...newMade(form, ROWS.find((q) => q.id === id || q.n === id), { T: K[units], mid: [0, 0] }), x: n(x), y: n(y), ...more });
  form.shapes = [s('pocket', { form: 'rect', w: n(1.5), h: n(0.8), r: n(0.2), x: n(-2.5), y: n(1.8), depth: n(0.3) }), s('hole', { lay: 'one', type: 'cbore', x: n(-2.5), y: n(1.9), deep: 'through' }),
    s('hole', { lay: 'row', way: 'x', n: '4', gap: n(0.5), dia: n(0.21), x: n(-0.8), y: n(2.6), deep: 'depth', depth: n(0.4) }), s('hole', { lay: 'grid', nx: '3', ny: '2', gx: n(0.5), gy: n(0.6), type: 'thread', thread: '1/4-20', x: n(-3.4), y: n(-1.4), deep: 'through' }),
    s('hole', { lay: 'circle', type: 'csink', n: '5', circle: n(1.4), first: '20', x: n(0.6), y: n(0.4), deep: 'through' }), s('slot', { w: n(1.4), h: n(0.3), angle: '35', x: n(1.8), y: n(-1.9), depth: n(0.2) }),
    s('pocket', { form: 'free', path: '-0.5 -0.4 0.1; 0.6 -0.4 0 0.3; 0.5 0.3; -0.2 0.5 0.1', w: n(1.2), h: n(0.9), x: n(-1), y: n(-0.6), depth: n(0.25) }), made('NEMA 17 motor', 3.2, 1.5, { angle: '20' }), made('608', 3.4, -1, { seat: 'shoulder' })];
  const { block } = keepOf(form, form.shapes.map((_s, i) => i), { all: true }), say = (f, put, many = 1) => { const r = look(f); return { wrong: r.wrong.filter((q) => !q.warn), script: buildScript(f), put, many, of: units, k: K[f.units], plate: [r.plate.L, r.plate.W, r.plate.T], mid: r.plate.mid }; };
  out[units] = say(form, null);
  for (const [to, angle, flip, more] of [['inch', '', ''], ['mm', '37.5', ''], ['inch', '90', 'yes'], ['mm', '200', 'yes'], ['inch', '15', '', { n: '2', way: 'y', gap: 'x' }]]) {
    const f = plate(to, 26, 'corner'), k = K[to], o = { ...newOwn(f, rowOf(block), { mid: [0, 0] }), x: String(12 * k), y: String(9 * k), angle, flip, ...more };
    if (more) o.gap = String(8.5 * k);
    f.shapes = [o];
    out[`${units} ${to} ${angle} ${flip}`] = say(f, { at: [12, 9], a: Number(angle), flip: !!flip, gap: more ? 8.5 : 0 }, more ? 2 : 1);
    if (!more) out[`${units} ${to} ${angle} ${flip} apart`] = say(takenApart(f, 0).form, { at: [12, 9], a: Number(angle), flip: !!flip, gap: 0 });
  }
}
for (const raw of STARTERS) { const f = newForm('inch'); f.shapes = [newOwn(f, rowOf(cleanBlock(raw)), { mid: [2, 1.5] })]; const r = look(f); out[raw.id] = { wrong: r.wrong, script: buildScript(f), start: true }; }
console.log(JSON.stringify(out));
"""

BUILD = r"""
import json, sys
sys.path[:0] = sys.argv[1:2]
import mill
from build123d import *
out = {}
for name, q in json.load(sys.stdin).items():
    mill.reset()
    try:
        env = {"__name__": "part"}
        exec(compile(q["script"], name, "exec"), env)
        part = env["part"]
        if q.get("start"):
            out[name] = {"volume": part.volume}
            continue
        L, W, T = q["plate"]
        cut = Pos(q["mid"][0], q["mid"][1]) * extrude(Rectangle(L, W), -T) - part
        # what is cut, in three numbers that turn with it: how much, its middle, and where it is heavy
        k, c = q["k"], cut.center(CenterOf.MASS)
        gx = gy = 0.0
        for s in cut.solids():
            m = s.center(CenterOf.MASS)
            gx += s.volume * (m.X - c.X) ** 2
            gy += s.volume * (m.X - c.X) * (m.Y - c.Y)
        gz = sum(s.volume * (s.center(CenterOf.MASS).Y - c.Y) ** 2 for s in cut.solids())
        out[name] = {"volume": cut.volume / k ** 3, "at": [c.X / k, c.Y / k, c.Z / k], "spread": [gx / k ** 5, gz / k ** 5, gy / k ** 5], "solids": len(part.solids())}
    except Exception as e:
        out[name] = {"error": repr(e)}
print(json.dumps(out))
"""


@unittest.skipUnless(Path(tm.NODE).exists() and tm.build_python(), "no build123d or node")
class OwnBlocksBuilt(unittest.TestCase):
    def test_a_block_cuts_what_the_part_it_came_from_does(self):
        asked = run(tm.NODE, "--input-type=module", "-e", ASK)
        got = run(tm.build_python(), "-B", "-c", BUILD, str(folders.REPO / "planner/python"), data=json.dumps(asked))
        for name, q in asked.items():
            with self.subTest(name):
                self.assertEqual(q["wrong"], [])
                self.assertNotIn("error", got[name], q["script"])
                if q.get("start"):
                    self.assertGreater(got[name]["volume"], 3)
                    continue
                self.assertEqual(got[name]["solids"], 1)
                if not q["put"]:
                    continue
                was, now, put = got[q["of"]], got[name], q["put"]
                self.assertAlmostEqual(now["volume"], q["many"] * was["volume"], delta=2e-4 * was["volume"] * q["many"])
                a, f = math.radians(put["a"]), -1 if put["flip"] else 1
                x, y = f * was["at"][0], was["at"][1]
                want = [put["at"][0] + math.cos(a) * x - math.sin(a) * y, put["at"][1] + math.sin(a) * x + math.cos(a) * y + put["gap"] / 2, was["at"][2]]
                for v, w in zip(now["at"], want):
                    self.assertAlmostEqual(v, w, delta=1e-3)
                if q["many"] == 1:
                    xx, yy, xy = was["spread"][0], was["spread"][1], f * was["spread"][2]
                    c, s = math.cos(a), math.sin(a)
                    for v, w in zip(now["spread"], (c * c * xx - 2 * c * s * xy + s * s * yy, s * s * xx + 2 * c * s * xy + c * c * yy, c * s * (xx - yy) + (c * c - s * s) * xy)):
                        self.assertAlmostEqual(v, w, delta=5e-3 * (xx + yy))


if __name__ == "__main__":
    unittest.main()
