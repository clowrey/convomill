#!/usr/bin/env python3
"""The makers of parts that turn, hold and push (axle_hub, brake_disc, spacer, lever, cam ...), each built in several sizes: a valid part, what is measured on it, and plain words where sizes don't go together.

    ~/build123d-venv/bin/python examples/motion_parts.py [KIND ...] [--to FOLDER]        with FOLDER also FOLDER/NAME/job.json for check_sides.mjs, check_load.mjs and check_ribs.mjs

A row of TABLE: (name, the sizes that are not the example's own, what is right about it: measures(part, ns) -> [what is wrong]). test_motion_parts.py runs some of each."""
from __future__ import annotations

import json
import re
import sys
from math import cos, hypot, radians, sin
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from make_parts import gentle_of  # noqa: E402
from makers import built  # noqa: E402

M = 1 / 25.4


def is_in(shape, x, y, z) -> bool:
    """is there metal at this place?"""
    return any(s.is_inside((x, y, z)) for s in shape.solids())


def box(*size):
    """how big it is, in the script's unit (None: any)"""
    return lambda ns, _p: [f"{a} is {v:.4f}, not {w:.4f}" for a, v, w in zip("XYZ", ns["part"].bounding_box().size, size) if w is not None and abs(v - w) > 0.0006]


def threads(n):
    return lambda _ns, p: [] if len(p["threads"]) == n else [f"{len(p['threads'])} threads, not {n}"]


def names(**want):
    """what a size in the example's own reckoning has to come to"""
    return lambda ns, _p: [f"{k} is {ns[k]:.4f}, not {v:.4f}" for k, v in want.items() if abs(ns[k] - v) > 0.0006]


def rolled(ns, _p) -> list:
    """a roller is laid on the made cam at every fifth degree and slid down its way until it touches: its lift has to be the one that was asked for"""
    from math import cos, pi, radians, sin, sqrt

    from build123d import Plane, section
    pts = []
    for e in max(section(ns["part"], Plane.XY.offset(-ns["HL"] + ns["T"] / 2)).faces(), key=lambda f: f.area).outer_wire().edges():
        n = max(4, round(e.length / 0.004))
        pts += [(p.X, p.Y) for p in (e.position_at(i / n) for i in range(n))]
    F, worst = ns["F"], (0, 0)
    for deg in range(0, 360, 5):
        a = radians(deg) * ns["s"]          # (the cam turns so far, and the roller stays: it goes round the other way on the cam)
        u = (cos(a), sin(a))
        c = max(x * u[0] + y * u[1] + sqrt(F * F - q * q) for x, y in pts for q in [x * u[1] - y * u[0]] if abs(q) < F)
        off = c - ns["R0"] - F - ns["lifted"](radians(deg))[0]
        worst = max(worst, (abs(off), deg))
    return [f"the roller stands {worst[0]:.4f} off at {worst[1]} degrees"] if worst[0] > 0.0004 else []


def drives(ns, _p) -> list:
    """what goes into the hole goes in: a bar with sharp corners, or a shaft with its teeth; and one that is a little bigger does not"""
    from build123d import Circle, Pos, Rectangle, RegularPolygon, Rot, extrude
    bar = lambda more: (Circle(ns["d"] / 2 + more) + [Rot(0, 0, 360 * i / ns["N"]) * Pos((ns["D"] / 2 + more) / 2, 0) * Rectangle(ns["D"] / 2 + more, ns["B"] + 2 * more) for i in range(ns["N"])]) if ns["hole"] == "spline" else Rot(0, 0, ns["lies"]) * RegularPolygon(ns["A"] / 2 + more, ns["N"], major_radius=False)          # noqa: E731
    hits = [abs((extrude(bar(more), -1) & ns["part"]).volume) if (extrude(bar(more), -1) & ns["part"]) else 0 for more in (0, 0.02)]
    if ns["hole"] != "spline":
        # (right beside each corner there is room, too, as a cutter leaves it: the corner itself is free)
        tight = [v for v in bar(0).vertices() if is_in(ns["part"], v.X * 1.001, v.Y * 1.001, -ns["T"] / 2)]
        if tight:
            return [f"{len(tight)} corners are not clear"]
    return (["it does not go in"] if hits[0] > 1e-7 else []) + (["a bigger one goes in too"] if hits[1] < 1e-5 else [])


