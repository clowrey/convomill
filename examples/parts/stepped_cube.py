# Stepped cube: the same bores, one in the other, from all six sides until they meet.
# block: 0 0 0 aluminum
# sides
from build123d import *
from mill import *

units("inch")

# Cube
cube = 2.25             # Size
edge = 0.03             # Edges, chamfer

# Bores
steps = 3               # How many, one in the other
bore = 1.6              # The biggest
smaller = 0.4           # Each smaller by
deep = 0.25             # Depth of the first
deeper = 0.2            # Each deeper by

part = chamfer(Box(cube, cube, cube).edges(), edge)
for turn in [(0, 0, 0), (180, 0, 0), (90, 0, 0), (-90, 0, 0), (0, 90, 0), (0, -90, 0)]:
    for n in range(int(steps)):
        # the last one goes to the middle, where it meets the other five
        down = deep + n * deeper if n < int(steps) - 1 else cube / 2
        part -= Rot(*turn) * Pos(0, 0, cube / 2) * Cylinder((bore - n * smaller) / 2, down, align=(Align.CENTER, Align.CENTER, Align.MAX))

setup("top", origin="center")
