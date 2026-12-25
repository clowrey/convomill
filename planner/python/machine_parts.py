"""machine_parts: what the makers of usual parts (examples/parts/pipe_flange.py, axle_hub.py, enclosure.py ...) have in common, in one place: lengths as somebody types them, screws and the room for
their heads, keyways, bolt circles, bores with a fit, O-ring cord and its groove, openings for plugs, glands and buttons, ports for pipe fittings. mill.py hands these on:

    one, said, step = typed("mm")                       # one of what is typed in the script's numbers; a length in words, as typed; the step that usual sizes go up in
    big, hole, head, sink = screw_room("1/4-20")        # a screw, its hole, the room for its socket head; screw("M4") has the same and more, by name
    wide, deep, grub, big = usual_key(25, "mm")         # the keyway in the hub, and the set screw that goes over it
    part -= keyed_bore(D, long, "H7", wide, deep)
    part -= bolt_circle(3, 6, 0.27, 0.5)
    part -= opening("D-sub 9", at, "-Y", 5)
    part -= port_hole("1/4 NPT", at, "+Z")

What can't be is said at the field of the size: "At bore: ...". The tables need nothing but Python; what makes a body imports build123d. Beside a table stands where its numbers are from:
"one source" means that nothing else was found to hold it against. What the functions take and give is in the script's own unit, as units() says.
"""
from __future__ import annotations

import math
from math import radians, sqrt, tan

IN = 25.4
# ------------------------------------------------------------------ tables
# A screw, in its own unit: how wide it is, the hole it goes through, the room for its socket head: across, deep, and a flat head: across at the top (0: not here). As the page has them (SCREWS in
# screw_sizes.js: a test holds them together); M2.5, 5/8, 3/4, M16 and M20 are only here
SCREWS_INCH = {"#4": (0.112, 0.1285, 0.219, 0.122, 0.255), "#6": (0.138, 0.1495, 0.281, 0.148, 0.307), "#8": (0.164, 0.177, 0.3125, 0.174, 0.359), "#10": (0.19, 0.201, 0.375, 0.2, 0.411),
               "1/4": (0.25, 0.266, 0.4375, 0.26, 0.531), "5/16": (0.3125, 0.332, 0.53125, 0.323, 0.656), "3/8": (0.375, 0.397, 0.625, 0.385, 0.781), "7/16": (0.4375, 0.4531, 0.71875, 0.448, 0.844),
               "1/2": (0.5, 0.5313, 0.8125, 0.51, 0.938), "5/8": (0.625, 0.6563, 1, 0.635, 0), "3/4": (0.75, 0.7813, 1.1875, 0.76, 0)}
SCREWS_MM = {"M2.5": (2.5, 2.9, 5.5, 2.9, 5.6), "M3": (3, 3.4, 6.5, 3.4, 6.7), "M4": (4, 4.5, 8, 4.4, 9), "M5": (5, 5.5, 10, 5.4, 11.2), "M6": (6, 6.6, 11, 6.4, 13.4), "M8": (8, 9, 15, 8.6, 17.9),
             "M10": (10, 11, 18, 10.6, 22.4), "M12": (12, 13, 20, 12.6, 26.9), "M16": (16, 17.5, 26, 16.6, 0), "M20": (20, 22, 33, 20.6, 0)}