def nuts(ns, _p) -> list:
    """a nut goes into each opening, from its end, all the way to its middle; and does not turn in it"""
    from build123d import Pos, RegularPolygon, Rot, extrude
    out = []
    for (x, way), s in zip(ns["places"], ns["S"]):
        lie = (0 if way > 0 else 180) - float(ns["lean"])
        inside = lambda back, turn: (lambda q: abs(q.volume) if q else 0)(ns["part"] & (Pos(x, 0) * Rot(0, 0, lie) * Pos(-back, 0) * Rot(0, 0, turn) * extrude(RegularPolygon(s / 2, 6, major_radius=False), -1)))          # noqa: E731
        flat = 0 if inside(0, 0) < inside(0, 30) else 30
        if max(inside(b * s, flat) for b in (0, 0.3, 0.8, 1.5)) > 1e-7:
            out.append(f"a nut of {s:.3f} does not go in")
        if inside(0, flat + 12) < 1e-5:
            out.append(f"a nut of {s:.3f} turns in it")
    return out


def pockets(n):
    """the pockets in its arms, and that the web and the rim are left"""
    def f(ns, _p):
        got = len(ns.get("holes", []))
        return [] if got == n else [f"{got} pockets, not {n}"]
    return f


def bores_at(*want):
    """a bore of this diameter at this place: no metal inside its wall, and metal outside it"""
    def f(ns, _p):
        z, out = -ns["T"] * 0.999 + 0.02, []
        for x, y, d in want:
            if is_in(ns["part"], x, y, z) or is_in(ns["part"], x + d / 2 - 0.002, y, z) or not is_in(ns["part"], x + d / 2 + 0.002, y, z):
                out.append(f"no bore of {d:.3f} at {x:.3f} {y:.3f}")
        return out
    return f


def blind(ns, _p) -> list:
    """no wheel screw comes out in the keyway"""
    r = ns["D"] / 2 + ns["deep"] / 2
    return [] if is_in(ns["part"], r * cos(radians(ns["key_at"])), r * sin(radians(ns["key_at"])), -ns["high"] - 0.03) else ["a screw's hole comes out in the keyway"]


