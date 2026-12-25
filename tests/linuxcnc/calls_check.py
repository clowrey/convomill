#!/usr/bin/env python3
"""calls_check.py - runs programs on LinuxCNC as the page does, ends them in every way, and looks at what the operator is called for (alerts.py): in the
state that pages get, and at an address of the shop's own, which is a small server in here. run-calls-check.sh starts it in the place of a screen.

The service is the console's own, started by --service below with short waits instead of alerts.GRACE and alerts.LOST; every look of it is written
down for tests/test-data/alerts_runs.json. CALLS_CHECK_TESTS: names of the tests to run (default: all)."""
import http.server
import json
import os
import signal
import subprocess
import sys
import threading
import time
import traceback
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
HERE = folders.REPO / "tests/linuxcnc"
DIR = Path(os.environ["CALLS_CHECK_DIR"])
GRACE = 3.0


def service() -> int:
    """the console's service; what it looks at is written down, without what is the same as the moment before"""
    import dataclasses
    import alerts
    import server
    alerts.GRACE, alerts.LOST = GRACE, 3.0
    alerts.SOON = (0, 1, 2, 5, 10)
    plain, was, out = alerts.look, [None], (DIR / "looks.jsonl").open("a")

    def look(w, at, *more):
        now = {k: v for k, v in dataclasses.asdict(at).items() if v != alerts.Moment.__dataclass_fields__[k].default and k != "left"}
        if now.get("ended"):
            now["ended"] = {k: now["ended"][k] for k in ("id", "ended", "tool", "cut", "recent")}
        got = plain(w, at, *more)
        if {k: v for k, v in now.items() if k != "t"} != was[0] or got[1]:
            was[0] = {k: v for k, v in now.items() if k != "t"}
            out.write(json.dumps({"at": now, "calls": [dataclasses.asdict(c) for c in got[1]], "first": w.first}) + "\n")
            out.flush()
        return got
    alerts.look = look
    return server.main(sys.argv[2:])


if sys.argv[1:2] == ["--service"]:
    raise SystemExit(service())

import linuxcnc  # noqa: E402
import probe_check  # noqa: E402
from own_login import log_in, set_password  # noqa: E402
from probe_check import FAILS, Bench, ok  # noqa: E402

HEAD = "G20 G17 G40 G80 G90 G94\nG54\n"
CLAMPS = "(MSG, PUT CLAMPS AT THE SECOND PLACES AND TIGHTEN THEM)\n"
PLATE = (HEAD + "T1 M6 G43 H1\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F20\nG1 X1.6\nG0 Z0.1\nM5\nT5 M6 G43 H5\nS3000 M3\nG0 X2 Y1\nG1 Z-0.2 F20\nG1 X2.6\nG0 Z0.1\nM5\nG0 Z1\nM0\n"
         "S3000 M3\nG0 X2 Y1.5\nG1 Z-0.2 F20\nG1 X2.6\nG0 Z1\nM5\n" + CLAMPS + "M0\nS3000 M3\nG0 X2 Y2\nG1 Z-0.2 F20\nG1 X2.6\nG0 Z1\nM5\nM30\n")
LONG = HEAD + "T1 M6 G43 H1\nS2000 M3\nG0 X0 Y0\nG0 Z0.1\nG1 Z-0.1 F20\nG1 X9\nG0 Z0.1\nM5\nT5 M6 G43 H5\nS3000 M3\nG1 X8 F20\nM30\n"          # half a minute, then another tool
FAR = HEAD + "T1 M6 G43 H1\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F20\nG1 X2\nG53 G1 X99\nG0 Z0.1\nM30\n"             # past the end of the travel, by a place on the machine: one in the program's coordinates is not started at all (in_travel.py)
OPTIONAL = HEAD + "T1 M6 G43 H1\nS2000 M3\nG0 X1 Y1\nG1 Z-0.1 F20\nG1 X1.5\nM1\nG1 X2\nG1 Y1.5\nM30\n"


