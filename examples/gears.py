#!/usr/bin/env python3
"""Gears, racks, clock wheels and belt pulleys in many sizes: each built, held against formulas and makers' tables, and turned against its mate.

    ~/build123d-venv/bin/python examples/gears.py [FOLDER]        the table; with FOLDER also FOLDER/NAME/job.json for check_sides.mjs and check_load.mjs

The mate is turned by a whole tooth (after which all is as it was), in steps: nowhere may one lie in the other, and how far it can be turned to and fro there is the play.
That is reckoned from the points of the outlines that are built, not from the formulas they came from. test_gears.py runs some of it."""
from __future__ import annotations

import bisect
import json
import re
import sys
from math import atan2, cos, hypot, pi, radians, sin
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import gear_teeth as g  # noqa: E402
import mill  # noqa: E402

IN = 25.4


# ------------------------------------------------------------------ two outlines that run together
def _table(outline, z, m):
    """a space between two teeth as it is drawn: how wide it is at every radius"""
    q = sorted((hypot(*p), atan2(p[1], p[0])) for p in g.points_of(outline, 0.004 * m))
    q = [(R, a) for R, a in q if -1e-9 <= a <= pi / z + 1e-9]
    return [R for R, _ in q], [a for _, a in q]


def _wide(tab, R):
    Rs, As = tab
    if R <= Rs[0]:
        return 0.0
    if R >= Rs[-1]:
        return 9.0
    i = bisect.bisect(Rs, R)
    f = (R - Rs[i - 1]) / ((Rs[i] - Rs[i - 1]) or 1)
    return As[i - 1] + f * (As[i] - As[i - 1])


def run(A, B, dist, steps=16):
    """A at 0, B at (dist, 0), or A in the ring B. -> (how far one lies in the other where it is worst, mm: less than 0 is room; least and most play on the pitch circle, mm)"""
    m, ring = A.m, B.inside
    oa, ob = A.outline(), B.outline()
    ta, tb = _table(oa, A.z, m), _table(ob, B.z, m)
    pa, pb = g.points_of(oa, 0.02 * m), g.points_of(ob, 0.02 * m)
    cx, sign, deep, least, most = (-dist if ring else dist), (1 if ring else -1), -9.0, 9.0, 0.0
    turn = lambda p, a: (p[0] * cos(a) - p[1] * sin(a), p[0] * sin(a) + p[1] * cos(a))          # noqa: E731
    near = lambda pts, a, mid, z: [p for p in pts if abs((atan2(p[1], p[0]) + a - mid + pi) % (2 * pi) - pi) < 6 * pi / z]          # noqa: E731
    for i in range(steps):
        t = 2 * pi / A.z * i / steps
        base, mid = sign * t * A.z / B.z + pi / B.z + (0 if ring else pi), 0 if ring else pi
        qa, qb = [turn(p, t) for p in near(pa, t, 0, A.z)], near(pb, base, mid, B.z)

        def into(more):
            a, worst = base + more, -9.0
            for p in qb:
                x, y = turn(p, a)
                x += cx
                R = hypot(x, y)
                if R < A.ra - 1e-9:
                    th = (atan2(y, x) - t + pi / A.z) % (2 * pi / A.z) - pi / A.z
                    worst = max(worst, (abs(th) - _wide(ta, R)) * R)
            for x, y in qa:
                x, y = turn((x - cx, y), -a)
                R = hypot(x, y)
                if (R > B.ra) if ring else (R < B.ra):
                    th = (atan2(y, x) + pi / B.z) % (2 * pi / B.z) - pi / B.z
                    worst = max(worst, (abs(th) - _wide(tb, R)) * R)
            return worst
        deep, play = max(deep, into(0)), 0.0
        for way in (1, -1):
            lo, hi = 0.0, 0.3 * m / B.r
            for _ in range(13):
                c = (lo + hi) / 2
                lo, hi = (c, hi) if into(way * c) < 0 else (lo, c)
            play += lo * B.r
        least, most = min(least, play), max(most, play)
    return deep, least, most


# ------------------------------------------------------------------ the parts
def sized(name: str, sizes: dict) -> str:
    """an example's script with other values in its lines"""
    script = (folders.REPO / "examples/parts" / f"{name}.py").read_text(encoding="utf-8")
    for k, v in sizes.items():
        script, n = re.subn(rf'(?m)^{k} = (?:"[^"]*"|\S+)', lambda _m, k=k, v=v: f"{k} = " + (json.dumps(v) if isinstance(v, str) else repr(v)), script, count=1)
        if not n:
            raise KeyError(k)
    return script


