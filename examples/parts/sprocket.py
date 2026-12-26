# Sprocket for any usual roller chain, inch or metric: teeth, bore, keyway, hub, holes. 9 to 60 teeth
# block: 0.1 0.05 0.3 aluminum
# sides
# gcode
from math import asin, atan2, ceil, cos, degrees, floor, hypot, pi, radians, sin, sqrt, tan

from build123d import *
from mill import *

units("inch")

# Teeth
chain = "40"            # Chain: 25 | 35 | 40 | 41 | 50 | 60 | 80 | 100 | 04B | 05B | 06B | 08B | 10B | 12B | 16B | 20B | own
teeth = 20              # How many
bevel = True            # Sides bevelled, as the standard has it

# Bore
bore_in = "inch"        # Bore, hub and holes are typed in: inch | mm
bore = 0.625            # Diameter
bore_fit = "H7"         # Fit: H7 | H8 | F7 | as it comes
keyway = "usual"        # Keyway: usual | none | own
screws = "none"         # Set screws: none | over the key | over the key and at 90 degrees

# Hub
hub = "usual"           # Hub on one side: usual | none | own

# Holes between hub and teeth
holes = "usual"         # Holes: usual | none | own | bolt circle

# Own keyway, for keyway = own
key_wide = 0.1875       # Width
key_deep = 0.09375      # Depth in the bore's wall

# Own hub, for hub = own
hub_wide = 1.5          # Diameter
hub_long = 1            # Length, with the teeth

# Size of the holes, for holes = own or bolt circle
hole_count = 5          # How many
hole_wide = 0.375       # Diameter
hole_circle = 2         # Circle, diameter

# Own chain, for chain = own
own_pitch = 0.5         # Pitch, inches
own_roller = 0.312      # Rollers, diameter, inches
own_thick = 0.284       # Teeth, thickness, inches

# bore_in is for: bore, key_wide, key_deep, hub_wide, hub_long, hole_wide, hole_circle

# Pitch, roller, thickness of the teeth for one strand, height of the chain's inner plates: as the standards and the makers' tables have them
INCH = {"25": (0.25, 0.13, 0.11, 0.237), "35": (0.375, 0.2, 0.168, 0.356), "40": (0.5, 0.312, 0.284, 0.475), "41": (0.5, 0.306, 0.227, 0.383),
        "50": (0.625, 0.4, 0.343, 0.594), "60": (0.75, 0.469, 0.459, 0.712), "80": (1, 0.625, 0.575, 0.95), "100": (1.25, 0.75, 0.692, 1.187)}
MM = {"04B": (6, 4, 2.6, 5), "05B": (8, 5, 2.8, 7.11), "06B": (9.525, 6.35, 5.3, 8.26), "08B": (12.7, 8.51, 7.2, 11.81),
      "10B": (15.875, 10.16, 9.1, 14.73), "12B": (19.05, 12.07, 11.1, 16.13), "16B": (25.4, 15.88, 16.2, 21.08), "20B": (31.75, 19.05, 18.5, 26.42)}
metric = chain in MM
if chain == "own":
    pitch, roller, thick, plate = own_pitch, own_roller, own_thick, 0.95 * own_pitch
    need(0.38 * pitch <= roller <= 0.68 * pitch, f"from {0.38 * pitch:.3f} to {0.68 * pitch:.3f} in for this pitch: with others no teeth are left", "own_roller")
    need(0.02 < thick < 1.2 * pitch, "no thickness for teeth of this pitch", "own_thick")
else:
    pitch, roller, thick, plate = [v / 25.4 for v in MM[chain]] if metric else INCH[chain]
n = int(teeth)
need(9 <= n <= 60 and n == teeth, "a whole number from 9 to 60", "teeth")

around = pitch / 2 / sin(pi / n)                    # radius of the circle the rollers lie on
root = around - roller / 2                          # and of the bottom of the gaps
most = 2 * (around * cos(pi / n)) - 1.04 * plate - 0.03          # the widest hub that the chain's plates pass

