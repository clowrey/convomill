from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(3, 2, 0.5, align=TOP) - Pos(0, 1, 0) * Box(1, 1, 0.5, align=TOP)          # sharp inside corners in its outline
part = chamfer(part.faces().sort_by(Axis.Z)[-1].edges(), 0.03)
setup(name="top", origin="center")
