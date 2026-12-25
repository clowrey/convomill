from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(5, 2, 1, align=(Align.MIN, Align.MIN, Align.MAX))
pads = Pos(1.2, 1, 0) * Cylinder(0.6, 0.35, align=TOP) + Pos(3.6, 0.9, 0) * extrude(RectangleRounded(1.4, 1.1, 0.05), -0.35)
part -= Pos(2.5, 1, 0) * Box(5, 2, 0.35, align=TOP) - pads                                  # raised pads, 0.35 from the edge at the nearest
part -= Pos(5, 1, 0) * extrude(SlotOverall(1.5, 0.5), -1)                                   # open at the side, just as wide as a 1/2 end mill
part -= Pos(2.4, 1, 0) * Cylinder(0.103, 1, align=TOP)
