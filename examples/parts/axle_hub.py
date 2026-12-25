# Hub for a kart or cart axle: holds a wheel, a sprocket or a brake disc, by a clamping slit or a key, for 3/4 to 2 in and 20 to 50 mm axles
# block: 0.1 0.05 0.3 aluminum
# sides
# gcode
from math import ceil, floor, pi, sin, sqrt

from build123d import *
from mill import *

units("inch")

# Axle
axle = 1                # Diameter
typed_in = "inch"       # Lengths are typed in: inch | mm
holds = "clamping slit and key"         # Held by: clamping slit and key | clamping slit | key and set screws
keyway = "usual"        # Keyway: usual | own
fit_by = "H8"           # Bore fits: H7 | H8 | F8

# What is bolted to it
pattern = "4 on 2-7/8 in"               # Bolt circle: 4 on 2-7/8 in | 4 on 3.228 in | 6 on 5-1/4 in | 4 on 2-13/16 in | 3 on 2-1/2 in | 4 on 4 in | 4 on 3 in | 3 on 58 mm | 3 on 67 mm | 6 on 114 mm | own
bolts = "threaded"      # Its holes: threaded | for screws right through
pilot = "none"          # Ring that centers it: none | on the hub's side | on the flat side

# Own keyway, for keyway = own
key_wide = 0.25         # Width
key_deep = 0.125        # Depth in the bore's wall

# Own bolt circle, for pattern = own
bolt_count = 6          # How many
bolt_on = 4.5           # Circle, diameter
bolt = "5/16-24"        # Screws: #10-32 | 1/4-20 | 1/4-28 | 5/16-18 | 5/16-24 | 3/8-16 | 3/8-24 | 1/2-20 | M5 | M6 | M8 | M10 | M12

# Size of the ring, for pilot = on the hub's side or on the flat side
pilot_wide = 2.25       # Diameter
pilot_high = 0.125      # Height

# More: Own sizes, 0 for the usual one
long = 0                # Length, all of it
flange_thick = 0        # Flange, thickness
barrel = 0              # Hub, diameter

# typed_in is for: axle, key_wide, key_deep, bolt_on, pilot_wide, pilot_high, long, flange_thick, barrel

one, said, step = typed(typed_in, by=axle)
mm, metric = typed_in == "mm", made_in(axle, typed_in) == "mm"          # (what is usual goes by the axle: 30 mm or 1-1/4 in, whichever unit it is typed in)
D = axle * one
MM = typed("mm")[0]
need(0.625 - 1e-6 <= D <= 2.01, "from 16 to 51 mm" if mm else "from 5/8 to 2 in", "axle")
if pattern == "own":
    N, C, screw = int(bolt_count), bolt_on * one, bolt
    need(N == bolt_count and 2 <= N <= 12, "a whole number from 2 to 12", "bolt_count")
else:
    N, C, screw = bolt_pattern(pattern)          # (BOLT_PATTERNS in machine_parts.py)
at_c = "bolt_on" if pattern == "own" else "pattern"
big, hole = screw_room(screw)[:2]

# ---------------------------------------------------------------- the keyway. Metric kart axles have 8 mm keys, whatever their size, and 1-1/4 in ones 1/4 in keys
clamps, key = "slit" in holds, "key" in holds
wide = deep = 0
if key:
    wide, deep, grub, grub_big = usual_key(min(axle, 30 * MM / one) if metric else axle, typed_in, "axle") if keyway == "usual" else (key_wide * one, key_deep * one, *usual_key(axle, typed_in, "axle")[2:])
    need(0 < wide < 0.6 * D, "too wide for this axle", "key_wide")
    need(0 < deep < 0.3 * D, "too deep for this axle", "key_deep")
inside = D + 2 * deep + (0.2 if key else 0)         # (the keyway goes so much deeper, about, that its corners clear the key)

