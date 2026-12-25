"""How true the triangles are that mill.py draws a part with: a big round in pieces that are too long gets notches where a ball end mill goes along it (test_check_rounds.mjs)."""
import json
import subprocess
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from test_make_examples import build_python, clean_env

RUN = """
import json, sys
sys.path.insert(0, sys.argv[1])
import mill
out = {}
for name in sys.argv[3:]:
    mill.reset()
    ns = {"__name__": "part"}
    exec(open(f"{sys.argv[2]}/{name}.py", encoding="utf-8").read(), ns)
    out[name] = mill.collect(ns)
json.dump(out, sys.stdout)
"""
NAMES = ("drawer_pull", "intake_flange", "flange_hub")


@unittest.skipUnless(build_python(), "build123d is not here")
class TrueRoundTests(unittest.TestCase):
    def test_every_round_wall_is_where_it_is_drawn(self):
        r = subprocess.run([build_python(), "-B", "-c", RUN, str(folders.REPO / "planner/python"), str(folders.REPO / "examples/parts"), *NAMES], env=clean_env(), capture_output=True, text=True, check=False)
        self.assertEqual(r.returncode, 0, r.stderr[-800:])
        for name, part in json.loads(r.stdout).items():
            k, v0, t0, worst = 25.4 if part["units"] == "mm" else 1, 0, 0, 0
            for f in part["faces"]:
                if f["type"] == "CYLINDER":
                    o, d = f["axis"][:3], f["axis"][3:]
                    pts = [part["verts"][3 * (v0 + i):3 * (v0 + i) + 3] for i in range(f["v"])]
                    for t in range(t0, t0 + f["t"]):
                        three = part["tris"][3 * t:3 * t + 3]
                        for i, j in ((0, 1), (1, 2), (2, 0)):
                            q = [(a + b) / 2 - c for a, b, c in zip(pts[three[i]], pts[three[j]], o)]
                            s = sum(a * b for a, b in zip(q, d))
                            worst = max(worst, abs(f["radius"] - sum((a - s * b) ** 2 for a, b in zip(q, d)) ** 0.5))
                v0 += f["v"]
                t0 += f["t"]
            self.assertLess(worst / k, 0.0003, name)
            self.assertLess(t0, 50000, name)


if __name__ == "__main__":
    unittest.main()
