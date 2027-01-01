"""mill: what a part's geometry can't say, for the PART tab's build123d scripts.

    from build123d import *
    from mill import *

    units("inch")                                  # the script's numbers; without it build123d's mm
    part = Box(5, 4, 0.75, align=(Align.MIN, Align.MIN, Align.MAX))
    part -= tapped_hole("1/4-20", at=[(1, 1), (4, 1)], depth=0.5)
    setup("top")                                   # the model's X0 Y0 Z0 is the program's
    vise(jaws="Y", grip=0.25)
    setup("bottom", face="-Z", origin="corner")

A part drawn in another program comes in as a STEP file: part = step(), or step(up="-Y") with its front up.

A thread is declared, not modelled: tapped_hole() is the tap drill's hole, and the thread is kept
with it so a program can be checked for it. A hole with a fit is declared too: reamed_hole(0.2505, at=[(2, 2)]).
Holes that are there already, as in a STEP file, get theirs by their size: thread_holes("1/4-20", 0.201), ream_holes(0.25).
The script fails if a declared hole is not in the part.
Letters and lines cut into a face are declared as well, and are not in the shape: engrave("PN 1042", at=(2, 1), height=0.125).
What a size may be off is said with tolerance(0.005) for all of them and hold_size("hole", 0.5, "H7") for one: the program then holds it.
So are shapes carved with a V tool: carve(Text("A8", 0.5), depth=0.1), and letters of a real font: carve_text("ALOHA", at=(2, 1), height=0.5).
What is declared here says what the part needs, not how a program is written.

Only functions that make geometry import build123d, so the tables here can be tested without it.
"""
from __future__ import annotations

import math
import os
import re

import sign_text
import stick_font
from gear_teeth import belt_pulley, clock_wheel, gear_rack, ring_gear, spur_gear
from machine_parts import KEYS_INCH, KEYS_MM, around, as_made, bolt_circle, bolt_pattern, clamp_for, cord, curve_face, key_for, key_reach, key_room, keyed_bore, made_in, opening, opening_room, port, port_hole, screw, screw_hole, screw_room, typed, usual_key

__all__ = ["units", "need", "size_to_check", "say_note", "spur_gear", "ring_gear", "gear_rack", "clock_wheel", "belt_pulley", "typed", "made_in", "as_made", "screw_room", "usual_key", "key_for", "key_reach", "key_room", "keyed_bore", "bolt_circle", "bolt_pattern", "around", "curve_face", "screw", "screw_hole", "clamp_for", "KEYS_INCH", "KEYS_MM", "cord", "opening", "opening_room", "port", "port_hole", "show", "step", "tapped_hole", "reamed_hole", "circlip_groove", "thread_holes", "ream_holes", "break_edges", "tolerance", "hold_size", "fit", "tol", "engrave", "engrave_lines", "carve", "carve_text", "text_pocket", "own_font", "drawn_face", "look_at", "setup", "vise", "clamp", "soft_jaws", "plate"]

FACES = {"+X": (1, 0, 0), "-X": (-1, 0, 0), "+Y": (0, 1, 0), "-Y": (0, -1, 0), "+Z": (0, 0, 1), "-Z": (0, 0, -1)}
METHODS = ("thread_mill", "machine_tap", "hand_tap")
THROUGH = 20.0            # inches: longer than any part this mill holds
STEP_FILE = "/home/pyodide/part.step"      # where the page puts the STEP file kept with the program
# to the right and up on a face, as one looks at it when that side is on top (TURN in planner/part_geom.js)
LOOK = {"+X": ((0, 0, -1), (0, 1, 0)), "-X": ((0, 0, 1), (0, 1, 0)), "+Y": ((1, 0, 0), (0, 0, -1)), "-Y": ((1, 0, 0), (0, 0, 1)),
        "+Z": ((1, 0, 0), (0, 1, 0)), "-Z": ((1, 0, 0), (0, -1, 0))}
# the sides of a block as somebody sees them who looks at them: X goes to the right, Y up, and the side faces him
LOOKS = {"top": ((1, 0, 0), (0, 1, 0), (0, 0, 1)), "bottom": ((1, 0, 0), (0, -1, 0), (0, 0, -1)), "front": ((1, 0, 0), (0, 0, 1), (0, -1, 0)),
         "back": ((-1, 0, 0), (0, 0, 1), (0, 1, 0)), "left": ((0, -1, 0), (0, 0, 1), (-1, 0, 0)), "right": ((0, 1, 0), (0, 0, 1), (1, 0, 0))}
UP = {"+Z": (0, 0, 0), "-Z": (180, 0, 0), "+Y": (90, 0, 0), "-Y": (-90, 0, 0), "+X": (0, -90, 0), "-X": (0, 90, 0)}

# numbered screws' outside diameters, inch
NUMBERED = {0: 0.060, 1: 0.073, 2: 0.086, 3: 0.099, 4: 0.112, 5: 0.125, 6: 0.138, 8: 0.164, 10: 0.190, 12: 0.216}
COARSE = {"#0": 80, "#1": 64, "#2": 56, "#3": 48, "#4": 40, "#5": 40, "#6": 32, "#8": 32, "#10": 24, "#12": 24,
          "1/4": 20, "5/16": 18, "3/8": 16, "7/16": 14, "1/2": 13, "9/16": 12, "5/8": 11, "3/4": 10, "7/8": 9, "1": 8}
# the usual (about 75 % thread) tap drills, inch; other sizes are worked out from the pitch
DRILLS = {("#2", 56): 0.0700, ("#4", 40): 0.0890, ("#4", 48): 0.0935, ("#5", 40): 0.1015, ("#6", 32): 0.1065, ("#6", 40): 0.1130,
          ("#8", 32): 0.1360, ("#8", 36): 0.1360, ("#10", 24): 0.1495, ("#10", 32): 0.1590,
          ("1/4", 20): 0.2010, ("1/4", 28): 0.2130, ("5/16", 18): 0.2570, ("5/16", 24): 0.2720,
          ("3/8", 16): 0.3125, ("3/8", 24): 0.3320, ("7/16", 14): 0.3680, ("7/16", 20): 0.3906,
          ("1/2", 13): 0.4219, ("1/2", 20): 0.4531, ("5/8", 11): 0.5313, ("5/8", 18): 0.5781,
          ("3/4", 10): 0.6563, ("3/4", 16): 0.6875}
# NPT: threads per inch, outside diameter of the pipe, tap drill (not reamed)
NPT = {"1/16": (27, 0.3125, 0.2460), "1/8": (27, 0.405, 0.3390), "1/4": (18, 0.540, 0.4375), "3/8": (18, 0.675, 0.5781),
       "1/2": (14, 0.840, 0.7188), "3/4": (14, 1.050, 0.9219), "1": (11.5, 1.315, 1.1563)}
# parallel pipe threads, ISO 228: threads per inch, outside diameter and tap drill in millimetres (two tables; they are up to 0.2 apart in the drill)
BSP = {"1/8": (28, 9.728, 8.8), "1/4": (19, 13.157, 11.8), "3/8": (19, 16.662, 15.25), "1/2": (14, 20.955, 19), "3/4": (14, 26.441, 24.5), "1": (11, 33.249, 30.75)}
METRIC_COARSE = {2: 0.4, 2.5: 0.45, 3: 0.5, 4: 0.7, 5: 0.8, 6: 1.0, 8: 1.25, 10: 1.5, 12: 1.75, 14: 2.0, 16: 2.0, 20: 2.5}


def thread_spec(text: str) -> dict:
    """A thread's name as {name, kind, major, pitch, drill}, all in inches."""
    s = re.sub(r"\s+", " ", str(text).strip().upper().replace(chr(215), "X"))
    m = re.fullmatch(r"M(\d+(?:\.\d+)?)(?: ?X ?(\d+(?:\.\d+)?))?", s)
    if m:
        d = float(m[1])
        pitch = float(m[2]) if m[2] else METRIC_COARSE.get(d)
        if not pitch or pitch >= d:
            raise ValueError(f"{text}: give the pitch, e.g. M{d:g}x1")
        return {"name": f"M{d:g}x{pitch:g}", "kind": "metric", "major": d / 25.4, "pitch": pitch / 25.4,
                "drill": (d - pitch) / 25.4}
    m = re.fullmatch(r"(\d+(?:/\d+)?)(?:-(\d+(?:\.\d+)?))? ?NPT", s)
    if m:
        if m[1] not in NPT:
            raise ValueError(f"{text}: NPT sizes are {', '.join(NPT)}")
        tpi, major, drill = NPT[m[1]]
        if m[2] and float(m[2]) != tpi:
            raise ValueError(f"{text}: {m[1]} NPT has {tpi:g} threads per inch")
        return {"name": f"{m[1]}-{tpi:g} NPT", "kind": "npt", "major": major, "pitch": 1 / tpi, "drill": drill}
    m = re.fullmatch(r"G ?(\d+(?:/\d+)?)(?:-(\d+))?", s)
    if m:
        if m[1] not in BSP or m[2] and int(m[2]) != BSP[m[1]][0]:
            raise ValueError(f"{text}: parallel pipe threads are G{', G'.join(BSP)}")
        tpi, major, drill = BSP[m[1]]
        return {"name": f"G{m[1]}-{tpi}", "kind": "bsp", "major": major / 25.4, "pitch": 1 / tpi, "drill": drill / 25.4}
    m = re.fullmatch(r"(#?)(\d+(?:/\d+)?|\d+ \d+/\d+|\d*\.\d+)(?:-(\d+))?(?: ?UN[CFR]?| ?UNEF)?", s)
    if m:
        size, tpi = m[2], int(m[3]) if m[3] else None
        numbered = bool(m[1]) or (size in ("0", "2", "3", "4", "5", "6", "8", "10", "12") and tpi is not None and tpi >= 24)
        if numbered:
            if not size.isdigit() or int(size) not in NUMBERED:
                raise ValueError(f"{text}: numbered screws are #{', #'.join(map(str, NUMBERED))}")
            major, key = NUMBERED[int(size)], "#" + size
        else:
            major, key = sum(_fraction(p) for p in size.split()), size
        tpi = tpi or COARSE.get(key)
        if not tpi:
            raise ValueError(f"{text}: give the threads per inch, e.g. {key}-20")
        if major <= 0 or 1 / tpi >= major:
            raise ValueError(f"{text} is not a thread")
        drill = DRILLS.get((key, tpi)) or round(major - 0.75 * 1.299038 / tpi, 4)
        return {"name": f"{key}-{tpi}", "kind": "un", "major": major, "pitch": 1 / tpi, "drill": drill}
    raise ValueError(f"{text!r} is not a thread this knows: write it like 1/4-20, #10-32, M6x1 or 1/8-27 NPT")


def _fraction(s: str) -> float:
    a, _, b = s.partition("/")
    if b and float(b) == 0:
        raise ValueError(f"{s} is not a size")
    return float(a) / float(b) if b else float(a)


class _State:
    def __init__(self):
        self.units = "mm"
        self.used = False          # a length has been taken: units() is too late
        self.shown = None
        self.threads = []
        self.reams = []
        self.grooves = []          # round the wall of a bore: circlip_groove()
        self.clear = set()         # diameters that are no tap drill's, though they may be as wide as one: what machine_parts.py makes for screws and shafts
        self.by_size = []          # (thread or None, size, method): of holes the part has already
        self.tight = []            # what sizes may be off: tolerance(), hold_size()
        self.drawn_tight = []      # diameters with a tolerance in a STEP file: (mm, lo, hi)
        self.broken = 0.0          # how wide the chamfer on sharp edges is to be
        self.marks = []
        self.cut_out = []          # texts of text_pocket()
        self.setups = []
        self.holding = []
        self.notes = []
        self.checks = []           # sizes to measure that the drawing can't know by itself: size_to_check()
        self.says = []             # what is worth knowing of the part: say_note()
        self.teeth = None          # where its teeth are, that a drawing says once and not flank by flank: {"r": [from, to]} round Z, or {"y": [from, to]} (gear_teeth.py)
        self.bodies = []           # what a STEP file with several has: _bodies()
        self.nest = []             # several parts out of one plate: collect()'s of each
        self.inside = False        # this script is one of those
        self.looks = None          # which side look_at() has turned up: (its X, its Y, outward, where its zero is on the part)
        self.sheet = None          # what sheet_metal.py found out about the part, when the page asked for it
        self.found = None          # the part itself, as collect() had it: for who asks more about it (RUN in part_worker.js)


