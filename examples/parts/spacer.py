# Spacer, washer, shim, bushing or standoff for any screw or shaft, inch or metric; several come out of one plate
# block: 1.25 0.05 0 aluminum
# gcode
from math import ceil

from build123d import *
from mill import *

units("inch")

# What it is
make = "round spacer or washer"         # Make: round spacer or washer | square washer | bushing with a flange | hexagon standoff, threaded | hexagon spacer
goes_on = "3/8"         # For screw: #4 | #6 | #8 | #10 | 1/4 | 5/16 | 3/8 | 7/16 | 1/2 | 5/8 | 3/4 | M3 | M4 | M5 | M6 | M8 | M10 | M12 | M16 | M20 | own hole
typed_in = "inch"       # Lengths are typed in: inch | mm
long = 0.5              # Length, or how thick it is

# Own hole, for goes_on = own hole
hole_wide = 0.75        # Diameter
hole_fit = "H8"         # Fit: as it comes | H7 | H8 | F7 | F8

# Bushing, for make = bushing with a flange
body_fit = "pressed in" # Goes into its hole: pressed in | slides | as it comes
flange_wide = 0         # Flange, diameter, 0 for the usual
flange_thick = 0        # Flange, thickness, 0 for the usual

# More: Own size
outside = 0             # Outside diameter, or across the flats, 0 for the usual

# typed_in is for: long, hole_wide, flange_wide, flange_thick, outside

# Outside of a usual washer, and of a hexagon standoff across its flats; washers: ASME B18.22.1 (the narrow ones) and ISO 7089
WASHER = {"#4": (0.3125, 0.25), "#6": (0.375, 0.25), "#8": (0.4375, 0.3125), "#10": (0.5, 0.375), "1/4": (0.625, 0.5), "5/16": (0.6875, 0.5), "3/8": (0.8125, 0.625), "7/16": (0.9219, 0.6875), "1/2": (1.0625, 0.75), "5/8": (1.3125, 1), "3/4": (1.4688, 1.125),
          "M3": (7, 5.5), "M4": (9, 7), "M5": (10, 8), "M6": (12, 10), "M8": (16, 13), "M10": (20, 16), "M12": (24, 18), "M16": (30, 24), "M20": (37, 30)}
THREAD = {"#4": "#4-40", "#6": "#6-32", "#8": "#8-32", "#10": "#10-32", "1/4": "1/4-20", "5/16": "5/16-18", "3/8": "3/8-16", "7/16": "7/16-14", "1/2": "1/2-13", "5/8": "5/8-11", "3/4": "3/4-10"}
by = hole_wide if goes_on == "own hole" else long          # (what is usual goes up in millimetres or in sixteenths of an inch by that size, whichever unit it is typed in)
one, said, step = typed(typed_in, by=by)
metric = made_in(by, typed_in) == "mm"
own, hexagon, threaded, bush = goes_on == "own hole", make.startswith("hexagon"), "threaded" in make, "bushing" in make
L = long * one
if own:
    need(not threaded, "choose the screw that goes into it", "goes_on")
    H = hole_wide * one
    need(0.09 <= H <= 6, f"from {said(0.09)} to {said(6)}", "hole_wide")
    usual = ceil((1.45 * H + 0.1 if hexagon or bush else 1.6 * H + 0.1) / step - 1e-6) * step
else:
    big, H = screw_room(goes_on)[:2]
    usual = WASHER[goes_on][hexagon] * (1 / 25.4 if goes_on[0] == "M" else 1)
    if bush:
        usual = ceil((H + max(0.12, 0.3 * H)) / step - 1e-6) * step
W = outside * one if outside else usual
wall = max(0.03, 0.04 * H)
need(W >= H + 2 * wall, f"no wall is left round the hole: at least {said(H + 2 * wall)}", "outside")
need(W <= 8, f"at most {said(8)}", "outside")
need(L >= 0.03, f"thinner than {said(0.03)} is cut with scissors or a punch, not with an end mill", "long")
# how high it can stand on what it is cut from without giving way, and how deep an end mill of a sensible thickness goes beside it
most = min(2.5 * W, 2)
need(L <= most, f"at most {said(most)} for one so thin: a longer one is turned on a lathe, or sawn off a tube or bar", "long")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
if "square" in make:
    part = Box(W, W, L, align=TOP)
elif hexagon:
    part = extrude(RegularPolygon(W / 2, 6, major_radius=False), -L)
else:
    part = Cylinder(W / 2, L, align=TOP)
if bush:
    FW = flange_wide * one if flange_wide else ceil((W + max(0.2, 0.35 * W)) / step - 1e-6) * step
    FT = flange_thick * one if flange_thick else max(0.0625, ceil((W - H) / 2 / (step / 2) - 1e-6) * step / 2) if not metric else max(2 * step, ceil((W - H) / 2 / step - 1e-6) * step)
    need(FW >= W + 0.08, f"at least {said(W + 0.08)}", "flange_wide")
    need(0.04 <= FT <= L - 0.06, f"from {said(0.04)} to {said(L - 0.06)}: the length is counted with it", "flange_thick" if flange_thick else "long")
    part += Pos(0, 0, -L + FT) * Cylinder(FW / 2, FT, align=TOP)
    if body_fit == "pressed in":
        # ISO 286, p6: up to so many mm, from and to how many thousandths of a millimetre it is bigger than its hole's size
        lo, hi = next(((a, b) for d, a, b in [(3, 6, 12), (6, 12, 20), (10, 15, 24), (18, 18, 29), (30, 22, 35), (50, 26, 42), (80, 32, 51), (999, 37, 59)] if W * 25.4 <= d))
        hold_size("boss", W, tol(lo / 25400, hi / 25400))
        say_note(f"For a hole of {said(W)} with fit H7, to be pressed in. The bore gets a little narrower by that: ream it afterwards.")
    elif body_fit == "slides":
        hold_size("boss", W, "g6")
if threaded:
    name = THREAD.get(goes_on, goes_on)
    need(L <= 3.5 * big, f"a tap goes at most {said(3.5 * big)} deep here: a longer one is threaded from both ends, on a lathe", "long")
    part -= tapped_hole(name)
elif own:
    part -= keyed_bore(H, L, hole_fit)
else:
    part -= Cylinder(H / 2, L, align=TOP)
part = part.solids()[0]
if L < 0.07:
    say_note(f"So thin a one is best cut from sheet that is {said(L)} thick: set the block to that, and nothing over it.")
break_edges(min(0.01, L / 8))
setup("top", origin="center")
