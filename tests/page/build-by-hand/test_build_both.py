#!/usr/bin/env python3
"""A traced outline with ready-made shapes on it, as test_build_both.mjs puts them together on the page: a gasket with a bearing, a motor turned by 20 degrees and holes read from a photo, and an L with a motor and a bearing
that lies in a traced recess. Their scripts are built in real build123d, their volume is held against what the page reckons, a program is made of each in both kinds, and the seats of the bearings are
measured on the moves of LinuxCNC's own interpreter. Skipped without build123d, node or LinuxCNC's interpreter."""
from __future__ import annotations

import json
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm
from test_build_free import BUILD, run
from test_shapes import bore


ASK = r"""
import { area, buildScript, inUnits, look, newForm, newShape } from './page/build-by-hand/build_design.js';
import { newMade } from './page/build-by-hand/shapes.js';
import { ROWS } from './page/build-by-hand/shapes_data.js';
const form = (units, path, w, h, t) => ({ ...newForm(units), plate: { ...newForm(units).plate, form: 'free', path, w, h, t, read: `w=${w}:${w} h=${h}:${h} outline=1:1` } });
const put = (f, id, x, y, more) => { const row = ROWS.find((q) => q.id === id || q.n === id); if (!row) throw new Error(`no ${id}`); return { ...newMade(f, row, { T: 1, mid: [0, 0] }), x, y, ...more }; };
const opening = (f, path, w, h, x, y, more) => ({ ...newShape('pocket', f), form: 'free', path, w, h, x, y, deep: 'through', ...more }), hole = (f, x, y, dia) => ({ ...newShape('hole', f), lay: 'one', type: 'drill', dia, x, y, deep: 'through', read: `dia=${dia}:${dia}1 x=${x}:${x}` });
const gasket = form('mm', '-78 45 11; -66 -51 11; 66 -51 11; 78 45 11', '156', '96', '12');
gasket.shapes = [put(gasket, '608', '45', '48', { fit: 'press', seat: 'shoulder', depth: '7' }), hole(gasket, '14', '80', '8.5'), hole(gasket, '142', '80', '8.5'), put(gasket, 'NEMA 17 motor', '105', '45', { angle: '20', ring: 'through' })];
const el = form('inch', '0 0; 7 0; 7 2.75; 3 2.75 0.375; 3 6; 0 6 0.5', '7', '6', '0.75');
el.shapes = [opening(el, '0 0 0.3; 2 0 0.3; 1.75 1.75 0.3; 0.25 1.75 0.3', '2', '1.75', '1.5', '4.5', { deep: 'depth', depth: '0.1' }), put(el, '608', '1.5', '4.5', { fit: 'slide', seat: 'shoulder' }), put(el, 'NEMA 23 motor', '5.25', '1.375')];
const out = {};
for (const [name, f] of Object.entries({ gasket, el, el_mm: inUnits(el, 'mm') })) {
  const r = look(f), T = r.plate.T, big = (q) => (q.free ? q.free.area : area(q));
  const cut = r.shapes.reduce((s, q) => s + q.items.reduce((n, i) => n + big(i.fig) * (Math.min(i.floor, T) - i.z), 0), 0), b = r.shapes.find((q) => q.made && q.s.row.id === '608'), k = f.units === 'mm' ? 25.4 : 1, [, d,, lim] = b.made.holds[0];
  out[name] = { wrong: r.wrong.filter((q) => !q.warn), script: buildScript(f), volume: big(r.plate.fig) * T - cut, box: [r.plate.left, r.plate.front, r.plate.right, r.plate.back], thick: T / k,
    seat: { at: [b.v.x / k, b.v.y / k], d: lim.map((v) => (d.v + v) / k), z: b.items[0].floor / k } };
}
console.log(JSON.stringify(out));
"""


@unittest.skipUnless(tm.canon_moves.available() and Path(tm.NODE).exists() and tm.build_python(), "no build123d, node or LinuxCNC interpreter")
class Both(unittest.TestCase):
    def test_ready_made_shapes_on_a_traced_outline_are_built_and_cut(self):
        asked = run(tm.NODE, "--input-type=module", "-e", ASK)
        parts = run(tm.build_python(), "-B", "-c", BUILD, str(folders.REPO / "planner/python"), data=json.dumps(asked))
        for name, q in asked.items():
            with self.subTest(name):
                got = parts[name]
                self.assertEqual(q["wrong"], [])
                self.assertNotIn("error", got, q["script"])
                self.assertLess(abs(got["volume"] - q["volume"]), 1e-4 * q["volume"], q["script"])
                self.assertEqual((got["solids"], got["valid"]), (1, True))
                for a, b in zip([*got["bounds"]["min"][:2], *got["bounds"]["max"][:2]], q["box"]):
                    self.assertAlmostEqual(a, b, places=3)
        helper = tm.MakeExamples("check")
        tm.MakeExamples.setUpClass()
        self.addCleanup(tm.MakeExamples.doClassCleanups)
        tools = [{k: t[k] for k in ("tool", "diameter", "comment")} for t in helper.tools]
        table, jobs = {t["tool"]: t for t in tools}, [(n, out) for n in asked for out in ("ngc", "dp")]
        made = helper.node(folders.REPO / "for-developers/make_program.mjs", [{"part": parts[n], "options": {"tools": tools, "maxRpm": 6000, "out": out, "name": "P", "partial": True}} for n, out in jobs])
        for (name, out), m in zip(jobs, made):
            with self.subTest(name, out=out):
                q = asked[name]
                self.assertEqual(m["errors"], [], q["script"])
                got = bore(tm.canon(m), table, q["seat"], q["thick"])
                self.assertIsNotNone(got, "nothing is cut where the bearing sits")
                dia, off, deep, _inside = got
                self.assertGreater(dia, q["seat"]["d"][0] - 2e-4)
                self.assertLess(dia, q["seat"]["d"][1] + 2e-4)
                self.assertLess(off, 5e-4)
                self.assertAlmostEqual(deep, q["seat"]["z"], delta=0.002)


if __name__ == "__main__":
    unittest.main()