MM = {"typed_in": "mm"}
TABLE = {
    "axle_hub": [
        ("1in", {}, [threads(5), names(D=1, C=2.875, wide=0.25, deep=0.125)]),
        ("3_4_sprocket", {"axle": 0.75, "pattern": "4 on 3.228 in"}, [threads(5), names(wide=0.1875)]),
        ("1_1_4_big", {"axle": 1.25, "pattern": "6 on 5-1/4 in", "bolts": "for screws right through"}, [names(wide=0.25, C=5.25), threads(1)]),
        ("1in_keyed", {"holds": "key and set screws", "pattern": "4 on 4 in"}, [threads(6)]),
        ("25mm_disc", {**MM, "axle": 25, "pattern": "6 on 114 mm", "pilot": "on the flat side", "pilot_wide": 60, "pilot_high": 3}, [threads(7), names(wide=8 * M, deep=3.3 * M)]),
        ("30mm_wheel", {**MM, "axle": 30, "pattern": "3 on 67 mm", "holds": "clamping slit"}, [threads(5)]),
        ("40mm_sprocket", {**MM, "axle": 40, "pattern": "6 on 5-1/4 in", "pilot": "on the hub's side", "pilot_wide": 100, "pilot_high": 4}, [threads(7), names(wide=8 * M)]),
        ("40mm_wheel", {**MM, "axle": 40, "pattern": "3 on 67 mm"}, [threads(4)]),
        ("50mm_wheel", {**MM, "axle": 50, "pattern": "3 on 58 mm"}, [threads(5), lambda ns, _p: [] if ns["stops"] else ["the axle runs into the screws"], blind]),
        ("2in_own", {"axle": 2, "pattern": "own", "bolt_count": 8, "bolt_on": 5}, [threads(9)]),
    ],
    "brake_disc": [
        ("8in", {}, [box(8, 8, 0.1875), names(C=2.875)]),
        ("6in_slots", {"outside": 6, "thick": 0.125, "cooling": "slots", "pattern": "4 on 3 in"}, [box(6, 6, 0.125)]),
        ("7in_plain", {"outside": 7.1, "cooling": "none", "pattern": "4 on 3 in"}, [box(7.1, 7.1, 0.1875)]),
        ("10in", {"outside": 10, "thick": 0.25, "pattern": "6 on 5-1/4 in"}, [box(10, 10, 0.25)]),
        ("200mm", {**MM, "outside": 200, "thick": 6, "pattern": "6 on 114 mm", "wear": 0.5}, [box(200 * M, 200 * M, 6 * M)]),
        ("180mm_slots", {**MM, "outside": 180, "thick": 5, "pattern": "own", "bolt_count": 6, "bolt_on": 70, "bolt": "M6", "cooling": "slots", "wear": 0}, [box(180 * M, 180 * M, 5 * M)]),
        ("carrier", {"make": "carrier between hub and disc"}, [names(PD=3.937, T=0.5)]),
        ("carrier_own", {**MM, "make": "carrier between hub and disc", "pattern": "own", "bolt_count": 5, "bolt_on": 60, "bolt": "M8", "disc_eye": 85, "ring_high": 0, "carrier_thick": 8, "disc_pattern": "6 on 5-1/4 in"}, [names(T=8 * M)]),
    ],
    "spacer": [
        ("3_8", {}, [box(0.8125, 0.8125, 0.5)]),
        ("shim", {"goes_on": "own hole", "hole_wide": 1, "outside": 1.5, "long": 0.04, "hole_fit": "as it comes"}, [box(1.5, 1.5, 0.04)]),
        ("m8_washer", {**MM, "goes_on": "M8", "long": 1.6}, [box(16 * M, 16 * M, 1.6 * M)]),
        ("square_m12", {**MM, "goes_on": "M12", "long": 5, "make": "square washer", "outside": 40}, [box(40 * M, 40 * M, 5 * M)]),
        ("bushing_1_2", {"make": "bushing with a flange", "goes_on": "own hole", "hole_wide": 0.5, "long": 0.75}, []),
        ("bushing_20mm", {**MM, "make": "bushing with a flange", "goes_on": "own hole", "hole_wide": 20, "long": 20, "hole_fit": "F7", "body_fit": "slides"}, []),
        ("standoff_1_4", {"make": "hexagon standoff, threaded", "goes_on": "1/4", "long": 0.75}, [threads(1), box(None, 0.5, 0.75)]),
        ("hex_m6", {**MM, "make": "hexagon spacer", "goes_on": "M6", "long": 20}, [box(None, 10 * M, 20 * M)]),
        ("tall_3_4", {"goes_on": "3/4", "long": 1.5}, [box(1.4688, 1.4688, 1.5)]),
    ],
    "lever": [
        ("three", {}, [bores_at((0, 0, 0.5), (3, 0, 0.375), (0, 2, 0.375)), pockets(2)]),
        ("link", {"bores": "two"}, [bores_at((0, 0, 0.5), (3, 0, 0.375))]),
        ("keyed", {"bore_1": 0.75, "keyway": "usual", "thick": 0.75, "light": "one side", "angle": 150, "boss_over": 0.25}, [bores_at((3, 0, 0.375))]),
        ("sharp", {"angle": 40, "far_2": 4, "far_3": 4, "bore_2": 0.5, "bore_3": 0.5}, [bores_at((4, 0, 0.5))]),
        ("straight", {"angle": 180, "far_3": 3, "thick": 0.375}, [bores_at((-3, 0, 0.375))]),
        ("small_mm", {**MM, "bores": "two", "thick": 6, "bore_1": 6, "bore_2": 5, "far_2": 30, "light": "none"}, [bores_at((30 * M, 0, 5 * M))]),
        ("mm", {**MM, "thick": 16, "bore_1": 25, "bore_2": 12, "far_2": 120, "bore_3": 16, "far_3": 80, "angle": 120, "keyway": "usual"}, [bores_at((120 * M, 0, 12 * M))]),
        ("long", {"bores": "two", "far_2": 10, "bore_1": 1, "bore_2": 1, "thick": 1, "fit_1": "N7", "fit_2": "N7"}, [bores_at((10, 0, 1))]),
    ],
    "cam": [
        ("cycloidal", {}, [rolled, names(L=0.5)]),
        ("table", {"curve": "own table"}, [rolled]),
        ("table_stops", {"curve": "own table", "at_30": 0, "at_60": 0.125, "at_90": 0.25, "at_120": 0.25, "at_150": 0.375, "at_180": 0.375, "at_210": 0.2, "at_240": 0.1, "at_270": 0, "roller": 0.5, "bore": 0.5},
         [rolled, lambda ns, _p: [f"it goes from {min(ns['ups'])} to {max(ns['ups'])}"] if min(ns["ups"]) < -1e-9 or max(ns["ups"]) > 0.375 + 1e-9 else []]),
        ("harmonic", {"curve": "harmonic", "turns": "clockwise", "lift": 0.75, "rises": 120, "stays": 30, "falls": 150}, [rolled]),
        ("even", {"curve": "even speed", "lift": 1, "rises": 180, "stays": 0, "falls": 180, "hub": "none"}, [rolled]),
        ("small", {"lift": 0.125, "roller": 0.5, "bore": 0.375, "thick": 0.25, "keyway": "none"}, [rolled]),
        ("mm", {**MM, "lift": 10, "roller": 19, "bore": 15, "thick": 10}, [rolled]),
        ("mm_big", {**MM, "lift": 25, "roller": 35, "bore": 25, "thick": 16, "rises": 100, "stays": 80, "falls": 100}, [rolled]),
        ("steep", {"rises": 45, "falls": 60, "base": 2.5, "roller": 0.5}, [rolled]),
    ],
    "drive_plate": [
        ("square_1_2", {}, [drives]),
        ("square_1_4", {"across": 0.25, "thick": 0.25}, [drives]),
        ("square_1", {"across": 1, "thick": 1, "shape": "square"}, [drives]),
        ("hex_3_4", {"hole": "hexagon", "across": 0.75, "bolts": "4", "shape": "square"}, [drives]),
        ("hex_10mm", {**MM, "hole": "hexagon", "across": 10, "play": 0.15, "thick": 6}, [drives]),
        ("spline_32", {"hole": "spline"}, [drives]),
        ("spline_22", {**MM, "hole": "spline", "spline": "6 x 18 x 22", "thick": 12, "play": 0.1, "bolts": "3", "bolt": "M6"}, [drives]),
        ("spline_own", {"hole": "spline", "spline": "own", "thick": 0.5, "shape": "hexagon"}, [drives]),
    ],
    "wrench": [
        ("1_2_9_16", {}, [nuts]),
        ("1_4_5_16", {"size_1": "1/4", "size_2": "5/16"}, [nuts]),
        ("1_1_8", {"size_1": "1-1/8", "size_2": "none"}, [nuts]),
        ("1_1_2_1_1_4", {"size_1": "1-1/2", "size_2": "1-1/4", "lean": "30"}, [nuts]),
        ("10_13mm", {**MM, "size_1": "10 mm", "size_2": "13 mm"}, [nuts]),
        ("24_36mm", {**MM, "size_1": "24 mm", "size_2": "36 mm", "lean": "0"}, [nuts]),
        ("17_none", {**MM, "size_1": "17 mm", "size_2": "none", "thick": 6, "long": 90}, [nuts]),
        ("own", {"size_1": "own", "size_2": "own", "lean": "45"}, [nuts]),
    ],
}
# what is refused: the sizes, the field, and a word of what is said
REFUSED = {
    "axle_hub": [({"axle": 3}, "axle", "from 5/8 to 2"), ({"axle": 1.5, "pattern": "3 on 58 mm", "bolts": "for screws right through"}, "bolts", "axle is in their way"), ({"barrel": 1.2}, "barrel", "at least"),
                 ({"pattern": "own", "bolt_count": 30}, "bolt_count", "2 to 12"), ({"pilot": "on the hub's side", "pilot_wide": 1}, "pilot_wide", "at least"), ({"long": 0.7}, "long", "too short"), ({"long": 5}, "long", "at most")],
    "brake_disc": [({"outside": 4}, "outside", "for the pads"), ({"thick": 0.05}, "thick", "from"), ({"wear": 0.1}, "wear", "from"), ({"pattern": "own", "bolt_on": 1}, "bolt_on", "no room"), ({"eye": 2.8}, "eye", "at most"),
                   ({"make": "carrier between hub and disc", "disc_pattern": "4 on 3 in"}, "disc_pattern", "too close"), ({"make": "carrier between hub and disc", "disc_eye": 4.4}, "disc_eye", "at most")],
    "spacer": [({"outside": 0.4}, "outside", "at least"), ({"long": 0.01}, "long", "scissors"), ({"long": 4}, "long", "lathe"), ({"make": "hexagon standoff, threaded", "long": 1.5}, "long", "tap"),
               ({"make": "hexagon standoff, threaded", "goes_on": "own hole"}, "goes_on", "screw"), ({"make": "bushing with a flange", "long": 0.1}, "long", "from")],
    "lever": [({"far_2": 0.5}, "far_2", "first one"), ({"angle": 5}, "angle", "from 20"), ({"angle": 20, "far_2": 2}, "angle", "wider angle"), ({"round_2": 0.4}, "round_2", "at least"), ({"thick": 0.05}, "thick", "from"), ({"web": 0.49}, "web", "from"), ({"fit_3": "F7"}, "fit_3", "one fit")],
    "cam": [({"falls": 300}, "falls", "360"), ({"rises": 5}, "rises", "at least"), ({"base": 0.5}, "base", "at least"), ({"lift": 9}, "lift", "from"), ({"roller": 3, "base": 1.5, "lift": 1, "rises": 40}, "base", "too big"), ({"bore": 0.1}, "bore", "from")],
    "drive_plate": [({"across": 0.05}, "across", "from"), ({"across": 0.25, "thick": 1.4}, "thick", "too thick"), ({"outside": 0.8}, "outside", "at least"), ({"hole": "spline", "spline": "own", "spline_in": 0.5}, "spline_in", "from"),
                    ({"hole": "spline", "spline": "own", "spline_wide": 0.6}, "spline_wide", "touch"), ({"play": 0.2}, "play", "from")],
    "wrench": [({"size_1": "1/4", "size_2": "1-1/2"}, "size_2", "too far"), ({"long": 1}, "long", "at least"), ({"thick": 1}, "thick", "from"), ({"handle": 2}, "handle", "from"), ({"size_1": "own", "own_1": 5}, "own_1", "from")],
}


