# Work stop for the mill table: a tongue for its slot, and a 1/2 rod at two heights.
# block: 0 0.05 0.3 steel
# sides
from build123d import *
from mill import *

units("inch")
LOW = (Align.MIN, Align.CENTER, Align.MIN)

# Stop
length = 3.25           # Length
width = 1.5             # Width
high = 2.75             # Height
head = 1.25             # Head, length
foot = 0.75             # Foot, height with the tongue
inner = 0.3125          # Radius between them

# Tongue
tongue = 0.5615         # Width
tongue_high = 0.2       # Height

# Bolt
bolt = 0.5469           # Slot, width
travel = 0.5            # Slot, travel

# Rod
rod = 0.5               # Diameter
low_rod = 1.35          # Height of the lower hole
high_rod = 2.15         # Height of the upper hole

part = Box(length, width, high, align=LOW)
room = Pos(head, 0, foot) * Box(length - head, width, high - foot, align=LOW)
part -= fillet(room.edges().filter_by(Axis.Y).sort_by(lambda e: e.center().X + e.center().Z)[0], inner)
for s in (-1, 1):
    part -= Pos(0, s * (width + tongue) / 4, 0) * Box(length, (width - tongue) / 2, tongue_high, align=LOW)
part -= Pos((head + length) / 2, 0, 0) * extrude(SlotOverall(bolt + travel, bolt), foot)

# the rod goes through the head at one of two heights
part -= reamed_hole(rod, at=[(0, 0, low_rod), (0, 0, high_rod)], depth=head, drill_depth=head + 0.05, face="-X", tip=False)

# a 1/4-20 thumb screw from behind holds it
deep = width / 2 - rod / 2
part -= tapped_hole("1/4-20", at=[(head / 2, width / 2, z) for z in (low_rod, high_rod)], depth=deep, drill_depth=deep + 0.1, face="+Y", tip=False, method="machine_tap")

break_edges(0.015)
setup("top", origin="corner")