# What closes a slit beside a shaft, up to this shaft: the screw, how wide the slit is, as a stout cutter needs it, and the set screw for one without a slit
CLAMPS_INCH = [(0.25, "#4-40", 0.1, "#8-32"), (0.375, "#6-32", 0.1, "#10-32"), (0.5, "#8-32", 0.13, "1/4-20"), (0.875, "#10-32", 0.13, "5/16-18"), (1.5, "1/4-28", 0.19, "3/8-16"), (2, "5/16-24", 0.19, "1/2-13")]
CLAMPS_MM = [(6, "M3", 2.6, "M4"), (12, "M4", 3.3, "M6"), (22, "M5", 3.3, "M8"), (38, "M6", 4.8, "M10"), (50, "M8", 4.8, "M12")]
# up to this bore: a keyway's width, its depth in the hub, set screw, how wide that is. ANSI B17.1 in inches, DIN 6885 in mm; the set screws are the makers' habit
KEYS_INCH = [(0.4375, 0.09375, 0.046875, "#8-32", 0.164), (0.5625, 0.125, 0.0625, "#10-24", 0.19), (0.875, 0.1875, 0.09375, "1/4-20", 0.25), (1.25, 0.25, 0.125, "5/16-18", 0.3125), (1.375, 0.3125, 0.15625, "5/16-18", 0.3125),
             (1.75, 0.375, 0.1875, "3/8-16", 0.375), (2.25, 0.5, 0.25, "1/2-13", 0.5), (2.75, 0.625, 0.3125, "5/8-11", 0.625), (3.25, 0.75, 0.375, "3/4-10", 0.75), (3.75, 0.875, 0.4375, "3/4-10", 0.75)]
KEYS_MM = [(8, 2, 1, "M3", 3), (10, 3, 1.4, "M4", 4), (12, 4, 1.8, "M4", 4), (17, 5, 2.3, "M5", 5), (22, 6, 2.8, "M6", 6), (30, 8, 3.3, "M6", 6), (38, 10, 3.3, "M8", 8), (44, 12, 3.3, "M10", 10), (50, 14, 3.8, "M10", 10),
           (58, 16, 4.3, "M12", 12), (65, 18, 4.4, "M12", 12), (75, 20, 4.9, "M12", 12), (85, 22, 5.4, "M12", 12), (95, 25, 5.4, "M16", 16)]
# the set screw over a key this wide, in: no wider than the key, so that its hole stays between the keyway's sides
OVER_KEY = {0.09375: ("#4-40", 0.112), 0.125: ("#6-32", 0.138), 0.1875: ("#10-24", 0.19)}
# what is bolted to the hubs of karts, carts and small bikes: how many screws, their circle in inches, the screw. Sprockets: 2-7/8, 3.228 and 5-1/4 in; brake discs: 2-7/8 and 3 in, 114 mm;
# wheels: 4 on 4 in, 4 on 2-13/16 in, 3 on 2-1/2 in (American kart wheels), 58 and 67 mm. From two makers or sellers each, but 3 in, which is from one. Some hubs have 115 mm for 114 mm discs
BOLT_PATTERNS = {"4 on 2-7/8 in": (4, 2.875, "5/16-24"), "4 on 3.228 in": (4, 3.228, "5/16-24"), "6 on 5-1/4 in": (6, 5.25, "1/4-28"), "3 on 2-1/2 in": (3, 2.5, "5/16-24"), "4 on 2-13/16 in": (4, 2.8125, "5/16-24"), "4 on 4 in": (4, 4, "1/2-20"),
                 "4 on 3 in": (4, 3, "5/16-24"), "3 on 58 mm": (3, 58 / IN, "M8"), "3 on 67 mm": (3, 67 / IN, "M8"), "6 on 114 mm": (6, 114 / IN, "M6")}

# O-ring cord to lie in a groove under a flat lid: the cord, the groove's depth (least, most), its width (least, most). As page/build-by-hand/shapes_data.js has them: AS568, five tables; metric, three makers' tables
CORDS = {"0.070 in": (1.78, 1.27, 1.37, 2.57, 2.72), "0.103 in": (2.62, 1.88, 2.03, 3.45, 3.61), "0.139 in": (3.53, 2.57, 2.72, 4.5, 4.75),
         "1.5 mm": (1.5, 1.1, 1.15, 2.1, 2.3), "2 mm": (2, 1.5, 1.55, 2.8, 3), "2.5 mm": (2.5, 1.9, 1.95, 3.4, 3.6), "3 mm": (3, 2.3, 2.35, 4, 4.2), "4 mm": (4, 3.1, 3.15, 5.3, 5.5)}

