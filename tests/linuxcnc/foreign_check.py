#!/usr/bin/env python3
"""foreign_check.py - the console beside somebody else's LinuxCNC (run-foreign-check.sh): what it has to refuse or to ask before a start, and what must not move there. mm, machine Z 0 at the
table, seven tools, a spindle of 2000 rpm, and a tool change that only LinuxCNC's own window can answer. What has to be true was tried on LinuxCNC 2.9.4 first, without the console's check:
TOOL_CHANGE_QUILL_UP drives to machine Z 0, a faster S is turned slower without a word, G55 is taken as it stands, a jog goes on when nobody is left to stop it.

AIR_CHECK_TESTS: names of the tests to run (default: all)."""
import json
import os
import pwd
import re
import shutil
import signal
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
import air_check as A  # noqa: E402
from air_check import FAILS, K, ok  # noqa: E402

HERE = folders.REPO / "tests/linuxcnc"
TWO = ("G20 G17 G40 G80 G90 G94\nG54\nT1 M6 G43 H1\nS1500 M3\nG0 X0.2 Y0.2\nG0 Z0.2\nG1 Z0.1 F60\nG1 X0.6\nG0 Z1\nM5\nT2 M6 G43 H2\nS1200 M3\nG0 X0.4 Y0.4\nG0 Z0.2\nG1 Z0.1 F60\nG0 Z1\nM5\nM30\n")


def at(b, x, y, z):
    b.mdi("G20 G90", f"G53 G0 X{x} Y{y} Z{z}")


def place(b):
    return [v / K for v in b.poll().actual_position[:3]]


def goes(b, seconds=1.0):
    was = place(b)
    time.sleep(seconds)
    return max(abs(p - q) for p, q in zip(was, place(b)))


def fresh(b):
    b.cmd("reset")
    b.on()
    b.mdi("G20 G90", "G10 L2 P1 X4 Y2.4 Z4.8", "G10 L2 P2 X0 Y0 Z0", "G54")
    at(b, 2, 2, 12)


def answer(b):
    """Continue, in LinuxCNC's own window"""
    subprocess.run(["halcmd", "setp", "own-window.button", "1"], check=True)
    b.until(lambda: not b.state()["tool_change"], 5)
    subprocess.run(["halcmd", "setp", "own-window.button", "0"], check=True)


def raw(b, **q):
    return b.cmd("cycle_start", {"prog_version": b.state()["prog_version"], "tools": True, "from": 0, **q})


def nothing_moved(b, what, r, words):
    ok(what, not r["ok"] and words in r["message"] and b.still(), r["message"])


def to_the_end(b, seconds=60):
    end = time.time() + seconds
    b.until(lambda: b.state()["interp"] != "IDLE", 5)
    while time.time() < end:
        s = b.state()
        if s["tool_change"]:
            answer(b)
        elif s["paused"] or s["interp"] == "IDLE":
            return s
        time.sleep(0.05)
    return None


def before_the_start(b):
    fresh(b)
    b.load(TWO.replace("S1500", "S3750"), "FAST.ngc")
    nothing_moved(b, "a program faster than the spindle is refused", b.start(), "asks for 3750 rpm, and this spindle turns 2000 at most")
    b.load(TWO.replace("T2 M6 G43 H2", "T244 M6 G43 H244"), "MISSING.ngc")
    nothing_moved(b, "a tool that is not in the table is refused", b.start(), "T244: not in the tool table")
    b.load("(T2 0.75 3/4 END MILL)\n" + TWO, "OTHER.ngc")
    nothing_moved(b, "another tool under its number is asked about, for a page that has not shown it", raw(b, tools=False), "T2 is another tool here")
    b.load(TWO.replace("T1 M6 G43 H1", "T6 M6 G43 H6").replace("T2 M6 G43 H2", "T7 M6 G43 H7"), "NOLENGTH.ngc")
    nothing_moved(b, "two tools with length 0 are asked about", raw(b), "T6 and T7 have length 0")
    b.load(TWO, "TWO.ngc")
    sig = re.search(r"spindle\.0\.at-speed <== (\S+)", subprocess.run(["halcmd", "-s", "show", "pin", "spindle.0.at-speed"], capture_output=True, text=True).stdout)[1]
    subprocess.run(["halcmd", "unlinkp", "spindle.0.at-speed"], check=True)
    nothing_moved(b, "nothing tells when the spindle is up to its speed: that is said once", raw(b), "Nothing tells LinuxCNC when the spindle has come up to its speed")
    subprocess.run(["halcmd", "net", sig, "spindle.0.at-speed"], check=True)
    r = raw(b)
    ok("a program that fits starts at the first press", r["ok"], r["message"])
    s = b.until(lambda: (q := b.state())["tool_change"] and q, 10)
    ok("at the tool change it says who can answer", s and s["change_there"] and "LINUXCNC'S OWN WINDOW" in s["hint"], s and s["hint"])
    r = b.cmd("cycle_start", {"resume": True})
    ok("and the page's start does not", not r["ok"] and b.state()["tool_change"], r["message"])
    s = to_the_end(b)
    ok("it runs to its end", s and s["interp"] == "IDLE" and not s["errors"], s and s["errors"])


