#!/usr/bin/env python3
"""air_check.py - starts programs through the console's service, as its page does, for real and in the air, and compares the ways the
machine went, read from LinuxCNC itself. run-air-check.sh starts it in the place of a screen.

AIR_CHECK_TESTS: names of the tests to run (default: all, in this order)."""
import json
import math
import os
import pwd
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import traceback
import urllib.error
import urllib.request
from pathlib import Path

import linuxcnc


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from own_login import log_in, set_password

import settings  # noqa: E402

HERE = folders.REPO / "tests/linuxcnc"
WEB = folders.REPO
METRIC = os.environ.get("AIR_CHECK_METRIC") == "1"
K = 25.4 if METRIC else 1.0             # machine units in an inch
LOG = Path(os.environ["AIR_CHECK_LOG"])
NOTE = settings.folder("web") / "air_run.json"
SAMPLES = Path("/tmp/samples.txt")
FAILS = []
NEAR = 0.001                            # inch
SLOW = 1.0                              # (seconds are longer on a busy computer)

# two tools with lengths of their own, a second vise, arcs, pecks, a relative stretch, a move to a place on the machine
NGC = """%
(TWO TOOLS)
G20 G17 G40 G49 G80 G90 G94
G54
T1 M6
G43 H1
S2000 M3
M8
G0 X0.2 Y0.2
G0 Z0.3
G1 Z-0.25 F60
G1 X0.6
G2 X0.9 Y0.5 R0.3
G91
G1 X-0.2 Z0.05
G90
G0 Z0.3
G55
G0 X0.1 Y0.1
G1 Z-0.2
G0 Z0.3
G53 G0 Z3
G54
T2 M6
G43 H2
S3000 M3
G0 X0.5 Y0.5
G0 Z0.3
G83 Z-0.3 R0.1 Q0.15 F60
X0.8
G80
G0 Z0.3
M30
%
"""
# the same without an end: LinuxCNC keeps every setting
OPEN = "G20 G17 G40 G80 G90 G94\nG54\nT1 M6\nG43 H1\nG0 X0.2 Y0.2\nG0 Z0.2\nG1 Z-0.1 F60\nG0 Z0.2\n"
DP = """(TWOTOOLS)
N10(9)M06T1$
N20(9)M03S2000$
N30(0)X0.2Y0.2Z0.3$
N40(3)X0.8Y0.6R0.125Z-0.15W0.1O0.2C1D1G7J0.1K0.1F60.P60.$
N50(0)Z0.3$
N60(9)E8$
N70(0)X0.1Y0.1Z0.3$
N80(1)Z-0.1F60.$
N90(0)Z0.3$
N100(9)E1$
N110(9)M06T2$
N120(9)M03S2500$
N130(0)X0.5Y0.5Z0.2$
N140(0)X0.5Y0.5Z-0.25W0.1O0.2G3K0.1F60.$
N150(0)X0.8Y0.5$
N160(0)G0$
N170(0)Z0.3$
N180(9)M30$
END
"""
LONG = "G20 G17 G40 G49 G80 G90 G94\nG54\nT1 M6\nG43 H1\nS1000 M3\nG0 X0.2 Y0.2\nG0 Z0.3\nG1 Z-0.25 F20\nG1 X3\nG1 X0.2\nG0 Z0.3\nT2 M6\nG43 H2\nG0 X0.5 Y0.5\nG0 Z0.3\nG1 Z-0.3 F20\nG1 X3\nG0 Z0.3\nM30\n"
MM = "G21 G17 G40 G80 G90 G94\nG54\nT1 M6\nG43 H1\nG0 X5 Y5\nG0 Z5\nG1 Z-2.5 F1500\nG3 X8 Y8 I0 J3\nG0 Z5\nT2 M6\nG43 H2\nG0 X7 Y5\nG0 Z5\nG1 Z-3 F1500\nG0 Z5\nM30\n"
PAGE = "G20 G17 G40 G49 G80 G90 G94\nG54\nT1 M6\nG43 H1\nS2000 M3\nG0 X0.2 Y0.2\nG0 Z0.2\nG1 Z-0.1 F60\nG1 X1\nG0 Z0.2\nT2 M6\nG43 H2\nS2000 M3\nG0 X0.2 Y0.4\nG0 Z0.2\nG1 Z-0.1 F60\nG0 Z0.2\nM30\n"