# D-sub, the plug put in from outside: opening at its wide side, its height, the screws apart. CECC 75 301-802 out of a maker's catalog; the screws' distance also in another maker's
DSUB = {"D-sub 9": (22.2, 12.3, 25), "D-sub 15": (30.5, 12.3, 33.32), "D-sub 25": (44.3, 12.3, 47.04), "D-sub 37": (60.7, 12.3, 63.5)}
# Glands and round plugs that screw into the wall: thread, and the room a spanner needs (that is ours)
GLANDS = {"M12 gland": ("M12x1.5", 18), "M16 gland or M12 plug": ("M16x1.5", 24), "M20 gland": ("M20x1.5", 29), "M25 gland": ("M25x1.5", 38)}
# Plain holes with a nut behind: as shapes_data.js has the buttons; 1/2 NPT: the usual 7/8 in knockout
HOLES = {"1/2 NPT gland, with a nut": (22.2, 30), "push button 16 mm": (16.25, 24), "push button 22 mm": (22.5, 40)}
# Panel meters and controllers (DIN 43700: the sizes are the same everywhere, their corners are ours), across and high, and what their frame covers
METERS = {"meter 92 x 45": (92, 45, 96, 48), "meter 45 x 45": (45, 45, 48, 48), "meter 92 x 92": (92, 92, 96, 96)}
# Fans: opening, screws in a square, their holes, the frame. As shapes_data.js has them
FANS = {"fan 40 mm": (38.2, 32, 3.7, 40), "fan 60 mm": (58, 50, 4.3, 60), "fan 80 mm": (76.3, 71.5, 4.5, 80)}
# What stands in the usual 24 mm housing with two M3 screws (a maker's drawing, one source): USB-C, RJ45, HDMI, XLR
ROUND24 = "24 mm housing (USB-C, RJ45, XLR)"

# Ports, mm: thread, how deep its thread goes, how deep the drill, room for the fitting and its spanner (ours), the bore behind it at most (about the pipe's inside)
PORTS = {"1/8 NPT": ("1/8 NPT", 12, 13.5, 16, 7), "1/4 NPT": ("1/4 NPT", 17.4, 19, 22, 9), "3/8 NPT": ("3/8 NPT", 17.6, 19.5, 26, 12.5), "1/2 NPT": ("1/2 NPT", 22.8, 25, 32, 16), "3/4 NPT": ("3/4 NPT", 23, 25, 39, 20.5),
         # parallel, sealed by a washer on the flat face. Threads: ISO 228, two tables; as deep as the usual plugs need (ours)
         "G 1/8": ("G1/8", 10, 13, 18, 7), "G 1/4": ("G1/4", 13, 17, 23, 9), "G 3/8": ("G3/8", 13, 17, 27, 12.5), "G 1/2": ("G1/2", 16, 21, 32, 16), "G 3/4": ("G3/4", 18, 23, 40, 20.5),
         # O-ring in the port: ISO 11926-1 (SAE J1926-1), its own table: thread and drill as deep as it asks for at least; the room is its spotface
         "SAE 4": ("7/16-20", 11.5, 14, 21, 4.5), "SAE 6": ("9/16-18", 12.7, 15.5, 25, 7.5), "SAE 8": ("3/4-16", 14.3, 17.5, 30, 10), "SAE 10": ("7/8-14", 16.7, 20, 34, 12.5), "SAE 12": ("1 1/16-12", 19, 23, 41, 16)}
# the mouth of those that hold an O-ring: across, deep, how steep its wall is from upright. The same table
MOUTHS = {"SAE 4": (12.45, 2.4, 12), "SAE 6": (15.7, 2.5, 12), "SAE 8": (20.65, 2.5, 15), "SAE 10": (24, 2.5, 15), "SAE 12": (29.2, 3.3, 15)}


