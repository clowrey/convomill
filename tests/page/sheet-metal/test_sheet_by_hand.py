#!/usr/bin/env python3
"""Three bent parts whose flats were worked out by hand, and machined plates that are no sheet. The parts are put together here from straight pieces and round ones, without
build123d's sheet tools and without tests/test-data/parts-in-python/sheet_parts.py. By hand: a bend by the angle A is A x (r + K x thickness) long in the flat (A in radians), the straight pieces stay as they are.
Which way a bend goes is held against the holes: seen from the other side up is down and the holes are mirrored, both at once, never one alone. Skipped without build123d or node."""
from __future__ import annotations

import json
import math
import subprocess
import tempfile
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm

PARTS = """
import json, math, sys
sys.path.insert(0, sys.argv[1] + "/planner/python")
from build123d import *
import mill, sheet_metal
def strip(legs, bends, t, r, wide):
    "a strip along X, from Y 0 to wide: straight, bent (degrees, + is up), straight ... Its first piece lies on Z 0"
    low, high, at, a = [], [], (0.0, 0.0), 0.0
    for i, leg in enumerate(legs):
        up, on = (-math.sin(a), math.cos(a)), (at[0] + leg * math.cos(a), at[1] + leg * math.sin(a))
        low.append(Line(at, on)); high.append(Line((at[0] + t * up[0], at[1] + t * up[1]), (on[0] + t * up[0], on[1] + t * up[1])))
        at = on
        if i < len(bends):
            w = math.radians(bends[i]); s = 1 if w > 0 else -1
            c = (at[0] + up[0] * (r + t), at[1] + up[1] * (r + t)) if s > 0 else (at[0] - up[0] * r, at[1] - up[1] * r)
            def turn(p, by): x, y = p[0] - c[0], p[1] - c[1]; return (c[0] + x * math.cos(by) - y * math.sin(by), c[1] + x * math.sin(by) + y * math.cos(by))
            top = (at[0] + t * up[0], at[1] + t * up[1])
            low.append(ThreePointArc(at, turn(at, w / 2), turn(at, w))); high.append(ThreePointArc(top, turn(top, w / 2), turn(top, w)))
            at, a = turn(at, w), a + w
    face = make_face([*low, *high, Line(low[0] @ 0, high[0] @ 0), Line(low[-1] @ 1, high[-1] @ 1)])
    return Rot(90, 0, 0) * extrude(face, -wide)
def whole(x, y, z): return Pos(x / 2, y / 2, z / 2) * Box(x, y, z)
def drill(x, y, z, d, tilt=0): return Pos(x, y, z) * Rot(0, tilt, 0) * Cylinder(d / 2, 1.0 if z < 3 and d < 1 else 12)
zed = strip([2, 1.5, 1], [90, -90], .125, .125, 3)
zed = zed - drill(.5, .75, .06, .25) - drill(2 + .25 + .125 + 1 - .4, 1, 2.06, .2)
channel = strip([30, 50, 20], [45, 135], 2, 3, 40) - Pos(10, 12, 1) * Cylinder(3, 6)
corner = whole(100, 60, 1.5) + Pos(90, 10, 0) * strip([10, 15], [-90], 1.5, 1.5, 40) + Pos(80, 50, 0) * Rot(0, 0, 90) * strip([10, 25], [90], 1.5, 1.5, 60)
milled = {"half": whole(6, 4, .25) - Pos(3, 0, .125) * whole(3, 4, 1), "edge": whole(6, 4, .25) - Pos(5.8, 0, .125) * whole(1, 4, 1), "pocket": whole(4, 3, .5) - Pos(1, 1, .25) * whole(2, 1, 1),
          "both": whole(6, 4, .25) - Pos(4, 0, .125) * whole(3, 4, 1) - Pos(-1, 0, -.875) * whole(3, 4, 1), "boss": whole(4, 3, .125) + Pos(2, 1.5, .2) * Cylinder(.4, .3)}
K = {"channel": 25.4, "corner": 25.4}
out = {n: sheet_metal.look(p.clean() if n == "corner" else p, K.get(n, 1.0)) for n, p in {"zed": zed, "channel": channel, "corner": corner, **milled}.items()}
json.dump(out, open(sys.argv[2], "w"))
"""
FLAT = """
import fs from 'node:fs';
import * as module from 'node:module';
const [web, file] = process.argv.slice(1), S = `file://${web}/`;
module.registerHooks({ resolve: (s, c, next) => next(/^\\/[\\w-]+\\.js$/.test(s) ? S + s.slice(1) : s, c) });
const { layFlat, sheetLike } = await import(S + 'page/sheet-metal/sheet_flat.js'), all = JSON.parse(fs.readFileSync(file, 'utf8')), out = {};
for (const [n, units, k] of [['zed', 'inch', 0.4], ['channel', 'mm', 0.42], ['corner', 'mm', 0.38]]) for (const over of [false, true]) {
  const f = layFlat(all[n], { units, k, over });
  out[n + (over ? ' over' : '')] = { size: f.size, area: f.area, bends: f.bends.map((b) => ({ up: b.up, angle: b.angle, length: b.length, x: (b.lines[0][0][0] + b.lines[0][1][0]) / 2 })), holes: f.loops.filter((l) => l.round).map((l) => [...l.round.c, l.round.r]) };
}
console.log(JSON.stringify(out));
"""


