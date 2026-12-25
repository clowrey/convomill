#!/usr/bin/env python3
"""probe_check.py - asks the console's service for zeros with a touch probe, as its page does, and compares what LinuxCNC then has
with where the pretend block of probe_part.comp really is. run-probe-check.sh starts it in the place of a screen.

Each test puts the block and the tip somewhere, asks over HTTP, and looks at LinuxCNC itself: the work offset, the tool in, whether
it stands still. PROBE_CHECK_TESTS: names of the tests to run (default: all)."""
import json
import os
import pwd
import random
import re
import shutil
import subprocess
import sys
import time
import traceback
import urllib.request
from pathlib import Path

import linuxcnc


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from own_login import log_in, set_password

HERE = folders.REPO / "tests/linuxcnc"
WEB = folders.REPO
K = 25.4 if os.environ.get("PROBE_CHECK_METRIC") == "1" else 1.0          # machine units in an inch
LOG = Path(os.environ["PROBE_CHECK_LOG"])
FAILS = []
NEAR = 0.001            # inch
worst = 0.0

PROGRAM = "G20 G17 G40 G80 G90 G94\nG54\nT1 M6 G43 H1\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F10\nG0 Z0.1\nT2 M6 G43 H2\nS3000 M3\nG0 X2 Y1\nG1 Z-0.2 F10\nG0 Z0.1\nM30\n"
PLAIN = "G20 G17 G40 G80 G90 G94\nG54\nT1 M6\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F10\nG0 Z0.1\nM30\n"


def ok(name, cond, more=""):
    print(f"  {'ok  ' if cond else 'FAIL'} {name}{': ' + str(more) if more != '' else ''}", flush=True)
    if not cond:
        FAILS.append(name)


def hal(**pins):
    for k, v in pins.items():
        r = subprocess.run(["halcmd", "setp", f"probe-part.0.{k.replace('_', '-')}", str(v * K if isinstance(v, float) else int(v))], capture_output=True, text=True)
        if r.returncode:
            raise RuntimeError(f"halcmd {k}: {r.stderr}")


class Bench:
    def __init__(self, ini):
        self.s, self.c = linuxcnc.stat(), linuxcnc.command()
        self.port = int(os.environ.get("PROBE_CHECK_PORT") or self.free())
        self.cookie = ""
        set_password(folders.REPO / "server/server.py")
        self.srv = subprocess.Popen([sys.executable, "-B", str(folders.REPO / "server/server.py"), "--attach", "-ini", ini, "--port", str(self.port), "--host", "127.0.0.1"],
                                    stdout=LOG.open("w"), stderr=subprocess.STDOUT)
        if not self.until(lambda: self.get("/api/setup"), 40, 0.2):
            raise RuntimeError("the service did not come up: " + LOG.read_text()[-2000:])
        self.cookie = log_in(self.port)

    @staticmethod
    def free():
        import socket
        with socket.socket() as q:
            q.bind(("127.0.0.1", 0))
            return q.getsockname()[1]

    # ---- the service
    def ask(self, path, body=None):
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json", "Cookie": self.cookie})
        with urllib.request.urlopen(r, timeout=20) as f:
            return json.loads(f.read())

    def get(self, path):
        try:
            return self.ask(path)
        except OSError:
            return None

    def state(self):
        """the state as pages get it"""
        with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{self.port}/api/events", headers={"Cookie": self.cookie}), timeout=10) as f:
            while True:
                line = f.readline()
                if line.startswith(b"data: {") and b'"program_file"' in line:
                    return json.loads(line[6:])

    def probe(self, **q):
        return self.ask("/api/setup", {"action": "probe", **q})

    def cmd(self, name, value=None):
        return self.ask("/api/cmd", {"cmd": name, "value": value})

    # ---- the machine
    @staticmethod
    def until(cond, seconds=10, step=0.02):
        end = time.time() + seconds
        while time.time() < end:
            v = cond()
            if v:
                return v
            time.sleep(step)
        return None

    def poll(self):
        self.s.poll()
        return self.s

    def still(self):
        s = self.poll()
        return s.interp_state == linuxcnc.INTERP_IDLE and s.inpos and abs(s.current_vel) < 1e-6 and s.state != linuxcnc.RCS_EXEC

    def mdi(self, *codes):
        """typed in, without the service"""
        self.until(self.still, 5)
        self.c.mode(linuxcnc.MODE_MDI)
        self.c.wait_complete(2)
        for code in codes:
            self.c.mdi(code)
            self.c.wait_complete(30)
        self.until(self.still, 30)
        time.sleep(0.1)          # (the service's next look)

    def on(self):
        for _ in range(5):
            if self.poll().task_state == linuxcnc.STATE_ON:
                break
            self.cmd("power")
            self.until(lambda: self.poll().task_state == linuxcnc.STATE_ON, 1)
        if not all(self.poll().homed[:3]):
            self.cmd("home", {"confirm": True})
            self.until(lambda: all(self.poll().homed[:3]), 10)

    def at(self, x, y, z):
        """jog there (inches on the machine): up first, down last; the pretend block is taken away meanwhile"""
        hal(dead=True)
        up = max(self.poll().actual_position[2] / K, z)
        self.mdi("G20 G90", f"G53 G0 Z{up:.5f}", f"G53 G0 X{x:.5f} Y{y:.5f}", f"G53 G0 Z{z:.5f}")
        got = [v / K for v in self.poll().actual_position[:3]]
        if max(abs(a - b) for a, b in zip(got, (x, y, z))) > 1e-4:
            raise RuntimeError(f"did not get to {(x, y, z)}: {got}")
        hal(dead=False)
        time.sleep(0.05)

    def offset(self, i=None):
        o = [v / K for v in self.poll().g5x_offset[:3]]
        return o if i is None else o[i]

    def is5(self):
        """G54 is what the test put there"""
        return max(abs(v - 5) for v in self.offset()) < 1e-6

    def zero_is(self, *xyz):
        """G54 as it is before a test: somewhere else"""
        self.mdi("G20 G10 L2 P1 X%.5f Y%.5f Z%.5f" % xyz)

    def finger(self):
        hal(finger=True)
        time.sleep(0.15)
        hal(finger=False)
        return self.until(lambda: self.state()["probe"]["tested"], 3)

    def ready(self):
        """the probe is in and its light was seen"""
        if self.poll().tool_in_spindle != 99:
            r = self.probe(do="in")
            if not r["ok"]:
                raise RuntimeError(r["message"])
        time.sleep(0.1)
        if not self.state()["probe"]["tested"] and not self.finger():
            raise RuntimeError("the finger test is not seen")

    def begin(self, **q):
        before = (self.state()["probe"]["done"] or {}).get("n", 0)
        r = self.probe(do="start", down=0.2, **q)
        return r, before

    def find(self, seconds=150, **q):
        r, before = self.begin(**q)
        if not r["ok"]:
            return {"ok": False, "text": r["message"], "refused": True}

        def ended():
            p = self.state()["probe"]
            return p["done"] if not p["busy"] and p["done"] and p["done"]["n"] > before else None
        return self.until(ended, seconds, 0.05) or {"ok": False, "text": "never ended"}

    def load(self, text, name="PROBE1.ngc"):
        self.ask("/api/catalog", {"action": "add", "name": name, "text": text, "units": "inch"})
        r = self.ask("/api/catalog", {"action": "load", "name": name})
        if not r["ok"]:
            raise RuntimeError(r["message"])


