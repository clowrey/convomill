from build123d import *
from mill import *
units("inch")
part = extrude(Pos(1.5, 1.5) * Circle(1.5), -0.25)
part -= Pos(2.45, 1.5) * extrude(Circle(0.6), -0.25)                          # a bay: narrower at the edge than further in
part -= Pos(0.2, 1.5) * extrude(SlotOverall(1.2, 0.4), -0.125)               # the round side is lower here
part -= Pos(1.5, 0.6) * extrude(Circle(0.266 / 2), -0.25)                    # a 1/4 flat head screw in a thin plate
part -= Pos(1.5, 0.6) * Cone(0, 0.531 / 2, 0.531 / 2 / 0.86929, align=(Align.CENTER, Align.CENTER, Align.MAX))
setup("top", origin="corner")
