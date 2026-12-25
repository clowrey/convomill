# A housing for a 1-3/8 ball bearing, 5 x 4 x 3/4 aluminum, sealed by an O-ring under its cover.
# It is cut from a 5-1/4 x 4-1/4 x 1.1 block: everything from the top in one go, then turned over
# and the 0.3 that the vise held is faced off the back (setup "back").
# block: 0.125 0.05 0.3 aluminum
# sides
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Outside
length = 5              # Length
width = 4               # Width
height = 0.75           # Height
corner = 0.375          # Corner radius

# Middle
seat = 1.375            # Bearing, diameter
seat_deep = 0.35        # Bearing, depth
shaft = 1.125           # Shaft hole, diameter
ring = 1.8              # O-ring groove, diameter

# Side bores
bore = 0.75             # Diameter
bore_apart = 3.25       # Apart

# Cap screws
screw_in = 0.625        # From the edges
screw = 0.266           # Hole
head = 0.4375           # Head, diameter
head_deep = 0.25        # Head, depth

mid_x, mid_y = length / 2, width / 2

part = Box(length, width, height, align=(Align.MIN, Align.MIN, Align.MAX))
part = fillet(part.edges().filter_by(Axis.Z), corner)

# the bearing sits on a shoulder, the shaft goes through
part -= Pos(mid_x, mid_y, 0) * Cylinder(seat / 2, seat_deep, align=TOP)
part -= Pos(mid_x, mid_y, 0) * Cylinder(shaft / 2, height, align=TOP)

# O-ring groove for the cover, as round as a 1/4 ball
part -= Pos(mid_x, mid_y, 0) * Torus(ring / 2, 0.125)

# two 3/4 bores right through
for x in (mid_x - bore_apart / 2, mid_x + bore_apart / 2):
    part -= Pos(x, mid_y, 0) * Cylinder(bore / 2, height, align=TOP)

# four 1/4 cap screws hold it down: drilled through, heads sunk 1/4
for x, y in [(screw_in, screw_in), (length - screw_in, screw_in), (length - screw_in, width - screw_in), (screw_in, width - screw_in)]:
    part -= Pos(x, y, 0) * Cylinder(screw / 2, height, align=TOP)
    part -= Pos(x, y, 0) * Cylinder(head / 2, head_deep, align=TOP)

# two 5/16-18 threads for the cover: drilled 0.6, tapped 0.45
part -= tapped_hole("5/16-18", at=[(mid_x, screw_in), (mid_x, width - screw_in)], depth=0.45, drill_depth=0.6, method="machine_tap")

setup("top", "+Z", origin="corner")
vise(jaws="Y", grip=0.25)
setup("back", "-Z", origin="corner")
vise(jaws="Y", grip=0.5)
