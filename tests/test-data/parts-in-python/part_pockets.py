from build123d import *
from mill import *
units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(8, 5, 1, align=(Align.MIN, Align.MIN, Align.MAX))
def pocket(x, y, w, h, r, d):
    return Pos(x, y, 0) * extrude(RectangleRounded(w, h, r), -d)
part -= pocket(1.5, 1.5, 2, 2, 0.25, 0.4)                       # plain
part -= pocket(1.5, 1.5, 1, 1, 0.2, 0.7)                        # a deeper one in it
part -= pocket(4.5, 1.5, 2.6, 2, 0.3, 0.5)                      # with an island
part += Pos(4.5, 1.5, -0.5) * Cylinder(0.35, 0.5, align=(Align.CENTER, Align.CENTER, Align.MIN))
part -= Pos(2, 4, 0) * extrude(SlotOverall(2.5, 0.4), -0.3)     # slot
part -= Pos(4.5, 4, 0) * Rot(0, 0, 30) * extrude(SlotOverall(1.6, 0.4), -0.3)
part -= Pos(6.9, 1.5, 0) * extrude(Rectangle(1, 2) , -1)        # window, sharp corners
part -= Pos(8, 4.2, 0) * Box(1.6, 0.8, 0.35, align=TOP)          # open side
part -= tapped_hole("1/4-20", at=[(3.6, 0.8, -0.5)], depth=0.2)
part -= Pos(1.5, 1.5, 0) * Cylinder(0.133, 1, align=TOP)
setup("top")
vise(jaws="Y", grip=0.25)