def built(name: str, sizes: dict):
    mill.reset()
    ns = {"__name__": "part"}
    exec(sized(name, sizes), ns)  # noqa: S102 (our own examples)
    return ns, mill.collect(ns)


MM = {"typed_in": "mm"}
IN_BIG = {"typed_in": "mm", "bore": 0, "keyway": "none", "hub": "none"}
# example, sizes, what a table says: {word of the size to check: (value, how far off it may be)}, inches but for the pulleys (mm)
TABLE = [
    ("spur_gear", {}, {}), ("spur_gear", {"teeth": 24, "size": "12 DP", "pressure": "14.5", "width": 0.25, "bore": 0.5, "backlash": "none", "shift": "none"}, {"Outside": (2.167, 0.0006)}),          # a maker's stock gear
    ("spur_gear", {"teeth": 36, "size": "12 DP", "width": 0.25, "mate": 72, "backlash": "none"}, {"Outside": (3.167, 0.0006), "Over": (38.4178 / 12, 0.0002)}),                   # the same; a table for wires
    ("spur_gear", {"teeth": 32, "size": "8 DP", "backlash": "none"}, {"Over": (34.413 / 8, 0.0002)}), ("spur_gear", {"teeth": 25, "size": "8 DP", "mate": 60, "backlash": "none"}, {"Over": (27.351 / 8, 0.0002)}),
    ("spur_gear", {"teeth": 64, "size": "16 DP", "width": 0.1875, "backlash": "none"}, {"Over": (66.436 / 16, 0.0002)}), ("spur_gear", {"teeth": 100, "size": "20 DP", "width": 0.125, "backlash": "none", "holes": "usual"}, {"Over": (102.446 / 20, 0.0002)}),
    ("spur_gear", {"teeth": 18, "size": "module 3", "width": 12, "bore": 15, "backlash": "none", **MM}, {"Span": (7.6324 * 3 / IN, 0.0001)}),                                      # a gear maker's table
    ("spur_gear", {"teeth": 27, "size": "module 2", "width": 8, "bore": 15, "backlash": "none", **MM}, {"Span": (10.7106 * 2 / IN, 0.0001)}),
    ("spur_gear", {"teeth": 24, "size": "module 3", "width": 10, "bore": 20, "backlash": "none", "shift": "own", "own_shift": 0.4, **MM}, {"Span": (32.8266 / IN, 0.0001)}),
    ("spur_gear", {"teeth": 63, "size": "module 1.5", "pressure": "14.5", "width": 6, "bore": 12, "backlash": "none", "web": "thinner", **MM}, {"Span": (17.0666 * 1.5 / IN, 0.0001)}),
    ("spur_gear", {"teeth": 12, "size": "8 DP", "bore": 0.375, "hub": "none"}, {}), ("spur_gear", {"teeth": 10, "size": "module 4", "width": 12, "bore": 10, "hub": "none", "mate": 12, **MM}, {}),
    ("spur_gear", {"teeth": 17, "size": "4 DP", "pressure": "25", "bore": 1, "mate": 17}, {}), ("spur_gear", {"teeth": 20, "mate": 60, "make": "its mate", "size": "10 DP", "width": 0.3, "holes": "usual"}, {}),
    ("spur_gear", {"teeth": 60, "size": "10 DP", "width": 0.25, "kept": 15, "bore": 0.5, "hub": "none"}, {}), ("spur_gear", {"teeth": 40, "size": "module 2.5", "width": 10, "bore": 20, "holes": "bolt circle", "hole_count": 4, "hole_wide": 8, "hole_circle": 65, **MM}, {}),
    ("spur_gear", {"teeth": 45, "size": "24 DP", "width": 0.1, "bore": 0.25, "keyway": "none"}, {}), ("spur_gear", {"teeth": 30, "size": "5 DP", "screws": "over the key and at 90 degrees", "bore": 1.125}, {}),
    ("ring_gear", {}, {}), ("ring_gear", {"teeth": 40, "size": "module 1", "width": 3, "mate": 16, "hole_wide": 0, "backlash": "none", **MM}, {}), ("ring_gear", {"teeth": 72, "size": "module 2", "width": 10, "mate": 20, "hole_wide": 5.5, **MM}, {}),
    ("ring_gear", {"teeth": 60, "size": "8 DP", "width": 0.5, "mate": 24}, {}), ("ring_gear", {"teeth": 64, "size": "16 DP", "pressure": "14.5", "width": 0.1875, "mate": 20}, {}), ("ring_gear", {"teeth": 45, "size": "module 3", "pressure": "25", "width": 6, "mate": 15, "hole_wide": 6.6, **MM}, {}),
    ("gear_rack", {}, {}), ("gear_rack", {"size": "12 DP", "pressure": "14.5", "width": 0.25, "high": 0.5, "hole_wide": 0}, {"Back to the pitch": (0.417, 0.0005)}), ("gear_rack", {"size": "10 DP", "pressure": "14.5", "width": 0.25, "high": 0.625, "hole_wide": 0}, {"Back to the pitch": (0.525, 0.0005)}),          # a maker's stock racks
    ("gear_rack", {"size": "module 2", "teeth": 20, "width": 8, "high": 20, "hole_count": 3, "hole_wide": 5.5, "head_wide": 10, "head_deep": 4, **MM}, {"Tooth": (pi * 2 / IN, 1e-5)}), ("gear_rack", {"size": "4 DP", "pressure": "25", "teeth": 8, "high": 1.5}, {}),
    ("clock_wheel", {}, {}), ("clock_wheel", {"make": "the pinion", "bore": 3}, {}), ("clock_wheel", {"teeth": 64, "mate": 8, "own_module": 1, "width": 2}, {"Outside": (66.95 / IN, 0.0005)}),
    ("clock_wheel", {"teeth": 48, "mate": 6, "own_module": 2, "make": "the pinion", "bore": 2}, {}), ("clock_wheel", {"teeth": 96, "mate": 12, "own_module": 0.8, "width": 1.5}, {}),
    ("belt_pulley", {"teeth": 24}, {"Outside": (37.06, 0.02)}), ("belt_pulley", {"belt": "HTD 3M", "teeth": 20, "bore": 5, "keyway": "none", "flanges": "none"}, {"Outside": (18.34, 0.011)}), ("belt_pulley", {"belt": "HTD 8M", "belt_wide": 20}, {"Outside": (32 * 8 / pi - 1.372, 0.01)}),
    ("belt_pulley", {"belt": "HTD 8M", "teeth": 34, "belt_wide": 20}, {"Outside": (85.209, 0.013)}), ("belt_pulley", {"belt": "GT2 2 mm", "teeth": 20, "belt_wide": 6, "bore": 5, "keyway": "none", "flanges": "none"}, {"Outside": (12.22, 0.01)}),
    ("belt_pulley", {"belt": "T5", "teeth": 20, "bore": 8, "keyway": "none", "belt_wide": 10}, {"Outside": (30.99, 0.01)}), ("belt_pulley", {"belt": "T10", "teeth": 20, "belt_wide": 16}, {"Outside": (61.80, 0.01)}),
    ("belt_pulley", {"belt": "XL", "teeth": 20, "bore": 6, "keyway": "none"}, {"Outside": (31.83, 0.01)}), ("belt_pulley", {"belt": "L", "teeth": 18, "belt_wide": 12.7}, {"Outside": (53.81, 0.01)}), ("belt_pulley", {"make": "a flange"}, {}),
    # few and small teeth, with the bevel that stands in the field: it is too wide for them, and gets smaller by itself
    ("spur_gear", {"teeth": 12, "size": "24 DP", "width": 0.25, "bore": 0.125, "keyway": "none", "hub": "none"}, {}), ("spur_gear", {"teeth": 8, "size": "module 1.5", "width": 6, "bore": 0, "keyway": "none", "hub": "none", "tip": 0.25, **MM}, {}),
]


