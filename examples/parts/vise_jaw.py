# Soft jaw for a 4 or 6 in vise, with its bolt holes: plain, with a step, or with a V for round parts. Make two
# block: 0.1 0.05 0.3 aluminum
# sides
# gcode
from math import radians, tan

from build123d import *
from mill import *

units("inch")

# Vise
vise_size = "6 in"      # Vise: 4 in | 6 in | own
make = "step"           # Its face: step | step at both ends | V upright | V lying | plain
length = 1              # So many times as long as the vise is wide

# Jaw
high = 1.75             # Height
thick = 1               # Thickness

# Step, for make = step or step at both ends
ledge = 0.25            # It bears the part by
ledge_down = 0.25       # Its depth from the top

# V, for make = V upright or V lying
v_wide = 0.75           # Width of the V
v_angle = 90            # Its angle, degrees

# Own bolts, for vise_size = own
wide = 5                # Vise, width of its jaws
apart = 3               # Bolts, apart
bolt_up = 0.8           # Bolts, over the jaw's underside
bolt = "3/8-16"         # Bolts: 1/4-20 | 5/16-18 | 3/8-16 | 1/2-13 | M8 | M10 | M12

# The common vises: width of the jaws, bolts apart and up from the underside, the bolt. (Apart and bolt from two makers and more, the height from one: look at yours)
VISES = {"4 in": (4, 2.5, 0.687, "3/8-16"), "6 in": (6, 3.875, 0.937, "1/2-13")}
# the hole a bolt goes through, its head's room across and deep
BOLTS = {"1/4-20": (0.266, 0.4375, 0.26), "5/16-18": (0.332, 0.5313, 0.323), "3/8-16": (0.397, 0.625, 0.385), "1/2-13": (0.5313, 0.8125, 0.51), "M8": (0.3543, 0.5906, 0.3386), "M10": (0.4331, 0.7087, 0.4173), "M12": (0.5118, 0.7874, 0.4961)}
W, A, up, screw = VISES[vise_size] if vise_size != "own" else (wide, apart, bolt_up, bolt)
hole, head, sink = BOLTS[screw]
sink += 0.03
need(2 <= W <= 10, "from 2 to 10 in", "wide")
need(1 <= length <= 2, "from 1 to 2", "length")
L = W * length
need(A + head + 0.1 <= L, f"the bolts run out of the jaw: at most {L - head - 0.1:.4g} in", "apart")
need(A >= head + 0.1, f"at least {head + 0.1:.4g} in for these bolts", "apart")
need(up >= head / 2 + 0.05, f"the bolts' heads run out at the bottom: at least {head / 2 + 0.05:.4g} in", "bolt_up")
need(thick >= sink + 0.2, f"too thin for the bolts' heads: at least {sink + 0.2:.4g} in", "thick")
need(thick <= 4, "at most 4 in", "thick")
need(high >= up + head / 2 + 0.05, f"the bolts' heads run out at the top: at least {up + head / 2 + 0.05:.4g} in", "high")
need(high <= 4, "at most 4 in", "high")
stepped, vee = "step" in make, make.startswith("V")
if stepped:
    need(0.02 <= ledge <= thick - 0.25, f"from 0.02 to {thick - 0.25:.4g} in for this thickness", "ledge")
    need(0.02 <= ledge_down, "at least 0.02 in", "ledge_down")
    need(ledge_down <= high - up - head / 2 - 0.03, f"it runs into the bolts' heads: at most {high - up - head / 2 - 0.03:.4g} in", "ledge_down")
    need(ledge_down <= high - 0.3, f"at most {high - 0.3:.4g} in", "ledge_down")
if vee:
    need(60 <= v_angle <= 120, "from 60 to 120", "v_angle")
    v_deep = v_wide / 2 / tan(radians(v_angle / 2))
    need(v_wide >= 0.1, "at least 0.1 in", "v_wide")
    need(v_deep <= thick - 0.25, f"too deep for this thickness: at most {2 * (thick - 0.25) * tan(radians(v_angle / 2)):.4g} in wide", "v_wide")
    if make == "V upright":
        need(v_wide <= A - head - 0.1, f"it runs into the bolts' heads: at most {A - head - 0.1:.4g} in", "v_wide")
    else:
        need(v_wide <= high - 0.2, f"at most {high - 0.2:.4g} in for this height", "v_wide")

# ---------------------------------------------------------------- the jaw lies on its back: its face, that holds the part, is on top. X along the vise, Y up
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = Box(L, high, thick, align=(Align.CENTER, Align.MIN, Align.MAX))
if make == "step":
    part -= Pos(0, high) * Box(L, 2 * ledge_down, ledge, align=TOP)
elif stepped:
    # the middle stays high, so that a part is held at one end, against it
    for x in (-L / 2, L / 2):
        part -= Pos(x, high) * Box(2 * L / 3, 2 * ledge_down, ledge, align=TOP)
elif vee:
    v = Polygon((-v_wide / 2, 0), (v_wide / 2, 0), (0, -v_deep), align=None)
    if make == "V upright":
        part -= Plane((0, 0, 0), x_dir=(1, 0, 0), z_dir=(0, -1, 0)) * extrude(v, 3 * high, both=True)
    else:
        # beside the bolts, near the top, so that a long round part lies along the vise
        middle = high - v_wide / 2 - 0.1
        part -= Plane((0, middle, 0), x_dir=(0, 1, 0), z_dir=(1, 0, 0)) * extrude(v, L, both=True)
for x in (-A / 2, A / 2):
    part -= Pos(x, up) * Cylinder(hole / 2, thick, align=TOP)
    part -= Pos(x, up) * Cylinder(head / 2, sink, align=TOP)
part = part.solids()[0]
if make == "V lying" and high - 0.1 - v_wide < up + head / 2:
    # (a chamfer cutter down in the head's hole would run into its wall, where the V slants through it)
    say_note("The V goes through the holes for the bolts' heads: break its edges with a file.")
else:
    break_edges(0.015)
say_note(f"For {screw} socket head screws. Make two. Look first whether your vise has its holes {A:g} in apart and {up:g} in up.")
say_note("Take the last cut of the face with the jaws bolted on and closed on something at their ends: then they stand true.")
setup("top", origin="corner")