def ok(name, cond, more=""):
    print(f"  {'ok  ' if cond else 'FAIL'} {name}{': ' + str(more) if more != '' else ''}", flush=True)
    if not cond:
        FAILS.append(name)


class Way(threading.Thread):
    """Every place the machine is at from now on, in inches: one for every turn of LinuxCNC's servo thread (HAL's sampler)"""

    def __init__(self):
        super().__init__(daemon=True)
        time.sleep(1)                       # (what the sampler had still in hand is from before)
        self.s, self.end, self.wet, self.at = linuxcnc.stat(), False, 0, SAMPLES.stat().st_size
        self.start()

    def run(self):
        while not self.end:
            self.s.poll()
            if self.s.task_mode == linuxcnc.MODE_AUTO and self.s.interp_state != linuxcnc.INTERP_IDLE:
                self.wet += bool(self.s.flood)
            time.sleep(0.002)

    def done(self):
        time.sleep(1.5)
        self.end = True
        self.join()
        out = []
        with SAMPLES.open("rb") as f:
            f.seek(self.at)
            for ln in f.read().split(b"\n")[1:-1]:
                if b"overrun" in ln:
                    raise RuntimeError("the sampler has lost places")
                p = tuple(float(v) / K for v in ln.split())
                if len(p) == 3 and (not out or p != out[-1]):
                    out.append(p)
        return out


