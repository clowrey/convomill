#!/usr/bin/env python3
"""Parts put together on the page (page/build-by-hand/build_design.js). tests/helpers/built_parts.mjs types random ones, as people type; their scripts are
built in real build123d and volume, holes, threads and fits held against what the form says, worked out here once more in another
way: a map of how deep every place of the plate is cut. Then a program is made of each and run through LinuxCNC's interpreter.
Skipped without build123d, node or LinuxCNC's interpreter. BUILT_PARTS=200 takes that many (default 12), BUILT_FIRST the first of them."""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server
import test_make_examples as tm

# parts that once came out wrong: a pocket that touches a pad, pads of two heights, a pad flush with a round plate, a step over a hole
TROUBLE = (1108, 2376, 3079, 3480)
COUNT, FIRST = int(os.environ.get("BUILT_PARTS", "12")), int(os.environ.get("BUILT_FIRST", "1"))

# In build123d's Python: each script as the page's Python makes it, and what its form says in numbers. A form's rule: every shape begins at
# the highest surface there is under it, the big ones first; all round the raised pads the plate is lower.
BUILD = r"""
import json, math, sys
sys.path[:0] = sys.argv[1:2]
import numpy as np
import build123d, mill

def meant(plate, shapes, script, mm, middle):
    k, T = 25.4 if mm else 1.0, plate["t"]
    L, W = (plate["dia"], plate["dia"]) if "dia" in plate else (plate["w"], plate["h"])
    n = 1100
    nx, ny = (n, max(40, round(n * W / L))) if L > W else (max(40, round(n * L / W)), n)
    x0, y0 = (-L / 2, -W / 2) if middle else (0.0, 0.0)
    X, Y = np.meshgrid(x0 + (np.arange(nx) + 0.5) * L / nx, y0 + (np.arange(ny) + 0.5) * W / ny)
    def rect(cx, cy, w, h, r=0.0, deg=0.0):
        a = math.radians(deg)
        u, v = (X - cx) * math.cos(a) + (Y - cy) * math.sin(a), (Y - cy) * math.cos(a) - (X - cx) * math.sin(a)
        p, q = np.abs(u) - w / 2 + r, np.abs(v) - h / 2 + r
        return np.hypot(np.maximum(p, 0), np.maximum(q, 0)) + np.minimum(np.maximum(p, q), 0) - r <= 0
    on = np.hypot(X - x0 - L / 2, Y - y0 - W / 2) <= L / 2 if "dia" in plate else rect(x0 + L / 2, y0 + W / 2, L, W, plate.get("r") or 0.0)
    Z = np.zeros_like(X)
    form = lambda s, v: np.hypot(X - v["x"], Y - v["y"]) <= v["dia"] / 2 if s["form"] == "round" else rect(v["x"], v["y"], v["w"], v["h"], v.get("r") or 0.0)
    pads = [(q["v"]["up"], form(q["s"], q["v"])) for q in shapes if q["kind"] == "pad"]
    if pads:
        H = max(up for up, _ in pads)
        stands = np.zeros_like(X)
        for up, m in pads:
            stands[m] = np.maximum(stands[m], up)
        Z = H - stands
    cuts = []                                       # (area, where, the depths under the surface it begins in)
    for i, q in enumerate(shapes):
        s, v, kind = q["s"], q["v"], q["kind"]
        deep = np.inf if s.get("deep") == "through" and not (kind == "step" and " " not in s["where"]) else v.get("depth")
        if kind == "pocket":
            m = form(s, v)
            cuts.append((math.pi * v["dia"] ** 2 / 4 if s["form"] == "round" else v["w"] * v["h"], m, deep))
        elif kind == "slot":
            cuts.append((v["w"] * v["h"], rect(v["x"], v["y"], v["w"], v["h"], v["h"] / 2, v["angle"]), deep))
        elif kind == "step":
            where, m = s["where"], np.ones_like(on)
            w, h = v["w"], v["h"] if " " in where else v["w"]
            r = v.get("r") or 0.0
            m &= X <= x0 + w if "left" in where else X >= x0 + L - w if "right" in where else m
            m &= Y <= y0 + h if "front" in where else Y >= y0 + W - h if "back" in where else m
            if " " in where and r:                    # the inside corner is round
                a, b = (x0 + w - r, 1) if "left" in where else (x0 + L - w + r, -1), (y0 + h - r, 1) if "front" in where else (y0 + W - h + r, -1)
                m &= ~(((X - a[0]) * a[1] > 0) & ((Y - b[0]) * b[1] > 0) & (np.hypot(X - a[0], Y - b[0]) > r))
            cuts.append((min(w, L) * min(h, W) if " " in where else w * (W if where in ("left", "right") else L), m, deep))
        elif kind == "hole":
            of = [p for p in q["at"]]
            for cx, cy in of:
                rho, dia = np.hypot(X - cx, Y - cy), q["d"]
                under = np.where(rho <= dia / 2, deep, 0.0)
                if deep != np.inf and s["type"] in ("thread", "ream"):
                    more = 3 * q["pitch"] * k if s["type"] == "thread" else min(0.06 * k, dia / 4) + 0.02 * k
                    under = np.where(rho <= dia / 2, deep + more + (dia / 2 - rho) / math.tan(math.radians(59)), 0.0)
                elif deep != np.inf and f"drilled({q['base']}_diameter" in script:
                    under = np.where(rho <= dia / 2, deep + (dia / 2 - rho) * 0.60086, 0.0)
                m = rho <= dia / 2
                if s["type"] in ("cbore", "csink"):
                    head = v["head"] if s["type"] == "cbore" else v["flat"]
                    m = rho <= head / 2
                    under = np.maximum(under, np.where(m, v["sink"] if s["type"] == "cbore" else (head / 2 - rho) / math.tan(math.radians(float(s["cone"]) / 2)), 0.0))
                cuts.append((math.pi * (2 * (head / 2 if s["type"] in ("cbore", "csink") else dia / 2)) ** 2 / 4, m, under))
    for _a, m, deep in sorted(cuts, key=lambda c: -c[0]):
        m = m & on
        if m.any():
            begins = Z[m].min()
            Z[m] = np.maximum(Z[m], begins + (deep[m] if isinstance(deep, np.ndarray) else deep))
    return float(np.maximum(T - Z[on], 0).sum() * (L / nx) * (W / ny))

out = {}
for name, q in json.load(sys.stdin).items():
    mill.reset()
    ns = {k: getattr(m, k) for m in (build123d, mill) for k in m.__all__}
    try:
        exec(q["script"], ns)
        part = ns["part"]
        got = {**mill.collect({"part": part}), "edges": []}
    except Exception as e:
        out[name] = {"error": f"{type(e).__name__}: {e}"}
        continue
    round_ones = [c for c in (mill._cylinder(f) for f in part.faces()) if c and c[3]]
    k = 25.4 if got["units"] == "mm" else 1
    lost = [h for h in q["holes"] if not any(abs(c[0] - h[2] / 2) < 1e-4 * k and math.hypot(c[1][0] - h[0], c[1][1] - h[1]) < 1e-4 * k for c in round_ones)]
    out[name] = {**got, "lost": lost, "solids": len(part.solids()), "valid": bool(part.is_valid), "meant": meant(q["plate"], q["shapes"], q["script"], got["units"] == "mm", q["form"]["from"] == "middle")}
json.dump(out, sys.stdout)
"""


