#!/usr/bin/env python3
"""Outlines of lines and arcs in Build (page/build-by-hand/build_free.js), as they come from a photo: a gasket with ears, an L, one half round at its end, each with an opening of its own shape. Their scripts are
built in real build123d, their volume is held against the areas that the page reckons, and a program is made of each in both kinds. Skipped without build123d, node or LinuxCNC's interpreter."""
from __future__ import annotations

import json
import subprocess
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm

ROOT = folders.REPO
ASK = r"""
import { buildScript, look, newForm, newShape } from './page/build-by-hand/build_design.js';
const mm = { ...newForm('mm'), plate: { ...newForm('mm').plate, form: 'free', path: '-52 30 11; -44 -34 11; 44 -34 11; 52 30 11', w: '104', h: '64', t: '3' } }, inch = (path, w, h) => ({ ...newForm('inch'), plate: { ...newForm('inch').plate, form: 'free', path, w, h, t: '0.25' } });
const opening = (f, path, w, h, x, y) => ({ ...newShape('pocket', f), form: 'free', path, w, h, x, y, deep: 'through' }), hole = (f, x, y, dia) => ({ ...newShape('hole', f), lay: 'one', dia, x, y, deep: 'through' });
mm.shapes = [opening(mm, '-30 -18 8; 30 -18 8; 24 18 8; -24 18 8', '60', '36', '52', '34'), hole(mm, '10', '52', '8.5'), hole(mm, '94', '52', '8.5')];
const el = inch('0 0; 4 0; 4 1.25; 1.5 1.25 0.25; 1.5 3; 0 3 0.5', '4', '3');
el.shapes = [hole(el, '3.25', '0.6', '0.5'), opening(el, '0 0; 1 0 0 1; 1 0.5 0 0; 0 0.5 0 1', '1.5', '0.5', '1.75', '0.6')];
const end = { ...inch('0 0; 2.5 0 0 1; 2.5 1.5', '3.25', '1.5'), from: 'middle' };
end.shapes = [{ ...newShape('pad', end), form: 'round', dia: '0.9', x: '0.8', y: '0', up: '0.1' }];
const out = {};
for (const [name, f] of Object.entries({ mm, el, end })) {
  const r = look(f), k = f.units === 'mm' ? 25.4 : 1, area = (q) => q.free ? q.free.area : Math.PI * q.d * q.d / 4, T = r.plate.T;
  const cut = r.shapes.reduce((s, q) => s + (q.kind === 'pad' ? (area(r.plate.fig) - area(q.fig)) * q.v.up : q.items.reduce((n, i) => n + area(i.fig) * T, 0)), 0);
  out[name] = { units: f.units, wrong: r.wrong.filter((q) => !q.warn), script: buildScript(f), volume: area(r.plate.fig) * T - cut, box: [r.plate.left, r.plate.front, r.plate.right, r.plate.back] };
}
console.log(JSON.stringify(out));
"""
BUILD = r"""
import json, sys
sys.path[:0] = sys.argv[1:2]
import build123d, mill
out = {}
for name, q in json.load(sys.stdin).items():
    mill.reset()
    ns = {k: getattr(m, k) for m in (build123d, mill) for k in m.__all__}
    try:
        exec(q["script"], ns)
        part = ns["part"]
        out[name] = {**mill.collect({"part": part}), "edges": [], "solids": len(part.solids()), "valid": bool(part.is_valid)}
    except Exception as e:
        out[name] = {"error": f"{type(e).__name__}: {e}"}
json.dump(out, sys.stdout)
"""


def run(*cmd: str, data: str | None = None) -> dict:
    r = subprocess.run(cmd, input=data, capture_output=True, text=True, env=tm.clean_env(), check=False, cwd=ROOT)
    if r.returncode:
        raise AssertionError(r.stderr[-900:])
    return json.loads(r.stdout)


@unittest.skipUnless(tm.canon_moves.available() and Path(tm.NODE).exists() and tm.build_python(), "no build123d, node or LinuxCNC interpreter")
class Outlines(unittest.TestCase):
    def test_an_outline_of_any_shape_is_built_and_cut(self):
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
                    self.assertAlmostEqual(a, b, places=4)
        helper = tm.MakeExamples("check")
        tm.MakeExamples.setUpClass()
        self.addCleanup(tm.MakeExamples.doClassCleanups)
        tools = [{k: t[k] for k in ("tool", "diameter", "comment")} for t in helper.tools]
        jobs = [{"part": parts[n], "options": {"tools": tools, "maxRpm": 6000, "out": out, "name": "P", "partial": True}} for n in asked for out in ("dp", "ngc")]
        for (name, out), m in zip(((n, o) for n in asked for o in ("dp", "ngc")), helper.node(folders.REPO / "for-developers/make_program.mjs", jobs)):
            with self.subTest(name, out=out):
                self.assertEqual(m["errors"], [], asked[name]["script"])
                self.assertTrue([s for s in tm.canon(m) if s["type"] == "feed"])


if __name__ == "__main__":
    unittest.main()
