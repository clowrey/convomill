# Open-end wrench with a size at each end, inch or metric, from plate, with its sizes engraved
# block: 1.25 0 0 steel
# gcode
from math import cos, radians, sin

from build123d import *
from mill import *

units("inch")

# Its two ends, across the flats
size_1 = "1/2"          # One end: 1/4 | 5/16 | 3/8 | 7/16 | 1/2 | 9/16 | 5/8 | 11/16 | 3/4 | 13/16 | 7/8 | 15/16 | 1 | 1-1/8 | 1-1/4 | 1-1/2 | 7 mm | 8 mm | 10 mm | 13 mm | 16 mm | 17 mm | 18 mm | 19 mm | 21 mm | 24 mm | 27 mm | 30 mm | 32 mm | 36 mm | own
size_2 = "9/16"         # Other end: 1/4 | 5/16 | 3/8 | 7/16 | 1/2 | 9/16 | 5/8 | 11/16 | 3/4 | 13/16 | 7/8 | 15/16 | 1 | 1-1/8 | 1-1/4 | 1-1/2 | 7 mm | 8 mm | 10 mm | 13 mm | 16 mm | 17 mm | 18 mm | 19 mm | 21 mm | 24 mm | 27 mm | 30 mm | 32 mm | 36 mm | none | own
lean = "15"             # Leans to its handle, degrees: 0 | 15 | 30 | 45

# Handle
typed_in = "inch"       # Lengths are typed in: inch | mm
long = 0                # From nut to nut, 0 for the usual
thick = 0               # Thickness, 0 for the usual
handle = 0              # Handle, width, 0 for the usual
hang = True             # A hole to hang it up, where there is only one end
marks = True            # Its sizes engraved

# Own size, for size_1 = own
own_1 = 0.6             # Across the flats

# Own size of the other end, for size_2 = own
own_2 = 0.7             # Across the flats

# typed_in is for: long, thick, handle, own_1, own_2

metric = made_in(own_1, typed_in) == "mm" if size_1 == "own" else "mm" in size_1          # (what is usual goes up in millimetres or in sixteenths of an inch by the first nut, whichever unit the lengths are typed in)
(one, said, _), step = typed(typed_in), typed("mm" if metric else "inch")[2]
# how much wider an opening is than the nut, from and to, mm: ISO 691, class 1, for nuts from this size on. The inch rule (0.005 of the size and 0.001 in at least, and 0.004 in more) comes to nearly the same
WIDER = [(2, 0.02, 0.08), (3, 0.02, 0.1), (4, 0.02, 0.12), (6, 0.03, 0.15), (10, 0.04, 0.19), (12, 0.04, 0.24), (14, 0.05, 0.27), (17, 0.05, 0.3), (19, 0.06, 0.36), (26, 0.08, 0.48), (33, 0.1, 0.6), (55, 0.12, 0.72)]


def end(name, own, field):
    """across the flats, and how it is called: None for no end"""
    if name == "none":
        return None
    if name == "own":
        need(0.2 <= own * one <= 2.2, f"from {said(0.2)} to {said(2.2)}", field)
        return own * one, f"{own * one * 25.4:.4g}MM" if made_in(own, typed_in) == "mm" else f"{own * one:.4g}"
    if "mm" in name:
        return float(name.split()[0]) / 25.4, name.replace(" ", "").upper()
    whole, _, part_of = name.rpartition("-")
    a, _, b = part_of.partition("/")
    return (float(whole) if whole else 0) + float(a) / float(b or 1), name


ends = [e for e in (end(size_1, own_1, "own_1"), end(size_2, own_2, "own_2")) if e]
S = [e[0] for e in ends]
need(max(S) <= 2.2 * min(S), "too far from the other end: a handle for the small one bends under the big one. Make two, each with none at its other end", "size_2")
usual_long = 5 * max(S) + 1.75
L = long * one if long else round(usual_long / step) * step
T = thick * one if thick else round((0.28 * max(S) + 0.07) * 32) / 32
need(0.12 <= T <= 0.75, f"from {said(0.12)} to {said(0.75)}", "thick")
wide = lambda s: 2.05 * s + 0.2                         # a head's outside: a little under what ISO 3318 allows, 2.1 times the size and 7 mm          # noqa: E731
H = handle * one if handle else round((0.85 * min(S) + 0.12 * max(S) + 0.1) / step) * step
need(L >= sum(wide(s) for s in S) / 2 + (0.6 if len(S) == 2 else 1.2), f"too short for its ends: at least {said(sum(wide(s) for s in S) / 2 + (0.6 if len(S) == 2 else 1.2))}", "long")
need(L <= 16, f"at most {said(16)}", "long")
need(0.3 <= H <= 1.6 * min(S) + 0.2, f"from {said(0.3)} to {said(1.6 * min(S) + 0.2)}", "handle")

# ---------------------------------------------------------------- the outline: the heads on both ends of the handle, and round where they meet
places = [(0, 1), (L, -1)][:len(S)]                     # the nut's middle, and which way the handle goes from there
body = Pos(L / 2, 0) * SlotOverall(L + (0 if len(S) == 2 else H), H) if len(S) == 1 else Pos(L / 2, 0) * Rectangle(L, H)
for (x, way), s in zip(places, S):
    body += Pos(x + way * 0.1 * s, 0) * Circle(wide(s) / 2)          # a little back from the nut: behind it is more metal than at the tips
r = max(0.3, 0.6 * H)
body = offset(offset(body, r), -r)
out = []
for (x, way), s, (_s, name) in zip(places, S, ends):
    lo, hi = next((a, b) for m, a, b in reversed(WIDER) if s * 25.4 >= m - 1e-6)
    open_ = s + (lo + 0.35 * (hi - lo)) / 25.4
    back, corner = 0.7 * s, 0.4 * s                     # a nut's corner goes 0.58 of its size back; its flats end before the round corners of the opening begin, and those are wide enough for a stout cutter
    jaw = Pos((back - 2 * s) / 2, 0) * Rectangle(back + 2 * s, open_)
    jaw = fillet(jaw.vertices().group_by(Axis.X)[-1], corner)
    # (both openings lean the same way round, so that the wrench turned over reaches the next flat)
    body -= Pos(x, 0) * Rot(0, 0, (0 if way > 0 else 180) - float(lean)) * jaw
    size_to_check(f"Opening for {name}", open_, ((lo - 0.35 * hi - 0.65 * lo) / 25.4, 0.65 * (hi - lo) / 25.4))
if len(S) == 1 and hang:
    body -= Pos(L, 0) * Circle(0.27 * H)
part = extrude(body.faces().sort_by(SortBy.AREA)[-1], -T)
if marks:
    tall = min(0.45 * H, 0.25)
    room = L - sum(wide(s) for s in S) / 2 - 0.3
    text = "  ".join(e[1] for e in ends)
    if room >= 1.1 * tall * len(text) and tall >= 0.1:
        engrave(text, at=(wide(S[0]) / 2 + 0.15 + room / 2, 0), height=tall, depth=0.01)
say_note("Take steel that is hardened already, as 4140 prehard: jaws of mild steel open up. The long way of the plate goes along the handle.")
break_edges(0.015)
setup("top", origin="center")