def checked(kind: str, name: str, sizes: dict, right: list) -> dict:
    ns, part = built(kind, sizes)
    shape, bad = ns["part"], []
    if len(shape.solids()) != 1 or not shape.is_valid:
        bad.append(f"{len(shape.solids())} solids, {'valid' if shape.is_valid else 'not valid'}")
    # (nothing said of tap drills: which hole has a thread is known here)
    bad += [n for n in part["notes"] if "tap drill" in n]
    if kind == "axle_hub" and ns["clamps"]:
        left = hypot(ns["seat"], ns["off"] - ns["p_head"] / 2) - ns["D"] / 2
        a = radians(ns["first"])
        bad += ["a screw's hole comes out in the hub's side"] if ns["under"] and not is_in(ns["part"], (ns["HD"] / 2 - 0.02) * cos(a), (ns["HD"] / 2 - 0.02) * sin(a), -ns["high"] / 2) else []
        bad += [f"only {left:.3f} between the axle and the seat of the screw's head"] if left < 0.08 else []
    for f in right:
        bad += f(ns, part)
    return {"name": f"{kind}_{name}", "ns": ns, "part": part, "bad": bad}


def job(kind: str, name: str, part: dict, tools: list) -> list:
    """as make_parts.py would plan it"""
    head = (folders.REPO / f"examples/parts/{kind}.py").read_text(encoding="utf-8")
    side, top, under, material = re.search(r"^# block: (\S+) (\S+) (\S+) (\w+)$", head, re.M).groups()
    lo, hi, k = part["bounds"]["min"], part["bounds"]["max"], 25.4 if part["units"] == "mm" else 1
    s, m = [(b - a) / k for a, b in zip(lo, hi)], float(side) / k
    at = [s[0] / 2, s[1] / 2] if part["setups"][0]["origin"] == "center" else [0, 0]
    block = {"min": [-at[0] - m, -at[1] - m, -s[2] - float(under) / k], "max": [s[0] - at[0] + m, s[1] - at[1] + m, float(top) / k]}
    return [{"name": name, "part": part, "options": {"tools": tools, "material": material, "maxRpm": 3750, "spindle": {"hp": 5, "full": 3750, "low": 420}, "machine": {"rapid": 60, "accel": 10, "change": 2}, "out": "ngc", "name": name, "block": block, **gentle_of(head)},
             "whole": bool(re.search(r"^# sides$", head, re.M))}]


