# Angle gauge: a half disc with an engraved scale from 0 to 180 degrees and an arm's pivot, edges broken.
# block: 0.15 0.05 0.35 aluminum
# sides
from build123d import *
from mill import *

units("inch")

# Plate
radius = 2.5            # Radius
below = 0.5             # Below the middle
thick = 0.25            # Thickness

# Scale
rim = 0.1               # From the rim
short = 0.12            # Short lines
letters = 0.13          # Figures, height

# Pivot
pivot = 0.25            # Pivot, reamed

above = (Align.CENTER, Align.MIN)
half = Circle(radius) & Rectangle(2 * radius, radius, align=above)
part = extrude(half + Pos(0, -below) * Rectangle(2 * radius, below, align=above), -thick)
part -= reamed_hole(pivot, at=[(0, 0)])
# a window to look through, with round corners
window = (Circle(radius * 0.62) - Circle(radius * 0.24)) & Pos(0, radius * 0.12) * Rectangle(2 * radius, radius, align=above)
part -= extrude(fillet(window.vertices(), 0.13), -thick)

# a line every 5 degrees, longer ones every 10, figures every 30
way = lambda a: (Vector(1, 0, 0).rotate(Axis.Z, a).X, Vector(1, 0, 0).rotate(Axis.Z, a).Y)
ticks = []
for a in range(0, 181, 5):
    x, y = way(a)
    out, inside = radius - rim, radius - rim - short * (1.6 if a % 10 == 0 else 1)
    ticks.append([(x * inside, y * inside), (x * out, y * out)])
engrave_lines(ticks, depth=0.006)
for a in range(0, 181, 30):
    x, y = way(a)
    engrave(a, at=(x * (radius - rim - short * 1.6 - letters), y * (radius - rim - short * 1.6 - letters)), height=letters, angle=a - 90)

break_edges(0.01)
setup("top", origin="corner")
vise(jaws="Y", grip=0.25)
