#!/usr/bin/env python3
"""Ordinary shapes put together at random, for check_all.mjs: pockets, steps, slots, holes, threads, slopes and chamfers wherever they fall, in blocks with and without room round them.

    ~/build123d-venv/bin/python for-developers/odd_parts.py FOLDER [SEED] [COUNT] [SHOP]          SHOP: full (the practice machine's tools) or small (18 inch tools and 1 hp)
    JOBS=4 node for-developers/check_all.mjs FOLDER

The same seed gives the same parts. What each was made from stands in FOLDER/NAME/script.txt. Some threads fall into another hole: that there is no program for those is right."""
from __future__ import annotations

import json
import random
import sys
from pathlib import Path

import side_parts
from all_parts import tools

import mill

SMALL = [(0.5, "1/2 end mill 4 flute HSS"), (0.375, "3/8 end mill 4 flute HSS"), (0.25, "1/4 end mill 2 flute HSS"), (0.125, "1/8 end mill 2 flute HSS"), (0.75, "3/4 end mill 4 flute HSS"), (0.5, "[CHAMFER 90] 1/2 90-deg spot drill"),
         (0.159, "[DRILL 118] #21 drill"), (0.201, "[DRILL 118] #7 drill"), (0.25, "[DRILL 118] 1/4 drill"), (0.266, "[DRILL 118] H drill"), (0.3125, "[DRILL 118] 5/16 drill"), (0.328, "[DRILL 118] 21/64 drill"), (0.4219, "[DRILL 118] 27/64 drill"),
         (0.5, "[DRILL 118] 1/2 drill"), (0.19, "10-32 tap"), (0.25, "1/4-20 tap"), (0.375, "3/8-16 tap"), (0.5, "1/2-13 tap")]
SHOPS = {"full": (tools, {"maxRpm": 3750, "spindle": {"hp": 5, "full": 3750, "low": 420}}), "small": (lambda: [{"tool": i + 1, "diameter": d, "comment": c} for i, (d, c) in enumerate(SMALL)], {"maxRpm": 2500, "spindle": {"hp": 1, "full": 2500, "low": 0}})}
# all edges round one of its flat faces that look up, where that can be made
EDGES = """up = [f for f in part.faces() if f.geom_type == GeomType.PLANE and f.normal_at().Z > 0.99]
try:
    new = {how}(up[{n} % len(up)].outer_wire().edges(), {by})
    part = new if new.is_valid else part
except Exception:
    pass"""


