#!/usr/bin/env python3
"""turn_check.py - a program for a whole part (turned_zero.py) on LinuxCNC's own motion: two holdings with a stop between them, as G-code and as conversational events. The zeros are set
before the start and read back; the pause at the turn; going on; ending the run there, finding the zero and starting the rest; a stop and an E-stop in the second holding; a run in the air.

  AIR_CHECK_PY=$PWD/tests/linuxcnc/turn_check.py bash tests/linuxcnc/run-air-check.sh [NAME OF A TEST ...]

turned.ngc and turned.dp are what planner/sides/part_whole_text.js makes of two small holdings: the second's zero is the first's X0.1 Y-0.25 Z0.125."""
import os
import pwd
import shutil
import subprocess
import time
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import air_check as A
from air_check import HERE, K, ok

ADD = (0.1, -0.25, 0.125)
G54 = (0.5, 0.5, -1.0)
G55 = tuple(a + b for a, b in zip(G54, ADD))
LENGTH = {1: 0.4, 2: 0.9}
NEAR = 0.0006


def near(a, b, e=NEAR):
    return all(abs(p - q) < e for p, q in zip(a, b))


def zero55(b):
    return tuple(b.param(n) for n in (5241, 5242, 5243))


def load(b, name="turned.ngc", kind="TURN1"):
    b.load((HERE / name).read_text(), f"{kind}.{name.split('.')[1]}")
    t = b.until(lambda: b.state().get("turns"), 10)
    ok(f"{name}: the page is told of its two holdings", bool(t) and [h["words"] for h in t["holdings"]] == ["Top up", "Bottom up"] and t["waiting"] is None, t)


def to(b, done, seconds=60):
    """the tools are put in when they are asked for, until done(state) says something; None: the time is over, or the run"""
    end, seen = time.time() + seconds, False
    while time.time() < end:
        st = b.state()
        got = done(st)
        if got:
            return got
        if st["tool_change"]:
            b.cmd("cycle_start", {"resume": True})
            b.until(lambda: not b.state()["tool_change"], 10)
        live = st["interp"] != "IDLE" or st["paused"]
        seen = seen or (live and not st["by_hand"])
        if seen and not live:
            return None
        time.sleep(0.03)
    return None


def at_turn(st):
    return st if (st.get("turns") or {}).get("waiting") is not None else None


def fresh(b):
    """nothing is running, the first zero is set, and the second is somewhere else"""
    b.cmd("reset")
    b.on()
    b.mdi("G20 G90", "G10 L2 P1 X{} Y{} Z{}".format(*G54), "G10 L2 P2 X5 Y3 Z-0.3", "G54")
    b.park()


def deepest(way, tool, low, high):
    """the machine's X and Z where it was deepest with X between these"""
    p = min((q for q in way if low <= q[0] <= high), key=lambda q: q[2], default=None)
    return p


def cut_at(zero, tool, x, z):
    return (zero[0] + x, zero[1] + 0.2, zero[2] + z + LENGTH[tool])


def was_there(way, p):
    """(in the middle of a cut: its corners are rounded a little on the way)"""
    return any(abs(q[0] - p[0]) < 0.003 and near(q[1:], p[1:]) for q in way)


def second(way, zero, shift=(0, 0, 0)):
    """both cuts of the second holding were made where its zero is"""
    z = [a + s for a, s in zip(zero, shift)]
    return was_there(way, cut_at(z, 1, 0.6, -0.15)) and was_there(way, cut_at(z, 1, 0.8, -0.15)) and was_there(way, cut_at(z, 2, 0.8, -0.2))


def go(b, name):
    """to the turn, and what the machine is like there"""
    r = b.start()
    ok(f"{name}: it starts", r["ok"], r["message"])
    st = to(b, at_turn)
    ok(f"{name}: the machine waits at the turn", bool(st), b.state().get("turns"))
    return st


