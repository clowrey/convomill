#!/usr/bin/env python3
"""Parts with work on several of their sides, to try the programs of all sides with (makeAll() in planner/part_make.js).

    ~/build123d-venv/bin/python for-developers/side_parts.py FOLDER [NAME ...]

Each part is built with build123d and written to FOLDER/NAME/job.json, as make_program.mjs reads it: [{name, part, options}].
check_sides.mjs plans all programs of such a part, cuts them one after the other in a 3D model and holds that against the part."""
from __future__ import annotations

import json
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import mill  # noqa: E402

HEAD = """
from build123d import *
from mill import *
units("%s")
WAY = {"+X": (1, 0, 0), "-X": (-1, 0, 0), "+Y": (0, 1, 0), "-Y": (0, -1, 0), "+Z": (0, 0, 1), "-Z": (0, 0, -1)}
def block(x, y, z, at=(0, 0, 0)):
    # its left front top corner is at this point
    return Pos(*at) * Box(x, y, z, align=(Align.MIN, Align.MIN, Align.MAX))
def bore(d, at, face, deep):
    # a flat bottomed hole into a side: at is its middle on that side
    return Solid.make_cylinder(d / 2, deep, Plane(origin=at, z_dir=tuple(-c for c in WAY[face])))
def cut(sketch, at, face, deep):
    # a flat shape cut into a side; its X runs to the right as one looks at that side with the top up
    x = {"+X": (0, 1, 0), "-X": (0, -1, 0), "+Y": (-1, 0, 0), "-Y": (1, 0, 0), "+Z": (1, 0, 0), "-Z": (1, 0, 0)}[face]
    return extrude(Plane(origin=at, x_dir=x, z_dir=WAY[face]) * sketch, -deep)
"""
# name: (units, script, what the block has more than the part: on each side, on top, underneath)
PARTS = {
    "cross_hole": ("inch", """
part = block(3, 2, 1)
part -= bore(0.375, (1.5, 0, -0.5), "-Y", 2)
part -= bore(0.25, (0.5, 1, 0), "+Z", 1)
""", None),
    "blind_cross": ("inch", """
part = block(3, 2, 1)
part -= cut(RectangleRounded(1.2, 1.2, 0.2), (2, 1, 0), "+Z", 0.4)
part -= bore(0.5, (0.8, 0, -0.5), "-Y", 0.75)
part -= bore(0.25, (2.2, 0, -0.7), "-Y", 0.6)
""", None),
    "ends_tapped": ("inch", """
part = block(4, 1, 1)
part -= tapped_hole("1/4-20", at=[(0, 0.5, -0.5)], face="-X", depth=0.6)
part -= tapped_hole("3/8-16", at=[(4, 0.5, -0.5)], face="+X", depth=0.75)
part -= tapped_hole("#10-32", at=[(1.4, 0.5), (2.4, 0.5)], depth=0.4)
""", None),
    "front_slot": ("inch", """
part = block(4, 2, 1.25)
part -= cut(SlotOverall(2.5, 0.375), (2, 0, -0.6), "-Y", 0.4)
part -= bore(0.266, (0.5, 1.5, 0), "+Z", 1.25)
part -= bore(0.266, (3.5, 1.5, 0), "+Z", 1.25)
""", None),
    "side_pocket": ("inch", """
part = block(3, 2.5, 1.5)
part -= cut(RectangleRounded(1.6, 0.9, 0.1875), (3, 1.25, -0.75), "+X", 0.25)
part -= cut(RectangleRounded(0.8, 0.5, 0.125), (3, 1.25, -0.75), "+X", 0.5)
part -= cut(RectangleRounded(1.5, 1.5, 0.25), (1.1, 1.25, 0), "+Z", 0.5)
""", None),
    "vee_block": ("inch", """
part = block(3, 2.5, 1.75)
part -= Pos(1.5, 1.25, 0) * Rot(0, 45, 0) * Box(0.9, 3, 0.9)
part -= block(0.125, 3, 0.3, (1.4375, -0.1, -0.5))
part -= block(0.3, 3, 0.375, (0, -0.1, -1.0))
part -= block(0.3, 3, 0.375, (2.7, -0.1, -1.0))
part -= bore(0.3125, (1.5, 0, -1.4), "-Y", 2.5)
""", None),
    "bearing_block": ("inch", """
part = block(4, 1.5, 2.25)
part -= bore(1.25, (2, 0, -1.0), "-Y", 1.5)
part -= bore(1.625, (2, 0, -1.0), "-Y", 0.375)
part -= bore(1.625, (2, 1.5, -1.0), "+Y", 0.375)
part -= bore(0.332, (0.5, 0.75, 0), "+Z", 2.25)
part -= bore(0.332, (3.5, 0.75, 0), "+Z", 2.25)
part -= bore(0.201, (2, 0.75, 0), "+Z", 0.6)
""", None),
    "hinge": ("inch", """
part = block(2.5, 3, 0.25, (0, 0, -0.25))
part += Pos(0, 1.5, -0.25) * Rot(90, 0, 0) * Cylinder(0.25, 3)
part -= block(0.6, 1, 0.6, (-0.3, 1, 0.05))
part -= bore(0.25, (0, 0, -0.25), "-Y", 3)
for y in (0.6, 2.4):
    part -= bore(0.201, (1.6, y, -0.25), "+Z", 0.3)
""", None),
    "angle_bracket": ("inch", """
part = block(3, 2.5, 2)
part -= block(3, 2.125, 1.625, (0, 0.375, 0))
for x in (0.6, 2.4):
    part -= bore(0.266, (x, 1.5, -1.625), "+Z", 0.375)
    part -= bore(0.266, (x, 0, -0.7), "-Y", 0.375)
part -= cut(SlotOverall(1.0, 0.266), (1.5, 0, -0.7), "-Y", 0.375)
""", None),
    "clevis": ("inch", """
part = block(2, 1.5, 2)
part -= block(0.75, 1.5, 1.2, (0.625, 0, 0))
part -= bore(0.5, (0, 0.75, -0.6), "-X", 2)
part -= tapped_hole("3/8-16", at=[(1, 0.75, -2)], face="-Z", depth=0.45, drill_depth=0.6)
""", None),
    "manifold": ("inch", """
part = block(4, 2, 1.5)
part -= tapped_hole("1/4-18 NPT", at=[(0, 1, -0.75)], face="-X", depth=0.5, drill_depth=0.7)
part -= tapped_hole("1/4-18 NPT", at=[(4, 1, -0.75)], face="+X", depth=0.5, drill_depth=0.7)
part -= bore(0.3125, (0, 1, -0.75), "-X", 4)
part -= tapped_hole("1/8-27 NPT", at=[(1, 0, -0.75), (2, 0, -0.75), (3, 0, -0.75)], face="-Y", depth=0.35, drill_depth=0.45)
for x in (1, 2, 3):
    part -= bore(0.25, (x, 0, -0.75), "-Y", 1)
for x, y in ((0.4, 0.3), (3.6, 0.3), (0.4, 1.7), (3.6, 1.7)):
    part -= bore(0.266, (x, y, 0), "+Z", 1.5)
""", None),
    "six_pockets": ("inch", """
part = block(2, 2, 2)
for f, at in (("+Z", (1, 1, 0)), ("-Z", (1, 1, -2)), ("-Y", (1, 0, -1)), ("+Y", (1, 2, -1)), ("-X", (0, 1, -1)), ("+X", (2, 1, -1))):
    part -= cut(RectangleRounded(1.2, 1.0, 0.1875), at, f, 0.3)
""", None),
    "die": ("inch", """
part = block(1.5, 1.5, 1.5)
q, c = 0.4, 0.75
one, two, four = [(0, 0)], [(-q, -q), (q, q)], [(-q, -q), (q, q), (-q, q), (q, -q)]
for face, at, places in (("+Z", (c, c, 0), [(a, b, 0) for a, b in one]), ("-Z", (c, c, -1.5), [(a, b, 0) for a, b in four + [(0, q), (0, -q)]]),
                         ("-Y", (c, 0, -c), [(a, 0, b) for a, b in two]), ("+Y", (c, 1.5, -c), [(a, 0, b) for a, b in four + one]),
                         ("-X", (0, c, -c), [(0, a, b) for a, b in two + one]), ("+X", (1.5, c, -c), [(0, a, b) for a, b in four])):
    for p in places:
        part -= bore(0.25, tuple(a + b for a, b in zip(at, p)), face, 0.125)
""", None),
    "tee": ("inch", """
part = block(3, 1, 2)
part -= block(1, 1, 1.4, (0, 0, -0.6))
part -= block(1, 1, 1.4, (2, 0, -0.6))
part -= bore(0.3125, (1.5, 0, -1.4), "-Y", 1)
part -= bore(0.25, (0.5, 0, -0.3), "-Y", 1)
part -= bore(0.25, (2.5, 0, -0.3), "-Y", 1)
part -= tapped_hole("1/4-20", at=[(1.5, 0.5, -2)], face="-Z", depth=0.3)
""", None),
    "valve_body": ("inch", """
part = block(3, 2, 2)
part -= bore(0.75, (0, 1, -1), "-X", 3)
part -= bore(1.0, (0, 1, -1), "-X", 0.5)
part -= bore(1.0, (3, 1, -1), "+X", 0.5)
part -= bore(0.875, (1.5, 0, -1), "-Y", 0.4)
part -= bore(0.5, (1.5, 0, -1), "-Y", 1)
for x, y in ((0.35, 0.35), (2.65, 0.35), (0.35, 1.65), (2.65, 1.65)):
    part -= tapped_hole("1/4-20", at=[(x, y)], depth=0.4)
""", None),
    "jaw": ("inch", """
part = block(5, 1.25, 1.75)
part -= block(5, 0.5, 0.5, (0, 0.75, 0))
part -= bore(0.531, (1.25, 0, -1.0), "-Y", 1.25)
part -= bore(0.531, (3.75, 0, -1.0), "-Y", 1.25)
part -= bore(0.8125, (1.25, 0, -1.0), "-Y", 0.55)
part -= bore(0.8125, (3.75, 0, -1.0), "-Y", 0.55)
part -= cut(Rectangle(5, 0.25), (2.5, 1.25, -1.5), "+Y", 0.2)
""", None),
    "motor_plate": ("inch", """
part = block(3, 3, 3)
part -= block(3, 2.625, 2.625, (0, 0.375, 0))
part -= bore(1.0, (1.5, 0, -1.4), "-Y", 0.375)
part -= bore(1.5, (1.5, 0, -1.4), "-Y", 0.1)
for a, b in ((-0.93, -0.93), (0.93, -0.93), (-0.93, 0.93), (0.93, 0.93)):
    part -= bore(0.201, (1.5 + a, 0, -1.4 + b), "-Y", 0.375)
for x, y in ((0.5, 1.2), (2.5, 1.2), (0.5, 2.5), (2.5, 2.5)):
    part -= bore(0.266, (x, y, -2.625), "+Z", 0.375)
""", None),
    "rim_pocket": ("inch", """
part = block(3, 2, 1.5)
part -= cut(RectangleRounded(2, 0.9, 0.25), (1.5, 0, -0.75), "-Y", 0.45)
part = chamfer(list(part.faces().sort_by(Axis.Y)[0].inner_wires()[0].edges()), 0.05)
part -= bore(0.5, (1.5, 0.45, -0.75), "-Y", 1.55)
part -= bore(0.25, (0.35, 1.5, 0), "+Z", 1.5)
""", None),
    "notch": ("inch", """
part = block(3, 2, 1)
part -= block(1, 0.6, 0.5, (0, 0, 0))
part -= cut(RectangleRounded(1.2, 0.8, 0.2), (2, 1.2, 0), "+Z", 0.3)
part -= block(0.5, 0.5, 0.4, (2.2, 0, 0))
""", None),
    "c_clamp": ("inch", """
part = block(2.5, 1, 2.5)
part -= block(1.75, 1, 1.3, (0, 0, -0.6))
part -= tapped_hole("3/8-16", at=[(0.6, 0.5)], depth=None)
part -= bore(0.25, (2.1, 0, -1.25), "-Y", 1)
""", None),
    "crossing": ("inch", """
part = block(3, 2, 1.25)
part -= block(0.75, 2, 0.5, (1.125, 0, 0))
part -= cut(SlotOverall(2.4, 0.4), (1.5, 0, -0.65), "-Y", 0.5)
part -= bore(0.375, (1.5, 1.5, -0.5), "+Z", 0.75)
""", None),
    "round_groove": ("inch", """
part = block(3, 2, 1)
part -= Pos(1.5, 0, -0.5) * Rot(0, 90, 0) * Cylinder(0.1875, 3)
part -= Pos(1.5, 2, -0.5) * Rot(0, 90, 0) * Cylinder(0.125, 3)
part -= bore(0.25, (1.5, 1, 0), "+Z", 1)
""", None),
    "fork": ("inch", """
part = block(3, 1.5, 1.5)
part -= block(1.2, 1.5, 0.5, (0, 0, -0.5))
part -= block(1.2, 0.5, 1.5, (1.8, 0.5, 0))
part -= bore(0.375, (2.5, 0, -0.75), "-Y", 1.5)
part -= bore(0.375, (0.5, 0.75, 0), "+Z", 1.5)
""", None),
    "rocker": ("inch", """
part = block(3, 0.5, 0.5, (0.5, 0.5, -0.25))
part += Pos(0.5, 0.75, -0.5) * Cylinder(0.5, 1)
part += Pos(3.5, 0.75, -0.6) * Cylinder(0.375, 0.8)
part -= bore(0.5, (0.5, 0.75, 0), "+Z", 1)
part -= bore(0.375, (3.5, 0.75, -0.2), "+Z", 0.8)
part -= bore(0.159, (0, 0.75, -0.5), "-X", 0.5)
""", None),
    "split_clamp": ("inch", """
part = Pos(1, 1, -0.375) * Cylinder(1, 0.75)
part += block(1.0, 0.8, 0.75, (1.6, 0.6, 0))
part -= bore(1.0, (1, 1, 0), "+Z", 0.75)
part -= block(2, 0.125, 0.75, (1, 0.9375, 0))
part -= bore(0.266, (2.3, 0.6, -0.375), "-Y", 0.35)
part -= tapped_hole("1/4-20", at=[(2.3, 1.4, -0.375)], face="+Y", depth=None)
""", (0.15, 0, 0)),
    "metric_mount": ("mm", """
part = block(80, 40, 30)
part -= tapped_hole("M6x1", at=[(20, 0, -15), (60, 0, -15)], face="-Y", depth=12)
part -= reamed_hole(6, at=[(0, 20, -15)], face="-X", depth=12)
part -= reamed_hole(6, at=[(80, 20, -15)], face="+X", depth=12)
part -= cut(RectangleRounded(40, 20, 5), (40, 20, 0), "+Z", 8)
part -= bore(6.8, (8, 32, 0), "+Z", 30)
part -= bore(6.8, (72, 32, 0), "+Z", 30)
""", None),
    "pin_block": ("inch", """
part = block(2.5, 1.5, 1.25)
part -= reamed_hole(0.2505, at=[(1.25, 0, -0.4)], face="-Y")
part -= reamed_hole(0.2505, at=[(2.5, 0.75, -0.8)], face="+X", depth=0.5)
part -= bore(0.375, (0.5, 0.75, 0), "+Z", 1.25)
part -= bore(0.625, (0.5, 0.75, 0), "+Z", 0.3)
""", None),
    "slant_hole": ("inch", """
part = block(3, 2, 1.5)
part -= Pos(1.5, 0, -0.75) * Rot(60, 0, 0) * Cylinder(0.125, 2.2)
part -= bore(0.25, (2.5, 0, -0.75), "-Y", 2)
""", None),
    "wide_plate": ("inch", """
part = block(12, 8, 0.75) - Pos(6, 4, -0.15) * Box(6, 4, 0.3)
part -= tapped_hole("#4-40", at=[(1, 7, -0.75), (11, 7, -0.75)], depth=0.3, face="-Z", drill_depth=0.75, tip=False)
""", None),
    "tee_slot": ("inch", """
part = block(3, 1.25, 1.5)
part -= block(0.5, 1.25, 0.75, (1.25, 0, 0))
part -= block(1.0, 1.25, 0.375, (1.0, 0, -0.375))
part -= bore(0.332, (0.4, 0.625, 0), "+Z", 1.5)
part -= bore(0.332, (2.6, 0.625, 0), "+Z", 1.5)
""", None),
    "across_walls": ("inch", """
# a box with holes in opposite walls: one that is seen through a bigger one, two that half cover each other, and a window
part = block(3, 2, 1.25) - block(2.5, 1.5, 1, at=(0.25, 0.25, 0))
part -= bore(0.5, (0.7, 0, -0.5), "-Y", 0.3) + bore(0.201, (0.75, 2, -0.5), "+Y", 0.3)
part -= bore(0.5, (1.5, 0, -0.5), "-Y", 0.3) + bore(0.5, (1.75, 2, -0.5), "+Y", 0.3)
""", (0.1, 0.05, 0.25)),
    "under_and_front": ("inch", """
part = block(3, 2, 1)
part -= cut(RectangleRounded(2, 1.2, 0.25), (1.5, 1, -1), "-Z", 0.3)
part -= bore(0.25, (0.25, 0, -0.35), "-Y", 0.5)
part -= bore(0.25, (2.75, 0, -0.35), "-Y", 0.5)
part -= tapped_hole("1/4-20", at=[(1.5, 1)], depth=None)
""", (0.125, 0.05, 0.1)),
    "tower": ("inch", """
part = block(1.5, 1.5, 3)
for z in (-0.7, -1.7):
    part -= cut(RectangleRounded(0.8, 0.7, 0.125), (0, 0.75, z), "-X", 1.5)
part -= bore(0.75, (0.75, 0.75, 0), "+Z", 0.3)
part -= bore(0.25, (0.75, 0, -2.5), "-Y", 1.5)
""", None),
    "stepped_side": ("inch", """
part = block(4, 2, 1.5)
part -= block(1.5, 2, 0.75, (0, 0, 0))
part -= bore(0.25, (1.5, 1, -0.375), "-X", 0.6)
part -= bore(0.3125, (0, 1, -1.1), "-X", 0.8)
part -= cut(Rectangle(1, 0.3), (3, 0, -0.75), "-Y", 0.3)
part = fillet(part.edges().filter_by(Axis.Z).sort_by(lambda e: e.center().X)[-2:], 0.25)
""", (0.1, 0.05, 0.0)),
    # threads only part of the way into holes that go right through, from the side that comes second
    "thread_far_side": ("inch", """
part = block(3, 1.5, 1)
part -= tapped_hole("1/4-20", at=[(0.5, 0.75, -1)], face="-Z", depth=0.4, drill_depth=1.1)
part -= tapped_hole("5/16-18", at=[(1.5, 1.5, -0.5)], face="+Y", depth=0.5, drill_depth=1.6)
part -= bore(0.375, (2.4, 0, -0.5), "-Y", 0.5)
""", None),
    "countersunk": ("inch", """
part = block(3, 1.5, 1)
for x in (0.6, 2.4):
    part -= bore(0.266, (x, 0, -0.5), "-Y", 1.5)
    part -= Solid.make_cone(0.25, 0.0, 0.25, Plane(origin=(x, 0, -0.5), z_dir=(0, 1, 0)))
part = chamfer([e for e in part.edges().filter_by(Axis.X) if abs(e.center().Y) < 1e-6], 0.06)
part -= cut(RectangleRounded(1.2, 0.6, 0.125), (1.5, 0.75, 0), "+Z", 0.3)
""", None),
    # through one wall into a pocket that is cut from the top: a slot, a hole, a window
    "thin_walls": ("inch", """
part = block(4, 2.5, 1.25)
part -= cut(RectangleRounded(2.8, 1.5, 0.25), (2, 1.25, 0), "+Z", 0.7)
part -= cut(SlotOverall(0.6, 0.25), (4, 1.25, -0.4), "+X", 0.8)
part -= bore(0.25, (2, 0, -0.4), "-Y", 0.7)
part -= cut(RectangleRounded(0.9, 0.35, 0.1), (0, 1.25, -0.375), "-X", 0.8)
""", None),
    # several walls one behind the other
    "two_legs": ("inch", """
part = block(3, 2, 1.5)
part -= block(3, 1.2, 1, (0, 0.4, 0))
part -= bore(0.375, (0.7, 0, -0.5), "-Y", 2)
part -= cut(SlotOverall(0.8, 0.375), (1.9, 0, -0.5), "-Y", 2)
""", None),
    # from the top into a bore that is cut later, from the front, and from the right into the same bore
    "into_bore": ("inch", """
part = block(3, 2, 2)
part -= bore(1.0, (1.5, 0, -1.1), "-Y", 2)
part -= cut(SlotOverall(0.7, 0.25), (1.5, 1, 0), "+Z", 1)
part -= cut(SlotOverall(0.7, 0.25), (3, 1, -1.1), "+X", 1.2)
part -= bore(0.25, (3, 0.35, -1.1), "+X", 1.2)
""", None),
    # a pocket in the front, and slots into it from the right and from the top
    "side_rooms": ("inch", """
part = block(3, 2, 2)
part -= cut(RectangleRounded(1.8, 1.2, 0.2), (1.5, 0, -1), "-Y", 1.0)
part -= cut(SlotOverall(0.6, 0.25), (3, 0.5, -1), "+X", 0.8)
part -= cut(RectangleRounded(0.8, 0.4, 0.1), (1.5, 0.5, 0), "+Z", 0.6)
""", None),
    # a slot into a bore, half of it into a pocket that is there already: the wall is thinner there
    "bore_and_pocket": ("inch", """
part = block(3, 3, 2)
part -= bore(1.25, (1.5, 1.5, 0), "+Z", 2)
part -= cut(SlotOverall(0.9, 0.3), (1.5, 0, -1), "-Y", 1.5)
part -= cut(RectangleRounded(1.6, 0.5, 0.1), (3, 1.5, -1), "+X", 1.5)
part -= bore(0.3125, (0, 1.5, -1), "-X", 1.5)
""", None),
    # a slot from the right, partly into a room, partly beside it
    "beside_room": ("inch", """
part = block(3, 2, 2)
part -= cut(SlotOverall(1.6, 0.5), (1.5, 1, 0), "+Z", 1.5)
part -= cut(RectangleRounded(2.0, 0.7, 0.2), (1.5, 0, -1.2), "-Y", 1.25)
part -= cut(SlotOverall(0.7, 0.25), (3, 1, -1.2), "+X", 1.0)
""", None),
    # slots from two sides into a pocket with a bore in it
    "pocket_and_bore": ("mm", """
part = block(76, 76, 51)
part -= cut(RectangleRounded(36, 43, 5), (38, 38, 0), "+Z", 35)
part -= bore(34, (38, 38, 0), "+Z", 51)
part -= cut(SlotOverall(24, 12), (53, 76, -26), "+Y", 38)
part -= cut(SlotOverall(40, 12), (76, 43, -21), "+X", 38)
""", None),
    # windows into a room with sloped walls: the cutter from the top leaves its radius in the corners behind them
    "sloped_room": ("inch", """
part = block(4, 3, 1.5)
part -= Pos(2, 1.5, 0.1) * extrude(Rectangle(2.4, 1.4), -1.1, taper=12)
part -= cut(SlotOverall(0.8, 0.375), (2, 0, -0.6), "-Y", 1.2)
part -= cut(RectangleRounded(0.8, 0.7, 0.125), (4, 1.5, -0.6), "+X", 1.2)
""", None),
    # a letter on two sides that have no other work; a bore that ends in a chamfer underneath, with a seat whose radius times 0.55 is the bore's own
    "lettered": ("inch", """
part = block(3, 2, 1)
part -= bore(0.6875, (1, 1, 0), "+Z", 1)
part = chamfer(part.faces().sort_by(Axis.Z)[0].inner_wires()[0].edges(), 0.05)
part -= bore(1.25, (1, 1, 0), "+Z", 0.0625)
engrave("A", at=(1.5, 0, -0.5), height=0.25, face="-Y")
engrave("B", at=(3, 1, -0.5), height=0.25, face="+X")
""", (0.1, 0.05, 0.2)),
    # a screw's hole ends in a split that is cut from another side; under the split is the thread's narrower hole
    "split_ears": ("inch", """
part = block(2.5, 1.5, 1.5)
part -= Solid.make_cylinder(0.5, 1.5, Plane(origin=(1.5, 0, -0.75), z_dir=(0, 1, 0)))
part -= block(1.5, 1.5, 0.1875, (0, 0, -0.65625))
part -= bore(0.266, (0.4, 0.75, 0), "+Z", 0.75)
part -= tapped_hole("1/4-20", at=[(0.4, 0.75, -1.5)], face="-Z", depth=0.6, drill_depth=0.7, tip=False)
""", (0.1, 0.05, 0.2)),
    # holes through a foot beside a high wall: from underneath a short drill makes them
    "foot_holes": ("inch", """
part = block(3.5, 2, 2)
part -= block(3.5, 1.6, 1.6)
for x in (0.5, 3):
    part -= Pos(x, 0.8) * Cylinder(0.0675, 10)
""", (0.1, 0.05, 0.2)),
    # a plate over a round hub: turned over, it hangs over the jaws all round, and the hub is all that they have
    "hub_plate": ("inch", """
part = Pos(1.5, 1.5) * extrude(RectangleRounded(3, 3, 0.4), -0.75)
part -= Pos(1.5, 1.5) * (extrude(RectangleRounded(3.2, 3.2, 0.4), -0.45) - extrude(Circle(0.8), -0.45))
""", (0.1, 0.05, 0.3)),
    # a slot hardly wider than a 1/2 end mill, right through the length of it, and a thread into a slot that comes later
    "narrow_slot": ("inch", """
part = block(3, 1.5, 1.5)
part -= block(3, 0.53, 0.75, (0, 0.485, 0))
part -= block(3, 0.5, 0.4, (0, 0, -0.8))
part -= tapped_hole("1/4-20", at=(1.5, 0.24))
""", (0.1, 0.05, 0.2)),
}


def main(folder: str, names: list[str]) -> int:
    bad = 0
    for name, (unit, script, more) in PARTS.items():
        if names and name not in names:
            continue
        mill.reset()
        ns = {"__name__": "part"}
        try:
            exec(HEAD % unit + script + '\nsetup("top", origin="corner")\n', ns)
            part = {**mill.collect(ns), "edges": []}
        except Exception as e:  # noqa: BLE001 - one part that fails is said, the others are made
            print(name, "FAILED", type(e).__name__, e)
            bad += 1
            continue
        k = 1 / 25.4 if unit == "mm" else 1
        size = [(b - a) * k for a, b in zip(part["bounds"]["min"], part["bounds"]["max"])]
        options = {"name": name.upper()[:8]}
        if more:
            s, t, u = more
            options["block"] = {"min": [-s, -s, -size[2] - u], "max": [size[0] + s, size[1] + s, t]}
        out = Path(folder) / name
        out.mkdir(parents=True, exist_ok=True)
        (out / "job.json").write_text(json.dumps([{"name": name, "part": part, "options": options}]), encoding="utf-8")
        (out / "name").write_text(name, encoding="utf-8")
    return bad


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2:]))
