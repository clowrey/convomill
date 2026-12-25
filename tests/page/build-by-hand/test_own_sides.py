#!/usr/bin/env python3
"""One's own building blocks on several sides of a part, and whole parts kept with all their sides (page/build-by-hand/own_blocks.js, build_sides.js), in real build123d: tests/helpers/blocks_on_sides.mjs makes
them. What is built is held against what the form says, and against the part that it was kept from.
Skipped without build123d or node. SIDE_PARTS=40 takes that many (default 3), SIDE_FIRST the first of them."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm  # noqa: E402
from test_build_sides import BUILD, FACE  # noqa: E402


@unittest.skipUnless(tm.build_python() and Path(tm.NODE).exists(), "no build123d or node")
class BlocksOnSides(unittest.TestCase):
    def test_what_is_built_is_what_the_form_says_and_what_it_was_kept_from(self):
        many, first = os.environ.get("SIDE_PARTS", "3"), os.environ.get("SIDE_FIRST", "1")
        parts = json.loads(subprocess.run([tm.NODE, str(ROOT / "tests" / "helpers" / "blocks_on_sides.mjs"), many, first], capture_output=True, text=True, check=True, timeout=600).stdout)
        good = {name: q for name, q in parts.items() if not q["wrong"]}
        got = json.loads(subprocess.run([str(tm.build_python()), "-c", BUILD, str(ROOT / "planner" / "python")], input=json.dumps(good), capture_output=True, text=True, check=True, timeout=900, env=tm.clean_env()).stdout)
        for name, q in parts.items():
            with self.subTest(name):
                self.assertEqual(q["wrong"], [])
                r = got[name]
                self.assertNotIn("error", r, q["script"])
                self.assertTrue(q["back"], "the form is read back out of its script")
                # (a cell more or less all over the walls of what is cut, and the points of the drills)
                self.assertLess(abs(r["volume"] - q["volume"]) / q["all"], 0.012)
                want = sorted([FACE[t[0]], *(round(v, 3) + 0.0 for v in t[1:])] for t in q["threads"])
                have = sorted([t[0], *(round(v, 3) + 0.0 for v in t[1:])] for t in r["threads"])
                self.assertEqual(len(want), len(have))
                for a, b in zip(want, have):
                    self.assertEqual(a[0], b[0])
                    for u, v in zip(a[1:], b[1:]):
                        self.assertAlmostEqual(u, v, 2)
                if q["same"]:
                    self.assertAlmostEqual(r["volume"] / got[q["same"]]["volume"], 1, 5)
                    self.assertEqual(len(r["threads"]), len(got[q["same"]]["threads"]))


if __name__ == "__main__":
    unittest.main()
