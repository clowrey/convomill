"""The parts of part_faults.json, each built with build123d and collected with planner/python/mill.py (its numbers to six places, without its edges):
    python tests/test-data/parts-in-python/part_faults.py          (from the top of the repository, with a python that has build123d)"""
import json
import sys
from pathlib import Path

TOP = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(TOP / "planner" / "python"), str(TOP / "tests" / "test-data" / "parts-in-python")]
import mill  # noqa: E402
from part_vee import HEAD  # noqa: E402

PARTS = {
    # with a slot right through
    "slot": "box(3, 2, 1) - box(4, .5, .4)",
    # a plain block
    "box": "box(10, 8, 3.8)",
    # a ring on a pocket's floor, with a chamfer all round that ends right on that floor
    "ring": "box(3, 2, .6) - box(2.4, 1.6, .1) + Pos(0, 0, -.05) * Cone(.5, .4, .1)",
}
if __name__ == "__main__":
    out = {}
    for name, part in PARTS.items():
        mill.reset()
        ns = {"__name__": "part"}
        exec(HEAD.replace("UNIT", "inch").replace("PART", part), ns)
        made = mill.collect(ns)
        out[name] = {**made, "verts": [round(v, 6) for v in made["verts"]], "edges": []}
    (TOP / "tests" / "test-data" / "parts" / "part_faults.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
