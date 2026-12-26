# Bearing block for a 22 mm bearing: reamed for two dowels, four tapped holes, its number engraved, edges broken.
# block: 3 1 8 aluminum
# sides
from build123d import *
from mill import *

units("mm")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Block
length = 80             # Length
width = 50              # Width
thick = 18              # Thickness
corner = 6              # Corner radius

# Bearing
seat = 22               # Bearing seat
seat_deep = 7           # Seat depth
shaft = 15              # Clearance for the shaft

# Holes
across = 64             # Screws, apart along
down = 34               # Screws, apart across
dowels = 64             # Dowels, apart

text = "BRG 608-22"     # Text to engrave

part = extrude(RectangleRounded(length, width, corner), -thick)
part -= Cylinder(seat / 2, seat_deep, align=TOP)
part -= Cylinder(shaft / 2, thick, align=TOP)
part -= tapped_hole("M6", at=[(x * across / 2, y * down / 2) for x in (-1, 1) for y in (-1, 1)], depth=12, method="machine_tap")
part -= reamed_hole(6, at=[(-dowels / 2, 0), (dowels / 2, 0)])
engrave(text, at=(0, -19), height=4, depth=0.15)

break_edges(0.4)
setup("top", origin="center")
vise(jaws="Y", grip=6.35)
