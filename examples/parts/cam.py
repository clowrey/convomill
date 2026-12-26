# Plate cam for a roller: lift, angles and curve are chosen, or typed as a table, and it says how steeply the roller is pushed
# block: 0.1 0.05 0.3 steel
# sides
# gcode
from math import atan2, ceil, cos, degrees, floor, hypot, pi, radians, sin

from build123d import *
from mill import *

units("inch")

# What the roller does
curve = "cycloidal"     # Curve: cycloidal | harmonic | even speed | own table
lift = 0.5              # Lift
typed_in = "inch"       # Lengths are typed in: inch | mm
turns = "counterclockwise"              # It turns, seen from the top: counterclockwise | clockwise

# When, in degrees, for curve = cycloidal or harmonic or even speed
rises = 90              # It rises for
stays = 60              # Stays up for
falls = 90              # Falls for, the rest of the turn it stays down

# Own table: the lift at each angle, for curve = own table
at_0 = 0                # At 0 degrees
at_30 = 0.05            # At 30
at_60 = 0.2             # At 60
at_90 = 0.4             # At 90
at_120 = 0.5            # At 120
at_150 = 0.5            # At 150
at_180 = 0.45           # At 180
at_210 = 0.3            # At 210
at_240 = 0.15           # At 240
at_270 = 0.05           # At 270
at_300 = 0              # At 300
at_330 = 0              # At 330

# Roller and cam
roller = 0.75           # Roller, diameter
base = 0                # Cam where it is lowest, diameter, 0 for the usual
thick = 0.375           # Thickness
mark = True             # A small hole that shows where the turn begins

# Bore and hub
bore = 0.625            # Diameter
bore_fit = "H7"         # Fit: H7 | H8 | F7 | as it comes
keyway = "usual"        # Keyway: usual | none | own
hub = "with a set screw"                # Hub on one side: with a set screw | without a screw | none

# Own keyway, for keyway = own
key_wide = 0.1875       # Width
key_deep = 0.09375      # Depth in the bore's wall

# Size of the hub, for hub = with a set screw or without a screw
hub_wide = 0            # Diameter, 0 for the usual
hub_long = 0            # Length, with the cam, 0 for the usual

# typed_in is for: lift, at_0, at_30, at_60, at_90, at_120, at_150, at_180, at_210, at_240, at_270, at_300, at_330, roller, base, thick, bore, key_wide, key_deep, hub_wide, hub_long

one, said, step = typed(typed_in, by=bore)
F, T, D = roller * one / 2, thick * one, bore * one
need(0.1 <= F <= 2, f"from {said(0.2)} to {said(4)}", "roller")
need(0.12 <= T <= 2, f"from {said(0.12)} to {said(2)}", "thick")
need(0.2 <= D <= 3, f"from {said(0.2)} to {said(3)}", "bore")

# ---------------------------------------------------------------- how far it is lifted at each angle, and how fast that grows
if curve == "own table":
    ys = [v * one for v in (at_0, at_30, at_60, at_90, at_120, at_150, at_180, at_210, at_240, at_270, at_300, at_330)]
    need(min(ys) >= 0, "lifts are 0 or more", ["at_0", "at_30", "at_60", "at_90", "at_120", "at_150", "at_180", "at_210", "at_240", "at_270", "at_300", "at_330"][ys.index(min(ys))])
    L = max(ys)
    need(L > 0.01, "all of them are nothing: type how far it is lifted", "at_90")
    # a smooth curve through all of them that closes and never goes past them: where the lift stays the same for a while the roller stands still, and it is flat at every highest and lowest place
    n, h = 12, pi / 6
    rise = [(ys[(i + 1) % n] - ys[i]) / h for i in range(n)]
    slope = [2 * a * b / (a + b) if a * b > 0 else 0.0 for a, b in ((rise[i - 1], rise[i]) for i in range(n))]

    def lifted(a):
        """at the angle a, radians: (lift, how fast)"""
        i = int(a % (2 * pi) / h) % n
        t, p, q = a % (2 * pi) - i * h, slope[i], slope[(i + 1) % n]
        b, c = (3 * rise[i] - 2 * p - q) / h, (p + q - 2 * rise[i]) / h ** 2
        return ys[i] + t * (p + t * (b + t * c)), p + t * (2 * b + t * 3 * c)
    knots = [i * h for i in range(13)]