def whole(b, name="turned.ngc", kind="TURN1"):
    load(b, name, kind)
    fresh(b)
    w = A.Way()
    st = go(b, name)
    t = st["turns"]
    ok(f"{name}: it says what to do, and that it may go on", t["goes_on"] and "TURN THE PART OVER" in t["holdings"][1]["say"].upper() and t["holdings"][1]["zero"] == "stop", t)
    s = b.poll()
    ok(f"{name}: tool up and out of the way, spindle and coolant off", near([v / K for v in s.actual_position[:3]], (G54[0] + 1.5, G54[1] + 1, G54[2] + 0.8 + LENGTH[2])) and not s.spindle[0]["enabled"] and not s.flood, ([round(v / K, 4) for v in s.actual_position[:3]], s.spindle[0]["enabled"], s.flood))
    time.sleep(1.2)
    ok(f"{name}: it goes on waiting", bool(at_turn(b.state())))
    r = b.cmd("cycle_start", {"resume": True})
    ok(f"{name}: turned: it goes on", r["ok"], r["message"])
    b.until(lambda: not at_turn(b.state()), 10)
    ok(f"{name}: to its end", b.through() if b.state()["interp"] != "IDLE" else True)
    way = w.done()
    ok(f"{name}: G55 is where the stop puts it", near(zero55(b), G55), zero55(b))
    ok(f"{name}: the first holding is cut at G54", was_there(way, cut_at(G54, 1, 0.5, -0.25)) and was_there(way, cut_at(G54, 2, 0.7, -0.3)))
    ok(f"{name}: the second at G55", second(way, G55))
    ok(f"{name}: nowhere deeper", min(q[2] for q in way) > min(cut_at(G54, 1, 0, -0.25)[2], cut_at(G55, 1, 0, -0.15)[2]) - NEAR)


def conversational(b):
    whole(b, "turned.dp", "TURN2")


def ended(b, name="turned.ngc", kind="TURN1"):
    """the run is ended at the turn, the zero found, and the rest started"""
    load(b, name, kind)
    fresh(b)
    go(b, f"{name}, ended there")
    r = b.setup(action="turn_stop")
    ok(f"{name}: the run is ended at the turn", r["ok"], r["message"])
    b.until(b.still, 10)
    st = b.state()
    line = (st["lengths"]["from"] or {}).get("line")
    ok(f"{name}: the next start is at the second holding, its offset is the active one", st["turns"]["next"] == 1 and bool(line) and b.poll().g5x_index == 2, (st["turns"], line, b.poll().g5x_index))
    r = b.start(**{"from": line})
    ok(f"{name}: not with a zero that nobody has set", not r["ok"] and r.get("turn") == 1, r)
    # a bit beside the computed place, as the probe finds it
    b.mdi("G10 L2 P2 X{} Y{} Z{}".format(G55[0] + 0.004, G55[1], G55[2] - 0.003))
    r = b.setup(action="turn_zero", holding=1, how="found")
    ok(f"{name}: it is taken as found, and says how far off it is", r["ok"] and "0.004 in in X" in r["message"] and "0.003 in in Z" in r["message"], r["message"])
    b.park()
    w = A.Way()
    r = b.start(**{"from": line})
    ok(f"{name}: the rest starts", r["ok"], r["message"])
    ok(f"{name}: and runs to its end", b.through())
    way = w.done()
    ok(f"{name}: where it was found", second(way, G55, (0.004, 0, -0.003)))
    ok(f"{name}: and nothing of the first holding", not was_there(way, cut_at(G54, 1, 0.5, -0.25)))
    ok(f"{name}: the zero stays as it was found", near(zero55(b), (G55[0] + 0.004, G55[1], G55[2] - 0.003)), zero55(b))


def found_again(b):
    """what was found counts for the next part, too, also when something else has used that offset meanwhile"""
    ended(b)
    b.mdi("G10 L2 P2 X5 Y3 Z-0.3", "G54")
    b.park()
    w = A.Way()
    go(b, "the next part")
    b.cmd("cycle_start", {"resume": True})
    b.until(lambda: not at_turn(b.state()), 10)
    ok("the next part: to its end", b.through())
    ok("the next part: turned to where it was found", second(w.done(), G55, (0.004, 0, -0.003)), zero55(b))


