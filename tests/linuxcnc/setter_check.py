#!/usr/bin/env python3
"""setter_check.py - asks the console's service for tool lengths on a tool setter, as its page does, and compares what LinuxCNC then has with
how long the pretend tools of probe_part.comp really are. run-probe-check.sh setter starts it in the place of a screen; the bench is that of
probe_check.py.

The console is never told a true length: a tool hangs `tool-long` below the nose, the setter's top is at H and the block's at S, and a length is
right when the point is at S where the control shows Z 0."""
import os
import random
import subprocess
import sys
import time
from pathlib import Path

import linuxcnc


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import probe_check as pc
from probe_check import K, hal, length, near, ok, own_probe, pin

import pretend_block  # noqa: E402

X, Y, H, S = 6.0, -4.0, -5.25, -6.1       # the setter's middle and top, the block's top
D = 0.75                                  # how wide the setter's top is
# T1.. end mills, T23 a drill, T30 a ball end mill, T15 and T118 wider than the setter, T26 a tap
TOOLS = {1: 2.0, 2: 3.1234, 3: 1.4321, 5: 2.75, 23: 3.9876, 30: 2.2222, 26: 2.6161, 15: 1.8018, 118: 2.0202}
WIDE = {15: 1.0, 118: 1.25}
PROGRAM = "G20 G17 G40 G80 G90 G94\nG54\nT1 M6 G43 H1\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F20\nG0 Z0.1\n" + "".join(
    f"T{t} M6 G43 H{t}\nS3000 M3\nG0 X2 Y1\nG0 Z0.1\nG1 Z-0.2 F20\nG4 P0.5\nG0 Z0.1\n" + "\n" * 6 for t in TOOLS if t != 1) + "M30\n"


class Bench(pc.Bench):
    def setter(self, **q):
        return self.ask("/api/setup", {"action": "setter", **q})

    def now(self):
        return self.state()["setter"]

    def put(self, tool, real=None):
        """this tool is in the spindle, in truth"""
        hal(tool_long=float(real or TOOLS[tool]), tool_rim=WIDE.get(tool, 0.0) / 2, tool_hollow=0.03)

    def finger(self):
        hal(finger=True)
        time.sleep(0.15)
        hal(finger=False)
        return self.until(lambda: self.now()["tested"], 3)

    def ready(self):
        """nothing is in the way of a measurement; a new test begins with the probe's number out of the spindle"""
        if not self.now()["tested"]:
            self.finger()

    def start(self, tool, what="length", way=None, **q):
        before = (self.now()["done"] or {}).get("n", 0)
        way = way or self.now()["tools"].get(str(tool), {}).get("next") or self.after_in(tool)
        return self.setter(do="start", tool=tool, what=what, way=way, version=self.state()["prog_version"], **q), before, way

    def after_in(self, tool):
        raise RuntimeError(f"T{tool} is not in the program")

    def ended(self, before, seconds=120):
        def done():
            s = self.now()
            return s["done"] if not s["busy"] and s["done"] and s["done"]["n"] > before else None
        return self.until(done, seconds, 0.03) or {"ok": False, "text": "never ended"}

    def go(self, tool, what="length", **q):
        r, before, _ = self.start(tool, what, **q)
        return self.ended(before) if r["ok"] else {"ok": False, "text": r["message"], "refused": True}

    def measure(self, tool, what="length"):
        """as the page leads through it: up, across, jogged near by hand, down"""
        for _ in range(4):
            way = self.now()["tools"][str(tool)]["next"]
            if way == "down":
                x, y = (v / K for v in self.poll().actual_position[:2])
                self.near(tool, x, y)
            done = self.go(tool, what, way=way, tooth=True)
            if not done["ok"] or way in ("down", "all"):
                return {**done, "how": way}
        return {"ok": False, "text": "it went nowhere"}

    def near(self, tool, x, y):
        long = float(subprocess.run(["halcmd", "-s", "getp", "probe-part.0.tool-long"], capture_output=True, text=True).stdout) / K
        self.at(x, y, H + long + 0.3)

    def zero(self, tool=1, surface=S):
        """by hand: the tool touches the block's top"""
        self.put(tool)
        self.at(0, 0, surface + TOOLS[tool])
        r = self.ask("/api/setup", {"action": "tool_zero", "tool": tool})
        if not r["ok"]:
            raise RuntimeError(r["message"])
        time.sleep(0.1)

    def place(self):
        self.at(X + 0.01, Y - 0.01, H + TOOLS[1] + 0.3)
        r = self.setter(do="here")
        if not r["ok"]:
            raise RuntimeError(r["message"])
        self.ready()

    def tie(self):
        """zero with T1, the setter's place, and T1 on the setter"""
        self.ask("/api/setup", {"action": "tool_holders", "on": True})
        self.zero()
        self.place()
        r = self.measure(1, "tie")
        if not r["ok"]:
            raise RuntimeError(r["text"])

    def right(self, name, tool, real=None, surface=S):
        """the point is at the block's top where the control shows Z 0"""
        near(name, [self.offset(2) + self.poll().g92_offset[2] / K + length(self, tool) - (real or TOOLS[tool])], [surface])

    def known(self):
        return self.state()["lengths"]["known"]


