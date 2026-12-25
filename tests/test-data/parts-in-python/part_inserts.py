from build123d import *
from mill import *
units("inch")
def deep(w, h, d, r, x, y):
    return Pos(x, y, -d / 2) * extrude(RectangleRounded(w, h, r), d / 2, both=True)
part = Box(10, 7, 1.25, align=(Align.MIN, Align.MIN, Align.MAX))
part -= deep(6, 4, 0.6, 0.3, 3.6, 4.5) - deep(1.4, 1.1, 2, 0.3, 4.1, 4.7)                   # a wide pocket round an island: its middle is four places
part -= Pos(9, 3.5, 0) * Box(2.6, 8, 1.4)                                                    # open at three sides
part -= Pos(1.5, 1.25, 0) * Cylinder(1.1, 3)                                                 # a wide hole right through
part -= Pos(5, 1.2, 0) * Cylinder(0.25, 3)