def _need(ok, says: str, name: str = "") -> None:
    """need() of mill.py"""
    if not ok:
        raise ValueError(f"At {name}: {says}" if name else str(says))


def _inch() -> float:
    """one inch in the script's numbers"""
    import mill
    return mill._inch()  # noqa: SLF001


def made_in(size, unit="inch") -> str:
    """Is it a size as inch parts have them, or as metric ones do: "inch" or "mm", whichever unit it is typed in. 19.05 mm is 3/4 in, 0.7874 in is 20 mm. What is usual goes by that (the key, the
    screw, the steps that a hub goes up in), and not by the unit: so a part stays the same one when somebody turns its sizes over from mm to inch. size, unit: as typed"""
    inch = float(size) / (IN if unit == "mm" else 1)
    mm, near = inch * IN, 2e-5
    round_by = lambda v, steps, off: next((i for i, (q, *more) in enumerate(steps) if any(abs(v / w - round(v / w)) * w < off for w in (q, *more))), len(steps))          # noqa: E731
    a, b = round_by(inch, ((1 / 16,), (1 / 64, 0.05), (0.01,), (0.001,)), near), round_by(mm, ((1,), (0.5, 0.25), (0.1,), (0.01,)), near * IN)
    if a == b == 4:                                     # (no round one at all: the one that has fewer places)
        a, b = abs(inch * 1e4 - round(inch * 1e4)) > 1e-3, abs(mm * 1e3 - round(mm * 1e3)) > 1e-3
    return "mm" if b < a else "inch"


def as_made(unit: str, size, typed_in: str, by, *more) -> tuple:
    """For a part whose Python was kept when makers still took what is usual by the unit: the page writes a line with it into such a script when somebody chooses the other unit (keptAsMade() in
    page/part/part_sizes.js). unit, size: how it was made before: the length that its usual sizes go by, a bore say. typed_in, by, more: the unit now, that length now, and the others that are typed in it.
    -> (unit, by, *more) for the rest of the script: in the unit it was made in while that length is as long as it was, and so it is the same part. With another length there the unit is as for made_in()"""
    now = by / (IN if typed_in == "mm" else 1)
    to = unit if abs(now - size / (IN if unit == "mm" else 1)) < 2e-5 else made_in(by, typed_in)
    if to == typed_in:
        return typed_in, by, *more
    # (what was turned over has nine places in its script: so 0.236220472 in are 6 mm again)
    return to, *(round(v * IN, 6) if to == "mm" else round(v / IN, 8) for v in (by, *more))


class Unit(float):
    """One of a unit in another one. A length times it comes out the same whether 6 was typed in mm or 0.236220472 in inches, and 76.2 mm are 3 in and not a hair more: so what is just at a limit
    is not refused when somebody only turns the sizes over"""
    def __rmul__(self, v):
        return round(v * float(self), 7)

    __mul__ = __rmul__


def typed(unit: str, by=0) -> tuple:
    """for lengths that are typed in "inch" or "mm": (one of them in the script's numbers, said(a length of the script): the words for it as it is typed, the step that usual sizes go up in).
    by: the size, as typed, that says whether they go up in millimetres or in sixteenths of an inch (made_in()); without one the unit does"""
    mm, k = unit == "mm", _inch()
    one = Unit(k / IN if mm else k)
    return one, (lambda v: f"{v / one:.4g} mm" if mm else f"{v / one:.4g} in"), (k / IN if (made_in(by, unit) if by else unit) == "mm" else k / 16)


def screw_room(name) -> tuple:
    """a screw by its name, also with its pitch ("1/4-20", "M6"): (how wide it is, its hole, its socket head's room across, and deep), in the script's numbers"""
    import mill
    s, k = _screw_row(name)
    room = tuple(v * k for v in s[:4])
    mill._s.clear |= {room[1], room[2]}          # (no tap drills, though a few are as wide as one)  # noqa: SLF001
    return room