# ---------------------------------------------------------------------- the tests
def not_ready(b):
    """refused before anything is ready"""
    b.load(PROGRAM, "SETTER1.ngc")
    hal(left=20.0, right=21.0, front=20.0, back=21.0, top=-14.0, table=-14.5, setter=True, setter_x=X, setter_y=Y, setter_r=D / 2, setter_top=H, tool_long=2.0)
    ok("no setter yet: nothing of it", b.now()["kind"] == "" and not b.setter(do="start", tool=1, what="length", way="all")["ok"])
    r = b.setter(do="settings", kind="fixed", d=D, side="right")
    ok("a fixed setter", r["ok"], r["message"])
    if K != 1:                       # the simulator's table is in inches: on a machine in millimetres its 1 in cutter would be 1 mm wide
        rows = {q["tool"]: q for q in b.ask("/api/tools")["tools"]}
        for tool, wide in WIDE.items():
            r = b.ask("/api/tools", {**rows[tool], "action": "update", "orig_tool": tool, "diameter": wide * K})
            ok(f"T{tool} is {wide * K:g} mm wide in the table", r["ok"], r["message"])
    r = b.setter(do="here")
    ok("E-stop on: its place is not taken", not r["ok"], r["message"])
    b.cmd("power")
    b.until(lambda: b.poll().task_state == linuxcnc.STATE_ON, 5)
    r = b.setter(do="here")
    ok("not homed: its place is not taken", not r["ok"] and "homed" in r["message"], r["message"])
    b.on()
    time.sleep(0.2)
    b.zero()
    b.at(X, Y, H + 2.3)
    ok("its place is taken", b.setter(do="here")["ok"])
    r, _, _ = b.start(1, "tie")
    ok("no finger test yet: refused", not r["ok"] and "finger" in r["message"], r["message"])
    hal(finger=True)
    time.sleep(0.2)
    r, _, _ = b.start(1, "tie")
    ok("on all the time: refused", not r["ok"] and "already" in r["message"], r["message"])
    hal(finger=False)
    ok("the finger test is seen", b.until(lambda: b.now()["tested"], 3))
    b.mdi("S500 M3")
    b.until(lambda: b.poll().spindle[0]["direction"], 3)
    r, _, _ = b.start(1, "tie")
    ok("the spindle turns: refused", not r["ok"] and "spindle" in r["message"].lower(), r["message"])
    b.mdi("M5")
    subprocess.run(["halcmd", "unlinkp", "motion.probe-input"], check=True)
    r, _, _ = b.start(1, "tie")
    ok("nothing drives the input: refused", not r["ok"] and "motion.probe-input" in r["message"], r["message"])
    subprocess.run(["halcmd", "net", "touches", "motion.probe-input"], check=True)
    r, _, _ = b.start(2, "length", "down")
    ok("not tied to the zero: refused", not r["ok"] and "tied" in r["message"], r["message"])
    ok("nothing has moved", abs(b.poll().actual_position[2] / K - H - 2.3) < 1e-4)


