"""The parts of part_vee.json, each built with build123d and collected with planner/python/mill.py (its numbers to six places, without its edges):
    python tests/test-data/parts-in-python/part_vee.py          (from the top of the repository, with a python that has build123d)"""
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
def prism(pts, l, x=0): return Pos(x - l / 2, 0, 0) * extrude(Plane.YZ * make_face(Polyline(*pts, close=True)), l)
def vee(wide, a, l, x=0, y=0, top=0, up=1, flat=0):
    """a groove along X: wide at top, a: both sides together, flat: its bottom; up: how far its sides go on over it"""
    t = tan(radians(a / 2)); h = (wide - flat) / 2 / t; w = wide / 2 + up * t
    return Pos(0, y, top) * prism([(-w, up), (-flat / 2, -h), (flat / 2, -h), (w, up)] if flat else [(-w, up), (0, -h), (w, up)], l, x)
def round_vee(wide, a, l, top=0):
    """closed at both ends as a pointed cutter leaves it: l from point to point"""
    h = wide / 2 / tan(radians(a / 2)); c = Pos(0, 0, top - h / 2) * Cone(0, wide / 2, h)
    return Pos(-l / 2, 0, 0) * c + Pos(l / 2, 0, 0) * c + Pos(0, 0, top) * prism([(-wide / 2, 0), (0, -h), (wide / 2, 0)], l)
part = PART
setup("top", origin="corner")
'''
PARTS = {
    "block": ("mm", "box(40, 30, 10) - vee(8, 90, 50)"),
    "alongy": ("mm", "box(40, 30, 10) - Rot(0, 0, 90) * vee(8, 90, 50)"),
    "angled": ("inch", "box(3, 2, .6) - Rot(0, 0, 30) * vee(.4, 90, 5)"),
    "vee60": ("inch", "box(3, 2, .6) - vee(.3, 60, 4) - vee(.3, 60, 4, 0, .6)"),
    "vee75": ("inch", "box(3, 2, .6) - vee(.4, 75, 4)"),
    "oneend": ("inch", "box(3, 2, .6) - vee(.4, 90, 2, -1)"),
    "closed": ("inch", "box(3, 2, .6) - vee(.4, 90, 1.8)"),
    "rounds": ("inch", "box(3, 2, .6) - round_vee(.2, 90, 1)"),
    "floor": ("inch", "box(4, 3, .8) - box(3, 2, .3) - vee(.3, 90, 3, 0, 0, -.3, .1)"),
    "step": ("inch", "box(3, 3, .8) - box(4, 1.5, .3, 0, -.75) - vee(.3, 90, 4, 0, -.8, -.3)"),
    # under two upright walls, and beside one
    "keel": ("inch", "box(3, 2, 1) - box(4, .5, .3) - vee(.5, 90, 4, 0, 0, -.3, up=0)"),
    "wall": ("inch", "box(3, 3, .8) - box(4, 1.5, .3, 0, -.75) - vee(.3, 90, 4, 0, -.15, -.3, up=0)"),
    "cross": ("inch", "box(3, 3, .6) - vee(.4, 90, 4) - Rot(0, 0, 90) * vee(.4, 90, 4)"),
    "vblock": ("inch", "box(2.5, 2.5, 1.5) - vee(1.6, 90, 3) - box(3, .125, .95)"),
    "wide": ("inch", "box(3, 3, 1.2) - vee(1.6, 90, 4)"),
    "wide60": ("inch", "box(3, 3, 1.2) - vee(.9, 60, 4)"),
    "flat": ("inch", "box(3, 2, .6) - vee(.6, 90, 4, flat=.25)"),
    "narrow": ("inch", "box(3, 2, .6) - vee(.4, 90, 4, flat=.05)"),
    "unequal": ("inch", "box(3, 2, .6) - prism([(-.3, .1), (0, -.2), (.3464 + .173, .1)], 4)"),
    "five": ("inch", "box(3, 3, .6)" + "".join(f" - vee(.25, 90, 4, 0, {y})" for y in (-1, -.5, 0, .5, 1))),
    "fine": ("mm", "box(30, 20, 8) - vee(.5, 90, 40)"),
    # one in the bottom of another; over a slot that is hardly deeper than its slopes; deep in the part, open at both ends
    "stacked": ("inch", "box(3, 3, 1) - vee(1.4, 120, 4) - vee(1, 90, 4)"),
    "shallow": ("inch", "box(3, 2, 1) - vee(1.4, 90, 4, flat=.4) - box(4, .4, .53)"),
    "deep": ("inch", "box(3, 2, 2) - box(4, .5, 1.2) - vee(.5, 90, 4, 0, 0, -1.2, up=0)"),
    # a narrow one that runs into the end of a wide one
    "widens": ("inch", "box(3, 3, 1) - vee(.6, 90, 1.5, -.75) - vee(1, 90, 1.5, .75)"),
    "wallend": ("inch", "box(3, 2, 1) - box(2, 3, .5, -.5) - vee(.4, 90, 2, -.5, 0, -.5, up=0)"),
    # narrow flat bottoms that cross, or run into a pocket
    "crossflat": ("inch", "box(3, 3, .8) - vee(.5, 90, 4, flat=.08) - Rot(0, 0, 90) * vee(.5, 90, 4, flat=.08)"),
    "flatpocket": ("inch", "box(3, 3, .8) - vee(.6, 90, 4, flat=.1) - box(.8, .8, .25)"),
    # past a thin wall beside a round hollow, and in the floor of a big hole
    "bowl": ("inch", "box(1, .6, .5, -.15) - box(1.3, 3, .15, -.5) - Pos(.6, 0, .2) * Sphere(.5) - vee(.15, 90, 3, 0, 0, -.15, up=.005)"),
    "bored": ("inch", "box(3, 3, 1) - Cylinder(1.1, 1) - vee(.3, 90, 2, 0, 0, -.5, up=0)"),
    # what is none: a slot and a pocket with chamfers, a slope at the part's edge
    "slot": ("inch", "box(3, 2, .6) - box(4, .4, .3) - vee(.5, 90, 4, flat=.4)"),
    "pocket": ("inch", "box(3, 2, .6) - box(2, 1, .3) - Pos(0, 0, -.04) * loft([Rectangle(2, 1), Plane.XY.offset(.04) * Rectangle(2.08, 1.08)])"),
    "edge": ("inch", "box(3, 2, .6) - prism([(-1.1, .1), (-1.1, -.2), (-1, -.2), (-.7, .1)], 4)"),
}
if __name__ == "__main__":
    out = {}
    for name, (unit, part) in PARTS.items():
        mill.reset()
        ns = {"__name__": "part"}
        exec(HEAD.replace("UNIT", unit).replace("PART", part), ns)
        made = mill.collect(ns)
        out[name] = {**made, "verts": [round(v, 6) for v in made["verts"]], "edges": []}
    (TOP / "tests" / "test-data" / "parts" / "part_vee.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
