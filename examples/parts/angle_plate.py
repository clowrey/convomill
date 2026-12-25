# Angle plate with a web: two legs at a right angle, two slots for clamping bolts in each, a hole in the web to hang it by.
# block: 0.125 0.05 0.3 aluminum
# sides
# gcode
from build123d import *
from mill import *

units("inch")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)

# Angle
length = 3.5            # Length
leg = 3                 # Legs, length
thick = 0.5             # Legs, thickness
inside = 0.3125         # Inside corners, radius

# Web in the middle
web = 0.5               # Thickness
web_short = 0.375       # Shorter than the legs, by
hang = 0.5              # Hole, diameter

# Slots
slot = 0.406            # Width
slot_long = 1.5         # Length
slots_apart = 2         # Apart

# the angle stands on its end: one leg along X, the other along Y, the web between them half way up
legs = Polygon((0, 0), (leg, 0), (leg, thick), (thick, thick), (thick, leg), (0, leg), align=None)
legs = fillet(legs.vertices().sort_by_distance((thick, thick))[0], inside)
part = extrude(legs, -length)
reach = leg - web_short
brace = legs + Polygon((0, 0), (reach, 0), (reach, thick), (thick, reach), (0, reach), align=None)
ends = [brace.vertices().sort_by_distance(p)[0] for p in ((reach, thick), (thick, reach))]
brace = fillet(ends, 0.5)
part += Pos(0, 0, -(length - web) / 2) * extrude(brace, -web)
hole_at = thick + (reach - thick) * 0.32
part -= Pos(hole_at, hole_at, 0) * Cylinder(hang / 2, length, align=TOP)

# the slots run away from the corner
middle = (thick + leg) / 2 + 0.05
for z in (-(length - slots_apart) / 2, -(length + slots_apart) / 2):
    part -= Pos(middle, 0, z) * Rotation(-90, 0, 0) * extrude(SlotOverall(slot_long, slot), thick)
    part -= Pos(0, middle, z) * Rotation(0, 90, 0) * extrude(Rotation(0, 0, 90) * SlotOverall(slot_long, slot), thick)

setup("top", origin="corner")