class Bench:
    def __init__(self, ini):
        self.ini, self.cookie = ini, ""
        set_password(folders.REPO / "server/server.py")
        self.s, self.c = linuxcnc.stat(), linuxcnc.command()
        self.sampler = subprocess.Popen(["halsampler"], stdout=SAMPLES.open("w"))
        self.port = int(os.environ.get("AIR_CHECK_PORT") or self.free())
        self.serve()

    @staticmethod
    def free():
        with socket.socket() as q:
            q.bind(("127.0.0.1", 0))
            return q.getsockname()[1]

    def serve(self):
        self.srv = subprocess.Popen([sys.executable, "-B", str(folders.REPO / "server/server.py"), "--attach", "-ini", self.ini, "--port", str(self.port), "--host", "127.0.0.1"],
                                    stdout=LOG.open("a"), stderr=subprocess.STDOUT)
        if not self.until(lambda: self.get("/api/setup"), 90, 0.2):
            raise RuntimeError("the service did not come up: " + LOG.read_text()[-2000:])
        self.cookie = log_in(self.port)

    def kill(self):
        self.srv.send_signal(signal.SIGKILL)
        self.srv.wait()

    def ask(self, path, body=None):
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json", "Cookie": self.cookie})
        with urllib.request.urlopen(r, timeout=30) as f:
            return json.loads(f.read())

    def get(self, path):
        try:
            return self.ask(path)
        except OSError:
            return None

    def state(self):
        with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{self.port}/api/events", headers={"Cookie": self.cookie}), timeout=20) as f:
            while True:
                line = f.readline()
                if line.startswith(b"data: {") and b'"program_file"' in line:          # (the very first ones can be empty)
                    return json.loads(line[6:])

    def setup(self, **q):
        return self.ask("/api/setup", q)

    def cmd(self, name, value=None):
        return self.ask("/api/cmd", {"cmd": name, "value": value})

    @staticmethod
    def until(cond, seconds=20, step=0.02):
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

    def g92(self):
        return self.poll().g92_offset[2] / K

    def g5x(self):
        return self.poll().g5x_offset[2] / K

    def mdi(self, *codes):
        """typed in, without the service"""
        self.until(self.still, 10)
        self.c.mode(linuxcnc.MODE_MDI)
        self.c.wait_complete(5)
        for code in codes:
            self.c.mdi(code)
            self.c.wait_complete(30)
        self.until(self.still, 30)
        time.sleep(0.1)

    def param(self, n):
        """a number of LinuxCNC's interpreter itself: what the next line would count from"""
        said = Path(f"/tmp/said{time.time_ns()}")
        self.mdi(f"(LOGOPEN,{said})", f"(LOG,#{n})", "(LOGCLOSE)")
        return float(said.read_text())

    def on(self):
        for _ in range(8):
            if self.poll().task_state == linuxcnc.STATE_ON:
                break
            self.cmd("power")
            self.until(lambda: self.poll().task_state == linuxcnc.STATE_ON, 2)
        if not all(self.poll().homed[:3]):
            self.cmd("home", {"confirm": True})
            self.until(lambda: all(self.poll().homed[:3]), 20)

    def load(self, text, name):
        self.ask("/api/catalog", {"action": "add", "name": name, "text": text, "units": "inch"})
        r = self.ask("/api/catalog", {"action": "load", "name": name})
        if not r["ok"]:
            raise RuntimeError(r["message"])
        self.until(lambda: self.state()["program_file"].lower().startswith(name.split(".")[0].lower()), 10)

    def park(self):
        """where a run begins: beside everything, a bit above it"""
        self.mdi("G20 G90", "G53 G0 Z2", "G53 G0 X-1 Y-1", "G53 G0 Z0.05")

    def plan(self, **q):
        return self.setup(action="air", do="plan", **q)["plan"]

    def start(self, air=None, **q):
        v = {"prog_version": self.state()["prog_version"], "tools": True, "from": 0, **q}
        r = self.cmd("cycle_start", v if air is None else {**v, "air": air})
        if r["message"].endswith("Press again to start"):           # (what only who stands there can know: before_run.py)
            time.sleep(1.1)
            v["prog_version"] = self.state()["prog_version"]
            r = self.cmd("cycle_start", v if air is None else {**v, "air": air})
        return r

    def through(self, seconds=400):
        """a run to its end, every tool put in when it is asked for"""
        end, seen = time.time() + seconds, False
        while time.time() < end:
            st = self.state()
            if st["tool_change"]:
                self.cmd("cycle_start", {"resume": True})
                self.until(lambda: not self.state()["tool_change"], 10)
            live = st["interp"] != "IDLE" or st["paused"]
            seen = seen or (live and not st["by_hand"])
            if seen and not live:
                return True
            time.sleep(0.05)
        return False

    def back(self, seconds=30):
        """the real heights are in force again: by LinuxCNC's status, its interpreter and its variable file, and the note is gone"""
        got = self.until(lambda: self.state()["air"]["h"] == 0, seconds)
        kept = [float(ln.split()[1]) for ln in Path(self.ini).with_name("convomill-sim.var").read_text().splitlines() if ln.split()[0] in ("5211", "5212", "5213")]
        now = [self.g92(), *kept, *(self.param(n) for n in (5211, 5212, 5213))]        # (5210, "a shift is on", can be 1 after an abort, also without one)
        if any(now):
            print(f"    > LinuxCNC has {now}", flush=True)
        return bool(got) and not any(now) and (not NOTE.exists() or self.ini not in json.loads(NOTE.read_text()))

    def runs(self):
        return len(self.ask("/api/runs")["runs"])


