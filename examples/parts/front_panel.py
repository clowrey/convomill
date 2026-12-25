# Front panel for instruments: 19 in rack or your own size, with openings for meters, buttons, plugs and fans, and engraved words
# block: 32 0 0 aluminum
# sides
# gcode
from math import ceil

from build123d import *
from mill import *

units("mm")

# Panel
size = "rack, 2 U"      # Size: rack, 1 U | rack, 2 U | rack, 3 U | rack, 4 U | own
thick = 3               # Thickness, mm

# Own size, for size = own
typed_in = "mm"         # Lengths are typed in: mm | inch
own_long = 400          # Width
own_tall = 100          # Height
corner_screw = "M4"     # Screws in its corners: none | M3 | M4 | M5 | #6-32 | #8-32 | #10-24

# Openings, from left to right
first = "push button 16 mm"# First: none | push button 16 mm | push button 22 mm | meter 92 x 45 | meter 45 x 45 | meter 92 x 92 | 24 mm housing (USB-C, RJ45, XLR) | D-sub 9 | D-sub 15 | D-sub 25 | D-sub 37 | M12 gland | M16 gland or M12 plug | M20 gland | fan 40 mm | fan 60 mm | fan 80 mm | own
first_count = 3         # So many
first_words = "START, STOP, RESET"# Words under it, or one for each: A, B, C
second = "D-sub 25"     # Second: none | push button 16 mm | push button 22 mm | meter 92 x 45 | meter 45 x 45 | meter 92 x 92 | 24 mm housing (USB-C, RJ45, XLR) | D-sub 9 | D-sub 15 | D-sub 25 | D-sub 37 | M12 gland | M16 gland or M12 plug | M20 gland | fan 40 mm | fan 60 mm | fan 80 mm | own
second_count = 1        # So many
second_words = "SIGNALS"# Words under it, or one for each: A, B, C
third = "D-sub 9"       # Third: none | push button 16 mm | push button 22 mm | meter 92 x 45 | meter 45 x 45 | meter 92 x 92 | 24 mm housing (USB-C, RJ45, XLR) | D-sub 9 | D-sub 15 | D-sub 25 | D-sub 37 | M12 gland | M16 gland or M12 plug | M20 gland | fan 40 mm | fan 60 mm | fan 80 mm | own
third_count = 1         # So many
third_words = "SERIAL"  # Words under it, or one for each: A, B, C
fourth = "24 mm housing (USB-C, RJ45, XLR)"# Fourth: none | push button 16 mm | push button 22 mm | meter 92 x 45 | meter 45 x 45 | meter 92 x 92 | 24 mm housing (USB-C, RJ45, XLR) | D-sub 9 | D-sub 15 | D-sub 25 | D-sub 37 | M12 gland | M16 gland or M12 plug | M20 gland | fan 40 mm | fan 60 mm | fan 80 mm | own
fourth_count = 2        # So many
fourth_words = "NETWORK"# Words under it, or one for each: A, B, C
fifth = "none"          # Fifth: none | push button 16 mm | push button 22 mm | meter 92 x 45 | meter 45 x 45 | meter 92 x 92 | 24 mm housing (USB-C, RJ45, XLR) | D-sub 9 | D-sub 15 | D-sub 25 | D-sub 37 | M12 gland | M16 gland or M12 plug | M20 gland | fan 40 mm | fan 60 mm | fan 80 mm | own
fifth_count = 1         # So many
fifth_words = ""        # Words under it, or one for each: A, B, C

# Words
letters = 3             # Letters, height, mm
title = ""              # A name, at the top left

# More: Own opening, mm
own_wide = 30           # Width, or diameter
own_high = 20           # Height, 0 for a round one

# typed_in is for: own_long, own_tall
one, said, _ = typed(typed_in if size == "own" else "mm")
need(1.5 <= thick <= 12, "from 1.5 to 12 mm", "thick")
need(1.5 <= letters <= 20, "from 1.5 to 20 mm", "letters")
rack = size != "own"
if rack:
    # EIA-310: 482.6 wide, 465.1 from slot to slot, 44.45 for each U and a little less; 450 are free between the rails
    U = int(size.split()[1])
    long, tall, free, soft, side = 482.6, U * 44.45 - 0.8, 446, 1.5, "size"
else:
    long, tall, side = own_long * one, own_tall * one, "own_long"
    need(40 <= long <= 600, f"from {said(40)} to {said(600)}", "own_long")
    need(25 <= tall <= 400, f"from {said(25)} to {said(400)}", "own_tall")
    q = screw(corner_screw) if corner_screw != "none" else None
    inset = q.head / 2 + 2 if q else 0
    free, soft = long - 2 * (2 * inset if q else 5), inset or 5

