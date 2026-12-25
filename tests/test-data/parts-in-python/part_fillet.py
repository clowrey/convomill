from build123d import *
from mill import *
part = Box(100, 60, 16, align=(Align.MIN, Align.MIN, Align.MAX))
def pocket(outline, deep, r):
    hole = extrude(outline, -deep)
    return fillet(hole.faces().sort_by(Axis.Z)[0].edges(), r)
part -= Pos(28, 36, 0) * pocket(RectangleRounded(44, 36, 7), 9, 1.5)         # as a 0.06 in corner radius leaves it
part -= Pos(76, 36, 0) * pocket(RectangleRounded(36, 36, 8), 7, 2.4)         # no end mill has that corner
part -= Pos(50, 9, 0) * pocket(SlotOverall(80, 10), 5, 0.75)