_s = _State()


def reset() -> None:
    global _s
    _s = _State()


def _inch() -> float:
    """One inch in the script's numbers."""
    return 1.0 if _s.units == "inch" else 25.4


def _number(v, what: str, positive: bool = True) -> float:
    v = float(v)
    if not math.isfinite(v) or (positive and v <= 0):
        raise ValueError(f"{what} must be a {'positive ' if positive else ''}number")
    return v


def _on_part(p) -> list:
    """A place of the side that look_at() has turned up, as a place of the part."""
    if _s.looks is None:
        return list(p)
    x, y, out, zero = _s.looks
    return [z + p[0] * a + p[1] * b + p[2] * c for z, a, b, c in zip(zero, x, y, out)]


def _part_face(f: str) -> str:
    """The same for a direction: "+Z" is the side that is up."""
    if _s.looks is None:
        return f
    d = [sum(q * w[a] for q, w in zip(FACES[f], _s.looks)) for a in range(3)]
    return next(name for name, n in FACES.items() if all(abs(a - b) < 1e-9 for a, b in zip(n, d)))


def _top_up(part):
    """The part as it was before look_at() has turned it."""
    if _s.looks is None:
        return part
    from build123d import Plane
    x, _, out, zero = _s.looks
    _s.looks = None
    return part.moved(Plane(origin=zero, x_dir=x, z_dir=out).location)


def look_at(side, part, size, middle=False):
    """The part turned so that one of its sides is up, to work on that as on the top: part = look_at("front", part, (4, 3, 1)).

    side    "top", "bottom", "front", "back", "left" or "right"
    size    the block the part is cut from, (x, y, z): its top is at Z0
    middle  where that block's zero is, in X and Y: False its left front corner, True its middle
    From there on X goes to the right and Y up, as somebody sees it who looks at that side, from its lower left corner (middle=True:
    from its middle), and Z0 is that side of the block. tapped_hole(), engrave() and the like need no face= then.
    Afterwards look at the "top" again: part = look_at("top", part, (4, 3, 1)).
    """
    from build123d import Plane
    name = str(side).strip().lower()
    if name not in LOOKS:
        raise ValueError(f"look_at() knows the sides {', '.join(LOOKS)}")
    long, wide, high = (_number(v, "size") for v in size)
    _s.used = True
    part = _top_up(part)
    if name == "top":
        return part
    x, y, out = LOOKS[name]
    lo, hi = ((-long / 2, -wide / 2, -high), (long / 2, wide / 2, 0.0)) if middle else ((0.0, 0.0, -high), (long, wide, 0.0))
    zero = [a if q + r > 0 or s < 0 else b for a, b, q, r, s in zip(lo, hi, x, y, out)]
    if middle:
        zero = [z + (q + r) * (b - a) / 2 for z, a, b, q, r in zip(zero, lo, hi, x, y)]
    _s.looks = (x, y, out, zero)
    return part.moved(Plane(origin=zero, x_dir=x, z_dir=out).location.inverse())


def _face(face: str) -> str:
    f = str(face).upper()
    if len(f) == 1:
        f = "+" + f
    if f not in FACES:
        raise ValueError(f"face is one of {', '.join(FACES)}")
    return f


def units(name: str) -> None:
    """What the script's numbers are: "inch" or "mm" (build123d's own, the default)."""
    n = {"IN": "inch", "INCH": "inch", "INCHES": "inch", "MM": "mm"}.get(str(name).strip().upper())
    if n is None:
        raise ValueError('units is "inch" or "mm"')
    if _s.used and n != _s.units:
        raise ValueError("units() goes at the top, before the first hole or holding")
    _s.units = n


def need(ok, says: str, name: str = "") -> None:
    """What has to be so before anything is built: need(bore < hub, "too big for this hub", "bore").
    Else the page says it at the field of the size with this name, and nothing is made."""
    if not ok:
        raise ValueError(f"At {name}: {says}" if name else str(says))


def size_to_check(what, size, off=None) -> None:
    """A size that somebody can measure on the made part and that its faces don't say, as over two pins in a gear: size_to_check("Over two pins of 0.216", 3.2874, (-0.002, 0)).
    It stands under Sizes to check on the setup sheet, and on the drawing. off: what it may be off, from the first to the second"""
    _s.checks.append({"what": " ".join(str(what).split())[:120], "size": float(size), **({"lo": float(off[0]), "hi": float(off[1])} if off else {})})


def say_note(text) -> None:
    """Something worth knowing of the part, for its card, the setup sheet and the drawing"""
    _s.says.append(" ".join(str(text).split())[:400])


def show(part) -> None:
    """The finished part, when it isn't in a variable called part."""
    _s.shown = part


def tapped_hole(thread, at=(0, 0), depth=None, method=None, face="+Z", drill=None, drill_depth=None, tip=True):
    """The tap drill's hole for a thread, to subtract from the part.

    at      (x, y) on a surface at Z0, or (x, y, z); or a list of them
    depth   of full thread; None goes through
    method  "thread_mill", "machine_tap" or "hand_tap"; None: any will do
    face    the side it is drilled from ("+Z" is the top); the others need (x, y, z)
    drill, drill_depth   override the tap drill's diameter and its full-diameter depth
    tip     the 118 degree point below drill_depth (a blind hole only)
    """
    from build123d import Plane, Solid
    spec = thread_spec(thread)
    if method is not None and method not in METHODS:
        raise ValueError(f"method is one of {', '.join(METHODS)}")
    if spec["kind"] == "bsp" and method is None:
        method = "hand_tap"          # (its flanks stand at 55 degrees: the thread mills here cut 60)
    f = _face(face)
    k = _inch()
    _s.used = True
    dia = _number(drill, "drill") if drill is not None else spec["drill"] * k
    if not spec["major"] * k * 0.5 < dia < spec["major"] * k:
        raise ValueError(f"a {dia:g} drill is not a tap drill for {spec['name']} ({_s.units})")
    full = None if depth is None else _number(depth, "depth")
    if full is None:
        deep = THROUGH * k
    else:
        deep = _number(drill_depth, "drill_depth") if drill_depth is not None else full + 3 * spec["pitch"] * k
        if deep < full:
            raise ValueError("drill_depth is less than the depth of thread")
    n = FACES[f]
    out = None
    for p in _places(at, f):
        down = Plane(origin=p, z_dir=tuple(-c for c in n))
        hole = Solid.make_cylinder(dia / 2, deep, down)
        if full is not None and tip:
            hole = hole + Solid.make_cone(dia / 2, 0, dia / 2 / math.tan(math.radians(59)), down.offset(deep))
        out = hole if out is None else out + hole
        _s.threads.append({"thread": spec["name"], "kind": spec["kind"], "major": spec["major"] * k, "pitch": spec["pitch"] * k,
                           "drill": dia, "at": _on_part(p), "face": _part_face(f), "depth": full, "drill_depth": None if full is None else deep,
                           "method": method})
    return out


def _places(at, f):
    """at= as a list of (x, y, z)."""
    at = list(at)
    if not at:
        raise ValueError("at needs at least one place")
    out = []
    for p in [at] if isinstance(at[0], (int, float)) else at:
        p = tuple(float(v) for v in p)
        if len(p) == 2 and f == "+Z":
            p += (0.0,)
        if len(p) != 3:
            raise ValueError("at is (x, y) on the top at Z0, else (x, y, z)")
        out.append(p)
    return out


def reamed_hole(dia, at=(0, 0), depth=None, face="+Z", drill_depth=None, tip=True):
    """A hole with a fit, for a dowel or a pin, to subtract from the part: drilled under size, then reamed.

    dia     the finished size, which is the reamer's: 0.2495 holds a 1/4 dowel, in 0.2505 it slides
    at      (x, y) on a surface at Z0, or (x, y, z); or a list of them
    depth   that has the full size; None goes through
    face    the side it is made from ("+Z" is the top); the others need (x, y, z)
    drill_depth   how deep the drill goes with its full diameter; None: as much further as a reamer's lead needs
    tip     the 118 degree point below drill_depth (a blind hole only)
    """
    from build123d import Plane, Solid
    f = _face(face)
    k = _inch()
    _s.used = True
    dia = _number(dia, "dia")
    full = None if depth is None else _number(depth, "depth")
    if full is None:
        deep = THROUGH * k
    else:
        # (the lead of a reamer: reamLead() in part_cam.js, and a little for the chips)
        deep = _number(drill_depth, "drill_depth") if drill_depth is not None else full + min(0.06 * k, dia / 4) + 0.02 * k
        if deep < full:
            raise ValueError("drill_depth is less than the depth that is reamed")
    n = FACES[f]
    out = None
    for p in _places(at, f):
        down = Plane(origin=p, z_dir=tuple(-c for c in n))
        hole = Solid.make_cylinder(dia / 2, deep, down)
        if full is not None and tip:
            hole = hole + Solid.make_cone(dia / 2, 0, dia / 2 / math.tan(math.radians(59)), down.offset(deep))
        out = hole if out is None else out + hole
        _s.reams.append({"name": f"{dia:g} reamed hole", "dia": dia, "at": _on_part(p), "face": _part_face(f), "depth": full, "drill_depth": None if full is None else deep})
    return out


def circlip_groove(bore, dia, wide, at=(0, 0, 0), face="+Z"):
    """A groove round the wall of a bore, for a circlip, to subtract from the part when the bore is in it.

    bore    the bore's diameter
    dia     the groove's, wide: from its one side to the other
    at      (x, y, z) of the bore's middle, at the side of the groove that is nearer to the open end; or a list of them
    face    the side it is cut from ("+Z" is the top)
    """
    from build123d import Plane, Solid
    f = _face(face)
    _s.used = True
    bore, dia, wide = _number(bore, "bore"), _number(dia, "dia"), _number(wide, "wide")
    if not bore < dia < 1.5 * bore:
        raise ValueError(f"a groove {dia:g} wide across is none for a {bore:g} bore")
    n, out = FACES[f], None
    for p in _places(at, f):
        ring = Solid.make_cylinder(dia / 2, wide, Plane(origin=p, z_dir=tuple(-c for c in n)))
        out = ring if out is None else out + ring
        _s.grooves.append({"bore": bore, "dia": dia, "wide": wide, "at": _on_part(p), "face": _part_face(f)})
    return out


def thread_holes(thread, dia, method=None) -> None:
    """A thread for every hole of this size that the part has already: a STEP file says nothing of threads.

    dia     the holes' size as drawn, for which the thread's tap drill is about right
    method  "thread_mill", "machine_tap" or "hand_tap"; None: any will do
    Where they are, how deep and from which side is taken from the part. A blind hole's thread ends three turns over its bottom.
    """
    spec, k = thread_spec(thread), _inch()
    if method is not None and method not in METHODS:
        raise ValueError(f"method is one of {', '.join(METHODS)}")
    dia = _number(dia, "dia")
    if not spec["major"] * k * 0.5 < dia < spec["major"] * k:
        raise ValueError(f"a {dia:g} hole is no size for {spec['name']} ({_s.units})")
    _s.used = True
    _s.by_size.append((spec, dia, method))


def ream_holes(dia) -> None:
    """Every hole of this size that the part has already gets a fit: drilled under size, then reamed."""
    _s.used = True
    _s.by_size.append((None, _number(dia, "dia"), None))


