from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(4, 2, 0.75, align=(Align.MIN, Align.MIN, Align.MAX))
part -= reamed_hole(0.25, at=[(0.4, 0.4), (3.6, 1.6)])                       # said to be reamed, though there is a drill of its size
part -= reamed_hole(0.2495, at=[(0.4, 1.6)], depth=0.4)                      # a dowel pressed in
part -= Pos(3.6, 0.4, 0) * Cylinder(0.2505 / 2, 0.75, align=TOP)             # its size says so
part -= Pos(1.2, 0.4, 0) * Cylinder(6.012 / 25.4 / 2, 0.75, align=TOP)       # 6 H7
part -= Pos(1.2, 1.6, 0) * Cylinder(0.3755 / 2, 0.45, align=TOP)             # over a floor, with a hole to push the pin out
part -= Pos(1.2, 1.6, 0) * Cylinder(0.1, 0.75, align=TOP)
part -= Pos(2, 0.4, 0) * Cylinder(0.125, 0.75, align=TOP)                    # plain
part -= Pos(2, 1.6, 0) * Cylinder(0.094, 0.75, align=TOP)                    # 3/16 written short
