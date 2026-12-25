from build123d import *
from mill import *
units("mm")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(90, 60, 20, align=(Align.MIN, Align.MIN, Align.MAX))
part -= Pos(45, 30, 0) * Box(90, 60, 0.3, align=TOP)                                        # the top is not at zero, and no round number in inches
part -= Pos(45, 30, 0) * (Box(100, 70, 3.4, align=TOP) - Box(85.6, 55.6, 3.4, align=TOP))  # a step all round, narrower than any cutter
part -= Pos(24, 30, 0) * (Cylinder(13.5, 4.5, align=TOP) - Cylinder(7.15, 4.5, align=TOP))   # a groove just as wide as a 1/4 end mill
part -= Pos(60, 42, 0) * extrude(SlotCenterToCenter(20, 9.525), -8)                         # a slot just as wide as a 3/8 one
part -= Pos(60, 15, 0) * Cylinder(2.5, 20, align=TOP)                                       # a hole hardly wider than a 3/16 one
part -= Pos(75, 15, 0) * Cylinder(3.3, 20, align=TOP)
part -= Pos(75, 15, -0.3) * Cone(3.3, 6, 2.7, align=TOP)                                    # countersunk
