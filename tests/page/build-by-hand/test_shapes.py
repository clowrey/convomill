#!/usr/bin/env python3
"""The ready-made shapes of Build (page/build-by-hand/shapes.js) to the end: plates with some of every group (tests/helpers/shape_parts.mjs) are built in real build123d, a program is made of each, as G-code and three as
conversational events too, and LinuxCNC's own interpreter runs it. On its moves the bores, their distances and their depths are measured and held against the standard's own numbers.
Skipped without build123d, node or LinuxCNC's interpreter."""
from __future__ import annotations

import json
import math
import subprocess
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm

BUILD = """
import json, sys
sys.path[:0] = sys.argv[1:2]
import build123d, mill
out = {}
for name, q in json.load(sys.stdin).items():
    mill.reset()
    ns = {k: getattr(m, k) for m in (build123d, mill) for k in m.__all__}
    exec(q["script"], ns)
    out[name] = {**mill.collect({"part": ns["part"]}), "edges": [], "solids": len(ns["part"].solids()), "valid": bool(ns["part"].is_valid)}
json.dump(out, sys.stdout)
"""


def run(*cmd: str, data: str | None = None) -> str:
    r = subprocess.run(cmd, input=data, capture_output=True, text=True, env=tm.clean_env(), check=False)
    if r.returncode:
        raise AssertionError(r.stderr[-900:])
    return r.stdout


def bore(moves: list[dict], tools: dict[int, dict], want: dict, thick: float) -> tuple[float, float, float, float] | None:
    """(diameter, how far its middle is off, how deep, the inside of a ring) of what the cutters took out round a place, from the moves at the lower part of it"""
    (x, y), most, z = want["at"], want["d"][1] / 2, want["z"]
    level = -(thick if z is None else z) + (0.02 if z is None else 0.004)
    reach, low, inside = [0.0] * 24, 0.0, 9.0
    for m in moves:
        t = tools.get(m["tool"])
        if m["type"] != "feed" or not t or "spot" in t["comment"].lower() or ("TSLOT" in t["comment"]) != bool(want.get("under")):
            continue
        r = t["diameter"] / 2
        for p in (m["start"], m["end"]):
            dx, dy = p[0] - x, p[1] - y
            d = math.hypot(dx, dy)
            if d + r > most + 0.004 or p[2] > level:          # (another one's, or not down there yet)
                continue
            low, inside = min(low, p[2] if d + r > want["d"][0] / 2 - 0.01 else 0.0), min(inside, d - r)          # (a narrower hole goes on under it)
            for i in range(24):
                a = i * math.pi / 12
                reach[i] = max(reach[i], dx * math.cos(a) + dy * math.sin(a) + r)
    if not low:
        return None
    return sum(reach) / 12, max(abs(reach[i] - reach[i + 12]) / 2 for i in range(12)), -low, 2 * inside


@unittest.skipUnless(tm.canon_moves.available() and Path(tm.NODE).exists() and tm.build_python(), "no build123d, node or LinuxCNC interpreter")
class ReadyMade(unittest.TestCase):
    def test_what_the_standard_says_is_cut(self):
        asked = json.loads(run(tm.NODE, str(folders.REPO / "tests/helpers/shape_parts.mjs")))
        parts = json.loads(run(tm.build_python(), "-B", "-c", BUILD, str(folders.REPO / "planner/python"), data=json.dumps(asked)))
        helper = tm.MakeExamples("check")
        tm.MakeExamples.setUpClass()
        self.addCleanup(tm.MakeExamples.doClassCleanups)
        tools = [{k: t[k] for k in ("tool", "diameter", "comment")} for t in helper.tools]
        jobs = [(n, out) for n, q in asked.items() for out in (("ngc", "dp") if q["both"] else ("ngc",))]
        made = helper.node(folders.REPO / "for-developers/make_program.mjs", [{"part": parts[n], "options": {"tools": tools, "maxRpm": 6000, "out": out, "name": "P"}} for n, out in jobs])
        table = {t["tool"]: t for t in tools}
        for (name, out), m in zip(jobs, made):
            with self.subTest(name, out=out):
                q, p = asked[name], parts[name]
                self.assertEqual((p["solids"], p["valid"], m["errors"], [w for w in m["warnings"] if "Not" in w]), (1, True, [], []), q["script"])
                k = 25.4 if q["mm"] else 1
                thick = (p["bounds"]["max"][2] - p["bounds"]["min"][2]) / k
                moves = [s for s in tm.canon(m) if s["type"] == "feed"]
                for want in q["round"]:
                    got = bore(moves, table, want, thick)
                    self.assertIsNotNone(got, (name, want))
                    d, off, deep, inside = got
                    lo, hi = want["d"]
                    self.assertTrue(lo - 1.2e-4 < d < hi + 1.2e-4, (name, out, want, got))          # (a program has four or three decimals)
                    self.assertLess(off, 4e-4, (name, out, want, got))
                    if want["z"] is not None:
                        self.assertAlmostEqual(deep, want["z"], delta=6e-4 if not want.get("under") else 3e-3, msg=(name, out, want, got))
                    if want.get("inside"):
                        self.assertTrue(want["inside"][0] - 1e-4 < inside < want["inside"][1] + 1e-4, (name, out, want, got))


if __name__ == "__main__":
    unittest.main()
