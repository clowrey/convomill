# Pipe flange: ASME class 150 or EN PN16, slip-on or blind, from 1/2 to 4 in and DN 15 to DN 100, or your own bolt circle
# block: 0.1 0.05 0.3 steel
# sides
# gcode
from math import cos, floor, pi, radians, sin

from build123d import *
from mill import *

units("inch")

# Flange
size = "1-1/2 in class 150"             # For pipe: 1/2 in class 150 | 3/4 in class 150 | 1 in class 150 | 1-1/4 in class 150 | 1-1/2 in class 150 | 2 in class 150 | 2-1/2 in class 150 | 3 in class 150 | 3-1/2 in class 150 | 4 in class 150 | DN 15 PN16 | DN 20 PN16 | DN 25 PN16 | DN 32 PN16 | DN 40 PN16 | DN 50 PN16 | DN 65 PN16 | DN 80 PN16 | DN 100 PN16 | own
kind = "slip-on"        # Kind: slip-on | slip-on, flat plate | blind
face = "raised"         # Face for the gasket: raised | flat
bolts = "usual"         # Bolt holes: usual | own

# Own bolt holes, for bolts = own
hole_count = 6          # How many
bolts_in = "inch"       # Their lengths are typed in: inch | mm
hole_wide = 0.625       # Diameter
hole_circle = 4         # Circle, diameter

# Own flange, for size = own
typed_in = "inch"       # Its lengths are typed in: inch | mm
own_wide = 5            # Outside diameter
own_thick = 0.625       # Thickness, with the raised face
own_bore = 1.95         # Bore
own_hub = 2.75          # Hub, diameter
own_long = 1            # Length through the hub, with the raised face
own_circle = 3.875      # Bolt circle, diameter
own_holes = 4           # Bolt holes, how many
own_hole = 0.625        # Bolt holes, diameter
own_face = 2.875        # Raised face, diameter
own_high = 0.0625       # Raised face, height

# typed_in is for: own_wide, own_thick, own_bore, own_hub, own_long, own_circle, own_hole, own_face, own_high; bolts_in is for: hole_wide, hole_circle

# Class 150, inches, ASME B16.5: outside, thickness and length through the hub without the raised face, hub, bore for the pipe, bolt circle, holes, their diameter, raised face
INCH = {"1/2": (3.5, 0.38, 0.56, 1.19, 0.88, 2.38, 4, 0.625, 1.38), "3/4": (3.88, 0.44, 0.56, 1.5, 1.09, 2.75, 4, 0.625, 1.69), "1": (4.25, 0.5, 0.62, 1.94, 1.36, 3.12, 4, 0.625, 2),
        "1-1/4": (4.62, 0.56, 0.75, 2.31, 1.7, 3.5, 4, 0.625, 2.5), "1-1/2": (5, 0.62, 0.81, 2.56, 1.95, 3.88, 4, 0.625, 2.88), "2": (6, 0.69, 0.94, 3.06, 2.44, 4.75, 4, 0.75, 3.62),
        "2-1/2": (7, 0.81, 1.06, 3.56, 2.94, 5.5, 4, 0.75, 4.12), "3": (7.5, 0.88, 1.12, 4.25, 3.57, 6, 4, 0.75, 5), "3-1/2": (8.5, 0.88, 1.19, 4.81, 4.07, 7, 8, 0.75, 5.5), "4": (9, 0.88, 1.25, 5.31, 4.57, 7.5, 8, 0.75, 6.19)}
# PN16, millimetres, EN 1092-1: outside, thickness of a plate (type 01), of one with a hub (12), of a blind one (05), length through the hub, hub, bore, bolt circle, holes, their diameter, raised face
# (all from two sources)
MM = {"15": (95, 14, 16, 16, 22, 35, 22, 65, 4, 14, 45), "20": (105, 16, 18, 18, 26, 45, 27.5, 75, 4, 14, 58), "25": (115, 16, 18, 18, 28, 52, 34.5, 85, 4, 14, 68), "32": (140, 18, 18, 18, 30, 60, 43.5, 100, 4, 18, 78),
      "40": (150, 18, 18, 18, 32, 70, 49.5, 110, 4, 18, 88), "50": (165, 20, 18, 18, 28, 84, 61.5, 125, 4, 18, 102), "65": (185, 20, 18, 18, 32, 104, 77.5, 145, 8, 18, 122), "80": (200, 20, 20, 20, 34, 118, 90.5, 160, 8, 18, 138),
      "100": (220, 22, 20, 20, 40, 140, 116, 180, 8, 18, 158)}
