from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = extrude(RegularPolygon(1.2, 5), -0.6)          # five sides, sharp corners: nothing for an ordinary vise
part -= Pos(0, 0, 0) * Cylinder(0.5, 0.3, align=TOP)
part -= Pos(0, 0.72, 0) * Cylinder(0.1285, 1, align=TOP)
part -= Pos(0, 0, -0.6) * Cylinder(0.7, 0.1, align=(Align.CENTER, Align.CENTER, Align.MIN))          # and work underneath
setup("top", origin="center")