def _screw_row(name) -> tuple:
    """its row of the table, and what one of that is in the script's numbers"""
    s = str(name).split("x")[0] if str(name)[:1] == "M" else str(name).split("-")[0]
    _need(s in SCREWS_INCH or s in SCREWS_MM, f"{name} is not among the screws here: {', '.join([*SCREWS_INCH, *SCREWS_MM])}")
    return (SCREWS_INCH[s], _inch()) if s in SCREWS_INCH else (SCREWS_MM[s], _inch() / IN)


def clamp_for(shaft, unit="inch") -> tuple:
    """what holds a collar or a coupling on a shaft of up to 2 in or 50 mm: (its clamping screw, the slit's width in the script's numbers, the set screw for one without a slit); None: too thick. shaft, unit: as typed"""
    kin = made_in(shaft, unit)
    one, size = typed(kin)[0], shaft * (1 if kin == unit else IN if kin == "mm" else 1 / IN)
    row = next((r for r in (CLAMPS_MM if kin == "mm" else CLAMPS_INCH) if size <= r[0] + 1e-6), None)
    return row and (row[1], row[2] * one, row[3])


def bolt_pattern(name) -> tuple:
    """a usual bolt circle by its name: (how many screws, the circle's diameter in the script's numbers, the screw)"""
    n, circle, screw = BOLT_PATTERNS[name]
    return n, circle * _inch(), screw


def key_for(bore, unit="inch") -> tuple:
    """(KEYS_MM or KEYS_INCH, whichever such a bore is made by (made_in()), its row there or None, one of that table in the script's numbers). bore, unit: as typed"""
    kin = made_in(bore, unit)
    keys, size = (KEYS_MM if kin == "mm" else KEYS_INCH), bore * (1 if kin == unit else IN if kin == "mm" else 1 / IN)
    return keys, next((r for r in keys if size <= r[0] + 1e-6), None), typed(kin)[0]


def usual_key(bore, unit="inch", field="bore") -> tuple:
    """the keyway for this bore, and its set screw: (width, depth in the bore's wall, screw, how wide that is), lengths in the script's numbers. bore, unit: as typed"""
    keys, row, one = key_for(bore, unit)
    said, least = typed(unit)[1], 6 if keys is KEYS_MM else 0.3125
    _need(row, f"there is no usual keyway for so wide a bore: up to {said(keys[-1][0] * one)}. Choose none or own", field)
    _need(bore * typed(unit)[0] >= (least - 1e-6) * one, f"there is no usual keyway for so small a bore: from {said(least * one)}. Choose none or own", field)
    screw, big = OVER_KEY.get(row[1], row[3:]) if keys is KEYS_INCH else row[3:]
    return row[1] * one, row[2] * one, screw, big * one


def key_corner(wide, deep, long) -> float:
    """how round a keyway's corners stay: as the end mill that is stout enough for a bore so long"""
    k = _inch()
    mills = [r * k for r in (0.048, 0.064, 0.0795, 0.0955, 0.1265) if r * k <= min(0.42 * wide, 0.8 * deep)] or [min(0.34 * wide, 0.8 * deep)]
    return next((r for r in mills if r > 0.05 * k and 15 * r >= long + 0.03 * k), mills[-1])


KEY_MILLS = (0.09375, 0.125, 0.15625, 0.1875, 0.25, 0.375)


def key_reach(wide) -> float:
    """how long a bore may be at most for an end mill that goes through a keyway so wide: eight times its diameter"""
    k = _inch()
    return 8 * max([d * k for d in KEY_MILLS if d * k <= 0.87 * wide], default=0)


