#!/usr/bin/env python3
"""The example sprocket (examples/parts/sprocket.py) in some of its sizes: a valid part, the diameters of the standards and of makers' tables, a chain that lies in all of its
gaps and comes off them, and plain words where sizes do not go together. examples/sprockets.py does the same with all of its table. Skipped without a Python with build123d."""
from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
ROOT = folders.REPO
from test_make_examples import NODE, build_python, clean_env  # noqa: E402

RUN = """
import json, sys
sys.path.insert(0, sys.argv[1])
import sprockets as s
out = {}
for i, row in enumerate(json.load(sys.stdin)):
    chain, teeth, bore, more = row
    name = str(i)
    try:
        r = s.checked(*row)
        out[name] = {"bad": r["bad"], "types": sorted({f["type"] for f in r["part"]["faces"]}), "threads": len(r["part"]["threads"]), "high": r["ns"]["HL"], "holes": r["ns"]["HN"], "triangles": len(r["part"]["tris"]) // 3, **({"part": r["part"]} if i < 2 else {})}
    except ValueError as e:
        out[name] = {"says": str(e)}
json.dump(out, sys.stdout)
"""
GOOD = [("40", 20, 0.625, {}), ("25", 60, 0.5, {}), ("60", 11, 0.75, {}), ("08B", 23, 20, {"bore_in": "mm"}), ("06B", 10, 10, {"bore_in": "mm"}), ("16B", 9, 25, {"bore_in": "mm"}),
        ("50", 30, 1, {"screws": "over the key and at 90 degrees"}), ("own", 17, 0.5, {"own_pitch": 0.4, "own_roller": 0.25, "own_thick": 0.2}), ("35", 45, 0.75, {"hub": "none", "holes": "bolt circle", "hole_circle": 3, "hole_count": 4, "hole_wide": 0.25}), ("40", 15, 0.5, {"bevel": False})]
# what is refused, at which size, and a word of what is said
WRONG = [(("40", 8, 0.5, {}), "teeth", "from 9 to 60"), (("40", 20, 2.5, {}), "bore", "at most"), (("35", 9, 0.625, {}), "bore", "with its keyway"), (("40", 20, 0.625, {"hub": "own", "hub_wide": 3}), "hub_wide", "plates"), (("40", 20, 1, {"hub": "own", "hub_wide": 1.1}), "hub_wide", "no wall"),
         (("40", 20, 0.625, {"holes": "own", "hole_circle": 3}), "hole_circle", "into the teeth"), (("40", 20, 0.625, {"holes": "own", "hole_circle": 1.2}), "hole_circle", "into the hub"), (("40", 20, 0.625, {"holes": "own", "hole_count": 20}), "hole_count", "one another"),
         (("40", 20, 0.625, {"hub": "none", "screws": "over the key"}), "screws", "hub"), (("40", 20, 0.2, {}), "bore", "no usual keyway"), (("25", 60, 0.5, {"hub": "none"}), "hub", "Choose a hub"), (("35", 20, 0.375, {"hub": "own", "hub_wide": 0.875, "hub_long": 1.2}), "hub_long", "broached"), (("own", 20, 0.625, {"own_roller": 0.49}), "own_roller", "pitch")]


@unittest.skipUnless(build_python(), "needs a Python with build123d")
class Sprockets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rows = GOOD + [w[0] for w in WRONG]
        r = subprocess.run([build_python(), "-B", "-c", RUN, str(folders.REPO / "examples")], input=json.dumps(rows), env=clean_env(), capture_output=True, text=True, check=False)
        if r.returncode:
            raise AssertionError(r.stderr[-1500:])
        cls.made = list(json.loads(r.stdout).values())

    def test_right_by_the_standards_and_a_chain_fits(self):
        for row, r in zip(GOOD, self.made):
            with self.subTest(row=row):
                self.assertEqual(r.get("says", ""), "")
                self.assertEqual(r["bad"], [])
                self.assertEqual("TORUS" in r["types"], row[3].get("bevel", True))       # (the bevel on the sides of the teeth)
                self.assertLess(r["triangles"], 70000)
        self.assertEqual(self.made[6]["threads"], 2)
        self.assertEqual(self.made[8]["holes"], 4)

    def test_the_bevel_has_its_size_on_the_drawing(self):
        words = """import { solidOf } from './planner/make-drawings/draw_views.js'; import { sizesOf } from './planner/make-drawings/draw_sizes.js'; let s = ''; for await (const d of process.stdin) s += d;
        const p = JSON.parse(s), it = sizesOf(solidOf(p)).items; console.log(JSON.stringify([it.filter((q) => q.of === 'chamfer').map((q) => q.lines), it.filter((q) => q.kind === 'row').length]));"""
        r = subprocess.run([NODE, "--input-type=module", "-e", words], input=json.dumps(self.made[0]["part"]), cwd=ROOT, capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(r.stdout), [[["BEVEL .250 WIDE, .0625 DEEP", "R.5313, BOTH SIDES"]], 0])

    def test_the_gaps_of_many_teeth_are_known_as_they_are(self):
        # (thousands of pieces of outline, at all heights of the bevel: its shadow in their place had sharp corners, and a cutter too thick for the gaps was taken)
        words = """import { findOutline } from './planner/outside/part_outline.js'; let s = ''; for await (const d of process.stdin) s += d;
        const p = JSON.parse(s), o = findOutline(p, p.setups[0]); console.log(JSON.stringify([o.corner, o.walls.length]));"""
        r = subprocess.run([NODE, "--input-type=module", "-e", words], input=json.dumps(self.made[1]["part"]), cwd=ROOT, capture_output=True, text=True, check=True)
        corner, walls = json.loads(r.stdout)
        self.assertAlmostEqual(corner, 0.5025 * 0.13 + 0.0015, places=4)
        self.assertEqual(walls, 8 * 60)

    def test_what_does_not_go_together_is_said_at_its_size(self):
        self.assertEqual(len(self.made), len(GOOD) + len(WRONG))
        for (row, name, word), r in zip(WRONG, self.made[len(GOOD):]):
            with self.subTest(row=row):
                self.assertTrue(r.get("says", "").startswith(f"At {name}: "), r)
                self.assertIn(word, r["says"])


if __name__ == "__main__":
    unittest.main()
