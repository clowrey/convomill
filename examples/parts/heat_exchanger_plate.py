# Heat exchanger plate: a long channel winding to and fro, a groove for its seal, two threaded ports from below, screw holes round the edge.
# block: 3 1 6 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("mm")

# Plate
length = 160            # Length
thick = 14              # Thickness
corner = 10             # Corner radius

# Channel
runs = 6                # Runs, to and fro
channel = 8             # Width
channel_deep = 6        # Depth
rib = 4                 # Wall between two runs

# Seal
groove = 3.6            # Groove, width
groove_deep = 2.2       # Groove, depth

# Ports
port = 12               # Room round a port, diameter

# Screws
screw = 5.5             # Holes
along = 5               # How many along each long side

n = 2 * max(1, round(runs / 2))                     # an even number: both ports are on one side
step = channel + rib
half = (length - 62) / 2                            # the runs' middle lines go this far to each side
ys = [(i - (n - 1) / 2) * step for i in range(n)]
seal_x, seal_y = 2 * half + step + channel + 12, (n - 1) * step + channel + 12
width = seal_y + 28                                 # as wide as its runs need

part = extrude(RectangleRounded(length, width, corner), -thick)

# the channel: runs to the left and right, joined by half rounds at their ends, a round room for a port at each end
way = [Pos(0, y) * Rectangle(2 * half, channel) for y in ys]
for i in range(n - 1):
    side = 1 if i % 2 == 0 else -1
    turn = Circle(step / 2 + channel / 2) - Circle(step / 2 - channel / 2)
    turn &= Pos(side * step, 0) * Rectangle(2 * step, 4 * step)
    way.append(Pos(side * half, (ys[i] + ys[i + 1]) / 2) * turn)
ends = [(-half, ys[0]), (-half, ys[-1])]
way += [Pos(x, y) * Circle(port / 2) for x, y in ends]
part -= extrude(Sketch() + way, -channel_deep)

# the seal lies round all of it, a cover squeezes it
part -= extrude(RectangleRounded(seal_x + groove, seal_y + groove, corner + groove / 2) - RectangleRounded(seal_x - groove, seal_y - groove, corner - groove / 2), -groove_deep)

# M10x1 ports, from below into the rooms at the channel's ends
part -= tapped_hole("M10x1", at=[(x, y, -thick) for x, y in ends], face="-Z")

# M5 screws round the edge
in_x, in_y = length / 2 - 7, width / 2 - 7
spots = [(-in_x + 2 * in_x * i / (int(along) - 1), y) for i in range(int(along)) for y in (-in_y, in_y)] + [(-in_x, 0), (in_x, 0)]
part -= [Pos(x, y, 0) * Cylinder(screw / 2, thick, align=(Align.CENTER, Align.CENTER, Align.MAX)) for x, y in spots]

setup("top", origin="center")