def key_room(wide, long, field="key_wide") -> float:
    """How much deeper than the key a keyway goes, so that its round corners lie beyond the key and nothing has to be filed: the radius of an end mill that goes through the keyway and is stout enough
    for a bore so long. Where there is none it is said at field"""
    k = _inch()
    # (a little rounder than the end mill, so that it goes round there and doesn't stand still)
    good, most = [0.525 * d * k for d in KEY_MILLS if d * k <= 0.87 * wide and 8 * d * k >= long - 1e-6], key_reach(wide)
    _need(good, f"a keyway {wide / k:.3g} in wide is milled in a bore of {most / k:.3g} in at most, not in one of {long / k:.3g} in: that is work for a broach. Make it shorter, or choose one without a key", field)
    return good[0]


def keyed_bore(dia, long, within="as it comes", wide=0, deep=0, angle=0, top=0, room=0):
    """A bore round Z, from z = top down, to subtract: with its fit, and with a keyway where wide and deep say one. angle: where the keyway is, 0 is to the right.
    Its corners stay as round as the cutter, and how far it is from there to the bore's other side stands under Sizes to check. room: so much deeper than the key it goes, with corners as round (key_room())."""
    from build123d import Align, Axis, Cylinder, Pos, Rectangle, Rot, extrude, fillet
    import mill
    out = Pos(0, 0, top) * Cylinder(dia / 2, long, align=(Align.CENTER, Align.CENTER, Align.MAX))
    mill._s.clear.add(dia)  # noqa: SLF001
    if within != "as it comes":
        mill.hold_size("hole", dia, within)
    if wide and deep:
        _need(wide < 0.7 * dia, "too wide for this bore", "key_wide")
        corner = room or key_corner(wide, deep, long)
        deep += room
        mill._s.clear.add(2 * corner)  # noqa: SLF001
        slot = Pos(dia / 4 + deep / 2, 0) * Rectangle(dia / 2 + deep, wide)
        slot = fillet(slot.vertices().group_by(Axis.X)[-1], corner)
        out += Pos(0, 0, top) * Rot(0, 0, angle) * extrude(slot, -long)
        mill.size_to_check("Across the bore, to the bottom of the keyway", dia + deep)
        if room:
            mill.say_note("The keyway is deeper than the key, so that the round corners which the cutter leaves are out of its way.")
        else:
            mill.say_note("The keyway's corners stay as round as the cutter: take the key's edges off by as much, or file them out.")
    return out


def bolt_circle(circle, count, wide, long, start=0, top=0):
    """count holes on a circle round Z, from z = top down, to subtract. start: the angle of the first, 0 is to the right"""
    from build123d import Align, Cylinder, PolarLocations, Pos
    return Pos(0, 0, top) * PolarLocations(circle / 2, count, start_angle=start) * Cylinder(wide / 2, long, align=(Align.CENTER, Align.CENTER, Align.MAX))


def around(circle, count, start=0, z=0) -> list:
    """the places of a bolt circle as (x, y, z), for tapped_hole() or reamed_hole()"""
    return [(circle / 2 * math.cos(math.radians(start + 360 * i / count)), circle / 2 * math.sin(math.radians(start + 360 * i / count)), z) for i in range(count)]


def curve_face(at, places):
    """A closed curve at(t) -> (x, y) as a face, in arcs that lie within 0.0001 in of it and go into one another without a corner. places: from where to where, with every t between at which
    the curve changes its kind"""
    import gear_teeth
    import mill
    k = IN / _inch()
    mm = lambda t: tuple(v * k for v in at(t))          # noqa: E731
    pieces = [q for a, b in zip(places, places[1:]) for q in gear_teeth.as_arcs(mm, a, b)]
    return mill.drawn_face([tuple(v / k for v in p) for p in gear_teeth._joined(pieces)])  # noqa: SLF001


# ------------------------------------------------------------------ screws with their heads, seals, openings and ports
def _k() -> float:
    """a millimetre in the script's unit"""
    import mill
    return mill._inch() / 25.4