def near(name, got, want):
    global worst
    off = max(abs(a - b) for a, b in zip(got, want))
    worst = max(worst, off)
    ok(name, off < NEAR, f"{', '.join(f'{v:.5f}' for v in got)}; really {', '.join(f'{v:.5f}' for v in want)}; off {off:.5f} in")


BLOCK = {"min": [0, 0, -1], "max": [3, 2, 0]}                 # the program's: zero at the front left corner, on top
MIDDLE = {"min": [-1.5, -1, -1], "max": [1.5, 1, 0.05]}       # zero in the middle, 0.05 below the top
X0, Y0, TOP = 1.2345, -0.7654, -1.0321                        # where the pretend block really is


def block(w=3.0, d=2.0, **more):
    hal(left=X0, right=X0 + w, front=Y0, back=Y0 + d, top=TOP, table=TOP - 1.0, hole_d=0.0, boss_d=0.0, dead=False, **more)


def length(b, tool):
    return {t.id: t.zoffset for t in b.poll().tool_table}.get(tool, 0.0) / K


# ---------------------------------------------------------------------- the tests, in this order
def not_ready(b):
    """refused before anything is ready"""
    b.load(PROGRAM)
    r = b.probe(do="settings", tool=3, tip=0.25)
    ok("a tool that is something else is not taken for the probe", not r["ok"], r["message"])
    ok("a cutter of the program is not taken for the probe", not b.probe(do="settings", tool=2, tip=0.25, sure=True)["ok"])
    r = b.probe(do="settings", tool=99, tip=0.25)
    ok("a free number is put in the tool table", r["ok"] and 99 in {t["tool"] for t in b.ask("/api/tools")["tools"]}, r["message"])
    r = b.probe(do="start", kind="top")
    ok("E-stop on: refused", not r["ok"], r["message"])
    b.cmd("power")
    b.until(lambda: b.poll().task_state == linuxcnc.STATE_ON, 5)
    r = b.probe(do="start", kind="top")
    ok("not homed: refused", not r["ok"] and "homed" in r["message"], r["message"])
    b.on()
    time.sleep(0.2)
    r = b.probe(do="start", kind="top")
    ok("the probe not in the spindle: refused", not r["ok"], r["message"])
    r = b.probe(do="in")
    ok("the probe is in", r["ok"] and b.until(lambda: b.poll().tool_in_spindle == 99, 3), r["message"])
    r = b.probe(do="start", kind="top")
    ok("no finger test yet: refused", not r["ok"] and "finger" in r["message"], r["message"])
    hal(finger=True)
    time.sleep(0.2)
    r = b.probe(do="start", kind="top")
    ok("the probe already on: refused", not r["ok"] and "already" in r["message"], r["message"])
    hal(finger=False)
    ok("the finger test is seen", b.until(lambda: b.state()["probe"]["tested"], 3))
    b.mdi("S500 M3")
    b.until(lambda: b.poll().spindle[0]["direction"], 3)
    r = b.probe(do="start", kind="top")
    ok("the spindle turns: refused", not r["ok"] and "spindle" in r["message"].lower(), r["message"])
    b.mdi("M5")
    b.cmd("simulate", True)
    r = b.probe(do="start", kind="top")
    ok("SIMULATE: refused", not r["ok"], r["message"])
    b.cmd("simulate", False)
    subprocess.run(["halcmd", "unlinkp", "motion.probe-input"], check=True)
    r = b.probe(do="start", kind="top")
    ok("nothing drives the probe's input: refused", not r["ok"] and "motion.probe-input" in r["message"], r["message"])
    subprocess.run(["halcmd", "net", "touches", "motion.probe-input"], check=True)
    r = b.ask("/api/jog", {"action": "spindle", "dir": "CW"})
    ok("the spindle does not start with the probe in it", not r["ok"], r["message"])
    hal(tip=0.25)


def top(b):
    block()
    b.zero_is(1, 1, 1)
    b.at(X0 + 1, Y0 + 1, TOP + 0.33)
    r = b.find(kind="top", block=BLOCK)
    ok("top: found", r["ok"], r["text"])
    near("top: Z", [b.offset(2)], [TOP - length(b, 99)])
    ok("top: X and Y as they were", max(abs(v - 1) for v in b.offset()[:2]) < 1e-6, b.offset())
    ok("top: it stands above the block again", b.poll().actual_position[2] / K > TOP + 0.15, b.poll().actual_position[2] / K)
    k = b.state()["lengths"]
    ok("top: no cutter's length is taken for known", k["known"] == [], k["known"])


def lengths(b):
    """tools in holders: a cutter measured against the probe's zero stays right when the probe sets the next zero"""
    b.ask("/api/setup", {"action": "tool_holders", "on": True})
    block()
    b.at(X0 + 1, Y0 + 1, TOP + 0.3)
    b.find(kind="top", block=BLOCK)
    # T1 is 0.6 longer than the probe: it touches the top 0.6 higher
    b.at(X0 + 1, Y0 + 1, TOP + 0.6)
    r = b.ask("/api/setup", {"action": "tool_measure", "tool": 1, "at": 0})
    ok("lengths: T1 is measured against the probe's zero", r["ok"], r["message"])
    l99, l1 = length(b, 99), length(b, 1)
    ok("lengths: T1 is 0.6 longer in the tool table", abs(l1 - l99 - 0.6) < 0.001, (l1, l99))
    b.ready()
    down = 0.25                                             # the next block is lower
    hal(top=TOP - down, table=TOP - 1.5)
    b.at(X0 + 1, Y0 + 1, TOP + 0.1)
    z = b.state()["probe"]["z"]
    ok("lengths: the page says that all but T2 are known", "T2" in z and "T1" not in z, z)
    r = b.find(kind="top", block=BLOCK)
    ok("lengths: the next zero", r["ok"], r["text"])
    near("lengths: Z of the lower block", [b.offset(2)], [TOP - down - l99])
    known = b.state()["lengths"]["known"]
    ok("lengths: T1 is still known, T2 is not", known == [1], known)
    near("lengths: T1 at Z 0 touches that top", [b.offset(2) + length(b, 1)], [TOP - down + 0.6])
    b.ask("/api/setup", {"action": "tool_holders", "on": False})
    b.ready()