def built(count: int, first: int, *more: int) -> tuple[dict, dict]:
    """(what was typed, what became of it), by name"""
    def run(*cmd: str, data: str | None = None) -> str:
        r = subprocess.run(cmd, input=data, capture_output=True, text=True, env=tm.clean_env(), check=False)
        if r.returncode:
            raise AssertionError(r.stderr[-900:])
        return r.stdout
    asked = run(tm.NODE, str(folders.REPO / "tests/helpers/built_parts.mjs"), str(count), str(first), *map(str, more))
    return json.loads(asked), json.loads(run(tm.build_python(), "-B", "-c", BUILD, str(folders.REPO / "planner/python"), data=asked))


@unittest.skipUnless(tm.canon_moves.available() and Path(tm.NODE).exists() and tm.build_python(), "no build123d, node or LinuxCNC interpreter")
class BuiltHere(unittest.TestCase):
    def test_what_is_typed_is_built_and_cut(self):
        asked, parts = built(COUNT, FIRST, *TROUBLE)
        self.assertEqual(len(parts), COUNT + len(TROUBLE))
        for name, q in asked.items():
            with self.subTest(name):
                got = parts[name]
                self.assertNotIn("error", got, q["script"])
                self.assertLess(abs(got["volume"] - got["meant"]), 2e-3 * got["meant"], (got["volume"], got["meant"], q["script"]))
                self.assertEqual((got["lost"], got["solids"], got["valid"], got["units"]), ([], 1, True, q["form"]["units"]))
                self.assertEqual((len(got["threads"]), len(got["reams"]), len(got["engravings"])), (q["threads"], q["reams"], sum(s["kind"] == "text" for s in q["shapes"])))
        helper = tm.MakeExamples("check")
        tm.MakeExamples.setUpClass()
        self.addCleanup(tm.MakeExamples.doClassCleanups)
        names = [n for n in parts if "error" not in parts[n] and asked[n]["shapes"]][:10]
        tools = [{k: t[k] for k in ("tool", "diameter", "comment")} for t in helper.tools]
        # (a smaller cutter than the table has would be needed in some corners: what stays there is no fault here)
        jobs = [{"part": parts[n], "options": {"tools": tools, "maxRpm": 6000, "out": out, "name": "P", "partial": True}} for n in names for out in ("dp", "ngc")]
        for (name, out), m in zip(((n, o) for n in names for o in ("dp", "ngc")), helper.node(folders.REPO / "for-developers/make_program.mjs", jobs)):
            with self.subTest(name, out=out):
                self.assertEqual(m["errors"], [], asked[name]["script"])
                cuts = [s for s in tm.canon(m) if s["type"] == "feed"]
                deep = min(s["end"][2] for s in cuts)
                k = 25.4 if asked[name]["form"]["units"] == "mm" else 1
                self.assertTrue(-(parts[name]["bounds"]["max"][2] - parts[name]["bounds"]["min"][2]) / k - 0.45 < deep < 0, deep)


