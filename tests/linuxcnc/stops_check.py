#!/usr/bin/env python3
"""stops_check.py - programs that are stopped in the middle on LinuxCNC's own motion: stop and go on, a lower feed for a while, given up and started again at the tool that was cutting. At each stop
the page's line and tool are held against LinuxCNC's own, the ways against the planned one, and then the log of the runs against what was done.

  AIR_CHECK_HASTE=6 AIR_CHECK_HAL=$PWD/tests/linuxcnc/through_check.hal AIR_CHECK_PY=$PWD/tests/linuxcnc/stops_check.py bash tests/linuxcnc/run-air-check.sh NAME ...

NAME: of a program in examples/programs, or a file."""
import json
import math
import os
import re
import time
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import linuxcnc
import through_check as T
from air_check import K, ok

HASTE = float(os.environ.get("AIR_CHECK_HASTE") or 1)


def go(b, done, seconds=900):
    """puts tools in and turns the part until done(state) says something; None: the run is over"""
    end, seen = time.time() + seconds, 0
    while time.time() < end:
        st = b.state()
        got = done(st)
        if got:
            return got
        turn = (st.get("turns") or {}).get("waiting")
        if st["tool_change"] or turn is not None:
            r = b.cmd("cycle_start", {"resume": True})
            if not r["ok"]:
                return r["message"]
            b.until(lambda: not b.state()["tool_change"] and (b.state().get("turns") or {}).get("waiting") is None, 10)
        seen = 0 if st["interp"] != "IDLE" or st["paused"] else seen + 1
        if seen > 12:
            return None
        time.sleep(0.03)
    return "it took too long"


def cutting(b, tool, after):
    """in the middle of this tool's cuts, so many seconds of the machine's own time after it went in"""
    since = [0.0]

    def look(st):
        if st["tool"] != tool or st["tool_change"] or st["interp"] == "IDLE" or st["feed_rate"] < 0.5 or b.poll().motion_type not in (linuxcnc.MOTION_TYPE_FEED, linuxcnc.MOTION_TYPE_ARC):
            return None
        since[0] = since[0] or time.time()
        return st if (time.time() - since[0]) * HASTE > after else None
    return look


def right_place(b, name, p, dp, tool, when):
    """the machine stands still in a cut: does the page say the same line and tool as LinuxCNC?"""
    b.until(lambda: b.poll().inpos or abs(b.s.current_vel) < 1e-6, 5)
    time.sleep(0.4)
    st, s = b.state(), b.poll()
    lines = p["gcode"].splitlines()
    ok(f"{name}, {when}: it stands still", st["paused"] and abs(s.current_vel) < 1e-6, (st["paused"], s.current_vel))
    ok(f"{name}, {when}: the page has its tool", st["tool"] == s.tool_in_spindle == tool, (st["tool"], s.tool_in_spindle, tool))
    if dp:                                  # (LinuxCNC counts the subroutine's lines there: the move nearest to where it stands)
        at = [v / K for v in s.actual_position[:3]]
        zero = [(s.g5x_offset[a] + s.g92_offset[a] + s.tool_offset[a]) / K for a in range(3)]
        q = [a - z for a, z in zip(at, zero)]
        near = {m["line"] for m in p["result"]["segments"] if m["tool"] == tool and off(q, m["start"], m["end"]) < 0.003}
        ok(f"{name}, {when}: the page's line is one where it stands", st["ngc_line"] in near, (st["ngc_line"], sorted(near)[:8], [round(v, 4) for v in q]))
    else:
        ok(f"{name}, {when}: the page's line is LinuxCNC's", abs(st["ngc_line"] - s.motion_line) <= 1, (st["ngc_line"], s.motion_line, lines[st["ngc_line"] - 1]))
    return st


def off(q, a, c):
    d = [y - x for x, y in zip(a, c)]
    ll = sum(v * v for v in d)
    t = max(0.0, min(1.0, sum((v - x) * w for v, x, w in zip(q, a, d)) / ll)) if ll else 0.0
    return math.dist(q, [x + t * w for x, w in zip(a, d)])