def quill_up(b):
    """only with FOREIGN_INI="EMCIO|TOOL_CHANGE_QUILL_UP = 1\""""
    fresh(b)
    b.load(TWO, "TWO.ngc")
    nothing_moved(b, "a LinuxCNC that would go down to the table at each change: refused", raw(b), "would drive the tool into the table")
    r = b.ask("/api/tools", {"action": "load", "tool": 1})
    nothing_moved(b, "loading a tool there, too", r, "would drive the tool into the table")


def place_said(b):
    """only with FOREIGN_INI="EMCIO|TOOL_CHANGE_POSITION = ...": 15 inches up"""
    fresh(b)
    b.load(TWO, "TWO.ngc")
    b.start()
    for n in (1, 2):
        s = b.until(lambda: (q := b.state())["tool_change"] and q["tool_change_number"] == n and q, 40)
        ok(f"T{n} is changed at the place that the INI says", s and abs(s["pos_mach"][2] / K - 15) < 0.01, s and s["pos_mach"])
        answer(b)
    s = to_the_end(b)
    ok("and it runs to its end", s and s["interp"] == "IDLE" and not s["errors"], s and s["errors"])


def own_change(b):
    """only with FOREIGN_INI="RS274NGC|REMAP = M6 modalgroup=6 ngc=own_change" and FOREIGN_SUB, a tool change that measures and sets G43.1"""
    fresh(b)
    b.load(TWO, "TWO.ngc")
    nothing_moved(b, "a tool change of the machine's own (REMAP=M6) is asked about", raw(b), "If it measures the tool and sets G43.1, don't start")


LONG = "G20 G17 G40 G80 G90 G94\nG54\nT1 M6 G43 H1\nS1500 M3\nG0 X0.2 Y0.2\nG0 Z0.2\nG1 Z0.1 F60\nG1 X4 F10\nG0 Z1\nM5\nM30\n"


def ended_early(b):
    """a run that an E-stop or a reset ends has not come to its end, from the first state on in which nothing runs any more: LinuxCNC says so before it says that the E-stop is on"""
    for name, stop in (("the page's E-stop", lambda: b.cmd("estop")), ("the E-stop on LinuxCNC's own screen", lambda: b.c.state(linuxcnc.STATE_ESTOP)), ("Reset", lambda: b.cmd("reset"))):
        fresh(b)
        b.load(LONG, "ONECUT.ngc")
        b.start()
        b.until(lambda: b.state()["tool_change"], 20)
        answer(b)
        b.until(lambda: b.state()["feed_rate"] > 1, 10)
        time.sleep(1)
        said = []
        r = urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{b.port}/api/events", headers={"Cookie": b.cookie}), timeout=20)
        r.readline()
        stop()
        end = time.time() + 2
        while time.time() < end:
            line = r.readline()
            if line.startswith(b"data: {"):
                s = json.loads(line[6:])
                if s.get("interp") == "IDLE":
                    said.append((s["run_over"], s["estop"]))
        r.close()
        ok(f"{name} in the middle: at no moment is the run said to be over", said and not any(over for over, _e in said), said[:4])
    fresh(b)
    b.load(TWO, "TWO.ngc")
    b.start()
    s = to_the_end(b)
    ok("one that came to its end is over", s and b.state()["run_over"] is True)


