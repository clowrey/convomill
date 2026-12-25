# Shaft collar for any shaft from 1/4 to 2 in or 6 to 50 mm: clamping in one piece, in two halves, or with a set screw
# block: 0.1 0.05 0.3 steel
# sides
# gcode
from math import ceil, hypot, sqrt

from build123d import *
from mill import *

units("inch")

# Shaft
shaft = 0.75            # Diameter
typed_in = "inch"       # Lengths are typed in: inch | mm
fit_by = "H8"           # Bore fits: H7 | H8 | F8

# Collar
make = "clamping, one piece"            # Make: clamping, one piece | one half of a clamping one | ring with a set screw
sizes = "usual"         # Its sizes: usual | own

# Own sizes, for sizes = own
own_wide = 1.625        # Outside diameter
own_long = 0.5          # Width

# typed_in is for: shaft, own_wide, own_long

mm, metric = typed_in == "mm", made_in(shaft, typed_in) == "mm"          # (what is usual goes by the shaft: 20 mm or 3/4 in, whichever unit it is typed in)
one, said, _ = typed(typed_in)
MM = typed("mm")[0]
length = lambda v: f"{ceil(v / MM - 1e-6)} mm" if metric else f"{ceil(v / 0.125 - 1e-6) * 0.125:g} in"          # a screw's, as it is sold          # noqa: E731
row = clamp_for(shaft, typed_in)          # (CLAMPS in machine_parts.py)
need(row and shaft * one >= 5 * MM - 1e-6, "from 5 to 50 mm" if mm else "from 0.2 to 2 in", "shaft")
D = shaft * one
screw, slit, grub = row
(big, hole, head, sink), grub_big = screw_room(screw), screw_room(grub)[0]
set_screw, half = make.startswith("ring"), "half" in make

# ---------------------------------------------------------------- how big: about as makers have them
at = 0 if set_screw else D / 2 + hole / 2 + max(0.03, 0.02 + 0.015 * D)           # how far the clamping screw is from the shaft's middle
least = D + 2 * max(0.08, 0.6 * grub_big) if set_screw else 2 * (at + head / 2) - 0.05          # the head may stand out of the round a little
step, thin = (2 * MM, MM) if metric else (0.0625, 0.03125)          # diameters and widths go up in these steps
if sizes == "own":
    R, long = own_wide * one / 2, own_long * one
else:
    R = ceil((D + 2 * grub_big if set_screw else 2 * (at + head / 2 + 0.03)) / step - 1e-6) * step / 2
    long = ceil(((1.6 * grub_big if set_screw else head) + 0.085) / thin - 1e-6) * thin
need(2 * R >= least - 1e-6, f"no room for the {grub if set_screw else screw} screw beside the shaft: at least {said(least)}", "own_wide")
need(2 * R <= 3 * D + 1, f"at most {said(3 * D + 1)} for this shaft", "own_wide")
need(long >= (1.3 * grub_big if set_screw else head) + 0.05, f"no room for the {'' if set_screw else 'head of the '}{grub if set_screw else screw} screw: at least {said((1.3 * grub_big if set_screw else head) + 0.05)}", "own_long")
need(long <= 1.5 * D + 0.5, f"at most {said(1.5 * D + 0.5)} for this shaft", "own_long")

# ---------------------------------------------------------------- the ring, its middle at X0 Y0, its top at Z0
TOP, IN = (Align.CENTER, Align.CENTER, Align.MAX), (Align.CENTER, Align.CENTER, Align.MIN)
part = Cylinder(R, long, align=TOP) - Cylinder(D / 2, long, align=TOP)
seat = slit / 2 + max(0.75 * big, 0.09)              # how far the head's seat is from the middle of the slit
if set_screw:
    part -= tapped_hole(grub, at=(0, R, -long / 2), face="+Y", depth=R - D / 4, drill_depth=R - D / 4, tip=False)
elif half:
    # the parting is at Y0. Turned half round, the same piece is the other half: its thread is where this one's head is
    part &= Pos(0, slit / 2, 0) * Box(4 * R, 2 * R, 3 * long, align=(Align.CENTER, Align.MIN, Align.CENTER))
    up = Pos(at, 0, -long / 2) * Rot(-90, 0, 0)
    part -= up * Cylinder(hole / 2, R, align=IN)
    part -= up * Pos(0, 0, seat) * Cylinder(head / 2, R, align=IN)
    part -= tapped_hole(screw, at=(-at, slit / 2, -long / 2), face="-Y")
else:
    part -= Pos(0, 0, -long / 2) * Box(slit, 2 * R, 2 * long, align=(Align.CENTER, Align.MIN, Align.CENTER))
    # one screw right across the slit: its head on the right, its thread on the left
    over = Pos(0, at, -long / 2) * Rot(0, 90, 0)
    part -= over * Cylinder(hole / 2, R, align=IN)
    part -= over * Pos(0, 0, seat) * Cylinder(head / 2, R, align=IN)
    part -= tapped_hole(screw, at=(-slit / 2, at, -long / 2), face="+X")
part = part.solids()[0]
if not half:
    hold_size("hole", D, fit_by)

if not set_screw:
    # the socket head: as wide as its room less the play, as high as it is thick
    turns = 2 * max(R, hypot(seat + big, at + 0.75 * big))
    say_note(f"Screw: {screw}, about {length(seat + sqrt(max(0.01, R * R - at * at)) * 0.9 - big)} long under its head. The collar turns in a circle of {said(turns)}.")
if half:
    say_note("Make two of it: turned half round, the same piece is the other half. For a bore that is really round, screw the two together with a shim as thick as the gap and finish the bore then.")
break_edges(min(0.01, 0.02 * long))
setup("top", origin="center")
