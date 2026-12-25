#!/usr/bin/env python3
"""The example sprocket in many sizes, each built and held against the standards' formulas, makers' tables and a chain that is laid round it.

    ~/build123d-venv/bin/python examples/sprockets.py [FOLDER]        the table; with FOLDER also FOLDER/NAME/job.json for check_sides.mjs and check_load.mjs

The chain is reckoned: a roller lies in every gap all round, and then the chain is lifted off, each roller swinging about the one before. Nowhere may a roller run into a tooth,
and lying in its gap it has to touch nothing but its seat. test_sprocket.py runs a few of them."""
from __future__ import annotations

import json
import re
import sys
from math import cos, hypot, pi, sin, tan
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import mill  # noqa: E402

SCRIPT = (folders.REPO / "examples/parts/sprocket.py").read_text(encoding="utf-8")
# makers' tables: chain, teeth -> outside, pitch and caliper diameter (over the gaps' bottoms), inches; two catalogues, one for each series
MAKER = {("25", 20): (1.729, 1.598, 1.468), ("25", 60): (4.920, 4.777, 4.647), ("40", 20): (3.460, 3.196, 2.883), ("40", 21): (3.620, 3.355, 3.033), ("40", 60): (9.840, 9.554, 9.241), ("41", 45): (7.450, 7.168, 6.858),
         ("06B", 23): (73.5 / 25.4, 69.95 / 25.4, 63.44 / 25.4), ("08B", 23): (98.2 / 25.4, 93.27 / 25.4, 84.54 / 25.4), ("10B", 23): (123.4 / 25.4, 116.59 / 25.4, 106.15 / 25.4), ("12B", 23): (149 / 25.4, 139.90 / 25.4, 127.51 / 25.4)}
IN, MM = {"bore_in": "inch"}, {"bore_in": "mm"}
TABLE = [("25", 9, 0.25, {"keyway": "none"}), ("25", 20, 0.375, {}), ("25", 60, 0.5, {}), ("35", 9, 0.3125, {}), ("35", 15, 0.5, {}), ("35", 30, 0.625, {}), ("35", 45, 0.75, {"hub": "none"}),
         ("40", 9, 0.5, {}), ("40", 15, 0.625, {}), ("40", 20, 0.625, {}), ("40", 21, 0.75, {"screws": "over the key and at 90 degrees"}), ("40", 24, 0.75, {}), ("40", 30, 1, {"hub": "none"}), ("40", 60, 1, {}), ("41", 12, 0.5, {}), ("41", 45, 0.75, {"hub": "none"}),
         ("50", 13, 0.75, {}), ("50", 25, 1, {}), ("50", 40, 1.1875, {}), ("60", 11, 0.75, {}), ("60", 20, 1.25, {}), ("60", 35, 1.25, {"hub": "none", "holes": "bolt circle", "hole_count": 6, "hole_circle": 4, "hole_wide": 0.406}),
         ("80", 9, 1, {}), ("80", 17, 1.5, {}), ("100", 10, 1.25, {}), ("100", 25, 2, {}),
         ("04B", 12, 6, MM), ("04B", 30, 8, MM), ("05B", 15, 10, MM), ("06B", 10, 10, MM), ("06B", 23, 15, MM), ("06B", 57, 20, {**MM, "hub": "none"}), ("08B", 9, 12, MM), ("08B", 23, 20, MM), ("08B", 38, 25, MM),
         ("10B", 14, 20, MM), ("10B", 23, 25, MM), ("12B", 11, 20, MM), ("12B", 23, 30, {**MM, "hub": "none"}), ("16B", 9, 25, MM), ("16B", 19, 40, MM), ("20B", 13, 40, MM), ("20B", 21, 50, MM),
         # plates without a hub, whose other side is cut bolted down on a plate of its own
         ("25", 12, 0.375, {"hub": "none"}), ("25", 20, 0.375, {"hub": "none"}), ("25", 48, 0.5, {"hub": "none"}), ("40", 9, 0.5, {"hub": "none"}), ("80", 17, 1.5, {"hub": "none"}), ("04B", 12, 6, {**MM, "hub": "none"}), ("05B", 15, 10, {**MM, "hub": "none"}), ("20B", 21, 50, {**MM, "hub": "none"})]


def sized(script: str, sizes: dict) -> str:
    """the script with other values in its lines"""
    for k, v in sizes.items():
        script, n = re.subn(rf'(?m)^{k} = (?:"[^"]*"|\S+)', lambda _m, k=k, v=v: f"{k} = " + (json.dumps(v) if isinstance(v, str) else repr(v)), script, count=1)
        if not n:
            raise KeyError(k)
    return script


def built(sizes: dict) -> tuple[dict, dict]:
    mill.reset()
    ns = {"__name__": "part"}
    exec(sized(SCRIPT, sizes), ns)  # noqa: S102 (our own example)
    return ns, mill.collect(ns)


def outline(ns) -> list:
    """points of the made part's teeth, close together, in the middle of their thickness"""
    from build123d import Plane, section
    flat = section(ns["part"], Plane.XY.offset(-ns["HL"] + ns["thick"] / 2))
    out = []
    for e in max(flat.faces(), key=lambda f: f.area).outer_wire().edges():
        m = max(4, round(e.length / 0.002))
        out += [(p.X, p.Y) for p in (e.position_at(i / m) for i in range(m))]
    return out


