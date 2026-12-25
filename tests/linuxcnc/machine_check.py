#!/usr/bin/env python3
"""machine_check.py - the operator of "Check the machine", on a simulated mill with known faults: asks the console's service as its page
does, holds the button (its word ten times a second), reads the dial off where the tool really is (machine_faults.comp), and holds what
the service then says against the faults. run-machine-check.sh starts it in the place of a screen; the second time the values that were
proposed are in the INI. PROBE_CHECK_TESTS: names of the tests to run (default: all)."""
import contextlib
import json
import math
import os
import random
import pwd
import re
import shutil
import subprocess
import sys
import threading
import time
import traceback
from pathlib import Path

import hal
import linuxcnc


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from probe_check import FAILS, HERE, K, LOG, PROGRAM, WEB, Bench, ok

ROUND = int(os.environ.get("MACHINE_CHECK_ROUND", "1"))
CHANGE = Path(os.environ["MACHINE_CHECK_CHANGE"])
MM = K != 1.0
LOST = {"X": 0.004, "Y": 0.0025, "Z": 0.0015}
REAL = {"X": 3988.0359, "Y": 4008.0160}
LEAN = 0.002 / 12
RND = random.Random(5)
proposed = []


me = hal.component("machine-operator")          # (HAL answers only to a component)
me.ready()


def pin(name):
    return float(hal.get_value(f"machine-faults.0.{name}"))


def put(**pins):
    for k, v in pins.items():
        hal.set_p(f"machine-faults.0.{k.replace('_', '-')}", str(v * K) if isinstance(v, float) else str(int(v)))


def true():
    """where the tool really is, inches"""
    return {a: pin(f"true-{a.lower()}") / K for a in "XYZ"}


def off_now(axis):
    """what the axis still goes too far, with the SCALE that is in the file now"""
    return pin(f"per-{axis.lower()}") / REAL[axis] - 1 if axis in REAL else 0.0


class Operator:
    def __init__(self, b):
        self.b = b

    def ask(self, do, **q):
        return self.b.ask("/api/check", {"do": do, "mm": MM, **q})

    def look(self):
        return self.b.ask("/api/check")

    def at(self, x, y, z):
        """jogged there"""
        up = max(self.b.poll().actual_position[2] / K, z)
        self.b.mdi("G20 G90", f"G53 G0 Z{up:.5f}", f"G53 G0 X{x:.5f} Y{y:.5f}", f"G53 G0 Z{z:.5f}")

    @contextlib.contextmanager
    def holding(self):
        """the button's word ten times a second, whatever else is asked meanwhile"""
        up = threading.Event()

        def beat():
            while not up.is_set():
                self.ask("hold")
                up.wait(0.08)
        t = threading.Thread(target=beat, daemon=True)
        t.start()
        try:
            yield
        finally:
            up.set()
            t.join()

    def press(self, seconds=200, let=None):
        """hold the button until the step is done, or for `let` seconds; how long it took to stand still after that"""
        i = self.look()["run"]["i"]
        r = self.ask("go")
        if not r["ok"]:
            raise RuntimeError(r["message"])
        end = time.time() + (let or seconds)
        with self.holding():
            while time.time() < end and self.b.state()["check"]["busy"]:
                time.sleep(0.03)
        t = time.time()
        self.ask("let")
        self.b.until(self.b.still, 5, 0.002)
        t = time.time() - t
        self.b.until(lambda: not self.b.state()["check"]["busy"], 5)
        run = self.look()["run"]
        if let is None and run and run["i"] == i and not run["moved"]:
            raise RuntimeError(run["bad"])
        return t

    def check(self, kind, dial, before=None, **opts):
        """the whole check. dial(step): what the operator reads; before(step): what he does before he presses anything"""
        r = self.ask("begin", kind=kind, opts=opts)
        if not r["ok"]:
            raise RuntimeError(r["message"])
        zero, n = 0.0, 0
        while (run := self.look()["run"]):
            n += 1
            if run["i"] >= 0 and before and not run["moved"]:
                before(run)
            if run["zero"]:
                r = self.ask("zero")
                zero = dial(run)
            elif run["hold"] and not run["moved"]:
                self.press()
                continue
            elif run["then"]:
                zero = dial(run)
                r = self.ask("type", values={})
            else:
                r = self.ask("type", values={f["key"]: round(dial(run) - zero + RND.gauss(0, 0.0001), 4) for f in run["ask"]})
            if not r["ok"]:
                raise RuntimeError(r["message"])
        last = self.look()["last"]
        if ROUND == 1:
            for c in last["change"]:
                if not any((c["section"], c["what"]) == (p["section"], p["what"]) for p in proposed):
                    proposed.append(c)
        return last


