#!/usr/bin/env python3
"""Sheet metal parts with a known flat, for planner/python/sheet_metal.py and page/sheet-metal/sheet_flat.js.

    ~/build123d-venv/bin/python tests/test-data/parts-in-python/sheet_parts.py OUT.json        # tests/test-data/parts/sheet_parts.json is what this gives

Each is drawn bent, by build123d's own sheet tools, from sizes that say what its flat has to be: "known" has the size of the flat
with a K-factor of 0.4, worked out here from the flats and angle x (radius + 0.4 x thickness), and where build123d can lay its own model flat,
the size and the area that it finds ("theirs"). "look" is what sheet_metal.py says of the solid. Those in REFUSED can't be cut from a sheet
and bent, or it can't be told how long they are; those in OTHER are no sheet parts at all.
"""
import json
import math
import sys
from pathlib import Path

from build123d import *  # noqa: F403

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "planner" / "python"))
import mill  # noqa: E402
import sheet_metal  # noqa: E402

K = 0.4


def sheet(t, r):
    return SheetMetalParameters(thickness=t, bend_radius=r, k_factor=K, sheet_surface=SheetSurface.INSIDE)


def rect(w, h):
    return Shell([Face.make_rect(w, h)])


def edge(shell, axis, last=True):
    """the free edge of the flat at Z0 that lies furthest along an axis"""
    rims = [q for q in shell.rims() if abs(q.center().Z) < 1e-6]
    return sorted(rims, key=lambda q: getattr(q.center(), axis))[-1 if last else 0]


def solid(shell, p):
    return thicken(shell, sheet_parameters=p)


def takes(angle, r, t):
    return math.radians(angle) * (r + K * t)


