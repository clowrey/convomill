# Housing for a ball bearing, 608 and 6000 to 6206: a square or round flange, or a pillow block, with its fit, holding ring and screws
# block: 3 1.3 8 aluminum
# sides
# gcode
from math import ceil, sqrt

from build123d import *
from mill import *

units("mm")

# Bearing
bearing = "6202"        # Bearing: 608 | 6000 | 6001 | 6002 | 6003 | 6004 | 6005 | 6006 | 6200 | 6201 | 6202 | 6203 | 6204 | 6205 | 6206 | own
sits = "slides in by hand"              # How it sits: slides in by hand | light press | pressed in
ring = "from 35 mm outside on"          # Groove for a holding ring in front of it: from 35 mm outside on | yes | no

# Housing
make = "square flange"  # Make: square flange | round flange | pillow block
heads = "sunk"          # Screw heads: sunk | on top
sizes = "usual"         # Its sizes: usual | own

# Own sizes, for sizes = own
typed_in = "mm"         # Lengths are typed in: mm | inch
own_wide = 60           # Side, diameter, or length of the foot
own_thick = 20          # Thickness, along the shaft
own_apart = 45          # Screws, apart; on a round flange their circle
own_high = 30           # Pillow block: middle of the shaft over its foot

# Own bearing, for bearing = own
b_out = 35              # Outside diameter, mm
b_wide = 11             # Width, mm
b_under = 30            # Hole behind it, mm

# As the makers have them, mm: shaft, outside, width, the biggest hole behind it that still holds its outer ring; the groove for a DIN 472 ring: diameter, width, from the edge at least
BALL = {"608": (8, 22, 7, 20, 23, 1.1, 1.5), "6000": (10, 26, 8, 24, 27.2, 1.3, 1.8), "6001": (12, 28, 8, 26, 29.4, 1.3, 2.1), "6002": (15, 32, 9, 30, 33.7, 1.3, 2.6), "6003": (17, 35, 10, 33, 37, 1.6, 3),
        "6004": (20, 42, 12, 38, 44.5, 1.85, 3.8), "6005": (25, 47, 12, 43, 49.5, 1.85, 3.8), "6006": (30, 55, 13, 50, 58, 2.15, 4.5), "6200": (10, 30, 9, 25.8, 31.4, 1.3, 2.1), "6201": (12, 32, 10, 27.8, 33.7, 1.3, 2.6),
        "6202": (15, 35, 11, 30.8, 37, 1.6, 3), "6203": (17, 40, 12, 35.8, 42.5, 1.85, 3.8), "6204": (20, 47, 14, 41.4, 49.5, 1.85, 3.8), "6205": (25, 52, 15, 46.4, 55, 2.15, 4.5), "6206": (30, 62, 16, 56, 65, 2.15, 4.5)}
# up to this outside: the screw, the hole it goes through, its head's room across and deep
SCREWS = [(28, "M5", 5.5, 10, 5.4), (42, "M6", 6.6, 11, 6.4), (999, "M8", 9, 15, 8.6)]
own, one = bearing == "own", 25.4 if typed_in == "inch" else 1
said = lambda v: f"{v / one:.4g} in" if one > 1 else f"{v:.4g} mm"          # noqa: E731
if own:
    need(10 <= b_out <= 120, "from 10 to 120 mm", "b_out")
    need(2 <= b_wide <= 40, "from 2 to 40 mm", "b_wide")
    need(3 <= b_under <= b_out - 1.5, f"from 3 mm to {b_out - 1.5:g} mm: something has to hold the bearing", "b_under")
    need(ring != "yes", "the groove is known here for the bearings in the list only: choose no", "ring")
    O, W, under = b_out, b_wide, b_under
else:
    _, O, W, under, groove, groove_wide, edge = BALL[bearing]
    if ring != "no" and groove_wide < 1.58:
        say_note(f"The groove for this bearing's ring is only {groove_wide:g} mm wide: " + ("the usual thinnest key seat cutters (1/16 in) are too thick for it. Look whether you have one that goes in." if ring == "yes" else "too thin for the usual key seat cutters, so it is left out. Press or glue the bearing in, or choose yes if you have such a cutter."))
ring = not own and (ring == "yes" or ring != "no" and groove_wide >= 1.58)
screw, hole, head, sink = next(r[1:] for r in SCREWS if O <= r[0])
sunk, block = heads == "sunk", make == "pillow block"
room = head / 2 + 2                                  # a screw's middle is no nearer to an edge
wall = max(5, round(O / 8))                          # metal round the bearing, and behind it
seat = W + (edge + groove_wide if ring else 0)       # how deep the bearing's bore is
shoulder = max(3, round(O / 14))

