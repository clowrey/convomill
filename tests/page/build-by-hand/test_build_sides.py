#!/usr/bin/env python3
"""Parts with something on several sides, put together on the page (page/build-by-hand/build_design.js, build_sides.js). tests/helpers/side_forms.mjs makes
random ones; their scripts are built in real build123d with look_at() of planner/python/mill.py, and volume and threads held against what the form says.
Skipped without build123d or node. SIDE_PARTS=100 takes that many (default 12), SIDE_FIRST the first of them."""
from __future__ import annotations

import json
import os
import subprocess
import unittest
from pathlib import Path

import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm  # noqa: E402

BUILD = r"""
import json, sys
sys.path[:0] = sys.argv[1:2]
import build123d, mill
out = {}
for name, q in json.load(sys.stdin).items():
    mill.reset()
    ns = {}
    try:
        exec(q["script"], ns)
        r = mill.collect(ns)
        out[name] = {"volume": r["volume"], "bounds": r["bounds"], "solids": len(mill._find_part(ns).solids()), "threads": [[t["face"], *t["at"]] for t in r["threads"]]}
    except Exception as e:
        out[name] = {"error": f"{type(e).__name__}: {e}"}
json.dump(out, sys.stdout)
"""
FACE = {"top": "+Z", "bottom": "-Z", "front": "-Y", "back": "+Y", "left": "-X", "right": "+X"}


@unittest.skipUnless(tm.build_python() and Path(tm.NODE).exists(), "no build123d or node")
class SideParts(unittest.TestCase):
    def test_what_is_built_is_what_the_form_says(self):
        many, first = os.environ.get("SIDE_PARTS", "12"), os.environ.get("SIDE_FIRST", "1")
        parts = json.loads(subprocess.run([tm.NODE, str(ROOT / "tests" / "helpers" / "side_forms.mjs"), many, first], capture_output=True, text=True, check=True, timeout=600).stdout)
        got = json.loads(subprocess.run([str(tm.build_python()), "-c", BUILD, str(ROOT / "planner" / "python")], input=json.dumps(parts), capture_output=True, text=True, check=True, timeout=900, env=tm.clean_env()).stdout)
        for name, q in parts.items():
            with self.subTest(name):
                r = got[name]
                self.assertNotIn("error", r, q["script"])
                self.assertTrue(q["back"], "the form is read back out of its script")
                size = [b - a for a, b in zip(r["bounds"]["min"], r["bounds"]["max"])]
                # (a cell more or less all over the walls of what is cut, and the points of the drills)
                self.assertLess(abs(r["volume"] - q["volume"]) / (size[0] * size[1] * size[2]), 0.012, f"{r['volume']} is not {q['volume']}\n{q['says']}")
                off = [v / 2 for v in q["middle"]] + [0] if q["middle"] else [0, 0, 0]
                want = sorted([FACE[t[0]], *(round(v - o, 4) + 0.0 for v, o in zip(t[1:], off))] for t in q["threads"])
                have = sorted([t[0], *(round(v, 4) + 0.0 for v in t[1:])] for t in r["threads"])
                self.assertEqual([t[0] for t in want], [t[0] for t in have])
                for a, b in zip(want, have):
                    for u, v in zip(a[1:], b[1:]):
                        self.assertAlmostEqual(u, v, 3)


if __name__ == "__main__":
    unittest.main()
