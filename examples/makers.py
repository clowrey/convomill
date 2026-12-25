#!/usr/bin/env python3
"""The examples whose sizes come out of tables (pipe flange, shaft collar, coupling, ...), each built in many sizes and held against makers' tables, and refused where sizes do not go together.

    ~/build123d-venv/bin/python examples/makers.py [KIND ...] [--to FOLDER]        with FOLDER also FOLDER/NAME/job.json for check_sides.mjs, check_load.mjs and check_ribs.mjs

A row: (name, the sizes that are not the example's own, what is measured on the finished shape: {"box": (x, y, z), "bores": {diameter: how many}, "threads": how many}), in inches.
test_makers.py runs the first of each kind and all that is refused."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import mill  # noqa: E402
from sprockets import sized  # noqa: E402

mm = lambda *v: tuple(q / 25.4 for q in v) if len(v) > 1 else v[0] / 25.4          # noqa: E731
from makers_table import REFUSED, TABLE  # noqa: E402


def built(kind: str, sizes: dict) -> tuple[dict, dict]:
    mill.reset()
    ns = {"__name__": "part"}
    exec(sized((folders.REPO / f"examples/parts/{kind}.py").read_text(encoding="utf-8"), sizes), ns)  # noqa: S102 (our own example)
    return ns, mill.collect(ns)


def bores(shape) -> dict:
    """{diameter, to a tenth of a thousandth: how many round walls with metal outside them, or inside: negative}"""
    from build123d import GeomType
    out, seen = {}, set()
    for f in shape.faces():
        if f.geom_type != GeomType.CYLINDER:
            continue
        a, n = f.axis_of_rotation, f.normal_at()
        p = f.position_at(0.5, 0.5) - a.position
        p -= a.direction * p.dot(a.direction)
        inward = p.dot(n) < 0
        d = round(2 * f.radius, 4)
        foot = a.position - a.direction * a.position.dot(a.direction)
        key = (d, inward, *(round(v, 3) for v in foot), *(round(abs(v), 3) for v in a.direction))
        if key not in seen:
            seen.add(key)
            out[d if inward else -d] = out.get(d if inward else -d, 0) + 1
    return out


def checked(kind: str, name: str, sizes: dict, want: dict) -> dict:
    ns, part = built(kind, sizes)
    shape, bad = ns["part"], []
    if len(shape.solids()) != 1 or not shape.is_valid:
        bad.append("no single valid solid")
    s, b = shape.bounding_box().size, bores(shape)
    for v, w, a in zip(s, want.get("box", ()), "xyz"):
        if w is not None and abs(v - w) > 0.0006:
            bad.append(f"{a} is {v:.4f}, not {w:.4f}")
    for d, n in want.get("bores", {}).items():
        got = sum(q for e, q in b.items() if abs(e - d) < 0.0006)
        if got != n:
            bad.append(f"{got} of {d:.4f}, not {n}: {b}")
    if "threads" in want and len(part["threads"]) != want["threads"]:
        bad.append(f"{len(part['threads'])} threads, not {want['threads']}")
    return {"name": f"{kind}_{name}", "ns": ns, "part": part, "size": tuple(s), "bores": b, "bad": bad}


def job(kind: str, name: str, part: dict, tools: list) -> list:
    """as make_parts.py would plan it"""
    head = (folders.REPO / f"examples/parts/{kind}.py").read_text(encoding="utf-8")
    side, top, under, material = re.search(r"^# block: (\S+) (\S+) (\S+) (\w+)$", head, re.M).groups()
    lo, hi = part["bounds"]["min"], part["bounds"]["max"]
    k = 25.4 if part["units"] == "mm" else 1
    s, m, zero = [(b - a) / k for a, b in zip(lo, hi)], float(side) / k, part["setups"][0]["origin"] == "center"
    at = [s[0] / 2, s[1] / 2] if zero else [0, 0]
    box = {"min": [-at[0] - m, -at[1] - m, -s[2] - float(under) / k], "max": [s[0] - at[0] + m, s[1] - at[1] + m, float(top) / k]}
    return [{"name": name, "part": part, "options": {"tools": tools, "material": material, "maxRpm": 3750, "spindle": {"hp": 5, "full": 3750, "low": 420}, "machine": {"rapid": 60, "accel": 10, "change": 2}, "out": "ngc", "name": name, "block": box}, "whole": True}]


def main(args: list[str]) -> int:
    folder = args[args.index("--to") + 1] if "--to" in args else ""
    kinds = [a for a in args if a in TABLE] or list(TABLE)
    text = (folders.REPO / "linuxcnc/practice-machine/tool.tbl").read_text(encoding="utf-8")
    tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", text, re.M)]
    wrong = n = 0
    for kind in kinds:
        for name, sizes, want in TABLE[kind]:
            n += 1
            try:
                r = checked(kind, name, sizes, want)
            except ValueError as e:
                print(f"{kind}_{name}: REFUSED: {e}")
                wrong += 1
                continue
            wrong += bool(r["bad"])
            print(f"{r['name']:34} {' x '.join(f'{v:.3f}' for v in r['size'])}  {'; '.join(r['bad']) or 'right'}", flush=True)
            if folder:
                f = Path(folder) / r["name"]
                f.mkdir(parents=True, exist_ok=True)
                (f / "job.json").write_text(json.dumps(job(kind, r["name"], r["part"], tools)))
        for sizes, field, word in REFUSED.get(kind, []):
            n += 1
            try:
                built(kind, sizes)
                says = "nothing"
            except ValueError as e:
                says = str(e)
            if not says.startswith(f"At {field}:") or word not in says:
                wrong += 1
                print(f"{kind} {sizes}: says {says!r}, not at {field} with {word!r}")
    if folder:
        (Path(folder) / "tools.json").write_text(json.dumps(tools))
    print(f"{n} looked at, {wrong} wrong")
    return 1 if wrong else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
