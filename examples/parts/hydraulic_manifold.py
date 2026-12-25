# Hydraulic manifold: a valve cavity on top, crossing bores, and a threaded port in each of its four sides.
# block: 0.125 0.05 0.2 aluminum
# sides
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Block
length = 4              # Length
width = 2.5             # Width
height = 2              # Height

# Valve cavity on top
seat = 1.25             # Seat for its seal, diameter
seat_deep = 0.0625      # Seat, depth
nose = 0.625            # Nose bore, diameter

# Bores
bore = 0.375            # Diameter
upper = 0.95            # Upper pair, below the top
lower = 1.4             # Lower pair, below the top
ports_apart = 2         # Front and back port, apart

# Mounting holes
screw = 0.344           # Hole
screw_in = 0.4          # From the edges

mid_x, mid_y = length / 2, width / 2
nose_deep = lower + bore / 2 + 0.1625                # the nose bore ends a little under the lower pair
front_x, back_x = mid_x - ports_apart / 2, mid_x + ports_apart / 2


def port(at, face, long):
    """a 9/16-18 port with its bore going on behind it"""
    way = {"-X": (1, 0, 0), "+X": (-1, 0, 0), "-Y": (0, 1, 0), "+Y": (0, -1, 0)}[face]
    return tapped_hole("9/16-18", at=[at], depth=0.5, drill_depth=0.62, face=face, tip=False) + Solid.make_cylinder(bore / 2, long, Plane(origin=at, z_dir=way))


part = Box(length, width, height, align=(Align.MIN, Align.MIN, Align.MAX))

# the cavity: a seat, a 3/4-16 thread for the valve and the bore for its nose
part -= Pos(mid_x, mid_y, 0) * Cylinder(seat / 2, seat_deep, align=TOP)
part -= tapped_hole("3/4-16", at=[(mid_x, mid_y, -seat_deep)], depth=0.5, drill_depth=0.65, tip=False)
part -= Pos(mid_x, mid_y, 0) * Cylinder(nose / 2, nose_deep, align=TOP)

# pressure from the left and the front meet low down, tank from the right and the back higher up
part -= port((0, mid_y, -lower), "-X", mid_x)
part -= port((front_x, 0, -lower), "-Y", mid_y)
part -= port((length, mid_y, -upper), "+X", mid_x)
part -= port((back_x, width, -upper), "+Y", mid_y)

for x in (screw_in, length - screw_in):
    for y in (screw_in, width - screw_in):
        part -= Pos(x, y, 0) * Cylinder(screw / 2, height, align=TOP)

engrave("P", at=(0, mid_y + 0.6, -lower), height=0.2, face="-X", angle=-90)
engrave("A", at=(front_x + 0.6, 0, -lower), height=0.2, face="-Y")
engrave("T", at=(length, mid_y + 0.6, -upper), height=0.2, face="+X", angle=90)
engrave("B", at=(back_x - 0.6, width, -upper), height=0.2, face="+Y")

break_edges(0.02)
setup("top", origin="corner")
setup("left", "-X", origin="corner")
setup("right", "+X", origin="corner")
setup("front", "-Y", origin="corner")
setup("back", "+Y", origin="corner")
