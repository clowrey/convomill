from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Pos(0, 0, -0.25) * Cylinder(2, 0.5, align=TOP) + Cylinder(1.1, 0.75, align=TOP)     # a flange with a hub
for q in PolarLocations(1.6, 4):
    part -= q * Cylinder(0.133, 1, align=TOP)
setup("top")
vise(jaws="Y", grip=0.2)
setup("bottom", face="-Z", origin="center")
vise(jaws="Y", grip=0.2)
