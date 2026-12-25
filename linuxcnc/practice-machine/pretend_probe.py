#!/usr/bin/env python3
"""pretend_probe.py - a touch probe, a block and a tool setter for the simulator, so that "With a touch probe" and "With a tool setter" can be tried without a machine.

A HAL component (practice-machine.hal loads it). The tip is a ball whose lowest point is at x, y, z, the joints' positions; `touch` is on while
it touches or is in the block (with a hole through it), a round boss on it, or while `finger` is on. The console puts the block under the
tip when it is asked to (server/measuring/pretend_block.py); until then `there` is off and nothing is ever touched. The setter is a round top at
setter-x, setter-y; while `setter` is on, a tool touches it that hangs tool-long below the nose: with its middle, or with a rim tool-ring wide
(its hollow middle is HOLLOW higher). Places are in machine
units. While `part` is not 0 there are the faces of a piece instead, read from a file the console wrote. It looks a thousand times a second, which is a hair later than a real probe: about 0.0001 in at the slow touch."""
import json
import math
import os
import sys
import tempfile
import time

FLOATS = ("tip", "left", "right", "front", "back", "bottom", "top", "hole-x", "hole-y", "hole-d", "boss-x", "boss-y", "boss-d", "boss-top",
          "setter-x", "setter-y", "setter-d", "setter-top", "tool-long", "tool-ring")
HOLLOW = 0.02               # of the rim's width


def _out(v: float, lo: float, hi: float) -> float:
    return max(lo - v, v - hi, 0.0)


def touches(x: float, y: float, z: float, b: dict) -> bool:
    """b: the values of FLOATS."""
    r = b["tip"] / 2
    z += r
    up = _out(z, b["bottom"], b["top"])
    room = b["hole-d"] / 2 - math.hypot(x - b["hole-x"], y - b["hole-y"]) if b["hole-d"] > 0 else -1.0
    if room > 0:                                      # over or in the hole: its wall is the nearest
        if math.hypot(room, up) <= r:
            return True
    elif math.hypot(_out(x, b["left"], b["right"]), _out(y, b["front"], b["back"]), up) <= r:
        return True
    return b["boss-d"] > 0 and math.hypot(max(0.0, math.hypot(x - b["boss-x"], y - b["boss-y"]) - b["boss-d"] / 2), _out(z, b["bottom"], b["boss-top"])) <= r


def on_setter(x: float, y: float, z: float, b: dict) -> bool:
    away, half, rim = math.hypot(x - b["setter-x"], y - b["setter-y"]), b["setter-d"] / 2, b["tool-ring"] / 2
    if abs(away - rim) <= half:                       # some of the rim, or the point, is over it
        return z - b["tool-long"] <= b["setter-top"]
    return away < rim and z - b["tool-long"] + HOLLOW * 2 * rim <= b["setter-top"]


def on_faces(x: float, y: float, z: float, r: float, faces: list) -> bool:
    """faces: as pretend_block.faces() has them, in machine units: walls, round walls, level ones"""
    z += r
    for f in faces:
        if "axis" in f:
            a, b = (x, y) if f["axis"] == 0 else (y, x)
            d = math.hypot(a - f["v"], _out(b, *f["t"]), _out(z, *f["z"]))
        elif "r" in f:
            d = math.hypot(math.hypot(x - f["x"], y - f["y"]) - f["r"], _out(z, *f["z"]))
        else:
            d = math.hypot(_out(x, *f["x"]), _out(y, *f["y"]), z - f["v"])
        if d <= r:
            return True
    return False


def read_faces() -> list:
    try:
        with open(os.path.join(tempfile.gettempdir(), f"pretend-part-{os.getuid()}.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return []


def main() -> None:
    import hal
    c = hal.component("pretend-probe")
    for n in "xyz":
        c.newpin(n, hal.HAL_FLOAT, hal.HAL_IN)
    for n in (*FLOATS, "part"):
        c.newpin(n, hal.HAL_FLOAT, hal.HAL_IN)
    for n in ("there", "finger", "setter"):
        c.newpin(n, hal.HAL_BIT, hal.HAL_IN)
    c.newpin("touch", hal.HAL_BIT, hal.HAL_OUT)
    c.ready()
    part, faces = 0.0, []
    try:
        while True:
            there, setter, at = c["there"], c["setter"], (c["x"], c["y"], c["z"])
            b = {n: c[n] for n in FLOATS} if there or setter else {}
            if c["part"] != part:
                part = c["part"]
                faces = read_faces() if part else []
            c["touch"] = bool(c["finger"] or (faces and on_faces(*at, c["tip"] / 2, faces)) or (there and touches(*at, b)) or (setter and on_setter(*at, b)))
            time.sleep(0.001 if there or setter or faces else 0.02)
    except KeyboardInterrupt:
        pass
    finally:
        c.exit()


if __name__ == "__main__":
    sys.exit(main())
