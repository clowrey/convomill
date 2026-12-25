# Hinge from solid metal: two leaves that go into one another, for a pin of a usual size, with sunk screws
# block: 3 1.3 6 aluminum
# sides
# gcode
from math import ceil

from build123d import *
from mill import *

units("mm")

# Hinge
make = "leaf with the outer knuckles"   # Make: leaf with the outer knuckles | leaf with the inner knuckles
pin = "6 mm"            # Pin: 3 mm | 4 mm | 5 mm | 6 mm | 8 mm | 10 mm | 1/8 in | 3/16 in | 1/4 in | 5/16 in | 3/8 in
knuckles = "3"          # Knuckles, both leaves together: 3 | 5
typed_in = "mm"         # Lengths are typed in: mm | inch
long = 40               # Length, along the pin
wide = 40               # A leaf, from the pin's middle to its edge

# Screws
screws = "M4"           # Screws: M3 | M4 | M5 | M6 | #6-32 | #8-32 | #10-24 | 1/4-20
count = 2               # In a leaf
heads = "flat"          # Their heads: flat | on top

# More: Thickness and play, mm
thick = 0               # Leaf, 0 for usual
play = 0.2              # Between the knuckles

# typed_in is for: long, wide
one, said, _ = typed(typed_in)
long, wide = long * one, wide * one
size, unit = pin.split()
d = float(size) if unit == "mm" else 25.4 * int(size.split("/")[0]) / int(size.split("/")[1])
n, q = int(knuckles), screw(screws)
R = ceil(2 * (d / 2 + max(1.6, 0.42 * d))) / 2        # the knuckles outside: a wall round the pin of nearly half its thickness
need(thick == 0 or 1.5 <= thick <= R, f"0 for usual, or from 1.5 to {R:g} mm: more, and the hinge doesn't close", "thick")
thick = thick or min(R, max(ceil(0.75 * d), ceil(q.flat_deep + 1.2) if heads == "flat" else 2))
need(heads != "flat" or thick >= q.flat_deep + 0.6, f"the leaf is only {thick:g} mm thick, and these heads go {q.flat_deep:.2g} mm deep: smaller screws, or a thicker leaf", "screws")
need(0.05 <= play <= 1.5, "from 0.05 to 1.5 mm", "play")
need(long <= 20 * d + 1e-6, f"at most {said(20 * d)} for this pin: a drill goes in from both ends", "long")
seg = (long - (n - 1) * play) / n
need(seg >= max(6, 1.2 * d), f"at least {said(ceil(n * max(6, 1.2 * d) + (n - 1) * play))} for {n} knuckles on this pin", "long")

r = min(3, seg / 3)                                  # as round as a cutter leaves the inner corners of the gaps
back = R + 0.3 + r                                   # so far the gaps go into the leaf: the other one's knuckles have room to turn
room = (q.flat if heads == "flat" else q.head) / 2 + 1.5
need(wide >= back + 2 * room, f"at least {said(ceil(back + 2 * room))}: the screws need room behind the knuckles", "wide")
need(wide <= 150, f"at most {said(150)}", "wide")
need(count == int(count) and 1 <= count <= 8, "a whole number from 1 to 8", "count")
need(long >= count * 2 * room + 2, f"{int(count)} of these screws need {said(ceil(count * 2 * room + 2))} of length", "count")

# ---------------------------------------------------------------- the pin lies along X, its middle at Y0; the leaf goes to the back, and its underside is where the hinge is screwed on
outer = make.endswith("outer knuckles")
side = Pos(0, -R) * Circle(R) + Pos(wide / 2, thick / 2 - 2 * R) * Rectangle(wide, thick)
if thick < 1.7 * R:
    inside = [v for v in side.vertices() if abs(v.Y - thick + 2 * R) < 0.01 and 0.01 < v.X < R + 0.01]
    side = fillet(inside, min(2, 0.4 * R)) if inside else side
part = Pos(-long / 2, 0, 0) * (Plane(origin=(0, 0, 0), x_dir=(0, 1, 0), z_dir=(1, 0, 0)) * extrude(side, long))
for i in range(n):
    if (i % 2 == 0) == outer:
        continue
    a, b = i * (seg + play) - play, i * (seg + play) + seg + play          # the other leaf's knuckle, with play on both sides
    a, b = (-5 * R if i == 0 else a), (long + 5 * R if i == n - 1 else b)
    gap = Pos((a + b - long) / 2, (back - 3 * R) / 2) * Rectangle(b - a, back + 3 * R)
    gap = fillet([v for v in gap.vertices() if v.Y > 0], r)
    part -= extrude(gap, -2 * R)
hole = d + (0 if outer else 0.15)
part -= Pos(0, 0, -R) * Rot(0, 90, 0) * Cylinder(hole / 2, 2 * long)
top = thick - 2 * R
y = back + (wide - back) / 2 if wide - back < 4 * room else wide - room - 1
step = (long - 2 * room - 2) / max(1, count - 1) if count > 1 else 0
part -= screw_hole(screws, thick, heads, at=[((i - (count - 1) / 2) * step, y) for i in range(int(count))], z=top)
part = part.solids()[0]
if outer:
    hold_size("hole", d, "H7")
break_edges(0.2)
size_to_check("Pin's middle over the underside", R)
size_to_check("Play between the knuckles", play)
say_note(f"Pin {pin}, {said(long)} long: {'a dowel pin sits tight here' if outer else 'the hinge turns on it here'}. It takes both leaves, one of each kind.")
say_note(f"Opened flat it is {said(2 * wide)} wide. Closed, {said(2 * (R - thick))} stay between the leaves.")
if long > 7.5 * d:
    say_note(f"The pin's hole is {long / d:.0f} times as deep as it is wide: it takes an extra long drill, or drill from both ends.")
setup("top", origin="center")