# How much a fit allows (ISO 286), in thousandths of a millimetre: for sizes up to 3, 6, 10, 18, 30, 50, 80, 120, 180 and 250 mm
FIT_TO = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250]
FIT_WIDE = {5: [4, 5, 6, 8, 9, 11, 13, 15, 18, 20], 6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29], 7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46],
            8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72], 9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115], 10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185],
            11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290]}
FIT_OFF = {"H": [0] * 10, "G": [2, 4, 5, 6, 7, 9, 10, 12, 14, 15], "F": [6, 10, 13, 16, 20, 25, 30, 36, 43, 50]}
# holes to press something in, in grade 7 only: how far their biggest size is over the drawn one, up to 180 mm
FIT_PRESS = {"K7": [0, 3, 5, 6, 6, 7, 9, 10, 12], "M7": [-2, 0, 0, 0, 0, 0, 0, 0, 0], "N7": [-4, -4, -4, -5, -7, -8, -9, -10, -12]}


class _Within:
    """What a size may be off, from lo to hi: tol(), or fit(), which depends on the size."""
    def __init__(self, lo=0.0, hi=0.0, name=""):
        self.lo, self.hi, self.name = lo, hi, name

    def of(self, size, k):
        if not self.name:
            lo, hi = (round(v, 4 if k > 1 else 5) or v for v in (self.lo, self.hi))      # (one that was worked out in the other unit has a long tail)
            return self.lo, self.hi, f"\u00b1{hi:g}" if self.lo == -self.hi else " ".join(f"{v:+g}" if v else "0" for v in (lo, hi))
        m = re.fullmatch(r"(JS|js|[HGFhgf])(\d+)", self.name)
        n = next((i for i, v in enumerate(FIT_TO) if size / k * 25.4 <= v + 1e-6), None)
        if self.name in FIT_PRESS:
            if n is None or n >= len(FIT_PRESS[self.name]):
                raise ValueError(f"{self.name} is known here up to {FIT_TO[len(FIT_PRESS[self.name]) - 1]} mm: say it with tol(from, to)")
            hi = FIT_PRESS[self.name][n]
            return (hi - FIT_WIDE[7][n]) / 25400 * k, hi / 25400 * k, self.name
        if not m or int(m[2]) not in FIT_WIDE:
            raise ValueError(f"{self.name} is not known here: H, G, F or JS for a hole and h, g, f or js for what goes into it, with a number from 5 to 11, as in H7, and K7, M7 and N7 for a hole. Anything else is said with tol(from, to)")
        if n is None:
            raise ValueError(f"fits are known here up to {FIT_TO[-1]} mm: say it with tol(from, to)")
        wide = FIT_WIDE[int(m[2])][n] / 25400 * k
        if m[1].upper() == "JS":
            return -wide / 2, wide / 2, self.name
        off = FIT_OFF[m[1].upper()][n] / 25400 * k
        return (off, off + wide, self.name) if m[1].isupper() else (-off - wide, -off, self.name)


def tol(a, b=None) -> _Within:
    """How much a size may be off: tol(0.001) either way, tol(0, 0.001) from the first to the second."""
    a = _number(a, "a tolerance", positive=False)
    lo, hi = (-abs(a), abs(a)) if b is None else sorted((a, _number(b, "a tolerance", positive=False)))
    if hi - lo <= 0:
        raise ValueError("a tolerance leaves some room: tol(0.001) or tol(0, 0.001)")
    return _Within(lo, hi)


def fit(name) -> _Within:
    """A fit by its name: fit("H7") for a hole, fit("g6") for what goes into it."""
    return _Within(name=str(name).strip())


def _within(v) -> _Within:
    return v if isinstance(v, _Within) else fit(v) if isinstance(v, str) else tol(v)


def tolerance(within) -> None:
    """What every size of this part may be off, unless it is said otherwise: tolerance(0.005) is plus or minus 0.005."""
    q = _within(within)
    if q.name:
        raise ValueError("a fit goes with a size: hold_size(\"hole\", 0.5, \"H7\")")
    _s.used = True
    _s.tight = [t for t in _s.tight if t["what"] != "all"] + [{"what": "all", "size": 0, "lo": q.lo, "hi": q.hi, "said": q.of(1, 1)[2]}]


def hold_size(what, size, within) -> None:
    """One size that has to be held closer than the rest.

    what    "hole", "pocket", "slot", "boss" or "outside"
    size    as it is drawn: a hole's or a round boss's diameter, or how wide it is in X or Y. All of this size are meant
    within  fit("H7") or just "H7", tol(0.001) or just 0.001 for either way, tol(0, 0.001) from the first to the second
    """
    if what not in ("hole", "pocket", "slot", "boss", "outside"):
        raise ValueError('what is held is a "hole", "pocket", "slot", "boss" or "outside"')
    size, k = _number(size, "size"), _inch()
    lo, hi, said = _within(within).of(size, k)
    if hi - lo < 2e-5 * k:
        raise ValueError("less than 0.00001 in is no tolerance")
    _s.used = True
    one = {"what": what, "size": size, "lo": lo, "hi": hi, "said": said}
    if one not in _s.tight:                             # (said again for the next hole of the same size)
        _s.tight.append(one)


def break_edges(size) -> None:
    """A small 45 degree chamfer on every sharp outside edge that a setup() sees on top: round the part, its pockets and holes.
    Drawings mostly leave edges sharp; a finished part should not cut fingers. The part itself stays as drawn: the cut is
    made by the program, as wide as size."""
    size = _number(size, "size")
    if size > 0.125 * _inch():
        raise ValueError(f"break_edges({size:g}) is for breaking edges, {0.125 * _inch():g} at most: draw a bigger chamfer")
    _s.used = True
    _s.broken = size


def engrave(text, at=None, height=None, depth=None, angle=0, align="center", z=None, face="+Z") -> None:
    """Letters of single lines cut into a flat face: a part number, a serial number, a date. The shape stays as it is.

    text    capitals, small letters, digits and the usual signs; a number will do too; "\\n" begins another line
    at      (x, y): the text's middle, or with align="left" or "right" the middle of that end; on a side (x, y, z);
            None: where there is room for it on the highest flat face, smaller letters if there is not
    height  of a capital; None: 0.125 inch or 3 mm
    depth   below the face; None: 0.005 inch or 0.13 mm
    angle   degrees counterclockwise, looking at the face
    z       the face's height, when it is not the part's highest (on the bottom: not its lowest)
    face    the side it is cut on ("+Z" is the top): it reads right when that side is up
    """
    h = _number(height, "height") if height is not None else 0.125 if _s.units == "inch" else 3.0
    if h < 0.02 * _inch():
        raise ValueError(f"letters {h:g} high are too small to read ({_s.units})")
    if at is None:
        stick_font.strokes_of(str(text), h, str(align).lower().replace("centre", "center"))          # (are there such letters?)
        if angle or z is not None or str(align) != "center":
            raise ValueError("Give at= with angle, align or z: without it the text goes where there is room")
        _mark(" ".join(str(text).split()), "text", str(text), (0, 0) if _face(face)[1] == "Z" else (0, 0, 0), depth, 0, None, face, stick_font.WIDE * h, height=h, align="center", place=height is None)
        return
    name = " ".join(str(text).split())
    _mark(name, "text", stick_font.strokes_of(str(text), h, str(align).lower().replace("centre", "center")), at, depth, angle, z, face, stick_font.WIDE * h, height=h, align=align)


def engrave_lines(lines, depth=None, at=(0, 0), angle=0, z=None, face="+Z", wide=None) -> None:
    """Lines cut into a flat face: a scale, an arrow, a logo. The shape stays as it is.

    lines   a list of lines, each a list of points (x, y) or arcs (centre x, centre y, radius, from, to) in degrees,
            which are joined in that order
    at      where their (0, 0) is: (x, y), on a side (x, y, z)
    wide    the widest a line may get; None: 0.03 inch, and less where lines lie close together
    depth, angle, z, face   as for engrave()
    """
    drawn = stick_font.drawn(lines)
    if wide is None:
        wide = min(0.03 * _inch(), max(0.012 * _inch(), 0.6 * stick_font.apart(drawn, 0.05 * _inch())))
    _mark(f"{len(drawn)} line{'s' if len(drawn) > 1 else ''}", "lines", drawn, at, depth, angle, z, face, _number(wide, "wide"))


def carve(shapes, depth=None, leave=None, at=(0, 0), angle=0, z=None, face="+Z") -> None:
    """Flat shapes carved into a face with a V tool: letters, a logo. The tool goes along their middle, everywhere as deep as they are
    wide there, so that its sides end on the outline and corners come out sharp. The part stays as it is: nothing is subtracted.

    shapes  a sketch or face of build123d on its XY plane, or a list of them: Text("A8", 0.5), make_face(...), Circle(1) - Circle(0.8)
    depth   the deepest it may get: where a shape is wider than that needs, its floor is flat; None: 0.125 inch or 3 mm, less in a thin plate
    leave   shapes that lie in those and stay as high as the face, as the middle of an O does
    at      where the shapes' (0, 0) is: (x, y), on a side (x, y, z)
    angle, z, face   as for engrave()
    """
    faces, holes = _flat_faces(shapes, "carve"), _flat_faces(leave, "leave") if leave is not None else []
    if not faces:
        raise ValueError("There is no closed shape to carve")
    k = _inch()
    faces, holes = _one_of_each(faces, holes, k)
    strokes = [_outline(w, k) for f in [*faces, *holes] for w in f.wires()]
    n = len(faces)
    _mark(f"{n} shape{'s' if n > 1 else ''}", "carve", strokes, at, depth if depth is not None else 0.125 if k == 1 else 3.0, angle, z, face, 0.0, **({"most": True} if depth is None else {}))


def carve_text(text, at=None, height=None, depth=None, angle=0, align="center", font="Sans", z=None, face="+Z") -> None:
    """A text in the letters of a real font, carved with a V tool: a sign, a name plate. As carve() does it; the part stays as it is.

    text    "\\n" begins another line; accents as in Kahului\u02bb\u0101
    at, align, angle, z, face   as for engrave(): without at= it goes where there is room
    height  of a capital; None: 0.5 inch or 12 mm
    depth   the deepest it may get: letters that are wider than that needs get a flat floor; None: 0.125 inch or 3 mm, less in a thin plate
    font    "Sans" or "Serif", or what own_font() gives
    """
    h = _number(height, "height") if height is not None else 0.5 if _s.units == "inch" else 12.0
    if h < 0.04 * _inch():
        raise ValueError(f"letters {h:g} high are too small to carve ({_s.units})")
    strokes = sign_text.strokes_of(text, h, str(align).lower().replace("centre", "center"), font, 0.0002 * _inch(), _fit)
    name, most, more = '"' + " ".join(sign_text.plain(text).split()) + '"', depth if depth is not None else 0.125 if _inch() == 1 else 3.0, {"height": h, **({"most": True} if depth is None else {})}
    if at is None:
        if angle or z is not None or str(align) != "center":
            raise ValueError("Give at= with angle, align or z: without it the text goes where there is room")
        _mark(name, "carve", strokes, (0, 0) if _face(face)[1] == "Z" else (0, 0, 0), most, 0, None, face, 0.0, place=height is None, **more)
        return
    _mark(name, "carve", strokes, at, most, angle, z, face, 0.0, **more)


