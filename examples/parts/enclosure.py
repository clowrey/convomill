# Box with a lid for electronics: round a circuit board or inside sizes, with standoffs, a seal, and openings for plugs and glands
# block: 3 1.3 10 aluminum
# sides
# gcode
from math import ceil, pi, sqrt

from build123d import *
from mill import *

units("mm")

# Box
make = "box"            # Make: box | lid
inside = "own board"    # Room for: own board | Raspberry Pi 3 to 5 | Raspberry Pi Zero | Arduino Uno | no board
typed_in = "mm"         # Lengths are typed in: mm | inch
high = 38               # Height inside

# Own board, for inside = own board
board_long = 100        # Length
board_wide = 80         # Width
holes_long = 92         # Its holes, apart along
holes_wide = 72         # Its holes, apart across

# Inside, for inside = no board
in_long = 120           # Length
in_wide = 90            # Width

# Walls and lid
seal = "2 mm"           # Seal, O-ring cord: 1.5 mm | 2 mm | 2.5 mm | 3 mm | 0.070 in | 0.103 in | 0.139 in | none
screws = "M4"           # Screws of the lid: M3 | M4 | M5 | #6-32 | #8-32 | #10-24
heads = "flat"          # Their heads: flat | socket | on top
name = "CONTROL"        # Words on the lid

# Openings
front = "M16 gland or M12 plug"         # Front: none | M12 gland | M16 gland or M12 plug | M20 gland | M25 gland | 1/2 NPT gland, with a nut | 24 mm housing (USB-C, RJ45, XLR) | D-sub 9 | D-sub 15 | D-sub 25 | push button 16 mm | push button 22 mm | own
front_count = 1         # So many
back = "D-sub 9"        # Back: none | M12 gland | M16 gland or M12 plug | M20 gland | M25 gland | 1/2 NPT gland, with a nut | 24 mm housing (USB-C, RJ45, XLR) | D-sub 9 | D-sub 15 | D-sub 25 | push button 16 mm | push button 22 mm | own
back_count = 1          # So many
left = "none"           # Left: none | M12 gland | M16 gland or M12 plug | M20 gland | M25 gland | 1/2 NPT gland, with a nut | 24 mm housing (USB-C, RJ45, XLR) | D-sub 9 | D-sub 15 | D-sub 25 | push button 16 mm | push button 22 mm | own
left_count = 1          # So many
right = "none"          # Right: none | M12 gland | M16 gland or M12 plug | M20 gland | M25 gland | 1/2 NPT gland, with a nut | 24 mm housing (USB-C, RJ45, XLR) | D-sub 9 | D-sub 15 | D-sub 25 | push button 16 mm | push button 22 mm | own
right_count = 1         # So many

# More: Thicknesses and standoffs, mm
room = 12               # Room round the board, at least
wall = 5                # Walls, at least
floor = 4               # Floor
lid = 4                 # Lid, at least
stand = 6               # Standoffs, height
stand_screw = "usual"   # Screws of the board: usual | M2.5 | M3 | M4 | #4-40 | #6-32

# More: Own opening, mm
own_wide = 20           # Width, or diameter
own_high = 0            # Height, 0 for a round one

# typed_in is for: high, board_long, board_wide, holes_long, holes_wide, in_long, in_wide
# The boards: length, width, where the holes are from its left front corner, the screw. Raspberry Pi: its maker's drawings (Zero: another table has 22, not 23). Arduino: from one source
BOARDS = {"Raspberry Pi 3 to 5": (85, 56, [(3.5, 3.5), (61.5, 3.5), (61.5, 52.5), (3.5, 52.5)], "M2.5"), "Raspberry Pi Zero": (65, 30, [(3.5, 3.5), (61.5, 3.5), (61.5, 26.5), (3.5, 26.5)], "M2.5"),
          "Arduino Uno": (68.6, 53.4, [(13.97, 2.54), (66.04, 7.62), (66.04, 35.56), (15.24, 50.8)], "M3")}
