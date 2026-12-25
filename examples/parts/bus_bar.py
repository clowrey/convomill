# Bus bar or terminal bar in copper or aluminum: from the current or your own section, with holes for its bolts
# block: 0 0 0 copper
# sides
# gcode
from math import ceil

from build123d import *
from mill import *

units("mm")

# Bar
make = "bar"            # Make: bar | corner | terminal bar
metal = "copper"        # Metal: copper | aluminum
size_by = "current"     # Section: current | own

# Current, for size_by = current
amps = 200              # Amperes, all the time
bars = "inch"           # Bars as they are sold in: inch | mm

# Own section, for size_by = own
own_wide = 25           # Width
own_thick = 6           # Thickness

# Length
typed_in = "mm"         # Lengths are typed in: mm | inch
long = 150              # Length

# Corner, for make = corner
long_too = 100          # Its other leg

# Bolts
bolt = "usual"          # Bolts: usual | M5 | M6 | M8 | M10 | M12 | #10-32 | 1/4-20 | 5/16-18 | 3/8-16 | 1/2-13
at_end = 1              # So many at each end
apart = 0               # Apart, 0 for usual

# Threads for the wires, for make = terminal bar
taps = 6                # So many
tap = "M6"              # Thread: M4 | M5 | M6 | M8 | #10-32 | 1/4-20 | 5/16-18

# typed_in is for: own_wide, own_thick, long, long_too, apart
# Amperes at 30 degrees C over 40 degrees C air, 60 Hz, bare copper, lying on edge. The Copper Development Association's table (one source): thickness: {width: amperes}, inches
INCH = {1 / 8: {0.5: 153, 0.75: 215, 1: 270, 1.5: 385, 2: 495, 2.5: 600, 3: 710, 4: 910}, 3 / 16: {0.5: 195, 0.75: 270, 1: 340, 1.5: 480, 2: 610, 2.5: 740, 3: 870, 4: 1100},
        1 / 4: {0.5: 240, 0.75: 320, 1: 400, 1.5: 560, 2: 710, 2.5: 850, 3: 990, 4: 1250, 5: 1500, 6: 1750}, 3 / 8: {0.75: 415, 1: 510, 1.5: 710, 2: 880, 2.5: 1050, 3: 1200, 4: 1500, 5: 1800, 6: 2100},
        1 / 2: {1: 620, 1.5: 830, 2: 1000, 2.5: 1200, 3: 1400, 4: 1700, 5: 2050, 6: 2400}}
# the same at 65 degrees C in 35 degrees C air: DIN 43671 for bare copper (two makers print it) and DIN 43670 for bare aluminum (one): width, thickness, copper, aluminum, mm
MM = [(12, 2, 108, 84), (15, 2, 128, 100), (15, 3, 162, 126), (20, 3, 204, 159), (20, 5, 274, 214), (20, 10, 427, 331), (25, 3, 245, 190), (25, 5, 327, 255), (30, 3, 285, 222), (30, 5, 379, 295), (30, 10, 573, 445), (40, 3, 366, 285), (40, 5, 482, 376), (40, 10, 715, 557),
      (50, 5, 583, 455), (50, 10, 852, 667), (60, 5, 688, 533), (60, 10, 985, 774), (80, 5, 885, 688), (80, 10, 1240, 983), (100, 5, 1080, 846)]
# (aluminum in inches: copper's amperes by 0.78, which is what the two DIN tables stand to each other)
(one, said, _), copper, IN = typed(typed_in), metal == "copper", 25.4
rows = [(w * IN, t * IN, a * (1 if copper else 0.78)) for t, q in INCH.items() for w, a in q.items()] if bars == "inch" else [(w, t, c if copper else a) for w, t, c, a in MM]
if size_by == "current":
    if make == "terminal bar":                       # thick enough for its threads
        rows = [r for r in rows if r[1] >= 0.95 * screw(tap).size and r[0] >= 2 * screw(tap).size + 2] or rows
    most = max(a for _, _, a in rows)
    need(amps > 0, "type how many", "amps")
    need(amps <= most, f"at most {most:.0f} A with one of these bars: put two side by side", "amps")
    wide, thick, carries = min((r for r in rows if r[2] >= amps), key=lambda r: (r[0] * r[1], r[0]))
else:
    wide, thick = own_wide * one, own_thick * one
    need(10 <= wide <= 200, f"from {said(10)} to {said(200)}", "own_wide")
    need(2 <= thick <= min(25, wide), f"from {said(2)} to {said(min(25, wide))}", "own_thick")
    carries = max([a for w, t, a in rows if w <= wide + 0.01 and t <= thick + 0.01], default=0)

