# Mounting plate for a router's spindle: a big bore, four long slots to move it up and down, pockets that save weight, a name.
# block: 3 1 6 aluminum
# sides
from math import cos, radians, sin

from build123d import *
from mill import *

units("mm")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Plate
length = 200            # Length
width = 140             # Width
thick = 12              # Thickness
corner = 12             # Corner radius

# Spindle
bore = 80               # Bore, diameter
lip = 86                # Seat for its flange, diameter
lip_deep = 3            # Seat, depth
circle = 100            # Its screws' circle, diameter

# Slots to the carriage
slot = 8.5              # Width
slot_long = 38          # Length
slots_x = 176           # Apart, along
slots_y = 84            # Apart, across

# Pockets that save weight
pocket_deep = 7         # Depth

name = "SPINDLE 80"     # Name

part = extrude(RectangleRounded(length, width, corner), -thick)
part -= Cylinder(bore / 2, thick, align=TOP)
part -= Cylinder(lip / 2, lip_deep, align=TOP)

# six M6 threads for the spindle's flange
part -= tapped_hole("M6", at=[(circle / 2 * cos(radians(a)), circle / 2 * sin(radians(a))) for a in range(30, 390, 60)], method="machine_tap")

# four slots
slots = [Pos(x, y) * Rotation(0, 0, 90) * SlotOverall(slot_long, slot) for x in (-slots_x / 2, slots_x / 2) for y in (-slots_y / 2, slots_y / 2)]
part -= extrude(Sketch() + slots, -thick)

# a pocket on either side of the spindle, between its screws and the slots
round_it = circle / 2 + 11
out_x, tall = slots_x / 2 - slot / 2 - 6, min(width - 24, 1.7 * round_it)
for side in (-1, 1):
    area = Pos(side * out_x / 2, 0) * Rectangle(out_x, tall) - Circle(round_it)
    area = fillet(area.vertices(), 5)
    part -= extrude(area, -pocket_deep)

engrave(name, at=(0, -width / 2 + 9), height=7, depth=0.3)
break_edges(0.4)
setup("top", origin="center")