class Screw:
    """what a screw needs, in the script's unit: size, hole it goes through, head across and sink deep for a socket head, flat across and flat_deep for a flat one (0: there is none here), angle of that"""
    def __init__(self, name):
        row, k = _screw_row(name)
        self.name = name
        self.size, self.hole, self.head, self.sink = (round(v, 5) for v in screw_room(name))
        self.flat, self.angle = round(row[4] * k, 5), 90 if str(name)[0] == "M" else 82
        self.flat_deep = (self.flat - self.hole) / 2 / tan(radians(self.angle / 2)) if self.flat else 0

    def deep(self, head) -> float:
        """how deep a head of this kind goes in: "flat", "socket" or "on top" """
        return self.flat_deep if head == "flat" else self.sink if head == "socket" else 0


def screw(name) -> Screw:
    """The sizes for a screw by its thread, as "M4" or "#8-32": screw("M4").hole"""
    return Screw(name)


def screw_hole(name, thick, head="flat", at=((0, 0),), z=0):
    """Holes that a screw goes through from above, with the room for its head, to subtract from the part: head "flat", "socket" or "on top"; at: their places on the top at the height z"""
    s = screw(name)
    _need(head != "flat" or s.flat, f"no flat head is known here for {name}")
    from build123d import Align, Cone, Cylinder, Pos
    top, out = (Align.CENTER, Align.CENTER, Align.MAX), None
    one = Cylinder(s.hole / 2, thick, align=top)
    if head == "flat":
        one += Cone(s.hole / 2, s.flat / 2, s.flat_deep, align=top)
    elif head == "socket":
        one += Cylinder(s.head / 2, s.sink, align=top)
    for x, y in at:
        put = Pos(x, y, z) * one
        out = put if out is None else out + put
    return out


class Cord:
    """O-ring cord and its groove, in the script's unit: thick, deep and wide, and off: how much deeper it may be"""
    def __init__(self, name):
        k, (c, d0, d1, w0, w1) = _k(), CORDS[name]
        self.name, self.thick, self.deep, self.off, self.wide = name, c * k, d0 * k, (d1 - d0) * k, round((w0 + w1) / 2 * k, 3 if k == 1 else 4)


def cord(name) -> Cord:
    """The groove for O-ring cord by its thickness, as "2 mm" or "0.103 in" """
    return Cord(name)


def opening_room(kind, own=(0, 0)) -> tuple:
    """(across, high: all that has to be free outside; across, high of the hole itself), in the script's unit"""
    k = _k()
    if kind in GLANDS:
        d, room = float(GLANDS[kind][0][1:].split("x")[0]), GLANDS[kind][1]
        return tuple(v * k for v in (room, room, d, d))
    if kind in HOLES:
        d, room = HOLES[kind]
        return tuple(v * k for v in (room, room, d, d))
    if kind in DSUB:
        a, c, b = DSUB[kind]
        return tuple(v * k for v in (b + 6, 12.6, b + 3, c))
    if kind == ROUND24:
        return tuple(v * k for v in (26, 31, 24.1, 27))
    if kind in METERS:
        w, h, *room = METERS[kind]
        return tuple(v * k for v in (*room, w + 1, h + 1))
    if kind in FANS:
        d, square, hole, frame = FANS[kind]
        return tuple(v * k for v in (frame, frame, square + hole, square + hole))
    w, h = own
    h = h or w
    return w, h, w, h