# ---------------------------------------------------------------- the hub round the axle, with the screw that closes the slit beside the axle, or set screws
pinch = next(s for d, s in ([(20, "M5"), (32, "M6"), (99, "M8")] if metric else [(0.8, "#10-32"), (1.3, "1/4-28"), (1.6, "5/16-24"), (9, "3/8-24")]) if D <= d * (MM if metric else 1) + 1e-6)
p_big, p_hole, p_head = screw_room(pinch)[:3]
slit_for = lambda deep: next(w for w in (0.13, 0.19, 0.255, 0.32, 0.38, 0.51) if 4 * w >= deep or w > 0.5)          # as wide as the end mill has to be that goes so deep          # noqa: E731
beside = max(0.75 * p_big, 0.09)                    # from the slit to the heads' seat
wall = max(0.09, 0.07 * D)                          # what is left at least between the axle and the heads' seat, where it is thinnest
off = max(D / 2 + p_hole / 2 + max(0.04, 0.03 * D), p_head / 2 + sqrt((D / 2 + wall) ** 2 - (slit_for(long * one if long else 0.95 * D) / 2 + beside) ** 2))          # from the axle's middle to that screw's
least = 2 * (off + p_head / 2) - 0.03 if clamps else inside + 2 * max(0.12, 0.8 * grub_big)
HD = barrel * one if barrel else ceil((2 * (off + p_head / 2 + 0.03) if clamps else inside + 2 * max(0.15, 1.1 * grub_big)) / step - 1e-6) * step
need(HD >= least - 1e-6, f"too thin round this axle: at least {said(least)}", "barrel")
need(HD <= 2 * D + 1.5, f"at most {said(2 * D + 1.5)} for this axle", "barrel")

# does the axle go right through, or does it stop at a floor? Where the screws would run into the axle it has to stop
stops = (C - hole) / 2 < inside / 2 + 0.1
eye = min(D - 0.3, C - hole - 0.25) if stops else 0         # the hole in the floor
need(not stops or eye >= 0.3, f"the screws would run into the axle: at least {said(inside + hole + 0.2)} for one of {said(D)}", at_c)
need(not stops or bolts == "threaded", f"the axle is in their way: a circle of {said(inside + hole + 0.2)} or more, or threaded holes", "bolts")
over = (C - hole) / 2 - HD / 2 if bolts == "threaded" else (C - screw_room(screw)[2]) / 2 - HD / 2         # the room between the screws and the hub
need(bolts == "threaded" or over >= 0.02, f"their heads run into the hub: a circle of {said(HD + screw_room(screw)[2] + 0.04)} or more, or threaded holes", "bolts")
FD = max(HD, C + max(2.6 * big, 0.6))
FD = ceil(FD / step - 1e-6) * step
FT = flange_thick * one if flange_thick else max(ceil(max(1.1 * big, 0.05 * FD) / step - 1e-6) * step, 5 * step if not metric else 8 * step)
# where the hub is in the drill's way the threads come from the flat side, and end in the flange: over it they would come out in the hub's side
under = bolts == "threaded" and over < 0.12
blind = 1.2 * big + 0.3 * hole + 0.2                # the flange for that: the thread, what the tap needs under it, and the drill's tip
if under and not flange_thick:
    FT = max(FT, ceil(blind / step - 1e-6) * step)
need(not under or FT >= blind - 1e-6, f"the threads end in it here, as the hub stands over them: at least {said(blind)}", "flange_thick")
need(0.15 <= FT <= 2, f"from {said(0.15)} to {said(2)}", "flange_thick")
need(bolts != "threaded" or FT >= 0.9 * big, f"too thin for a thread of {screw}: at least {said(0.9 * big)}", "flange_thick")
ringed = pilot_high * one if "hub" in pilot else 0      # the ring stands beside the hub, and the screws' heads stay over it
grip = max(0.95 * D, 2 * p_head + 0.3 + ringed + (0 if stops or D < 1.1 or C > HD + 2 else FT)) if clamps else max(1.25 * D, 2.6 * grub_big + 0.3)          # what the axle is held by
HL = long * one if long else ceil((grip + (FT if stops else 0)) / (2 * step) - 1e-6) * 2 * step
if key and not long:                                # no longer than an end mill for the keyway reaches
    HL = min(HL, floor(key_reach(wide) / step + 1e-6) * step + (FT if stops else 0))
high = HL - FT                                      # the hub over the flange
need(high - ringed >= (p_head if clamps else 1.6 * grub_big) + 0.12, f"too short for the {pinch if clamps else grub} screws beside the flange: at least {said(FT + ringed + (p_head if clamps else 1.6 * grub_big) + 0.12)}", "long" if long or not ringed else "pilot_high")
need(HL <= 2.2 * D + 1 + (FT if stops else 0), f"too long to bore: at most {said(2.2 * D + 1 + (FT if stops else 0))} for this axle", "long")
apart = C * sin(pi / N)
need(apart >= hole + 0.1, "the screws run into one another: fewer, or a bigger circle", "bolt_count" if pattern == "own" else "pattern")