def parts():
    """name -> (solid, what is known of it, the sheet it was drawn as or None, its parameters)"""
    out = {}

    def add(name, part, p, shell=None, **known):
        out[name] = (part, known, shell, p)
    TOP = (Align.CENTER, Align.CENTER, Align.MAX)
    p = sheet(3, 3)
    add("flat", extrude(Rectangle(120, 80) - Pos(30, 10) * Circle(5) - Pos(-30, -15) * SlotOverall(30, 8) - Pos(-40, 25) * Circle(2), 3), p, size=[120, 80], bends=[], holes=3)
    s = flange(edge(rect(80, 50), "X"), length=25, sheet_parameters=p)
    add("one_bend", solid(s, p) - Pos(10, 5, 0) * Cylinder(4, 40) - Pos(0, 0, 18) * Rot(0, 90, 0) * Cylinder(3, 400), p, size=[105 + takes(90, 3, 3), 50], bends=[[90, 3, True]], holes=2,
        round=[[4, 50, 30], [3, 80 + takes(90, 3, 3) + 15, 25]])
    p = sheet(2, 4)
    s = flange(edge(rect(60, 40), "X"), length=30, sheet_parameters=p)
    s = flange(edge(s, "X", False), length=30, sheet_parameters=p)
    add("u", solid(s, p), p, s, size=[120 + 2 * takes(90, 4, 2), 40], bends=[[90, 4, True]] * 2, holes=0)
    p = sheet(3, 3)
    s = flange(edge(rect(80, 50), "X"), length=25, sheet_parameters=p)
    s = flange(edge(s, "X", False), length=20, angle=-90, sheet_parameters=p)
    add("z", solid(s, p), p, s, size=[125 + 2 * takes(90, 3, 3), 50], bends=[[90, 3, False], [90, 3, True]], holes=0)
    p = sheet(1.5, 2)
    s = rect(100, 70)
    for axis, last in (("X", True), ("X", False), ("Y", True), ("Y", False)):
        s = flange(edge(s, axis, last), length=20, sheet_parameters=p)
    add("box", solid(s, p), p, s, size=[140 + 2 * takes(90, 2, 1.5), 110 + 2 * takes(90, 2, 1.5)], bends=[[90, 2, True]] * 4, holes=0, says="meet at a corner without a relief cut")
    p = sheet(2, 2)
    s = flange(edge(rect(50, 30), "X"), length=20, angle=45, radius=5, sheet_parameters=p)
    s = flange(edge(s, "X", False), length=22, angle=120, radius=2, sheet_parameters=p)
    add("two_radii", solid(s, p), p, s, size=[92 + takes(45, 5, 2) + takes(120, 2, 2), 30], bends=[[45, 5, True], [120, 2, True]], holes=0)
    p = sheet(0.125, 0.125)
    s = flange(edge(rect(4, 3), "X"), length=1, gaps=0.5, sheet_parameters=p)
    add("tab_inch", solid(s, p), p, s, size=[5 + takes(90, 0.125, 0.125), 3], bends=[[90, 0.125, True]], holes=0, inch=True, says="without a relief cut: it can tear")
    p = sheet(0.0747, 0.0938)
    s = flange(edge(rect(6, 2.5), "X"), length=0.12, sheet_parameters=p)
    add("short_inch", solid(s, p) - Pos(2.85, 0.5, 0) * Cylinder(0.1, 2) - Pos(-2, 0, 0) * Cylinder(0.03, 2), p, size=[6.12 + takes(90, 0.0938, 0.0747), 2.5], bends=[[90, 0.0938, True]], holes=2, inch=True, says="is short;close to bend 1;smaller than the sheet is thick")
    p = sheet(2, 3)
    s = flange(edge(rect(60, 40), "X"), length=15, sheet_parameters=p)
    s = flange(sorted(s.rims(), key=lambda q: q.center().Z)[-1], length=25, angle=-90, sheet_parameters=p)
    add("step", solid(s, p), p, s, size=[100 + 2 * takes(90, 3, 2), 40], bends=[[90, 3, True], [90, 3, False]], holes=0)
    p = sheet(1, 1.5)
    s = rect(40, 60)
    for last in (True, False):
        s = flange(edge(s, "X", last), length=12, angle=-90, sheet_parameters=p)
    for i in (-1, 0):
        s = flange(sorted([q for q in s.rims() if abs(q.center().Y) < 1e-6 and q.center().Z < -5], key=lambda q: q.center().X)[i], length=14, angle=90, sheet_parameters=p)
    add("hat", solid(s, p), p, s, size=[92 + 4 * takes(90, 1.5, 1), 60], bends=[[90, 1.5, False]] * 2 + [[90, 1.5, True]] * 2, holes=0)
    p = sheet(3, 4)
    s = flange(edge(rect(70, 60), "Y"), length=35, sheet_parameters=p)
    b = solid(s, p) - Pos(10, -5, 0) * Cylinder(3, 60) - Pos(-20, -5, 0) * Cylinder(2.5, 60)
    add("slanted", Pos(11, -7, 3) * Rot(31, 17, 58) * b, p, size=None, bends=[[90, 4, True]], holes=2, area=70 * 95 + 70 * takes(90, 4, 3) - math.pi * (9 + 6.25))
    p = sheet(4, 4)
    add("countersunk", extrude(Rectangle(60, 40), 4) - Cylinder(2.5, 40) - Pos(0, 0, 4) * Cone(2.5, 5, 2.5, align=TOP), p, size=[60, 40], bends=[], holes=1, sunk=1, area=2400 - math.pi * 6.25)
    add("countersunk_both", extrude(Rectangle(60, 40), 4) - Cylinder(2.5, 40) - Pos(0, 0, 4) * Cone(2.5, 4, 1.5, align=TOP) - Cone(3.5, 2.5, 1, align=(Align.CENTER, Align.CENTER, Align.MIN)), p, size=[60, 40], bends=[], holes=1, sunk=2, area=2400 - math.pi * 6.25)
    p = sheet(6, 6)
    add("counterbored", extrude(Rectangle(60, 40), 6) - Cylinder(3, 40) - Pos(0, 0, 6) * Cylinder(6, 3, align=TOP), p, size=[60, 40], bends=[], holes=1, sunk=1, area=2400 - math.pi * 9)
    p = sheet(2, 3)
    s = flange(edge(rect(60, 50), "X"), length=40, sheet_parameters=p)
    add("round_end", solid(s, p) - Pos(30, 0, 18) * Rot(0, 90, 0) * (Pos(-40, 0) * Box(80, 90, 20) - Cylinder(25, 90)), p, size=[100 + takes(90, 3, 2), 50], bends=[[90, 3, True]], holes=0, area=60 * 50 + 50 * takes(90, 3, 2) + 15 * 50 + math.pi * 625 / 2)
    s = flange(edge(rect(60, 50), "X"), length=30, sheet_parameters=p)
    add("slot_over_bend", solid(s, p) - Pos(33, 0, 5) * Box(20, 12, 20), p, size=[90 + takes(90, 3, 2), 50], bends=[[90, 3, True]], holes=1)
    s = flange(edge(rect(80, 60), "X"), length=20, sheet_parameters=p)
    s = flange(edge(s, "Y"), length=20, sheet_parameters=p)
    corner = sorted([q for f in s.flats() for q in f.vertices()], key=lambda q: (q.X - 40) ** 2 + (q.Y - 30) ** 2 + q.Z ** 2)[0]
    s = corner_relief(corner, ReliefType.ROUND, radius=4, sheet_parameters=p)
    add("corner_relief", solid(s, p), p, s, size=[100 + takes(90, 3, 2), 80 + takes(90, 3, 2)], bends=[[90, 3, True]] * 2, holes=0)
    p = sheet(1.5, 1.5)
    s = flange(edge(rect(80, 60), "X"), length=15, sheet_parameters=p)
    s = flange(edge(s, "Y"), length=15, sheet_parameters=p)
    add("cut_flange", solid(s, p) - Pos(44, 30, 17) * Rot(45, 0, 0) * Box(6, 8, 8), p, size=[95 + takes(90, 1.5, 1.5), 75 + takes(90, 1.5, 1.5)], bends=[[90, 1.5, True]] * 2, holes=0, says="meet at a corner")
    line = Polyline((0, 0), (90, 0), (90, 40)) + Spline((90, 40), (60, 60), (30, 45), (0, 50)) + Line((0, 50), (0, 0))
    add("curves", extrude(make_face(line), 2), sheet(2, 2), size=None, bends=[], holes=0, area=make_face(line).area)
    # circles round one middle that have nothing to do with each other
    add("washer", Cylinder(20, 3) - Cylinder(5, 9), sheet(3, 3), size=[40, 40], bends=[], holes=1, area=math.pi * 375)
    # many straight sides are no circle, and a very short edge does not end an outline
    add("many_sides", extrude(RegularPolygon(20, 24), 3) - Cylinder(5, 9), sheet(3, 3), size=None, bends=[], holes=1, area=24 / 2 * 400 * math.sin(math.tau / 24) - math.pi * 25)
    line = Polyline((0, 0), (50, 0), (50, 30), (20.006, 30), (20, 30.004), (0, 30), close=True)
    add("short_edges", extrude(make_face(line), 2), sheet(2, 2), size=[50, 30.004], bends=[], holes=0, area=make_face(line).area)
    add("disc_with_square", extrude(Circle(25) - Rectangle(12, 12) - Pos(15, 0) * Circle(3), 2), sheet(2, 2), size=[50, 50], bends=[], holes=2, area=math.pi * (625 - 9) - 144)
    b = extrude(RectangleRounded(60, 40, 8), 3)
    for x in (-22, 22):
        for y in (-12, 12):
            b -= Pos(x, y) * Cylinder(3, 20)
    add("round_corners", b - Pos(22, 12, 3) * Cone(3, 6, 3, align=TOP), sheet(3, 3), size=[60, 40], bends=[], holes=4, sunk=1, area=2400 - (4 - math.pi) * 64 - math.pi * 36)
    return out


