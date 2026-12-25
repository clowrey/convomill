# Plate with a square, hexagon or spline hole for a drive, a shaft or a nut, its corners cleared for a round cutter; to weld or screw in, or as a loose insert
# block: 1.25 0 0 steel
# gcode
from math import ceil, cos, pi, sin

from build123d import *
from mill import *

units("inch")

# The hole
hole = "square"         # Hole: square | hexagon | spline
typed_in = "inch"       # Lengths are typed in: inch | mm
across = 0.5            # Square or hexagon, across the flats
play = 0.006            # So much wider than that, for it to go in
corners = "cleared"     # Corners: cleared | round, as the cutter leaves them

# Spline, for hole = spline
spline = "6 x 26 x 32"  # Straight sides, teeth x inside x outside, mm: 6 x 11 x 14 | 6 x 13 x 16 | 6 x 16 x 20 | 6 x 18 x 22 | 6 x 21 x 25 | 6 x 23 x 26 | 6 x 23 x 28 | 6 x 26 x 30 | 6 x 26 x 32 | 6 x 28 x 32 | 6 x 28 x 34 | 8 x 32 x 36 | own

# Own spline, for spline = own
spline_teeth = 6        # Teeth
spline_in = 1.169       # Shaft between its teeth, diameter
spline_out = 1.375      # Shaft over its teeth, diameter
spline_wide = 0.34      # A tooth, how wide

# The plate
shape = "round"         # Outside: round | square | hexagon
outside = 0             # Diameter, or across the flats, 0 for the usual
thick = 0.375           # Thickness
bolts = "none"          # Holes round it: none | 3 | 4 | 6
bolt = "1/4"            # For screw: #8 | #10 | 1/4 | 5/16 | 3/8 | M4 | M5 | M6 | M8 | M10

# typed_in is for: across, play, spline_in, spline_out, spline_wide, outside, thick

# How wide a tooth is, mm: ISO 14, the light and the medium row (from its two editions)
TOOTH = {"6 x 11 x 14": 3, "6 x 13 x 16": 3.5, "6 x 16 x 20": 4, "6 x 18 x 22": 5, "6 x 21 x 25": 5, "6 x 23 x 26": 6, "6 x 23 x 28": 6, "6 x 26 x 30": 6, "6 x 26 x 32": 6, "6 x 28 x 32": 7, "6 x 28 x 34": 7, "8 x 32 x 36": 6}
one, said, step = typed(typed_in, by=across if hole != "spline" else spline_out if spline == "own" else thick)
T, P = thick * one, play * one
need(0.06 <= T <= 1.5, f"from {said(0.06)} to {said(1.5)}", "thick")
need(0 <= P <= 0.06, f"from 0 to {said(0.06)}", "play")
clear = corners == "cleared"
MILLS = [1 / 16, 3 / 32, 1 / 8, 3 / 16, 1 / 4, 5 / 16, 3 / 8]          # end mills; a stout one goes no deeper than four times its diameter


def cutter(most, field):
    """how round a corner gets: by a cutter no wider than most, with a little over so that it goes round and doesn't stand still in it"""
    good = [d for d in MILLS if d <= most]
    need(good and 6 * good[-1] >= T, f"too thick for a corner so small: an end mill for it reaches {said(6 * good[-1] if good else 0)}", field)
    return next((d for d in good if 4 * d >= T), good[-1]) * 0.525


if hole == "spline":
    if spline == "own":
        N, d, D, B = int(spline_teeth), spline_in * one, spline_out * one, spline_wide * one
        need(N == spline_teeth and 3 <= N <= 16, "a whole number from 3 to 16", "spline_teeth")
        need(0.3 <= D <= 6, f"from {said(0.3)} to {said(6)}", "spline_out")
        need(0.6 * D <= d <= 0.97 * D, f"from {said(0.6 * D)} to {said(0.97 * D)}", "spline_in")
        need(0 < B <= 0.75 * d * sin(pi / N), f"the teeth would touch each other: at most {said(0.75 * d * sin(pi / N))}", "spline_wide")
    else:
        N, d, D = (float(v) for v in spline.split(" x "))
        N, d, D, B = int(N), d / 25.4, D / 25.4, TOOTH[spline] / 25.4
    # the teeth's sides carry, so they have the play. A slot goes deeper than the tooth by the cutter's round, so that its corners are free
    wide = B + P
    r = cutter(0.9 * wide, "thick")
    far = D / 2 + P / 2 + (r if clear else 0)
    slot = Pos(far / 2, 0) * Rectangle(far, wide)
    slot = fillet(slot.vertices().group_by(Axis.X)[-1], r)
    cut = Circle(d / 2 + P / 2) + [Rot(0, 0, 360 * i / N) * slot for i in range(N)]
    reach = far
    say_note(f"For a shaft {said(D)} over its teeth, {said(d)} between them, with {N} teeth {said(B)} wide." + (f" The slots go {said(r)} deeper than the teeth, so that the cutter's round corners are free." if clear else ""))
else:
    N = 4 if hole == "square" else 6
    A = across * one
    need(0.125 <= A <= 4, f"from {said(0.125)} to {said(4)}", "across")
    w = A + P
    tip = w / 2 / cos(pi / N)                           # from the middle to a corner
    r = cutter(min(0.375, w * (0.3 if N == 4 else 0.2)), "thick")
    lies = 45 if N == 4 else 0                          # its flats along X and Y
    cut = Rot(0, 0, lies) * RegularPolygon(w / 2, N, major_radius=False)
    if clear:
        # a round pocket at every corner that just takes the corner in: the flats lose a little at their ends
        cut += [Pos(v.X * (1 - r / tip), v.Y * (1 - r / tip)) * Circle(r) for v in cut.vertices()]
    else:
        cut = fillet(cut.vertices(), r)
        say_note(f"The corners stay {said(r)} round: what goes in needs its edges taken off by as much.")
    reach = tip
size_to_check("Across the flats" if hole != "spline" else "A slot, how wide", w if hole != "spline" else wide, (0, 0.002))

big, through, head = screw_room(bolt)[:3]
M = 0 if bolts == "none" else int(bolts)
least = 2 * reach + 0.2 + (2 * head + 0.25 if M else 0)
W = outside * one if outside else ceil((2.4 * reach + 0.3 + (2 * head + 0.2 if M else 0)) / step - 1e-6) * step
need(W >= least - 1e-6, f"no wall is left round the hole{' and the screws' if M else ''}: at least {said(least)}", "outside")
need(W <= 12, f"at most {said(12)}", "outside")
body = Circle(W / 2) if shape == "round" else RectangleRounded(W, W, min(0.125, W / 10)) if shape == "square" else RegularPolygon(W / 2, 6, major_radius=False)
part = extrude(body, -T) - extrude(cut, -T)
if M:
    C = W - head - 0.2
    need(C - head >= 2 * reach + 0.08, f"the screws run into the hole: at least {said(2 * reach + 2 * head + 0.3)}", "outside" if outside else "bolt")
    need(C * sin(pi / M) >= head + 0.04, "the screws run into one another: fewer, or smaller", "bolts")
    part -= bolt_circle(C, M, through, T, 90 / M if shape == "square" and M == 4 else 0)
    size_to_check("From one screw to the next, middle to middle", C * sin(pi / M))
part = part.solids()[0]
break_edges(min(0.01, T / 8))
setup("top", origin="center")
