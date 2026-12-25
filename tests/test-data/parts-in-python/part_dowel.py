from build123d import *
from mill import *
units("inch")
part = Box(1.1, 0.6, 0.6, align=(Align.MIN, Align.MIN, Align.MAX))              # small: the check looks at it closely
part -= reamed_hole(0.2495, at=[(0.8, 0.3)], depth=0.35)
part -= Pos(0.3, 0.3, 0) * Cylinder(0.2505 / 2, 0.45, align=(Align.CENTER, Align.CENTER, Align.MAX))
