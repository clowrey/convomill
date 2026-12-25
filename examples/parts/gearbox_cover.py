# Gearbox cover: a bearing seat in the middle and one beside it, ribs between hub and rim, an O-ring groove, a bolt circle and two dowel holes.
# block: 0.15 0.05 0.3 aluminum
# sides
# gcode
from math import cos, radians, sin

from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
UP = (Align.CENTER, Align.CENTER, Align.MIN)

# Cover
across = 6.5            # Diameter
thick = 0.875           # Thickness
floor = 0.25            # Floor under the pockets

# Bearing in the middle
bearing = 1.375         # Diameter
bearing_deep = 0.4      # Depth
shaft = 0.875           # Shaft hole, diameter
seal = 1.25             # Shaft seal on the outside, diameter

# Bearing beside it
second = 0.875          # Diameter
gears_apart = 1.5       # Shafts, apart

# Ribs
ribs = 4                # How many, besides the one with the bearing
rib = 0.25              # Thickness

# Rim
screws = 8              # Screws, how many
circle = 5.875          # Bolt circle, diameter
screw = 0.266           # Screws, holes

seal_deep, second_deep = 0.25, 0.3125               # how deep the seal and the second bearing sit
ring_wide, ring_deep = 0.1875, 0.105                # the groove, for an O-ring 1/8 thick
n = int(screws)
ring = circle - screw - ring_wide - 0.25            # the groove's middle, inside the screws
room = ring / 2 - ring_wide / 2 - 0.125             # the pockets go this far out
hub, boss = bearing / 2 + 0.25, second / 2 + 0.2

part = Cylinder(across / 2, thick, align=TOP)

# what stays between hub and rim: the ribs, and a wide one for the second bearing
stays = Circle(hub) + Pos(across / 4, 0) * Rectangle(across / 2, 2 * boss)
n_ribs = max(2, int(ribs))
stays += [Rotation(0, 0, 70 + 220 * i / (n_ribs - 1)) * Pos(across / 4, 0) * Rectangle(across / 2, rib) for i in range(n_ribs)]
pockets = Circle(room) - stays
pockets = fillet(pockets.vertices(), 0.1563)
part -= extrude(pockets, -(thick - floor))

# inside: the bearings and the groove
part -= Cylinder(bearing / 2, bearing_deep, align=TOP)
part -= Pos(gears_apart, 0, 0) * Cylinder(second / 2, second_deep, align=TOP)
part -= Cylinder((ring + ring_wide) / 2, ring_deep, align=TOP) - Cylinder((ring - ring_wide) / 2, ring_deep, align=TOP)

# right through: the shaft, with its seal on the outside, and the screws
part -= Cylinder(shaft / 2, thick, align=TOP)
part -= Pos(0, 0, -thick) * Cylinder(seal / 2, seal_deep, align=UP)
part -= PolarLocations(circle / 2, n) * Cylinder(screw / 2, thick, align=TOP)

# two 1/4 dowels between screws, across from each other, put the cover in its place
turn = 180 / n
part -= reamed_hole(0.2505, at=[(circle / 2 * cos(radians(a)), circle / 2 * sin(radians(a))) for a in (turn, turn + 360 / n * (n // 2))])

break_edges(0.015)
setup("top", origin="center")
