"""The simulator's touch probe and tool setter (linuxcnc/practice-machine/pretend_probe.py): a finger, a block put where the find that was chosen on the
page wants it, and tools that hang so far below the nose as length() says, so that all of it can be tried without a machine. Only in the
simulator: these HAL pins exist nowhere else."""
from __future__ import annotations

import json
import os
import random
import tempfile
import threading
from pathlib import Path

NAME = "pretend-probe"
PART = Path(tempfile.gettempdir()) / f"pretend-part-{os.getuid() if hasattr(os, 'getuid') else 0}.json"         # the faces of a pretend part (pretend_probe.py reads it)


def there() -> bool:
    try:
        import hal
        return bool(hal.component_exists(NAME))
    except Exception:
        return False


def _set(**pins) -> None:
    import hal
    for k, v in pins.items():
        hal.set_p(f"{NAME}.{k.replace('_', '-')}", str(int(v)) if isinstance(v, bool) else f"{v:.6f}")


def finger() -> None:
    _set(finger=True)
    threading.Timer(0.4, lambda: _set(finger=False)).start()


def away() -> None:
    _set(there=False, part=0.0)


def place(q: dict, tip: float, at, rnd=random.uniform) -> dict:
    """The block for a find (touch_probe.checked()) with the tip at `at`, inches: a bit beside where it is meant to be, and a bit off its size."""
    x, y, z = at
    b = q["block"]
    w, d, h = (b["max"][i] - b["min"][i] for i in range(3)) if b else (3.0, 3.0, 1.0)
    w, d, kind = w + rnd(0.002, 0.03), d + rnd(0.002, 0.03), q["kind"]
    p = {"tip": tip, "hole_x": 0.0, "hole_y": 0.0, "hole_d": 0.0, "boss_x": 0.0, "boss_y": 0.0, "boss_d": 0.0, "boss_top": 0.0}
    off = [rnd(-0.1, 0.1), rnd(-0.1, 0.1)]
    if kind in ("hole", "boss"):
        dia = q["dia"] + rnd(-0.003, 0.003)
        w, d = max(w, dia + 1.5), max(d, dia + 1.5)
        room = max(0.0, (dia - tip) / 2) * 0.6 if kind == "hole" else 0.1
        mx, my = x + rnd(-1, 1) * min(room, 0.1) * 0.7, y + rnd(-1, 1) * min(room, 0.1) * 0.7
        p.update({f"{kind}_x": mx, f"{kind}_y": my, f"{kind}_d": dia})
        left, front, top = mx - w / 2, my - d / 2, z + 0.4 if kind == "hole" else z - 0.8
        if kind == "boss":
            p["boss_top"] = z - 0.3
    elif kind == "edge":
        gap = tip / 2 + rnd(0.15, 0.3)
        left = {"left": x + gap, "right": x - gap - w}.get(q["side"], x - w / 2 + off[0])
        front = {"front": y + gap, "back": y - gap - d}.get(q["side"], y - d / 2 + off[1])
        top = z + tip / 2 + 0.15
    elif kind == "corner":
        a, c = rnd(0.2, 0.4), rnd(0.2, 0.4)
        left = x - a if q["corner"][0] == "left" else x + a - w
        front = y - c if q["corner"][1] == "front" else y + c - d
        top = z - rnd(0.2, 0.35)
    else:
        left, front, top = x - w / 2 + off[0], y - d / 2 + off[1], z - rnd(0.2, 0.35)
    return {**p, "left": left, "right": left + w, "front": front, "back": front + d, "top": top, "bottom": top - h}


def put(q: dict, tip: float, at, k: float) -> None:
    """k: machine units in an inch."""
    _set(there=False, part=0.0)
    _set(**{name: v * k for name, v in place(q, tip, at).items()})
    _set(there=True)


def faces(q: dict, tip: float, off, top: float, rnd=random.uniform) -> list[dict]:
    """A piece as far as it is going to be touched (part_probe.checked()): its top at `top` on the machine, and a bit of wall or floor where each touch is
    meant to come, a little off. off: program + off = machine, X and Y. A wall: {axis, v, t: [from, to], z: [from, to]}, all inches; a round one:
    {x, y, r, z}; a level one: {v, x: [], y: []}"""
    first, dz, r = q["first"], top - q["first"]["z"], tip / 2
    x, y = first["x"] + off[0], first["y"] + off[1]
    out = [{"v": top, "x": [x - 0.6, x + 0.6], "y": [y - 0.6, y + 0.6]}]
    whole = [rnd(-0.004, 0.004), rnd(-0.004, 0.004)]              # it lies a hair beside its place
    for it in q["items"]:
        t = it["touches"]
        if it["kind"] == "depth":
            v = t[0]["to"] + dz + rnd(-0.003, 0.003)
            out.append({"v": v, "x": [t[0]["x"] + off[0] - r, t[0]["x"] + off[0] + r], "y": [t[0]["y"] + off[1] - r, t[0]["y"] + off[1] + r]})
            continue
        z = [t[0]["z"] + dz, t[0]["z"] + dz + 2 * r]
        if it["kind"] == "round":
            wide = abs(t[0]["to"] - t[1]["to"]) + rnd(-0.003, 0.003)
            out.append({"x": (t[0]["to"] + t[1]["to"]) / 2 + off[0] + whole[0], "y": (t[2]["to"] + t[3]["to"]) / 2 + off[1] + whole[1], "r": wide / 2, "z": z})
            continue
        for s in t:
            i = "XY".index(s["axis"])
            along = s["y" if i == 0 else "x"] + off[1 - i]
            out.append({"axis": i, "v": s["to"] + off[i] + whole[i] + rnd(-0.002, 0.002), "t": [along - r, along + r], "z": [s["z"] + dz, s["z"] + dz + 2 * r]})
    return out


_turn = 0


def part(q: dict, tip: float, off, top: float, k: float) -> None:
    global _turn
    _set(there=False, part=0.0)
    scaled = lambda v: [scaled(x) for x in v] if isinstance(v, list) else v * k  # noqa: E731
    list_ = [{n: v if n == "axis" else scaled(v) for n, v in f.items()} for f in faces(q, tip, off, top)]
    PART.write_text(json.dumps(list_), encoding="utf-8")
    _turn += 1
    _set(tip=tip * k, part=float(_turn))


def length(tool: int) -> float:
    """how far a pretend tool hangs below the spindle's nose, inches: always the same, and another one for each number"""
    return round(1.5 + (tool * 0.3719) % 2.0, 4) if tool > 0 else 0.0


def setter(at: dict, d: float, top: float, long: float, ring: float, k: float) -> None:
    """The setter's top is at `top`, and a tool that hangs `long` below the nose comes down. ring: a cutter so wide touches with its rim,
    0: with its middle. k: machine units in an inch."""
    _set(setter=False)
    _set(setter_x=at["x"] * k, setter_y=at["y"] * k, setter_d=d * k, setter_top=top * k, tool_long=long * k, tool_ring=ring * k)
    _set(setter=True)


def setter_away() -> None:
    _set(setter=False)
