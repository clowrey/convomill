from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(4, 2, 1, align=(Align.MIN, Align.MIN, Align.MAX))
for x, y in [(0.6, 0.6), (3.4, 1.4)]:                                        # 5/16 screws, right through
    part -= Pos(x, y, 0) * Cylinder(0.53125 / 2, 0.3125, align=TOP)
    part -= Pos(x, y, 0) * Cylinder(0.332 / 2, 1, align=TOP)
for x, y in [(0.6, 1.4), (3.4, 0.6)]:                                        # M8, blind
    part -= Pos(x, y, 0) * Cylinder(15 / 25.4 / 2, 8 / 25.4, align=TOP)
    part -= Pos(x, y, 0) * (Cylinder(9 / 25.4 / 2, 0.8, align=TOP) + Pos(0, 0, -0.8) * Cone(0, 9 / 25.4 / 2, 0.1065, align=TOP))
part -= Pos(2, 0.6, 0) * Cylinder(0.4375 / 2, 0.25, align=TOP)               # a 1/4 one: an end mill has its size
part -= Pos(2, 0.6, 0) * Cylinder(0.266 / 2, 1, align=TOP)