def refused(kind: str) -> list[str]:
    """what should be refused and isn't, or with other words"""
    out = []
    for sizes, field, word in REFUSED.get(kind, []):
        try:
            built(kind, sizes)
            says = "nothing"
        except ValueError as e:
            says = str(e)
        if not says.startswith(f"At {field}:") or word not in says:
            out.append(f"{kind} {sizes}: says {says!r}, not at {field} with {word!r}")
    return out


def main(args: list[str]) -> int:
    folder = args[args.index("--to") + 1] if "--to" in args else ""
    text = (folders.REPO / "linuxcnc/practice-machine/tool.tbl").read_text(encoding="utf-8")
    tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", text, re.M)]
    wrong = 0
    for kind in [a for a in args if a in TABLE] or list(TABLE):
        for name, sizes, right in TABLE[kind]:
            try:
                r = checked(kind, name, sizes, right)
            except ValueError as e:
                r = {"name": f"{kind}_{name}", "bad": [f"REFUSED: {e}"], "ns": None}
            wrong += bool(r["bad"])
            size = " x ".join(f"{v:.3f}" for v in r["ns"]["part"].bounding_box().size) if r["ns"] else ""
            print(f"{r['name']:32} {size:24} {'; '.join(r['bad']) or 'right'}", flush=True)
            if folder and r["ns"]:
                f = Path(folder) / r["name"]
                f.mkdir(parents=True, exist_ok=True)
                (f / "job.json").write_text(json.dumps(job(kind, r["name"], r["part"], tools)))
        for says in refused(kind):
            wrong += 1
            print(says)
    if folder:
        (Path(folder) / "tools.json").write_text(json.dumps(tools))
    print(f"{wrong} wrong")
    return 1 if wrong else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