# ---------------------------------------------------------------- what is typed, in inches, and whether it goes together
mm = bore_in == "mm"
one = typed(bore_in)[0]
said = lambda v: f"{v / one:.3g} mm" if mm else f"{v:.3f} in"          # noqa: E731
D = bore * one
# the usual keyway, and the set screws that go with it: up to this bore, width, depth in the hub, screw, how wide that is
need(bore > 0, "type how wide it is", "bore")
keys, row, of = key_for(bore, bore_in)              # by the bore: 20 mm or 3/4 in, whichever unit it is typed in; of: one of that table in inches
metric_bore, least = of < 1, 6 / 25.4 if of < 1 else 0.3125
need(row or keyway == "own", f"there is no usual keyway for so wide a bore: up to {f'{keys[-1][0] * of / one:.4g} ' + ('mm' if mm else 'in')}. Choose none or own", "bore")
need(keyway != "usual" or D >= least - 1e-6, f"there is no usual keyway for so small a bore: from {f'{least / one:.4g} ' + ('mm' if mm else 'in')}. Choose none or own", "bore")
wide, deep = (0, 0) if keyway == "none" else (key_wide * one, key_deep * one) if keyway == "own" else (row[1] * of, row[2] * of)
need(keyway != "own" or 0 < wide < 0.7 * D, "too wide for this bore", "key_wide")
need(keyway != "own" or 0 < deep < 0.5 * D, "too deep for this bore", "key_deep")
wall = max(0.07, D / 10)                            # what stays round the bore, at least: as in the makers' tables of the biggest bores
inside = D + 2 * deep                               # the bore with its keyway
widest = 2 * root if hub == "none" else most        # what it has to stay in
# the biggest bore that has room, each with its usual keyway
fits = lambda k: min(widest - 2 * k - 0.14, (widest - 2 * k) / 1.2)          # noqa: E731
best = max([min(r[0] * of, fits(r[2] * of)) for r in keys]) if keyway == "usual" else fits(deep)
need(inside + 2 * wall <= widest + 1e-6, f"too big for {n} teeth of this chain{' without a hub' if hub == 'none' else ''}: at most {said(floor(best / one * 100) / 100 * one)}{' with its keyway' if deep else ''}", "bore")

step = 5 / 25.4 if metric_bore else 0.125                    # hubs go up in these steps
if hub == "none":
    HD, HL = 0, thick
elif hub == "own":
    HD, HL = hub_wide * one, hub_long * one
    need(HD <= most + 1e-6, f"the chain's plates would run on it: at most {said(most)} for this chain and {n} teeth", "hub_wide")
    need(HD >= inside + 2 * wall - 1e-6, f"no wall is left round the bore: at least {said(inside + 2 * wall)}", "hub_wide")
    need(HL >= thick + 0.04, f"the teeth alone are {said(thick)} thick: more than that, or choose no hub", "hub_long")
    need(HL <= 6 * D + thick, "too long for this bore", "hub_long")
    need(not deep or wide > 0.1 or HL <= 2.2 * D, f"so narrow a keyway is broached in a hub this long: at most {said(2.2 * D)}, or choose no keyway", "hub_long")
else:
    more = next((w for d, w in [(0.875, (0.5, 0.6875)), (1.25, (0.5, 0.75)), (1.375, (0.625, 0.9375)), (1.75, (0.75, 1.125)), (2.25, (1, 1.5)), (2.75, (1.25, 1.875))] if D <= d + 1e-6), (1.5, 2.25))
    more = max(more[screws != "none"], 0) if D > 0.5 else (0.375, 0.5)[screws != "none"]
    HD = min(ceil((D + more) / step - 1e-6) * step, floor(most / step + 1e-6) * step)
    if HD < inside + 2 * wall:
        HD = most
    HL = ceil(max(1.25 * D, thick + 0.2) / step - 1e-6) * step          # about as long as makers have them for such a bore
high = HL - thick                                   # the hub over the teeth

bevel_in, bevel_down, bevel_round = 0.5 * pitch, 0.125 * pitch, 1.0625 * pitch          # inwards from the tips, down at the tips, the radius from one to the other
bevel_down = min(bevel_down, 0.35 * thick)
bevel_in = sqrt(2 * bevel_round * bevel_down - bevel_down ** 2)

# holes: in the flat ring between the hub (or the bore) and the bevel
inner, outer = max(HD, inside) / 2, root - 0.06 * pitch - (0 if not bevel else 0.02)
free = outer - inner
if holes == "usual":
    HN = 6 if n > 40 else 5
    HW = min(floor(0.55 * free * 16) / 16, 2)
    HC = inner + outer
    HW = min(HW, floor(16 * (HC * sin(pi / HN) - 0.4 * HW)) / 16)
    if HW < 0.25 or free < 0.45:
        HN = 0                                      # no room: none