def all_tools(b):
    """every tool of the program, one after the other, with and without holders"""
    for holders in (True, False):
        b.ask("/api/setup", {"action": "tool_holders", "on": holders})
        b.zero()
        b.place()
        r = b.measure(1, "tie")
        ok(f"holders {holders}: T1 ties the setter", r["ok"] and b.now()["tied"], r["text"])
        for tool in TOOLS:
            if tool == 1 or (not holders and tool not in (2, 23, 118)):
                continue
            b.put(tool)
            r = b.measure(tool)
            ok(f"holders {holders}: T{tool} is measured", r["ok"], f"{r['how'] if 'how' in r else ''}: {r['text']}")
            b.right(f"holders {holders}: T{tool}", tool)
            known = b.known()
            ok(f"holders {holders}: who is known", known == ([t for t in TOOLS if list(TOOLS).index(t) <= list(TOOLS).index(tool)] if holders else [tool]), known)
        top = b.poll().axis[2]["max_position_limit"] / K
        ok(f"holders {holders}: it ends at the top", abs(b.poll().actual_position[2] / K - top) < 0.02)
    # once more from anywhere, with one press: how long it was is known
    b.ask("/api/setup", {"action": "tool_holders", "on": True})
    b.zero()
    b.measure(1, "tie")
    for tool in (2, 23):
        b.put(tool)
        b.at(-3, 5, -1)
        t = time.time()
        r = b.measure(tool)
        ok(f"T{tool} once more, with one press", r["ok"] and r["how"] == "all", f"{time.time() - t:.0f} s: {r['text']}")
        b.right(f"T{tool} once more", tool)


def next_block(b):
    """the zero of the next block, set with a tool of the set: the setter's number holds"""
    b.tie()
    b.zero(1, S + 0.8)
    ok("the next block: still tied", b.now()["tied"])
    b.put(5)
    r = b.measure(5)
    ok("the next block: T5", r["ok"], r["text"])
    b.right("the next block: T5", 5, surface=S + 0.8)
    b.mdi("G20 G10 L2 P1 Z-3")
    ok("a zero typed in: not tied any more", b.until(lambda: not b.now()["tied"], 2))
    b.zero()
    ok("a zero with T1 again: tied as before", b.now()["tied"])


def new_home(b):
    """HOME: the setter's number and its place count no more, and no length does. The marks are missed by a little: homing does not move the
    table, so the pretend setter stays where it is, and that is another place of the machine now"""
    dx, dy, dz = 0.12, -0.05, -0.08

    def home(x, y, z):
        b.at(x, y, z)
        b.cmd("home", {"confirm": True})
        b.until(lambda: all(b.poll().homed[:3]) and max(abs(v) for v in b.poll().actual_position[:3]) < 1e-6, 10)
        time.sleep(0.3)
    b.tie()
    home(-dx, -dy, -dz)
    s = b.now()
    ok("a new home: not tied, the place is to be looked at, no length is known", not s["tied"] and not s["fresh"] and b.known() == [], (s["tied"], s["fresh"], b.known()))
    b.zero()
    b.ready()
    r = b.go(3)
    ok("a new home: no other tool before the setter is tied again", not r["ok"] and "tied" in r["text"], r["text"])
    b.put(1)
    ways = []
    for _ in range(3):
        way = b.now()["tools"]["1"]["next"]
        ways.append(way)
        if way == "down":
            b.at(X + dx, Y + dy, H + dz + 2.3)
        r = b.go(1, "tie", way=way)
    ok("a new home: looked at first, then tied", ways == ["up", "over", "down"] and r["ok"], (ways, r["text"]))
    b.put(3)
    r = b.measure(3)
    b.right("a new home: T3", 3)
    where = [v / K for v in b.poll().actual_position[:2]]
    ok("a new home: its place is the one it was jogged to", abs(where[0] - X - dx) < 0.001 and abs(where[1] - Y - dy) < 0.001, where)
    home(dx, dy, dz)


def still_as_long(b):
    """the check: as long as before, shorter, broken off, longer"""
    b.tie()
    b.put(5)
    b.measure(5)
    r = b.measure(5, "check")
    ok("as long as before", r["ok"] and r["how"] == "all" and abs(r["off"]) < 0.001, r["text"])
    for off, said in ((-0.002, ""), (-0.012, "broken"), (0.015, "chip"), (-1.1, "more than")):
        b.put(5)
        if off != -0.002:
            b.measure(5)
        b.put(5, TOOLS[5] + off)
        r = b.measure(5, "check")
        ok(f"{off} in: {'no matter' if not said else 'seen, and its length counts no more'}", r["ok"] == (not said) and said in r["text"] and (5 in b.known()) == (not said), r["text"])
    b.put(5, TOOLS[5] - 1.1)
    r = b.measure(5)
    ok("broken off, measured again: brought near by hand", r["ok"] and r["how"] == "down", r["text"])
    b.right("broken off", 5, TOOLS[5] - 1.1)
    b.put(5)
    r = b.measure(5)
    ok("a new one, much longer: asked, nothing set", not r["ok"] and bool(b.now()["ask"]), r["text"])
    b.right("a new one: nothing is set yet", 5, TOOLS[5] - 1.1)
    r = b.setter(do="take")
    ok("a new one: set after a yes", r["ok"], r["message"])
    b.right("a new one", 5)


