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

# Up to this shaft: the screw, its thickness, the hole it goes through, its head's room across and deep (as Build has them), the slit (as wide as a stout cutter needs), set screw
INCH = [(0.25, "#4-40", 0.112, 0.1285, 0.219, 0.122, 0.1, "#8-32", 0.164), (0.375, "#6-32", 0.138, 0.1495, 0.281, 0.148, 0.1, "#10-32", 0.19), (0.5, "#8-32", 0.164, 0.177, 0.3125, 0.174, 0.13, "1/4-20", 0.25),
        (0.875, "#10-32", 0.19, 0.201, 0.375, 0.2, 0.13, "5/16-18", 0.3125), (1.5, "1/4-28", 0.25, 0.266, 0.4375, 0.26, 0.19, "3/8-16", 0.375), (2, "5/16-24", 0.3125, 0.332, 0.53125, 0.323, 0.19, "1/2-13", 0.5)]
MM = [(6, "M3", 3, 3.4, 6.5, 3.4, 2.6, "M4", 4), (12, "M4", 4, 4.5, 8, 4.4, 3.3, "M6", 6), (22, "M5", 5, 5.5, 10, 5.4, 3.3, "M8", 8), (38, "M6", 6, 6.6, 11, 6.4, 4.8, "M10", 10), (50, "M8", 8, 9, 15, 8.6, 4.8, "M12", 12)]
mm = typed_in == "mm"
one = 1 / 25.4 if mm else 1
said = lambda v: f"{v / one:.4g} mm" if mm else f"{v:.4g} in"          # noqa: E731
row = next((r for r in (MM if mm else INCH) if shaft <= r[0] + 1e-6), None)
need(row and shaft >= (5 if mm else 0.2), "from 5 to 50 mm" if mm else "from 0.2 to 2 in", "shaft")
D = shaft * one
screw, (big, hole, head, sink, slit), grub, grub_big = row[1], [v * one for v in row[2:7]], row[7], row[8] * one
set_screw, half = make.startswith("ring"), "half" in make

# ---------------------------------------------------------------- how big: about as makers have them
at = 0 if set_screw else D / 2 + hole / 2 + max(0.03, 0.02 + 0.015 * D)           # how far the clamping screw is from the shaft's middle
least = D + 2 * max(0.08, 0.6 * grub_big) if set_screw else 2 * (at + head / 2) - 0.05          # the head may stand out of the round a little
step, thin = (2 * one, one) if mm else (0.0625, 0.03125)          # diameters and widths go up in these steps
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
    say_note(f"Screw: {screw}, about {said(ceil((seat + sqrt(max(0.01, R * R - at * at)) * 0.9 - big) / (one if mm else 0.125)) * (one if mm else 0.125))} long under its head. The collar turns in a circle of {said(turns)}.")
if half:
    say_note("Make two of it: turned half round, the same piece is the other half. For a bore that is really round, screw the two together with a shim as thick as the gap and finish the bore then.")
break_edges(min(0.01, 0.02 * long))
setup("top", origin="center")