# ---------------------------------------------------------------- the bolts: as thick as goes well with the width
if bolt == "usual":
    steps = [(14, "M5"), (19, "M6"), (24, "M8"), (35, "M10"), (999, "M12")] if bars == "mm" or size_by == "own" and made_in(own_wide, typed_in) == "mm" else [(14, "#10-32"), (22, "1/4-20"), (30, "3/8-16"), (999, "1/2-13")]
    bolt = next(b for w, b in steps if wide < w)
q = screw(bolt)
need(wide >= q.hole + 5, f"too thick for a bar {said(wide)} wide", "bolt")
edge = max(1.1 * q.size + 2, min(wide / 2, 1.7 * q.size))          # from a hole's middle to the end
need(1 <= at_end <= 4 and at_end == int(at_end), "from 1 to 4", "at_end")
gap = apart * one or max(2.5 * q.size, 20)
need(gap >= 2 * q.size + 1, f"their washers lie on one another: at least {said(2 * q.size + 1)}", "apart")
long, long_too = long * one, long_too * one
ends = 2 * (edge + (at_end - 1) * gap)               # what both ends take
corner = make == "corner"
need(long <= 600, f"at most {said(600)}", "long")
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
line = [edge + i * gap for i in range(int(at_end))]
if corner:
    least = wide + line[-1] + q.size
    need(long >= least, f"at least {said(ceil(least))}: the bolts need their room beside the corner", "long")
    need(long_too >= least, f"at least {said(ceil(least))}: the bolts need their room beside the corner", "long_too")
    need(long_too <= 400, f"at most {said(400)}", "long_too")
    flat = Polygon((0, 0), (long, 0), (long, wide), (wide, wide), (wide, long_too), (0, long_too), align=None)
    inside = flat.vertices().sort_by_distance((wide, wide))[0]
    flat = fillet(inside, max(6, wide / 5))
    flat = fillet([v for v in flat.vertices() if v.X > long - 0.01 or v.Y > long_too - 0.01], min(3, wide / 8))
    at = [(long - v, wide / 2) for v in line] + [(wide / 2, long_too - v) for v in line]
else:
    least = ends + 2 * q.size
    need(long >= least, f"at least {said(ceil(least))} for its bolts", "long")
    flat = Pos(long / 2, wide / 2) * Rectangle(long, wide)
    at = [(s, wide / 2) for v in line for s in (v, long - v)]
part = extrude(flat, -thick)
for x, y in at:
    part -= Pos(x, y, 0) * Cylinder(q.hole / 2, thick, align=TOP)
if make == "terminal bar":
    t = screw(tap)
    room = long - ends - 2 * q.size
    step = max(2.6 * t.size, 12)
    fit_in = int(room / step) + 1
    need(1 <= taps <= fit_in and taps == int(taps), f"from 1 to {fit_in} go on a bar of this length", "taps")
    need(wide >= 2 * t.size + 2, f"too thick for a bar {said(wide)} wide", "tap")
    need(thick >= 0.75 * t.size, f"the bar is only {said(thick)} thick: a thinner thread, or a thicker bar", "tap")
    step = min(room / max(1, taps - 1), 1.6 * step)
    part -= tapped_hole(tap, at=[(long / 2 + (i - (taps - 1) / 2) * step, wide / 2) for i in range(int(taps))])
    say_note(f"{int(taps)} {tap} threads, {said(step)} apart.")
part = part.solids()[0]
break_edges(0.3 if thick >= 3 else 0.2)
say_note(f"{metal.capitalize()}, {wide / IN:.4g} x {thick / IN:.4g} in." if bars == "inch" and size_by == "current" else f"{metal.capitalize()}, {said(wide)} x {said(thick)}.")
if carries:
    say_note(f"A guide: one bare bar of this section carries about {carries:.0f} A when it may get 30 C warmer than the air ({'Copper Development Association, 40 C air' if bars == 'inch' else 'DIN 43671 and 43670, 35 C air'}). In a closed box it is less.")
say_note(f"Bolts: {bolt}. Where bars meet, the faces have to be flat, bright and clean.")
if not copper:
    say_note("Choose aluminum under Material, too.")
if not corner:
    say_note("Saw the bar to its length first: only its holes and edges are made here.")
setup("top", origin="corner")
