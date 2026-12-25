from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(6, 3, 0.5, align=TOP)
part -= Pos(2.25, 0, 0) * Box(1.5, 3, 0.3, align=TOP)                                      # a step along its right side
part -= [Pos(1.63, y, 0) * Cylinder(0.03125, 0.5, align=TOP) for y in (-1, 1)]             # small holes close to the step
part -= Pos(-2, 0, 0) * extrude(RectangleRounded(1, 1, 0.15), -0.25)
part -= Pos(-0.7, 0.7, 0) * Cylinder(0.3, 0.5, align=TOP)
part -= [Pos(x, -0.7, 0) * Cylinder(0.0635, 0.5, align=TOP) for x in (-1, -0.7, -0.4)]
part -= [Pos(x, 0, 0) * Box(0.3, 1.6, 0.15, align=TOP) for x in (0.6, 0.93)]               # two grooves with a thin wall between them
part -= Pos(-2, -1.1, 0) * Box(1.2, 0.39, 0.2, align=TOP)                                   # a window between the same walls as the pocket over it
part -= Pos(-2, -1.1, 0) * Box(0.6, 0.39, 0.5, align=TOP)
break_edges(0.015)
setup(name="top", origin="center")
