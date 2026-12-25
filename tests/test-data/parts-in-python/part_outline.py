from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(5, 3, 0.75, align=(Align.MIN, Align.MIN, Align.MAX))
part = fillet(part.edges().filter_by(Axis.Z), 0.3)
part -= Pos(2, 3, 0) * extrude(RectangleRounded(1.2, 2.2, 0.25), -0.75)       # a notch in the back edge
part += Pos(5, 1.2, 0) * Cylinder(0.7, 0.75, align=TOP)                      # a round lobe on the right
part -= Pos(5, 1.2, 0) * Cylinder(0.375, 0.75, align=TOP)
part -= Pos(1, 1, 0) * Cylinder(0.133, 0.75, align=TOP)
setup("top")
