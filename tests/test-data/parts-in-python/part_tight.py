# a plate with sizes that are held: the fixture part_tight.json is mill.collect() of it (test_part_tight.mjs)
from build123d import *
from mill import *
units("inch")
part = Pos(0, 0, -0.375) * Box(4, 3, 0.75)
part -= Pos(-1.4, 0.9, -0.2) * extrude(RectangleRounded(0.9, 0.8, 0.15), 0.25)          # a pocket
part -= Pos(0.2, 0.95, -0.25) * extrude(SlotOverall(1.2, 0.4), 0.3)                     # a slot
part -= [Pos(x, y, -0.375) * Cylinder(0.125, 0.8) for x, y in ((-1.7, -1.2), (1.7, -1.2), (1.7, 1.2))]
part -= Pos(1.2, 0, -0.375) * Cylinder(0.1875, 0.8)                                     # for a dowel: there is a reamer
part -= Pos(1.2, 0.8, -0.375) * Cylinder(0.375, 0.8)                                    # for a bearing: it is bored
part -= Pos(-0.8, -0.6, -0.3) * extrude(RectangleRounded(1.6, 1.2, 0.2) - Circle(0.3), 0.35)          # a round boss in a pocket
tolerance(0.005)
hold_size("hole", 0.375, "H7")
hold_size("hole", 0.75, "H7")
hold_size("pocket", 0.9, tol(0.001))
hold_size("slot", 0.4, tol(0, 0.001))
hold_size("boss", 0.6, "h6")
hold_size("outside", 4, tol(0.001))
vise(jaws="Y", grip=0.25)