def ended_dp(b):
    ended(b, "turned.dp", "TURN2")


def against(b):
    """ended at the turn, and then it sits against the stop after all"""
    load(b)
    fresh(b)
    go(b, "against the stop")
    b.setup(action="turn_stop")
    b.until(b.still, 10)
    b.mdi("G10 L2 P2 X7 Y7 Z0")
    r = b.setup(action="turn_zero", holding=1, how="stop")
    ok("against the stop: its zero is computed again", r["ok"] and near(zero55(b), G55), (r["message"], zero55(b)))
    b.park()
    w = A.Way()
    line = b.state()["lengths"]["from"]["line"]
    r = b.start(**{"from": line})
    ok("against the stop: the rest runs to its end", r["ok"] and b.through(), r["message"])
    ok("against the stop: at G55", second(w.done(), G55))


def broken(b, name, how):
    """stopped in the middle of the second holding, and taken up again at it"""
    load(b)
    fresh(b)
    go(b, name)
    b.cmd("cycle_start", {"resume": True})
    deep = cut_at(G55, 1, 0.3, -0.15)[2]
    got = to(b, lambda _st: abs(b.poll().actual_position[2] / K - deep) < 0.002 and b.poll().g5x_index == 2)
    ok(f"{name}: in the second holding", bool(got))
    how()
    b.until(b.still, 15)
    b.cmd("reset")
    b.on()
    ok(f"{name}: the machine stands", b.until(b.still, 15) and b.state()["interp"] == "IDLE")
    r = b.setup(action="turn_from", holding=1)
    ok(f"{name}: it is asked whether the part lies as for that holding", r["ok"] and "holding 2 of 2" in r["message"], r["message"])
    b.park()
    w = A.Way()
    line = b.state()["lengths"]["from"]["line"]
    r = b.start(**{"from": line})
    ok(f"{name}: taken up at the holding", r["ok"] and b.through(), r["message"])
    way = w.done()
    ok(f"{name}: all of it is cut, at G55", second(way, G55) and near(zero55(b), G55), zero55(b))
    ok(f"{name}: nothing of the first", not was_there(way, cut_at(G54, 1, 0.5, -0.25)))
    # and the next part from the beginning
    b.park()
    r = b.start()
    ok(f"{name}: the next part begins with the first holding", r["ok"] and bool(to(b, at_turn)), r["message"])
    b.cmd("reset")
    b.until(b.still, 15)


def stop(b):
    broken(b, "stop", lambda: b.cmd("motion_stop"))


def estop(b):
    broken(b, "E-stop", lambda: b.cmd("estop"))


def tool_of_a_holding(b):
    """begun with the second tool of the second holding"""
    load(b)
    fresh(b)
    go(b, "its second tool")
    b.cmd("reset")
    b.until(b.still, 15)
    st = b.state()
    last = max(q["line"] for q in st["lengths"]["stops"])
    r = b.setup(action="tool_from", line=last)
    ok("its second tool: it can be begun with", r["ok"], r["message"])
    b.park()
    w = A.Way()
    r = b.start(**{"from": last})
    ok("its second tool: it runs to its end", r["ok"] and b.through(), r["message"])
    way = w.done()
    ok("its second tool: at G55, and nothing before it", was_there(way, cut_at(G55, 2, 0.8, -0.2)) and not was_there(way, cut_at(G55, 1, 0.6, -0.15)))


