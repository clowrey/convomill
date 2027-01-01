"""Ordinary shapes together in an odd way, as small shops bring them: part_odd.json has one part for each name.
    python tests/test-data/parts-in-python/part_odd.py          (from the top of the repository, with a python that has build123d)"""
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
    # a wide slot that is not deep, and a narrow deep one goes across it and on to the part's edge: what clears the wide one does not get into the narrow one
    "slot_goes_on": "box(2.5, 2, .75) - box(1.5, .5, .3, (0, .75)) - box(.25, 1.5, .5, (1, .5))",
    # a slope runs down to a floor, and right beside its foot a pocket in that floor has a chamfer
    "slope_and_chamfer": "(box(2.5, 1.5, .9) - box(1.5, 1.5, .5, (1, 0)) - extrude(Plane.XZ * make_face(Polyline((1, -.5), (.2, .01), (1.01, .01), (1.01, -.5), close=True)), -1.5)"
                         " - Pos(1.75, .75, -.5) * extrude(RectangleRounded(1.1, 1, .2), -.2) - Pos(1.75, .75, -.5) * extrude(RectangleRounded(1.26, 1.16, .28), -.08, taper=45))",
    # all edges round the top have a chamfer, and a slope goes across it
    "bevel_and_slope": "chamfer(box(1.5, 2, .75).faces().sort_by(Axis.Z)[-1].edges(), .03) - extrude(Plane.XZ * make_face(Polyline((.2, .01), (1.3, .01), (1.3, -.15), close=True)), -2)",
    # a flat floor nine times as deep as its hole is wide, where no end mill gets to, and one that is easy
    "deep_flat_hole": "box(2.5, 2, 1.25) - hole(.125, .5, 1, 1.1) - hole(.5, 1.75, 1, .6)",
    # a V groove that is deeper than the edges of a pointed cutter are long
    "deep_vee": "box(2, 1.5, 1.2) - Pos(1, .75, 0) * Rot(0, 45, 0) * Box(.85, 3, .85)",
    # a hole from front to back that breaks through a step: it is open along its top
    "open_bore": "box(2, 2, 1) - box(2, 2, .4) - Pos(.6, 1, -.5) * Rot(90, 0, 0) * Cylinder(.1875, 2) - Pos(1.4, .5, -.7) * Rot(90, 0, 0) * Cylinder(.2, 1)",
    # a slot that runs out of one side, its floor rounded all about, at its open end too: the cutter for the lowest of it goes on further past the part
    "round_floor": "(lambda b: fillet(b.faces().filter_by(Axis.Z).sort_by(Axis.Z)[1].outer_wire().edges(), .1))(box(2.5, 1.5, 1) - Pos(2, .75) * extrude(RectangleRounded(2, .373, .093), -.7))",
    # a deep hole right through that is no drill's size
    "deep_bore": "box(1.5, 1.5, 1.35) - hole(.24, .75, .75, 2)",
    # a deep pocket with corners that only a cutter as thin as a pencil lead would make
    "tight_corners": "box(2.5, 2, 2) - Pos(1.25, 1) * extrude(RectangleRounded(1.6, 1.2, .0625), -1.7)",
    # shoulders, one rounded and one hollow, between a head and a shaft that lies lower: they end at an upright wall over the shaft, which has its turn later
    "shoulders_over_shaft": "(lambda s: box(.3, 3.54, 1.97) + Pos(.3) * s + Pos(1.5, 1.77, -1.77) * Rot(0, 90, 0) * Cylinder(1.36, .43, align=(Align.CENTER, Align.CENTER, Align.MIN)) - Pos(0, 0, -1.97) * box(9, 9, 9))"
                            "(fillet(extrude(Plane.YZ * make_face(Polyline((.2, -1.97), (.2, -.79), (.79, -.79), (.79, -.2), (2.75, -.2), (2.75, -.79), (3.34, -.79), (3.34, -1.97), close=True)), 1.2)"
                            ".edges().filter_by(Axis.X).filter_by(lambda e: e.center().Z > -1.9), .197))",
    # a slope runs down into the corner at the foot of an upright wall, far down
    "slope_into_corner": "box(2, .8, 1.75) - extrude(Plane.XZ * make_face(Polyline((.2, .01), (1.7, .01), (1.7, -1.5), close=True)), -1)",
    # a channel 1.6 in deep with a small fillet on both sides of its floor, that only a thin ball goes into
    "deep_fillet": "(lambda b: fillet(b.edges().filter_by(Axis.Y).filter_by(lambda e: -1.65 < e.center().Z < -1.55), .07))(box(2.4, 1, 1.9) - box(1.4, 1, 1.6, (.5, 0)))",
    # two slopes run down into the corner at the foot of upright walls, far down
    "slopes_into_corner": "box(4, 1.5, 2) - Pos(0, .3) * extrude(Plane.XZ * make_face(Polyline((.3, .01), (3.2, .01), (3.2, -1.6), (1.8, -.5), close=True)), -2)",
    # a boss on a low floor, and a slope right beside it: the cutter that clears the floor leaves a sliver between the two
    "sliver_by_slope": "box(3, 2, .5) - Pos(1.032, 1.721, -.5) * extrude(RectangleRounded(1.2, 1, .15), .15) - Pos(1.903, .26) * Rot(0, 0, 90) * Box(4.37, .166, .2)"
                       " - extrude(Plane.XZ * make_face(Polyline((1.032, .01), (2.769, .01), (2.769, -.425), close=True)), -2) - (box(3, 2, .2) - hole(.678, 1.764, 1.783, .2))",
}
if __name__ == "__main__":
    out = {}
    for name, part in PARTS.items():
        mill.reset()
        ns = {"__name__": "part"}
        exec(HEAD.replace("PART", part), ns)
        made = mill.collect(ns)
        out[name] = {**made, "verts": [round(v, 6) for v in made["verts"]], "edges": []}
    (TOP / "tests" / "test-data" / "parts" / "part_odd.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