own, metric = size == "own", size.startswith("DN")
one = typed(typed_in)[0]            # one of what is typed, in inches
bolt_one = typed(bolts_in)[0]
blind, plate = kind == "blind", "plate" in kind
if own:
    names = {"D": "own_wide", "T": "own_thick", "L": "own_long", "H": "own_hub", "B": "own_bore", "C": "own_circle", "N": "own_holes", "W": "own_hole", "R": "own_face"}
    D, T, L, H, B, C, W, R, up = (v * one for v in (own_wide, own_thick, own_long, own_hub, own_bore, own_circle, own_hole, own_face, own_high))
    N = own_holes
elif metric:
    names = {}
    D, T1, T2, T5, L, H, B, C, N, W, R = MM[size.split()[1]]
    T = T5 if blind else T1 if plate else T2
    D, T, L, H, B, C, W, R = (v / 25.4 for v in (D, T, L, H, B, C, W, R))
    up = (2 if int(size.split()[1]) <= 32 else 3) / 25.4                  # it counts as part of the thickness
else:
    names = {}
    D, T, L, H, B, C, N, W, R = INCH[size.split()[0]]
    T, L, up = T + 0.06, L + 0.06, 0.06                       # here it comes on top of the table's thickness
if bolts == "own":
    names.update(C="hole_circle", N="hole_count", W="hole_wide")
    C, N, W = hole_circle * bolt_one, hole_count, hole_wide * bolt_one
if face == "flat":
    up = 0 if own or metric else up
    if not own and not metric:
        T, L, up = T - 0.06, L - 0.06, 0                      # and is left out
hub = not blind and not plate
at = lambda k: names.get(k, "size")          # noqa: E731


def said(v, k=""):
    """a length as the one at this field is typed"""
    mm = bolt_one < 1 if at(k).startswith("hole_") else one < 1 if own else metric
    return f"{v * 25.4:.4g} mm" if mm else f"{v:.4g} in"



# ---------------------------------------------------------------- whether it goes together
need(0 < D <= 12, "up to 12 in (305 mm)", at("D"))
need(0.15 <= T <= 3, f"from {said(0.15)} to {said(3)}", at("T"))
need(int(N) == N and 2 <= N <= 24, "a whole number from 2 to 24", at("N"))
N = int(N)
need(W >= 0.125, "too small to drill: at least 1/8 in (3.2 mm)", at("W"))
need(C + W <= D - 0.1, f"the holes run out of the edge: at most {said(D - W - 0.1, 'C')} for this hole", at("C"))
need(C * sin(pi / N) >= W + 0.06, "the holes run into one another: fewer, or smaller", at("N"))
inside = 0 if blind else B
if not blind:
    need(B >= 0.25, "at least 1/4 in (6.4 mm)", at("B"))
    need(B <= D - 0.5, "nothing is left of the flange", at("B"))
if hub:
    need(H >= B + 0.12, f"no wall is left round the bore: at least {said(B + 0.12)}", at("H"))
    need(H + W <= C - 0.02, f"it is in the way of the bolt holes: at most {said(C - W - 0.02)}", at("H"))
    need(T + 0.04 <= L <= T + 3, f"from {said(T + 0.04)} to {said(T + 3)}, or choose a flat plate", at("L"))
if up:
    need(R >= inside + 0.2, f"too little of it is left round the bore: at least {said(inside + 0.2)}", at("R"))
    need(R <= D, "wider than the flange", at("R"))
    need(0.01 <= up <= T - 0.1, f"from {said(0.01)} to {said(T - 0.1)}", "own_high" if own else "size")
need(C - W >= inside + 0.1, f"the holes run into the bore: at least {said(inside + W + 0.1, 'C')} for this hole", at("C"))

# ---------------------------------------------------------------- the shape: the hub on top, the face for the gasket underneath
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
high = L if hub else T                              # from the hub's end to the gasket
part = Pos(0, 0, -high + up) * Cylinder(D / 2, T - up, align=(Align.CENTER, Align.CENTER, Align.MIN))
if hub:
    part += Cylinder(H / 2, high - T / 2, align=TOP)
if up:
    part += Pos(0, 0, -high) * Cylinder(R / 2, up + (T - up) / 2, align=(Align.CENTER, Align.CENTER, Align.MIN))
if not blind:
    part -= Cylinder(B / 2, high, align=TOP)
# (no hole at the top, the sides, or the bottom of the ring: a pipe's flanges stand like that)
part -= PolarLocations(C / 2, N, start_angle=180 / N) * Cylinder(W / 2, high, align=TOP)

if size == "DN 65 PN16" and bolts == "usual":
    say_note("DN 65 PN16 has 8 holes now. Older ones, and some valves, have 4: look at the one it is bolted to.")
if plate and not own and not metric:
    say_note("The standard has class 150 slip-on flanges with a hub only. This plate has their sizes, but bears less.")
if up:
    say_note("A mill leaves the gasket's face smoother than the fine spiral of a lathe: take a soft gasket.")
setup("top", origin="center")
