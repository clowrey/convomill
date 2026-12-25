# Brake disc for a kart, cart or bike, with holes or slots for cooling and marks that show the wear, or the carrier that joins it to its hub
# block: 1.25 0 0 steel
# gcode
from math import ceil, cos, floor, hypot, pi, radians, sin

from build123d import *
from mill import *

units("inch")

# What it is
make = "brake disc"     # Make: brake disc | carrier between hub and disc
typed_in = "inch"       # Lengths are typed in: inch | mm
pattern = "4 on 2-7/8 in"               # Bolt circle on the hub: 4 on 2-7/8 in | 4 on 3.228 in | 4 on 3 in | 6 on 5-1/4 in | 6 on 114 mm | own

# Brake disc, for make = brake disc
outside = 8             # Outside diameter
thick = 0.1875          # Thickness
pad = 0                 # How wide the pads rub, 0 for the usual
cooling = "holes"       # Cooling: holes | slots | none
wear = 0.02             # Marks as deep as it may wear on a side, 0 for none

# Carrier, for make = carrier between hub and disc
disc_pattern = "6 on 114 mm"            # Bolt circle of the disc: 4 on 3 in | 4 on 4 in | 6 on 5-1/4 in | 6 on 114 mm | own
disc_eye = 3.937        # The disc's hole that it centers, diameter
ring_high = 0.125       # How far it goes into the disc
carrier_thick = 0.375   # Thickness, without that

# Own bolt circle on the hub, for pattern = own
bolt_count = 6          # How many
bolt_on = 3.5           # Circle, diameter
bolt = "5/16"           # Screws: #10 | 1/4 | 5/16 | 3/8 | 1/2 | M5 | M6 | M8 | M10

# Own bolt circle of the disc, for disc_pattern = own
disc_count = 6          # How many
disc_on = 4.5           # Circle, diameter
disc_bolt = "1/4"       # Screws: #10 | 1/4 | 5/16 | 3/8 | M5 | M6 | M8

# More: Hole in the middle
eye = 0                 # Diameter, 0 for the usual
eye_fit = "as it comes" # Fit: as it comes | H8 | H9

# typed_in is for: outside, thick, pad, wear, disc_eye, ring_high, carrier_thick, bolt_on, disc_on, eye

by = outside if make == "brake disc" else carrier_thick          # (what is usual goes by that size: a round one in mm or in inches, whichever unit it is typed in)
one, said, step = typed(typed_in, by=by)
metric = made_in(by, typed_in) == "mm"
N, C, screw = bolt_pattern(pattern) if pattern != "own" else (int(bolt_count), bolt_on * one, bolt)
if pattern == "own":
    need(N == bolt_count and 2 <= N <= 12, "a whole number from 2 to 12", "bolt_count")
hole, head = screw_room(screw)[1:3]
at_c = "bolt_on" if pattern == "own" else "pattern"
disc = make == "brake disc"
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
E = eye * one if eye else floor((C - head - 0.4) / step + 1e-6) * step
need(E >= 0.3, f"no room for a hole in the middle: a circle of {said(head + 0.75)} or more", at_c)
need(E <= C - hole - 0.3, f"it runs into the screws: at most {said(C - hole - 0.3)}", "eye")
need(C * sin(pi / N) >= head + 0.04, "the heads of the screws run into one another: fewer, or a bigger circle", "bolt_count" if pattern == "own" else "pattern")
round_eye = "as it comes" if eye_fit == "as it comes" else eye_fit

