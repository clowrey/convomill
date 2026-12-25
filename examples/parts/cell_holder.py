# Holder for round cells or tubes: 18650, 21700 and others in rows or like honeycomb, with slots for the links and holes for its posts
# block: 3 1.3 6 plastic
# sides
# gcode
from math import ceil, hypot, sqrt

from build123d import *
from mill import *

units("mm")

# Cells
cell = "18650"          # Cells or tubes: 18650 | 21700 | 26650 | 32700 | 4680 | own
rows = 3                # Rows
columns = 5             # In a row
lay = "grid"            # They stand: grid | honeycomb
make = "end plate"      # Make: end plate | plate in the middle

# Own cells, for cell = own
own_in = "mm"           # Typed in: mm | inch
own_across = 25         # Diameter

# Room, mm
play = 0.4              # Play round a cell
between = 1.5           # Wall between them

# Links, mm, for make = end plate
links = "along the rows"                # Slots for links: along the rows | none
link_wide = 8           # Links, width
link_deep = 1           # Slots, depth

# More: Thickness and posts, mm
seat = 8                # Cells stand in it by
lip = 3                 # Under them, end plate
post = "M4"             # Posts at the corners: M3 | M4 | M5 | #6-32 | #8-32 | none

# own_in is for: own_across
# As they are at most with their sleeve, mm. They differ from maker to maker: measure yours
CELLS = {"18650": 18.6, "21700": 21.7, "26650": 26.5, "32700": 32.7, "4680": 46.3}
one = 25.4 if cell == "own" and own_in == "inch" else 1
said = lambda v: f"{v:.4g} mm"          # noqa: E731
d = own_across * one if cell == "own" else CELLS[cell]
need(8 <= d <= 120, f"from {8 / one:.3g} to {120 / one:.3g}", "own_across")
need(0 <= play <= 3, f"from 0 to {said(3)}", "play")
need(0.8 <= between <= 30, f"from {said(0.8)} to {said(30)}: a thinner wall bends away from the cutter", "between")
need(1 <= rows <= 12 and rows == int(rows), "a whole number from 1 to 12", "rows")
need(1 <= columns <= 20 and columns == int(columns), "a whole number from 1 to 20", "columns")
need(rows * columns <= 100, "100 cells at most", "columns")
need(3 <= seat <= 40, f"from {said(3)} to {said(40)}", "seat")
end = make == "end plate"
need(not end or 1.5 <= lip <= 20, f"from {said(1.5)} to {said(20)}", "lip")
D, comb = d + play, lay == "honeycomb"
pitch = D + between
rise = pitch * sqrt(3) / 2 if comb else pitch
at = [((c + (0.5 if comb and r % 2 else 0)) * pitch, r * rise) for r in range(int(rows)) for c in range(int(columns))]
mid = [(max(p[i] for p in at) + min(p[i] for p in at)) / 2 for i in (0, 1)]
at = [(x - mid[0], y - mid[1]) for x, y in at]
half = [max(p[i] for p in at) + D / 2 for i in (0, 1)]

# ---------------------------------------------------------------- the plate: posts in its corners where a cell leaves them room
bolt = None if post == "none" else screw(post)
margin = max(3, between)
if bolt:
    inset = bolt.size + 1.5                          # a post's middle from the two sides
    while min(hypot(half[0] + margin - inset - abs(x), half[1] + margin - inset - abs(y)) for x, y in at) < D / 2 + bolt.hole / 2 + 1.5:
        margin += 0.5
L, W = 2 * (half[0] + margin), 2 * (half[1] + margin)
L, W = ceil(L), ceil(W)
need(L <= 600, f"{said(L)} long: at most {said(600)}", "columns")
need(W <= 400, f"{said(W)} wide: at most {said(400)}", "rows")
slot = end and links != "none"
thick = seat + (lip if end else 0)
if slot:
    need(3 <= link_wide <= 0.8 * D, f"from {said(3)} to {said(0.8 * D)}", "link_wide")
    need(0.2 <= link_deep <= lip - 0.8, f"from {said(0.2)} to {said(lip - 0.8)}: the cells need something to stand on", "link_deep")

# ---------------------------------------------------------------- the cells go in from the top; the links lie underneath
TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = extrude(RectangleRounded(L, W, (bolt.size + 1.5) if bolt else 4), -thick)
hole = round(max(min(0.62 * D, D - 5), 5))           # an end of a cell shows through this
for x, y in at:
    part -= Pos(x, y, 0) * Cylinder(D / 2, seat if end else thick, align=TOP)
    if end:
        part -= Pos(x, y, 0) * Cylinder(hole / 2, thick, align=TOP)
if slot:
    r = min(3, 0.45 * link_wide)
    for i in range(int(rows)):
        y, row = at[i * int(columns)][1], [p[0] for p in at[i * int(columns):(i + 1) * int(columns)]]
        long = row[-1] - row[0] + hole + 4
        part -= Pos((row[0] + row[-1]) / 2, y, link_deep - thick) * extrude(RectangleRounded(max(long, link_wide), link_wide, r), -link_deep)
if bolt:
    for x in (inset - L / 2, L / 2 - inset):
        for y in (inset - W / 2, W / 2 - inset):
            part -= Pos(x, y, 0) * Cylinder(bolt.hole / 2, thick, align=TOP)
if slot:                                             # it is made with the links' side first: their slots are cut before there are holes in them
    part = Pos(0, 0, -thick) * Rot(180, 0, 0) * part
part = part.solids()[0]
size_to_check("Cells, middle to middle", pitch)
if comb:
    size_to_check("Rows, middle to middle", rise)
say_note(f"{int(rows * columns)} cells of {said(d)}, holes {said(D)}. Makers differ: measure yours.")
if end:
    say_note("Two of them hold the cells, one at each end." if not slot else f"Two of them hold the cells, one at each end. Links up to {said(link_wide - 0.3)} wide lie in the slots.")
say_note("Lithium cells must not be shorted or squeezed: cut this from plastic or glass fibre plate, never from metal.")
setup("top", origin="center")