def refused():
    p = sheet(2, 2)
    s, x = rect(60, 40), {}
    x["hem"] = (solid(hem(edge(s, "X"), HemType.OPEN, width=10, opening=1, sheet_parameters=p), p), "a hem")
    x["flat_hem"] = (solid(hem(edge(s, "X"), width=10, sheet_parameters=p), p), "a hem")
    x["teardrop"] = (solid(hem(edge(s, "X"), HemType.TEARDROP, width=12, sheet_parameters=p), p), "a hem")
    q = sheet(3, 5)
    x["hole_in_bend"] = (solid(flange(edge(s, "X"), length=25, sheet_parameters=q), q) - Pos(33, 0, 2) * Rot(0, 45, 0) * Cylinder(2, 60), "goes through a bend")
    x["sharp_angle"] = (Box(60, 40, 3, align=Align.MIN) + Box(3, 40, 40, align=Align.MIN), "corners have no radius")
    x["pocket"] = (Box(60, 40, 4, align=Align.MIN) - Pos(20, 20, 3) * Box(10, 10, 5), "not one thickness all over")
    x["step"] = (Box(60, 40, 4, align=Align.MIN) + Box(30, 40, 6, align=Align.MIN), "not one thickness all over")
    # what is so small against the sheet that its volume does not show it
    big, low = Box(300, 300, 3), (Align.CENTER, Align.CENTER, Align.MIN)
    x["small_pocket"] = (big - Pos(20, 20, 0.5) * Box(4, 4, 3, align=low), "not one thickness all over")
    x["small_blind_hole"] = (big - Pos(20, 20, 0) * Cylinder(1, 5, align=low), "not one thickness all over")
    x["small_stud"] = (big + Pos(20, 20, 1.5) * Cylinder(1, 1, align=low), "not one thickness all over")
    x["small_step"] = (big - Pos(150, 0, 0.5) * Box(4, 4, 3, align=low), "not one thickness all over")
    x["groove"] = (big - Cylinder(2, 9) - Cylinder(2.5, 1), "not one thickness all over")
    x["rounded"] = (fillet(Box(60, 40, 4).edges().group_by(Axis.Z)[-1], 1), "rounded or chamfered")
    x["chamfered"] = (chamfer(Box(60, 40, 4).edges().group_by(Axis.Z)[-1], 1), "rounded or chamfered")
    x["square_tube"] = (Box(80, 30, 30) - Box(100, 26, 26), "corners have no radius")
    x["round_tube"] = (extrude(RectangleRounded(30, 30, 5) - RectangleRounded(26, 26, 3), 80), "closes on itself")
    x["dome"] = (extrude(Circle(40), 2) + Pos(0, 0, 1) * (Sphere(15) - Sphere(13)) & Pos(0, 0, 50) * Box(200, 200, 100), "pressed or stretched")
    line = Polyline((30, 1), (0, 1), (0, -1), (30, -1)) + CenterArc((30, 10), 11, -90, 90) + CenterArc((50, 10), 9, 90, 90) + Polyline((50, 19), (80, 19), (80, 21), (50, 21)) + CenterArc((50, 10), 11, 90, 90) + CenterArc((30, 10), 9, -90, 90)
    x["s_curve"] = (extrude(make_face(line), 40), "no flat between them")
    # its two flanges lie on each other in the flat
    p = sheet(1, 1)
    s = Shell([make_face(Polyline((0, 0), (60, 0), (60, 60), (45, 60), (45, 20), (0, 20), close=True)).face()])
    s = flange(sorted([q for q in s.rims() if abs(q.center().X - 45) < 1e-6], key=lambda q: q.center().Y)[-1], length=30, gaps=4, sheet_parameters=p)
    s = flange(sorted([q for q in s.rims() if abs(q.center().Y - 20) < 1e-6 and abs(q.center().Z) < 1e-6], key=lambda q: q.center().X)[0], length=30, gaps=4, sheet_parameters=p)
    x["overlap"] = (solid(s, p), "lie on top of itself")
    return x


