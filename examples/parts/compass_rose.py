# Compass rose: eight points and a ring, carved into a round plate with a V tool, with a hole in the middle.
# block: 1.25 0.03 0 aluminum
# gcode
from math import cos, pi, sin

from build123d import *
from mill import *

units("inch")

# Plate
size = 4                # Diameter
thick = 0.375           # Thickness
bolt = 0.257            # Hole in the middle, diameter

# Rose
long_points = 1.3       # Long points, length
short_points = 0.8      # Short points, length
waist = 0.3             # Where two points meet, from the middle
ring = 1.62             # Ring, radius
ring_wide = 0.12        # Ring, width
deep = 0.1              # Greatest depth

part = extrude(Circle(size / 2), -thick)
part -= extrude(Circle(bolt / 2), -thick)
part = chamfer(part.edges().filter_by(GeomType.CIRCLE).group_by(Axis.Z)[-1].sort_by(SortBy.RADIUS)[-1], 0.04)


def point(at, long):
    """one point of the star: a slim kite from near the middle outwards"""
    a, b = at * pi / 4, pi / 8
    way = lambda r, w: (r * cos(a + w), r * sin(a + w))
    return Polygon(way(waist, 0), way(waist / cos(b) + 0.12, b * 0.8), way(long, 0), way(waist / cos(b) + 0.12, -b * 0.8), align=None)


carve([point(i, long_points if i % 2 == 0 else short_points) for i in range(8)], depth=deep)
carve(Circle(ring + ring_wide / 2) - Circle(ring - ring_wide / 2), depth=deep)

setup("top", "+Z", origin="center")
clamp(at=(-3.625, 0, 0.03), size=(1.5, 1, 0.75))
clamp(at=(3.625, 0, 0.03), size=(1.5, 1, 0.75))
clamp(at=(0, -3.625, 0.03), size=(1, 1.5, 0.75))
clamp(at=(0, 3.625, 0.03), size=(1, 1.5, 0.75))
