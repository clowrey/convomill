"""A deep window with a narrow notch in one side: part_notch_deep.json.
    python tests/test-data/parts-in-python/part_notch_deep.py          (from the top of the repository, with a python that has build123d)"""
import json
import sys
from pathlib import Path

TOP = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(TOP / "planner" / "python")]
import mill  # noqa: E402

HEAD = """
from build123d import *
from mill import *
units("inch")
def box(x, y, z, at=(0, 0)):
    return Pos(*at) * Box(x, y, z, align=(Align.MIN, Align.MIN, Align.MAX))
def hole(d, x, y, deep):
    return Pos(x, y) * Cylinder(d / 2, deep, align=(Align.CENTER, Align.CENTER, Align.MAX))
part = PART
setup("top", origin="corner")
"""
PARTS = {
    # all corners are sharp, and the notch is narrower than the cutter that would be stout enough for the window
    "notch": "box(1.6, 1.6, 1) - box(.487, .57, 1, (.5, .5)) - box(.165, .2, 1, (.987, .7))",
}
if __name__ == "__main__":
    out = {}
    for name, part in PARTS.items():
        mill.reset()
        ns = {"__name__": "part"}
        exec(HEAD.replace("PART", part), ns)
        made = mill.collect(ns)
        out[name] = {**made, "verts": [round(v, 6) for v in made["verts"]], "edges": []}
    (TOP / "tests" / "test-data" / "parts" / "part_notch_deep.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