def off(a, b):
    """how far the places of a are from the way b, at most"""
    cell, box = 0.02, {}
    for i, p in enumerate(b):
        box.setdefault(tuple(math.floor(v / cell) for v in p), []).append(i)
    worst = 0.0
    for p in a:
        c, best = [math.floor(v / cell) for v in p], 1.0
        near = [i for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) for i in box.get((c[0] + x, c[1] + y, c[2] + z), ())]
        for i in near:
            if abs(p[0] - b[i][0]) + abs(p[1] - b[i][1]) + abs(p[2] - b[i][2]) > best + 0.004:
                continue
            for j in (i - 1, i):
                if 0 <= j < len(b) - 1:
                    q, d = b[j], [b[j + 1][n] - b[j][n] for n in range(3)]
                    ll = sum(v * v for v in d)
                    t = max(0.0, min(1.0, sum((p[n] - q[n]) * d[n] for n in range(3)) / ll)) if ll else 0.0
                    best = min(best, math.dist(p, [q[n] + t * d[n] for n in range(3)]))
        worst = max(worst, best)
    return worst


def long(way):
    return sum(math.dist(p, q) for p, q in zip(way, way[1:]))


def run(b, air=None, **q):
    b.park()
    w = Way()
    r = b.start(air, **q)
    if not r["ok"]:
        w.done()
        raise RuntimeError(r["message"])
    if not b.through():
        st = b.state()
        raise RuntimeError(f"the run did not end: {({k: st[k] for k in ('interp', 'paused', 'tool_change', 'ngc_line', 'pos_work', 'feed_rate', 'errors')})}, {b.poll().current_vel}")
    return w.done(), w.wet                  # (its end is in the log by then, too)


def higher(b, name, machine=(), **q):
    """for real, then in the air: the same way, higher. machine: heights of G53 moves, which stay where they are"""
    real, wet = run(b, **q)
    n = b.runs()
    p = b.plan()
    ok(f"{name}: it can run in the air", not p["why"], p)
    h = p["h"]
    way, wet2 = run(b, h, **q)
    begin = next(i for i, p1 in enumerate(way) if p1[2] > real[0][2] + h - 1e-5)
    ok(f"{name}: first it goes straight up by that", all(p1[:2] == way[0][:2] for p1 in way[:begin]))
    a, c = whole, low = real, [(x, y, z - h) for x, y, z in way[begin:]]
    if machine:                             # ways to and from a place on the machine are left out: all above the highest place of the program's own
        a, c = [[p1 for p1 in v if p1[2] < machine[0]] for v in (a, c)]
        ok(f"{name}: the place on the machine is the same", abs(max(z for *_xy, z in way) - max(z for *_xy, z in real)) < NEAR)
    else:
        ok(f"{name}: the way is as long", abs(long(a) - long(c)) < NEAR * 5, f"{long(a):.4f} and {long(c):.4f} in")
    there, back = off(c, whole), off(a, low)
    ok(f"{name}: higher by exactly {h:.4f} in, the whole way", max(there, back) < NEAR, f"off {there:.6f} and {back:.6f} in, {len(a)} and {len(c)} places")
    low = min(z for *_xy, z in way) - min(z for *_xy, z in real)
    ok(f"{name}: the deepest place too", abs(low - h) < NEAR, f"{low:.5f}")
    ok(f"{name}: the coolant stays off", wet2 < max(20, wet / 5) if wet else wet2 == 0, (wet, wet2))
    ok(f"{name}: the page is told that it is done", b.until(lambda: (b.state()["air"]["done"] or {}).get("ok"), 10), b.state()["air"])
    ok(f"{name}: the real heights are back", b.back(), b.state()["air"])
    ok(f"{name}: it is no run of the log", b.runs() == n, (n, b.runs()))
    again, _ = run(b, **q)
    ok(f"{name}: for real again: the same way as before", max(off(again, real), off(real, again)) < NEAR, f"{off(again, real):.5f}")
    ok(f"{name}: and that is one", b.runs() == n + 1, (n, b.runs()))