def text_pocket(text, at=(0, 0), height=None, depth=None, angle=0, align="center", font="Sans", z=0) -> list:
    """A text in the letters of a real font as pockets in the top, to subtract from the part: part -= text_pocket("OPEN", at=(2, 1), height=1).
    An end mill cuts them out, so they are for big letters: it has to fit into every stroke, and inside corners keep its radius.

    height  of a capital; None: 1 inch or 25 mm
    depth   None: 0.1 inch or 2.5 mm
    z       the height of the face they begin in
    the others as for carve_text()
    """
    from build123d import Pos, Rot, extrude
    inch = _inch() == 1
    h, deep = _number(height, "height") if height is not None else 1.0 if inch else 25.0, _number(depth, "depth") if depth is not None else 0.1 if inch else 2.5
    x, y = (_number(v, "at", False) for v in at)
    strokes = sign_text.strokes_of(text, h, str(align).lower().replace("centre", "center"), font, 0.0002 * _inch(), _fit)
    _s.used = True
    _s.cut_out.append(" ".join(sign_text.plain(text).split()))
    put = Pos(x, y, _number(z, "z", False)) * Rot(0, 0, _number(angle, "angle", False))
    return [put * extrude(f, -deep) for f in sign_text.faces_of(strokes)]


def own_font(kept: dict) -> dict:
    """The letters of somebody's own font, as the page writes them into a script: {"name", "cap": how high a capital is, "letters": {sign:
    [how far to the next, its outline as an SVG path, y up]}, "kern": {two signs: how much further apart}}. For font= of carve_text() and text_pocket()"""
    return sign_text.checked(kept)


def drawn_face(points):
    """A closed outline as a face, for sketches with very many curves: where it begins (x, y), then (x, y) for a straight line to
    there and (over x, over y, to x, to y) for an arc through one point to another."""
    from build123d import Edge, Face, Wire
    at, edges = points[0], []
    for p in points[1:]:
        if len(p) not in (2, 4):
            raise ValueError("a point is (x, y) for a line, or (over x, over y, to x, to y) for an arc")
        to = p[-2:]
        edges.append(Edge.make_line(at, to) if len(p) == 2 else Edge.make_three_point_arc(at, p[:2], to))
        at = to
    if len(edges) < 2 or math.dist(at, points[0]) > 1e-9:
        raise ValueError("an outline ends where it begins")
    face = Face(Wire(edges))
    # (one that crosses itself makes a body whose inside nobody can tell: what is planned from it cuts the part away)
    if not face.is_valid:
        raise ValueError("The outline crosses itself, so no part can be made of it. Something in it is too big for the room it has")
    return face if face.normal_at().Z > 0 else -face


def _flat_faces(it, what: str) -> list:
    """the flat faces of what somebody gives: a sketch, a face, or a list of such"""
    if isinstance(it, (list, tuple, set)) and not hasattr(it, "wrapped"):
        return [f for q in it for f in _flat_faces(q, what)]
    if not hasattr(it, "faces"):
        raise ValueError(f"{what} is a sketch or a face of build123d, or a list of them, not {type(it).__name__}")
    out = list(it.faces())
    if not out:
        raise ValueError(f"There is no closed shape in what is to {what}")
    if any(str(f.geom_type) != "GeomType.PLANE" or abs(f.normal_at().Z) < 1 - 1e-6 for f in out):
        raise ValueError(f"What is to {what} must be flat, on the XY plane")
    return out


def _one_of_each(faces: list, holes: list, k: float) -> tuple[list, list]:
    """Shapes that lie over one another as one: their common outline is carved. -> (the shapes, the holes that are still to be taken out of them)"""
    boxes, left, out = [f.bounding_box() for f in faces], list(range(len(faces))), []
    over = lambda a, b: a.min.X < b.max.X and b.min.X < a.max.X and a.min.Y < b.max.Y and b.min.Y < a.max.Y          # noqa: E731
    while left:
        group = [left.pop(0)]
        for i in group:
            near = [j for j in left if over(boxes[i], boxes[j])]
            group += near
            left = [j for j in left if j not in near]
        own = [faces[i] for i in group]
        if len(own) > 1:
            from build123d import Sketch
            joined = list((Sketch() + own).faces())
            if len(joined) < len(own):                 # (else they only lie close to one another)
                areas, own = [f.area for f in own], []
                for f in joined:
                    # of one that is new, the holes are taken out here: another shape may lie over a part of them
                    if not any(abs(f.area - a) < 1e-7 * k * k for a in areas):
                        for h in [h for h in holes if over(h.bounding_box(), f.bounding_box())]:
                            cut = [Sketch() + q - h for q in (f if isinstance(f, list) else [f])]
                            if sum(q.area for q in cut) < sum(q.area for q in (f if isinstance(f, list) else [f])) - 1e-9 * k * k:
                                f = [q for c in cut for q in c.faces()]
                                holes = [q for q in holes if q is not h]
                    own += f if isinstance(f, list) else [f]
        out += own
    return out, holes


def _outline(wire, k: float) -> list:
    """a closed wire as one stroke: [[x, y], ...], and [x, y, cx, cy, 1 or -1] at the end of an arc that turns left or right"""
    runs = []
    for e in wire.edges():
        kind = str(e.geom_type)
        at = lambda t, e=e: ((p := e.position_at(t)).X, p.Y, (d := e.tangent_at(t)).X, d.Y)                               # noqa: E731
        a, b, run = at(0), at(1), []
        if kind == "GeomType.LINE":
            run = [[b[0], b[1]]]
        elif kind == "GeomType.CIRCLE":
            c = e.arc_center
            way = 1 if (a[0] - c.X) * a[3] - (a[1] - c.Y) * a[2] > 0 else -1
            m = at(0.5)
            run = [[m[0], m[1], c.X, c.Y, way], [b[0], b[1], c.X, c.Y, way]]
        else:
            _fit(at, 0.0, 1.0, 0.0002 * k, run)
        runs.append(([a[0], a[1]], run))
    # one after the other, whichever way round each was drawn
    start, out = runs.pop(0)
    out = [start, *out]
    first = start
    while runs:
        x, y = out[-1][:2]
        near = [(i, t, math.dist((x, y), runs[i][1][-1][:2] if t else runs[i][0])) for i in {0, len(runs) - 1} for t in (False, True)]          # (mostly they are in order)
        i, turn, off = min(near, key=lambda q: q[2])
        if off > 1e-6 * k:
            i, turn, off = min(((i, t, math.dist((x, y), r[-1][:2] if t else s)) for i, (s, r) in enumerate(runs) for t in (False, True)), key=lambda q: q[2])
        if off > 0.001 * k:
            raise ValueError("An outline that is to be carved does not close")
        s, r = runs.pop(i)
        out += _backwards(s, r) if turn else r
    if math.dist(out[-1][:2], first) > 0.001 * k:
        raise ValueError("An outline that is to be carved does not close")
    out[-1][:2] = first
    return out


def _backwards(start: list, run: list) -> list:
    pts = [start, *run]
    return [[*pts[i - 1][:2], *([pts[i][2], pts[i][3], -pts[i][4]] if len(pts[i]) == 5 else [])] for i in range(len(pts) - 1, 0, -1)]


def _fit(at, a: float, b: float, tol: float, out: list, deep: int = 0) -> None:
    """arcs along a curve, two at a time and each going over into the next, no further than tol from it; at(t): x, y and the way there"""
    p, q = at(a), at(b)
    mid = [at(a + (b - a) * i / 8) for i in range(1, 8)]
    way = sum(math.dist(u[:2], v[:2]) for u, v in zip([p, *mid], [*mid, q]))
    if way < tol / 50:
        return
    chord = math.dist(p[:2], q[:2])
    if deep >= 12 or (chord > 0.999 * way and all(abs((m[0] - p[0]) * (q[1] - p[1]) - (m[1] - p[1]) * (q[0] - p[0])) / chord < tol / 20 for m in mid)):
        out.append([q[0], q[1]])
        return
    if chord > 0.6 * way:
        t, u, v = p[2:], q[2:], (q[0] - p[0], q[1] - p[1])
        one, vt, vv = 1 - (t[0] * u[0] + t[1] * u[1]), v[0] * (t[0] + u[0]) + v[1] * (t[1] + u[1]), chord * chord
        d = (math.sqrt(vt * vt + 2 * one * vv) - vt) / (2 * one) if one > 1e-9 else vv / (4 * (v[0] * u[0] + v[1] * u[1]) or 1e-9)
        if 0 < d < 100 * way:
            j = [(p[i] + q[i] + d * (t[i] - u[i])) / 2 for i in (0, 1)]
            pair = [_arc_from(p[:2], t, j), _arc_from(q[:2], (-u[0], -u[1]), j)]
            if all(abs(w) < 3 for _c, w in pair):
                near = lambda m, s, c: abs(math.dist(m, c) - math.dist(s, c)) if c else abs((m[0] - s[0]) * (j[1] - s[1]) - (m[1] - s[1]) * (j[0] - s[0])) / (math.dist(s, j) or 1)      # noqa: E731
                if all(min(near(m[:2], p[:2], pair[0][0]), near(m[:2], q[:2], pair[1][0])) < tol for m in mid):
                    for end, (c, w) in ((j, pair[0]), (q[:2], (pair[1][0], -pair[1][1]))):
                        out.append([*end, *c, 1 if w > 0 else -1] if c else [*end])
                    return
    m = (a + b) / 2
    _fit(at, a, m, tol, out, deep + 1)
    _fit(at, m, b, tol, out, deep + 1)


def _arc_from(a, t, b) -> tuple:
    """(centre, how far it turns) of the arc from a, which it leaves along t, to b; no centre: it is straight"""
    q = (b[0] - a[0], b[1] - a[1])
    cross, dot, qq = t[0] * q[1] - t[1] * q[0], t[0] * q[0] + t[1] * q[1], q[0] * q[0] + q[1] * q[1] or 1.0
    w = 2 * math.atan2(cross, dot)
    if abs(w) < 1e-4:
        return None, 0.0
    k = 2 * cross / qq
    return (a[0] - t[1] / k, a[1] + t[0] / k), w


def _mark(name, kind, strokes, at, depth, angle, z, face, wide, **more) -> None:
    f, k = _face(face), _inch()
    p = [_number(v, "at", False) for v in at]
    if f[1] == "Z" and len(p) == 2:
        p.append(None if z is None else _number(z, "z", False))
    elif z is not None:
        raise ValueError("z= is for (x, y) on the top or the bottom")
    if len(p) != 3:
        raise ValueError("at is (x, y), or (x, y, z) on a side")
    d, turn = _number(depth, "depth") if depth is not None else 0.005 if k == 1 else 0.13, _number(angle, "angle", False)
    if _s.looks is not None:
        if f != "+Z":
            raise ValueError("look_at() has that side up already: leave out face=")
        # (the planner has its own way to look at a side: LOOK)
        f, p = _part_face(f), _on_part([p[0], p[1], p[2] or 0.0])
        right, up = LOOK[f]
        turn += math.degrees(math.atan2(sum(a * b for a, b in zip(_s.looks[0], up)), sum(a * b for a, b in zip(_s.looks[0], right))))
    _s.used = True
    _s.marks.append({"text": name, "kind": kind, "face": f, "at": p, "depth": d, "angle": turn, "wide": wide, "strokes": strokes, **more})


def setup(name="top", face="+Z", origin="model") -> None:
    """One clamping: the face that is up, and where the program's X0 Y0 Z0 is.

    origin  "model"  the model's own zero
            "corner" the part's left front corner, at its top
            "center" the middle of its top
            (x, y, z) a point of the model
    """
    f = _face(face)
    if isinstance(origin, str):
        origin = origin.lower().replace("centre", "center")
        if origin not in ("model", "corner", "center"):
            raise ValueError('origin is "model", "corner", "center" or a point (x, y, z)')
    else:
        origin = [_number(v, "origin", False) for v in origin]
        if len(origin) != 3:
            raise ValueError("an origin point is (x, y, z)")
    if any(s["name"] == str(name) for s in _s.setups):
        raise ValueError(f"there are two setups called {name}")
    _s.setups.append({"name": str(name), "face": f, "origin": origin})


def _hold(item: dict) -> None:
    _s.used = True
    item["setup"] = _s.setups[-1]["name"] if _s.setups else "top"
    _s.holding.append(item)