def faults(b):
    """nothing is changed, and it never goes further down than it may"""
    b.tie()
    b.put(3)
    b.measure(3)
    was, w = length(b, 3), b.offset(2)
    same = lambda: abs(length(b, 3) - was) < 1e-6 and abs(b.offset(2) - w) < 1e-6 and 3 in b.known() and b.still()  # noqa: E731
    low = [0.0]

    def watched(before, seconds=120):
        end = time.time() + seconds
        while time.time() < end and b.now()["busy"]:
            low[0] = min(low[0], b.poll().actual_position[2] / K)
        return b.ended(before)
    # the wire breaks on the way down
    b.at(0, 0, 0)
    r, before, way = b.start(3)
    b.until(lambda: b.now()["text"].startswith("Down"), 60)
    hal(dead=True)
    low[0] = 0
    done = watched(before)
    ok("the wire breaks: it ends, nothing is changed", way == "all" and not done["ok"] and same(), done["text"])
    ok("the wire breaks: 0.3 in below the setter's top is the end", H + TOOLS[3] - 0.31 < low[0] < H + TOOLS[3] - 0.28, f"{low[0] - H - TOOLS[3]:.3f} in from where it touches")
    hal(dead=False)
    ok("the wire breaks: the next time it is brought near by hand", b.now()["tools"]["3"]["next"] != "all")
    r = b.measure(3)
    ok("and is measured again", r["ok"] and r["how"] == "down", r["text"])
    # too high above
    b.put(30)
    b.at(X, Y, H + TOOLS[30] + 1.0)
    low[0] = 0
    r, before, _ = b.start(30, "length", "down")
    done = watched(before)
    ok("not brought near enough: it ends, and stands where it stood", not done["ok"] and "nearer" in done["text"] and abs(b.poll().actual_position[2] / K - H - TOOLS[30] - 1.0) < 0.001 and low[0] > H + TOOLS[30] + 0.49, done["text"])
    # somebody presses it while the tool is on its way
    b.put(3)
    b.measure(3)
    was = length(b, 3)
    b.at(0, 0, 0)
    r, before, _ = b.start(3)
    b.until(lambda: b.now()["text"].startswith("Across"), 60)
    time.sleep(0.5)
    hal(finger=True)
    done = watched(before)
    hal(finger=False)
    ok("pressed on the way across: it ends", not done["ok"] and same(), done["text"])
    b.at(0, 0, 0)
    r, before, _ = b.start(3)
    b.until(lambda: b.now()["text"].startswith("Down"), 60)
    time.sleep(1.0)
    hal(finger=True)
    time.sleep(0.05)
    hal(finger=False)
    done = watched(before)
    ok("pressed for a moment on the way down: no length comes of it", not done["ok"] and same(), done["text"])
    # the switch hangs
    b.at(0, 0, 0)
    r, before, _ = b.start(3, way=None)
    if r["ok"]:
        b.until(lambda: b.now()["text"].startswith("Down"), 60)
        b.until(lambda: b.poll().probe_val, 60, 0.001)
        hal(finger=True)
        done = watched(before)
        hal(finger=False)
        ok("the switch hangs: it ends", not done["ok"] and same(), done["text"])
    b.at(0, 0, 0)


