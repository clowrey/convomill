#!/usr/bin/env python3
"""The makers of hubs, brake discs, spacers, levers, cams, drive plates and wrenches (examples/parts/axle_hub.py ...): the first sizes of each are built and measured, and what can't be is said at its
field. examples/motion_parts.py does the same with all of its table. Skipped without a Python with build123d."""
from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from test_make_examples import build_python, clean_env  # noqa: E402

RUN = """
import json, sys
sys.path.insert(0, sys.argv[1])
import motion_parts as m
out = {}
for kind, rows in m.TABLE.items():
    made = {}
    for name, sizes, right in rows[:3]:
        r = m.checked(kind, name, sizes, right)
        made[name] = {"bad": r["bad"], "says": r["part"].get("says", []), "checks": [q["what"] for q in r["part"].get("checks", [])]}
    out[kind] = {"made": made, "refused": m.refused(kind)}
ns, part = m.built("axle_hub", {"typed_in": "mm", "axle": 50, "pattern": "3 on 58 mm"})
out["stops"] = [bool(ns["stops"]), part["says"]]
ns, part = m.built("cam", {"rises": 45, "falls": 60, "roller": 0.5, "base": 2})
out["steep"] = part["says"]
json.dump(out, sys.stdout)
"""
KINDS = ["axle_hub", "brake_disc", "spacer", "lever", "cam", "drive_plate", "wrench"]


@unittest.skipUnless(build_python(), "needs a Python with build123d")
class MotionParts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        r = subprocess.run([build_python(), "-B", "-c", RUN, str(folders.REPO / "examples")], env=clean_env(), capture_output=True, text=True, check=False)
        if r.returncode:
            raise AssertionError(r.stderr[-1500:])
        cls.made = json.loads(r.stdout)

    def test_each_kind_is_right_in_its_first_sizes(self):
        for kind in KINDS:
            for name, r in self.made[kind]["made"].items():
                with self.subTest(kind=kind, name=name):
                    self.assertEqual(r["bad"], [])
                    self.assertTrue(r["checks"] or kind == "spacer", "something to measure")

    def test_what_can_not_be_is_said_at_its_field(self):
        for kind in KINDS:
            self.assertEqual(self.made[kind]["refused"], [])

    def test_a_wheel_s_screws_over_the_axle_stop_the_axle(self):
        stops, says = self.made["stops"]
        self.assertTrue(stops)
        self.assertTrue(any("the axle ends" in t for t in says), says)

    def test_a_cam_that_pushes_too_steeply_says_so(self):
        self.assertTrue(any("more than 30 can jam" in t for t in self.made["steep"]), self.made["steep"])


if __name__ == "__main__":
    unittest.main()
