# Manifold block for air or oil: a bore through it, with ports for pipe fittings on top and in front
# block: 3 1.3 10 aluminum
# sides
# gcode
from math import ceil, sqrt

from build123d import *
from mill import *

units("mm")

# Outlets
outlet = "1/4 NPT"      # Outlets: 1/8 NPT | 1/4 NPT | 3/8 NPT | 1/2 NPT | G 1/8 | G 1/4 | G 3/8 | G 1/2 | SAE 4 | SAE 6 | SAE 8 | SAE 10
count = 4               # In a row
where = "top"           # On: top | front | top and front

# Inlets
inlet = "1/2 NPT"       # Inlet: 1/8 NPT | 1/4 NPT | 3/8 NPT | 1/2 NPT | 3/4 NPT | G 1/8 | G 1/4 | G 3/8 | G 1/2 | G 3/4 | SAE 4 | SAE 6 | SAE 8 | SAE 10 | SAE 12
ends = "both ends"      # In: both ends | left end

# Pressure
pressure = 10           # Pressure, at most
measured = "bar"        # In: bar | psi

# More: Room and screws
typed_in = "mm"         # Lengths are typed in: mm | inch
wall = 5                # Walls, at least
apart = 0               # Outlets, apart, 0 for usual
mount = "M6"            # Holes to screw it down: none | M5 | M6 | M8 | 1/4-20 | 5/16-18 | 3/8-16

# typed_in is for: wall, apart; measured is for: pressure
one, said, _ = typed(typed_in)
wall, apart = wall * one, apart * one
need(count == int(count) and 1 <= count <= 12, "a whole number from 1 to 12", "count")
need(3 <= wall <= 40, f"from {said(3)} to {said(40)}", "wall")
bar = pressure * (0.0689476 if measured == "psi" else 1)
need(0 < bar <= 350, f"at most 350 bar ({350 / 0.0689476:.0f} psi) for such a block", "pressure")
out, feed = port(outlet), port(inlet)
top, front = where != "front", where != "top"

# ---------------------------------------------------------------- the bores: the long one as the inlet's pipe has it, those to the outlets as theirs
main = round(min(feed.bore, feed.drill - 0.5) * 2) / 2
side = round(min(out.bore, out.drill - 0.5, main) * 2) / 2
# metal that this pressure needs beside the widest hole, with four times what 6061-T6 stands before it gives way (240 MPa), as a thick pipe has it: the metal at the bore takes the most
strong = max(main, out.size, feed.size) / 2 * (sqrt((60 + bar / 10) / (60 - bar / 10)) - 1)
need(wall >= strong, f"for this pressure at least {said(ceil(strong * 2) / 2)}", "wall")

# the long bore lies so deep under the outlets that their threads end over it, and those of two sides pass each other
half = out.size / 2
if out.mouth:
    half = max(half, out.mouth[0] / 2)
down = out.deep + max(main / 2 + 1, half + 0.7 * wall if top and front else 0)
low = max(half, feed.size / 2, feed.room / 2 if not out.mouth else 0, main / 2) + wall          # from its middle to a side without outlets
cz, cy = (down if top else low), (down if front else low)
H = ceil(max(cz + low, feed.room))
cz = max(cz, H - low) if not top else cz
screws = mount != "none"
bolt = screw(mount if screws else "M6")
W = cy + low
if screws:                                           # a row of two behind the bore, or behind the outlets
    row = max(main / 2, feed.size / 2, half if top else 0) + wall + bolt.hole / 2
    W = max(W, cy + row + bolt.head / 2 + 2)
W = ceil(W)

pitch = apart or ceil(max(out.room + 1, 2 * half + wall))
close = 2 * half + max(min(wall, 3), strong)
need(pitch >= close - 1e-6, f"too little metal between them: at least {said(ceil(close * 10) / 10)}", "apart")
first = feed.deep + max(half, side / 2) + wall       # the first outlet stands clear of the inlet's thread
last = first if ends == "both ends" else max(half + wall, main / 2 + wall, out.room / 2)
L = ceil(first + last + (count - 1) * pitch)
need(L <= 400, f"{said(L)} long: at most {said(400)}", "count")
reach = L / 2 if ends == "both ends" else L - wall
need(reach <= 14 * main, f"the bore gets {said(reach)} deep and is only {said(main)} wide: {'inlets at both ends, or ' if ends != 'both ends' else ''}fewer outlets, or a bigger inlet", "count")
at = [first + i * pitch for i in range(int(count))]

part = Pos(L / 2, W / 2, 0) * Box(L, W, H, align=(Align.CENTER, Align.CENTER, Align.MAX))
part -= port_hole(inlet, (0, cy, -cz), "-X")
if ends == "both ends":
    part -= port_hole(inlet, (L, cy, -cz), "+X")
    part -= Solid.make_cylinder(main / 2, L, Plane(origin=(0, cy, -cz), z_dir=(1, 0, 0)))
else:
    end = at[-1] + side / 2 + 1
    part -= Solid.make_cylinder(main / 2, end, Plane(origin=(0, cy, -cz), z_dir=(1, 0, 0))) + Solid.make_cone(main / 2, 0, main / 2 * 0.6009, Plane(origin=(end, cy, -cz), z_dir=(1, 0, 0)))
for x in at:
    if top:
        part -= port_hole(outlet, (x, cy, 0)) + Solid.make_cylinder(side / 2, cz, Plane(origin=(x, cy, 0), z_dir=(0, 0, -1)))
    if front:
        part -= port_hole(outlet, (x, 0, -cz), "-Y") + Solid.make_cylinder(side / 2, cy, Plane(origin=(x, 0, -cz), z_dir=(0, 1, 0)))
if screws:
    inset = bolt.head / 2 + 2
    part -= screw_hole(mount, H, "on top", at=[(x, W - inset) for x in (inset, L - inset)])
part = part.solids()[0]
break_edges(0.3)

n = int(count) * (top + front)
thin = min(low - max(half if top or front else 0, main / 2, feed.size / 2), pitch - 2 * half)
size_to_check("Outlets, middle to middle", pitch)
size_to_check("Long bore, middle below the top", cz)
size_to_check("Long bore, middle from the front", cy)
say_note(f"{n} outlet{'s' if n > 1 else ''} {outlet}, {'two inlets' if ends == 'both ends' else 'an inlet'} {inlet}. Bores {said(main)} and {said(side)}.")
say_note(f"The thinnest wall is {said(round(thin, 1))}. For {pressure:g} {measured} {said(round(max(strong, 0.1), 1))} is needed in 6061-T6 with four times safety. That is a guide: try the block with water or oil first, not with air.")
if (L if ends == "both ends" else end) > 9 * main:
    say_note(f"The long bore is {(L if ends == 'both ends' else end) / main:.0f} times as deep as it is wide. The program drills it in one stroke: that takes an extra long drill.{' Without one, drill it from both ends by hand.' if ends == 'both ends' else ''}")
if pitch < out.room:
    say_note(f"The outlets are close: fittings wider than {said(pitch - 1)} do not go in side by side.")
if "G " in outlet + inlet:
    say_note("G threads are drilled, and tapped by hand: their flanks stand at 55 degrees. A washer under the fitting seals them.")
for name in sorted({outlet, inlet}):
    if port(name).mouth:
        wide, deep, steep = port(name).mouth
        say_note(f"{name}: drilled and threaded only. Its O-ring lies in a mouth {said(wide)} across, {said(deep)} deep, with walls {steep} degrees from upright: cut that with a port tool, no end mill makes it.")
setup("top", origin="corner")
