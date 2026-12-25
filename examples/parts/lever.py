# Lever, arm or link: two or three bores at any distance and angle, each with its fit, a keyway in the first, the arms pocketed to make it light
# block: 0.1 0.05 0.3 aluminum
# sides
# gcode
from math import ceil, cos, floor, hypot, radians, sin

from build123d import *
from mill import *

units("inch")

# What it is
bores = "three"         # Bores: two | three
typed_in = "inch"       # Lengths are typed in: inch | mm
thick = 0.5             # Thickness
light = "both sides"    # Pockets in the arms: both sides | one side | none

# First bore, where it turns
bore_1 = 0.5            # Diameter
fit_1 = "H7"            # Fit: H7 | H8 | F7 | N7 | as it comes
keyway = "none"         # Keyway: none | usual | own

# Second bore
bore_2 = 0.375          # Diameter
fit_2 = "H7"            # Fit: H7 | H8 | F7 | N7 | as it comes
far_2 = 3               # From the first, middle to middle

# Third bore, for bores = three
bore_3 = 0.375          # Diameter
fit_3 = "H7"            # Fit: H7 | H8 | F7 | N7 | as it comes
far_3 = 2               # From the first, middle to middle
angle = 90              # Angle between the two arms, degrees

# Own keyway, for keyway = own
key_wide = 0.125        # Width
key_deep = 0.0625       # Depth in the bore's wall

# More: Own sizes, 0 for the usual one
round_1 = 0             # Round the first bore, diameter
round_2 = 0             # Round the second bore, diameter
round_3 = 0             # Round the third bore, diameter
rim = 0                 # Rim round a pocket, how wide
web = 0                 # Web between the pockets, how thick
boss_over = 0           # The first bore's boss stands over the arms by

# typed_in is for: thick, bore_1, bore_2, far_2, bore_3, far_3, key_wide, key_deep, round_1, round_2, round_3, rim, web, boss_over

one, said, step = typed(typed_in, by=bore_1)
three, T = bores == "three", thick * one
need(0.15 <= T <= 2, f"from {said(0.15)} to {said(2)}", "thick")
wall = lambda d: ceil((d + max(0.25, 0.7 * d)) / step - 1e-6) * step          # as much round a bore as cast levers have          # noqa: E731
turn = lambda d, a: (d * cos(radians(a)), d * sin(radians(a)))          # noqa: E731

# each bore: where, how wide, how wide the round is about it, its fit, the names of its sizes
key = usual_key(bore_1, typed_in, "bore_1")[:2] if keyway == "usual" else (key_wide * one, key_deep * one) if keyway == "own" else (0, 0)
need(not key[0] or 0 < key[0] < 0.6 * bore_1 * one, "too wide for this bore", "key_wide")
need(not key[1] or key[1] < 0.3 * bore_1 * one, "too deep for this bore", "key_deep")
eyes = [((0, 0), bore_1 * one, round_1 * one if round_1 else wall(bore_1 * one + 2 * key[1]), fit_1, "1"), ((far_2 * one, 0), bore_2 * one, round_2 * one if round_2 else wall(bore_2 * one), fit_2, "2")]
if three:
    need(20 <= angle <= 340, "from 20 to 340 degrees: closer together the two arms are one", "angle")
    eyes.append((turn(far_3 * one, angle), bore_3 * one, round_3 * one if round_3 else wall(bore_3 * one), fit_3, "3"))
for at, d, r, _fit, n in eyes:
    need(0.12 <= d <= 3, f"from {said(0.12)} to {said(3)}", f"bore_{n}")
    need(T <= 6 * d, f"too small to bore through {said(T)}: at least {said(T / 6)}", f"bore_{n}")
    other = next((e for e in eyes if e[4] < n and abs(e[1] - d) < 0.0006 and e[3] != _fit), None)
    need(not other, f"it is as wide as bore {other and other[4]}, which has the fit {other and other[3]}: bores of one size get one fit", f"fit_{n}")
    need(r >= d + (2 * key[1] if n == "1" else 0) + 0.12, f"no wall is left round the bore: at least {said(d + (2 * key[1] if n == '1' else 0) + 0.12)}", f"round_{n}")
    if n != "1":
        need(hypot(*at) >= (r + eyes[0][2]) / 2 + 0.05, f"it runs into the first one: at least {said((r + eyes[0][2]) / 2 + 0.05)}", f"far_{n}")
        need(hypot(*at) <= 16, f"at most {said(16)}", f"far_{n}")