def vise(jaws="Y", grip=0.25, opening=None) -> None:
    """Held in a vise in the setup() above: jaws closing along "X" or "Y", gripping this much of the bottom:
    of the block, where that goes further down than the part."""
    j = str(jaws).upper()
    if j not in ("X", "Y"):
        raise ValueError('jaws is "X" or "Y", the way they close')
    _hold({"kind": "vise", "jaws": j, "grip": _number(grip, "grip"), "opening": None if opening is None else _number(opening, "opening")})


def clamp(at, size=(1, 1, 0.5), moved=False) -> None:
    """A clamp in the setup() above: a block of this size (x, y, z) standing on the point at (x, y, z). moved=True: it is put
    there when half of it is cut and the machine waits, in place of the ones without that."""
    at, size = [_number(v, "at", False) for v in at], [_number(v, "size") for v in size]
    if len(at) != 3 or len(size) != 3:
        raise ValueError("a clamp's at and size are three numbers each")
    _hold({"kind": "clamp", "at": at, "size": size, **({"moved": True} if moved else {})})


def soft_jaws(part, up="-Z", deep=None, bigger=None, room=None, relief=None, cutter=None):
    """Soft jaws for a vise, with the part's own shape in them, to hold it with the side up= on top: aluminum jaws, clamped on a
    spacer and cut as one block. The part drops into the pocket upside down, held by what an earlier side has finished.

    deep    how deep the part sits in them; None: a quarter of its height, 3 to 8 mm (1/8 to 5/16 inch)
    bigger  how much bigger the pocket is than the part, all round; None: 0.03 mm (0.001 inch)
    room    how far the jaws reach out beyond the part; None: 20 mm (3/4 inch)
    relief  the radius of the holes in the pocket's sharp corners, where a round cutter leaves metal; None: 1 to 3.2 mm, by the part's size
    cutter  the radius of the biggest cutter that went round the part: it left as much in the part's inside corners, and the jaws
            stay clear of that; None: 10 mm (3/8 inch)
    What the script has said before of threads, setups and the like was for the part, and is dropped. The model's X0 Y0 is the left
    front corner of the part as it lies in the jaws, and Z0 the top of the jaws: setup("jaws", origin=(x, y, 0)) puts the
    program's zero where the program of that side has it.
    """
    from build123d import Align, Box, Cylinder, Pos, Rotation, Vector
    k = _inch() / 25.4                    # a millimetre in the script's numbers
    if hasattr(part, "part"):
        part = part.part
    x, y, z = UP[_face(up)]
    lying = Rotation(x, y, z) * part
    b = lying.bounding_box()
    lying = Pos(-b.min.X, -b.min.Y, -b.min.Z) * lying
    size = b.size
    deep = _number(deep, "deep") if deep is not None else min(max(size.Z / 4, 3 * k), 8 * k)
    if deep > 0.8 * size.Z:
        raise ValueError(f"{deep:g} deep is nearly all of the part's height, {size.Z:.4g}: nothing would stand out of the jaws")
    bigger = _number(bigger, "bigger", False) if bigger is not None else 0.03 * k
    room = _number(room, "room") if room is not None else 20 * k
    relief = _number(relief, "relief") if relief is not None else min(3.2 * k, max(k, 0.06 * min(size.X, size.Y)))
    cutter = _number(cutter, "cutter", False) if cutter is not None else 10 * k
    # the outside of all that sits in them: it has to drop in from above. Looked at where its shape can change, and again
    # wherever a point of the part is still in the metal
    points = [(p.X, p.Y, p.Z) for p in lying.tessellate(0.02 * k, 0.2)[0] if -1e-6 * k <= p.Z <= deep - 1e-3 * k]
    ends = sorted({round(v.Z / k, 3) * k for v in lying.vertices() if 0.01 * k < v.Z < deep})
    ends = ends if len(ends) <= 12 else [ends[round(i * (len(ends) - 1) / 11)] for i in range(12)]
    heights = {0.002 * deep, 0.25 * deep, 0.5 * deep, 0.75 * deep, deep, *(z + e for z in ends for e in (-2e-3 * k, 2e-3 * k))}
    seen, pocket = [], None
    for _again in range(5):
        for t in sorted(heights):
            pocket = _outlines(lying, max(1e-3 * k, min(t, deep)), deep, bigger, relief, cutter, k, seen, pocket)
        if pocket is None:
            raise ValueError("Nothing of the part sits in the jaws")
        hold = pocket.solids()
        inside = [p for p in points[::max(1, len(points) // 1500)] if not any(s.is_inside(Vector(p[0], p[1], p[2] - deep), 1e-3 * k) for s in hold)]
        if not inside:
            break
        heights = {p[2] for p in inside[::max(1, len(inside) // 8)]}
    else:
        raise ValueError("Jaws of this shape can't be made for the part: it has round sides that lie over each other. Give another deep=")
    tall = deep + 15 * k
    jaws = Pos(-room, -room, 0) * Box(size.X + 2 * room, size.Y + 2 * room, tall, align=(Align.MIN, Align.MIN, Align.MAX)) - pocket
    old = _s.units
    reset()
    _s.units, _s.used = old, True
    return jaws


def _outlines(lying, t, deep, bigger, relief, cutter, k, seen, pocket):
    """The pocket with room for all that the part has at height t, over its whole depth; seen: the outlines that are in it already"""
    from build123d import Align, Cylinder, Face, Plane, Pos, extrude, section
    for f in sorted(section(lying, section_by=Plane.XY.offset(t)).faces(), key=lambda q: -q.area):
        whole = Face(f.outer_wire())
        if whole.normal_at().Z < 0:
            whole = -whole
        whole = Pos(0, 0, -whole.center().Z) * whole
        b, mark = whole.bounding_box(), whole.outer_wire().length
        mark = [round(v / k, 3) for v in (whole.area / k, mark, b.min.X, b.min.Y, b.max.X, b.max.Y)]
        if mark in seen or whole.area < 1e-3 * k * k:
            continue
        seen.append(mark)
        pts = _drawn(whole, k)
        shapes = _wider(_filled(whole, pts, cutter, k), bigger, k)
        solids = [Pos(0, 0, -deep) * s for f1 in shapes for s in extrude(f1, deep, dir=(0, 0, 1)).solids()]
        solids += [Pos(px, py, 0) * Cylinder(relief, deep, align=(Align.CENTER, Align.CENTER, Align.MAX)) for px, py in _corners(whole.outer_wire())]
        for s in solids:
            pocket = s if pocket is None else pocket + s
    return pocket


def _drawn(face, k) -> list:
    """The outline of a flat face as points, counterclockwise."""
    from build123d import GeomType
    out = []
    for e in face.outer_wire().order_edges():
        n = 1 if e.geom_type == GeomType.LINE else max(8, min(90, math.ceil(e.length / (0.4 * k))))
        out += [(p.X, p.Y) for p in (e.position_at(i / n) for i in range(n))]
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(out, out[1:] + out[:1]))
    return out if area > 0 else out[::-1]


def _filled(face, pts, r, k):
    """A flat face with what a cutter of radius r leaves in the inside corners when it goes round it."""
    from build123d import Kind, offset
    n = len(pts)
    way = lambda a, b: math.atan2(b[1] - a[1], b[0] - a[0])  # noqa: E731
    bend = [math.remainder(way(pts[i], pts[(i + 1) % n]) - way(pts[i - 1], pts[i]), math.tau) for i in range(n)]
    if not r or min(bend) > -0.05 and sum(b for b in bend if b < 0) > -0.1:
        return [face]
    try:                      # out by its radius, and as far back in
        out = [face]
        for by in (r, -r):
            faces = [q for f in out for q in offset(f, by, kind=Kind.ARC).faces()]
            out = [type(f)(f.outer_wire()) for f in faces]
        if out and sum(f.area for f in out) > face.area * (1 - 1e-6):
            return [face, *out]
    except Exception:  # noqa: BLE001 - the kernel fails in many ways at outlines it can't move
        pass
    # else round holes there: as big as what is left reaches out of the corner
    from build123d import Circle, Pos
    return [face, *[f for (x, y), b in zip(pts, bend) if b < -0.05 for f in (Pos(x, y, 0) * Circle(min(3 * r, max(0.2 * r, r * math.tan(min(-b, 2.6) / 2))))).faces()]]


def _wider(faces, by, k) -> list:
    """Flat faces, each bigger all round by a hair"""
    from build123d import Face, Kind, Wire, offset
    if not by:
        return faces
    out = []
    for f in faces:
        for kind in (Kind.INTERSECTION, Kind.ARC):
            try:
                got = list(offset(f, by, kind=kind).faces())
            except Exception:  # noqa: BLE001 - as above
                continue
            if got and sum(q.area for q in got) > f.area:
                out += got
                break
        else:                     # drawn as points, each moved out between its two sides
            pts = _drawn(f, k)
            moved = []
            for (ax, ay), (bx, by1), (cx, cy) in zip(pts[-1:] + pts[:-1], pts, pts[1:] + pts[:1]):
                (ux, uy), (vx, vy) = [(q[0] / (math.hypot(*q) or 1), q[1] / (math.hypot(*q) or 1)) for q in ((bx - ax, by1 - ay), (cx - bx, cy - by1))]
                more = by / max(0.3, 1 + ux * vx + uy * vy)
                moved.append((bx + (uy + vy) * more, by1 - (ux + vx) * more))
            out.append(Face(Wire.make_polygon([(x, y, 0) for x, y in moved], close=True)))
    return out


def _corners(wire) -> list:
    """The sharp outside corners of a flat outline: [(x, y)]"""
    edges = list(wire.order_edges())
    out, way = [], 0.0
    turns = []
    for i, e in enumerate(edges):
        f = edges[(i + 1) % len(edges)]
        a, b = e.tangent_at(1), f.tangent_at(0)
        w = math.atan2(a.X * b.Y - a.Y * b.X, a.X * b.X + a.Y * b.Y)
        p = e.position_at(1)
        turns.append((w, p.X, p.Y))
        t0, t1 = e.tangent_at(0), e.tangent_at(0.5)
        way += w + 2 * math.atan2(t0.X * t1.Y - t0.Y * t1.X, t0.X * t1.X + t0.Y * t1.Y)
    s = 1 if way > 0 else -1
    return [(x, y) for w, x, y in turns if w * s > 0.35]


# ---------------------------------------------------------------- after the script
def _bodies(shape, solids, by) -> list:
    """What a file with several bodies has, the largest first: [{"n": which body= it is, "count": how many are the same, "name": as the
    drawing calls it, or "", "size": [x, y, z] in the script's units}]. Two of one size and volume are taken for the same."""
    names = {}

    def spot(q):
        c = q.center()
        return round(q.volume, 2), round(c.X, 2), round(c.Y, 2), round(c.Z, 2)

    def walk(node, name):
        kids = list(node.children or ())
        label = re.sub(r"\s+", " ", str(getattr(node, "label", "") or "")).strip()[:60]
        name = label if label and not re.fullmatch(r"(?i)(solid|body|part|compound|component|shape|open cascade step translator.*)[\s_.\d-]*", label) else name
        for k in kids:
            walk(k, name)
        if not kids and name:
            for q in node.solids():
                names.setdefault(spot(q), name)

    for k in list(shape.children or ()) or []:
        walk(k, "")
    out, seen = [], {}
    for n, q in enumerate(solids[:400], 1):
        b = q.bounding_box()
        size = [b.max.X - b.min.X, b.max.Y - b.min.Y, b.max.Z - b.min.Z]
        key = (float(f"{q.volume:.4g}"), *(round(v, 1) for v in sorted(size)))
        if key in seen:
            seen[key]["count"] += 1
        elif len(out) < 60:
            seen[key] = {"n": n, "count": 1, "name": names.get(spot(q), ""), "size": [round(v * by, 4) for v in size]}
            out.append(seen[key])
    return out


def _step_sizes(text: str) -> list:
    """The diameters with plus and minus limits that a STEP file carries as data (AP242: a DIMENSIONAL_SIZE with its value and a PLUS_MINUS_TOLERANCE),
    in mm: [(diameter, lo, hi)]. Nothing else of its dimensions is read: distances, fits by their name, and what is only a drawing"""
    if "PLUS_MINUS_TOLERANCE" not in text:
        return []
    rows = {m[1]: m[2] for m in re.finditer(r"#(\d+)\s*=\s*((?:'[^']*'|[^';])*);", text)}
    refs = lambda s: re.findall(r"#(\d+)", s)          # noqa: E731

    def unit(n):
        s = rows.get(n, "")
        if "CONVERSION_BASED_UNIT" in s:
            by = next((rows.get(q, "") for q in refs(s) if "LENGTH_MEASURE" in rows.get(q, "")), "")
            v = re.search(r"LENGTH_MEASURE\(([-+.\dE]+)\)", by)
            return float(v[1]) * unit(refs(by)[-1]) if v and refs(by) else 0
        return 0 if "METRE" not in s else {".MILLI.": 1.0, ".CENTI.": 10.0, "$": 1000.0}.get((re.search(r"SI_UNIT\(\s*([^,\s]+)", s) or ["", ""])[1], 0)

    def value(n):
        s = rows.get(n, "")
        v = re.search(r"LENGTH_MEASURE\(([-+.\dE]+)\)\s*,\s*#(\d+)", s)
        return float(v[1]) * unit(v[2]) if v and unit(v[2]) else None

    said = {}                                 # a dimension -> what stands there
    for s in rows.values():
        if s.startswith("DIMENSIONAL_CHARACTERISTIC_REPRESENTATION"):
            dim, rep = refs(s)[:2]
            all_ = [value(q) for q in refs(rows.get(rep, "").split("(", 1)[-1].split("(", 1)[-1].split(")")[0])]
            said[dim] = [v for v in all_ if v]
    out = set()
    for s in rows.values():
        if s.startswith("PLUS_MINUS_TOLERANCE"):
            by, dim = refs(s)[:2]
            limits = [value(q) for q in refs(rows.get(by, ""))] if rows.get(by, "").startswith("TOLERANCE_VALUE") else []
            if re.match(r"DIMENSIONAL_SIZE\(.*'(?:spherical )?diameter'\s*\)$", rows.get(dim, "")) and "spherical" not in rows[dim] and len(said.get(dim, [])) == 1 and len(limits) == 2 and None not in limits and max(limits) > min(limits):
                out.add((round(said[dim][0], 6), min(limits), max(limits)))
    return sorted(out)


def _tight_in(round_ones: list, k: float) -> list:
    """Those of a STEP file for the holes and round bosses that the part really has, unless the script says something of that size itself. round_ones: (radius, is it a hole)"""
    out = []
    for mm, lo, hi in _s.drawn_tight:
        d, by = mm / 25.4 * k, k / 25.4
        what = next((w for w, h in (("hole", True), ("boss", False)) if any(q == h and abs(2 * r - d) < 6e-4 * k for r, q in round_ones)), None)
        if what and hi - lo >= 2e-5 * 25.4 and not any(t["what"] in (what, "outside") and abs(t["size"] - d) < 6e-4 * k for t in _s.tight):
            out.append({"what": what, "size": round(d, 6), "lo": lo * by, "hi": hi * by, "said": _Within(round(lo * by, 6), round(hi * by, 6)).of(d, k)[2], "step": True})
    return out


def step(up="+Z", turn=0, body=None, size=1, flat=True):
    """The part in the STEP file kept with the program, in the script's units, with the side up= of the
    drawing on top and turned about the upright by turn= degrees.

    Of a file with several bodies it is the largest; body=2 takes the next smaller one. size=25.4 is for a file whose
    inches were saved as millimetres, size=1/25.4 for the other way round. A part that leans in its drawing, as in the
    machine it was drawn for, is laid flat first, its largest flat face square to the axes; flat=False leaves it as drawn."""
    from build123d import Rotation, import_step, scale
    if not os.path.isfile(STEP_FILE):
        raise ValueError("There is no STEP file with this program")
    try:
        shape = import_step(STEP_FILE)
        with open(STEP_FILE, encoding="utf-8", errors="replace") as f:
            _s.drawn_tight = _step_sizes(f.read()) if size == 1 else []
    except Exception as e:
        raise ValueError(f"The STEP file can't be read: {e or type(e).__name__}") from None
    solids = sorted(shape.solids(), key=lambda q: -q.volume)
    if not solids:
        raise ValueError("The STEP file has no solid body in it, only surfaces or lines: export the part as a solid")
    n = 1 if body is None else int(body)
    if not 1 <= n <= len(solids):
        raise ValueError(f"The STEP file has {len(solids)} {'body' if len(solids) == 1 else 'bodies'}")
    if body is None and len(solids) > 1:
        _s.notes.append(f"The STEP file has {len(solids)} bodies: this is the largest. step(body=2) takes the next one")
    _s.used = True
    one = solids[n - 1]
    by = _number(size, "size") * (1 / 25.4 if _s.units == "inch" else 1)     # it is read in millimetres, whatever it was drawn in
    _s.bodies = _bodies(shape, solids, by) if len(solids) > 1 else []
    if abs(by - 1) > 1e-9:
        one = scale(one, by)
    if flat:
        one, lean = _laid_flat(one)
        if lean:
            _s.notes.append(f"It leans by {lean:.3g} degrees in its drawing: it is laid flat here. step(flat=False) leaves it as drawn")
    x, y, z = UP[_face(up)]
    one = Rotation(0, 0, float(turn)) * (Rotation(x, y, z) * one)
    return one


def _laid_flat(one) -> tuple:
    """A solid that lies aslant, turned no further than needed until its largest flat face is square to an axis and the next one
    beside it to another; and by how many degrees that face leant. As it is, and 0, when it lies straight, or when its flat faces
    are not square to each other: nobody knows then how it is meant to lie. (The same limits as asDrawn() in part_sides.js, which says it of a part that is drawn in Python.)"""
    from build123d import GeomType, Location, Plane, Vector
    groups = []          # [direction, area] of the flat faces that look the same way, or the opposite one
    for f in one.faces():
        if f.geom_type != GeomType.PLANE:
            continue
        n = f.normal_at()
        same = next((g for g in groups if abs(g[0].dot(n)) > 0.9999), None)
        if same:
            same[1] += f.area
        else:
            groups.append([n, f.area])
    if not groups:
        return one, 0
    groups.sort(key=lambda g: -g[1])
    flat = sum(g[1] for g in groups)
    axes = [Vector(1, 0, 0), Vector(0, 1, 0), Vector(0, 0, 1)]
    lean = lambda n: math.degrees(math.acos(min(1.0, max(abs(n.dot(a)) for a in axes))))  # noqa: E731
    first = groups[0][0]
    straight = sum(a for n, a in groups if lean(n) < 0.3)
    square = [(n, a) for n, a in groups if abs(n.dot(first)) < 0.02 or abs(n.dot(first)) > 0.999]
    if groups[0][1] < 0.35 * flat or lean(first) < 0.5 or straight > 0.4 * flat or sum(a for _n, a in square) < 0.7 * flat:
        return one, 0
    # where the two directions are to go: each to the axis it is nearest to
    to = lambda n, free: max((a * s for a in free for s in (1, -1)), key=lambda a: round(n.dot(a), 9))  # noqa: E731
    up = to(first, axes)
    rest = [a for a in axes if abs(a.dot(up)) < 0.5]
    beside = next((n for n, _a in square if abs(n.dot(first)) < 0.02), None)
    if beside is None:          # (a disc: the axis that is turned least)
        beside = min(rest, key=lambda a: round(abs(a.dot(first)), 9))
    beside = (beside - first * beside.dot(first)).normalized()
    drawn, lies = Plane((0, 0, 0), x_dir=beside, z_dir=first), Plane((0, 0, 0), x_dir=to(beside, rest), z_dir=up)
    return (Location(lies) * Location(drawn).inverse()) * one, lean(first)


def plate(parts) -> None:
    """Different parts that are cut out of one plate, each made by a script of its own: plate([{"name": "BRACKET", "script": "..."}, ...]).
    "setup" names the setup it lies as, else its first one; "step": [from, to] is where the STEP file of its step() begins and ends in the
    one kept with the program. How many of each there are and how they lie is kept with the program, not here."""
    import build123d
    import sys
    global _s, STEP_FILE
    if _s.inside:
        raise ValueError("it is a plate with several parts itself")
    mine, file, made = _s, STEP_FILE, []
    try:
        for i, p in enumerate(parts):
            name, ns = str(p.get("name") or f"Part {i + 1}")[:40], {"__name__": "part"}
            STEP_FILE = f"{file}.{i}"
            if p.get("step"):
                with open(file, "rb") as whole, open(STEP_FILE, "wb") as one:
                    whole.seek(int(p["step"][0]))
                    one.write(whole.read(int(p["step"][1]) - int(p["step"][0])))
            for m in (build123d, sys.modules[__name__]):
                ns.update({k: getattr(m, k) for k in m.__all__})
            before = dict(ns)
            reset()
            _s.inside = True
            try:
                exec(compile(str(p["script"]), name, "exec"), ns)  # noqa: S102 (it is run where this script is)
                res = collect({k: v for k, v in ns.items() if before.get(k) is not v})
            except Exception as e:
                raise ValueError(f"{name}: {e or type(e).__name__}") from e
            finally:
                if os.path.isfile(STEP_FILE):
                    os.unlink(STEP_FILE)
            res["setups"].sort(key=lambda q: q["name"] != p.get("setup"))
            made.append({"name": name, **res})
    finally:
        _s, STEP_FILE = mine, file
    if not made:
        raise ValueError("There is no part in the plate")
    _s.nest = made


def _several() -> dict:
    """collect()'s answer for plate(): the parts' points one after the other, "nest" says whose they are and all the rest of each"""
    out = {"units": _s.units, "volume": sum(q["volume"] for q in _s.nest), "bounds": _s.nest[0]["bounds"], "faces": [], "verts": [], "tris": [], "edges": [], "threads": [], "reams": [], "broken": 0,
           "engravings": [], "setups": [{"name": "top", "face": "+Z", "origin": "corner"}], "holding": [], "notes": sorted(_s.notes), "nest": []}
    for q in _s.nest:
        at = {}
        for k in ("verts", "tris", "edges"):
            at[k] = [len(out[k]), len(out[k]) + len(q[k])]
            out[k] += q[k]
        out["nest"].append({**{k: v for k, v in q.items() if k not in at and k != "bodies"}, "at": at})
    return out


def _find_part(ns: dict):
    from build123d import BuildPart, Compound, Shape
    cand = _s.shown
    if cand is None:
        for name in ("part", "result", "model"):
            if isinstance(ns.get(name), (Shape, BuildPart)):
                cand = ns[name]
                break
    if cand is None:
        made = [v for k, v in ns.items() if not k.startswith("_") and isinstance(v, (Shape, BuildPart))]
        if len(made) != 1:
            raise ValueError("Put the finished part in a variable called part, or call show(it)"
                             if made else "The script made no part")
        cand = made[0]
    if isinstance(cand, BuildPart):
        cand = cand.part
    if isinstance(cand, (list, tuple)):
        cand = Compound(children=list(cand))
    if cand is None or not cand.solids():
        raise ValueError("The part has no solid in it")
    return _top_up(cand)


def _cylinder(face):
    """(radius, a point of the axis, its direction, True when it is a hole) of a round face, else None."""
    from build123d import GeomType
    if face.geom_type != GeomType.CYLINDER:
        return None
    ax = face.axis_of_rotation
    p, d = ax.position, ax.direction
    mid = face.position_at(0.5, 0.5)
    n = face.normal_at(mid)
    v = [mid.X - p.X, mid.Y - p.Y, mid.Z - p.Z]
    return face.radius, (p.X, p.Y, p.Z), (d.X, d.Y, d.Z), n.X * v[0] + n.Y * v[1] + n.Z * v[2] < 0


def _is_flat(points, near: float) -> bool:
    """Do all of these points lie in one plane? Of a face that is meshed: a bent one has points between its edges that don't."""
    if len(points) < 3:
        return False
    a = points[0]
    b = max(points, key=lambda p: math.dist(p, a))
    u = [y - x for x, y in zip(a, b)]
    best, n = 0.0, None
    for p in points:
        w = [y - x for x, y in zip(a, p)]
        m = (u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0])
        size = math.hypot(*m)
        if size > best:
            best, n = size, [c / size for c in m]
    return n is not None and best > near * math.dist(a, b) and all(abs(sum((y - x) * c for x, y, c in zip(a, p, n))) < near for p in points)


def _on_axis(point, p, d) -> float:
    v = [a - b for a, b in zip(point, p)]
    t = sum(a * b for a, b in zip(v, d))
    return math.sqrt(max(0.0, sum(a * a for a in v) - t * t))


def _drilled(part, holes, k):
    """The round holes of one size each, upright to a side: [{dia, at: where it begins, face, deep: None when it goes through}].
    holes: [(radius, a point of the axis, its direction, the ends along that, points of its wall)]"""
    from build123d import Vector
    out, solids = [], part.solids()
    side = {"+X": ((0, 1, 0), (0, 0, 1)), "+Y": ((1, 0, 0), (0, 0, 1)), "+Z": ((1, 0, 0), (0, 1, 0))}
    for r, p, d, (lo, hi), wall in holes:
        f = next((f for f, n in FACES.items() if sum(a * b for a, b in zip(n, d)) > 1 - 1e-6), None)
        if f is None:
            continue
        if f[0] == "-":                          # always looked at along +X, +Y or +Z
            f, d, lo, hi = "+" + f[1], tuple(-c for c in d), -hi, -lo
        round_it = [math.atan2(*(sum((a - b) * c for a, b, c in zip(q, p, w)) for w in reversed(side[f]))) for q in wall]
        same = next((q for q in out if q["axis"] == f and abs(q["r"] - r) < 1e-4 * k and _on_axis(q["p"], p, d) < 1e-4 * k), None)
        t = sum(a * b for a, b in zip(p, d))     # the ends as heights along the axis, wherever its point is
        if same and lo + t < same["hi"] + 1e-3 * k and hi + t > same["lo"] - 1e-3 * k:       # two halves of one hole
            same["lo"], same["hi"] = min(same["lo"], lo + t), max(same["hi"], hi + t)
            same["round"] += round_it
            continue
        out.append({"axis": f, "r": r, "p": p, "d": d, "lo": lo + t, "hi": hi + t, "round": round_it})

    def goes_round(q):                           # a slot's end or a pocket's corner does not (gapAround() in part_holes.js)
        a = sorted(q["round"])
        return len(a) > 2 and max(a[0] + math.tau - a[-1], *(y - x for x, y in zip(a, a[1:]))) < math.radians(60)
    out = [q for q in out if goes_round(q)]

    def open_at(q, t, way):                      # t: this end, way: 1 or -1, out of the hole
        t0 = sum(a * b for a, b in zip(q["p"], q["d"]))
        u, v = side[q["axis"]]
        # right behind the end close to the wall, where a thin floor is, and further on beside the axis: a drill's point or a round floor is no way out
        for on, off in ((0.02, 0.99), (0.5, 0.9)):
            places = [[q["p"][i] + (t + way * on * q["r"] - t0) * q["d"][i] + off * q["r"] * (a * u[i] + b * v[i]) for i in range(3)] for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))]
            if sum(any(s.is_inside(Vector(*c)) for s in solids) for c in places) >= 2:
                return False
        return True
    ups = [s["face"] for s in _s.setups] or ["+Z"]
    for q in out:
        up, down = open_at(q, q["hi"], 1), open_at(q, q["lo"], -1)
        t0 = sum(a * b for a, b in zip(q["p"], q["d"]))
        # one that is open on both sides is made from the side a setup has up
        low = down and (not up or ("-" + q["axis"][1] in ups and q["axis"] not in ups))
        t = q["lo"] if low else q["hi"]
        q.update(at=[q["p"][i] + (t - t0) * q["d"][i] for i in range(3)], face=("-" if low else "+") + q["axis"][1],
                 deep=None if up and down else q["hi"] - q["lo"], open=up or down)
    return [q for q in out if q["open"]]


def _by_size(part, holes, k) -> None:
    """What thread_holes() and ream_holes() asked for, as if each hole had been declared at its place."""
    if not _s.by_size:
        return
    there = _drilled(part, holes, k)
    for spec, dia, method in _s.by_size:
        # (a size is read off to three or four figures)
        mine = [q for q in there if abs(2 * q["r"] - dia) < 0.0006 * k]
        if not mine:
            sizes = sorted({f"{2 * q['r']:.4g}" for q in there})
            raise ValueError(f"The part has no {dia:g} hole" + (f": its holes are {', '.join(sizes[:12])}" if sizes else ""))
        for q in mine:
            size, deep = 2 * q["r"], q["deep"]
            # one that has its thread or its fit already
            if any(t["face"][1] == q["axis"][1] and _on_axis(t["at"], q["p"], q["d"]) < 1e-3 * k for t in _s.threads + _s.reams):
                continue
            item = {"at": [round(v, 6) for v in q["at"]], "face": q["face"], "drill_depth": deep, "by_size": True}
            if spec:
                turn = spec["pitch"] * k
                full = None if deep is None else max(deep - 3 * turn, min(0.8 * deep, 1.5 * turn))
                _s.threads.append({"thread": spec["name"], "kind": spec["kind"], "major": spec["major"] * k, "pitch": turn, "drill": size, "depth": full, "method": method, **item})
            else:
                full = None if deep is None else max(0.5 * deep, deep - min(0.06 * k, size / 4) - 0.02 * k)
                _s.reams.append({"name": f"{size:.4g} reamed hole", "dia": size, "depth": full, **item})


def _room_for(m, skins, v, t, n, right, up, k) -> dict:
    """A text without at=: in the middle of the room there is for it on the highest flat face, away from edges and holes; along the
    face, or upright on a narrow one. m["place"]: the letters may be smaller, down to half their height"""
    import numpy as np
    tops = [(float(v[v0] @ np.array(n)), t0, nt, v0) for way, v0, _nv, t0, nt in skins if sum(a * b for a, b in zip(way, n)) > 1 - 1e-6]
    if not tops:
        raise ValueError(f'"{m["text"].strip(chr(34))}": no flat face looks to {m["face"]}')
    z = max(q[0] for q in tops)
    flat = np.stack([v @ np.array(right), v @ np.array(up)], 1)
    abc = np.concatenate([flat[t[t0:t0 + nt] + v0] for high, t0, nt, v0 in tops if z - high < 1e-4 * k])
    lo, hi = abc.reshape(-1, 2).min(0), abc.reshape(-1, 2).max(0)
    cell = max(float((hi - lo).max()) / 240, 1e-6 * k)
    nx, ny = (int(q) for q in np.ceil((hi - lo) / cell).astype(int) + 1)
    on = np.zeros((ny, nx), bool)
    for a, b, c in abc:                  # the cells whose middle is on it
        x0, y0 = np.floor((np.minimum(np.minimum(a, b), c) - lo) / cell).astype(int)
        x1, y1 = np.ceil((np.maximum(np.maximum(a, b), c) - lo) / cell).astype(int)
        X, Y = np.meshgrid(lo[0] + (np.arange(max(0, x0), min(nx, x1 + 1)) + 0.5) * cell, lo[1] + (np.arange(max(0, y0), min(ny, y1 + 1)) + 0.5) * cell)
        s = [(q[0] - p[0]) * (Y - p[1]) - (q[1] - p[1]) * (X - p[0]) for p, q in ((a, b), (b, c), (c, a))]
        hit = np.all([w >= -1e-9 for w in s], 0) | np.all([w <= 1e-9 for w in s], 0)
        on[max(0, y0):max(0, y0) + hit.shape[0], max(0, x0):max(0, x0) + hit.shape[1]] |= hit
    whole = np.pad(np.cumsum(np.cumsum(on.astype(np.int64), 0), 1), ((1, 0), (1, 0)))
    carved = m["kind"] == "carve"
    for by in (1, 0.8, 0.65, 0.5, *((0.4, 0.3, 0.2) if carved else ())) if m["place"] else (1,):
        h = m["height"] * by
        strokes = [stick_font._turned(s, by) for s in m["strokes"]] if carved else stick_font.strokes_of(m["strokes"], h, "center")          # noqa: SLF001
        pts = np.array([q for s in strokes for q in stick_font.outline(s, 15, 0.03 * k)])
        w, tall = (pts.max(0) - pts.min(0)).tolist()
        for angle, (bx, by1) in ((0, (w, tall)), (90, (tall, w))):
            for edge in (0.8, 0.4, 0.2):          # how far from the edges, in letters' heights
                i, j = (int(math.ceil((q + 2 * edge * h) / cell)) + 1 for q in (bx, by1))
                if i > nx or j > ny:
                    continue
                full = whole[j:, i:] - whole[:-j, i:] - whole[j:, :-i] + whole[:-j, :-i] == i * j
                if not full.any():
                    continue
                y, x = np.nonzero(full)
                # low down and in the middle, as one writes on a label
                best = int(np.argmin(np.abs(x + i / 2 - nx / 2) + 1.5 * y))
                at = [float(lo[0] + (x[best] + i / 2) * cell), float(lo[1] + (y[best] + j / 2) * cell)]
                p = [at[0] * a + at[1] * b + z * c for a, b, c in zip(right, up, n)]
                return {**{q: r for q, r in m.items() if q != "place"}, "at": p, "angle": angle, "height": h, "wide": 0.0 if carved else stick_font.WIDE * h, "strokes": strokes}
    raise ValueError(f'{m["text"] if carved else chr(34) + m["text"] + chr(34)} does not fit on the flat face that looks to {m["face"]}: give it at= and a smaller height')


def _called(m) -> str:
    return f'"{m["text"]}"' if m["kind"] == "text" else m["text"] if "height" in m else f"The {m['text']} to {'carve' if m['kind'] == 'carve' else 'engrave'}"


def _under(flat, high, tri, strokes, z) -> float:
    """how much metal there is at least under what these lines go round, or run along: down to the highest face under them that looks the
    other way, the part's bottom or a pocket from there. flat, high: the part's points as one looks at the face; tri: its triangles"""
    import numpy as np
    pts = flat[tri]                                    # three corners, x and y
    e, top = np.roll(pts, -1, 1) - pts, high[tri].max(1)
    way = e[:, 0, 0] * e[:, 1, 1] - e[:, 0, 1] * e[:, 1, 0]
    all_of = np.array([p[:2] for s in strokes for p in s])
    keep = (way < -1e-12) & (top < z - 1e-6) & (pts.min(1) < all_of.max(0)).all(1) & (pts.max(1) > all_of.min(0)).all(1)          # (seen from above they go round the other way)
    pts, e, top = pts[keep], e[keep], top[keep]
    if len(strokes) > 100:                              # (letter by letter, unless they are very many)
        strokes = [[q for s in strokes for q in s]]
    low = -np.inf
    for s in strokes:
        q = np.array([p[:2] for p in s])
        lo, hi = q.min(0), q.max(0)
        near = (pts.min(1) < hi).all(1) & (pts.max(1) > lo).all(1) & (top > low)
        p, d = pts[near], e[near]
        if not len(p):
            continue
        # a triangle whose side has all of the letter's box beyond it is not under it
        box = np.array([lo, (hi[0], lo[1]), hi, (lo[0], hi[1])])
        side = d[:, :, None, 0] * (box[None, None, :, 1] - p[:, :, None, 1]) - d[:, :, None, 1] * (box[None, None, :, 0] - p[:, :, None, 0])
        under = ~(side >= -1e-9).all(2).any(1)
        low = max(low, *top[near][under].tolist()) if under.any() else low
    return float(z - low)


def _engraved(skins: list, verts: list, tris: list, faces: list) -> list[dict]:
    """The declared engravings where they are on the part: "z" how far out their face is, "strokes" as one looks at it. Each point
    of them must lie on a flat face that looks that way. skins: [(direction, first point, points, first triangle, triangles)]; faces: all of
    them, with how many points and triangles each has ("v", "t")"""
    if not _s.marks:
        return []
    import numpy as np
    k, out = _inch(), []
    v, t = np.asarray(verts, float).reshape(-1, 3), np.asarray(tris, int).reshape(-1, 3)
    all_t = t + np.repeat(np.cumsum([0, *(f["v"] for f in faces)])[:-1], [f["t"] for f in faces])[:, None]
    for m in _s.marks:
        n, (right, up) = FACES[m["face"]], LOOK[m["face"]]
        if "place" in m:                 # it finds its place itself
            m = _room_for(m, skins, v, t, n, right, up, k)
        z = max(v @ np.array(n)) if None in m["at"] else sum(a * b for a, b in zip(n, m["at"]))
        p = [q or 0.0 for q in m["at"]]
        strokes = stick_font.placed(m["strokes"], tuple(sum(a * b for a, b in zip(way, p)) for way in (right, up)), m["angle"])
        pts = np.array([q for s in strokes for q in stick_font.outline(s, 15, 0.03 * k)])
        there = np.full(len(pts), -np.inf)             # the highest flat face that looks this way, at each point
        ok = np.zeros(len(pts), bool)
        flat = np.stack([v @ np.array(right), v @ np.array(up)], 1)
        for way, v0, nv, t0, nt in skins:
            if sum(a * b for a, b in zip(way, n)) < 1 - 1e-6:
                continue
            high = float(v[v0] @ np.array(n))
            abc = flat[t[t0:t0 + nt] + v0]
            abc = abc[(abc.min(1) <= pts.max(0) + 1e-6).all(1) & (abc.max(1) >= pts.min(0) - 1e-6).all(1)]
            on = np.zeros(len(pts), bool)
            for i in range(0, len(abc), 256):
                a, b = abc[i:i + 256, None], np.roll(abc[i:i + 256], -1, 1)[:, None]        # corners and the next ones
                e, d = b - a, pts[None, :, None] - a
                side = (e[..., 0] * d[..., 1] - e[..., 1] * d[..., 0]) / np.maximum(np.hypot(e[..., 0], e[..., 1]), 1e-12)
                on |= ((side > -1e-6 * k).all(2) | (side < 1e-6 * k).all(2)).any(0)
            there[on] = np.maximum(there[on], high)
            if abs(high - z) < 1e-4 * k:
                ok |= on
        if not ok.all():
            i = int(np.argmin(ok))
            at = [float(pts[i][0]) * a + float(pts[i][1]) * b + float(z) * c for a, b, c in zip(right, up, n)]
            hint = "Move it" + (" or make it smaller" if "height" in m else "")
            if np.ptp(there) < 1e-4 * k and math.isfinite(there[0]):
                w = float(there[0]) * n["XYZ".index(m["face"][1])]
                hint = f"The face there is at {m['face'][1]}{w:.4g}: " + (f"give it z={w:.4g}" if m["face"][1] == "Z" else "put it there with at=")
            raise ValueError(f"{_called(m)} is not on the part's surface: at ({', '.join(f'{q + 0:.4g}' for q in at)}) no flat face looks to {m['face']}. {hint}")
        # never through the part, into what it lies on: a depth that nobody has given is less on a thin one
        metal = _under(flat, v @ np.array(n), all_t, strokes, z)
        most = m.pop("most", False)
        if most and m["depth"] > 0.4 * metal:
            m = {**m, "depth": float(f"{0.4 * metal:.3g}")}
        elif m["depth"] > 0.95 * metal:
            raise ValueError(f"{_called(m)} is {m['depth']:.4g} deep, and the metal there is only {metal:.4g} thick: make the depth less")
        out.append({**m, "at": [float(q) if q is not None else float(z) * n[2] for q in m["at"]], "z": float(z), "strokes": [[[round(q, 6) for q in p] for p in s] for s in strokes]})
    return out


def _as_true(part, tol: float) -> float:
    """tessellate() takes how far a triangle may be off for a share of the face's size. tol is meant as a length, and here it becomes one, for both kinds of parts that this goes wrong with:
    - A big round gets pieces that are far too long. Under the bow of a drawer pull they were 0.004 in beside the round: a wall is cut along the true round, a ball end mill goes over the pieces,
      and where the two meet, a row of notches was cut. Such faces, and what touches them, are done again finer; the others stay as they are.
    - Many small round faces, as on the teeth of a sprocket, get hundreds of thousands of triangles, and the program takes minutes to make. Such a part is begun anew.
    -> what to ask its faces with, so that they stay as they are"""
    from build123d.topology import shape_core as core          # (the kernel by the names that build123d has for it: in the page nothing of it can be imported later on)
    for f in part.faces():          # (as collect() asks for each of them)
        f.mesh(tol, 0.2)
    n = sum(t.NbTriangles() for t in (core.BRep_Tool.Triangulation_s(f.wrapped, core.TopLoc_Location()) for f in part.faces()) if t)
    if n > 30000:
        core.BRepTools.Clean_s(part.wrapped)
    core.BRepMesh_IncrementalMesh(part.wrapped, tol, False, 0.2, True)
    return 5 * tol


def _net(face, tol: float) -> tuple[list, list]:
    """face.tessellate(tol, 0.2) with its points as plain (x, y, z): in the browser half of that call goes into making a Vector of each"""
    from build123d.topology import shape_core as core
    face.mesh(tol, 0.2)
    loc = core.TopLoc_Location()
    net = core.BRep_Tool.Triangulation_s(face.wrapped, loc)
    if net is None:
        return [], []
    to = None if loc.IsIdentity() else loc.Transformation()
    points = []
    for i in range(1, net.NbNodes() + 1):
        q = net.Node(i) if to is None else net.Node(i).Transformed(to)
        points.append((q.X(), q.Y(), q.Z()))
    a, b, c = (1, 3, 2) if face.wrapped.Orientation() == core.TopAbs_Orientation.TopAbs_REVERSED else (1, 2, 3)
    return points, [(t.Value(a) - 1, t.Value(b) - 1, t.Value(c) - 1) for t in net.Triangles()]


def collect(ns: dict) -> dict:
    """The part and everything declared with it, as plain data (lengths in the script's units)."""
    if _s.nest:
        return _several()
    from build123d import GeomType
    part = _s.found = _find_part(ns)
    k = _inch()
    if _s.cut_out and any(q.volume < 0.05 * part.volume for q in part.solids()):
        raise ValueError(f'"{_s.cut_out[0]}" goes right through the part, and what is inside its letters, as the middle of an O, would come loose: make its depth less')
    tol = 0.0002 * k
    part.mesh(tol, 0.2)          # the whole part first, so faces share their edges' points
    ask = _as_true(part, tol)
    faces, verts, tris, holes, round_ones, skins, turned = [], [], [], [], [], [], []
    for f in part.faces():
        v, t = _net(f, ask)
        cyl = _cylinder(f)
        # (some programs save every face as a free-form one, the flat ones too: then a flat floor is a curve to the planner, and stays uncut)
        flat = f.geom_type not in (GeomType.PLANE, GeomType.CYLINDER) and _is_flat(v, 1e-5 * k)
        item = {"type": "PLANE" if flat else f.geom_type.name, "v": len(v), "t": len(t)}
        if cyl:
            r, p, d, hole = cyl
            item.update(radius=r, axis=[*p, *d], hole=hole)
            turned.append((r, hole))
            if hole:
                holes.append((r, p, d))
                if _s.by_size:
                    along = [sum((a - b) * c for a, b, c in zip(q, p, d)) for q in v]
                    round_ones.append((r, p, d, (min(along), max(along)), v))
        if _s.marks and f.geom_type == GeomType.PLANE and v:
            q = f.normal_at()
            skins.append(((q.X, q.Y, q.Z), len(verts) // 3, len(v), len(tris) // 3, len(t)))
        faces.append(item)
        for q in v:
            verts += q
        for a in t:
            tris += a
    edges = []
    for e in part.edges():
        n = 1 if e.geom_type == GeomType.LINE else max(6, min(48, round(e.length / (0.05 * k))))
        pts = [e.position_at(i / n) for i in range(n + 1)]
        for a, b in zip(pts, pts[1:]):
            edges += (a.X, a.Y, a.Z, b.X, b.Y, b.Z)
    near = 1e-4 * k
    _by_size(part, round_ones, k)
    for th, dia, name, how in [(t, t["drill"], t["thread"] + " hole", "tapped_hole") for t in _s.threads] + [(t, t["dia"], t["name"], "reamed_hole") for t in _s.reams]:
        n = FACES[th["face"]]
        if not any(abs(r - dia / 2) < near and _on_axis(th["at"], p, d) < near
                   and abs(abs(sum(a * b for a, b in zip(n, d))) - 1) < 1e-6 for r, p, d in holes):
            where = ", ".join(f"{v:g}" for v in th["at"])
            raise ValueError(f"The {name} at ({where}) is not in the part: subtract it (part -= {how}(...)) "
                             "and place it with at=, not by moving it")
    for g in _s.grooves:
        if not all(any(abs(r - q / 2) < near and _on_axis(g["at"], p, d) < near for r, p, d in holes) for q in (g["dia"], g["bore"])):
            raise ValueError(f"The groove at ({', '.join(f'{v:g}' for v in g['at'])}) is not in the wall of a {g['bore']:g} bore: subtract it (part -= circlip_groove(...)) after the bore")
    notes = set(_s.notes)
    for r, p, d in holes:
        if any(abs(r - dia / 2) < near and _on_axis(at, p, d) < near for dia, at in [(t["drill"], t["at"]) for t in _s.threads] + [(t["dia"], t["at"]) for t in _s.reams]):
            continue
        if any(abs(2 * r - c) < near for c in _s.clear):
            continue
        names = [f"{s}-{n}" for (s, n), dia in DRILLS.items() if abs(dia * k - 2 * r) < 0.0004 * k]
        if names:
            notes.add(f"The {2 * r:.4g} hole at X{p[0]:.4g} Y{p[1]:.4g} is the tap drill for {' or '.join(names)}. "
                      f"If it is tapped, say so with thread_holes(\"{names[0]}\", {2 * r:.4g}) or make it with tapped_hole()")
    tight = _tight_in(turned, k) + _s.tight
    b = part.bounding_box()
    return {"units": _s.units, "volume": part.volume, "bounds": {"min": [*b.min], "max": [*b.max]}, "faces": faces,
            "verts": verts, "tris": tris, "edges": edges, "threads": _s.threads, "reams": _s.reams, "broken": _s.broken, **({"tight": tight} if tight else {}), **({"grooves": _s.grooves} if _s.grooves else {}), "engravings": _engraved(skins, verts, tris, faces),
            "setups": _s.setups or [{"name": "top", "face": "+Z", "origin": "model"}], "holding": _s.holding,
            "notes": sorted(notes), **({"checks": _s.checks} if _s.checks else {}), **({"says": _s.says} if _s.says else {}), **({"teeth": _s.teeth} if _s.teeth else {}), **({"bodies": _s.bodies} if _s.bodies else {}), **({"sheet": _s.sheet} if _s.sheet else {})}