else:
    L = lift * one
    need(0.01 <= L <= 4, f"from {said(0.01)} to {said(4)}", "lift")
    for v, name in ((rises, "rises"), (falls, "falls")):
        need(v >= 15, "at least 15 degrees", name)
    need(stays >= 0, "0 or more", "stays")
    need(rises + stays + falls <= 360, f"the turn has 360 degrees, and these are {rises + stays + falls:g}", "falls")
    A, B, C = radians(rises), radians(rises + stays), radians(rises + stays + falls)
    way = {"cycloidal": lambda u: (u - sin(2 * pi * u) / 2 / pi, 1 - cos(2 * pi * u)), "harmonic": lambda u: ((1 - cos(pi * u)) / 2, pi * sin(pi * u) / 2),
           # a straight climb would jolt at its ends: there it is eased over a tenth of it
           "even speed": lambda u: (u * u / 0.18, u / 0.09) if u < 0.1 else (1 - (1 - u) ** 2 / 0.18, (1 - u) / 0.09) if u > 0.9 else ((u - 0.05) / 0.9, 1 / 0.9)}[curve]

    def lifted(a):
        """at the angle a, radians: (lift, how fast)"""
        a %= 2 * pi
        if a < A:
            y, v = way(a / A)
            return L * y, L * v / A
        if a <= B:
            return L, 0.0
        if a < C:
            y, v = way((C - a) / (C - B))
            return L * y, -L * v / (C - B)
        return 0.0, 0.0
    ends = [0, 0.1 * A, 0.9 * A, A, B, B + 0.1 * (C - B), B + 0.9 * (C - B), C, 2 * pi] if curve == "even speed" else [0, A / 2, A, B, (B + C) / 2, C, 2 * pi]
    knots = [a for i, a in enumerate(ends) if not i or a > ends[i - 1] + 1e-9]

# ---------------------------------------------------------------- how small the cam may be: the roller is pushed no steeper than 30 degrees, and no part of the curve is lost under it
turn = [2 * pi * i / 1440 for i in range(1440)]
steep = lambda r0: max((abs(degrees(atan2(v, r0 + F + y))), a) for a, (y, v) in ((a, lifted(a)) for a in turn))          # noqa: E731


def tightest(r0):
    """the roller's middle goes round the cam: the smallest radius it goes round outwards"""
    at = [((r0 + F + y) * cos(a), (r0 + F + y) * sin(a)) for a, y in ((a, lifted(a)[0]) for a in turn[::4])]
    out = 99.0
    for i in range(len(at)):
        (x0, y0), (x1, y1), (x2, y2) = at[i - 2], at[i - 1], at[i]
        two = (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1)
        if two > 1e-12:
            out = min(out, hypot(x1 - x0, y1 - y0) * hypot(x2 - x1, y2 - y1) * hypot(x2 - x0, y2 - y0) / two / 2)
    return out


wide, deep, screw, big = 0, 0, "", 0
if keyway != "none" or hub == "with a set screw":
    wide, deep, screw, big = usual_key(bore, typed_in, "bore")
if keyway != "usual":
    wide, deep = (0, 0) if keyway == "none" else (key_wide * one, key_deep * one)
    need(keyway == "none" or 0 < wide < 0.6 * D, "too wide for this bore", "key_wide")
    need(keyway == "none" or 0 < deep < 0.3 * D, "too deep for this bore", "key_deep")
HD = 0 if hub == "none" else hub_wide * one if hub_wide else ceil((D + 2 * deep + max(0.3, 0.45 * D, 2 * big if "with a" in hub else 0)) / step - 1e-6) * step
need(not HD or HD >= D + 2 * deep + 0.16, f"no wall is left round the bore: at least {said(D + 2 * deep + 0.16)}", "hub_wide")
least = (HD / 2 + 0.0625 if HD else D / 2 + deep + 0.12)
if base:
    R0 = base * one / 2
    need(R0 >= least, f"too small round this {'hub' if HD else 'bore'}: at least {said(2 * least)}", "base")