class WithAProgram(unittest.TestCase):
    """The service: where such a program comes from is told by its script."""
    def test_it_is_said_in_the_list(self):
        with tempfile.TemporaryDirectory() as d:
            app = server.WebConsole(server.make_backend(demo=True, program_dir=Path(d)))
            self.addCleanup(app.stop)
            for name, script, said in (("PLATE", f"{server.FROM_FORM} from a few numbers\npart = Box(1, 1, 1)\n", ["built"]), ("OTHER", "part = Box(1, 1, 1)\n", ["python"])):
                r = app.set_part({"title": app.part_dict()["title"], "script": script, "setup": "top", "cam": {},
                                  "make": {"name": name, "kind": "ngc", "text": "G20\nT1 M6 G43 H1\nS1000 M3\nG0 Z0.1\nG1 Z-0.1 F5\nM30\n", "units": "inch", "stock": {"min": [0, 0, -1], "max": [2, 2, 0]}}})
                self.assertTrue(r["ok"], r["message"])
                item = next(i for i in app.catalog_list()["items"] if i["name"] == f"{name}.ngc")
                self.assertEqual((item["origin"]["from"], item["origin"]["built"]), (said, said == ["built"]))
                self.assertEqual(app.program_dict()["origin"]["from"], said)


if __name__ == "__main__":
    unittest.main()
