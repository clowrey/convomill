from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(4, 3, 2, align=TOP)
deep = extrude(Rectangle(2, 1.4), -1.6)
part -= Pos(0, 0.4, 0) * fillet(deep.edges().filter_by(Axis.Z), 0.25)      # 1.6 deep, inside corners of a quarter inch
part -= Pos(-1.6, -1, 0) * Cylinder(0.1005, 2, align=TOP)                  # a drilled hole right through, 2 deep
part -= Pos(1.2, -0.95, 0) * Cylinder(0.375, 1.3, align=TOP)               # a round one with a flat floor, 1.3 deep
part -= Pos(0, 1.5, 0) * Box(4, 0.4, 0.5, align=TOP)                       # a step along the back
vise(jaws="Y", grip=0.3)
setup(name="top", origin="center")
