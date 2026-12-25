# Quick release plate for a camera: bevelled sides for the clamp, a slot for the camera's screw, two threads for stops, a recess for rubber.
# block: 3 1 6 aluminum
# sides
from build123d import *
from mill import *

units("mm")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Plate
length = 70             # Length
width = 38              # Width
thick = 10              # Thickness
corner = 4              # Corner radius

# Bevelled sides
bevel = 3.5             # Bevel, width

# Slot for the 1/4 inch camera screw
slot = 6.8              # Slot, width
slot_long = 34          # Slot, length
head = 14               # Room for the screw's head, width
head_deep = 5           # Room for the head, depth

# Rubber on the camera's side
rubber_wide = 8         # Recess, width
rubber_deep = 1         # Recess, depth

# Stops
stops = 58              # Threads, apart

part = extrude(RectangleRounded(length, width, corner), -thick)

# the clamp's side is up: it is the wide one, with the room for the head and the threads
part -= extrude(SlotOverall(slot_long, slot), -thick)
part -= extrude(SlotOverall(slot_long + head - slot, head), -head_deep)
part -= tapped_hole("M4", at=[(-stops / 2, 0), (stops / 2, 0)])

# the camera's side: the clamp's jaws lean on the bevels and hold the plate down, a strip of rubber lies on either side of the slot
for y, turn in ((width / 2, 0), (-width / 2, 180)):
    part -= Pos(0, y, -thick) * Rotation(0, 0, turn) * extrude(Plane.YZ * Polygon((0, 0), (-bevel, 0), (0, bevel), align=None), length, both=True)
for y in (slot / 2 + 2 + rubber_wide / 2, -slot / 2 - 2 - rubber_wide / 2):
    part -= Pos(0, y, -thick) * extrude(RectangleRounded(length - 10, rubber_wide, 2), rubber_deep)

setup("top", origin="center")