class Phone:
    """the shop's own address: what comes in, with the time"""

    def __init__(self):
        got = self.got = []
        self.code = 200

        class Take(http.server.BaseHTTPRequestHandler):
            def do_POST(q):  # noqa: N805
                got.append((time.time(), q.path, q.headers["Content-Type"], q.rfile.read(int(q.headers["Content-Length"])).decode("utf-8")))
                q.send_response(self.code)
                q.send_header("Content-Length", "0")
                q.end_headers()

            def log_message(q, *_a):  # noqa: N805
                pass
        self.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Take)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.srv.server_address[1]}/mill-topic-a-secret?auth=xyz"

    def said(self):
        return [q[3] for q in self.got]


class Shop(Bench):
    def __init__(self, ini):  # noqa: super().__init__ starts another service
        self.s, self.c, self.ini = linuxcnc.stat(), linuxcnc.command(), ini
        self.port, self.cookie = self.free(), ""
        self.phone = Phone()
        set_password(folders.REPO / "server/server.py")
        self.serve()

    def serve(self):
        self.srv = subprocess.Popen([sys.executable, "-B", str(HERE / "calls_check.py"), "--service", "--attach", "-ini", self.ini, "--port", str(self.port), "--host", "127.0.0.1"],
                                    stdout=probe_check.LOG.open("a"), stderr=subprocess.STDOUT)
        if not self.until(lambda: self.get("/api/setup"), 40, 0.1):
            raise RuntimeError("the service did not come up: " + probe_check.LOG.read_text()[-2000:])
        self.cookie = log_in(self.port)

    def begin(self, text, name="PLATE.ngc", **more):
        self.on()
        self.until(self.still, 5)
        self.mdi("M61 Q0")              # (a tool that is in is not asked for)
        self.load(text, name)
        time.sleep(0.2)
        r = self.cmd("cycle_start", {"prog_version": self.state()["prog_version"], "tools": True, **more})
        if not r["ok"]:
            raise RuntimeError(r["message"])

    def go_on(self):
        r = self.cmd("cycle_start", {"resume": True})
        if not r["ok"]:
            raise RuntimeError(r["message"])

    def tool(self, n, seconds=30):
        """it waits for this tool"""
        if not self.until(lambda: (lambda s: s["tool_change"] and s["tool_change_number"] == n)(self.state()), seconds, 0.05):
            raise RuntimeError(f"it never asked for T{n}")

    def held(self, seconds=30):
        if not self.until(lambda: self.state()["paused"], seconds, 0.05):
            raise RuntimeError("it never stood still")

    def idle(self, seconds=60):
        if not self.until(lambda: self.state()["interp"] == "IDLE", seconds, 0.05):
            raise RuntimeError("it never ended")
        time.sleep(1.2)

    def called(self, kind, seconds=GRACE + 2):
        return self.until(lambda: (lambda c: c and c["kind"] == kind and c)(self.state()["call"]), seconds, 0.05)


def new(b, since):
    """what the phone got since then"""
    time.sleep(0.3)
    return b.phone.said()[since:]


# ---------------------------------------------------------------------- the tests, in this order
def address(b):
    ok("nothing is set at first", b.ask("/api/alerts") == {"soon": 0, "set": False, "can": ""}, b.ask("/api/alerts"))
    r = b.ask("/api/alerts", {"action": "try"})
    ok("no try without an address", not r["ok"], r["message"])
    for bad in ("ntfy.sh/topic", "ftp://127.0.0.1/x", "file:///etc/passwd", "http://me:word@127.0.0.1/", "http://127.0.0.1/a b", "http:///x"):
        ok(f"not taken: {bad}", not b.ask("/api/alerts", {"action": "address", "url": bad})["ok"])
    r = b.ask("/api/alerts", {"action": "address", "url": b.phone.url, "way": "text"})
    ok("an address is taken, and only its host comes back", r["ok"] and r["alerts"]["host"] == "127.0.0.1" and "secret" not in json.dumps(r), r)
    r = b.ask("/api/alerts", {"action": "try"})
    ok("the try gets there", r["ok"] and b.phone.said() == ["This is a try. Your mill can call you"], r["message"])
    ok("as plain text, to the whole address", b.phone.got[0][1:3] == ("/mill-topic-a-secret?auth=xyz", "text/plain; charset=utf-8"), b.phone.got[0])


