# Sensor mount, cut from four sides: a pocket on top, three M5 threads in the front, a cable slot in the right side, a seat below.
# block: 0 0 0 aluminum
# sides
from build123d import *
from mill import *

units("mm")
LOW = (Align.MIN, Align.MIN, Align.MIN)
UP = (Align.CENTER, Align.CENTER, Align.MIN)

# Block
length = 80             # Length
width = 50              # Width
tall = 30               # Height

# Pocket on top
pocket_x = 50           # Pocket length
pocket_y = 28           # Pocket width
pocket_deep = 12        # Pocket depth

# Front
threads_z = 9           # Threads, height of their middle
spacing = 20            # Threads, apart

# Below
seat = 24               # Seat diameter
seat_deep = 4           # Seat depth

part = Box(length, width, tall, align=LOW)
part -= Pos(12, (width - pocket_y) / 2, tall - pocket_deep) * extrude(Pos(pocket_x / 2, pocket_y / 2) * RectangleRounded(pocket_x, pocket_y, 5), pocket_deep)
part -= [Pos(x, y, 0) * Cylinder(2.75, tall, align=UP) for x in (6, length - 6) for y in (6, width - 6)]
part -= tapped_hole("M5", at=[(length / 2 + n * spacing, 0, threads_z) for n in (-1, 0, 1)], depth=9, drill_depth=12, face="-Y", method="machine_tap")
part -= Pos(length, width / 2, tall - 7) * Rotation(0, -90, 0) * Rotation(0, 0, 90) * extrude(SlotOverall(10, 6), 18)
part -= Pos(37, width / 2, 0) * Cylinder(seat / 2, seat_deep, align=UP)

break_edges(0.3)
setup("top", origin="corner")