def near(name, got, want, off):
    ok(name, abs(got - want) <= off, f"{got:.5f}, really {want:.5f}, may be {off:.5f} off")


# ---------------------------------------------------------------------- the tests, in this order
def not_ready(b, o):
    r = o.ask("begin", kind="lost", opts={"axis": "X"})
    ok("a check can be begun", r["ok"], r["message"])
    r = o.ask("zero")
    ok("E-stop on: refused", not r["ok"], r["message"])
    b.cmd("power")
    b.until(lambda: b.poll().task_state == linuxcnc.STATE_ON, 5)
    r = o.ask("zero")
    ok("not homed: refused", not r["ok"] and "homed" in r["message"], r["message"])
    b.on()
    time.sleep(0.2)
    o.ask("end")


def lost(b, o):
    for axis, push in (("X", "+"), ("Y", "-"), ("Z", "-")):
        o.at(2, 1, 1)
        p = 1 if push == "+" else -1
        r = o.check("lost", lambda _r: p * true()[axis], axis=axis, push=push)
        want = LOST[axis] if ROUND == 1 else 0.0
        near(f"lost motion of {axis}", r["value"], want, 0.0004)
        ok(f"lost motion of {axis}: {'a value is proposed' if ROUND == 1 else 'nothing is left to do'}", bool(r["change"]) == (ROUND == 1) and (ROUND == 1 or r["good"] == "good"), r["text"])


def again(b, o):
    o.at(2, 1, 1)
    r = o.check("again", lambda _r: true()["X"], axis="X", times=5)
    ok("the same place again", r["good"] == "good", r["text"])


def scale(b, o):
    for axis, push in (("X", "+"), ("Y", "-")):
        o.at(3, 1, 1)
        p = 1 if push == "+" else -1
        r = o.check("scale", lambda run: p * true()[axis] + (3.0 if "Lay" in run["say"] else 0), axis=axis, push=push, length=3.0)
        near(f"scale of {axis}", r["value"], off_now(axis), 0.0002)
        if ROUND == 1:
            c = r["change"][0]
            near(f"scale of {axis}: SCALE", float(c["new"]) / REAL[axis], 1.0, 0.0002)
        else:
            ok(f"scale of {axis}: right now", abs(off_now(axis)) < 0.0002 and not r["change"], r["text"])


def square(b, o):
    """an indicator along the edges of a square that is out itself, and lies askew"""
    own, home = 0.0005, {}

    def before(run):
        if run["zero"]:
            o.at(1, 1, 1)
            home.update(true(), n=home.get("n", 0) + 1)

    def dial(_run):
        t, turned = true(), home["n"] > 2
        askew = 0.004 if turned else -0.003
        side = own * (1 if turned else -1) - askew
        dx, dy = t["X"] - home["X"], t["Y"] - home["Y"]
        return dy - askew * dx if home["n"] % 2 else (dx - side * dy) * (-1 if turned else 1)
    r = o.check("square", dial, before, along=5.0, deep=5.0)
    near("X and Y square", r["value"], LEAN, 0.00004)
    near("X and Y square: the square's own error", r["own"], own, 0.00004)