def edges(b):
    block()
    for side, start, axis, want in (("left", (X0 - 0.4, Y0 + 1), 0, X0), ("right", (X0 + 3.35, Y0 + 1), 0, X0), ("front", (X0 + 1, Y0 - 0.3), 1, Y0), ("back", (X0 + 1, Y0 + 2.2), 1, Y0)):
        b.zero_is(5, 5, 5)
        b.at(*start, TOP - 0.3)
        r = b.find(kind="edge", side=side, block=BLOCK)
        ok(f"{side}: found", r["ok"], r["text"])
        near(f"{side}: {'XY'[axis]}", [b.offset(axis)], [want])
        o = b.offset()
        ok(f"{side}: the others as they were", abs(o[1 - axis] - 5) < 1e-6 and abs(o[2] - 5) < 1e-6, o)
        now = [v / K for v in b.poll().actual_position[:2]]
        ok(f"{side}: back where it began", max(abs(p - q) for p, q in zip(now, start)) < 0.001, now)


def corners(b):
    block()
    for c, at in ((["left", "front"], (0.3, 0.42)), (["right", "front"], (2.7, 0.2)), (["left", "back"], (0.15, 1.6)), (["right", "back"], (2.55, 1.85))):
        b.zero_is(5, 5, 5)
        b.at(X0 + at[0], Y0 + at[1], TOP + 0.21)
        z = c == ["left", "front"]
        r = b.find(kind="corner", corner=c, z=z, block=BLOCK)
        name = f"corner {c[1]} {c[0]}"
        ok(f"{name}: found", r["ok"], r["text"])
        near(name, b.offset()[:2], [X0, Y0])
        ok(f"{name}: Z {'is set' if z else 'as it was'}", abs(b.offset(2) - (TOP - length(b, 99) if z else 5)) < NEAR, b.offset(2))


def middles(b):
    block()
    b.zero_is(5, 5, 5)
    b.at(X0 + 1.5 + 0.12, Y0 + 1 - 0.15, TOP + 0.3)
    r = b.find(kind="middle", axes="XY", z=True, block=MIDDLE)
    ok("middle: found", r["ok"], r["text"])
    near("middle", b.offset(), [X0 + 1.5, Y0 + 1, TOP - 0.05 - length(b, 99)])
    ok("middle: the sizes are said", "3 in" in r["text"] and "2 in" in r["text"], r["text"])
    b.zero_is(5, 5, 5)
    b.at(X0 + 1.4, Y0 + 1, TOP + 0.3)
    r = b.find(kind="middle", axes="X", block=BLOCK)
    near("between left and right, zero at the corner", [b.offset(0)], [X0])
    ok("between left and right: Y as it was", abs(b.offset(1) - 5) < 1e-6, b.offset(1))
    # a block that is 0.06 wider than planned: its middle, and it is said
    block(w=3.06)
    b.at(X0 + 1.5, Y0 + 1, TOP + 0.3)
    r = b.find(kind="middle", axes="X", block=MIDDLE)
    near("a block 0.06 wider: its middle", [b.offset(0)], [X0 + 1.53])
    ok("a block 0.06 wider: said", r["ok"] and "3.06" in r["text"], r["text"])
    # another block: 0.2 narrower: asked, nothing set until then
    block(w=2.8)
    b.zero_is(5, 5, 5)
    b.at(X0 + 1.4, Y0 + 1, TOP + 0.3)
    r = b.find(kind="middle", axes="X", block=MIDDLE)
    ok("a block 0.2 narrower: asked, nothing set", bool(not r["ok"] and b.state()["probe"]["ask"] and b.is5()), r["text"])
    r = b.probe(do="take")
    ok("set after a yes", r["ok"], r["message"])
    near("set after a yes: X", [b.offset(0)], [X0 + 1.4])
    ok("a second yes sets nothing", not b.probe(do="take")["ok"])


def holes(b):
    hx, hy = X0 + 1.1, Y0 + 0.9
    block()
    hal(hole_x=hx, hole_y=hy, hole_d=1.0012)
    b.zero_is(5, 5, 5)
    b.at(hx + 0.13, hy - 0.17, TOP - 0.4)
    r = b.find(kind="hole", dia=1.0, at=[0, 0], block=BLOCK)
    ok("hole: found", r["ok"], r["text"])
    near("hole", b.offset()[:2], [hx, hy])
    ok("hole: Z as it was", abs(b.offset(2) - 5) < 1e-6)
    ok("hole: its size is said", "1.001" in r["text"], r["text"])
    # a small hole, the middle of which is not the zero
    hal(hole_d=0.32)
    b.zero_is(5, 5, 5)
    b.at(hx + 0.015, hy - 0.01, TOP - 0.4)
    r = b.find(kind="hole", dia=0.32, at=[1.0, 0.5], block=None)
    ok("small hole: found", r["ok"], r["text"])
    near("small hole, in the program at X1 Y0.5", b.offset()[:2], [hx - 1.0, hy - 0.5])
    # the hole is bigger than it should be
    hal(hole_d=1.1)
    b.zero_is(5, 5, 5)
    b.at(hx, hy, TOP - 0.4)
    r = b.find(kind="hole", dia=1.0, at=[0, 0])
    ok("a hole 0.1 too big: asked, nothing set", bool(not r["ok"] and "1.1" in r["text"] and b.is5()), r["text"])
    b.probe(do="drop")
    time.sleep(0.1)
    ok("and dropped", not b.state()["probe"]["ask"])


def bosses(b):
    bx, by = X0 + 1.6, Y0 + 1.05
    block()
    hal(boss_x=bx, boss_y=by, boss_d=0.998, boss_top=TOP + 0.5)
    b.zero_is(5, 5, 5)
    b.at(bx - 0.11, by + 0.14, TOP + 0.8)
    r = b.find(kind="boss", dia=1.0, at=[0, 0], z=True, block=None)
    ok("boss: found", r["ok"], r["text"])
    near("boss", b.offset(), [bx, by, TOP + 0.5 - length(b, 99)])
    ok("boss: its size is said", "0.998" in r["text"], r["text"])