else:
    R0 = ceil(2 * least / step - 1e-6) * step / 2
    while R0 < 8 and (steep(R0)[0] > 30 or tightest(R0) < 1.15 * F + 0.02):
        R0 += step / 2
need(R0 + L <= 6, f"too big: the cam gets {said(2 * (R0 + L))} wide for that. Less lift, or more degrees for it", "lift" if curve != "own table" else "at_90")
need(tightest(R0) > 1.02 * F, "the roller is too big: it would not follow the curve where the cam is sharpest. A smaller roller, or a bigger cam", "roller" if not base else "base")
most, where = steep(R0)
if most > 30:
    say_note(f"The roller is pushed {most:.0f} degrees from its way at {degrees(where):.0f} degrees of the turn, and more than 30 can jam its slide. A bigger cam or more degrees for the lift make it less.")
else:
    say_note(f"The roller is pushed at most {most:.0f} degrees from its way, at {degrees(where):.0f} degrees of the turn. Up to 30 is usual.")

# ---------------------------------------------------------------- its edge: where the roller touches it. The cam turns one way, so the curve is laid round it the other way
s = -1 if turns == "counterclockwise" else 1


def edge(a):
    y, v = lifted(a)
    r = R0 + F + y
    k = F / hypot(r, v)                                 # from the roller's middle inwards, square to the way it goes
    x, q = r - k * r, k * v
    return x * cos(a) - q * sin(a), s * (x * sin(a) + q * cos(a))


try:
    outline = curve_face(edge, knots)
except ValueError:
    need(False, "its edge would cross itself where it is steepest: more degrees for the rise and the fall, a smaller roller, or a bigger cam", "base" if base else "roller")
part = extrude(outline, -T)
HL = T
TOP, IN = (Align.CENTER, Align.CENTER, Align.MAX), (Align.CENTER, Align.CENTER, Align.MIN)
if HD:
    HL = hub_long * one if hub_long else ceil(max(1.1 * D, T + (big * 1.8 + 0.1 if "with a" in hub else 0.25)) / step - 1e-6) * step
    need(T + 0.04 <= HL <= 6 * D, f"from {said(T + 0.04)} to {said(6 * D)}", "hub_long")
    need("with a" not in hub or HL - T >= 1.4 * big, f"too short for a {screw} screw: at least {said(T + 1.4 * big)}", "hub_long")
    part = Pos(0, 0, -(HL - T)) * part + Cylinder(HD / 2, HL - T / 2, align=TOP)
# the bore's keyway lies where the turn begins
part -= keyed_bore(D, HL, bore_fit, wide, deep)
if "with a" in hub:
    part -= tapped_hole(screw, at=(HD / 2, 0, -(HL - T) / 2), face="+X", depth=HD / 2 - D / 4, drill_depth=HD / 2 - D / 4, tip=False)
if mark:
    hole = 0.125 if made_in(bore, typed_in) == "inch" else 3 / 25.4
    ring = max(HD / 2, D / 2 + deep)
    if R0 - ring >= 2.2 * hole:
        part -= Pos((R0 + ring) / 2, 0, -(HL - T)) * Cylinder(hole / 2, T, align=TOP)
        say_note("The small hole points at the roller where the turn begins, at 0 degrees.")
    else:
        say_note("The turn begins on the keyway's side." if wide else "No room for the hole that shows where the turn begins: mark it on the side.")
part = part.solids()[0]
ups = [lifted(a)[0] for a in turn]
size_to_check("Cam where it is lowest, from the middle", R0 + min(ups))
size_to_check("Cam where it is highest, from the middle", R0 + max(ups))
size_to_check("Middle of the roller from the cam's, where it is lowest", R0 + F + min(ups))
break_edges(min(0.01, 0.03 * T))
setup("top", origin="center")
