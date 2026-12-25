from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(5, 3.5, 0.9, align=(Align.MIN, Align.MIN, Align.MAX))
part = fillet(part.edges().filter_by(Axis.Z), 0.375)
part -= Pos(1.4, 1.2, 0) * extrude(RectangleRounded(1.6, 1.2, 0.2), -0.35)     # a pocket
part -= Pos(3.8, 1.1, 0) * Cylinder(0.45, 0.9, align=TOP)                      # a bore too wide for a countersink
part -= Pos(3.8, 2.7, 0) * Cylinder(0.133, 0.9, align=TOP)                     # a hole
part -= Pos(2.6, 2.6, 0) * Box(0.8, 0.48, 0.25, align=TOP)                     # sharp corners
part -= Pos(0, 3.5, 0) * Box(3, 1.2, 0.3, align=TOP)                           # a step at the back
part = chamfer(part.faces().sort_by(Axis.Z)[-1].edges(), 0.04)
part = chamfer(part.faces().sort_by(Axis.Z)[0].edges(), 0.03)
setup("top")
vise(jaws="Y", grip=0.3)
setup("bottom", face="-Z", origin="corner")
vise(jaws="Y", grip=0.3)
