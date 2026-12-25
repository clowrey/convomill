# Name plate: two lines of letters with serifs, carved with a V tool, in a plate with round corners and two holes.
# block: 1.25 0.03 0 aluminum
# gcode
from build123d import *
from mill import *

units("inch")

# Plate
length = 5              # Length
width = 2.25            # Width
thick = 0.25            # Thickness
corner = 0.25           # Corner radius
bolt = 0.201            # Holes, diameter
inset = 0.35            # Holes, in from the ends

# Letters
high = 0.55             # Capitals, height
small = 0.22            # Second line, height
deep = 0.06             # Greatest depth

part = extrude(RectangleRounded(length, width, corner), -thick)
part -= [Pos(x, 0) * extrude(Circle(bolt / 2), -thick) for x in (inset - length / 2, length / 2 - inset)]
part = chamfer(part.faces().sort_by(Axis.Z)[-1].outer_wire().edges(), 0.03)

carve_text("ALOHA", at=(0, 0.25), height=high, depth=deep, font="Serif")
carve_text("MĀNOA ʻĀINA", at=(0, -0.55), height=small, depth=deep, font="Serif")

setup("top", "+Z", origin="center")
clamp(at=(-4.125, 0, 0.03), size=(1.5, 1, 0.75))
clamp(at=(4.125, 0, 0.03), size=(1.5, 1, 0.75))
clamp(at=(0, -2.75, 0.03), size=(1, 1.5, 0.75))
clamp(at=(0, 2.75, 0.03), size=(1, 1.5, 0.75))