# ---------------------------------------------------------------------- the tests, in this order
def begin(b):
    b.load(OPEN, "AIR0.ngc")
    for body in ({"cmd": "cycle_start", "value": {"air": 1}}, {"action": "air", "do": "back"}):
        try:
            urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{b.port}/api/{'cmd' if 'cmd' in body else 'setup'}", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}), timeout=30)
            code = 200
        except urllib.error.HTTPError as e:
            code = e.code
        ok("not logged in: refused", code == 401, code)
    r = b.start(1.0)
    ok("E-stop on: refused", not r["ok"], r["message"])
    b.on()
    b.mdi("G20 G90", "G10 L1 P1 Z0.4", "G10 L1 P2 Z0.9", "G10 L2 P1 X0.5 Y0.5 Z-1", "G10 L2 P2 X2 Y0.3 Z-1.6", "G54")
    b.load(OPEN, "AIR0.ngc")
    p = b.plan()
    ok("how high", not p["why"] and abs(p["h"] - 0.6) < 1e-6 and p["least"] < p["h"] < p["most"], p)
    ok("with a clamp 1 in high", abs(b.plan(top=1.0)["h"] - 1.6) < 1e-6)
    r = b.start(0.15)
    ok("too low: refused", not r["ok"] and b.g92() == 0, r["message"])
    r = b.start(40)
    ok("too high: refused", not r["ok"] and b.g92() == 0, r["message"])


def gcode(b):
    b.load(NGC, "AIR1.ngc")
    higher(b, "G-code", machine=[0.8 - 1 + 0.9 + 0.02])


def conversational(b):
    b.load(DP, "AIR2.dp")
    higher(b, "conversational")


def no_end(b):
    """a program without M30"""
    b.load(OPEN, "AIR3.ngc")
    higher(b, "no M30")


def millimetres(b):
    """a program in millimetres, on a machine that stays in them"""
    b.load(MM, "AIR9.ngc")
    higher(b, "millimetres")
    b.mdi("G20")


def cut_off(b, name, how, deep):
    """a run in the air that is broken off in this way, and then the real one"""
    b.load(LONG, "AIR4.ngc")
    b.park()
    h = b.plan()["h"]
    ok(f"{name}: started", b.start(h)["ok"])
    if deep:
        b.until(lambda: b.state()["tool_change"], 30)
        b.cmd("cycle_start", {"resume": True})
        b.until(lambda: b.poll().actual_position[2] / K < -1 + 0.4 + h - 0.2 and b.poll().task_mode == linuxcnc.MODE_AUTO, 40)
        time.sleep(0.5)
    st = b.state()["air"]
    ok(f"{name}: the page shows that it is in force", st["h"] == h and (st["up"] or abs(st["shift"] - h) < 1e-4), st)
    how()
    r = b.start()
    s = b.g92()
    ok(f"{name}: right after it no real cut starts that is not at the real height", not r["ok"] or s == 0, (r["message"], s))
    if r["ok"]:
        b.cmd("reset")
    b.on()
    ok(f"{name}: the real heights are back", b.back(), b.state()["air"])
    b.park()
    b.mdi("G54")
    w = Way()
    r = b.start()
    ok(f"{name}: then the real one starts", r["ok"], r["message"])
    b.until(lambda: b.state()["tool_change"], 30)
    b.cmd("cycle_start", {"resume": True})
    b.until(lambda: b.poll().actual_position[2] / K < -1 + 0.4 - 0.249, 40)
    b.until(lambda: b.poll().actual_position[0] / K > 0.5 + 0.4, 40)
    b.cmd("reset")
    low = min(z for *_xy, z in w.done())
    ok(f"{name}: at the real height", abs(low - (-1 + 0.4 - 0.25)) < NEAR, f"{low:.5f}")
    b.until(b.still, 20)
    time.sleep(1)


def stop_then_reset(b):
    def how():
        b.cmd("motion_stop")
        ok("stop: it waits, still in the air", b.until(lambda: b.state()["paused"], 10) and b.g92() > 0)
        b.cmd("cycle_start", {"resume": True})
        ok("stop: and goes on in the air", b.until(lambda: not b.state()["paused"], 10) and b.g92() > 0)
        b.cmd("motion_stop")
        b.until(lambda: b.state()["paused"], 10)
        b.cmd("reset")
    cut_off(b, "stop and reset", how, True)


