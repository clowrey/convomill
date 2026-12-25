from build123d import *
from mill import *
units("inch")
serial = 17           # Serial number
part = Box(5, 3, 0.75, align=(Align.MIN, Align.MIN, Align.MAX))
part -= Pos(3.4, 1.5, 0) * extrude(RectangleRounded(2.4, 1.6, 0.25), -0.2)
part -= Pos(0.4, 0.4, 0) * Cylinder(0.125, 0.75, align=(Align.CENTER, Align.CENTER, Align.MAX))
engrave("PN 1042-B", at=(1.1, 2.6), height=0.125)
engrave(f"S/N {serial:04d}", at=(1.1, 2.3), height=0.06)                           # as small as it gets
engrave("⌀0.250 × 45° (2)", at=(0.6, 0.4), height=0.1, align="left")
engrave("Rev: a+b & 10%", at=(3.4, 1.7), height=0.15, depth=0.012, z=-0.2, angle=15)  # on a pocket's floor, in more than one pass
engrave_lines([[(i / 16, 0), (i / 16, 0.12 if i % 4 else 0.2)] for i in range(17)], at=(0.6, 1.2))
engrave_lines([[(0, 0), (0, 0.6)], [(-0.05, 0.5), (0, 0.6), (0.05, 0.5)], [(0, 0.3, 0.2, 0, 360)]], at=(0.35, 1.2), depth=0.008)
engrave("THIS SIDE DOWN", at=(2.5, 1.5), height=0.2, face="-Z")
setup("top")
setup("bottom", face="-Z", origin="corner")
