# First cut: a small plate that shows how your mill cuts, and is then measured
# block: 0 0.02 0 aluminum
# gentle: 2500 rpm, 0.25 mill, 0.5 spot, 0.201 drill
# gcode
from math import radians, tan

from build123d import *
from mill import *

units("inch")

# Bar
length = 3              # Length
width = 2               # Width
high = 0.48             # Height, when 0.02 is faced off a 1/2 bar

# Step all round, above the vise
step = 0.05             # In from the bar's sides
step_deep = 0.15        # Depth

# Pocket
pocket_long = 1         # Length, front to back
pocket_wide = 0.75      # Width
corner = 0.16           # Its corners, radius
pocket_deep = 0.2       # Depth

# Slot
slot_long = 1.4         # Length, over its round ends
slot = 0.375            # Width
slot_deep = 0.125       # Depth

# Bore with a boss in it
bore = 1.1              # Bore, diameter
boss = 0.5              # Boss, diameter
bore_deep = 0.25        # Depth

# Holes
hole = 0.201            # Diameter: a #7 drill
hole_in = 0.25          # In from the bar's sides
hole_deep = 0.3         # Depth

TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Pos(length / 2, width / 2) * Box(length, width, high, align=TOP)
part -= Pos(length / 2, width / 2) * (Box(length + 1, width + 1, step_deep, align=TOP) - Box(length - 2 * step, width - 2 * step, step_deep, align=TOP))
part -= Pos(0.575, width / 2, -pocket_deep) * extrude(RectangleRounded(pocket_wide, pocket_long, corner), pocket_deep)
part -= Pos(1.2875, width / 2, -slot_deep) * extrude(SlotOverall(slot_long, slot, rotation=90), slot_deep)
part -= Pos(2.2, width / 2, -bore_deep) * extrude(Circle(bore / 2) - Circle(boss / 2), bore_deep)
point = hole / 2 * tan(radians(31))
for x in (hole_in, length - hole_in):
    for y in (hole_in, width - hole_in):
        part -= Pos(x, y) * Cylinder(hole / 2, hole_deep, align=TOP)
        part -= Pos(x, y, -hole_deep) * Rot(180, 0, 0) * Cone(hole / 2, 0, point, align=(Align.CENTER, Align.CENTER, Align.MIN))

setup("top", origin="corner")
vise(jaws="Y", grip=0.22)
say_note("Light cuts on purpose, for a mill nobody knows yet, and no faster than 2500 rpm. It stays so when it is made again. How to cut it, and what to measure: docs/first-cut.md")
