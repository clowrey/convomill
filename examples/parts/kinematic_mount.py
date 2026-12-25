# Mirror mount for a 1 in mirror: two fine threads to tilt it, a ball seat to turn on, two springs.
# block: 0.125 0.05 0.3 aluminum
# sides
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
UP = (Align.CENTER, Align.CENTER, Align.MIN)

# Plate
size = 2.5              # Size, square
thick = 0.5             # Thickness
corner_cut = 0.6        # Corner cut off

# Mirror
mirror = 1.005          # Seat, diameter
mirror_deep = 0.35      # Seat, depth
opening = 0.9           # Opening behind it
mirror_at = 1.4         # Its middle, from both edges

# Adjusters and the ball between them
screws_in = 0.3         # From the edges
ball_seat = 0.21        # Seat for a 1/4 ball

# Springs
spring = 0.266          # Holes
pin_slot = 0.125        # Slots for their pins, width

part = Box(size, size, thick, align=(Align.MIN, Align.MIN, Align.MAX))
part = chamfer(part.edges().filter_by(Axis.Z).sort_by(lambda e: e.center().X + e.center().Y)[-1], corner_cut)

# the mirror lies on a shoulder, a #8-32 set screw from the right holds it
part -= Pos(mirror_at, mirror_at, 0) * Cylinder(mirror / 2, mirror_deep, align=TOP)
part -= Pos(mirror_at, mirror_at, 0) * Cylinder(opening / 2, thick, align=TOP)
wall = size - mirror_at - mirror / 2
part -= tapped_hole("#8-32", at=[(size, mirror_at, -mirror_deep / 2)], depth=wall, drill_depth=wall + 0.06, face="+X", tip=False, method="machine_tap")

# two 1/4-28 adjusters, and a ball in a 90 degree seat in the corner between them, from the back
part -= tapped_hole("1/4-28", at=[(size - screws_in, screws_in), (screws_in, size - screws_in)], method="machine_tap")
part -= Pos(screws_in, screws_in, -thick) * Cone(ball_seat / 2, 0, ball_seat / 2, align=UP)
part -= Pos(screws_in, screws_in, -thick) * Cylinder(0.0625, 0.2, align=UP)

# the springs hang on pins that lie across the holes in front
for x, y in [(mirror_at, screws_in), (screws_in, mirror_at)]:
    part -= Pos(x, y, 0) * Cylinder(spring / 2, thick, align=TOP)
    part -= Pos(x, y, 0) * extrude(SlotOverall(0.45, pin_slot), -0.1)

break_edges(0.01)
setup("top", origin="corner")
vise(jaws="Y", grip=0.25)
