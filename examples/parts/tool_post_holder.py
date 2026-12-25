# Tool holder for a lathe's quick change post: four set screws, a dovetail behind.
# block: 0 0 0 steel
# sides
# gcode
from build123d import *
from mill import *

units("inch")

# Holder
length = 3              # Length
high = 1.5              # Height
deep = 1.75             # Front to back

# Tool slot in front
slot = 0.53             # Height
slot_deep = 0.75        # Depth
floor = 0.45            # Under the tool

# Set screws, 5/16-18
screws = 4              # How many
spread = 2.25           # First to last
screw_in = 0.375        # From the front

# Dovetail behind, 60 degrees
tail = 1.1              # Width at its floor
tail_deep = 0.25        # Depth

# it lies on its back: the tool slot is up, and its top looks to the back of the vise
part = Box(length, high, deep, align=(Align.MIN, Align.MIN, Align.MAX))
part -= Pos(0, floor, 0) * Box(length, slot, slot_deep, align=(Align.MIN, Align.MIN, Align.MAX))

# the dovetail runs from top to bottom
half, lip = tail / 2, tail / 2 - tail_deep / 3 ** 0.5
mid, inner = length / 2, tail_deep - deep
shape = Polygon((mid - lip, -deep), (mid + lip, -deep), (mid + half, inner), (mid - half, inner), align=None)
part -= Pos(0, high, 0) * Rot(90, 0, 0) * extrude(shape, high)

# set screws through the roof of the slot
roof = high - floor - slot
at = [(mid - spread / 2 + n * spread / (screws - 1), high, -screw_in) for n in range(int(screws))]
part -= tapped_hole("5/16-18", at=at, depth=roof, drill_depth=roof + 0.2, face="+Y", tip=False, method="machine_tap")

# the screw that sets the height
part -= tapped_hole("1/4-20", at=[(mid, high, -(slot_deep + deep - tail_deep) / 2)], depth=0.5, face="+Y", method="machine_tap")

break_edges(0.015)
setup("top", origin="corner")