one, said, _ = typed(typed_in)
high = high * one
need(8 <= high <= 80, f"from {said(8)} to {said(80)}: a longer cutter bends", "high")
need(1.5 <= floor <= 30, "from 1.5 to 30 mm", "floor")
need(2 <= wall <= 30, "from 2 to 30 mm", "wall")
need(1.5 <= lid <= 20, "from 1.5 to 20 mm", "lid")

# ---------------------------------------------------------------- the rim: seal inside, screws outside of it, each in a corner
cap, cord_in = screw(screws), None if seal == "none" else cord(seal)
land, turns = 1.5, 0                                 # land: metal beside the groove, on either side
groove = cord_in.wide if cord_in else 0
wall = max(wall, ceil(2 * (2 * land + groove)) / 2 if cord_in else 0)
edge = (cap.flat if heads == "flat" else cap.head) / 2 + 1          # the screws' middles from the two sides
inner = max(6, ((land + groove if cord_in else 0) + land + cap.size / 2 - sqrt(2) * (wall - edge)) / (sqrt(2) - 1))          # so round are the room's corners: the screws find place beside it
inner = ceil(inner * 2) / 2

# ---------------------------------------------------------------- the room inside
bored = inside != "no board"
if not bored:
    L, W, holes = in_long * one, in_wide * one, []
    need(L <= 300, f"at most {said(300)}", "in_long")
    need(W <= 300, f"at most {said(300)}", "in_wide")
    need(L >= 2 * inner + 10, f"at least {said(2 * inner + 10)} with these screws", "in_long")
    need(W >= 2 * inner + 10, f"at least {said(2 * inner + 10)} with these screws", "in_wide")
else:
    if inside == "own board":
        BL, BW, HX, HY, usual = board_long * one, board_wide * one, holes_long * one, holes_wide * one, "M3"
        need(BL <= 280, f"at most {said(280)}", "board_long")
        need(BW <= 280, f"at most {said(280)}", "board_wide")
        need(15 <= HX < BL, "its holes are not on the board" if HX >= BL else f"at least {said(15)}", "holes_long")
        need(15 <= HY < BW, "its holes are not on the board" if HY >= BW else f"at least {said(15)}", "holes_wide")
        holes = [(x, y) for x in (-HX / 2, HX / 2) for y in (-HY / 2, HY / 2)]
    else:
        BL, BW, at, usual = BOARDS[inside]
        holes = [(x - BL / 2, y - BW / 2) for x, y in at]
    peg = screw(usual if stand_screw == "usual" else stand_screw)
    post = max(6, ceil(2 * peg.size + 0.8))
    need(3 <= stand <= min(25, high - 5), f"from 3 to {min(25, high - 5):.3g} mm", "stand")
    # the board goes past the round corners, and a cutter that is stiff enough for this depth round the standoffs
    near = min(min(BL / 2 - abs(x), BW / 2 - abs(y)) for x, y in holes)
    need(0 <= room <= 100, "from 0 to 100 mm", "room")
    room = max(room, ceil(max(0.3 * inner + 0.5, 1.1 * max(5, high / 4) + post / 2 - near) * 2 - 1e-6) / 2)
    L, W = BL + 2 * room, BW + 2 * room
OL, OW = L + 2 * wall, W + 2 * wall
lid = max(lid, cap.deep(heads) + 1.5, max(OL, OW) / 45)
grip = 2 * cap.size                                  # thread that holds the lid
need(high + floor >= grip + 5, "too low for the threads of the lid's screws", "high")
corners = [(x, y) for x in (edge - OL / 2, OL / 2 - edge) for y in (edge - OW / 2, OW / 2 - edge)]
outside = RectangleRounded(OL, OW, edge)
RIM = [(front, front_count, "front", "-Y", L, lambda x: (x, -OW / 2)), (back, back_count, "back", "+Y", L, lambda x: (x, OW / 2)), (left, left_count, "left", "-X", W, lambda x: (-OL / 2, x)), (right, right_count, "right", "+X", W, lambda x: (OL / 2, x))]