def chain_round(ns, pts) -> dict:
    """a chain on these teeth: least and most room between a roller and the metal, where it touches, and the least while it is lifted off"""
    n, R, r, P = ns["n"], ns["around"], ns["roller"] / 2, ns["pitch"]
    room, high, off = [], 0.0, 9.0
    for i in range(n):
        t = 2 * pi * i / n
        at, was = (R * cos(t), R * sin(t)), (R * cos(t - 2 * pi / n), R * sin(t - 2 * pi / n))
        near = [p for p in pts if hypot(p[0] - at[0], p[1] - at[1]) < 1.2 * P]
        gap = min((hypot(p[0] - at[0], p[1] - at[1]) - r, p) for p in near)
        room.append(gap[0])
        # whatever it nearly touches has to be at the gap's bottom: no further round than the seat goes
        high = max([high] + [hypot(*p) - R for p in near if hypot(p[0] - at[0], p[1] - at[1]) - r < gap[0] + 0.0002])
        if i % max(1, n // 6) == 0:
            wide = [p for p in pts if hypot(p[0] - at[0], p[1] - at[1]) < 2.2 * P]
            for q in range(1, 60):
                a = q / 60 * 1.2                  # the link turns outwards about the roller before
                x, y = at[0] - was[0], at[1] - was[1]
                c = max(((was[0] + x * cos(a) - s * y * sin(a), was[1] + s * x * sin(a) + y * cos(a)) for s in (1, -1)), key=lambda p: hypot(*p))
                off = min([off] + [hypot(p[0] - c[0], p[1] - c[1]) - r for p in wide if abs(p[0] - c[0]) < r + 0.01 and abs(p[1] - c[1]) < r + 0.01])
    return {"least": min(room), "most": max(room), "high": high, "lifted": off}


def checked(chain: str, teeth: int, bore: float, more: dict) -> dict:
    ns, part = built({"chain": chain, "teeth": teeth, "bore": bore, **more})
    pts, z, P, d1 = outline(ns), teeth, ns["pitch"], ns["roller"]
    far = [hypot(*p) for p in pts]
    d = P / sin(pi / z)
    out, root, bad = 2 * max(far), 2 * min(far), []
    if len(ns["part"].solids()) != 1 or not ns["part"].is_valid:
        bad.append("no valid solid")
    lo, hi = ((d + (1 - 1.6 / z) * P - d1, d + 1.25 * P - d1) if ns["metric"] else (P * (0.6 + 1 / tan(pi / z)),) * 2)
    if not lo - 0.004 * P - 0.001 <= out <= hi + 0.001:
        bad.append(f"outside {out:.4f}, not {lo:.4f} to {hi:.4f}")
    # the seat may be bigger than the roller by what the standard says: the root is as much deeper
    if not -0.012 <= root - (d - d1) <= 0.0005:
        bad.append(f"root {root:.4f}, not {d - d1:.4f}")
    q = chain_round(ns, pts)
    if q["least"] < -0.0001 or q["most"] > 0.002 + 0.006 * d1 or q["high"] > 0.35 * d1 or q["lifted"] < -0.0005:
        bad.append(f"the chain does not lie right: {q}")
    m = MAKER.get((chain, teeth))
    caliper = d * (1 if z % 2 == 0 else cos(pi / 2 / z)) - d1
    if m and (abs(m[0] - out) > (0.05 if ns["metric"] else 0.012) or abs(m[1] - d) > 0.002 or abs(m[2] - caliper) > 0.006):
        bad.append(f"the maker has {m}, this {out:.4f} {d:.4f} {caliper:.4f}")
    return {"name": f"{chain}_{teeth}{'_plate' if more.get('hub') == 'none' else ''}", "ns": ns, "part": part, "out": out, "pitch": d, "root": root, "caliper": caliper, "maker": m, "chain": q, "bad": bad}


def job(name: str, part: dict, tools: list) -> list:
    """as make_parts.py would plan it"""
    lo, hi = part["bounds"]["min"], part["bounds"]["max"]
    s = [b - a for a, b in zip(lo, hi)]
    box = {"min": [-s[0] / 2 - 0.1, -s[1] / 2 - 0.1, -s[2] - 0.3], "max": [s[0] / 2 + 0.1, s[1] / 2 + 0.1, 0.05]}
    return [{"name": name, "part": part, "options": {"tools": tools, "material": "aluminum", "maxRpm": 3750, "spindle": {"hp": 5, "full": 3750, "low": 420}, "machine": {"rapid": 60, "accel": 10, "change": 2}, "out": "ngc", "name": name, "block": box}, "whole": True}]


def main(folder: str = "") -> int:
    text = (folders.REPO / "linuxcnc/practice-machine/tool.tbl").read_text(encoding="utf-8")
    tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", text, re.M)]
    wrong = 0
    for row in TABLE:
        r = checked(*row)
        ns, q = r["ns"], r["chain"]
        wrong += bool(r["bad"])
        print(f"{r['name']:8} bore {row[2]:<7g} hub {ns['HD']:.3f} x {ns['HL']:.3f}  holes {ns['HN']}  outside {r['out']:.3f}  root {r['root']:.3f}  teeth {ns['thick']:.3f}  room under a roller {q['least'] * 1000:.1f} to {q['most'] * 1000:.1f} thou, lifted {q['lifted'] * 1000:.1f}  "
              f"{'as the maker has it' if r['maker'] and not r['bad'] else ''}{'; '.join(r['bad'])}", flush=True)
        if folder:
            f = Path(folder) / r["name"]
            f.mkdir(parents=True, exist_ok=True)
            (f / "job.json").write_text(json.dumps(job(r["name"], r["part"], tools)))
    if folder:
        (Path(folder) / "tools.json").write_text(json.dumps(tools))
    print(f"{len(TABLE)} sprockets, {wrong} wrong")
    return 1 if wrong else 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:2]))