def reset(b):
    cut_off(b, "reset", lambda: b.cmd("reset"), True)


def estop(b):
    def how():
        b.cmd("estop")
        b.until(lambda: b.poll().task_state != linuxcnc.STATE_ON, 5)
        time.sleep(1.5)
        ok("E-stop: it stays shown while nothing can put it back", b.state()["air"]["h"] > 0)
    cut_off(b, "E-stop", how, True)


def power(b):
    def how():
        b.c.state(linuxcnc.STATE_OFF)
        b.until(lambda: b.poll().task_state != linuxcnc.STATE_ON, 5)
    cut_off(b, "power off", how, True)


def abort(b):
    """from beside the console, without its service"""
    cut_off(b, "abort from outside", lambda: (b.c.abort(), b.until(b.still, 10)), True)


def on_the_way_up(b):
    cut_off(b, "stop on the way up", lambda: (b.cmd("motion_stop"), b.until(lambda: not b.state()["air"]["up"], 10)), False)


def killed(b):
    """the service is killed in the middle, the machine goes on; another service takes over"""
    def how():
        b.kill()
        time.sleep(1)
        ok("killed: the program goes on without the service", b.poll().interp_state != linuxcnc.INTERP_IDLE and b.g92() > 0)
        b.serve()
        st = b.state()
        ok("killed: the next service shows it", st["air"]["h"] > 0 and st["interp"] != "IDLE", st["air"])
        r = b.start()
        ok("killed: and starts nothing meanwhile", not r["ok"], r["message"])
        b.cmd("reset")
        b.until(b.still, 20)
        b.load(LONG, "AIR4.ngc")
    cut_off(b, "killed", how, True)


def killed_and_ended(b):
    """the same, and the run comes to its end while no service is there"""
    b.load(OPEN + "M30\n", "AIR5.ngc")
    b.park()
    h = b.plan()["h"]
    n = b.runs()
    b.mdi("M61 Q1")                         # (no tool is asked for then)
    r = b.start(h)
    ok("ended alone: started", r["ok"], r["message"])
    b.until(lambda: b.poll().task_mode == linuxcnc.MODE_AUTO and b.poll().interp_state != linuxcnc.INTERP_IDLE, 40)
    b.kill()
    ok("ended alone: it goes on", b.poll().interp_state != linuxcnc.INTERP_IDLE)
    b.until(b.still, 40)
    ok("ended alone: LinuxCNC keeps the height, also after M30", abs(b.g92() - h) < 1e-4, b.g92())
    b.serve()
    ok("ended alone: the next service puts it back", b.back(), b.state()["air"])
    ok("ended alone: it is no cut", b.runs() == n, (n, b.runs()))


def nobody_knows(b):
    """the note is lost: LinuxCNC's own number is enough"""
    b.kill()
    b.mdi("G20 G90 G54", "G52 Z0.75")
    NOTE.unlink(missing_ok=True)
    b.serve()
    b.load(OPEN, "AIR3.ngc")
    st = b.state()["air"]
    ok("a height nobody knows of: shown", st["h"] == 0 and abs(st["shift"] - 0.75) < 1e-4, st)
    r = b.start()
    ok("a height nobody knows of: no real cut", not r["ok"] and "0.75" in r["message"], r["message"])
    ok("a height nobody knows of: no run in the air on top of it", not b.start(1.0)["ok"])
    r = b.setup(action="air", do="back")
    ok("a height nobody knows of: put back when asked", r["ok"] and b.g92() == 0, r["message"])
    ok("a height nobody knows of: then it starts", b.start()["ok"])
    b.cmd("reset")
    b.until(b.still, 20)