def dead_slider(b):
    """M49 is left on, as by a run that was ended in the middle of a tap: the next one obeys the slider for the feed again"""
    fresh(b)
    b.mdi("M49")
    b.until(lambda: not b.poll().feed_override_enabled, 3)
    ok("the overrides are off", not b.poll().feed_override_enabled and not b.poll().spindle[0]["override_enabled"])
    b.cmd("feed", 50)
    b.load(LONG, "ONECUT.ngc")
    b.start()
    if b.until(lambda: b.state()["tool_change"], 3):
        answer(b)
    b.until(lambda: b.poll().motion_line == 8, 40)          # (the long cut)
    time.sleep(1)
    feed = b.state()["feed_rate"] / K
    ok("the next run goes at half the feed when the slider says so", abs(feed - 5) < 0.3, feed)
    b.cmd("reset")
    b.cmd("feed", 100)


def no_sequence(b):
    """only with FOREIGN_NO=HOME_SEQUENCE, as StepConf writes a mill without home switches: LinuxCNC's own "home all" passes over each joint then, and says nothing"""
    b.cmd("power")
    b.until(lambda: b.poll().task_state == linuxcnc.STATE_ON, 5)
    b.c.mode(linuxcnc.MODE_MANUAL)
    b.c.wait_complete(2)
    b.c.home(-1)
    time.sleep(2)
    ok("LinuxCNC alone homes none", not any(b.poll().homed[:3]), b.poll().homed[:3])
    r = b.cmd("home", {"confirm": True})
    ok("the page's Home all homes each", r["ok"] and b.until(lambda: all(b.poll().homed[:3]), 20), (r, b.poll().homed[:3]))


def turned(b):
    code = (HERE / "turned.ngc").read_text()
    fresh(b)
    b.mdi("G10 L2 P2 X12 Y1 Z2", "G54")
    b.load(code, "TURNED.ngc")
    nothing_moved(b, "a zero of another job in G55 is not written over without a word", raw(b), "writes over what stands there: G55 X12.000 Y1.000 Z2.000")
    ok("and stands there still", abs(b.param(5241) * (1 if K == 1 else 1 / 25.4) - 12) < 1e-3, b.param(5241))
    b.start()
    s = to_the_end(b)
    ok("G55 is set from G54, and it may go on at the turn", s and s["paused"] and s["turns"]["goes_on"], s and s["turns"])
    b.cmd("reset")
    # a holding whose zero nobody can know before
    fresh(b)
    b.mdi("G10 L2 P2 X12 Y1 Z2", "G54")
    b.load(re.sub(r"(?m)^\(ZERO.*\n", "", code), "UNKNOWN.ngc")
    b.start()
    s = to_the_end(b)
    ok("its zero is not known: it waits at the turn", s and s["paused"] and not s["turns"]["goes_on"], s and s["turns"])
    r = b.cmd("cycle_start", {"resume": True})
    ok("the page does not go on", not r["ok"] and "G55" in r["message"], r["message"])
    was = place(b)
    b.c.auto(linuxcnc.AUTO_RESUME)              # Resume in Axis
    time.sleep(0.5)
    to_the_end(b, 20)
    now = place(b)
    ok("and Resume on LinuxCNC's own screen cuts nowhere: it refuses the first move", max(abs(p - q) for p, q in zip(was, now)) < 0.001 and any("exceed" in q for q in b.state()["errors"]), (was, now, b.state()["errors"][-1:]))
    # found by hand there
    b.cmd("reset")
    b.start()
    s = to_the_end(b)
    r = b.setup(action="turn_stop")
    ok("ended at the turn to find it", r["ok"], r["message"])
    b.on()
    b.mdi("G20 G90", "G53 G0 Z9.3", "G53 G0 X4.3 Y2.7")
    for a in "XYZ":
        r = b.setup(action="zero_axis", axis=a)
        ok(f"{a} is set by hand in G55", r["ok"] and b.state()["wcs"] == "G55", r["message"])
    r = b.setup(action="turn_zero", holding=1, how="found")
    ok("it is taken", r["ok"], r["message"])
    b.mdi("G53 G0 Z12")
    line = b.state()["turns"]["holdings"][1]["change"]
    r = b.start(**{"from": line})
    s = to_the_end(b)
    ok("and the rest is cut there", r["ok"] and s and s["interp"] == "IDLE" and not s["paused"], (r["message"], s and s["errors"]))
    b.load(re.sub(r"(?m)^\((ZERO|HOLDING).*\n", "", code).replace("M0\n", ""), "PLAIN.ngc")
    b.mdi("G54")
    nothing_moved(b, "a program without a word about it: is that G55 meant?", raw(b), "It also counts from G55")


