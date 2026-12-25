#!/usr/bin/env python3
"""jaws_check.py - pump_cover with its soft jaws on LinuxCNC's own motion, from the first line to the last: the top, then two aluminum bars that get the part's shape, then the part in them.
Every place the machine goes to is read from LinuxCNC itself, and from those places it is worked out where the pocket really is and where the part's underside is cut.

  AIR_CHECK_QUICK=12 AIR_CHECK_PY=$PWD/tests/linuxcnc/jaws_check.py bash tests/linuxcnc/run-air-check.sh [through] [screwed]

AIR_CHECK_QUICK: feeds, speeds and accelerations of the simulated mill so many times as high, or the program takes its real 20 minutes. The program is examples/programs/pump_cover.ngc."""
import json
import math
import os
import re
import time

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import air_check as A
import turn_check as T
from air_check import HERE, K, ok

QUICK = float(os.environ.get("AIR_CHECK_QUICK") or 1)
FILE = folders.REPO / "examples/programs/pump_cover.ngc"
TEXT = re.sub(r"\bF([\d.]+)", lambda m: f"F{float(m[1]) * QUICK:.4g}", FILE.read_text())
WHOLE = json.loads(FILE.with_suffix(".cad.json").read_text())["part_cuts"]["whole"]
TOP, JAWS, LAST = WHOLE["holdings"]
S = JAWS["shape"]
G54 = (0.5, 0.5, -1.5)
ADD = tuple(JAWS["zero"]["add"])
SIZES = {int(m[1]): float(m[2]) for m in re.finditer(r"^T(\d+) .*?\bD([\d.]+)", (folders.REPO / "linuxcnc/practice-machine/tool.tbl").read_text(), re.M)}
USED = sorted({int(t) for t in re.findall(r"^T(\d+) M6", TEXT, re.M)})
LENGTH = {t: 0.3 + 0.07 * i for i, t in enumerate(USED)}
MID = (2.25, 2.25)          # of the part, in the program of the last two holdings


def zero(b, wcs):
    n = 5221 + 20 * ["G54", "G55", "G56"].index(wcs)
    return tuple(b.param(n + i) / K for i in range(3))


def begin(b):
    b.on()
    b.mdi("G20 G90", *(f"G10 L1 P{t} Z{v}" for t, v in LENGTH.items()), "G10 L2 P1 X{} Y{} Z{}".format(*G54), "G54")


def fresh(b):
    b.cmd("reset")
    b.on()
    b.mdi("G20 G90", "G10 L2 P1 X{} Y{} Z{}".format(*G54), "G10 L2 P2 X5 Y3 Z-0.3", "G10 L2 P3 X6 Y3 Z-0.4", "G54")
    b.park()


def load(b, name):
    b.load(TEXT, name)
    t = b.until(lambda: b.state().get("turns"), 10)
    ok("the page is told of three holdings, the jaws in the middle", bool(t) and [h["words"] for h in t["holdings"]] == ["Top up", "Soft jaws", "Bottom up"], t and [h["words"] for h in t["holdings"]])


def cuts(b, on, done, seconds=400):
    """goes on, and gives the places it went to with every tool until done(state): {tool: [(x, y, z of the tip)]}"""
    out, w, tool = {}, A.Way(), [b.state()["tool"] if b.state().get("tool") else 0]
    r = on()
    if not r["ok"]:
        ok("it goes on", False, r["message"])
        return out, None
    end, got, seen = time.time() + seconds, None, False

    def keep(way):
        out.setdefault(tool[0], []).extend((p[0], p[1], p[2] - LENGTH.get(tool[0], 0)) for p in way)
    while time.time() < end:
        st = b.state()
        live = st["interp"] != "IDLE" or st["paused"]
        seen = seen or live
        got = done(st) or (seen and not live and "end")
        if got:
            break
        if st["tool_change"]:
            keep(w.done())
            w = A.Way()
            b.cmd("cycle_start", {"resume": True})
            b.until(lambda: not b.state()["tool_change"], 10)
            tool[0] = int(b.poll().tool_in_spindle)
        time.sleep(0.05)
    keep(w.done())
    return out, got