def measured(b):
    """a tool is measured in the middle of a run in the air"""
    b.load(LONG, "AIR6.ngc")
    b.setup(action="tool_holders", on=False)
    b.park()
    h = b.plan()["h"]
    b.start(h)
    b.until(lambda: b.state()["tool_change"], 30)
    b.cmd("cycle_start", {"resume": True})                                              # T1 is in
    b.until(lambda: b.state()["tool_change_number"] == 2, 60)
    r = b.setup(action="tool_stop")
    ok("measured: the run is ended for it", r["ok"], r["message"])
    ok("measured: at the real heights", b.back() and b.g92() == 0)
    st = b.state()
    ok("measured: it goes on with T2, in the air only", (st["lengths"]["from"] or {}).get("tool") == 2 and st["air"]["from"], (st["lengths"]["from"], st["air"]))
    line = st["lengths"]["from"]["line"]
    b.mdi("G20 G90", "G53 G0 Z0.1")                                                       # T2 touches the top, Z0 of the program: it is 1.1 longer than the zero says
    r = b.setup(action="tool_measure", tool=2, at=0)
    z = {t.id: t.zoffset for t in b.poll().tool_table}[2] / K
    ok("measured: its length is the real one", r["ok"] and abs(z - 1.1) < NEAR, (r["message"], z))
    b.mdi("G53 G0 Z2")
    r = b.start(**{"from": line})
    ok("measured: no real cut begins there", not r["ok"] and "nothing is cut" in r["message"], r["message"])
    w = Way()
    r = b.start(h, **{"from": line})
    ok("measured: in the air it goes on", r["ok"], r["message"])
    ok("measured: to its end", b.through())
    low = min(z1 for *_xy, z1 in w.done())
    ok("measured: T2 as much higher", abs(low - (-1 + 1.1 - 0.3 + h)) < NEAR, f"{low:.5f}")
    ok("measured: the page is told", b.until(lambda: (b.state()["air"]["done"] or {}).get("ok"), 10))
    ok("measured: the real heights are back", b.back())
    st = b.state()
    ok("measured: for real it begins at the top", st["lengths"]["from"] is None and not st["air"]["from"], st["lengths"]["from"])
    # begun at T2 on purpose, because T1 has cut already: in the air, then for real, both from there
    b.park()
    b.setup(action="tool_from", line=line)
    r = b.start(h, **{"from": line})
    ok("begun at T2: in the air", r["ok"] and b.through(), r["message"])
    ok("begun at T2: the real heights are back", b.back())
    ok("begun at T2: and it stays the place to begin", (b.state()["lengths"]["from"] or {}).get("line") == line, b.state()["lengths"]["from"])
    b.mdi("G10 L1 P2 Z0.9")


def refused(b):
    for n, (name, line, says) in enumerate((("G92", "G92 Z1", "G92"), ("G52", "G52 Z0", "G92"), ("G28", "G28", "G28"), ("G53 low", "G53 G0 Z-1.2", "G53"), ("G10 L20", "G10 L20 P1 Z0", "zero"), ("probe", "G38.2 Z-1 F5", "probe"),
                             ("parameter", "#5223=1", "places on the machine"), ("unknown subroutine", "o<else> call", "not known"))):
        b.load(OPEN + line + "\nM30\n", f"AIR7{n}.ngc")
        p = b.plan()
        r = b.start(1.0)
        ok(f"refused: {name}", says in p["why"] and not r["ok"] and b.g92() == 0, p["why"])
    b.load(OPEN, "AIR3.ngc")