def one_more(rnd: random.Random, x1: float, y1: float, z1: float) -> str:
    """one more feature of a part so long, wide and high, as a line of its Python"""
    between = lambda a, b: round(rnd.uniform(a, b), 3)          # noqa: E731
    x, y, deep = between(0.2, x1 - 0.2), between(0.2, y1 - 0.2), round(z1 * rnd.choice([0.2, 0.35, 0.5, 0.7, 0.85]), 3)
    kind = rnd.choice(["pocket"] * 3 + ["slot"] * 2 + ["hole"] * 2 + ["edges"] * 3 + ["slope"] * 2 + ["step", "round slot", "counterbore", "thread", "vee", "side hole", "side pocket", "under", "boss"])
    if kind == "pocket":
        w, h = between(0.35, 0.7 * x1), between(0.35, 0.7 * y1)
        return f'part -= cut(RectangleRounded({w}, {h}, {round(min(w, h) / 2 * rnd.choice([0.15, 0.3, 0.5, 0.9]), 3)}), ({x}, {y}, 0), "+Z", {deep})'
    if kind == "slot":
        return f"part -= Pos({x}, {y}, 0) * Rot(0, 0, {rnd.choice([0, 90, 30, 45])}) * Box({between(0.8, 6)}, {between(0.09, 0.5)}, {2 * deep})"
    if kind == "round slot":
        w = between(0.12, 0.5)
        return f"part -= Pos({x}, {y}, 0) * Rot(0, 0, {rnd.choice([0, 90, 20])}) * extrude(SlotOverall({round(w + between(0.3, 1.5), 3)}, {w}), -{deep})"
    if kind == "hole":
        return f'part -= bore({rnd.choice([0.1, 0.125, 0.159, 0.201, 0.25, 0.266, 0.3125, 0.332, 0.4, 0.5, 0.75])}, ({x}, {y}, 0), "+Z", {rnd.choice([z1, z1, deep])})'
    if kind == "counterbore":
        return f'part -= bore(0.266, ({x}, {y}, 0), "+Z", {z1})\npart -= bore(0.48, ({x}, {y}, 0), "+Z", {round(0.4 * z1, 3)})'
    if kind == "thread":
        return f'part -= tapped_hole("{rnd.choice(["10-32", "1/4-20", "5/16-18", "3/8-16"])}", at=[({x}, {y})], depth={0.5 * z1}, drill_depth={0.75 * z1})'
    if kind == "edges":
        return EDGES.format(how=rnd.choice(["chamfer", "chamfer", "fillet"]), n=rnd.randint(0, 5), by=rnd.choice([0.03, 0.06, 0.1]))
    if kind == "slope":
        a, b = between(0.1, 0.45 * x1), between(0.55 * x1, x1 - 0.1)
        return f"part -= extrude(Plane(origin=(0, {rnd.choice([0, round(0.3 * y1, 3)])}, 0), x_dir=(1, 0, 0), z_dir=(0, -1, 0)) * make_face(Polyline(({a}, 0.01), ({b}, 0.01), ({b}, {-deep}), close=True)), {-y1})"
    if kind == "step":
        w = between(0.1 * x1, 0.4 * x1)
        return f"part -= block({w}, {y1}, {deep}, ({rnd.choice([0, round(x1 - w, 3)])}, 0, 0))"
    if kind == "vee":
        return f"part -= Pos({rnd.choice([0, x1, x])}, {y1 / 2}, 0) * Rot(0, {rnd.choice([30, 45, 60])}, 0) * Box({0.9 * z1}, {2 * y1}, {0.9 * z1})"
    if kind == "side hole":
        return f'part -= bore({rnd.choice([0.2, 0.25, 0.375])}, ({x}, 0, {-z1 / 2}), "-Y", {rnd.choice([y1, round(0.3 * y1, 3)])})'
    if kind == "side pocket":
        return f'part -= cut(RectangleRounded({0.3 * x1:.3f}, {0.5 * z1:.3f}, {0.12 * z1:.3f}), ({x}, 0, {-z1 / 2}), "-Y", {0.2 * y1:.3f})'
    if kind == "under":
        return f'part -= cut(RectangleRounded({0.4 * x1:.3f}, {0.5 * y1:.3f}, 0.15), ({x}, {y}, {-z1}), "-Z", {0.3 * z1:.3f})'
    high = round(0.4 * z1, 3)
    return f"part -= block({x1}, {y1}, {high}) - Pos({x}, {y}, 0) * Cylinder({between(0.15, 0.5)}, {high}, align=(Align.CENTER, Align.CENTER, Align.MAX))"


def main(folder: str, seed: str = "1", count: str = "30", shop: str = "full") -> int:
    out, (table, machine), made, n = Path(folder), SHOPS[shop], 0, 0
    out.mkdir(parents=True, exist_ok=True)
    (out / "tools.json").write_text(json.dumps(table()))
    while made < int(count) and n < 10 * int(count):
        n += 1
        rnd = random.Random(f"{seed} {n}")
        size = (rnd.choice([1.5, 2, 2.5, 3, 4, 5]), rnd.choice([1.25, 1.5, 2, 2.5, 3]), rnd.choice([0.5, 0.75, 1, 1.25, 1.75]))
        lines = [f"part = block{size}", *(one_more(rnd, *size) for _ in range(rnd.randint(3, 6)))]
        mill.reset()
        ns = {"__name__": "part"}
        try:
            exec(side_parts.HEAD % "inch" + "\n".join(lines) + '\nassert part.is_valid and len(part.solids()) == 1\nsetup("top", origin="corner")\n', ns)  # noqa: S102 (our own lines)
            part = mill.collect(ns)
        except Exception:  # noqa: BLE001, S112 (nothing is left of it, or it fell apart: the next one)
            continue
        if rnd.random() < 0.5:
            part["broken"] = 0.01
        x1, y1, z1 = (b - a for a, b in zip(part["bounds"]["min"], part["bounds"]["max"]))
        side, over, under = rnd.choice([(0.1, 0.05, 0.3), (0.1, 0.05, 0.3), (0, 0, 0), (0.5, 0.25, 0.5), (0.125, 0, 0.125)])
        options = {"material": rnd.choice(["aluminum", "aluminum", "steel", "stainless"]), **machine, "machine": {"rapid": 60, "accel": 10, "change": 2}, "out": "ngc", "few": False, "block": {"min": [-side, -side, -z1 - under], "max": [x1 + side, y1 + side, over]}}
        name = f"odd_{seed}_{n}"
        (out / name).mkdir(exist_ok=True)
        (out / name / "job.json").write_text(json.dumps([{"name": name, "part": part, "options": options, "whole": True}]))
        (out / name / "script.txt").write_text("\n".join(lines) + "\n")
        made += 1
    print(f"{made} parts")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:5]))
