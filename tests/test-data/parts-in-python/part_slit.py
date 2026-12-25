from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Cylinder(0.75, 0.5, align=TOP) - Cylinder(0.375, 0.5, align=TOP)            # a collar for a shaft of 3/4
part -= Pos(0, 0.5, 0) * Box(0.13, 1, 0.5, align=TOP)                              # its slit: only a thin cutter goes in, and it opens the bore
setup(name="top", origin="center")