def with_probe(b, o):
    b.probe(do="settings", tool=99, tip=0.25)
    ok("the probe is in", b.probe(do="in")["ok"])
    o.at(1, 1, 1)
    o.ask("begin", kind="lost", opts={"how": "probe", "axis": "X"})
    r = o.ask("go")
    ok("the probe: a finger first", not r["ok"] and "finger" in r["message"], r["message"])
    put(finger=True)
    time.sleep(0.2)
    put(finger=False)
    b.until(lambda: b.state()["probe"]["tested"], 3)
    t = true()
    put(left=t["X"] + 0.4, right=t["X"] + 6.0, front=t["Y"] - 3.0, askew=0.0, side=0.0, there=True)
    r = o.check("lost", None, how="probe", axis="X", push="+")
    want = LOST["X"] if ROUND == 1 else 0.0
    near("lost motion of X with the probe", r["value"], want, 0.0004)
    o.at(1, 1, 1)
    r = o.check("again", None, how="probe", axis="X", push="+", times=5)
    ok("the same place again with the probe", r["good"] == "good", r["text"])
    stop = t["X"] + 0.4
    o.at(1, 1, 1)
    r = o.check("scale", None, lambda run: put(left=stop - (2.0 if "Lay" in run["say"] else 0.0)), how="probe", axis="X", push="+", length=2.0)
    near("scale of X with the probe", r["value"], off_now("X"), 0.0002)
    # the block is still there when it should be gone: it stops there
    o.at(1, 1, 1)
    put(left=stop)
    o.ask("begin", kind="scale", opts={"how": "probe", "axis": "X", "push": "+", "length": 2.0})
    o.press()
    put(left=stop - 2.0)
    o.press()
    try:
        o.press()
        ok("the block left in: it stops", False)
    except RuntimeError as e:
        ok("the block left in: it stops", "Is the block out" in str(e) and b.still(), e)
    o.ask("end")
    # square: the block lies askew and is out itself
    own, n = 0.0005, []

    def before(run):
        turned, side_ = len(n) >= 2, len(n) % 2
        n.append(1)
        put(there=False)
        o.at(1, 1, 1)
        s = true()
        put(left=s["X"] + 0.3 if not turned and side_ else s["X"] - 9.0, right=s["X"] - 0.3 if turned and side_ else s["X"] + 9.0, front=s["Y"] - 5.0 if side_ else s["Y"] + 0.3)
        askew = 0.004 if turned else -0.003
        hal.set_p("machine-faults.0.askew", str(0.0 if side_ else askew))
        hal.set_p("machine-faults.0.side", str(own * (1 if turned else -1) - askew if side_ else 0.0))
        put(there=True)
    r = o.check("square", None, before, how="probe", along=4.0, deep=4.0)
    near("X and Y square with the probe", r["value"], LEAN, 0.00004)
    put(there=False)
    b.mdi("M61 Q1")


def button(b, o):
    """letting go, a page that falls silent, every stop: it stands still at once, and nothing goes on by itself"""
    o.at(0, 1, 1)
    o.ask("begin", kind="scale", opts={"axis": "X", "push": "-", "length": 10.0})
    o.ask("zero")
    o.press()
    o.ask("type", values={})
    for how in ("let", "silence", "motion_stop", "reset", "estop"):
        r = o.ask("go")
        with o.holding():
            time.sleep(0.8)
            moving = not b.still()
            others = [b.ask(p, q) for p, q in (("/api/jog", {"action": "step", "axis": 1, "dir": 1, "inc": 0.1}), ("/api/mdi", {"action": "run", "cmd": "G0 Y0"}), ("/api/setup", {"action": "zero_axis", "axis": "X"}), ("/api/check", {"do": "zero"}))]
        t, from_ = time.time(), b.poll().actual_position[0] / K
        if how == "let":
            o.ask("let")
        elif how != "silence":
            b.cmd(how)
        b.until(b.still, 3, 0.002)
        took = time.time() - t
        where = b.poll().actual_position[:3]
        ran = abs(where[0] / K - from_)
        o.ask("hold")
        time.sleep(0.5)
        run = o.look()["run"]
        ok(f"{how}: it stands still and stays there", bool(r["ok"] and moving and ran < (0.3 if how == "silence" else 0.12) and b.poll().actual_position[:3] == where and not run["moved"] and run["bad"]), f"{ran:.3f} in further, {took:.2f} s, {run['bad']}")
        ok(f"{how}: nothing else was taken meanwhile", not any(q["ok"] for q in others), [q["message"] for q in others if q["ok"]])
        b.on()
        time.sleep(0.1)
    x = b.poll().actual_position[0] / K
    o.press()
    ok("held again, the step is done from its beginning", abs(b.poll().actual_position[0] / K - 10.3) < 0.001 and o.look()["run"]["i"] == 3, (x, o.look()["run"]["i"]))
    o.ask("end")
    o.at(0, 1, 1)
    r = o.ask("begin", kind="scale", opts={"axis": "X", "push": "-", "length": 20.0})
    o.ask("zero")
    o.press()
    o.ask("type", values={})
    r = o.ask("go")
    ok("past the end of the travel: refused before it moves", not r["ok"] and "travel" in r["message"], r["message"])
    o.ask("end")