def nothing_there(b):
    """no contact, the wrong way, something in the way: nothing is changed"""
    block()
    b.zero_is(5, 5, 5)
    b.at(X0 + 1, Y0 + 1, TOP + 1.5)
    r = b.find(kind="top", block=BLOCK)
    ok("top: too high above", not r["ok"] and b.is5(), r["text"])
    ok("top: it went back up", abs(b.poll().actual_position[2] / K - TOP - 1.5) < 0.001)
    b.at(X0 + 3.4, Y0 + 1, TOP - 0.3)
    r = b.find(kind="edge", side="left", block=BLOCK)            # it stands at the right: +X is away from the block
    ok("edge: the wrong way", not r["ok"] and b.is5(), r["text"])
    b.at(X0 - 0.4, Y0 + 1, TOP - 0.3)
    hal(dead=True)
    r = b.find(kind="edge", side="left", block=BLOCK)
    ok("a broken cable: it ends within its way", not r["ok"] and b.is5(), r["text"])
    hal(dead=False)
    b.at(X0 + 0.95, Y0 + 0.95, TOP + 0.2)
    r = b.find(kind="corner", corner=["left", "front"], block=BLOCK)
    ok("corner: too far inside, it comes down on the block", not r["ok"] and b.is5() and "came down" in r["text"], r["text"])
    ok("corner: it stepped back from there", not b.poll().probe_val)
    b.at(X0 + 0.01, Y0 + 0.3, TOP + 0.2)
    r = b.find(kind="corner", corner=["left", "front"], block=BLOCK)
    ok("corner: too near the edge", not r["ok"] and b.is5() and "near" in r["text"], r["text"])
    block(w=4.0)
    b.at(X0 + 2, Y0 + 1, TOP + 0.2)
    r = b.find(kind="middle", axes="X", block=MIDDLE)
    ok("middle: a block an inch wider", not r["ok"] and b.is5(), r["text"])
    b.at(14.6, 0, 2)
    r = b.find(kind="corner", corner=["right", "front"], block=BLOCK)
    ok("the end of the travel is seen before", not r["ok"] and "travel" in r["text"], r["text"])
    # a clamp on the way across: the boss of the pretend part
    block()
    hal(boss_x=X0 - 0.2, boss_y=Y0 + 0.3, boss_d=0.3, boss_top=TOP + 0.6)
    b.at(X0 + 0.4, Y0 + 0.3, TOP + 0.2)
    r = b.find(kind="corner", corner=["left", "front"], block=BLOCK)
    ok("a clamp on the way stops it", not r["ok"] and b.is5() and "on the way" in r["text"], r["text"])
    ok("a clamp on the way: it stepped back", not b.poll().probe_val and b.still())


def stops(b):
    """Stop, Reset, E-stop, power in the middle: it stands still at once and nothing is changed"""
    block()
    b.zero_is(5, 5, 5)
    for what in ("motion_stop", "reset", "estop", "power"):
        for late in (0.35, 2.2):
            b.at(X0 + 1.5, Y0 + 1, TOP + 0.4)
            b.ready()
            r, _ = b.begin(kind="middle", axes="XY", z=True, block=MIDDLE)
            if not r["ok"]:
                ok(f"{what} {late}: begins", False, r["message"])
                continue
            time.sleep(late)
            busy_ = b.state()["interp"] != "IDLE"
            t = time.time()
            b.cmd(what)
            quick = b.until(b.still, 3, 0.005)
            took = time.time() - t
            where = b.poll().actual_position[:3]
            time.sleep(0.5)
            p = b.state()["probe"]
            stays = b.poll().actual_position[:3] == where
            ok(f"{what} after {late} s: it stands still, nothing is changed", bool(busy_ and quick and stays and b.still() and not p["busy"] and not p["done"]["ok"] and b.is5()), f"{took:.2f} s, {p['done']['text']}")
            b.on()
    # E-stop from outside: the button
    b.at(X0 + 1.5, Y0 + 1, TOP + 0.4)
    b.ready()
    b.begin(kind="middle", axes="XY", block=MIDDLE)
    time.sleep(1.5)
    subprocess.run(["halcmd", "sets", "estop-ext-fault", "1"])
    b.until(lambda: not b.state()["probe"]["busy"], 3)
    p = b.state()["probe"]
    ok("the E-stop button: nothing is changed", not p["busy"] and not p["done"]["ok"] and b.is5(), p["done"]["text"])
    subprocess.run(["halcmd", "sets", "estop-ext-fault", "0"])
    time.sleep(0.2)
    b.on()
    b.ready()


def stop_anywhere(b):
    """a stop at any moment of a corner with Z: either all three are set and it says so, or nothing is. PROBE_CHECK_STOPS: how many"""
    rnd = random.Random(int(os.environ.get("PROBE_CHECK_SEED", "7")))
    block()
    ends = {}
    for i in range(int(os.environ.get("PROBE_CHECK_STOPS", "6"))):
        what, late = rnd.choice(("motion_stop", "reset", "estop")), rnd.uniform(0, 26)
        b.zero_is(5, 5, 5)
        b.at(X0 + 0.3, Y0 + 0.3, TOP + 0.3)
        b.on()
        b.ready()
        r, before = b.begin(kind="corner", corner=["left", "front"], z=True, block=BLOCK)
        end = time.time() + late
        while time.time() < end and b.state()["probe"]["busy"]:
            time.sleep(0.01)
        b.cmd(what)
        b.until(lambda: not b.state()["probe"]["busy"], 5)
        where = b.poll().actual_position[:3]
        time.sleep(0.5)
        p = b.state()["probe"]
        there = max(abs(v - w) for v, w in zip(b.offset(), (X0, Y0, TOP - length(b, 99)))) < NEAR
        good = r["ok"] and p["done"]["n"] == before + 1 and b.poll().actual_position[:3] == where and (there if p["done"]["ok"] else b.is5())
        ends[p["done"]["text"]] = ends.get(p["done"]["text"], 0) + 1
        if not good:
            ok(f"{what} after {late:.2f} s", False, (r, p["done"], b.offset()))
        b.on()
    ok("a stop at any moment: all or nothing", bool(ends), ends)


