# Heat sink: straight fins with slots between them, and a screw hole at each end.
# block: 0 0 0 aluminum
# gcode
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Body
length = 3              # Length
width = 2.5             # Width
high = 0.75             # Height

# Fins
slots = 5               # Slots between them
slot = 0.25             # Slots, width
slot_deep = 0.5         # Slots, depth

# Screws
screw = 0.201           # Holes
screw_in = 0.25         # From the ends

part = Pos(length / 2, width / 2, 0) * Box(length, width, high, align=TOP)
pitch = width / (slots + 0.6)
part -= Pos(length / 2, width / 2, 0) * GridLocations(1, pitch, 1, int(slots)) * Box(length + 1, slot, slot_deep, align=TOP)
for x in (0, length):                       # flat ends for the screws, whatever the slots are
    part -= Pos(x, width / 2, 0) * Box(4 * screw_in, width + 1, slot_deep, align=TOP)
for x in (screw_in, length - screw_in):
    part -= Pos(x, width / 2, 0) * Cylinder(screw / 2, high, align=TOP)

setup("top", origin="corner")
vise(jaws="Y", grip=0.2)