def longer_tool_in(b):
    """a run is given up while a shorter tool was to come in, and begun again there: the long one is still in the spindle"""
    fresh(b)
    b.load(TWO.replace("T1 M6 G43 H1", "T3 M6 G43 H3").replace("T2 M6 G43 H2", "T4 M6 G43 H4"), "LONG.ngc")
    b.start()
    b.until(lambda: b.state()["tool_change"], 10)
    answer(b)
    b.until(lambda: (q := b.state())["tool_change"] and q["tool_change_number"] == 4, 30)
    b.cmd("reset")
    b.until(b.still, 10)
    line = b.state()["lengths"]["stops"][0]["line"]
    b.setup(action="tool_from", line=line)
    at(b, 2, 2, 12)
    w = A.Way()
    r = b.start(**{"from": line})
    s = b.until(lambda: (q := b.state())["tool_change"] and q, 30)
    low = min(p[2] for p in w.done()) + 15.6 - 4.8 - 4.0           # (the sampler counts from the place of homing)
    ok("begun again at a shorter tool: the longer one, still in, stays an inch above the part", r["ok"] and s and abs(low - 1) < 0.01, (r["message"], low))
    answer(b)
    s = to_the_end(b)
    ok("and the rest is cut", s and s["interp"] == "IDLE" and not s["errors"], s and s["errors"])


def jogs(b):
    fresh(b)
    r = b.ask("/api/jog", {"action": "cont_start", "axis": "X", "dir": 1, "rate": 0.2 * K})
    a = place(b)[0]
    for _ in range(20):
        time.sleep(0.1)
        held = b.ask("/api/jog", {"action": "cont_hold", "axis": "X"})
    ok("a held button jogs on", r["ok"] and held["ok"] and place(b)[0] - a > 0.3, place(b)[0] - a)
    b.ask("/api/jog", {"action": "cont_stop", "axis": "X"})
    time.sleep(0.4)
    ok("let go, it stands", goes(b, 0.5) < 1e-4)
    b.ask("/api/jog", {"action": "cont_start", "axis": "X", "dir": 1, "rate": 0.2 * K})
    time.sleep(1)
    ok("nobody says that it is held (no link any more): it stands", goes(b, 0.5) < 1e-4)
    # LinuxCNC's own screen jogs meanwhile
    b.c.mode(linuxcnc.MODE_MANUAL)
    b.c.wait_complete(2)
    b.c.teleop_enable(1)
    b.c.wait_complete(2)
    b.c.jog(linuxcnc.JOG_CONTINUOUS, 0, 0, 0.3 * K)
    time.sleep(0.5)
    for what, r in (("home", b.cmd("home", {"confirm": True})), ("MDI", b.ask("/api/mdi", {"action": "run", "cmd": "G53 G0 Z9"}))):
        ok(f"no {what} while somebody jogs on LinuxCNC's own screen", not r["ok"], r["message"])
    b.c.jog(linuxcnc.JOG_STOP, 0, 0)
    time.sleep(0.6)
    ok("whose key still stops it", goes(b, 0.5) < 1e-4)
    r = b.ask("/api/jog", {"action": "go_home"})
    nothing_moved(b, "Go home would drive down to the table: refused", r, "Z 0 is below the tool")


