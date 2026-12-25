# Small case for a circuit board: a deep pocket, four posts in its corners with threads for the lid.
# block: 0.125 0.05 0.3 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("inch")

# Outside
length = 4              # Length
width = 3               # Width
height = 1              # Height
corner = 0.375          # Corner radius

# Inside
wall = 0.2              # Wall
floor = 0.15            # Floor
post = 0.5              # Posts, size

mid = (length / 2, width / 2)
part = Pos(*mid, 0) * extrude(RectangleRounded(length, width, corner), -height)
inside = Rectangle(length - 2 * wall, width - 2 * wall)
inside -= GridLocations(length - 2 * wall - post, width - 2 * wall - post, 2, 2) * Rectangle(post, post)
inside = fillet(inside.vertices(), 0.1875)
part -= Pos(*mid, 0) * extrude(inside, -(height - floor))
x, y = wall + post / 2, wall + post / 2
part -= tapped_hole("1/4-20", at=[(x, y), (length - x, y), (length - x, width - y), (x, width - y)], depth=0.4, drill_depth=0.6)

setup("top", origin="corner")
vise(jaws="Y", grip=0.25)