if disc:
    R, T = outside * one / 2, thick * one
    need(0.09 <= T <= 0.6, f"from {said(0.09)} to {said(0.6)}: thinner ones, as on bicycles, bend while they are milled, and are cut by laser", "thick")
    free = R - (C + head) / 2                           # from the screws' heads to the edge
    need(2 * R <= 12, f"at most {said(12)}", "outside")
    need(free >= 0.7, f"too little is left for the pads outside the screws: at least {said(C + head + 1.4)}", "outside")
    P = pad * one if pad else min(1.5, floor((free - 0.08) / step + 1e-6) * step)          # the ring that the pads rub on, from the edge inwards
    need(0.5 <= P <= free - 0.05, f"from {said(0.5)} to {said(free - 0.05)} between the screws and the edge", "pad")
    inner = R - P
    part = Cylinder(R, T, align=TOP)
    drilled = []                                        # (radius, angle in degrees, how wide)
    if cooling == "holes":
        # rows that lean back, so that all of the pad's height is swept and no two holes are close
        wide = 0.25 if not metric else 6 / 25.4
        rows = max(2, floor((P - wide - 0.3) / (1.55 * wide)) + 1)
        arms = min(24, floor(2 * pi * (inner + 0.15) / (2.9 * wide)))
        arms -= arms % N if arms >= 2 * N else 0
        lean = 360 / arms / rows
        drilled = [(inner + 0.15 + wide / 2 + (P - 0.3 - wide) * j / (rows - 1), 360 * i / arms + lean * j, wide) for i in range(arms) for j in range(rows)]
        need(P >= 2.6 * wide + 0.3, f"no room for rows of holes: at least {said(2.6 * wide + 0.3)}, or slots, or none", "pad" if pad else "cooling")
        part -= Locations(*[(r * cos(radians(a)), r * sin(radians(a))) for r, a, _w in drilled]) * Cylinder(wide / 2, T, align=TOP)
    elif cooling == "slots":
        wide, long = 0.32 if not metric else 8 / 25.4, P - 0.35
        need(long >= 0.6, f"no room for slots: at least {said(0.95)}, or none", "pad" if pad else "cooling")
        arms = min(18, floor(2 * pi * (inner + 0.18) / (0.85 + wide)))
        arms -= arms % N if arms >= 2 * N else 0
        # each leans by 25 degrees, so that a pad never meets the whole of an edge at once
        for i in range(arms):
            part -= Rot(0, 0, 360 * i / arms) * Pos(R - P / 2, 0) * Rot(0, 0, 25) * extrude(SlotOverall(long, wide), -T)
        drilled = [(R - P / 2, 360 * i / arms + d, wide + 0.1) for i in range(arms) for d in (-2, 0, 2)]
    if wear:
        W, dot = wear * one, 0.25
        need(0.004 <= W <= 0.3 * T, f"from {said(0.004)} to {said(0.3 * T)}", "wear")
        # where there is most room between the holes, three round the disc
        off = lambda r, a: min([hypot(r * cos(radians(a)) - q * cos(radians(b)), r * sin(radians(a)) - q * sin(radians(b))) - w / 2 for q, b, w in drilled] or [9])          # noqa: E731
        best = max(((off(inner + P * f, a), inner + P * f, a) for f in (0.3, 0.4, 0.5, 0.6, 0.7) for a in [v * 0.5 for v in range(0, 121)]), key=lambda q: round(q[0], 3))
        need(best[0] >= dot / 2 + 0.03, "no room for the marks between the holes: 0 for none", "wear")
        pitch = 360 / arms if drilled else 120
        part -= [Pos(best[1] * cos(radians(a)), best[1] * sin(radians(a)), 0) * Cylinder(dot / 2, W, align=TOP) for a in (best[2] + pitch * round(120 * i / pitch) for i in range(3))]
        say_note(f"The three round marks are {said(W)} deep, as much as this side may wear: where one is gone, the disc is worn out. New {said(T)} thick, at least {said(T - 2 * W)} worn on both sides.")
        size_to_check("Thickness, worn out", T - 2 * W)
    say_note(f"Its faces stay as the plate has them: take ground plate {said(T)} thick, or have both faces ground after it is cut. Cold rolled sheet bends when it is cut or gets hot.")
else:
    M, B, screw2 = bolt_pattern(disc_pattern) if disc_pattern != "own" else (int(disc_count), disc_on * one, disc_bolt)
    at_b = "disc_on" if disc_pattern == "own" else "disc_pattern"
    if disc_pattern == "own":
        need(M == disc_count and 2 <= M <= 12, "a whole number from 2 to 12", "disc_count")
    hole2, head2 = screw_room(screw2)[1:3]
    PD, PH, T = disc_eye * one, ring_high * one, (carrier_thick + ring_high) * one
    need(PH == 0 or 0.03 <= PH <= 0.5, f"from {said(0.03)} to {said(0.5)}, or 0 for none", "ring_high")
    need(0.2 <= T - PH <= 1, f"from {said(0.2)} to {said(1)}", "carrier_thick")
    need(B >= C + head + head2 + 0.1, f"the two circles are too close: the disc's needs at least {said(C + head + head2 + 0.1)}", at_b)
    need(not PH or PD <= B - hole2 - 0.08, f"it runs into the disc's screws: at most {said(B - hole2 - 0.08)}", "disc_eye")
    need(not PH or PD >= C + head + 0.08, f"the screws of the hub have no room inside it: at least {said(C + head + 0.08)}", "disc_eye")
    R = ceil((B + max(2 * hole2, hole2 + 0.4)) / step - 1e-6) * step / 2
    need(2 * R <= 12, f"at most {said(12)} outside", at_b)
    part = Pos(0, 0, -PH) * Cylinder(R, T - PH, align=TOP)
    if PH:
        part += Cylinder(PD / 2, T, align=TOP)
        hold_size("boss", PD, "h8")
    part -= bolt_circle(B, M, hole2, T, 90 / M)
    say_note(f"It is bolted to the hub with {N} screws {screw} and carries the disc with {M} screws {screw2}. Take aluminum.")
    size_to_check("From one of the disc's screws to the next, middle to middle", B * sin(pi / M))
part -= bolt_circle(C, N, hole, T, 90)
part -= keyed_bore(E, T, round_eye)
part = part.solids()[0]
size_to_check("From one screw of the hub to the next, middle to middle", C * sin(pi / N))
break_edges(0.01)
setup("top", origin="center")