if three:
    need(hypot(eyes[1][0][0] - eyes[2][0][0], eyes[1][0][1] - eyes[2][0][1]) >= (eyes[1][2] + eyes[2][2]) / 2 + 0.05, "the second and the third bore run into one another: a wider angle", "angle")

# ---------------------------------------------------------------- the outline: from each round to the next along both, and round where two arms meet
round_at = lambda at, d: Pos(*at) * Circle(d / 2)          # noqa: E731
arms = [make_hull(round_at(*eyes[0][:1], eyes[0][2]).edges() + round_at(at, r).edges()) for at, _d, r, _f, _n in eyes[1:]]
shape = arms[0]
if three:
    # (rolled out and in again: every inner corner gets round, for a cutter that is stout enough for this thickness)
    r = max(0.2, 0.4 * T)
    shape = offset(offset(arms[0] + arms[1], r), -r)
part = extrude(shape, -T)
over = boss_over * one
if over:
    need(0.02 <= over <= T, f"from {said(0.02)} to {said(T)}, or 0 for none", "boss_over")
    # (a little narrower than the round under it: where the two would run into one another a cutter leaves a wedge)
    boss = eyes[0][2] / 2 - max(0.0625, 0.05 * eyes[0][2])
    need(boss >= eyes[0][1] / 2 + key[1] + 0.06, f"no wall is left in it: more round the first bore, at least {said(eyes[0][1] + 2 * key[1] + 0.3)}", "round_1")
    part += Cylinder(boss, over, align=(Align.CENTER, Align.CENTER, Align.MIN))

# ---------------------------------------------------------------- the pockets: what is left inside the rim, beside the rounds; their corners as round as a stout cutter
if light != "none":
    edge = rim * one if rim else max(0.1, 0.09 * eyes[0][2] + 0.04)
    need(0.05 <= edge <= 0.5, f"from {said(0.05)} to {said(0.5)}", "rim")
    sides = 2 if light == "both sides" else 1
    left = web * one if web else max(0.09, 0.28 * T)
    need(0.05 <= left <= T - 0.04 * sides, f"from {said(0.05)} to {said(T - 0.04 * sides)}", "web" if web else "thick")
    deep = (T - left) / sides
    corner = next((r for r in (0.0675, 0.099, 0.13, 0.193, 0.255) if 9 * r >= deep), 0.255)          # a cutter that goes no deeper than about 4 times its diameter
    # where the cutter's middle may go, and round that as far as it reaches
    way = offset(shape, -(edge + corner))
    for at, _d, r, _f, _n in eyes:
        way -= round_at(at, r + 2 * corner)
    holes = [q for f in way.faces() if f.area > 0.01 for q in offset(f, corner).faces()]
    for q in holes:
        part -= extrude(q, -deep)
        if sides == 2:
            part -= Pos(0, 0, -T) * extrude(q, deep)
    if holes:
        say_note(f"The web between the pockets is {said(left)} thick." if sides == 2 else f"The pockets leave {said(left)} under them.")
    else:
        say_note("The arms are too short or too narrow for pockets: they stay full.")

# ---------------------------------------------------------------- the bores
for at, d, _r, f, n in eyes:
    if n == "1":
        # (the keyway looks away from the arms)
        away = 180 if not three else angle / 2 + 180
        part -= keyed_bore(d, T + over, f, *key, angle=away, top=over)
    else:
        part -= Pos(*at) * keyed_bore(d, T, f)
part = part.solids()[0]
size_to_check("First bore to the second, middle to middle", hypot(*eyes[1][0]), (-0.002, 0.002))
if three:
    size_to_check("First bore to the third, middle to middle", hypot(*eyes[2][0]), (-0.002, 0.002))
    size_to_check("Second bore to the third, middle to middle", hypot(eyes[1][0][0] - eyes[2][0][0], eyes[1][0][1] - eyes[2][0][1]), (-0.003, 0.003))
if "N7" in [e[3] for e in eyes]:
    say_note("N7 is for a bushing or a needle bearing that is pressed in.")
break_edges(min(0.012, 0.02 * T + 0.002))
setup("top", origin="center")