@unittest.skipUnless(Path(tm.NODE).exists() and tm.build_python(), "no build123d or node here")
class ByHand(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as tmp:
            py = subprocess.run([str(tm.build_python()), "-B", "-c", PARTS, str(folders.REPO), f"{tmp}/look.json"], env=tm.clean_env(), capture_output=True, text=True, check=False, timeout=300)
            if py.returncode:
                raise AssertionError(py.stderr[-3000:])
            cls.look = json.loads(Path(tmp, "look.json").read_text())
            js = subprocess.run([tm.NODE, "--input-type=module", "-e", FLAT, "--", str(folders.REPO), f"{tmp}/look.json"], capture_output=True, text=True, check=False, timeout=60)
            if js.returncode:
                raise AssertionError(js.stderr[-3000:] + json.dumps(cls.look)[:1500])
            cls.flat = json.loads(js.stdout)

    def same(self, got, want, off=1e-3):
        self.assertEqual(len(got), len(want))
        for a, b in zip(got, want):
            self.assertAlmostEqual(a, b, delta=off, msg=f"{got}, by hand {want}")

    def holes(self, f, wide, seen, off):
        """seen: from the side on which the strip's first bend goes up: [(from its beginning, from its front, radius)]"""
        n = f["size"][0]
        first = f["bends"][min(range(len(f["bends"])), key=lambda i: abs(f["bends"][i]["x"] - (self.from_start(f, seen, n))))]
        for x, y, r in seen:
            if not first["up"]:
                x, y = x, wide - y                       # looked at from below: mirrored
            ways = [(x, y), (n - x, wide - y)]           # (the drawing may stand the other way round)
            hit = [q for q in f["holes"] if abs(q[2] - r) < off and any(math.dist(q[:2], w) < off for w in ways)]
            self.assertEqual(len(hit), 1, f"{f['holes']}, by hand {ways}, first bend {'up' if first['up'] else 'down'}")

    def from_start(self, f, seen, n):
        """where the strip begins in the drawing: at the end that its first hole is near"""
        q = next(q for q in f["holes"] if abs(q[2] - seen[0][2]) < 1e-3)
        return 0 if q[0] < n / 2 else n

    def test_up_and_then_down(self):
        # 2 + 1.5 + 1 straight, two bends of 90 degrees: 1.5708 x (0.125 + 0.4 x 0.125) = 0.27489 each
        for n in ("zed", "zed over"):
            f = self.flat[n]
            self.same(f["size"], [5.04978, 3], 1e-4)
            self.assertAlmostEqual(f["area"], 5.04978 * 3 - math.pi * (0.125 ** 2 + 0.1 ** 2), delta=1e-3)
            self.same([b["length"] for b in f["bends"]], [0.27489, 0.27489], 1e-4)
            self.assertEqual(sorted(b["up"] for b in f["bends"]), [False, True])
            self.holes(f, 3, [(0.5, 0.75, 0.125), (5.04978 - 0.4, 1.0, 0.1)], 1e-3)
        a, b = (next(q["x"] for q in self.flat[n]["bends"] if q["up"]) for n in ("zed", "zed over"))
        self.assertGreater(abs(a - b) + abs(a - (5.04978 - b)), 0.1)

    def test_a_steep_and_a_flat_bend_the_same_way(self):
        # 30 + 50 + 20 straight; 45 degrees: 0.7854 x (3 + 0.42 x 2) = 3.0159, 135 degrees: 9.0478
        for n, up in (("channel", True), ("channel over", False)):
            f = self.flat[n]
            self.same(f["size"], [112.0637, 40])
            self.assertEqual([b["up"] for b in f["bends"]], [up, up])
            self.same(sorted(b["length"] for b in f["bends"]), [3.0159, 9.0478])
            self.holes(f, 40, [(10, 12, 3)], 2e-3)

    def test_two_flanges_on_a_plate(self):
        # each bend is 1.5708 x (1.5 + 0.38 x 1.5) = 3.2515: 100 + 3.2515 + 15 and 60 + 3.2515 + 25; 100 x 60 + 40 x 18.2515 + 60 x 28.2515
        f = self.flat["corner"]
        self.same(sorted(f["size"], reverse=True), [118.2515, 88.2515])
        self.assertAlmostEqual(f["area"], 8425.15, delta=0.05)
        self.assertEqual(sorted(b["up"] for b in f["bends"]), [False, True])

    def test_a_milled_plate_is_no_sheet(self):
        for n in ("half", "edge", "pocket", "both", "boss"):
            self.assertTrue(self.look[n].get("no") or self.look[n].get("other"), f"{n}: {str(self.look[n])[:300]}")
        self.assertIn("thick", self.look["half"].get("no", ""))


if __name__ == "__main__":
    unittest.main()