def spindle(b, o):
    r = o.ask("begin", kind="spindle", opts={"s1": 300, "s2": 600, "s3": 900, "clear": True})
    ok("spindle: begun", r["ok"], r["message"])
    for rpm in (300, 600, 900):
        o.ask("go")
        with o.holding():
            time.sleep(2.5)
            seen = b.state()["check"]["fed"] or 0
            turning = b.poll().spindle[0]["direction"]
        if rpm == 900:
            time.sleep(0.8)               # the page has fallen silent
        else:
            o.ask("let")
        b.until(lambda: not b.poll().spindle[0]["direction"], 2)
        ok(f"spindle: {rpm} rpm while it is held, then it stops", turning == 1 and not b.poll().spindle[0]["direction"] and not b.poll().spindle[0]["enabled"], (turning, seen))
        near(f"spindle: LinuxCNC reads {rpm}", seen, rpm, rpm * 0.05)
        b.until(lambda: not b.state()["check"]["busy"], 3)
        r = o.ask("type", values={"rpm": rpm * 1.02})
    ok("spindle: as fast as it is told", o.look()["last"]["good"] == "good", o.look()["last"]["text"])


def ring(b, o):
    """the ring's own program, its two last cuts, on the faulty mill: what is left standing is measured across and typed in"""
    b.ask("/api/tools", {"action": "add", "tool": 90, "pocket": 90, "diameter": 0.5 * K, "z_offset": 0, "comment": "1/2 flat end mill"})
    tool = next(t for t in b.ask("/api/tools")["tools"] if t["tool"] == 90)
    r = o.ask("ring", opts={"tool": tool["tool"]})
    ok("ring: the program is made and loaded", r["ok"], r["message"])
    prog = b.ask("/api/program")
    ok("ring: LinuxCNC takes it", "CHECK_RING" in prog["title"] and not prog["result"].get("errors"), prog["title"])
    code = [re.sub(r"\(.*?\)", "", q) for q in prog["gcode"].splitlines()]
    first = next(i for i, q in enumerate(code) if q.startswith("G3 ")) - 6
    last = max(i for i, q in enumerate(code) if q.startswith("G2 ")) + 3
    unit = "G21" if any("G21" in q for q in code[:8]) else "G20"
    fast = 40 * (25.4 if unit == "G21" else 1)
    b.mdi("G53 G0 Z3", "G20 G10 L2 P1 X1 Y1 Z1", "G49", f"{unit} G90 G17 G94 G54", "G53 G0 Z3")
    seen, r_ = {}, tool["diameter"] / K / 2
    for line in code[first:last]:
        b.c.mdi(re.sub(r"F[\d.]+", f"F{fast:g}", line))
        serial = b.c.serial
        while True:
            s = b.poll()
            t = true()
            if line.startswith(("G2", "G3")):
                seen.setdefault(line[:2], []).append((t["X"], t["Y"]))
            if s.echo_serial_number >= serial and s.state != linuxcnc.RCS_EXEC and s.inpos and s.interp_state == linuxcnc.INTERP_IDLE and s.queue == 0:
                break
            time.sleep(0.002)
    b.mdi("G53 G0 Z3", "G20")

    def across(path, deg):
        """a flat jaw on each side of what is left"""
        c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        v = [x * c + y * s for x, y in path]
        return max(v) - min(v) - 2 * r_
    got = {"upper": [across(seen["G2"], d) for d in (22.5, 67.5, 112.5, 157.5)], "lower": [across(seen["G3"], d) for d in (22.5, 67.5, 112.5, 157.5)]}
    print(f"    > ring: {len(seen['G2'])} and {len(seen['G3'])} places seen", flush=True)
    o.ask("begin", kind="ring", opts={"dia": 2.5, "cutter": 2 * r_})
    for band in ("upper", "lower"):
        r = o.ask("type", values={f"d{i}": round(v, 4) for i, v in enumerate(got[band])})
        if not r["ok"]:
            raise RuntimeError(r["message"])
    r = o.look()["last"]
    print(f"    > {r['text']} {' '.join(r['do'])}", flush=True)
    near("ring: what X loses", r["bx"], LOST["X"] if ROUND == 1 else 0, 0.0006)
    near("ring: what Y loses", r["by"], LOST["Y"] if ROUND == 1 else 0, 0.0006)
    near("ring: X against Y", r["stretch"], off_now("X") - off_now("Y"), 0.0004)
    near("ring: Y leans", r["lean"], LEAN, 0.0003)