def checked(name: str, sizes: dict, table: dict) -> dict:
    ns, part = built(name, sizes)
    bad, body = [], ns["part"]
    if len(body.solids()) != 1 or not body.is_valid:
        bad.append("no valid solid")
    for word, (want, off) in table.items():
        got = next((c["size"] for c in part["checks"] if c["what"].startswith(word)), None)
        if got is None or abs(got - want) > off:
            bad.append(f"{word}: {got}, the table has {want:.4f}")
    # the outside as it is built against the size that is said
    said = next((c["size"] for c in part["checks"] if c["what"].startswith("Outside")), None)
    if said and not ns.get("kept"):
        far = 2 * max(hypot(part["verts"][i], part["verts"][i + 1]) for i in range(0, len(part["verts"]), 3))
        if abs(far - said) > 0.0002 * (1 if part["units"] == "inch" else IN):
            bad.append(f"outside {far:.4f} built, {said:.4f} said")
    return {"name": name, "part": part, "bad": bad, "ns": ns}


PAIRS = [(20, 40, 25.4 / 6, 20, 3.175, 0), (24, 48, 25.4 / 12, 14.5, 1.5875, 0), (12, 48, 25.4 / 8, 20, 2.38125, 0), (10, 12, 4, 20, 3, 0), (17, 17, 25.4 / 4, 25, 3.175, 0), (18, 27, 3, 20, 2, 0), (60, 100, 1, 20, 0.8, 0),
         (18, 48, 25.4 / 12, 20, 1.5875, 1), (24, 60, 25.4 / 8, 20, 2, 1), (16, 40, 1, 20, 0.5, 1), (20, 72, 2, 20, 1.5, 1), (15, 45, 3, 25, 1, 1), (20, 64, 25.4 / 16, 14.5, 1, 1)]