OTHER = {"block": lambda: Box(60, 40, 30), "bar": lambda: Box(80, 6, 5), "shaft": lambda: Cylinder(10, 60), "milled": lambda: Box(60, 40, 20) - Pos(0, 0, 8) * Box(30, 20, 10)}


def neat(v):
    """the same numbers without the noise at their ends"""
    if isinstance(v, float):
        return round(v, 9) + 0.0
    if isinstance(v, dict):
        return {k: neat(q) for k, q in v.items()}
    return [neat(q) for q in v] if isinstance(v, (list, tuple)) else v


def look(part, inch=False):
    mill.reset()
    mill.units("inch" if inch else "mm")
    return sheet_metal.look(part)


def made() -> dict:
    out = {"parts": {}, "refused": {}, "other": {}}
    for name, (part, known, shell, p) in parts().items():
        if shell is not None:
            flat, _ = shell.unfold(p)
            b = flat.bounding_box()
            known["theirs"] = {"area": flat.area, "size": [b.max.X - b.min.X, b.max.Y - b.min.Y]}
        out["parts"][name] = {"known": neat(known), "volume": round(part.volume, 6), "look": neat(look(part, known.get("inch", False)))}
    for name, (part, why) in refused().items():
        out["refused"][name] = {"why": why, "look": neat(look(part))}
    for name, make in OTHER.items():
        out["other"][name] = look(make())
    return out


if __name__ == "__main__":
    Path(sys.argv[1]).write_text(json.dumps(made(), separators=(",", ":")) + "\n", encoding="utf-8")
