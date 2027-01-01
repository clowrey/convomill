"""Parts that take more than one holding and came back with something uncut on it, each small and with one difficult place: name -> script. python3 part_whole_round.py FOLDER writes FOLDER/part_whole_round.json"""
import json
import math
import sys
from pathlib import Path

HEAD = """from build123d import *
from mill import *
import math
units("inch")
TOP, LOW = (Align.CENTER, Align.CENTER, Align.MAX), (Align.CENTER, Align.CENTER, Align.MIN)
"""
PARTS = {
    # thin and round, with work on both sides: jaws deeper than the first side has cut round it leave a web of the block all round
    "ring_both_sides": """
part = Cylinder(0.5, 0.25, align=TOP) - Cylinder(0.3, 0.25, align=TOP) - Pos(0, 0, 0) * Cylinder(0.34, 0.04, align=TOP)
for i in range(3): part -= Pos(0.41 * math.cos(2.0944 * i), 0.41 * math.sin(2.0944 * i), -0.25) * Cylinder(0.04, 0.12, align=(Align.CENTER, Align.CENTER, Align.MIN))
""",
    # its outline is a free curve that came as many short lines: how tight its hollows are is nowhere written
    "lobed_disc": """
n = 9
pts = [((0.6 + 0.06 * math.cos(n * t)) * math.cos(t), (0.6 + 0.06 * math.cos(n * t)) * math.sin(t)) for t in [2 * math.pi * i / (40 * n) for i in range(40 * n)]]
part = extrude(make_face(Polyline(*pts, close=True)), -0.18) - Cylinder(0.25, 0.18, align=TOP)
""",
    # a shaft that lies, with a flange and a keyway on top: it looks up for less than half
    "shaft_with_keyway": """
part = Rot(0, 90, 0) * Cylinder(0.4, 2.2) + Pos(-1, 0, 0) * Rot(0, 90, 0) * Cylinder(0.5, 0.2) - Pos(0.25, 0, 0.4) * extrude(SlotOverall(1.2, 0.25), -0.16)
""",
    # an arm with a large hollow rounding under it, far lower than the way round the part from there
    "arm_over_hollow": """
part = Cylinder(0.5, 1.5, align=TOP) + Pos(0.55, 0, 0) * Box(1.1, 0.6, 0.9, align=TOP)
part -= Pos(1.2, 0, -0.95) * Rot(90, 0, 0) * Cylinder(0.5, 2)
part -= Cylinder(0.2, 1.5, align=TOP)
""",
    # a wide bore that opens wide at both of its mouths
    "flared_bore": """
part = Box(2.4, 2.4, 0.9, align=TOP) - Cylinder(0.75, 0.9, align=TOP)
part = chamfer(part.edges().filter_by(GeomType.CIRCLE), 0.3)
""",
    # a round boss close to a thin rib: a cutter for the way between them is needed
    "boss_beside_rib": """
part = Box(2.5, 2, 0.6, align=TOP) - Pos(0, 0, 0) * Box(2.5, 2, 0.4, align=TOP) + Pos(0, 0.3, -0.1) * Box(1.8, 0.08, 0.3, align=TOP) + Pos(0.13, -0.24, -0.1) * Cylinder(0.27, 0.3, align=TOP)
""",
    # a thin plate with sharp inside corners at its outline: what the cutter leaves there is no metal that was forgotten
    "thin_with_corners": """
part = Box(3, 2, 0.2, align=TOP) - Pos(1.2, 0.8, 0) * Box(0.6, 0.6, 0.2, align=TOP) - Pos(-1.2, -0.8, 0) * Box(0.6, 0.6, 0.2, align=TOP) - Pos(0, 0, -0.2) * Box(0.6, 0.5, 0.08, align=(Align.CENTER, Align.CENTER, Align.MIN))
""",
    # two round flanges with a hub between them: round all over, and the hub is for the sides, half for each
    "spool": """
part = Cylinder(0.6, 0.15, align=LOW) + Cylinder(0.35, 0.8, align=LOW) + Pos(0, 0, 0.7) * Cylinder(0.56, 0.1, align=LOW) - Cylinder(0.2, 0.8, align=LOW)
""",
    # a ball on a stalk in the middle of a disc: it is widest between its two ends, and its lower half is for the sides
    "knob": """
part = Cylinder(0.45, 0.18, align=LOW) + Cylinder(0.1, 0.5, align=LOW) + Pos(0, 0, 0.5) * Sphere(0.16) - Cylinder(0.3, 0.08, align=LOW)
""",
    # a step underneath whose foot is rounded with less than any ball has: five thousandths
    "tiny_foot": """
part = Cylinder(0.15, 0.6, align=TOP) + Pos(0, 0, -0.6) * Cylinder(0.11, 0.1, align=TOP)
part = fillet(part.edges().filter_by(GeomType.CIRCLE).filter_by(lambda e: abs(e.radius - 0.11) < 1e-6 and abs(e.center().Z + 0.6) < 1e-6), 0.005) - Cylinder(0.08, 0.5, align=TOP)
""",
    # one end slopes all the way down, beside what the jaws hold: out of a block of its own height nobody gets to the foot of that
    "sloping_foot": """
part = Box(1, 0.8, 0.6, align=LOW) + Pos(0.6, 0, 0) * Cone(0.37, 0.2, 0.6, align=LOW) - Pos(0, 0, 0) * Box(0.5, 0.4, 0.1, align=LOW)
""",
    # a room with no way in, as in a part that is two in one
    "closed_room": """
part = Box(1.5, 1, 0.8, align=TOP) - Pos(0, 0, -0.2) * Box(1.1, 0.6, 0.4, align=TOP) - Pos(0, 0, 0) * Box(0.5, 1, 0.1, align=TOP)
""",
}


def main(folder: str) -> None:
    root = Path(__file__).resolve().parents[3]
    sys.path[:0] = [str(root / "server"), str(root / "planner" / "python")]
    import mill
    out = {}
    for name, script in PARTS.items():
        mill.reset()
        ns = {"__name__": "part"}
        exec(HEAD + script + '\nsetup("top", origin="corner")\n', ns)
        part = {**mill.collect(ns), "edges": []}
        for key in ("verts",):
            part[key] = [round(v, 6) for v in part[key]]
        out[name] = part
    (Path(folder) / "part_whole_round.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1])