def jogging(b):
    """a jog into the block is stopped by LinuxCNC, and the probe is not started from there"""
    block()
    b.zero_is(5, 5, 5)
    b.at(X0 - 0.4, Y0 + 1, TOP - 0.3)
    n = b.state()["fault_count"]
    b.ask("/api/jog", {"action": "step", "axis": 0, "dir": 1, "inc": 1.0, "rate": 0.5 * K})
    b.until(lambda: b.poll().probe_val, 5)
    time.sleep(0.5)
    x, said = b.poll().actual_position[0] / K, b.state()
    ok("jogged into the block: LinuxCNC stops it there", X0 - 0.126 < x < X0 - 0.09, f"{x - X0 + 0.125:.4f} in too far; {said['faults'][-1:]}")
    ok("and says so", said["fault_count"] > n, said["faults"][-1:])
    r = b.find(kind="edge", side="left", block=BLOCK)
    ok("the probe is not started while it touches", not r["ok"] and "already" in r["text"], r["text"])
    b.ask("/api/jog", {"action": "step", "axis": 0, "dir": -1, "inc": 0.2})
    b.until(lambda: not b.poll().probe_val and b.still(), 5)
    time.sleep(0.2)
    r = b.find(kind="edge", side="left", block=BLOCK)
    ok("jogged free again it is", r["ok"], r["text"])
    near("and right", [b.offset(0)], [X0])


def busy(b):
    """while it measures nothing else moves the machine, also not between two of its moves"""
    block()
    b.zero_is(5, 5, 5)
    b.at(X0 + 0.3, Y0 + 0.3, TOP + 0.4)
    ver = b.state()["prog_version"]
    r, before = b.begin(kind="corner", corner=["left", "front"], block=BLOCK)
    taken, seen, rounds = [], set(), 0
    end = time.time() + 90
    # (until the last side: what is asked for after the end is taken, and would change what is looked at)
    while time.time() < end and b.state()["probe"]["busy"] and "front" not in b.state()["probe"]["text"]:
        rounds += 1
        for name, path, body in (("jog", "/api/jog", {"action": "step", "axis": 0, "dir": 1, "inc": 0.1}), ("hold a jog", "/api/jog", {"action": "cont_start", "axis": 0, "dir": 1}),
                                 ("mdi", "/api/mdi", {"action": "run", "cmd": "G0 X0"}), ("cut", "/api/cmd", {"cmd": "cycle_start", "value": {"prog_version": ver, "tools": True}}),
                                 ("spindle", "/api/jog", {"action": "spindle", "dir": "CW"}), ("home", "/api/cmd", {"cmd": "home", "value": {"confirm": True}}),
                                 ("go home", "/api/jog", {"action": "go_home"}), ("zero", "/api/setup", {"action": "zero_axis", "axis": "X"}),
                                 ("tool", "/api/setup", {"action": "tool_zero", "tool": 1}), ("probe", "/api/setup", {"action": "probe", "do": "start", "kind": "top"}),
                                 ("in", "/api/setup", {"action": "probe", "do": "in"})):
            r = b.ask(path, body)
            seen.add(name)
            if r["ok"]:
                taken.append((name, r["message"]))
    b.until(lambda: not b.state()["probe"]["busy"], 60)
    p = b.state()["probe"]
    ok("nothing else is taken while it measures", not taken and len(seen) == 11, f"{rounds} rounds of {len(seen)}; {taken}")
    ok("and it ends well", p["done"]["ok"] and p["done"]["n"] > before, p["done"]["text"])
    near("and right", b.offset()[:2], [X0, Y0])


def millimetres(b):
    """a program and a readout in millimetres"""
    block()
    b.zero_is(5, 5, 5)
    b.at(X0 + 0.3, Y0 + 0.3, TOP + 0.2)
    b.mdi("G21")
    b.until(lambda: b.state()["units"] == "mm", 3)
    r = b.find(kind="corner", corner=["left", "front"], z=True, block=BLOCK)
    ok("millimetres: found", r["ok"], r["text"])
    near("millimetres: G54", b.offset(), [X0, Y0, TOP - length(b, 99)])
    ok("millimetres stay on", b.state()["units"] == "mm")
    b.mdi("G20")


def modes(b):
    """G91, a G92, a feed turned up: the zero is right all the same"""
    block()
    b.zero_is(5, 5, 5)
    b.at(X0 + 0.3, Y0 + 0.3, TOP + 0.2)
    b.mdi("G92 X1 Y2 Z3", "G91 F7")
    b.cmd("feed", 120)
    r = b.find(kind="corner", corner=["left", "front"], z=True, block=BLOCK)
    s = b.poll()
    g92 = [v / K for v in s.g92_offset[:3]]
    ok("G91 and G92: found", r["ok"], r["text"])
    near("G91 and G92: X0 Y0 Z0 is the corner", [o + g for o, g in zip(b.offset(), g92)], [X0, Y0, TOP - length(b, 99)])
    ok("G91 and the feed are as before", 910 in s.gcodes and abs(s.settings[1] - 7) < 1e-6, (s.gcodes, s.settings[1]))
    b.at(X0 + 1, Y0 + 1, TOP + 2)
    b.mdi("G91 F8")
    r = b.find(kind="top", block=BLOCK)
    s = b.poll()
    ok("and after one that found nothing", not r["ok"] and 910 in s.gcodes and abs(s.settings[1] - 8) < 1e-6, (r["text"], s.settings[1]))
    b.mdi("G90", "G92.1", "G10 L2 P1 R10")
    b.cmd("feed", 100)
    r = b.find(kind="top", block=BLOCK)
    ok("a turned work offset: refused", not r["ok"] and "turned" in r["text"], r["text"])
    b.mdi("G10 L2 P1 R0")


def second_vise(b):
    """the zero of a second vise, G55, while G54 is the one in use"""
    block()
    b.zero_is(5, 5, 5)
    b.at(X0 + 0.3, Y0 + 0.3, TOP + 0.2)
    b.find(kind="top", block=BLOCK)
    was = b.offset()
    r = b.find(kind="corner", corner=["left", "front"], z=True, block=BLOCK, index=2)
    ok("G55: found", r["ok"] and r["index"] == 2, r["text"])
    ok("G55: G54 is still in use and as it was", b.poll().g5x_index == 1 and b.offset() == was, b.offset())
    b.mdi("G55")
    near("G55: its zero", b.offset(), [X0, Y0, TOP - length(b, 99)])
    b.mdi("G54")


def no_lengths(b):
    """a program without tool lengths: its Z can't come from a probe"""
    b.load(PLAIN, "PROBE2.ngc")
    b.ready()
    b.zero_is(5, 5, 5)
    block()
    b.at(X0 + 0.3, Y0 + 0.3, TOP + 0.2)
    r = b.find(kind="top", block=BLOCK)
    ok("no lengths: Z refused", not r["ok"] and "lengths" in r["text"], r["text"])
    r = b.find(kind="corner", corner=["left", "front"], block=BLOCK)
    ok("no lengths: X and Y are found", r["ok"], r["text"])
    near("no lengths: X and Y", b.offset()[:2], [X0, Y0])
    b.load(PROGRAM)
    b.ready()