def whole(b):
    """a run from its start to its end: two tools, a stop, the clamps"""
    n = len(b.phone.got)
    b.begin(PLATE)
    b.tool(1)
    time.sleep(1)
    ok("the first tool, right after the start: nobody is called", not b.state()["call"] and not new(b, n))
    b.go_on()
    b.tool(5)
    t = time.time()
    c = b.called("tool")
    ok("a tool is called, by its name", c and c["text"] == "Put in T5, 3/8 end mill", c)
    ok("not before the time in which the one who started stands there", time.time() - t < GRACE + 1.5, f"{time.time() - t:.1f} s")
    two = [b.state()["call"] for _ in range(2)]
    ok("two pages get the same one", two[0] == two[1] == c, two)
    time.sleep(4)
    ok("once", new(b, n) == ["Put in T5, 3/8 end mill"], new(b, n))
    b.go_on()
    b.held()
    ok("it is over as soon as it goes on", not (b.state()["call"] or {}).get("kind") == "tool")
    c = b.called("stop")
    ok("a stop in the program", c and c["text"] == "PLATE waits for you, its program stops here", (c, b.state()["ngc_line"]))
    r = b.ask("/api/alerts", {"action": "seen", "n": c["n"]})
    ok("seen on one page, it is gone on all", r["ok"] and b.until(lambda: not b.state()["call"], 2))
    b.go_on()
    time.sleep(0.5)
    b.held()
    c = b.called("clamps")
    ok("the clamps", c and c["text"] == "Move the clamps, PLATE waits for it", (c, b.state()["ngc_line"]))
    b.go_on()
    c = b.called("done", 30)
    ok("it is done", c and c["text"].startswith("PLATE is done, ") and c["text"].endswith(" seconds"), c)
    time.sleep(1)
    got = new(b, n)
    ok("four calls and no more", len(got) == 4 and got[3] == c["text"], got)
    b.begin(PLATE)
    ok("the next start: the last one is over", b.until(lambda: not b.state()["call"], 2))
    b.cmd("reset")
    b.idle()
    ok("and Reset is no call", len(new(b, n)) == 4, new(b, n))


def in_the_air(b):
    """a run in the air waits for its tools and stops as a cut does, and its end is not taken for a cut"""
    n = len(b.phone.got)
    b.begin(PLATE, air=0.75)
    b.tool(1, 60)
    b.go_on()
    b.tool(5, 60)
    c = b.called("tool")
    ok("in the air: a tool is called", c and c["text"] == "Put in T5, 3/8 end mill", c)
    b.go_on()
    for kind, words in (("stop", "PLATE waits for you, its program stops here"), ("clamps", "Move the clamps, PLATE waits for it")):
        b.held(60)
        c = b.called(kind)
        ok(f"in the air: {kind}", c and c["text"] == words, (c, b.state()["ngc_line"]))
        b.go_on()
        time.sleep(0.5)
    c = b.called("done", 60)
    ok("in the air: its end", c and c["text"] == "PLATE went through in the air. Nothing is cut yet", c)
    b.idle()
    ok("in the air: four calls, and the heights are back", len(new(b, n)) == 4 and b.until(lambda: not b.state()["air"]["h"], 5), new(b, n))


