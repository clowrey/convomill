# Pillow block, the lower half: a half bore, slots in its feet, a grease port that meets the bore.
# block: 0.125 0.05 0.3 aluminum
# sides
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Block
length = 5.5            # Length
width = 2               # Width
high = 1.25             # Height, up to the split
body = 3                # Middle, length
foot = 0.5              # Feet, thickness

# Bore
bore = 1.25             # Diameter

# Cap screws, 5/16-18
cap_x = 2               # Apart along
cap_y = 1.1             # Apart across

# Feet
slot = 0.4062           # Slots, width
slot_long = 0.75        # Slots, length

# Grease port, 1/8 NPT
way = 0.1875            # Drilled way, diameter
port_up = 0.3           # Height over the bottom

part = Pos(0, 0, 0) * Box(length, width, high, align=TOP)
for s in (-1, 1):
    foot_long = (length - body) / 2
    part -= Pos(s * (length - foot_long) / 2, 0, 0) * Box(foot_long, width, high - foot, align=TOP)
    part -= Pos(s * (length - foot_long) / 2, 0, 0) * extrude(SlotOverall(slot_long, slot), -high)
part -= Rot(90, 0, 0) * Cylinder(bore / 2, width)

part -= tapped_hole("5/16-18", at=[(x * cap_x / 2, y * cap_y / 2) for x in (-1, 1) for y in (-1, 1)], depth=0.625, method="machine_tap")

# the grease goes in from the front and up into the middle of the bore
port_z = port_up - high
part -= tapped_hole("1/8-27 NPT", at=[(0, -width / 2, port_z)], depth=0.4, drill_depth=0.55, face="-Y", method="machine_tap")
part -= Pos(0, -width / 2, port_z) * Rot(-90, 0, 0) * Cylinder(way / 2, width / 2 + way / 2, align=(Align.CENTER, Align.CENTER, Align.MIN))
part -= Pos(0, way / 2, port_z) * Rot(-90, 0, 0) * Cone(way / 2, 0, 0.3 * way, align=(Align.CENTER, Align.CENTER, Align.MIN))
part -= Pos(0, 0, -bore / 2 + 0.1) * Cylinder(way / 2, high - bore / 2 - port_up + 0.1, align=TOP)

break_edges(0.015)
setup("top", origin="center")
vise(jaws="Y", grip=0.25)