def one(b, file):
    name, dp = file.stem, file.suffix == ".dp"
    p, _box, _tools = T.ready(b, file)
    order = [t for _line, t in p["tool_changes"]]
    first, second = order[0], next((t for t in order if t != order[0]), order[0])
    way, told = Path(f"/tmp/{name}.way"), Path(f"/tmp/{name}.told.json")
    runs = len(b.ask("/api/runs")["runs"])
    T.sample(b, way)
    # ---- stopped and taken up again, twice; then a lower feed for a while
    r = b.cmd("cycle_start", {"prog_version": b.state()["prog_version"], "tools": True, "from": 0})
    ok(f"{name}: it starts", r["ok"], r["message"])
    for tool, when in ((first, "in the first tool"), (second, "in the second tool")):
        st = go(b, cutting(b, tool, 4))
        if not isinstance(st, dict):
            ok(f"{name}: it comes to T{tool}", False, (st, {k: v for k, v in b.state().items() if k in ("interp", "paused", "tool", "tool_change", "ngc_line", "errors", "faults", "pos_work", "task_mode")}, [r["ended"] for r in b.ask("/api/runs")["runs"]]))
            return
        ok(f"{name}, {when}: Stop", b.cmd("motion_stop")["ok"])
        right_place(b, name, p, dp, tool, when)
        ok(f"{name}, {when}: it goes on", b.cmd("cycle_start", {"resume": True})["ok"] and bool(b.until(lambda: not b.state()["paused"], 5)))
    ok(f"{name}: half the feed", b.cmd("feed", 50)["ok"])
    b.until(lambda: b.poll().feedrate == 0.5 and not b.state()["tool_change"], 5)
    seen = []
    end = time.time() + 4
    while time.time() < end:
        s = b.poll()
        if s.motion_type == linuxcnc.MOTION_TYPE_FEED and s.interp_state != linuxcnc.INTERP_IDLE and s.settings[1] > 0:
            seen.append((s.current_vel / K * 60, s.feedrate))
        time.sleep(0.01)
    ok(f"{name}: at half the feed", all(f == 0.5 for _v, f in seen), (len(seen), max((v for v, _f in seen), default=0)))
    b.cmd("feed", 100)
    # ---- given up in the second tool, or a later one
    here = go(b, lambda st: st if st["interp"] != "IDLE" and not st["tool_change"] and st["feed_rate"] > 0.5 and st["tool"] else None)
    if not isinstance(here, dict):
        ok(f"{name}: it is still cutting", False, here)
        return
    b.cmd("motion_stop")
    st = right_place(b, name, p, dp, int(b.poll().tool_in_spindle), "before it is given up")
    b.cmd("reset")
    b.until(b.still, 10)
    time.sleep(2)
    b.sampler.terminate()
    b.sampler.wait()
    way.rename(way.with_suffix(".first"))
    told.write_text(json.dumps({"name": f"{name}, up to there", "zeros": T.zeros_of(b, p), "stops": [], "moves": []}))
    T.against(told, p, dp, way.with_suffix(".first"), name)
    d = json.loads(told.read_text())
    ok(f"{name}: stopped, slowed down and taken up again it never left its way", d["off"]["off"] < 0.0025 or d["too_far"]["count"] < 8, d["off"])
    rows = b.ask("/api/runs")["runs"]
    row = rows[0] if rows and rows[0]["start"] >= rows[-1]["start"] else rows[-1]
    ok(f"{name}: the log has it as stopped, with its tool and line", len(rows) == runs + 1 and row["ended"] == "stopped" and row["tool"] == st["tool"] and abs(row["ngc"] - st["ngc_line"]) <= 1, ({k: row[k] for k in ("ended", "tool", "ngc", "line", "from", "cut", "held")}, st["ngc_line"]))
    # ---- the rest, from the change to that tool on
    again = b.state()["lengths"]["again"]
    change = max(line for line, t in p["tool_changes"] if line <= max(st["ngc_line"], 1))
    ok(f"{name}: it offers to go on at the change to the tool that was cutting", len(order) == 1 or bool(again) and again["tool"] == st["tool"] and again["line"] == change, (again, change))
    if not again:
        ok(f"{name}: with one tool only it starts from the beginning", len(order) == 1, order)
        return
    r = b.setup(action="tool_from", line=again["line"])
    ok(f"{name}: from there", r["ok"], r["message"])
    T.sample(b, way)
    r = b.cmd("cycle_start", {"prog_version": b.state()["prog_version"], "tools": True, "from": again["line"]})
    ok(f"{name}: the rest starts", r["ok"], r["message"])
    asked = []

    def ask(q):
        if q["tool_change"] and not asked:
            asked.append(q["tool_change_number"])
    ended = go(b, ask)
    ok(f"{name}: it goes to its end", ended is None, ended)
    b.until(b.still, 10)
    time.sleep(2)
    b.sampler.terminate()
    b.sampler.wait()
    ok(f"{name}: no other tool is asked for first", not asked or asked[0] == again["tool"] or b.poll().tool_in_spindle == again["tool"] or order.index(asked[0]) > order.index(again["tool"]), asked)
    told.write_text(json.dumps({"name": f"{name}, the rest", "zeros": T.zeros_of(b, p), "stops": [], "moves": []}))
    rest = {**p, "result": {"segments": [m for m in p["result"]["segments"] if m["line"] >= again["line"]]}}
    T.against(told, rest, dp, way, name)
    d = json.loads(told.read_text())
    ok(f"{name}: the rest is the planned way, from there to the end", d["reached"] >= d["moves_of"] - 3 and (d["off"]["off"] < 0.0025 or d["too_far"]["count"] < 8), (d["reached"], d["moves_of"], d["off"]))
    rows = b.ask("/api/runs")["runs"]
    row = max(rows, key=lambda q: q["start"])
    ok(f"{name}: the log has the rest as finished, from its line", len(rows) == runs + 2 and row["ended"] == "finished" and row["from"] == again["line"], {k: row[k] for k in ("ended", "tool", "ngc", "from", "cut", "held")})
    ok(f"{name}: and the minutes it cut", abs(row["cut"] * 60 * HASTE / d["real"] - 1) < 0.15, (round(row["cut"] * 60 * HASTE, 1), d["real"]))


T.one = one
if __name__ == "__main__":
    T.main()