def by_hand(b):
    """what somebody does at the machine right then"""
    n = len(b.phone.got)
    b.begin(PLATE)
    b.tool(1)
    b.go_on()
    time.sleep(1.2)
    b.cmd("motion_stop")
    b.held()
    time.sleep(GRACE + 1.5)
    ok("Stop on the page", not new(b, n), new(b, n))
    b.cmd("reset")
    b.idle()
    ok("Reset after it", not new(b, n), new(b, n))
    # the machine's own buttons
    b.begin(PLATE)
    b.tool(1)
    b.go_on()
    time.sleep(1.2)
    subprocess.run(["halcmd", "setp", "halui.program.pause", "1"], check=True)
    b.held()
    time.sleep(GRACE + 1.5)
    subprocess.run(["halcmd", "setp", "halui.program.pause", "0"], check=True)
    ok("a pause button at the machine", not new(b, n), new(b, n))
    b.go_on()
    b.tool(5)
    b.c.abort()
    b.idle()
    ok("ended from another screen, without an error", not new(b, n), new(b, n))
    b.begin(PLATE)
    b.tool(1)
    b.go_on()
    time.sleep(1.2)
    b.cmd("single_block", True)
    for _ in range(3):
        b.cmd("motion_stop")
        time.sleep(0.3)
        b.go_on()
    b.cmd("single_block", False)
    b.cmd("reset")
    b.idle()
    ok("one line at a time", not new(b, n), new(b, n))


def e_stop(b):
    for name, how, text in (("on a page", lambda: b.cmd("estop"), "Somebody pressed E-stop on a page while PLATE was running, at T1"),
                            ("the button at the machine", lambda: subprocess.run(["halcmd", "sets", "estop-ext-fault", "1"]), "E-stop while PLATE was running, at T1")):
        n = len(b.phone.got)
        b.begin(PLATE)
        b.tool(1)
        b.go_on()
        time.sleep(1.5)
        how()
        c = b.called("estop")
        ok(f"E-stop, {name}", c and c["text"] == text and new(b, n) == [text], (c, new(b, n)))
        subprocess.run(["halcmd", "sets", "estop-ext-fault", "0"])
        time.sleep(0.3)
        b.on()
        time.sleep(1)
        ok(f"E-stop, {name}: once", len(new(b, n)) == 1 and b.state()["call"], b.state()["call"])


def power(b):
    n = len(b.phone.got)
    b.begin(PLATE)
    b.tool(1)
    b.go_on()
    time.sleep(1.5)
    b.c.state(linuxcnc.STATE_OFF)
    c = b.called("fault")
    ok("the power goes off", c and c["text"] == "The power went off while PLATE was running, at T1" and len(new(b, n)) == 1, (c, new(b, n)))
    b.on()


def fault(b):
    """LinuxCNC ends it with an error"""
    n = len(b.phone.got)
    b.begin(FAR, "FAR.ngc")
    b.tool(1)
    b.go_on()
    c = b.called("fault", 20)
    ok("a fault in the middle", c and c["text"].startswith("FAR stopped with a fault") and len(new(b, n)) == 1, (c, new(b, n), b.state()["faults"][-1:]))
    ok("without LinuxCNC's own words", c and "limit" not in c["text"].lower() and "/" not in c["text"], c)
    b.on()


