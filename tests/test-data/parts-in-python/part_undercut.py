"""The parts of part_undercut.json, each built with build123d and collected with planner/python/mill.py (its numbers to six places, without its edges):
    python tests/test-data/parts-in-python/part_undercut.py          (from the top of the repository, with a python that has build123d)"""
import json
import sys
from pathlib import Path

TOP = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(TOP / "planner" / "python"))
import mill  # noqa: E402

HEAD = '''from math import tan, radians
from build123d import *
from mill import *
units("UNIT")
def box(w, d, h, x=0, y=0, top=0): return Pos(x, y, top - h / 2) * Box(w, d, h)
def tee(mouth, wide, high, roof, l, x=0, y=0): return box(l, mouth, roof + high, x, y) + box(l, wide, high, x, y, -roof)
def stad(l, d, h, x=0, y=0, top=0): return Pos(x, y, top - h) * extrude(SlotCenterToCenter(l, d), h)
def dove(wide, deep, a, l):
    i = deep / tan(radians(a))
    return Pos(-l / 2, 0, -deep) * extrude(Plane.YZ * make_face(Polyline((-wide / 2, 0), (wide / 2, 0), (wide / 2 - i, deep), (-wide / 2 + i, deep), close=True)), l)
part = PART
setup("top", origin="corner")
'''
PARTS = {
    "t14": ("inch", "box(4, 3, .75) - tee(.281, .57, .24, .3, 5, 0, .7) - tee(.281, .57, .24, .3, 5, 0, -.7)"),
    "t10mm": ("mm", "box(120, 80, 30) - tee(10, 18, 8, 10, 130, 0, 20) - tee(10, 18, 8, 10, 130, 0, -20)"),
    "tdiag": ("inch", "box(4, 4, .75) - Rot(0, 0, 30) * tee(.281, .57, .24, .3, 8)"),
    "tentry": ("inch", "box(4, 3, .75) - (stad(2, .281, .54) + stad(2, .5625, .24, 0, 0, -.3) + Pos(-1, 0, -.54) * extrude(Circle(.3125), .54))"),
    "tblind": ("inch", "box(4, 3, .75) - (box(3, .281, .54, -1) + stad(0.001, .281, .54, .5) + box(3, .5625, .24, -1, 0, -.3) + stad(.001, .5625, .24, .5, 0, -.3))"),
    "tcross": ("inch", "box(4, 4, .75) - tee(.281, .57, .24, .3, 5) - Rot(0, 0, 90) * tee(.281, .57, .24, .3, 5)"),
    "tnofit": ("inch", "box(4, 3, .75) - tee(.2, .57, .24, .3, 5)"),
    "tclosed": ("inch", "box(4, 3, .75) - (box(2, .281, .54) + box(2, .57, .24, 0, 0, -.3))"),
    "d60": ("inch", "box(4, 2.5, .75) - dove(.8, .25, 60, 5)"),
    "d45": ("inch", "box(3, 2.5, .75) - dove(1.0, .2, 45, 5)"),
    "gpocket": ("inch", "box(4, 3, 1) - Pos(0, 0, -.6) * extrude(RectangleRounded(3, 1.6, .25), .6) - stad(1.5, .5, .125, 0, .8 - .25 + .12, -.25)"),
    "gsaw": ("inch", "box(3, 3, 1) - box(4, .4, .0625, 0, -1.3, -.4)"),
    "tstep": ("inch", "box(5, 3, 1) - box(1, 4, .4, 2) - tee(.281, .57, .24, .3, 6)"),
    "teehole": ("inch", "box(4, 3, .75) - tee(.281, .57, .24, .3, 5) - Pos(0, -1.5, -.375) * Rot(90, 0, 0) * Cylinder(.125, 1.2)"),
    # under one wall only, closed at both ends, with a hole to go down in that is hardly wider than the cutter's head
    "lslot": ("inch", "box(4, 3, 1) - (stad(2, .4, .54) + stad(2, .54, .125, 0, .07, -.415) + Pos(-1, .02, -.54) * extrude(Circle(.262), .54))"),
    "tfront": ("inch", "box(4, 2, 2) - Pos(0, 0, -1) * Rot(90, 0, 0) * Pos(0, 0, 1) * tee(.281, .57, .24, .3, 5) - Pos(1, 0, -.3) * extrude(Circle(.25), .3)"),
}
if __name__ == "__main__":
    out = {}
    for name, (unit, part) in PARTS.items():
        mill.reset()
        ns = {"__name__": "part"}
        exec(HEAD.replace("UNIT", unit).replace("PART", part), ns)
        made = mill.collect(ns)
        out[name] = {**made, "verts": [round(v, 6) for v in made["verts"]], "edges": []}
    (TOP / "tests" / "test-data" / "parts" / "part_undercut.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
