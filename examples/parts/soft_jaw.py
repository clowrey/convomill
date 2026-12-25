# Soft jaw for a 6 inch vise: two counterbored screw holes and a step that holds thin parts.
# block: 0 0.05 0 aluminum
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Jaw
length = 6              # Length
thick = 1               # Thickness
high = 1.5              # Height

# Step
ledge = 0.5             # Width
ledge_deep = 0.25       # Depth

# Screws
apart = 3.875           # Apart
hole = 0.5312           # Holes
head = 0.8125           # Heads, diameter
head_deep = 0.55        # Heads, depth

part = Box(length, high, thick, align=(Align.MIN, Align.MIN, Align.MAX))
part -= Pos(0, high - ledge, 0) * Box(length, ledge, ledge_deep, align=(Align.MIN, Align.MIN, Align.MAX))
for x in (length / 2 - apart / 2, length / 2 + apart / 2):
    part -= Pos(x, 0.5, 0) * Cylinder(hole / 2, thick, align=TOP)
    part -= Pos(x, 0.5, 0) * Cylinder(head / 2, head_deep, align=TOP)

setup("top", origin="corner")
vise(jaws="Y", grip=0.25)
