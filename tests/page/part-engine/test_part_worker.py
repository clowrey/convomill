"""The Python around a part's script in the browser (page/part-engine/part_worker.js), run with a real build123d: what is left out at the start (LATER in page/part-engine/part_files.js) is noticed
when a script comes to use it, and then the script makes what it would have made with everything there."""
from __future__ import annotations

import json
import re
import subprocess
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from test_make_examples import build_python, clean_env

WORKER = (folders.REPO / "page/part-engine/part_worker.js").read_text(encoding="utf-8")
LATER = json.loads(re.search(r"export const LATER = (\[.*?\]);", (folders.REPO / "page/part-engine/part_files.js").read_text(encoding="utf-8"))[1].replace("'", '"'))

PLATE = 'with BuildPart() as b:\n    Box(3, 2, 0.5)\n    with BuildSketch(Plane.XY.offset(0.25)):\n        SlotOverall(1, 0.3)\n    extrude(amount=-0.2, mode=Mode.SUBTRACT)\npart = b.part\nsetup("top", origin="corner")'
HULL = 'part = extrude(make_hull([Edge.make_circle(3), Edge.make_circle(2).moved(Location((9, 0, 0)))]), 2)\nsetup("top")'
CAUGHT = HULL.replace("part = ", "try:\n    part = ").replace("\nsetup", "\nexcept BaseException:\n    part = Box(1, 1, 1)\nsetup")
RUN = """
import json, sys
import numpy as np
sys.path.insert(0, sys.argv[1])
stubs, soon, run, later, scripts = json.load(sys.stdin)
exec(stubs, {})
def said(r): return None if r is None else [r[0][:300], [[round(float(v), 9) for v in a[:300]] for a in r[1:]]]
ns = {}
exec(soon, ns)
ns['_later'].update(later)
exec(run, ns)
quick = {k: said(ns['_begin'](s)) for k, s in scripts.items()}
needs = sorted(ns['_need'])
left = sorted(n for n in sys.modules if n in ('scipy', 'ezdxf') and type(sys.modules[n]).__name__ != '_SoonModule')
# the ends of a wire that lie on each other: the same ones as scipy finds
tree = ns['_Tree']
ns['_real']()
exec(run, ns)
full = {k: said(ns['_begin'](s)) for k, s in scripts.items()}
from scipy.spatial import cKDTree
rng, other = np.random.default_rng(1), 0
for n in (0, 1, 2, 7, 60, 300):
    for r in (0.0, 1e-7, 0.1, 0.25, 0.5):
        p = np.round(rng.random((n, 3)) * 4) / 4 if n % 2 else rng.random((n, 3))
        other += tree(p).query_pairs(r) != cKDTree(p).query_pairs(r)
print(json.dumps([quick, full, left, other]))
"""


@unittest.skipUnless(build_python(), "no build123d here")
class Later(unittest.TestCase):
    def test_a_script_makes_the_same_part_whether_all_is_there_or_comes_when_it_is_needed(self):
        text = {n: re.search(rf"const {n} = `(.*?)`;", WORKER, re.S)[1] for n in ("STUBS", "SOON", "RUN")}
        scripts = {"plate": PLATE, "hull": HULL, "caught": CAUGHT, "wrong": "part = Bxo(1, 1, 1)", "own": "import scipy\npart = Box(1, 1, float(scipy.__version__[0]))", "after": PLATE.replace("1, 0.3", "1, 0.4")}
        done = subprocess.run([build_python(), "-c", RUN, str(folders.REPO / "planner/python")], input=json.dumps([text["STUBS"], text["SOON"], text["RUN"], LATER, scripts]), env=clean_env(), capture_output=True, text=True, check=False, timeout=110)
        self.assertEqual(done.returncode, 0, done.stderr[-2000:])
        quick, full, left, other = json.loads(done.stdout.splitlines()[-1])
        self.assertEqual([k for k, v in quick.items() if v is None], ["hull", "caught", "own"], "also where a script catches everything")
        self.assertEqual({k: v for k, v in quick.items() if v}, {k: full[k] for k, v in quick.items() if v})
        self.assertIn("Bxo", quick["wrong"][0])
        self.assertTrue(all(full.values()))
        self.assertNotIn("error", json.loads(full["own"][0] if full["own"][0].endswith("}") else "{}"))
        self.assertEqual((left, other), ([], 0))


if __name__ == "__main__":
    unittest.main()
