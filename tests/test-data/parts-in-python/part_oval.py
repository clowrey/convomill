from build123d import *
from mill import *
from math import *
units("mm")
part = extrude(Ellipse(40, 25), -8)
part -= Pos(15, 0) * extrude(Circle(4), -8)
part -= Pos(-12, 0) * extrude(RectangleRounded(24, 16, 5), -4)
part = chamfer(part.faces().sort_by(Axis.Z)[-1].outer_wire().edges(), 0.8)
setup("top", "+Z", origin="center")