def ends(b):
    """the service is gone, however that came, while a jog button is held"""
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP, signal.SIGKILL, signal.SIGSTOP):
        fresh(b)
        b.ask("/api/jog", {"action": "cont_start", "axis": "X", "dir": 1, "rate": 0.2 * K})
        for _ in range(3):
            time.sleep(0.1)
            b.ask("/api/jog", {"action": "cont_hold", "axis": "X"})
        b.srv.send_signal(sig)
        time.sleep(1.5)
        gone = goes(b, 1)
        ok(f"{sig.name} to the console while a jog button is held: the axis stands", gone < 1e-4, gone)
        b.c.abort()
        b.srv.kill()
        b.srv.wait()
        b.serve()


def page(b):
    node = next((n for n in (os.environ.get("NODE", ""), shutil.which("node") or "", str(Path(pwd.getpwuid(os.getuid()).pw_dir) / "opt/node/bin/node")) if n and Path(n).is_file()), "")
    if not node:
        return print("    > page: left out, there is no node here", flush=True)

    def opened(*a):
        r = subprocess.run([node, str(HERE / "foreign_page.mjs"), str(folders.REPO), str(b.port), *a], capture_output=True, text=True, timeout=200, env={**os.environ, "PAGE_COOKIE": b.cookie})
        print(r.stdout[-6000:], flush=True)
        ok(f"page: {' '.join(a) or 'an example, and a part that is made here'}", r.returncode == 0, r.stderr[-1500:])
    fresh(b)
    b.load(TWO, "TWO.ngc")
    b.start()
    b.until(lambda: b.state()["tool_change"], 20)
    opened("change", "Measure T1")
    b.setup(action="tool_holders", on=True)
    b.cmd("reset")
    b.until(b.still, 10)
    for t in (2, 1):
        b.setup(action="tool_trust", tool=t)
    b.start()
    b.until(lambda: b.state()["tool_change"], 20)
    opened("change", "Continue in LinuxCNC")
    fresh(b)
    b.setup(action="tool_holders", on=False)
    b.mdi("G10 L2 P2 X5 Y2.4 Z4.8", "G54")
    b.load(TWO.replace("T2 M6", "G55\nT2 M6"), "TWOZEROS.ngc")
    opened("asks")
    fresh(b)
    for q in ("first_cut.ngc", "first_cut.cad.json"):
        shutil.copy(folders.REPO / "examples/programs" / q, Path(b.ini).parent.parent / "nc_files")
    b.ask("/api/catalog", {"action": "load", "name": "first_cut.ngc"})
    opened()


TESTS = [before_the_start, ended_early, dead_slider, turned, longer_tool_in, jogs, ends, page]


def main():
    ini, want, b = sys.argv[sys.argv.index("-ini") + 1], os.environ.get("AIR_CHECK_TESTS", "").split(), None
    try:
        b = A.Bench(ini)
        if "no_sequence" in want:         # (before anything has homed it)
            no_sequence(b)
        b.on()
        s = b.state()
        ok("it is taken for a real machine, in its units, and knows its spindle", s["real"] and s["machine_metric"] == (K > 1) and b.ask("/api/tools")["max_rpm"] == 2000)
        for t in [t for t in [*TESTS, quill_up, place_said, own_change] if (t.__name__ in want if want else t in TESTS)]:
            print(f"    > {t.__name__}", flush=True)
            t(b)
    except Exception:
        print("    > " + traceback.format_exc().strip().replace("\n", "\n    > "), flush=True)
        FAILS.append("an exception")
    if FAILS and A.LOG.exists():
        print("    > service: " + A.LOG.read_text()[-3000:].replace("\n", "\n    > "), flush=True)
    print(f"foreign check: {'all ok' if not FAILS else f'{len(FAILS)} FAILED: ' + ', '.join(FAILS)}", flush=True)
    Path(os.environ["AIR_CHECK_RESULT"]).write_text("FAIL" if FAILS else "PASS")
    if b:
        b.srv.terminate()
        b.sampler.terminate()


if __name__ == "__main__":
    main()