def air(b):
    """the whole program in the air, over the turn"""
    load(b)
    fresh(b)
    p = b.plan()
    ok("in the air: how high", not p["why"], p)
    h = p["h"]
    w = A.Way()
    r = b.start(h)
    ok("in the air: it starts", r["ok"], r["message"])
    st = to(b, at_turn, 90)
    ok("in the air: it waits at the turn, still higher", bool(st) and abs(st["air"]["shift"] - h) < 1e-4, b.state()["air"])
    b.cmd("cycle_start", {"resume": True})
    b.until(lambda: not at_turn(b.state()), 10)
    ok("in the air: to its end", b.through())
    way = w.done()
    up = (0, 0, h)
    ok("in the air: both holdings, higher by that", was_there(way, [a + s for a, s in zip(cut_at(G54, 1, 0.5, -0.25), up)]) and second(way, G55, up), h)
    ok("in the air: nothing at its real height", min(q[2] for q in way) > cut_at(G54, 1, 0, -0.25)[2] + h - 0.35)
    ok("in the air: the real heights are back", b.back(), b.state()["air"])
    ok("in the air: the offsets are the real ones", near(zero55(b), G55), zero55(b))


def side(x, y, z, axis, sign, to):
    return {"x": x, "y": y, "z": z, "axis": axis, "sign": sign, "to": to, "gap": 0.3, "allow": 0.3}


def probe(b, name="turned.ngc", kind="TURN1"):
    """in one go: to the turn, the run is ended there, the probe finds the piece, its zero is taken, the cutter comes in in its place, and the rest is cut there"""
    load(b, name, kind)
    fresh(b)
    ask = lambda act, do, **q: b.setup(action=act, do=do, **q)  # noqa: E731
    b.setup(action="tool_holders", on=True)
    ok("probe: T99 is the probe", ask("probe", "settings", tool=99, tip=0.25)["ok"])
    # Z zero of the first holding is set with it, so all lengths count from there
    ask("probe", "in")
    b.until(lambda: b.state()["probe"]["in"], 5)
    b.mdi("G20 G90 G43 H99", "G53 G0 Z{}".format(G54[2]))
    r = b.setup(action="tool_zero", tool=99)
    ok("probe: the first zero is set with it", r["ok"] and abs(b.g5x() - G54[2]) < 1e-4, (r["message"], b.g5x()))
    for t in LENGTH:
        b.setup(action="tool_trust", tool=t)
    b.park()
    w = A.Way()
    go(b, f"{name}, with the probe")
    r = b.setup(action="turn_stop")
    ok("probe: the run is ended at the turn", r["ok"], r["message"])
    b.until(b.still, 10)
    w.done()
    line = b.state()["lengths"]["from"]["line"]
    r = b.setup(action="turn_zero", holding=1, how="stop")          # (it looks from where the stop has it, whatever was found before)
    ok("probe: the zero is where the stop has it, to begin with", r["ok"] and near(zero55(b), G55), (r["message"], zero55(b)))
    ok("probe: it goes into the spindle", ask("probe", "in")["ok"] and bool(b.until(lambda: b.state()["probe"]["in"], 5)))
    if not b.state()["probe"]["tested"]:
        ask("probe", "finger")
        b.until(lambda: b.state()["probe"]["tested"], 5)
    if not b.state()["inspect"]["stem"]:
        ask("inspect", "stem", stem=1.2)
    long99 = {t.id: t.zoffset for t in b.poll().tool_table}.get(99, 0.0) / K
    high = 0.0042                                         # the piece lies so much too high
    b.mdi("G53 G0 Z1", f"G53 G0 X{G55[0] + 0.5} Y{G55[1] + 0.5}", f"G53 G0 Z{G55[2] + high + long99 + 0.3}")
    order = {"what": "piece", "first": {"x": 0.5, "y": 0.5, "z": 0.0, "near": 0.3}, "high": 0.2, "version": b.state()["prog_version"],
             "items": [{"id": "x", "kind": "side", "name": "the left", "touches": [side(-0.475, 0.5, -0.4, "X", 1, 0.0)]}, {"id": "y", "kind": "side", "name": "the back", "touches": [side(0.5, 1.475, -0.4, "Y", -1, 1.0)]}]}
    r = ask("inspect", "pretend", **order)
    ok("probe: a pretend piece lies there", r["ok"], r["message"])
    n = (b.state()["inspect"]["done"] or {}).get("n", 0)
    r = ask("inspect", "start", **order)
    ok("probe: it begins", r["ok"], r["message"])
    done = b.until(lambda: (lambda q: q["done"] if not q["busy"] and q["done"] and q["done"]["n"] > n else None)(b.state()["inspect"]), 150, 0.05)
    rows = {q["id"]: q["got"] for q in b.state()["inspect"]["rows"] if "got" in q}
    ok("probe: the piece is found, its height too", bool(done) and done["ok"] and abs(rows["top"] - high) < 0.0006, (done, rows))
    off = (rows["x"], rows["y"] - 1.0, rows["top"])
    r = ask("inspect", "take", axes=dict(zip("XYZ", off)))
    ok("probe: its offset is moved by that", r["ok"] and near(zero55(b), [a + s for a, s in zip(G55, off)], 2e-5), (r["message"], zero55(b)))
    r = b.setup(action="turn_zero", holding=1, how="found")
    ok("probe: it is said how far that is from against the stop", r["ok"] and f"{round(high, 3):g} in in Z" in r["message"], r["message"])
    st = b.state()
    ok("probe: the lengths of the cutters are still known, and the probe is in", set(LENGTH) <= set(st["lengths"]["known"]) and st["tool"] == 99, (st["lengths"]["known"], st["tool"]))
    b.mdi("G53 G0 Z1")
    w = A.Way()
    r = b.start(**{"from": line})
    ok("probe: the rest starts with the probe still in", r["ok"], r["message"])
    st = b.until(lambda: (lambda q: q if q["tool_change"] else None)(b.state()), 20)
    ok("probe: first of all the cutter is asked for, the spindle still", bool(st) and st["tool_change_number"] == 1 and not b.poll().spindle[0]["enabled"], st and st["tool_change_number"])
    ok("probe: nothing went down until then", min(q[2] for q in w.done()) > 0.99)
    w = A.Way()
    ok("probe: and it runs to its end", b.through())
    ok("probe: the second holding is cut where the probe found it, with the cutter's own length", second(w.done(), G55, off), off)
    b.setup(action="tool_holders", on=False)


