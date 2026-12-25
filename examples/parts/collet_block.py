# Square collet block: a bore right through with a seat at its mouth, a set screw, and a number at each of its four sides.
# block: 0.125 0.05 0.2 steel
# sides
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Block
size = 2                # Width of the square
long = 2.75             # Length
corner = 0.09           # Long corners, chamfer

# Bore
bore = 1.25             # Diameter
mouth = 1.4375          # Seat at the mouth, diameter
mouth_deep = 0.375      # Seat, depth
lead = 0.04             # Chamfer at the mouth

# Set screw
screw_down = 1.75       # From the top

# Numbers
high = 0.15             # Height

part = Pos(size / 2, size / 2, 0) * Box(size, size, long, align=TOP)
part = chamfer(part.edges().filter_by(Axis.Z), corner)
part -= Pos(size / 2, size / 2, 0) * Cylinder(bore / 2, long, align=TOP)
part -= Pos(size / 2, size / 2, 0) * Cylinder(mouth / 2, mouth_deep, align=TOP)
rims = part.edges().filter_by(GeomType.CIRCLE).group_by(Axis.Z)
part = chamfer([rims[0][0], rims[-1][0]], lead)

# a 1/4-20 set screw keeps the collet from turning
part -= tapped_hole("1/4-20", at=[(size / 2, 0, -screw_down)], depth=(size - bore) / 2, drill_depth=(size - bore) / 2 + 0.1, face="-Y", tip=False)

# each side has its number at the top, to be read from that side
near = (size - mouth - 2 * lead) / 4 + 0.01
for n, (x, y, turn) in enumerate([(size / 2, near, 0), (size - near, size / 2, 90), (size / 2, size - near, 180), (near, size / 2, 270)]):
    engrave(str(n + 1), at=(x, y), height=high, depth=0.01, angle=turn)

setup("top", origin="corner")