def room(b):
    """near the end of the travel"""
    b.mdi("G20 G90", "G10 L2 P1 Z10.7")
    b.load(OPEN, "AIR3.ngc")
    p = b.plan()                                            # 12 - 0.02 - 10.7 - 0.4 - 0.2
    ok("room: as high as it fits", not p["why"] and abs(p["h"] - 0.6) < 0.011 and abs(p["most"] - 0.68) < 0.011, p)
    b.mdi("G10 L2 P1 Z11.1")
    b.until(lambda: abs(b.plan().get("most", 0) - 0.28) < 0.011, 5)
    p = b.plan()
    ok("room: less than usual, and that fits", not p["why"] and abs(p["h"] - 0.28) < 0.011, p)
    r = b.start(p["h"])
    ok("room: and it runs through", r["ok"] and b.through(), r["message"])
    ok("room: without an error", (b.until(lambda: b.state()["air"]["done"], 10) or {}).get("ok"), b.state()["air"])
    b.back()
    b.mdi("G10 L2 P1 Z11.3")
    p = b.plan()
    ok("room: none", "no room" in p["why"], p)
    b.mdi("G10 L2 P1 Z-1", "G53 G0 Z2")


def seeded(b):
    """LinuxCNC itself was started again: run-air-check.sh --seeded has put the height into its variable file, and the note beside"""
    ok("started again: LinuxCNC has kept the height", abs(b.g92() - 1.2) < 1e-6, b.g92())
    ok("started again: it is shown", b.state()["air"]["h"] > 0, b.state()["air"])
    b.on()
    ok("started again: it is put back once the machine is homed", b.back(), b.state()["air"])


def page(b):
    """the whole page in node, and an operator who presses its buttons"""
    node = next((n for n in (os.environ.get("NODE", ""), shutil.which("node") or "", str(Path(pwd.getpwuid(os.getuid()).pw_dir) / "opt/node/bin/node")) if n and Path(n).is_file()), "")
    if not node:
        print("    > page: left out, there is no node here", flush=True)
        return
    b.mdi("G20 G90", "G10 L2 P1 X0.5 Y0.5 Z-1", "G54")
    b.load(PAGE, "AIR8.ngc")
    b.park()
    r = subprocess.run([node, str(folders.REPO / "tests/linuxcnc/air_page.mjs"), str(folders.REPO), str(b.port)], capture_output=True, text=True, timeout=400, env={**os.environ, "PAGE_COOKIE": b.cookie})
    print(r.stdout[-6000:], flush=True)
    ok("page: from its buttons through the air to the cut", r.returncode == 0, r.stderr[-1500:])
    b.on()


# (the last three kill the service: the next one can't answer a tool change any more, HAL has kept the pin of the dead one. T1 stays in)
TESTS = [begin, gcode, conversational, no_end, millimetres, stop_then_reset, reset, estop, power, abort, on_the_way_up, measured, refused, room, page, killed, killed_and_ended, nobody_knows]


def main():
    ini = sys.argv[sys.argv.index("-ini") + 1]
    want = os.environ.get("AIR_CHECK_TESTS", "").split()
    seed = os.environ.get("AIR_CHECK_SEEDED") == "1"
    if seed:
        NOTE.parent.mkdir(parents=True, exist_ok=True)
        NOTE.write_text(json.dumps({ini: {"h": 1.2, "at": 0}}))
    b = None
    try:
        b = Bench(ini)
        for t in [seeded] if seed else [t for t in TESTS if not want or t.__name__ in want or t is begin]:
            print(f"    > {t.__name__}", flush=True)
            t(b)
    except Exception:
        traceback.print_exc()
        print("    > " + traceback.format_exc().strip().replace("\n", "\n    > "), flush=True)
        FAILS.append("an exception")
    if FAILS and LOG.exists():
        print("    > service: " + LOG.read_text()[-3000:].replace("\n", "\n    > "), flush=True)
    print(f"air check: {'all ok' if not FAILS else f'{len(FAILS)} FAILED: ' + ', '.join(FAILS)}", flush=True)
    Path(os.environ["AIR_CHECK_RESULT"]).write_text("FAIL" if FAILS else "PASS")
    if b:
        b.srv.terminate()
        b.sampler.terminate()


if __name__ == "__main__":
    main()
