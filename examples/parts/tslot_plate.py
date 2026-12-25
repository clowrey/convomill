# T-slot fixture plate: two slots for 1/4 T-nuts, sunk screws at the corners, two pins, edges broken.
# block: 0.15 0.05 0.35 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Plate
long = 5.0              # Length
wide = 3.5              # Width
thick = 0.75            # Thickness

# T-slots
apart = 1.5             # Apart
mouth = 0.281           # Mouth
under = 0.57            # Width under it
high = 0.24             # Height under it
roof = 0.3              # Depth to the ledge

# Screws, 1/4 socket head
from_edge = 0.35        # From the edges
screw = 0.266           # Hole
head = 0.4375           # Head
head_deep = 0.27        # Head, depth

# Pins
pin = 0.2505            # Pins, reamed

part = Pos(0, 0, -thick / 2) * Box(long, wide, thick)
for y in (-apart / 2, apart / 2):
    part -= Pos(0, y) * Box(long, mouth, roof + high, align=TOP)
    part -= Pos(0, y, -roof) * Box(long, under, high, align=TOP)
corners = GridLocations(long - 2 * from_edge, wide - 2 * from_edge, 2, 2)
part -= corners * Cylinder(screw / 2, thick, align=TOP)
part -= corners * Cylinder(head / 2, head_deep, align=TOP)
part -= reamed_hole(pin, at=[(-1, 0), (1, 0)], depth=0.4)
break_edges(0.01)

setup("top", origin="center")
vise(jaws="Y", grip=0.25)