def node_page(b, script, name):
    """the console's whole page in node"""
    node = next((n for n in (os.environ.get("NODE", ""), shutil.which("node") or "", str(Path(pwd.getpwuid(os.getuid()).pw_dir) / "opt/node/bin/node")) if n and Path(n).is_file()), "")
    if not node:
        print(f"    > {script}: left out, there is no node here", flush=True)
        return
    r = subprocess.run([node, str(HERE / script), str(folders.REPO), str(b.port)], capture_output=True, text=True, timeout=300, env={**os.environ, "PAGE_COOKIE": b.cookie})
    print("    > " + r.stdout[-6000:].strip().replace("\n", "\n    > "), flush=True)
    ok(name, r.returncode == 0, r.stderr[-1500:])
    b.on()


def page(b):
    """an operator who presses the page's buttons at the turn"""
    load(b)
    fresh(b)
    node_page(b, "turn_page.mjs", "page: on at the turn, and the next time its zero by hand")


def probe_page(b):
    """the whole page in node: an operator begins with the second holding of a part cut from two sides, and lets the probe find it"""
    node_page(b, "turn_probe_page.mjs", "probe_page: found from its buttons, and cut there")


def begin(b):
    b.on()
    b.mdi("G20 G90", "G10 L1 P1 Z0.4", "G10 L1 P2 Z0.9", "G10 L2 P1 X{} Y{} Z{}".format(*G54), "G54")


A.TESTS = [begin, whole, conversational, ended, found_again, ended_dp, against, probe, stop, estop, tool_of_a_holding, air, page, probe_page]
A.begin = begin
if __name__ == "__main__":
    A.main()