if make == "lid":
    part = extrude(outside, -lid)
    part -= screw_hole(screws, lid, heads, at=corners)
    if name.strip():
        letters = min(8, 0.11 * OL, OL / max(1, len(name)) / 1.3)
        need(letters >= 1.5, "too many letters for this lid", "name")
        engrave(name, at=(0, 0), height=round(letters, 1), depth=0.2)
    if cord_in:
        say_note("Its underside closes the seal: leave no deep marks there.")
else:
    part = extrude(outside, -(high + floor)) - extrude(RectangleRounded(L, W, inner), -high)
    if cord_in:
        a, b = land, land + groove
        part -= extrude(RectangleRounded(L + 2 * b, W + 2 * b, inner + b) - RectangleRounded(L + 2 * a, W + 2 * a, inner + a), -cord_in.deep)
        m, r = land + groove / 2, inner + land + groove / 2
        size_to_check(f"Seal groove: depth, for {seal} cord", cord_in.deep, (0, cord_in.off))
        say_note(f"Seal: {seal} cord, {said(2 * (L + W + 4 * m) - (8 - 2 * pi) * r)} long, its ends cut square and glued.")
    part -= tapped_hole(screws, at=corners, depth=grip, drill_depth=grip + 1.2)
    if bored:
        body = Pos(0, 0, -high) * Cylinder(post / 2, stand, align=(Align.CENTER, Align.CENTER, Align.MIN))
        for x, y in holes:
            part += Pos(x, y) * body
        deep = stand + floor - max(1, 0.3 * floor)
        turns = min(2.5 * peg.size, deep - 1.2)
        need(turns >= 1.2 * peg.size, f"too low for the threads: at least {ceil(1.2 * peg.size + 1.2 - floor + max(1, 0.3 * floor))} mm, or a thicker floor", "stand")
        part -= tapped_hole(peg.name, at=[(x, y, stand - high) for x, y in holes], depth=turns, drill_depth=min(deep, turns + 1.5), tip=False)
        say_note(f"Board: {peg.name} screws, {said(stand)} over the floor, {said(room)} of room round it. Its own plugs stay inside: a plug in the wall and a short cable bring them out.")
    for kind, count, side, face, long, at in RIM:
        if kind == "none":
            continue
        own = (own_wide, own_high) if kind == "own" else (0, 0)
        need(kind != "own" or 3 <= own[0] <= 200, "from 3 to 200 mm", "own_wide")
        need(kind != "own" or own[1] == 0 or 5 <= own[1] <= 80, "0 for a round one, else from 5 to 80 mm", "own_high")
        wide, tall, hole, hole_high = opening_room(kind, own)
        top = (cord_in.deep if cord_in else 0) + 2          # so far from the rim it stays
        middle = max(high / 2, top + max(tall, hole_high) / 2)
        need(middle + hole_high / 2 <= high - 1, f"too low for the {kind} at the {side}: at least {said(ceil(2 * max(hole_high / 2 + 1, 0) if middle == high / 2 else top + max(tall, hole_high) / 2 + hole_high / 2 + 1))}", "high")
        free = long - 2 * inner
        most = int((free - hole + 1e-6) // (wide + 1) + 1) if free >= hole else 0
        need(most, f"no room for it between the round corners: {said(hole)} wide, and there are {said(free)}", side)
        need(1 <= count <= most and count == int(count), f"from 1 to {most} of them fit here", f"{side}_count")
        apart = max(wide + 1, min(free / count, wide + 12))
        for i in range(int(count)):
            part -= opening(kind, (*at((i - (count - 1) / 2) * apart), -middle), face, wall, own)
part = part.solids()[0] if len(part.solids()) == 1 else part
break_edges(0.3)
size_to_check("Screws of the lid, apart along", OL - 2 * edge)
size_to_check("Screws of the lid, apart across", OW - 2 * edge)
if make == "box":
    say_note(f"Lid: made from the same sizes with Make: lid. Four {screws} screws.")
setup("top", origin="center")