def restart(b):
    """the service is started again in the middle of a run"""
    n = len(b.phone.got)
    b.begin(PLATE)
    b.tool(1)
    b.go_on()
    b.tool(5)
    c = b.called("tool")
    for n_ in (1, 2):
        b.srv.send_signal(signal.SIGTERM)
        b.srv.wait(10)
        b.serve()
        time.sleep(2)
        ok(f"started again {n_}: the same call stands, and nobody is called again", b.state()["call"] == c and new(b, n) == [c["text"]], (b.state()["call"], new(b, n)))
    ok("the address is still there, and nothing of it is said", b.ask("/api/alerts")["host"] == "127.0.0.1" and "secret" not in json.dumps(b.ask("/api/alerts")), b.ask("/api/alerts"))
    b.go_on()
    b.held()
    c = b.called("stop")
    ok("the stop after that", c and len(new(b, n)) == 2, new(b, n))
    b.srv.send_signal(signal.SIGTERM)
    b.srv.wait(10)
    # it goes on without the console, up to the clamps
    b.c.auto(linuxcnc.AUTO_RESUME)
    time.sleep(1)
    b.until(lambda: b.poll().paused, 20)
    b.serve()
    c = b.called("stop", 5)
    ok("what it waits for by now is called", c and c["text"] == "PLATE stands still and waits for you" and new(b, n)[2:] == [c["text"]], new(b, n))
    b.srv.send_signal(signal.SIGTERM)
    b.srv.wait(10)
    b.c.auto(linuxcnc.AUTO_RESUME)
    time.sleep(1)
    b.until(b.still, 20)
    b.serve()
    c = b.called("fault", 5)
    ok("it ended while the console was off: that is said", c and c["text"] == "PLATE has ended while the console was off. Look at how", (c, new(b, n)))
    b.srv.send_signal(signal.SIGTERM)
    b.srv.wait(10)
    b.serve()
    time.sleep(1.5)
    ok("and once", len(new(b, n)) == 4, new(b, n))


def optional(b):
    n = len(b.phone.got)
    for on in (False, True):
        b.on()
        b.ask("/api/setup", {"action": "optional_stop", "on": on})
        b.begin(OPTIONAL, "OPT.ngc")
        b.tool(1)
        b.go_on()
        if on:
            b.held()
            c = b.called("stop")
            ok("M1 with optional stops on", c and new(b, n)[1:] == [c["text"]], new(b, n))
            b.go_on()
        c = b.called("done", 20)
        ok(f"M1, optional stops {'on' if on else 'off'}: done", c, new(b, n))
    b.ask("/api/setup", {"action": "optional_stop", "on": False})


def before(b):
    """a minute before a tool change"""
    n = len(b.phone.got)
    r = b.ask("/api/alerts", {"action": "soon", "minutes": 1})
    ok("a minute before", r["ok"] and r["alerts"]["soon"] == 1, r)
    b.begin(LONG.replace("F20\nG1 X9", "F5\nG1 X9"), "LONG.ngc")               # 9 in at 5 in/min: 108 s, then the change
    b.tool(1)
    b.go_on()
    c = b.called("soon", 90)
    t = time.time()
    ok("it is said before", c and c["text"] == "T5 in about 1 minute", c)
    b.tool(5, 90)
    ok("about a minute before", 50 < time.time() - t < 70, f"{time.time() - t:.0f} s")
    c = b.called("tool")
    ok("and then the tool itself", c and new(b, n) == ["T5 in about 1 minute", c["text"]], new(b, n))
    b.cmd("reset")
    b.idle()
    b.ask("/api/alerts", {"action": "soon", "minutes": 0})


def as_json(b):
    n = len(b.phone.got)
    b.ask("/api/alerts", {"action": "address", "url": b.phone.url, "way": "json"})
    b.phone.code = 500
    r = b.ask("/api/alerts", {"action": "try"})
    ok("one try and one more", not r["ok"] and "500" in r["message"] and len(new(b, n)) == 2, (r["message"], len(new(b, n))))
    b.phone.code = 200
    r = b.ask("/api/alerts", {"action": "try"})
    text = "This is a try. Your mill can call you"
    ok("as JSON", r["ok"] and json.loads(b.phone.said()[-1]) == {"message": text, "text": text, "content": text, "kind": "try"} and b.phone.got[-1][2] == "application/json", b.phone.got[-1])
    b.ask("/api/alerts", {"action": "address", "url": b.phone.url, "way": "text"})