def pair(z, z2, m, a, end, ring, thin=0.03) -> dict:
    """two gears as the page makes them, turned against each other"""
    A = g.Teeth(z, m, a, None, thin, end)
    B = g.Teeth(z2, m, a, A.x if ring else None, thin, end, inside=bool(ring))
    dist, at = g.centre_distance(A, B)
    if not ring:
        short = max(0.0, A.x + B.x - (dist - A.r - B.r) / m)
        A, B = g.Teeth(z, m, a, A.x, thin, end, short=short), g.Teeth(z2, m, a, B.x, thin, end, short=short)
    A.gap()
    B.gap()
    if ring:
        g.clear_tips(A, B)
    B.gap()
    deep, least, most = run(A, B, dist)
    want = 2 * thin * cos(radians(a)) / cos(at)
    return {"fits": A.fits and B.fits, "deep": deep, "least": least, "most": most, "want": want, "ratio": g.contact_ratio(A, B), "dist": dist, "ok": A.fits and B.fits and deep < 0 and abs(least - want) < 0.012 and abs(most - want) < 0.012}


def job(name: str, part: dict, tools: list) -> list:
    """as make_parts.py would plan it"""
    k = 1.0 if part["units"] == "inch" else IN
    lo, hi = [v / k for v in part["bounds"]["min"]], [v / k for v in part["bounds"]["max"]]
    s = [b - a for a, b in zip(lo, hi)]
    zero = [s[0] / 2, s[1] / 2] if part["setups"][0]["origin"] == "center" else [0, 0]
    box = {"min": [-zero[0] - 0.1, -zero[1] - 0.1, -s[2] - 0.3], "max": [s[0] - zero[0] + 0.1, s[1] - zero[1] + 0.1, 0.05]}
    return [{"name": name, "part": part, "options": {"tools": tools, "material": "steel" if k == 1 else "aluminum", "maxRpm": 3750, "spindle": {"hp": 5, "full": 3750, "low": 420}, "machine": {"rapid": 60, "accel": 10, "change": 2}, "out": "ngc", "name": name, "block": box}, "whole": True}]


def main(folder: str = "", only: str = "") -> int:
    text = (folders.REPO / "linuxcnc/practice-machine/tool.tbl").read_text(encoding="utf-8")
    tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", text, re.M)]
    wrong = 0
    for i, (name, sizes, table) in enumerate(TABLE):
        if only and str(i) not in only.split(","):
            continue
        said = f"{i:2} {name} {', '.join(str(v) for v in sizes.values())}"
        try:
            r = checked(name, sizes, table)
        except Exception as e:  # noqa: BLE001
            wrong += 1
            print(f"{said}: {type(e).__name__}: {e}", flush=True)
            continue
        wrong += bool(r["bad"])
        print(f"{said}: {len(r['part']['faces'])} faces{', as the table has it' if table and not r['bad'] else ''}{'; '.join(['', *r['bad']])}", flush=True)
        if folder:
            f = Path(folder) / f"{name}_{i}"
            f.mkdir(parents=True, exist_ok=True)
            (f / "job.json").write_text(json.dumps(job(f.name, r["part"], tools)))
    if folder:
        (Path(folder) / "tools.json").write_text(json.dumps(tools))
    for p in PAIRS:
        q = pair(*p)
        wrong += not q["ok"]
        print(f"{p[0]} teeth {'in a ring of' if p[5] else 'with'} {p[1]}, module {p[2]:.4g}, {p[3]} degrees, end mill {p[4]:g}: {'' if q['ok'] else 'WRONG '}room {-q['deep']:.4f} mm, play {q['least']:.4f} to {q['most']:.4f}, asked {q['want']:.4f}, contact ratio {q['ratio']:.2f}{'' if q['fits'] else ', end mill does not fit'}", flush=True)
    print(f"{len(TABLE)} parts and {len(PAIRS)} pairs, {wrong} wrong")
    return 1 if wrong else 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:3]))
