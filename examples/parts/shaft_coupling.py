# Rigid shaft coupling: joins two shafts from 1/4 to 1-1/2 in or 6 to 40 mm, also of two sizes. Clamping, or with set screws
# block: 0.1 0.05 0.3 steel
# sides
# gcode
from math import ceil, sqrt

from build123d import *
from mill import *

units("inch")

# Shafts
shaft = 0.5             # One shaft, diameter
other = 0.5             # The other shaft, diameter
typed_in = "inch"       # Lengths are typed in: inch | mm
fit_by = "H7"           # Bores fit: H7 | H8 | F8

# Coupling
make = "clamping"       # Make: clamping | set screws
sizes = "usual"         # Its sizes: usual | own

# Own sizes, for sizes = own
own_wide = 1.25         # Outside diameter
own_long = 2            # Length

# typed_in is for: shaft, other, own_wide, own_long

most = max(shaft, other)
mm, metric = typed_in == "mm", made_in(most, typed_in) == "mm"          # (what is usual goes by the thicker shaft: 20 mm or 3/4 in, whichever unit it is typed in)
one, said, _ = typed(typed_in)
MM = typed("mm")[0]
length = lambda v: f"{ceil(v / MM - 1e-6)} mm" if metric else f"{ceil(v / 0.125 - 1e-6) * 0.125:g} in"          # a screw's, as it is sold          # noqa: E731
row = clamp_for(most, typed_in)          # (CLAMPS in machine_parts.py)
for v, name in ((shaft, "shaft"), (other, "other")):
    need(5 * MM - 1e-6 <= v * one <= 40 * MM + 1e-6, "from 5 to 40 mm" if mm else "from 0.2 to 1.5 in", name)
need(min(shaft, other) >= 0.4 * most, f"too thin beside the other one: at least {said(0.4 * most * one)}", "shaft" if shaft < other else "other")
A, B, D = shaft * one, other * one, most * one
screw, slit, grub = row
(big, hole, head, sink), grub_big = screw_room(screw), screw_room(grub)[0]
clamping = make == "clamping"

# ---------------------------------------------------------------- how big: about as makers have them
at = D / 2 + hole / 2 + max(0.03, 0.02 + 0.015 * D)  # how far the clamping screws are from the shaft's middle
least = 2 * (at + head / 2) - 0.05 if clamping else D + 2 * max(0.08, 0.6 * grub_big)          # a head may stand out of the round a little
step, along = (2 * MM, 5 * MM) if metric else (0.0625, 0.25)          # diameters and lengths go up in these steps
if sizes == "own":
    R, long = own_wide * one / 2, own_long * one
else:
    R = ceil((2 * (at + head / 2 + 0.03) if clamping else D + 2.4 * grub_big) / step - 1e-6) * step / 2
    long = ceil(max(3 * D, 4 * head + 0.3 if clamping else 5 * grub_big) / along - 1e-6) * along
# the slit is cut from both ends: as wide as a cutter needs that goes half way down
slit = ceil(max(slit, long / 11) / (0.5 * MM if metric else 0.03125) - 1e-6) * (0.5 * MM if metric else 0.03125) + 0.004
short = 4 * head + 0.2 if clamping else 4 * grub_big
need(2 * R >= least - 1e-6, f"no room for the {screw if clamping else grub} screws beside the shaft: at least {said(least)}", "own_wide")
need(2 * R <= 3 * D + 1, f"at most {said(3 * D + 1)} for these shafts", "own_wide")
need(long >= short, f"no room for four {screw if clamping else grub} screws in a row: at least {said(short)}", "own_long")
need(long <= 10 * min(A, B) + 1e-6, f"too deep a bore for a thin shaft: at most {said(10 * min(A, B))}", "own_long" if sizes == "own" else ("shaft" if A < B else "other"))

# ---------------------------------------------------------------- standing on its end, its middle at X0 Y0, its top at Z0
TOP, IN = (Align.CENTER, Align.CENTER, Align.MAX), (Align.CENTER, Align.CENTER, Align.MIN)
part = Cylinder(R, long, align=TOP) - Cylinder(A / 2, long / 2, align=TOP) - Pos(0, 0, -long / 2) * Cylinder(B / 2, long / 2, align=TOP)
rows = [-long * k for k in (0.14, 0.38, 0.62, 0.86)] if clamping else [-long * k for k in (0.15, 0.35, 0.65, 0.85)]
if clamping:
    edge = head / 2 + 0.05                          # no nearer to an end, and to one another, than that
    rows = [-edge, -(long / 2 - edge), -(long / 2 + edge), -(long - edge)]
    part -= Pos(0, 0, -long / 2) * Box(slit, 2 * R, 2 * long, align=(Align.CENTER, Align.MIN, Align.CENTER))
    seat = slit / 2 + max(0.75 * big, 0.09)          # how far the heads' seats are from the middle of the slit
    # the screws go right across the slit: their heads on the right, their threads on the left
    for z in rows:
        over = Pos(0, at, z) * Rot(0, 90, 0)
        part -= over * Cylinder(hole / 2, R, align=IN)
        part -= over * Pos(0, 0, seat) * Cylinder(head / 2, R, align=IN)
    part -= tapped_hole(screw, at=[(-slit / 2, at, z) for z in rows], face="+X")
else:
    for z, d in zip(rows, (A, A, B, B)):
        part -= tapped_hole(grub, at=(0, R, z), face="+Y", depth=R - d / 4, drill_depth=R - d / 4, tip=False)
part = part.solids()[0]
for d in {A, B}:
    hold_size("hole", d, fit_by)
if clamping:
    say_note(f"Screws: four {screw}, about {length(seat + sqrt(R * R - at * at) * 0.9 - big)} long under their heads.")
say_note("Both shafts have to stand in one line: a rigid coupling gives nothing. For a truer bore ream it through from one side when both shafts are the same.")
break_edges(0.01)
setup("top", origin="center")