def page(b, o):
    """the whole page in node, and an operator who presses its buttons (machine_page.mjs)"""
    node = next((n for n in (os.environ.get("NODE", ""), shutil.which("node") or "", str(Path(pwd.getpwuid(os.getuid()).pw_dir) / "opt/node/bin/node")) if n and Path(n).is_file()), "")
    if not node:
        print("    > page: left out, there is no node here", flush=True)
        return
    b.load(PROGRAM)
    b.ask("/api/workpiece", {"min": [0, 0, -1], "max": [3, 2, 0], "units": "inch"})
    o.at(2, 1, 1)
    n = len(o.look()["results"])
    r = subprocess.run([node, str(folders.REPO / "tests/linuxcnc/machine_page.mjs"), str(folders.REPO), str(b.port)], capture_output=True, text=True, timeout=300, env={**os.environ, "PAGE_COOKIE": b.cookie})
    print(r.stdout[-5000:], flush=True)
    ok("page: from the button under Machine to the result", r.returncode == 0, r.stderr[-1500:])
    got = o.look()["results"]
    ok("page: the result is kept", len(got) == n + 1 and got[0]["kind"] == "lost" and got[0]["axis"] == "Y", got[0]["text"])


TESTS = [not_ready, lost, again, scale, square, with_probe, button, spindle, ring, page]


def main():
    ini = sys.argv[sys.argv.index("-ini") + 1]
    want = os.environ.get("PROBE_CHECK_TESTS", "").split()
    b = Bench(ini)
    o = Operator(b)
    before = Path(ini).read_bytes()
    try:
        for t in TESTS:
            if t is not not_ready and (want and t.__name__ not in want or ROUND == 2 and t in (button, spindle, again, page)):
                continue
            t0 = time.time()
            try:
                if t is not not_ready:
                    b.on()
                t(b, o)
            except Exception:
                traceback.print_exc()
                ok(t.__name__, False, "it broke off")
                o.ask("let")
                o.ask("end")
                put(there=False)
            print(f"    > {t.__name__}: {time.time() - t0:.0f} s", flush=True)
        said = LOG.read_text()
        ok("the service had no error of its own", "Traceback" not in said and "error" not in said.lower(), said[-1500:] if "rror" in said else "")
        ok("the console wrote nothing into the INI", Path(ini).read_bytes() == before)
        ok("the results are kept with their dates", len(o.look()["results"]) >= 1 and all(r["when"] for r in o.look()["results"]), len(o.look()["results"]))
        if ROUND == 1:
            CHANGE.write_text(json.dumps(proposed))
    finally:
        b.srv.terminate()
        b.srv.wait(5)
    print(f"machine check: {len(FAILS)} failed{', ' + '; '.join(FAILS) if FAILS else ''}", flush=True)
    Path(os.environ["PROBE_CHECK_RESULT"]).write_text("PASS" if not FAILS else f"FAIL {len(FAILS)}")


if __name__ == "__main__":
    main()