def pin(name):
    return float(subprocess.run(["halcmd", "-s", "getp", f"pretend-probe.{name}"], capture_output=True, text=True).stdout) / K


def own_probe(on):
    """the simulator's pretend probe drives motion.probe-input, as in the simulator itself, or this check's does"""
    hal(dead=on)
    subprocess.run(["halcmd", "setp", "pretend-probe.there", "0"], check=True)
    subprocess.run(["halcmd", "unlinkp", "motion.probe-input"], check=True)
    subprocess.run(["halcmd", "net", "probe-in" if on else "touches", "motion.probe-input"], check=True)


def simulator(b):
    """the simulator's own pretend probe and block, as its page puts them"""
    own_probe(True)
    b.mdi("M61 Q1")
    b.probe(do="in")
    time.sleep(0.2)
    ok("simulator: the finger is asked for again", not b.state()["probe"]["tested"] and b.state()["probe"]["pretend"])
    b.probe(do="finger")
    ok("simulator: a pretend finger", b.until(lambda: b.state()["probe"]["tested"], 3))
    for q in (dict(kind="corner", corner=["left", "front"], z=True, block=BLOCK), dict(kind="middle", axes="XY", block=BLOCK), dict(kind="edge", side="back", block=BLOCK),
              dict(kind="hole", dia=0.75, at=[0, 0], block=BLOCK), dict(kind="boss", dia=0.75, at=[0, 0], block=BLOCK), dict(kind="top", block=BLOCK)):
        b.zero_is(5, 5, 5)
        subprocess.run(["halcmd", "setp", "pretend-probe.there", "0"], check=True)
        b.mdi("G53 G0 X0 Y0 Z0")
        r = b.probe(do="block", **q)
        r = b.find(**q) if r["ok"] else {"ok": False, "text": r["message"]}
        ok(f"simulator: {q['kind']}", r["ok"], r["text"])
        x, y = {"hole": ("hole-x", "hole-y"), "boss": ("boss-x", "boss-y")}.get(q["kind"], (None, None))
        real = [pin(x), pin(y)] if x else [pin("left"), pin("front")] if q["kind"] != "middle" else [(pin("left") + pin("right") - 3) / 2, (pin("front") + pin("back") - 2) / 2]
        if q["kind"] == "edge":
            real = [5, pin("back") - 2]
        if q["kind"] == "top":
            real = [5, 5, pin("top") - length(b, 99)]
        near(f"simulator: {q['kind']}, against where the pretend block is", b.offset()[:len(real)], real)
    own_probe(False)


def find_node():
    return next((n for n in (os.environ.get("NODE", ""), shutil.which("node") or "", str(Path(pwd.getpwuid(os.getuid()).pw_dir) / "opt/node/bin/node")) if n and Path(n).is_file()), "")


def page(b):
    """the whole page in node, and an operator who presses its buttons, with the simulator's own pretend probe"""
    node = find_node()
    if not node:
        print("    > page: left out, there is no node here", flush=True)
        return
    b.load(PROGRAM, "PROBE3.ngc")
    b.ask("/api/workpiece", {"min": BLOCK["min"], "max": BLOCK["max"], "units": "inch"})
    own_probe(True)
    b.zero_is(5, 5, 5)
    b.mdi("G53 G0 X0 Y0 Z0", "M61 Q1")
    r = subprocess.run([node, str(folders.REPO / "tests/linuxcnc/probe_page.mjs"), str(folders.REPO), str(b.port)], capture_output=True, text=True, timeout=300, env={**os.environ, "PAGE_COOKIE": b.cookie})
    print(r.stdout[-6000:], flush=True)
    ok("page: from its buttons to the zero", r.returncode == 0, r.stderr[-1500:])
    near("page: G54, against where the pretend block is", b.offset(), [pin("left"), pin("front"), pin("top") - length(b, 99)])
    own_probe(False)
    b.until(lambda: not b.state()["probe"]["busy"], 60)
    b.load(PROGRAM)


def long_probe(b):
    """the probe has a length in the tool table: the zero and the ways are right all the same, with its length on or off"""
    block()
    b.mdi("G20 G90", "G10 L1 P99 Z1.375", "G43 H99")
    for on in ("G43 H99", "G49", "G43 H1"):
        b.zero_is(5, 5, 5)
        b.at(X0 + 0.3, Y0 + 0.3, TOP + 0.2)
        b.mdi(on)
        r = b.find(kind="corner", corner=["left", "front"], z=True, block=BLOCK)
        near(f"a probe with a length, {on}", b.offset(), [X0, Y0, TOP - 1.375])
        ok(f"a probe with a length, {on}: no move is left behind for the next line typed", 800 in b.poll().gcodes, (r["text"], b.poll().gcodes))
    b.mdi("G10 L1 P99 Z0", "G49")


def shallow(b):
    """one side, the tip only a little below the top: its round underside meets the edge of the block, which is no place of the side"""
    block()
    for down in (0.03, 0.09, 0.12):
        b.zero_is(5, 5, 5)
        b.at(X0 - 0.4, Y0 + 1, TOP - down)
        r = b.find(kind="edge", side="left", block=BLOCK)
        ok(f"a side, {down} below the top: refused, or right", abs(b.offset(0) - X0) < NEAR if r["ok"] else b.is5(), f"{r['text']} off {b.offset(0) - X0:.4f}")


def new_tip(b):
    """another tip in the probe has another length: no cutter is known against it any more"""
    b.ask("/api/setup", {"action": "tool_holders", "on": True})
    block()
    b.at(X0 + 1, Y0 + 1, TOP + 0.3)
    b.find(kind="top", block=BLOCK)
    b.at(X0 + 1, Y0 + 1, TOP + 0.6)
    b.ask("/api/setup", {"action": "tool_measure", "tool": 1, "at": 0})
    ok("new tip: T1 is known before", b.state()["lengths"]["known"] == [1], b.state()["lengths"]["known"])
    r = b.probe(do="settings", tool=99, tip=0.125)
    ok("new tip: kept", r["ok"], r["message"])
    hal(tip=0.125)
    b.ready()
    b.at(X0 + 1, Y0 + 1, TOP + 0.3)
    r = b.find(kind="top", block=BLOCK)
    ok("new tip: T1 has to be measured anew", r["ok"] and b.state()["lengths"]["known"] == [], b.state()["lengths"]["known"])
    ok("new tip: the tool table has its size", abs({t.id: t.diameter for t in b.poll().tool_table}[99] / K - 0.125) < 1e-6, {t.id: t.diameter for t in b.poll().tool_table}[99])
    b.probe(do="settings", tool=99, tip=0.25)
    hal(tip=0.25)
    b.ask("/api/setup", {"action": "tool_holders", "on": False})
    b.ready()


