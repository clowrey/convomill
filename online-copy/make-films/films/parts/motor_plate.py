"""The part of film 3: an own one, drawn for it. python motor_plate.py -> motor_plate.step (build123d)."""
from pathlib import Path

from build123d import *

L, W, T = 110, 80, 16
with BuildPart() as p:
    with BuildSketch():
        with BuildLine():
            Polyline((-L / 2, -W / 2), (L / 2, -W / 2), (L / 2, W / 2 - 22), (L / 2 - 30, W / 2), (-L / 2, W / 2), close=True)
        make_face()
        fillet([v for v in vertices()], 9)
    extrude(amount=T)
    top = p.faces().sort_by(Axis.Z)[-1]
    with BuildSketch(top):
        with Locations((-20, 0)):
            Circle(25)
    extrude(amount=-6, mode=Mode.SUBTRACT)
    with BuildSketch(top):
        with Locations((-20, 0)):
            Circle(15)
        with Locations((-20, 0)):
            with PolarLocations(20, 6):
                Circle(2.25)
        with Locations((-46, -31), (-46, 31), (46, -31)):
            Circle(3.3)
    extrude(amount=-T, mode=Mode.SUBTRACT)
    with BuildSketch(top):
        with Locations((30, -6)):
            RectangleRounded(34, 42, 7)
    extrude(amount=-9, mode=Mode.SUBTRACT)
    with BuildSketch(top):
        with Locations((30, -6)):
            SlotOverall(26, 9, rotation=90)
    extrude(amount=-T, mode=Mode.SUBTRACT)
print(p.part.is_valid, p.part.bounding_box(), len(p.part.solids()))
export_step(p.part, Path(__file__).with_suffix(".step"))
