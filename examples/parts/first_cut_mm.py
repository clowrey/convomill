# First cut in millimetres: a small plate to cut first, and then to measure
# block: 0 0.5 0 aluminum
# gentle: 2500 rpm, 6 mill, 12.7 spot, 5 drill
# gcode
from math import radians, tan

from build123d import *
from mill import *

units("mm")

# Bar
length = 80             # Length
width = 50              # Width
high = 11.5             # Height, when 0.5 is faced off a 12 mm bar

# Step all round, above the vise
step = 1                # In from the bar's sides
step_deep = 4           # Depth

# Pocket
pocket_long = 26        # Length, front to back
pocket_wide = 20        # Width
corner = 4              # Its corners, radius
pocket_deep = 5         # Depth

# Slot
slot_long = 36          # Length, over its round ends
slot = 9                # Width
slot_deep = 3           # Depth

# Bore with a boss in it
bore = 28               # Bore, diameter
boss = 12               # Boss, diameter
bore_deep = 6           # Depth

# Holes
hole = 5                # Diameter
hole_in = 6             # In from the bar's sides
hole_deep = 8           # Depth

TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Pos(length / 2, width / 2) * Box(length, width, high, align=TOP)
part -= Pos(length / 2, width / 2) * (Box(length + 1, width + 1, step_deep, align=TOP) - Box(length - 2 * step, width - 2 * step, step_deep, align=TOP))
part -= Pos(15, width / 2, -pocket_deep) * extrude(RectangleRounded(pocket_wide, pocket_long, corner), pocket_deep)
part -= Pos(33.5, width / 2, -slot_deep) * extrude(SlotOverall(slot_long, slot, rotation=90), slot_deep)
part -= Pos(58, width / 2, -bore_deep) * extrude(Circle(bore / 2) - Circle(boss / 2), bore_deep)
point = hole / 2 * tan(radians(31))
for x in (hole_in, length - hole_in):
    for y in (hole_in, width - hole_in):
        part -= Pos(x, y) * Cylinder(hole / 2, hole_deep, align=TOP)
        part -= Pos(x, y, -hole_deep) * Rot(180, 0, 0) * Cone(hole / 2, 0, point, align=(Align.CENTER, Align.CENTER, Align.MIN))

setup("top", origin="corner")
vise(jaws="Y", grip=5.5)
say_note("Light cuts on purpose, for a mill nobody knows yet, and no faster than 2500 rpm. It stays so when it is made again. How to cut it, and what to measure: docs/first-cut.md")