def spindle(b):
    """with the probe in, nothing on the console starts the spindle"""
    for cmd in ("S500 M3", "M4 S200", "G0 Z1 M03 S100", "M3"):
        r = b.ask("/api/mdi", {"action": "run", "cmd": cmd})
        b.until(b.still, 3)
        ok(f"typed in, {cmd}: refused with the probe in", not r["ok"] and not b.poll().spindle[0]["direction"], r["message"])
        b.mdi("M5")
    r = b.ask("/api/mdi", {"action": "run", "cmd": "G4 P0.01 (M3)"})
    ok("other lines are taken", r["ok"], r["message"])


def feed_hold(b):
    """the feed turned to 0 % in the middle, and up again; settings asked for meanwhile"""
    block()
    b.zero_is(5, 5, 5)
    b.at(X0 + 0.3, Y0 + 0.3, TOP + 0.4)
    ver = b.state()["prog_version"]
    r, before = b.begin(kind="corner", corner=["left", "front"], z=True, block=BLOCK)
    time.sleep(2.5)
    b.cmd("feed", 0)
    time.sleep(1.0)
    where = b.poll().actual_position[:3]
    taken = []
    for name, path, body in (("units", "/api/setup", {"action": "units", "units": "mm"}), ("offset", "/api/setup", {"action": "select_wcs", "index": 2}), ("code", "/api/setup", {"action": "code", "code": "SM1"}),
                             ("set offset", "/api/setup", {"action": "set_offset", "index": 1, "x": 1}), ("edge", "/api/setup", {"action": "touch_edge", "axis": "X", "at": 0}), ("trust", "/api/setup", {"action": "tool_trust", "tool": 1}),
                             ("measure", "/api/setup", {"action": "tool_measure", "tool": 1, "at": 0}), ("resume", "/api/cmd", {"cmd": "cycle_start", "value": {"resume": True}}), ("settings", "/api/setup", {"action": "probe", "do": "settings", "tool": 98, "tip": 0.2})):
        r = b.ask(path, body)
        if r["ok"]:
            taken.append(name)
    ok("held at 0 %: it stands", b.poll().actual_position[:3] == where)
    ok("held at 0 %: no setting is taken", not taken, taken)
    b.cmd("feed", 100)
    b.until(lambda: not b.state()["probe"]["busy"], 90)
    p = b.state()["probe"]
    ok("held at 0 %: it goes on", p["done"]["ok"] and p["done"]["n"] > before, p["done"]["text"])
    near("and right", b.offset(), [X0, Y0, TOP - length(b, 99)])


# ---------------------------------------------------------------------- what is measured on a piece that is clamped (part_probe.py)
HOLE, BOSS, STEP = (2.2, 1.0, 0.7512), (0.9, 1.1, 0.9034), 0.4017
SPOT = {"first": {"x": 0.9, "y": 1.1, "z": 0.0, "near": 0.3}, "high": 0.2}


def go(x, y, z, axis, sign, to, gap=0.1, allow=0.06):
    return {"x": x, "y": y, "z": z, "axis": axis, "sign": sign, "to": to, "gap": gap, "allow": allow}


ROUND = [{"id": "hole", "kind": "round", "name": "hole", "touches": [go(2.2, 1.0, -0.8, a, s, (2.2 if a == "X" else 1.0) + s * 0.375) for a in "XY" for s in (1, -1)]},
         {"id": "boss", "kind": "round", "name": "boss", "touches": [go(0.9 - s * 0.725, 1.1, -0.33, "X", s, 0.9 - s * 0.45) for s in (1, -1)] + [go(0.9, 1.1 - s * 0.725, -0.33, "Y", s, 1.1 - s * 0.45) for s in (1, -1)]}]
FLAT = [{"id": "x", "kind": "width", "name": "outside", "touches": [go(-0.3, 1.0, -0.8, "X", 1, 0.0), go(3.3, 1.0, -0.8, "X", -1, 3.0)]}, {"id": "deep", "kind": "depth", "name": "floor", "touches": [go(1.6, 0.3, -0.3, "Z", -1, -0.4)]}]


def part_at(b, x=0.0, y=0.0):
    """a block with a round boss on it and a bore, so far beside where the program has it; the tip over the boss"""
    b.zero_is(X0, Y0, 5)
    hal(left=X0 + x, right=X0 + x + 3.0021, front=Y0 + y, back=Y0 + y + 1.9968, top=TOP - STEP, table=TOP - 2.0, hole_x=X0 + x + HOLE[0], hole_y=Y0 + y + HOLE[1], hole_d=HOLE[2], boss_x=X0 + x + BOSS[0], boss_y=Y0 + y + BOSS[1], boss_d=BOSS[2], boss_top=TOP, dead=False)
    b.at(X0 + 0.95, Y0 + 1.05, TOP + 0.3)


def inspect(b, do, seconds=150, **q):
    before = (b.state()["inspect"]["done"] or {}).get("n", 0)
    r = b.ask("/api/setup", {"action": "inspect", "do": do, "version": b.state()["prog_version"], **q})
    if not r["ok"] or not seconds:
        return {"ok": r["ok"], "text": r["message"], "n": before}
    return inspected(b, before, seconds)


def inspected(b, before, seconds=150):
    def ended():
        p = b.state()["inspect"]
        return p["done"] if not p["busy"] and p["done"] and p["done"]["n"] > before else None
    return b.until(ended, seconds, 0.05) or {"ok": False, "text": "never ended"}


def rows_of(b):
    return {r["id"]: r for r in b.state()["inspect"]["rows"]}


def sizes(b):
    """a bore, a boss, a length and a depth of a part, that also lies a little beside its place; nothing is set"""
    for beside, items, want in (((0.0, 0.0), ROUND, {"hole": HOLE[2], "boss": BOSS[2]}), ((0.02, -0.015), ROUND[:1] + FLAT, {"hole": HOLE[2], "x": 3.0021, "deep": STEP})):
        part_at(b, *beside)
        was = b.offset()
        t = time.time()
        r = inspect(b, "start", **SPOT, items=items)
        ok(f"sizes {beside}", r["ok"], f"{time.time() - t:.0f} s: {r['text']}")
        rows = rows_of(b)
        near(f"sizes {beside}, against the pretend part", [rows[k]["got"] for k in want if k in rows] + [0] * (len(want) - len([k for k in want if k in rows])), list(want.values()))
        ok("nothing was set, and it stands above everything", b.offset() == was and abs(b.poll().actual_position[2] / K - TOP - 0.2) < 0.001)