def conversational(b):
    """a conversational program: its G-code calls subroutines"""
    n = len(b.phone.got)
    text = (folders.REPO / "examples/programs/drill_row.dp").read_text()
    b.on()
    b.ask("/api/catalog", {"action": "add", "name": "TAPS.dp", "text": text, "units": "inch"})
    r = b.ask("/api/catalog", {"action": "load", "name": "TAPS.dp"})
    ok("conversational: loaded", r["ok"], r["message"])
    time.sleep(0.3)
    r = b.cmd("cycle_start", {"prog_version": b.state()["prog_version"], "tools": True})
    ok("conversational: started", r["ok"], r["message"])
    b.cmd("feed", 120)
    end = time.time() + 240
    while time.time() < end and b.state()["interp"] != "IDLE":
        s = b.state()
        if s["tool_change"] or s["paused"]:
            time.sleep(GRACE + 1)
            b.go_on()
            time.sleep(0.3)
        time.sleep(0.1)
    c = b.called("done", 5)
    b.cmd("feed", 100)
    ok("conversational: its tools and its end", c and new(b, n)[-1] == c["text"], new(b, n))


def killed(b):
    """the service is killed, with no time to write anything down. Late among the tests: LinuxCNC keeps the pins of a killed service, so that the next one
    can't confirm a tool"""
    n = len(b.phone.got)
    b.begin(PLATE)
    c = b.called("tool", GRACE + 4)
    time.sleep(0.5)
    b.srv.send_signal(signal.SIGKILL)
    b.srv.wait(10)
    b.serve()
    time.sleep(2)
    ok("killed: the same call stands, and nobody is called again", c and b.state()["call"] == c and new(b, n) == [c["text"]], (b.state()["call"], new(b, n)))
    b.cmd("reset")
    b.idle()


def gone(b):
    """LinuxCNC itself is gone in the middle of a run: the last test, nothing is left after it"""
    b.begin(LONG, "LONG.ngc")
    b.tool(1)
    b.go_on()
    time.sleep(2)
    n = len(b.phone.got)
    for p in Path("/proc").iterdir():
        if p.name.isdigit() and (p / "comm").is_file() and (p / "comm").read_text().strip() in ("milltask", "linuxcncsvr"):
            os.kill(int(p.name), signal.SIGKILL)
    b.until(lambda: len(b.phone.got) > n, 25)
    print("    > LinuxCNC gone: " + json.dumps(new(b, n)), flush=True)


TESTS = [address, whole, in_the_air, by_hand, e_stop, power, fault, restart, optional, as_json, conversational, before, killed]


def main():
    ini = sys.argv[sys.argv.index("-ini") + 1]
    want = os.environ.get("CALLS_CHECK_TESTS", "").split()
    b = Shop(ini)
    marks = []
    try:
        for t in [*TESTS, *([gone] if "gone" in want else [])]:
            if want and t is not address and t.__name__ not in want:
                continue
            t0 = time.time()
            marks.append((t.__name__, sum(1 for _ in (DIR / "looks.jsonl").open()) if (DIR / "looks.jsonl").is_file() else 0))
            try:
                t(b)
            except Exception:
                traceback.print_exc()
                ok(t.__name__, False, "it broke off")
                b.cmd("reset")
            print(f"    > {t.__name__}: {time.time() - t0:.0f} s", flush=True)
        said = probe_check.LOG.read_text()
        ok("the service had no error of its own, and nothing of the address is in its log", "Traceback" not in said and "[alerts]" not in said and "error" not in said and "secret" not in said, said[-1500:] if "rror" in said or "[alerts]" in said else "")
        looks = [json.loads(ln) for ln in (DIR / "looks.jsonl").read_text().splitlines()]
        (DIR / "runs.json").write_text(json.dumps({"grace": GRACE, "runs": {name: looks[at:end] for (name, at), (_n, end) in zip(marks, [*marks[1:], ("", len(looks))])}}, separators=(",", ":")))
    finally:
        b.srv.terminate()
        b.srv.wait(5)
    print(f"calls check: {len(FAILS)} failed{', ' + '; '.join(FAILS) if FAILS else ''}", flush=True)
    (DIR / "result").write_text("PASS" if not FAILS else f"FAIL {len(FAILS)}")


if __name__ == "__main__":
    main()
