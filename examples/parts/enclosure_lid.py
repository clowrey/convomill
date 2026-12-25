# Lid for the case electronics_box: a lip, sunk screws, openings for a plug and a cable.
# block: 0.125 0.05 0.3 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("inch")

# Lid, as the case
length = 4              # Length
width = 3               # Width
thick = 0.25            # Thickness
corner = 0.375          # Corner radius
wall = 0.2              # Wall of the case
post = 0.5              # Posts of the case, size

# Lip
lip = 0.1               # Height

# Screws, 1/4 flat head
screw = 0.266           # Holes
head = 0.507            # Heads

# Openings
plug_long = 1.0         # Plug, length
plug_wide = 0.5         # Plug, width
cable = 0.63            # Cable, diameter

letters = 0.14          # Letters, height
name = "CONTROL BOX"    # Name

part = extrude(RectangleRounded(length, width, corner), -thick)

# the lip follows the inside of the case, round its posts, with 0.01 play; it is 0.12 wide
inside = Rectangle(length - 2 * wall, width - 2 * wall)
inside -= GridLocations(length - 2 * wall - post, width - 2 * wall - post, 2, 2) * Rectangle(post, post)
inside = fillet(inside.vertices(), 0.1875)
part += Pos(0, 0, -thick) * extrude(offset(inside, -0.01) - offset(inside, -0.13), -lip)

# screws over the posts, sunk flush
at = GridLocations(length - 2 * wall - post, width - 2 * wall - post, 2, 2)
sink = (head - screw) / 2 / 0.8693              # 82 degrees
for a in at:
    part -= a * Pos(0, 0, -thick / 2) * Cylinder(screw / 2, thick)
    part -= a * Pos(0, 0, -sink / 2) * Cone(screw / 2, head / 2, sink)

# openings, and a small one for a lamp
part -= Pos(-length / 5, 0) * extrude(RectangleRounded(plug_long, plug_wide, 0.125), -thick)
part -= Pos(length / 5, 0) * extrude(Circle(cable / 2), -thick)
part -= Pos(0, width / 4) * extrude(Circle(0.125), -thick)
engrave(name, at=(0, -width / 2 + 0.45), height=letters, depth=0.008)

setup("top", origin="center")
vise(jaws="Y", grip=0.25)