def sizes_end(b):
    """a stop, the E-stop, a wire that breaks, something in the way: it ends at once, and what is measured by then stays said"""
    for name, how in (("Stop", lambda: b.cmd("motion_stop")), ("E-stop", lambda: b.cmd("estop")), ("the wire off", lambda: hal(dead=True))):
        b.on()
        part_at(b)
        b.ready()
        r = inspect(b, "start", 0, **SPOT, items=ROUND)
        b.until(lambda: len(b.state()["inspect"]["rows"]) >= 1 and "Boss" in b.state()["inspect"]["text"], 60)
        time.sleep(0.7)
        how()
        t = time.time()
        done = inspected(b, r["n"])
        hal(dead=False)
        ok(f"{name}: it ends", r["ok"] and not done["ok"], f"{time.time() - t:.1f} s: {done['text']}")
        ok(f"{name}: it stands, and says the size it had", b.until(b.still, 3) and "hole" in rows_of(b) and "boss" not in rows_of(b))
        if name == "E-stop":
            b.on()
    part_at(b)
    b.ready()
    hal(boss_d=1.4)                                     # a part that was not cut so far
    r = inspect(b, "start", **SPOT, items=ROUND[1:])
    ok("metal in the way: it ends where it came down on it", not r["ok"] and "came down" in r["text"], r["text"])


def piece(b):
    """a piece that was clamped anew: found, and the zero moved after a yes, in both vises"""
    items = [{"id": "x", "kind": "side", "name": "the left", "touches": [go(-0.475, 1.0, -0.8, "X", 1, 0.0, 0.3, 0.3)]}, {"id": "y", "kind": "side", "name": "the front", "touches": [go(1.5, -0.475, -0.8, "Y", 1, 0.0, 0.3, 0.3)]}]
    for beside in ((0.004, -0.003), (-0.2, 0.12)):
        part_at(b, *beside)
        r = inspect(b, "start", what="piece", **SPOT, items=items)
        rows = rows_of(b)
        ok(f"a piece {beside}", r["ok"], r["text"])
        near(f"a piece {beside}: how far off", [rows[k]["got"] for k in "xy"], beside)
        near("not set yet", b.offset()[:2], [X0, Y0])
        r = inspect(b, "take", 0, axes={"X": rows["x"]["got"], "Y": rows["y"]["got"]})
        ok("taken", r["ok"], r["text"])
        near("the zero is where the piece is", b.offset(), [X0 + beside[0], Y0 + beside[1], 5])
    # up and across by itself
    part_at(b)
    b.at(X0 - 1, Y0 - 1, TOP + 1)
    r = inspect(b, "there", **SPOT, items=items)
    ok("over its first place", r["ok"] and max(abs(a / K - v) for a, v in zip(b.poll().actual_position[:2], (X0 + 0.9, Y0 + 1.1))) < 1e-3, r["text"])


def piece_page(b):
    """the page in node: an operator finds a pretend piece with its buttons"""
    node = find_node()
    if not node:
        print("    > piece_page: left out, there is no node here", flush=True)
        return
    b.ask("/api/workpiece", {"min": [0, 0, -1.5], "max": [4, 2, 0], "units": "inch"})
    b.zero_is(1, 1, -2)
    own_probe(True)
    b.at(0, 0, 0)
    b.probe(do="settings", tool=99, tip=0.25)
    b.probe(do="in")
    time.sleep(0.2)
    b.probe(do="finger")
    b.until(lambda: b.state()["probe"]["tested"], 3)
    r = subprocess.run([node, str(folders.REPO / "tests/linuxcnc/inspect_page.mjs"), str(folders.REPO), str(b.port)], capture_output=True, text=True, timeout=300, env={**os.environ, "PAGE_COOKIE": b.cookie})
    print(r.stdout[-6000:], flush=True)
    ok("page: a piece is found from its buttons", r.returncode == 0, r.stderr[-1500:])
    own_probe(False)
    hal(tip=0.25)


def tip_width(b):
    """the tip is 0.247 wide and was said to be 0.25: a ring and a block show it"""
    hal(tip=0.247)
    for how, size, at in (("hole", HOLE[2], (HOLE[0] + 0.04, HOLE[1] - 0.03, -0.9)), ("block", 3.0021, (1.5, 1.8, 0.0))):
        part_at(b)
        hal(boss_d=0.0)
        r = b.probe(do="settings", tool=99, tip=0.25)
        b.at(X0 + at[0], Y0 + at[1], TOP + at[2])
        b.ready()
        r = inspect(b, "tip", **{"in": how}, size=size)
        ok(f"the tip in a {how}", r["ok"], r["text"])
        near(f"the tip in a {how}", [b.state()["probe"]["tip"]], [0.247])
    hal(tip=0.25)
    b.probe(do="settings", tool=99, tip=0.25)
    b.ready()


TESTS = [not_ready, top, lengths, long_probe, new_tip, shallow, spindle, feed_hold, edges, corners, middles, holes, bosses, nothing_there, stops, stop_anywhere, jogging, busy, millimetres, modes, second_vise, no_lengths, sizes, sizes_end, piece, piece_page, tip_width, simulator, page]


def main(tests=TESTS, bench=Bench, name="probe check"):
    """tests: the first makes the machine ready, and always runs"""
    ini = sys.argv[sys.argv.index("-ini") + 1]
    want = os.environ.get("PROBE_CHECK_TESTS", "").split()
    b = bench(ini)
    try:
        for t in tests:
            if want and t is not tests[0] and t.__name__ not in want:
                continue
            t0 = time.time()
            try:
                if t is not tests[0]:
                    b.on()
                    b.ready()
                t(b)
            except Exception:
                traceback.print_exc()
                ok(t.__name__, False, "it broke off")
            print(f"    > {t.__name__}: {time.time() - t0:.0f} s", flush=True)
        # (a page that is gone in the middle of an answer is no fault of the service)
        said = re.sub(r"-{40}\nException occurred during processing(?:(?!-{40}).)*?\n(?:ConnectionResetError|BrokenPipeError)[^\n]*\n-{40}\n", "", LOG.read_text(), flags=re.S)
        ok("the service had no error of its own", "Traceback" not in said and "error" not in said, said[-1500:] if "rror" in said else "")
    finally:
        b.srv.terminate()
        b.srv.wait(5)
    print(f"{name}: {len(FAILS)} failed{', ' + '; '.join(FAILS) if FAILS else ''}; the farthest off was {worst:.5f} in", flush=True)
    Path(os.environ["PROBE_CHECK_RESULT"]).write_text("PASS" if not FAILS else f"FAIL {len(FAILS)}")


if __name__ == "__main__":
    main()