elif holes == "none":
    HN = 0
else:
    HN, HW, HC = int(hole_count), hole_wide * one, hole_circle * one
    need(HN == hole_count and 1 <= HN <= 24, "a whole number from 1 to 24", "hole_count")
    need(HW > 0, "type how wide they are", "hole_wide")
    need((HC + HW) / 2 <= outer + 1e-6, f"the holes run into the teeth: at most {said(2 * outer - HW)} for this hole", "hole_circle")
    need((HC - HW) / 2 >= inner + 0.04, f"the holes run into the {'hub' if HD else 'bore'}: at least {said(2 * inner + HW + 0.08)} for this hole", "hole_circle")
    need(HN == 1 or HC * sin(pi / HN) >= HW + 0.04, "the holes run into one another: fewer, or smaller", "hole_count")
if screws != "none":
    need(HD, "they need a hub", "screws")
    need(row, "there is no usual screw for so wide a bore", "screws")
    screw, big = row[3], row[4] * of
    need(high >= big + 0.1, f"the hub is too short for a {screw} screw: at least {said(thick + big + 0.1)} long", "screws")
    need((HD - inside) / 2 >= 0.6 * big, f"the hub's wall is too thin for a {screw} screw", "screws")

# ---------------------------------------------------------------- the teeth
turn = lambda p, a: (p[0] * cos(a) - p[1] * sin(a), p[0] * sin(a) + p[1] * cos(a))          # noqa: E731
at = lambda c, r, a: (c[0] + r * cos(radians(a)), c[1] + r * sin(radians(a)))          # noqa: E731


def meets(c, r, a, b, tip):
    """where an arc round c, from the angle a to b, comes to the tips' circle: the angle"""
    for _ in range(60):
        m = (a + b) / 2
        a, b = (m, b) if hypot(*at(c, r, m)) < tip else (a, m)
    return (a + b) / 2


# Half a gap, its middle on X and a roller's middle at (around, 0): arcs (middle, radius, from, to), angles in degrees, and straight pieces (None, to)
if metric:
    # ISO 606: the seat and one round flank, a quarter of the way from the smallest gap that it allows to the largest
    r = roller * 25.4
    seat = (0.505 * r + 0.25 * 0.069 * r ** (1 / 3)) / 25.4
    half = (135 - 90 / n) / 2
    flank = 0.75 * 0.12 * roller * (n + 2) + 0.25 * 0.008 * roller * (n * n + 180)
    tip = around + (0.6 * (1 - 1.6 / n) * pitch + 0.4 * 1.25 * pitch - roller) / 2          # between the least and the most, too
    c = at((around, 0), seat + flank, 180 - half)
    while atan2(*reversed(at(c, flank, meets(c, flank, -half, 90, tip)))) > pi / n - 0.04 * pitch / tip:
        tip -= 0.002 * pitch                        # a tooth keeps a flat tip
    gap = [((around, 0), seat, 180, 180 - half), (c, flank, -half, meets(c, flank, -half, 90, tip))]
else:
    # ASME B29.1: the seat, the working curve, a short straight piece, the topping curve
    A, B, C = 35 + 60 / n, 18 - 56 / n, 17 - 64 / n
    seat = 0.5025 * roller + 0.0015
    work = 1.3025 * roller + 0.0015
    top = roller * (0.8 * cos(radians(B)) + 1.4 * cos(radians(C)) - 1.3025) - 0.0015
    tip = pitch * (0.6 + 1 / tan(pi / n)) / 2
    c1 = at((around, 0), 0.8 * roller, A - 90)
    c2 = at((around, 0), 1.4 * roller, 90 + 180 / n)
    end = B - A - 90 + 180
    gap = [((around, 0), seat, 180, 90 + A), (c1, work, 90 + A, 90 + A - B), (c2, top, A - B - 90, meets(c2, top, A - B - 90, 90, tip))]