def pocket(b, way, z, name):
    """the pocket as the machine has cut it, against the part as the next holding has it"""
    floor = {t: min((p[2] for p in at if math.dist(p[:2], (z[0] + MID[0], z[1] + MID[1])) < 2.3), default=9) for t, at in way.items() if t}
    low = min(floor.values())
    ok(f"{name}: the pocket's floor is where the part's top lies in the next holding", abs(low - (z[2] + S["floor"])) < 6e-4, (low, z[2] + S["floor"]))
    wide = max(math.dist(p[:2], (z[0] + MID[0], z[1] + MID[1])) + SIZES[t] / 2 for t, at in way.items() if t for p in at if p[2] < z[2] + S["top"] - 0.02)
    ok(f"{name}: as wide as the part and a hair more", 2.25 + 2e-4 < wide < 2.25 + 2.5e-3, wide)
    tops = [p[2] for t, at in way.items() if t for p in at if p[2] < z[2] + S["top"] + 0.01 and math.dist(p[:2], (z[0] + MID[0], z[1] + MID[1])) > 2.6]
    ok(f"{name}: the bars are faced", bool(tops) and abs(min(tops) - (z[2] + S["top"])) < 6e-4, tops and min(tops) - z[2] - S["top"])
    hard = z[2] + S["bottom"] + JAWS["how"]["high"]
    out = [p for t, at in way.items() if t for p in at if p[2] < hard and any(p[a] - SIZES[t] / 2 < z[a] + lo or p[a] + SIZES[t] / 2 > z[a] + hi for a, (lo, hi) in ((0, S["along"]), (1, S["at"])))]
    ok(f"{name}: no cutter is beside the bars lower than the vise's jaws", not out, out[:2])


def last(b, way, z, name):
    under = min(p[2] for t, at in way.items() if t for p in at if math.dist(p[:2], (z[0] + MID[0], z[1] + MID[1])) < 2)
    ok(f"{name}: its underside is cut where the part ends: it is as thick as it should be", abs(under - (z[2] + S["floor"]) - 0.5) < 6e-4, under - z[2] - S["floor"])
    ok(f"{name}: and nothing goes into the jaws", all(p[2] > z[2] + S["top"] for t, at in way.items() if t for p in at))


def at(k):
    return lambda st: st if (st.get("turns") or {}).get("waiting") == k else None


def through(b):
    load(b, "JAWS1.ngc")
    fresh(b)
    _way, st = cuts(b, b.start, at(1))
    ok("it waits for the bars", isinstance(st, dict), st)
    h = st["turns"]["holdings"][1]
    ok("it says what goes in, and that nothing has to be found", "TWO ALUMINUM BARS" in h["say"].upper() and "SPACER" in h["say"].upper() and st["turns"]["goes_on"] and h["zero"] == "stop", h["say"])
    s = b.poll()
    ok("the tool is up and out of the way, the spindle off", s.actual_position[2] / K > G54[2] + 1 and not s.spindle[0]["enabled"], [round(v / K, 3) for v in s.actual_position[:3]])
    way, st = cuts(b, lambda: b.cmd("cycle_start", {"resume": True}), at(2))
    ok("it waits for the part", isinstance(st, dict), st)
    z = tuple(a + c for a, c in zip(G54, ADD))
    h = st["turns"]["holdings"][2]
    ok("the spacer out, the part in, and nothing to find", "TAKE THE SPACER OUT" in h["say"].upper() and st["turns"]["goes_on"], h["say"])
    pocket(b, way, z, "through")
    way, st = cuts(b, lambda: b.cmd("cycle_start", {"resume": True}), lambda _st: None)
    ok("to its end", st == "end", st)
    last(b, way, z, "through")
    ok("the part's zero is that of the jaws", T.near(zero(b, "G55"), zero(b, "G56")) and T.near(zero(b, "G56"), z), (zero(b, "G55"), zero(b, "G56"), z))


def screwed(b):
    """bars that are screwed on in the place of the jaws: begun with the jaws, their zero set by hand somewhere else, and the part follows them"""
    load(b, "JAWS2.ngc")
    fresh(b)
    r = b.setup(action="turn_from", holding=1)
    ok("begun with the jaws: it asks for the bars", r["ok"] and "two bars for the soft jaws" in r["message"], r["message"])
    z = tuple(a + c + d for a, c, d in zip(G54, ADD, (0.31, 0.72, -0.04)))
    line = b.state()["lengths"]["from"]["line"]
    b.mdi("G10 L2 P2 X{} Y{} Z{}".format(*z), "G55")
    r = b.setup(action="turn_zero", holding=1, how="found")
    ok("their zero is taken as it was set by hand", r["ok"], r["message"])
    b.park()
    way, st = cuts(b, lambda: b.start(**{"from": line}), at(2))
    ok("it waits for the part", isinstance(st, dict) and st["turns"]["goes_on"], st if not isinstance(st, dict) else st["turns"]["goes_on"])
    pocket(b, way, z, "screwed on")
    way, st = cuts(b, lambda: b.cmd("cycle_start", {"resume": True}), lambda _st: None)
    ok("to its end", st == "end", st)
    last(b, way, z, "screwed on")
    ok("the part's zero has gone along with the jaws'", T.near(zero(b, "G56"), z), (zero(b, "G56"), z))


A.TESTS = [begin, through, screwed]
A.begin = begin
if __name__ == "__main__":
    A.main()