def stops(b):
    """Stop, Reset, E-stop, power at any moment: it stands still at once, and the length is the old one or the right new one"""
    rnd = random.Random(int(os.environ.get("PROBE_CHECK_SEED", "11")))
    b.tie()
    b.put(2)
    b.measure(2)
    ends = {}
    for i, what in enumerate(["motion_stop", "reset", "estop", "power"] * (int(os.environ.get("PROBE_CHECK_STOPS", "8")) // 4)):
        if 2 not in b.known() or b.now()["tools"]["2"]["next"] != "all":
            b.measure(2)
        long, late = TOOLS[2] + rnd.uniform(-0.2, 0.2), rnd.uniform(0.2, 26)
        was = length(b, 2)
        b.put(2, long)
        b.at(0, 0, -0.5)
        b.ready()
        r, before, _ = b.start(2)
        end = time.time() + late
        while time.time() < end and b.now()["busy"]:
            time.sleep(0.01)
        t = time.time()
        b.cmd(what)
        quick = b.until(b.still, 3, 0.005)
        took, where = time.time() - t, b.poll().actual_position[:3]
        time.sleep(0.4)
        done = b.ended(before, 5)
        new = abs(b.offset(2) + length(b, 2) - long - S) < 0.001
        good = r["ok"] and quick and b.poll().actual_position[:3] == where and (new if done["ok"] else abs(length(b, 2) - was) < 1e-6)
        ends[done["text"]] = ends.get(done["text"], 0) + 1
        if not good:
            ok(f"{what} after {late:.2f} s", False, (r, done, took, length(b, 2), was))
        b.on()
        b.put(2)
    ok("a stop at any moment: the old length or the right new one", bool(ends), ends)
    b.measure(2)
    b.at(0, 0, 0)
    b.ready()
    r, before, _ = b.start(2)
    time.sleep(2)
    subprocess.run(["halcmd", "sets", "estop-ext-fault", "1"])
    done = b.ended(before, 5)
    ok("the E-stop button: nothing is changed", not done["ok"] and "Nothing was changed" in done["text"], done["text"])
    subprocess.run(["halcmd", "sets", "estop-ext-fault", "0"])
    time.sleep(0.2)
    b.on()


def busy(b):
    """while it measures nothing else moves the machine or changes what it counts from"""
    b.tie()
    b.put(2)
    b.measure(2)
    b.at(0, 0, 0)
    ver = b.state()["prog_version"]
    r, before, _ = b.start(2)
    taken, rounds = [], 0
    while b.now()["busy"] and not b.now()["text"].startswith("Back"):
        rounds += 1
        for name, path, body in (("jog", "/api/jog", {"action": "step", "axis": 0, "dir": 1, "inc": 0.1}), ("mdi", "/api/mdi", {"action": "run", "cmd": "G0 X0"}), ("cut", "/api/cmd", {"cmd": "cycle_start", "value": {"prog_version": ver, "tools": True}}),
                                 ("spindle", "/api/jog", {"action": "spindle", "dir": "CW"}), ("home", "/api/cmd", {"cmd": "home", "value": {"confirm": True}}), ("zero", "/api/setup", {"action": "tool_zero", "tool": 1}),
                                 ("probe", "/api/setup", {"action": "probe", "do": "start", "kind": "top"}), ("again", "/api/setup", {"action": "setter", "do": "start", "tool": 2, "what": "length", "way": "all"}),
                                 ("here", "/api/setup", {"action": "setter", "do": "here"}), ("settings", "/api/setup", {"action": "setter", "do": "settings", "kind": "fixed", "d": 1})):
            r = b.ask(path, body)
            if r["ok"]:
                taken.append((name, r["message"]))
    done = b.ended(before)
    ok("nothing else is taken while it measures", not taken and rounds > 3, f"{rounds} rounds; {taken}")
    ok("and it ends well", done["ok"], done["text"])
    b.right("and right", 2)


def modes(b):
    """millimetres, G91, a G92, a feed turned up"""
    b.tie()
    b.put(5)
    b.measure(5)
    b.put(5, TOOLS[5] + 0.123)
    b.at(0, 0, 0)
    b.mdi("G92 X1 Y2 Z3", "G21", "G91 F7")
    b.cmd("feed", 120)
    b.until(lambda: b.state()["units"] == "mm", 3)
    r = b.measure(5)
    ok("millimetres, G91 and G92: measured", r["ok"] and r["how"] == "all", r["text"])
    codes, feed = b.poll().gcodes, b.poll().settings[1]
    b.mdi("G92.1", "G20 G90")
    b.right("millimetres, G91 and G92", 5, TOOLS[5] + 0.123)
    ok("and they stay on, and the feed", 210 in codes and 910 in codes and abs(feed - 7) < 1e-6, (codes, feed))
    b.cmd("feed", 100)


def plate(b):
    """a loose plate on the block: Z zero and a length with it"""
    hal(setter=False)
    r = b.setter(do="settings", kind="plate", d=1.5, thick=0.4)
    ok("a plate", r["ok"] and not b.now()["placed"], r["message"])
    b.mdi("G20 G10 L2 P1 Z3")
    hal(setter=True, setter_x=1.0, setter_y=1.0, setter_r=0.75, setter_top=S + 0.4)
    b.put(1)
    b.at(1, 1, S + 0.4 + TOOLS[1] + 0.25)
    b.ask("/api/setup", {"action": "tool_forget", "tool": 1})
    b.mdi("M61 Q1")
    b.finger()
    r = b.go(1, "zero", at=0)
    ok("a plate: Z zero", r["ok"] and r["axes"] == "Z", r["text"])
    b.right("a plate: Z zero", 1)
    r = b.cmd("cycle_start", {"prog_version": b.state()["prog_version"], "tools": True})
    ok("a plate: nothing is started while it lies there", not r["ok"] and "plate" in r["message"], r["message"])
    b.setter(do="away")
    ok("a plate: T1 is known", b.known() == [1], b.known())
    r = b.go(2)
    ok("a plate: tested anew for each tool", not r["ok"] and "Touch the tool with the plate" in r["text"], r["text"])
    b.put(2)
    b.at(1, 1, S + 0.4 + TOOLS[2] + 0.25)
    b.mdi("M61 Q2")
    b.finger()
    r = b.go(2)
    ok("a plate: T2", r["ok"], r["text"])
    b.right("a plate: T2", 2)
    hal(setter_top=H, setter_x=X, setter_y=Y, setter_r=D / 2)
    r = b.setter(do="settings", kind="fixed", d=D)
    ok("a fixed one again: its place is asked for", r["ok"] and not b.now()["placed"])


def in_a_run(b):
    """the program stops at T2, T2 is measured on the setter, and the run goes on: it cuts as deep as the program says"""
    two = PROGRAM.split("T3 M6")[0] + "M30\n"
    b.load(two, "SETTER2.ngc")
    b.tie()
    b.ask("/api/setup", {"action": "tool_holders", "on": False})
    r = b.cmd("cycle_start", {"prog_version": b.state()["prog_version"], "tools": True})
    ok("a run: it starts", r["ok"], r["message"])
    for tool in (1, 2):
        b.until(lambda: b.state()["tool_change"] or b.still(), 60)
        s = b.state()
        if tool == 1 and s["tool_change"] and s["tool_change_number"] == 1:
            b.cmd("cycle_start", {"resume": True})
            b.until(lambda: not b.state()["tool_change"], 5)
    b.until(lambda: b.state()["tool_change"], 60)
    s = b.state()
    ok("a run: it waits for T2, whose length is not known", s["tool_change_number"] == 2 and s["lengths"]["stop"] > 0 and 2 not in s["lengths"]["known"], s["lengths"])
    r = b.ask("/api/setup", {"action": "tool_stop"})
    ok("a run: ended to measure T2", r["ok"], r["message"])
    b.put(2)
    r = b.measure(2)
    ok("a run: T2 on the setter", r["ok"], r["text"])
    b.right("a run: T2", 2)
    s = b.state()
    line = (s["lengths"]["from"] or {}).get("line")
    low, over = 9.0, []
    r = b.cmd("cycle_start", {"prog_version": s["prog_version"], "tools": True, "from": line})
    ok("a run: it goes on at T2", r["ok"] and line, r["message"])
    end = time.time() + 90
    while time.time() < end:
        q = b.poll()
        x, y, z = (v / K for v in q.actual_position[:3])
        low = min(low, z - TOOLS[2])
        if x - b.offset(0) > 2.1:                  # from the setter to the block
            over.append(z - TOOLS[2])
        if b.state()["tool_change"]:
            b.cmd("cycle_start", {"resume": True})
        if b.still() and z != b.poll().axis[2]["max_position_limit"] and time.time() > end - 85:
            break
        time.sleep(0.01)
    near("a run: T2 cuts 0.2 below the block's top", [low], [S - 0.2])
    ok("a run: it came across high above the block", bool(over) and min(over) > S + 0.9, min(over, default=None))
    b.load(PROGRAM, "SETTER1.ngc")


def simulator(b):
    """the simulator's own pretend setter, as its page uses it"""
    own_probe(True)
    b.ask("/api/setup", {"action": "tool_holders", "on": True})
    long = pretend_block.length
    for tool in TOOLS:                                       # (these are other tools than those of the tests before)
        b.ask("/api/setup", {"action": "tool_forget", "tool": tool})
    b.mdi("G20 G90", "G53 G0 Z0", f"G53 G0 X{X} Y{Y}", "G53 G0 Z-2", "M61 Q1")      # (low enough for the longest of them to get over it)
    b.ask("/api/setup", {"action": "tool_zero", "tool": 1})
    c = b.offset(2) + length(b, 1) - long(1)                 # the block's top
    ok("simulator: its place", b.setter(do="here")["ok"] and b.now()["pretend"])
    b.setter(do="finger")
    time.sleep(0.6)
    ok("simulator: a pretend finger", b.until(lambda: b.now()["tested"] and not b.now()["on"], 3))
    r = b.go(1, "tie", way="down")
    ok("simulator: T1 ties it", r["ok"], r["text"])
    top = pin("setter-top")
    for tool in (2, 118):
        ways = []
        for _ in range(4):
            way = b.now()["tools"][str(tool)]["next"]
            ways.append(way)
            if way == "down":
                b.mdi(f"G53 G0 Z{top + long(tool) + 0.3:.5f}")
            r = b.go(tool, way=way, tooth=True)
            if not r["ok"] or way in ("down", "all"):
                break
        ok(f"simulator: T{tool}", r["ok"], (ways, r["text"]))
        near(f"simulator: T{tool}, against its pretend length", [b.offset(2) + length(b, tool) - long(tool)], [c])
    b.setter(do="break")
    r = b.go(118, "check", way=b.now()["tools"]["118"]["next"], tooth=True)
    ok("simulator: a tool that broke", not r["ok"] and "shorter" in r["text"], r["text"])
    ok("simulator: the setter is away after it", not bool(subprocess.run(["halcmd", "-s", "getp", "pretend-probe.setter"], capture_output=True, text=True).stdout.strip() == "TRUE"))
    own_probe(False)


def numbers(b):
    """the arithmetic with other numbers: tools 2 in apart, a second vise, the wire that breaks between the quick and the slow touch, the light on
    from the start, a stop and the start right after it, and nothing at all while the heights of a run in the air are in force"""
    b.tie()
    b.zero(1, S - 0.4)                              # another block, lower
    # 2 in longer than the last one, and then one 2 in shorter
    for tool, long in ((2, 1.25), (3, 3.25), (5, 1.25)):
        b.put(tool, long)
        r = b.measure(tool)
        ok(f"T{tool}, {long} in", r["ok"], r["text"])
        b.right(f"T{tool}, {long} in long", tool, long, S - 0.4)
    # the second vise: its zero is set with a tool of the set, and the lengths are right in both
    b.mdi("G55")
    b.put(3, 3.25)
    b.at(2, 0, S + 0.35 + 3.25)
    b.mdi("M61 Q3", "G43 H3")
    b.mdi("G10 L20 P2 Z0")
    at = b.poll().g5x_offset[2] / K
    near("G55: its zero", [at + length(b, 3) - 3.25], [S + 0.35])
    r = b.go(23, way="up")
    ok("G55 is in force, the program is in G54: refused", not r["ok"] and "G55" in r["text"], r["text"])
    b.mdi("G54")
    b.put(23)
    r = b.measure(23)
    ok("back in G54: measured", r["ok"], r["text"])
    near("T23 in both vises", [at + length(b, 23) - TOOLS[23], b.offset(2) + length(b, 23) - TOOLS[23]], [S + 0.35, S - 0.4])
    # the light on from the start
    was = length(b, 23)
    hal(finger=True)
    time.sleep(0.2)
    r = b.go(23)
    hal(finger=False)
    ok("the light on from the start: refused", not r["ok"] and "already" in r["text"], r["text"])
    # the wire breaks just after the quick touch
    b.ready()
    r, before, way = b.start(23)
    if not b.until(lambda: b.poll().probe_tripped and abs(b.poll().actual_position[2] / K - H - TOOLS[23]) < 0.03, 90, 0.004):
        ok("the quick touch came", False)
    hal(dead=True)
    done = b.ended(before)
    low = b.poll().actual_position[2] / K
    hal(dead=False)
    ok("the wire breaks after the quick touch: nothing is changed", r["ok"] and not done["ok"] and length(b, 23) == was and 23 in b.known(), done["text"])
    ok("and it does not stand on the setter", low > H + TOOLS[23] - 0.001, f"{low - H - TOOLS[23]:.4f}")
    # a stop, and at once again
    r, before, way = b.start(23)
    b.until(lambda: b.now()["text"].startswith("Down"), 60)
    time.sleep(0.4)
    b.setter(do="stop")
    done = b.ended(before)
    r = b.measure(23)
    ok("stopped and at once again", not done["ok"] and "Stopped" in done["text"] and r["ok"], (done["text"], r["text"]))
    b.right("stopped and at once again", 23, surface=S - 0.4)
    # the E-stop in the middle, then on again: it is homed still, and what was known is known
    r, before, way = b.start(23)
    b.until(lambda: b.now()["text"].startswith("Down"), 60)
    b.cmd("estop")
    done = b.ended(before)
    b.on()
    ok("the E-stop: nothing is changed", not done["ok"] and 23 in b.known() and b.now()["tied"], done["text"])
    b.ready()
    r = b.measure(23)
    ok("after the E-stop: measured again", r["ok"], r["text"])
    b.right("after the E-stop", 23, surface=S - 0.4)
    # the heights of a run in the air are in force: no length is measured, and none is taken
    from_ = length(b, 23)
    b.mdi("G52 Z0.75")
    r = b.go(23)
    shifted = b.poll().g92_offset[2] / K
    ok("a shift somebody typed: the length is right all the same, or it is refused", (not r["ok"] and length(b, 23) == from_) or abs(length(b, 23) - from_) < 0.0005, (r["text"], shifted, length(b, 23) - from_))
    b.mdi("G92.1")


def in_the_air(b):
    """a run in the air is in force: refused, and after it right"""
    b.tie()
    b.put(1)
    b.mdi("M61 Q1", "G43 H1")
    was = length(b, 1)
    plan = b.ask("/api/setup", {"action": "air", "do": "plan"})
    r = b.cmd("cycle_start", {"prog_version": b.state()["prog_version"], "air": plan["plan"]["h"]})
    b.until(lambda: b.state()["air"].get("h"), 10)
    said = []
    for _ in range(12):
        s = b.state()
        if s["air"].get("h"):
            q = b.setter(do="start", tool=1, what="check", way=s["setter"]["tools"]["1"]["next"], version=s["prog_version"])
            said.append((q["ok"], q["message"]))
        time.sleep(0.3)
    ok("in the air: refused each time", said and not any(q[0] for q in said), said[:1] + said[-1:])
    b.cmd("reset")
    b.until(lambda: not b.state()["air"].get("h") and b.still(), 30)
    ok("the heights are back", abs(b.poll().g92_offset[2]) < 1e-6 and length(b, 1) == was, (plan, r))
    b.ready()
    r = b.measure(1, "check")
    ok("after the run in the air: as long as before", r["ok"], r["text"])


def page(b):
    """the whole page in node, and an operator who presses its buttons, with the simulator's own pretend setter"""
    node = pc.find_node()
    if not node:
        print("    > page: left out, there is no node here", flush=True)
        return
    b.load(PROGRAM.split("T3 M6")[0] + "M30\n", "SETTER3.ngc")
    b.ask("/api/workpiece", {"min": [0, 0, -1], "max": [3, 2, 0], "units": "inch"})
    b.ask("/api/setup", {"action": "tool_holders", "on": False})
    b.setter(do="settings", kind="plate", d=1, thick=1)          # (a loose one: the page changes it to a fixed one, which has no place yet)
    own_probe(True)
    b.mdi("G20 G10 L2 P1 X5 Y5 Z5", "G53 G0 X0 Y0 Z0", "M61 Q1")
    r = subprocess.run([node, str(folders.REPO / "tests/linuxcnc/setter_page.mjs"), str(folders.REPO), str(b.port)], capture_output=True, text=True, timeout=500, env={**os.environ, "PAGE_COOKIE": b.cookie})
    print(r.stdout[-9000:], flush=True)
    ok("page: from its buttons to the lengths, and a broken tool", r.returncode == 0, r.stderr[-1500:])
    long = pretend_block.length
    near("page: T2 against its pretend length", [length(b, 2) - length(b, 1)], [long(2) - long(1)])
    own_probe(False)


TESTS = [not_ready, all_tools, next_block, still_as_long, faults, stops, busy, modes, in_a_run, numbers, in_the_air, new_home, plate, simulator, page]

if __name__ == "__main__":
    pc.main(TESTS, Bench, "setter check")