def rim(k=n):
    """all round, or the first k gaps of it, as edges"""
    half, last = [], None
    for c, r, a, b in gap:
        p, m, q = at(c, r, a), at(c, r, (a + b) / 2), at(c, r, b)
        if last and hypot(p[0] - last[0], p[1] - last[1]) > 1e-6:
            half.append((last, p))
        half.append((p, m, q))
        last = q
    flip = lambda p: (p[0], -p[1])          # noqa: E731
    one_gap = [tuple(flip(p) for p in reversed(e)) for e in reversed(half)] + half
    out, first = [], flip(last)
    for i in range(k):
        t = 2 * pi * i / n
        out += [tuple(turn(p, t) for p in e) for e in one_gap]
        out.append((turn(last, t), turn((tip, 0), t + pi / n), turn(first, t + 2 * pi / n)))
    return [ThreePointArc(*e) if len(e) == 3 else Line(*e) for e in out]


need(chain != "own" or make_face(Wire(rim())).is_valid, "no teeth can be drawn with these: rollers nearer to 5/8 of the pitch", "own_roller")
BOTTOM = (Align.CENTER, Align.CENTER, Align.MIN)
if not bevel:
    part = Pos(0, 0, -HL) * extrude(make_face(Wire(rim())), thick)
else:
    # the sides of the teeth fall away to the tips, so that the chain's inner links slide on
    x0, x1, z0, z1 = tip - bevel_in, tip + 0.0, -HL, -high
    s = asin(bevel_in / bevel_round) / 2
    mid = lambda z, up: (x0 + bevel_round * sin(s), z + up * bevel_round * (1 - cos(s)))          # noqa: E731
    disc = Polyline((0, z0), (x0, z0)) + ThreePointArc((x0, z0), mid(z0, 1), (x1, z0 + bevel_down)) + Line((x1, z0 + bevel_down), (x1, z1 - bevel_down)) + ThreePointArc((x1, z1 - bevel_down), mid(z1, -1), (x0, z1)) + Polyline((x0, z1), (0, z1), (0, z0))
    # (one gap with half a tooth on either side, and that all round: the bevel cut on all teeth at once takes three times as long)
    low, es, t = 0.7 * around - 0.35 * roller, rim(1), pi / n
    first, last = es[0] @ 0, es[-1] @ 1
    inner = lambda p: (low * p.X / hypot(p.X, p.Y), low * p.Y / hypot(p.X, p.Y))          # noqa: E731
    way = atan2(first.Y, first.X) + t
    piece = make_face(Wire([*es, Line(last, inner(last)), ThreePointArc(inner(last), (low * cos(way), low * sin(way)), inner(first)), Line(inner(first), first)]))
    piece = Pos(0, 0, -HL) * extrude(piece, thick) & Rot(0, 0, 180) * revolve(Plane.XZ * make_face(disc), Axis.Z)
    part = Pos(0, 0, -HL) * Cylinder(low, thick, align=BOTTOM) + [Rot(0, 0, 360 * i / n) * piece for i in range(n)]

# ---------------------------------------------------------------- hub, bore, keyway, holes
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
if HD:
    part += Cylinder(HD / 2, high + thick / 2, align=TOP)
part -= Cylinder(D / 2, HL, align=TOP)
if bore_fit != "as it comes":
    hold_size("hole", D, bore_fit)
if deep:
    # its corners stay as round as the cutter: file them, or round the key. A longer bore takes a thicker one
    mills = [r for r in (0.048, 0.064, 0.0795, 0.0955, 0.1265) if r <= min(0.42 * wide, 0.8 * deep)] or [min(0.34 * wide, 0.8 * deep)]
    slot = Pos(D / 4 + deep / 2, 0) * Rectangle(D / 2 + deep, wide)
    slot = fillet(slot.vertices().group_by(Axis.X)[-1], next((r for r in mills if r > 0.05 and 15 * r >= HL + 0.03), mills[-1]))
    part -= extrude(slot, -HL)
if HN:
    part -= PolarLocations(HC / 2, HN) * Cylinder(HW / 2, HL, align=TOP)
if screws != "none":
    for face, x, y in [("+X", HD / 2, 0), ("+Y", 0, HD / 2)][:2 if "90" in screws else 1]:
        part -= tapped_hole(screw, at=(x, y, -high / 2), face=face, depth=HD / 2 - D / 4, drill_depth=HD / 2 - D / 4, tip=False)
part = part.solids()[0] if isinstance(part, ShapeList) or len(part.solids()) == 1 else part

setup("top", origin="center")