# ---------------------------------------------------------------- the openings, each with its room, side by side, the space between them shared out
asked = [("first", first, first_count, first_words), ("second", second, second_count, second_words), ("third", third, third_count, third_words), ("fourth", fourth, fourth_count, fourth_words), ("fifth", fifth, fifth_count, fifth_words)]
groups, own = [], (own_wide, own_high)


def apart(words, count):
    """a word for each of the openings, when there are as many with a comma between; else all of it in the middle"""
    each = [w.strip() for w in words.split(",")]
    return each if len(each) == count and all(each) else [words.strip()] if words.strip() else []


for name, kind, count, words in asked:
    if kind == "none":
        continue
    need(kind != "own" or 2 <= own_wide <= 400, "from 2 to 400 mm", "own_wide")
    need(kind != "own" or own_high == 0 or 4 <= own_high <= 300, "0 for a round one, or from 4 to 300 mm", "own_high")
    need(count == int(count) and 1 <= count <= 20, "a whole number from 1 to 20", f"{name}_count")
    wide, high, hole, hole_high = opening_room(kind, own if kind == "own" else (0, 0))
    texts = apart(words, count)
    wide, high = max(wide, hole + 2, max(map(len, texts)) * letters * 0.95 if len(texts) > 1 else 0), max(high, hole_high)
    under = letters * 1.9 if texts else 0
    need(high + under + 3 <= tall, f"it needs {high + under + 3:.0f} mm of height{' with its words' if under else ''}, the panel is {tall:.0f} mm high", name)
    groups.append((name, kind, int(count), texts, wide, high, max([count * (wide + 1) - 1] + [len(w) * letters * 0.95 for w in texts])))
taken = sum(g[6] for g in groups)
gap = (free - taken) / (len(groups) + 1) if groups else 0
need(gap >= 2 or not groups, f"too much side by side: it takes {taken + 2 * len(groups) + 2:.0f} mm, and there are {free:.0f}", side)

TOP = (Align.CENTER, Align.CENTER, Align.MAX)
part = extrude(RectangleRounded(long, tall, soft), -thick)
if rack:
    y = tall / 2 + 0.4 - 6.35
    for x in (-465.1 / 2, 465.1 / 2):
        for v in (-y, y):
            part -= Pos(x, v, 0) * extrude(SlotOverall(10, 6.8), -thick)
elif corner_screw != "none":
    part -= screw_hole(corner_screw, thick, "on top", at=[(x, y) for x in (inset - long / 2, long / 2 - inset) for y in (inset - tall / 2, tall / 2 - inset)])
x, places, lift = -free / 2 + gap, {}, letters * 0.95 if any(g[3] for g in groups) else 0          # (the words lie under the openings, the two together in the middle)
for name, kind, count, texts, wide, high, room in groups:
    step = max(wide + 1, room / count)
    for i in range(count):
        part -= opening(kind, (x + room / 2 + (i - (count - 1) / 2) * step, lift, 0), "+Z", thick, own if kind == "own" else (0, 0))
    places[name] = [(round(x + room / 2 + (i - (len(texts) - 1) / 2) * step, 2), round(lift - high / 2 - letters * 1.05, 2)) for i in range(len(texts))]
    x += room + gap
for i, at in enumerate(places.get("first", [])):
    engrave(apart(first_words, first_count)[i], at=at, height=letters, depth=0.2)
for i, at in enumerate(places.get("second", [])):
    engrave(apart(second_words, second_count)[i], at=at, height=letters, depth=0.2)
for i, at in enumerate(places.get("third", [])):
    engrave(apart(third_words, third_count)[i], at=at, height=letters, depth=0.2)
for i, at in enumerate(places.get("fourth", [])):
    engrave(apart(fourth_words, fourth_count)[i], at=at, height=letters, depth=0.2)
for i, at in enumerate(places.get("fifth", [])):
    engrave(apart(fifth_words, fifth_count)[i], at=at, height=letters, depth=0.2)
if title.strip():
    need(all((tall - g[5]) / 2 - lift > 2.2 * letters for g in groups), "no room for it over the openings", "title")
    engrave(title, at=(-free / 2 + 2, tall / 2 - 1.3 * letters), height=letters, depth=0.2, align="left")
part = part.solids()[0]
break_edges(0.2)
say_note(f"{'19 in rack panel, ' + str(U) + ' U' if rack else 'Panel'}: {sum(g[2] for g in groups) or 'no'} opening{'s' if sum(g[2] for g in groups) != 1 else ''}.")
if rack:
    size_to_check("Slots, middle to middle across", 465.1)
if any(g[1] in ("D-sub 9", "D-sub 15", "D-sub 25", "D-sub 37") for g in groups):
    say_note("The D-sub plugs go in from the front, with #4-40 screws into the panel.")
setup("top", origin="center")