# ---------------------------------------------------------------- the shape: the flange under it, X0 Y0 in the axle's middle
TOP, IN = (Align.CENTER, Align.CENTER, Align.MAX), (Align.CENTER, Align.CENTER, Align.MIN)
flat = -HL
part = Pos(0, 0, flat) * Cylinder(FD / 2, FT, align=IN) + Cylinder(HD / 2, HL - FT / 2, align=TOP)
if pilot != "none":
    PD, PH = pilot_wide * one, pilot_high * one
    up = "hub" in pilot
    need(0.03 <= PH <= 0.5, f"from {said(0.03)} to {said(0.5)}", "pilot_high")
    need(PD <= C - (hole if bolts == "threaded" or not up else screw_room(screw)[2]) - 0.04, f"it runs into the screws: at most {said(C - hole - 0.04)}", "pilot_wide")
    need(not up or PD >= HD + 0.1, f"the hub is {said(HD)} wide, and it goes round that: at least {said(HD + 0.1)}, or none, as the hub centers it too", "pilot_wide")
    need(up or PD >= (eye if stops else inside) + 0.25, f"no wall is left round the axle: at least {said((eye if stops else inside) + 0.25)}", "pilot_wide")
    part += (Pos(0, 0, flat + FT) if up else Pos(0, 0, flat - PH)) * Cylinder(PD / 2, PH, align=IN)
    flat -= 0 if up else PH
    hold_size("boss", PD, "h8")
# the slit is at +Y, the key opposite it, and the screws of the bolt circle to either side of the slit
room = key_room(wide, high if stops else -flat, "long" if long else "holds") if key else 0
need(not key or D / 2 + deep + room + 0.08 <= HD / 2, f"no wall is left behind the keyway: at least {said(D + 2 * (deep + room + 0.08))}", "barrel")
first = (90 if clamps else 270) + 180 / N
# (where the screws lie over the axle none may come out in the keyway: with an odd number of them it lies between the two beside that place)
key_at = 90 + 360 * round(N / 2) / N if clamps and stops else 270
part -= keyed_bore(D, high if stops else -flat, fit_by, wide, deep, angle=key_at, room=room)
if stops:
    part -= Cylinder(eye / 2, -flat, align=TOP)
if bolts == "threaded":
    part -= tapped_hole(screw, at=around(C, N, first, flat if under else -high), depth=1.2 * big if under else None, face="-Z" if under else "+Z")
else:
    part -= bolt_circle(C, N, hole, -flat, first)
# (beside a flange that stands far out only one: what cuts the seat of a lower one's head would run into the flange)
screws = 2 if high - ringed >= 2 * p_head + 0.27 and FD - HD < 2.2 else 1
if clamps:
    slit = slit_for(high if stops else HL)
    seat = slit / 2 + beside                            # from the slit's middle to the heads' seat
    part -= Pos(0, 0, 0 if stops else 1) * Box(slit, FD, high if stops else HL + 3, align=(Align.CENTER, Align.MIN, Align.MAX))
    for i in range(screws):
        # (two of them as far from the flange as they can be: it is in the way of whatever cuts their heads' seats)
        z = -(high - ringed) / 2 if screws == 1 else -(p_head / 2 + 0.08 + (p_head + 0.13) * i)
        across = Pos(0, off, z) * Rot(0, 90, 0)
        part -= across * Cylinder(p_hole / 2, HD, align=IN)
        part -= across * Pos(0, 0, seat) * Cylinder(p_head / 2, HD, align=IN)
        part -= tapped_hole(pinch, at=(-slit / 2, off, z), face="+X")
    reach = f"{ceil((seat + 2 * p_big) / (5 * MM) - 1e-6) * 5} mm" if metric else f"{ceil((seat + 2 * p_big) / 0.125 - 1e-6) * 0.125:g} in"
    say_note(f"The slit is closed by {screws} socket head screw{'s' if screws > 1 else ''} {pinch}, {reach} long.")
else:
    # one over the key, one a quarter round from it
    for face, x, y in [("-Y", 0, -HD / 2), ("+X", HD / 2, 0)]:
        part -= tapped_hole(grub, at=(x, y, -(high - ringed) / 2), face=face, depth=HD / 2 - D / 4, drill_depth=HD / 2 - D / 4, tip=False)
    say_note(f"Two set screws {grub}: one on the key, one on the axle.")
part = part.solids()[0]
if stops:
    say_note(f"The bolt circle lies over the axle, so the axle ends {said(FT)} before the flat side: it goes {said(high)} into the hub.")
if key and metric and keyway == "usual" and D >= 30 * MM - 1e-6:
    say_note("Metric kart axles have 8 mm keys. Some have 6 mm ones: measure yours, and choose own.")
size_to_check(f"{'From one screw to the next' if N > 2 else 'Between the screws'}, middle to middle", apart)
break_edges(0.015)
setup("top", origin="center")