def opening(kind, at, face="-Y", deep=5, own=(0, 0)):
    """The hole for a plug, a gland or a button in a wall, to subtract from the part, with the threads for its screws.

    kind   one of the names in GLANDS, HOLES, DSUB, METERS, FANS, or ROUND24; anything else: own=(diameter, 0) for a round hole, own=(wide, high) for one with corners
    at     its middle on the wall's outside, (x, y, z); face: the side that is; deep: how thick the wall is
    """
    import mill
    from build123d import Circle, Plane, Polygon, Pos, Rectangle, Vector, extrude, fillet
    k, f = _k(), mill._face(face)
    n, more = Vector(*mill.FACES[f]), 2 * k          # (it goes on a little into the room behind the wall)
    right = Vector(1, 0, 0) if f[1] == "Z" else Vector(0, 0, 1).cross(n)
    up, p = n.cross(right), Vector(*at)
    on = Plane(origin=p, x_dir=right, z_dir=n)
    place = lambda x, y: tuple(p + right * x + up * y)          # noqa: E731
    thread = lambda name, *xy: mill.tapped_hole(name, at=[place(*q) for q in xy], face=f, depth=deep, drill_depth=deep + more, tip=False)          # noqa: E731
    if kind in GLANDS:
        return thread(GLANDS[kind][0], (0, 0))
    if kind in HOLES:
        return extrude(on * Circle(HOLES[kind][0] / 2 * k), -(deep + more))
    if kind == ROUND24:
        return extrude(on * Circle(12.05 * k), -(deep + more)) + thread("M3", (-9.5 * k, 12 * k), (9.5 * k, -12 * k))
    if kind in DSUB:
        a, c, b = (v * k for v in DSUB[kind])
        low = a / 2 - c * tan(radians(10))
        d = Polygon((-a / 2, c / 2), (-low, -c / 2), (low, -c / 2), (a / 2, c / 2), align=None)
        return extrude(on * fillet(d.vertices(), 3.4 * k), -(deep + more)) + thread("#4-40", (-b / 2, 0), (b / 2, 0))
    if kind in FANS:
        d, square, hole, _ = (v * k for v in FANS[kind])
        out = extrude(on * Circle(d / 2), -(deep + more))
        for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            out += extrude(Plane(origin=place(x * square / 2, y * square / 2), x_dir=right, z_dir=n) * Circle(hole / 2), -(deep + more))
        return out
    if kind in METERS:
        # a round cutter goes a little into each corner, so that a square case goes in; the frame hides it
        w, h, r = METERS[kind][0] * k, METERS[kind][1] * k, 1.6 * k
        flat = Rectangle(w, h)
        for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            flat += Pos(x * (w / 2 - 0.7 * r), y * (h / 2 - 0.7 * r)) * Circle(r)
        return extrude(on * flat, -(deep + more))
    w, h = own
    if not h:
        return extrude(on * Circle(w / 2), -(deep + more))
    r = min(2.5 * k, 0.45 * min(w, h))
    return extrude(on * fillet(Rectangle(w, h).vertices(), r), -(deep + more))


class Port:
    """a port for a pipe fitting, in the script's unit: thread, turns: how deep it goes, deep: how deep the drill goes, room: across, for the fitting, bore: the widest bore behind it, drill and size: its hole and its thread, across, mouth: (across, deep, steep) or None"""
    def __init__(self, name):
        import mill
        k = _k()
        self.name, self.thread = name, PORTS[name][0]
        self.turns, self.deep, self.room, self.bore = (v * k for v in PORTS[name][1:])
        spec, inch = mill.thread_spec(self.thread), mill._inch()
        self.drill, self.size = spec["drill"] * inch, spec["major"] * inch
        self.mouth = (MOUTHS[name][0] * k, MOUTHS[name][1] * k, MOUTHS[name][2]) if name in MOUTHS else None


def port(name) -> Port:
    """The sizes of a port by its name, as "1/4 NPT", "G 1/4" or "SAE 6": port("G 1/4").room"""
    return Port(name)


def port_hole(name, at, face="+Z"):
    """The threaded hole for a pipe fitting, to subtract from the part. at: (x, y, z) on the side that face says. The bore behind it is yours to add.
    The mouth of an O-ring port is not in it: its steep wall takes a port tool, and an end mill would leave metal where the ring lies. Its sizes: port(name).mouth"""
    import mill
    p, more = port(name), _k() if name in MOUTHS else 0
    return mill.tapped_hole(p.thread, at=[at], depth=p.turns + more, drill_depth=p.deep + more, tip=False, face=mill._face(face))