# ---------------------------------------------------------------- how big
thick = seat + shoulder
if not block and sunk:
    thick = max(thick, sink + 4)
if block:
    thick = max(thick, head + 5)
thick, foot = ceil(thick), max(8, round(O / 5)) + (sink if sunk and block else 0)
clear = O / 2 + head / 2 + (5 if ring else 3.5)      # how far the screws are from the shaft's middle
if block:
    body = 2 * (O / 2 + wall + (2 if ring else 0))
    apart = ceil((body + head + 8) / 5) * 5
    wide = ceil((apart + 2 * room) / 5) * 5
    up = ceil(O / 2 + max(wall, 8) + 2)
elif make == "round flange":
    apart = ceil(2 * clear)
    wide = ceil((apart + 2 * room) / 5) * 5
else:
    apart = ceil(sqrt(2) * clear)
    wide = ceil(max(apart + 2 * room, O + 2 * wall) / 5) * 5
    apart = min(wide - 2 * room, apart + 4)
if sizes == "own":
    thick, wide, apart, up = own_thick * one, own_wide * one, own_apart * one, own_high * one
    need(thick >= seat + 2, f"nothing is left behind the bearing: at least {said(seat + 2)}", "own_thick")
    need(thick >= (head + 2 if block else sink + 2 if sunk else 5), f"no room for the {screw} screws: at least {said(head + 2 if block else sink + 2 if sunk else 5)}", "own_thick")
    need(thick <= 100, f"at most {said(100)}", "own_thick")
    if block:
        need(up >= O / 2 + 5, f"the bearing comes out at the bottom: at least {said(O / 2 + 5)}", "own_high")
        need(up <= 3 * O, f"at most {said(3 * O)}", "own_high")
        need(apart >= body + head + 4, f"the screws stand in the bearing's body: at least {said(body + head + 4)}", "own_apart")
    else:
        least = 2 * (O / 2 + head / 2 + 1.5) / (1 if make == "round flange" else sqrt(2))
        need(apart >= least, f"the {screw} screws run into the bearing: at least {said(ceil(least * 10) / 10)}", "own_apart")
        need(wide >= O + 8, f"no wall is left round the bearing: at least {said(O + 8)}", "own_wide")
    need(wide >= apart + head + 1, f"the screws run out of the edge: at least {said(apart + head + 1)}", "own_wide")
    need(wide <= 260, f"at most {said(260)}", "own_wide")
    foot = min(foot, up - 1) if block else 0

# ---------------------------------------------------------------- the shape. The shaft stands upright at X0 Y0, the side where the bearing goes in is on top
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
if block:
    side = Pos(0, foot / 2 - up) * Rectangle(wide, foot) + Pos(0, -up / 2) * Rectangle(body, up) + Circle(body / 2)
    corners = [v for v in side.vertices() if abs(abs(v.X) - body / 2) < 0.01 and abs(v.Y - foot + up) < 0.01]
    side = fillet(corners, min(4, (apart - body - head) / 2 - 0.3)) if corners else side          # (as far as the screws' heads leave room)
    side = fillet([v for v in side.vertices() if abs(abs(v.X) - wide / 2) < 0.01 and v.Y > foot - up - 0.01], 2)
    part = extrude(side, -thick)
    for x in (-apart / 2, apart / 2):
        down = Pos(x, foot - up, -thick / 2) * Rot(90, 0, 0)
        part -= down * Cylinder(hole / 2, foot, align=(Align.CENTER, Align.CENTER, Align.MIN))
        if sunk:
            part -= down * Cylinder(head / 2, sink, align=(Align.CENTER, Align.CENTER, Align.MIN))
else:
    part = Cylinder(wide / 2, thick, align=TOP) if make == "round flange" else extrude(RectangleRounded(wide, wide, min(room, wide / 6)), -thick)
    places = PolarLocations(apart / 2, 4, start_angle=45) if make == "round flange" else GridLocations(apart, apart, 2, 2)
    part -= places * Cylinder(hole / 2, thick, align=TOP)
    if sunk:
        part -= places * Cylinder(head / 2, sink, align=TOP)
part -= Cylinder(O / 2, seat, align=TOP)
part -= Cylinder(under / 2, thick, align=TOP)
if ring:
    part -= circlip_groove(O, groove, groove_wide, at=(0, 0, -edge))
part = part.solids()[0]
hold_size("hole", O, {"slides in by hand": "H7", "light press": "K7", "pressed in": "N7"}[sits])
break_edges(0.3)

say_note(f"Four {screw} screws." if not block else f"Two {screw} screws.")
if ring:
    say_note(f"Holding ring: DIN 472, for a {O:g} mm bore.")
setup("top", origin="center")
