"""The machine calls the operator (alerts.py): for what, how often, and what goes out to the shop's own address."""
from __future__ import annotations

import contextlib
import http.client
import http.server
import io
import json
import os
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
ROOT = folders.REPO

import alerts  # noqa: E402
import login  # noqa: E402
import server  # noqa: E402
from alerts import Moment, Watch, look  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402
from run_log import RunLog  # noqa: E402

RUN = 1_800_000_000_000


class Mill:
    """Goes through made-up time, five looks a second, and writes down who was called"""

    def __init__(self, soon: int = 0, watch: Watch | None = None):
        self.w, self.t, self.soon, self.said, self.kinds, self.run, self.faults = watch or Watch(), 100.0, soon, [], [], 0, 0

    def go(self, seconds: float, **at) -> list[str]:
        """what is called in these seconds"""
        n = len(self.said)
        for _ in range(max(1, round(seconds * 5))):
            pressed = at.pop("pressed", ())
            self.w, calls = look(self.w, Moment(**{"t": self.t, "run": self.run, "name": "PLATE", "faults": self.faults, "pressed": pressed, **at}), self.soon, lambda n: f"T{n}, 3/8 end mill")
            self.said += [c.text for c in calls]
            self.kinds += [c.kind for c in calls]
            self.t += 0.2
        return self.said[n:]

    def idle(self, seconds: float = 2, **at) -> list[str]:
        return self.go(seconds, **{"run": 0, **at})

    def start(self, seconds: float = 60) -> list[str]:
        self.idle(1)
        self.run += 1
        self.go(0.2, on=True, pressed=("start",))
        return self.go(seconds, on=True)

    def end(self, how: str, seconds: float = 5, **row) -> list[str]:
        """it stands still, the log looks at it for a moment, then its row is there"""
        got = self.go(0.4, air=self.w.air)
        run, self.run = self.run, 0
        got += self.go(seconds, ended={"id": run, "ended": how, "tool": 3, "cut": 24.2, "recent": False, **row})
        self.run = run
        return got


class WhatIsCalled(unittest.TestCase):
    def test_a_whole_run(self):
        m = Mill()
        self.assertEqual(m.start(300), [])
        self.assertEqual(m.go(3600, on=True, change=5), ["Put in T5, 3/8 end mill"], "once, however long it takes")
        self.assertEqual(m.w.stands, "wait")
        self.assertEqual(m.go(120, on=True), [])
        self.assertEqual(m.w.stands, "", "the tool is in: that call is over")
        self.assertEqual(m.go(600, on=True, held=True, stop="clamps"), ["Move the clamps, PLATE waits for it"])
        m.go(60, on=True)
        self.assertEqual(m.go(600, on=True, held=True, stop="stop"), ["PLATE waits for you, its program stops here"])
        m.go(60, on=True)
        self.assertEqual(m.go(600, on=True, held=True, stop="turn"), ["Turn the part, PLATE waits for it"])
        m.go(60, on=True)
        self.assertEqual(m.go(600, on=True, change=0), ["Take the tool out"])
        m.go(60, on=True)
        self.assertEqual(m.end("finished", 3600), ["PLATE is done, 24 minutes"])
        self.assertEqual(m.w.stands, "end")
        m.start(1)
        self.assertEqual(m.w.stands, "", "the next one has begun")

    def test_the_one_who_pressed_start_stands_there(self):
        m = Mill()
        m.idle(1)
        m.run += 1
        m.go(0.2, on=True, change=1, pressed=("start",))            # the first tool is asked for at once
        self.assertEqual(m.go(28, on=True, change=1), [])
        self.assertEqual(m.go(10, on=True, change=1), ["Put in T1, 3/8 end mill"], "and still nobody has: it was left alone")
        m.go(5, on=True)
        self.assertEqual(m.go(20, on=True, change=2), [], "five seconds after that one was put in")
        self.assertEqual(m.go(20, on=True, change=2), ["Put in T2, 3/8 end mill"])

    def test_a_flicker_is_no_wait(self):
        m = Mill()
        m.start()
        for _ in range(20):
            self.assertEqual(m.go(0.2, on=True, change=5) + m.go(0.4, on=True), [])

    def test_the_same_tool_later_is_another_call(self):
        m = Mill()
        m.start()
        self.assertEqual([len(m.go(9, on=True, change=5)) + len(m.go(40, on=True)) for _ in range(3)], [1, 1, 1])

    def test_a_tool_changer(self):
        m = Mill()
        m.start()
        self.assertEqual(m.go(100, on=True, change=5, changer=True), [], "it does that by itself")
        m.go(10, on=True)
        self.assertEqual(m.go(500, on=True, change=7, changer=True), ["It still waits for T7, 3/8 end mill. Look at the changer"])

    def test_what_somebody_does_right_then(self):
        for what in ("stop", "reset", "power"):
            for how in ("stopped", "off", "estop", "finished"):
                m = Mill()
                m.start()
                m.go(0.4, on=True, pressed=(what,))
                self.assertEqual(m.go(600, on=True, held=True) + m.end(how), [], (what, how))
                m.start()
                self.assertEqual(m.end("finished"), ["PLATE is done, 24 minutes"], "the next run is called again")

    def test_a_stop_that_stopped_nothing_keeps_nothing_quiet(self):
        m = Mill()
        m.start()
        m.go(20, on=True, pressed=("stop",))
        self.assertEqual(m.go(9, on=True, change=5), ["Put in T5, 3/8 end mill"])

    def test_after_a_stop_it_goes_on(self):
        for more in (("start",), ()):               # on the page, or with a button at the machine
            m = Mill()
            m.start()
            m.go(0.4, on=True, pressed=("stop",))
            m.go(30, on=True, held=True)
            m.go(40, on=True, pressed=more)
            self.assertEqual(m.end("estop"), ["E-stop while PLATE was running, at T3"])

    def test_a_program_whose_text_is_gone(self):
        m = Mill()
        m.start()
        self.assertEqual(m.go(60, on=True, held=True, stop="held"), ["PLATE stands still and waits for you"])

    def test_held_at_no_stop_of_the_program(self):
        m = Mill()
        m.start()
        self.assertEqual(m.go(600, on=True, held=True), [], "a button at the machine: somebody is there")
        self.assertEqual(m.go(60, on=True, held=True, stop="stop", steps=True), [], "one line at a time: somebody presses for each")

    def test_it_stands_still_and_nobody_knows_why(self):
        m = Mill()
        m.start()
        self.assertEqual(m.go(100, on=True, place=(1, 1, 0)) + m.go(100, on=True, place=(1, 1, -0.5)), [], "a long dwell")
        self.assertEqual(m.go(600, on=True, place=(1, 1, -0.5001)), ["PLATE has stood still for 2 minutes. Look at it"], "a spindle that never comes up to speed: once")
        self.assertEqual(m.w.stands, "wait")
        m.go(1, on=True, place=(1, 1, -0.6))
        self.assertEqual(m.w.stands, "", "it goes on")
        self.assertEqual(m.go(600, on=True, held=True, place=(1, 1, -0.7)), ["PLATE has stood still for 2 minutes. Look at it"], "a pause button at the machine, forgotten")
        for more in ({"steps": True, "held": True}, {"pressed": ("stop",), "held": True}):
            m = Mill()
            m.start()
            self.assertEqual(m.go(600, on=True, place=(1, 1, 1), **more), [], more)
        m = Mill()
        m.start()
        self.assertEqual(m.go(600, on=True, change=5, place=(1, 1, 1)) + m.go(100, on=True, place=(1, 1, 1)), ["Put in T5, 3/8 end mill"], "the wait for the tool is not counted")

    def test_a_run_in_the_air(self):
        m = Mill()
        m.start()
        self.assertEqual(m.go(60, on=True, change=5, air=True), ["Put in T5, 3/8 end mill"])
        m.go(60, on=True, air=True)
        self.assertEqual(m.end("finished"), ["PLATE went through in the air. Nothing is cut yet"])

    def test_how_it_ended(self):
        for how, faults, want in (("stopped", 0, []), ("stopped", 1, ["PLATE stopped with a fault, at T3"]), ("off", 1, ["PLATE stopped with a fault, at T3"]),
                                  ("off", 0, ["The power went off while PLATE was running, at T3"]), ("estop", 0, ["E-stop while PLATE was running, at T3"]), ("estop", 1, ["E-stop while PLATE was running, at T3"])):
            m = Mill()
            m.start()
            m.faults += faults
            self.assertEqual(m.end(how, 3600), want, (how, faults))

    def test_an_error_that_stopped_nothing(self):
        m = Mill()
        m.start()
        m.faults += 1
        self.assertEqual(m.go(60, on=True), [])
        self.assertEqual(m.end("stopped"), [], "that was a minute before")

    def test_e_stop_on_a_page_is_called_for_the_others(self):
        m = Mill()
        m.start()
        m.go(0.2, on=True, pressed=("estop",))
        self.assertEqual(m.end("estop"), ["Somebody pressed E-stop on a page while PLATE was running, at T3"])

    def test_ended_to_measure_a_tool_and_on_again(self):
        m = Mill()
        m.start()
        self.assertEqual(m.go(60, on=True, change=5), ["Put in T5, 3/8 end mill"])
        m.go(0.2, on=True, change=5, pressed=("reset",))
        self.assertEqual(m.end("stopped", 200), [])
        self.assertEqual(m.go(0.2, on=True, pressed=("start",)) + m.go(100, on=True), [], "the run log goes on with the same run")
        self.assertEqual(m.end("finished"), ["PLATE is done, 24 minutes"])

    def test_nothing_is_no_run(self):
        self.assertEqual(Mill().idle(600), [])
        m = Mill()
        self.assertEqual(m.idle(60, ended={"id": 7, "ended": "finished", "tool": 3, "cut": 5, "recent": False}), [], "a run of yesterday")

    def test_the_minutes_before(self):
        m = Mill(soon=2)
        m.start(1)
        for left in range(600, 30, -1):
            m.go(0.2, on=True, left=(left, "tool", 5))
        self.assertEqual(m.said, ["T5 in about 2 minutes"])
        m.go(60, on=True, change=5)
        for left in range(100, 0, -1):
            m.go(0.2, on=True, left=(left, "stop", 90))
        self.assertEqual(m.said[1:], ["Put in T5, 3/8 end mill"], "less than that from the start: nothing before")
        for left in (200, 119, 140, 170, 119):              # an estimate that goes to and fro
            m.go(1, on=True, left=(left, "end", 0))
        self.assertEqual(m.said[2:], ["PLATE is done in about 2 minutes", "PLATE is done in about 2 minutes"][:len(m.said) - 2])
        self.assertLessEqual(len(m.said), 4)
        m2 = Mill()
        m2.start(1)
        m2.go(9, on=True, left=(500, "tool", 5))
        self.assertEqual(m2.go(9, on=True, left=(60, "tool", 5)), [], "nobody asked for it")

    def test_linuxcnc_is_gone(self):
        m = Mill()
        m.start()
        self.assertEqual(m.go(5, linked=False), [], "a moment without a word")
        m.go(5, on=True)
        self.assertEqual(m.go(600, linked=False), ["The console has lost the machine while PLATE was running. Look at it"])
        self.assertEqual(m.end("lost"), [], "the same thing")
        self.assertEqual(Mill().go(600, linked=False), [], "nothing was running")

    def test_the_console_is_started_again(self):
        m = Mill()
        m.start()
        self.assertEqual(len(m.go(60, on=True, change=5)), 1)
        kept = Watch(told=m.w.told, stands=m.w.stands, closed=m.w.closed)
        again = Mill(watch=kept)
        again.run = m.run
        self.assertEqual((again.go(600, on=True, change=5), again.w.stands), ([], "wait"), "it waits for the same tool: that was called")
        same = Mill(watch=kept)
        same.run = m.run
        self.assertEqual(same.go(5, on=True, change=5, line=90), ["Put in T5, 3/8 end mill"], "the same tool, further on in the program")
        another = Mill(watch=kept)
        another.run = m.run
        self.assertEqual(another.go(5, on=True, change=7), ["Put in T7, 3/8 end mill"], "for another one by now")
        for at in ({"on": True}, {"run": 0}):
            gone = Mill(watch=kept)
            gone.run = m.run
            self.assertEqual((gone.go(5, **at), gone.w.stands, gone.w.told), ([], "", ""), at)

    def test_it_ended_while_the_console_was_off(self):
        row = {"id": RUN, "ended": "lost", "tool": 3, "cut": 5}
        m = Mill()
        self.assertEqual(m.idle(60, ended={**row, "recent": True}), ["PLATE has ended while the console was off. Look at how"])
        self.assertEqual(Mill(watch=Watch(closed=m.w.closed, stands="end")).idle(60, ended={**row, "recent": True}), [], "once")
        self.assertEqual(Mill().idle(60, ended={**row, "recent": False}), [], "that was yesterday")

    def test_in_words(self):
        self.assertEqual([alerts.long_time(v) for v in (0, 0.5, 1, 24.4, 24.5, 89.6, 119.7)], ["1 seconds", "30 seconds", "1 minute", "24 minutes", "25 minutes", "90 minutes", "2 h 0 min"])


class Recorded(unittest.TestCase):
    """What the console saw of whole runs on LinuxCNC (tests/linuxcnc/run-calls-check.sh), once more"""

    def test_the_same_calls(self):
        kept = json.loads((folders.REPO / "tests/test-data/alerts_runs.json").read_text(encoding="utf-8"))
        want = {"whole": ["tool", "stop", "clamps", "done"], "by_hand": [], "e_stop": ["estop", "estop"], "power": ["fault"], "fault": ["fault"], "restart": ["tool", "stop", "stop", "fault"], "optional": ["done", "stop", "done"]}
        tools = {1: "1/8 end mill", 5: "3/8 end mill", 12: "13/16 end mill"}
        self.assertLessEqual(set(want), set(kept["runs"]))
        with mock.patch.object(alerts, "GRACE", kept["grace"]):
            for name, looks in kept["runs"].items():
                w, calls = Watch(), []
                for i, one in enumerate(looks):
                    if one["first"]:
                        w = Watch(told=w.told, stands=w.stands, closed=w.closed)
                    at = {**one["at"], "pressed": tuple(one["at"].get("pressed", ()))}
                    until = looks[i + 1]["at"]["t"] if i + 1 < len(looks) and not looks[i + 1]["first"] else at["t"] + 0.1
                    while at["t"] < until - 0.01:           # (only what changed was written down)
                        w, got = look(w, Moment(**at), 0, lambda n: f"T{n}, {tools[n]}")
                        calls += got
                        at = {**at, "t": at["t"] + 0.05, "pressed": ()}
                said = [c["text"] for one in looks for c in one["calls"] if c["kind"] != "soon"]        # (how far it was is not written down)
                self.assertEqual([c.text for c in calls], said, name)
                if name in want:
                    self.assertEqual([c.kind for c in calls], want[name], name)


NGC = "G17 G40 G80 G90 G94\nG20\nT7 M6 G43 H7\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F600\nG1 X2.2\nG0 Z0.1\nT2 M6 G43 H2\nS3000 M3\nG0 X2 Y1\nG1 Z-0.2 F600\nG1 X3.2\nG0 Z0.1\nM5\n(MSG, PUT CLAMPS AT THE SECOND PLACES)\nM0\nM3\nG0 X2\nG1 X3 F600\nM30\n"


class Phone(http.server.ThreadingHTTPServer):
    """an address of the shop's own. how: what it does with a call"""
    daemon_threads = True

    def __init__(self, test: unittest.TestCase, how=200):
        self.got, self.how = [], how
        super().__init__(("127.0.0.1", 0), self.Take)
        threading.Thread(target=self.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()
        test.addCleanup(self.server_close)
        test.addCleanup(self.shutdown)
        self.url = f"http://127.0.0.1:{self.server_address[1]}/my-secret-topic"

    class Take(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"])).decode("utf-8")
            self.server.got.append((self.path, self.headers["Content-Type"], body))
            how = self.server.how
            if how == "dribble":
                with contextlib.suppress(OSError):
                    self.wfile.write(b"HTTP/1.1 ")
                    for _ in range(100):
                        self.wfile.write(b"a")
                        time.sleep(0.05)
                return
            if how == "silent":
                time.sleep(3)
                return
            self.send_response(how)
            if 300 <= how < 400:
                self.send_header("Location", self.server.url + "/else")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *_a):
            pass


def free_port() -> int:
    with socket.socket() as q:
        q.bind(("127.0.0.1", 0))
        return q.getsockname()[1]


class Address(unittest.TestCase):
    def test_what_is_one(self):
        for good in ("https://ntfy.example/mill", "http://192.0.2.5:8123/api/webhook/abc-def", "HTTPS://a.example/x?auth=1", "http://[::1]:80/", "http://house"):
            self.assertEqual(alerts.read_address(f"  {good} "), (good, ""), good)
        for bad in (None, "", 5, "ntfy.example/mill", "ftp://a.example", "file:///etc/passwd", "javascript:alert(1)", "http://", "http:///x", "http://me:word" + "@a.example/", "http://a b", "http://a\n.example", "http://a.example/\r\nX: 1",
                    "http://a.example:0/", "http://a.example:99999/", "https://ä.example/", "http://a.example/" + "x" * 3000, "gopher://a.example"):
            self.assertEqual(alerts.read_address(bad)[0], "", bad)
            self.assertTrue(alerts.read_address(bad)[1])

    def test_plain_text_and_json(self):
        p = Phone(self)
        self.assertEqual(alerts.post(p.url + "?auth=1", "text", "Put in T5,\n 3/8 end\x07 mill \u00d8", "tool"), ("", False))
        self.assertEqual(p.got.pop(), ("/my-secret-topic?auth=1", "text/plain; charset=utf-8", "Put in T5, 3/8 end mill \u00d8"))
        alerts.post(p.url, "json", "PLATE is done", "done")
        self.assertEqual((p.got[0][1], json.loads(p.got[0][2])), ("application/json", {"message": "PLATE is done", "text": "PLATE is done", "content": "PLATE is done", "kind": "done"}))
        alerts.post(p.url, "text", "x" * 5000, "done")
        self.assertEqual(len(p.got[-1][2]), alerts.LONGEST)

    def test_what_went_wrong(self):
        p = Phone(self)
        for how, again in ((301, False), (307, False), (401, False), (404, False), (429, False), (500, True), (503, True)):
            p.how, n = how, len(p.got)
            why, more = alerts.post(p.url, "text", "x", "done")
            self.assertTrue(why)
            self.assertEqual((more, len(p.got) - n), (again, 1), f"{how}: a redirect is not followed")
            self.assertNotIn("secret", why)
        self.assertEqual(alerts.post(f"http://127.0.0.1:{free_port()}/", "text", "x", "done"), ("nothing answers there", True))
        self.assertEqual(alerts.post(p.url.replace("http:", "https:"), "text", "x", "done")[0], "no secure connection came about")

    def test_it_is_not_waited_for_long(self):
        with mock.patch.multiple(alerts, MOST_WAIT=0.4, MOST_ALL=0.8):
            for how in ("silent", "dribble"):
                t = time.monotonic()
                self.assertEqual(alerts.post(Phone(self, how).url, "text", "x", "done"), ("no answer in time", True), how)
                self.assertLess(time.monotonic() - t, 2, how)

    def test_one_try_and_one_more_and_the_next_one_goes_out(self):
        with mock.patch.multiple(alerts, MOST_WAIT=0.4, MOST_ALL=0.8, AGAIN=0.05):
            p, told = Phone(self, 500), []
            s = alerts.Sender(told.append)
            hook = {"url": p.url, "way": "text"}
            t = time.monotonic()
            self.assertTrue(s.send(hook, "one", "done") and s.send({"url": f"http://127.0.0.1:{free_port()}/", "way": "text"}, "nowhere", "done"))
            self.assertLess(time.monotonic() - t, 1, "nobody waits for it")
            self.until(lambda: len(told) == 2)
            p.how = 200
            s.send(hook, "two", "done")
            self.until(lambda: len(told) == 3)
        self.assertEqual([q[2] for q in p.got], ["one", "one", "two"])
        self.assertEqual(told, ["it answered with error 500", "nothing answers there", ""])

    def test_one_that_is_too_old_and_more_than_there_is_room_for(self):
        told = []
        s = alerts.Sender(told.append)
        p = Phone(self)
        s.jobs.put((time.monotonic() - 500, {"url": p.url, "way": "text"}, "late", "tool", None))
        s.send({"url": p.url, "way": "text"}, "now", "tool")
        self.until(lambda: len(told) == 2)
        self.assertEqual((told, [q[2] for q in p.got]), (["it came too late", ""], ["now"]))
        full = alerts.Sender()
        with mock.patch.object(full, "_run", lambda: None):
            self.assertEqual([full.send({}, "x", "tool") for _ in range(21)].count(False), 1)

    def until(self, done, seconds=8):
        end = time.monotonic() + seconds
        while not done():
            self.assertLess(time.monotonic(), end, "never came")
            time.sleep(0.01)


class AheadTests(unittest.TestCase):
    def test_the_stops_of_a_program(self):
        g = "G20\n(M0 is no stop here)\nG1 X1 ; M0\nM0\nN50 M00 (ROOT)\nM1\nM05\nM03 S100\nM30\n(A) M0 (B)\nG1 X1 M60\no<sub> call [1]\nN7G1X1M0\n(MSG, PUT CLAMPS AT THE SECOND PLACES)\nM0\n" + "G1 X1\n" * 400 + "M0\n"
        self.assertEqual(alerts.stops_of(g), ((4, "stop", False), (5, "stop", False), (6, "stop", True), (10, "stop", False), (11, "stop", False), (13, "stop", False), (15, "clamps", False), (416, "stop", False)))

    def test_the_part_is_turned(self):
        self.assertEqual(alerts.stops_of("G1 X1\n(MSG, TURN THE PART OVER FRONT TO BACK)\nM0\n" + "G1 X1\n" * 80 + "M0\n"), ((3, "turn", False), (84, "stop", False)))

    def test_how_far(self):
        be = make_backend(demo=True)
        self.addCleanup(be.close)
        self.assertTrue(be.load_program_text(NGC, name="A.ngc")[0])
        i = be.program_info()
        a = alerts.ahead_of(3, i["segments"], i["gcode"], [(3, 7), (10, 2), (11, 2)], [1.0] * len(i["segments"]))
        self.assertEqual([q[1:] for q in a.waits], [("tool", 7, False), ("tool", 2, False), ("clamps", 18, False), ("end", 0, False)], "a tool that is in is not asked for")
        self.assertEqual(len(a.at), len(i["segments"]) + 1)
        self.assertTrue(all(q >= p for p, q in zip(a.at, a.at[1:])))

    def test_a_long_program_does_not_take_long(self):
        g = NGC + "G1 X1.23456 Y2.34567 Z-0.12345\n" * 300_000
        t = time.monotonic()
        alerts.stops_of(g)
        self.assertLess(time.monotonic() - t, 3)


class ServiceTests(unittest.TestCase):
    """The mock machine cuts, and the console's own tick calls."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.files = Path(self.dir.name) / "alerts.json", Path(self.dir.name) / "called.json"
        self.be = make_backend(demo=True)
        for p in (mock.patch.object(alerts, "GRACE", 0.6), mock.patch.object(alerts, "SETTLE", 0.1), mock.patch.object(alerts, "AGAIN", 0.05)):
            p.start()
            self.addCleanup(p.stop)
        self.console()
        self.phone = Phone(self)
        self.assertTrue(self.svc.alerts.action({"action": "address", "url": self.phone.url})["ok"])
        self.assertTrue(self.be.load_program_text(NGC, name="PLATE.ngc")[0])
        self.addCleanup(lambda: self.svc.stop())
        self.calls = []

    def console(self, **kw):
        self.svc = server.WebConsole(self.be, **kw)
        self.svc.runs = RunLog(Path(self.dir.name) / "runs.jsonl", sim=True)
        self.svc.alerts.keep(*self.files)

    def until(self, done, seconds=15):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            self.svc.tick_once()
            s = json.loads(self.svc._state_json)
            if s["call"] and (not self.calls or self.calls[-1]["n"] != s["call"]["n"]):
                self.calls.append(s["call"])
            if done(s):
                return s
            time.sleep(0.01)
        self.fail(f"never came: {s['interp']} {s['line']} {s['call']}")

    def wait(self, seconds):
        end = time.monotonic() + seconds
        self.until(lambda s: time.monotonic() > end)

    def start(self):
        self.svc.tick_once()
        r = self.svc.command("cycle_start", {"prog_version": self.be.program_version(), "tools": True})
        self.assertTrue(r["ok"], r)

    def go_on(self):
        self.assertTrue(self.svc.command("cycle_start", {"resume": True})["ok"])

    def change(self, tool):
        self.until(lambda s: s["tool_change"] and s["tool_change_number"] == tool)
        self.go_on()

    def said(self):
        time.sleep(0.1)
        return [q[2] for q in self.phone.got]

    def test_the_whole_way(self):
        self.start()
        self.change(7)
        s = self.until(lambda s: s["call"])
        self.assertEqual((s["call"]["kind"], s["call"]["text"][:12], s["tool_change_number"]), ("tool", "Put in T2, 3", 2))
        self.wait(1)
        self.go_on()
        self.until(lambda s: not s["call"])
        s = self.until(lambda s: s["call"])
        self.assertEqual((s["call"]["text"], s["paused"]), ("Move the clamps, PLATE waits for it", True))
        self.go_on()
        s = self.until(lambda s: s["call"] and s["call"]["kind"] == "done")
        self.wait(0.5)
        self.assertRegex(s["call"]["text"], r"^PLATE is done, \d seconds?$")
        self.assertEqual(self.said(), [c["text"] for c in self.calls])
        self.assertEqual([c["kind"] for c in self.calls], ["tool", "clamps", "done"])
        self.assertTrue(self.svc.alerts.action({"action": "seen", "n": s["call"]["n"]})["ok"])
        self.until(lambda s: not s["call"])
        self.wait(0.5)
        self.assertEqual(len(self.said()), 3)

    def test_in_the_air_it_calls_as_well(self):
        self.svc.tick_once()
        r = self.svc.command("cycle_start", {"prog_version": self.be.program_version(), "tools": True, "air": 1.0})
        self.assertTrue(r["ok"], r)
        self.change(7)
        self.assertEqual(self.until(lambda s: s["call"])["call"]["text"][:12], "Put in T2, 3")
        self.wait(0.3)
        self.go_on()
        self.assertEqual(self.until(lambda s: s["call"] and s["paused"])["call"]["text"], "Move the clamps, PLATE waits for it")
        self.go_on()
        self.assertEqual(self.until(lambda s: s["call"] and s["call"]["kind"] == "done")["call"]["text"], "PLATE went through in the air. Nothing is cut yet")
        self.until(lambda s: not s["air"]["h"])
        self.wait(0.8)
        self.assertEqual([c["kind"] for c in self.calls], ["tool", "clamps", "done"])
        self.calls.clear()
        self.start()                                # and then for real
        self.change(7)
        self.until(lambda s: s["call"] and s["tool_change"])
        self.go_on()
        self.until(lambda s: s["call"] and s["paused"])
        self.go_on()
        self.assertRegex(self.until(lambda s: s["call"] and s["call"]["kind"] == "done")["call"]["text"], r"^PLATE is done, ")

    def test_somebody_else_saw_an_older_one(self):
        self.start()
        self.change(7)
        s = self.until(lambda s: s["call"])
        self.svc.alerts.action({"action": "seen", "n": s["call"]["n"] - 1})
        self.wait(0.3)
        self.assertEqual(json.loads(self.svc._state_json)["call"], s["call"])

    def test_stop_reset_and_simulate_are_no_calls(self):
        self.start()
        self.change(7)
        self.until(lambda s: s["ngc_line"] >= 8)
        self.svc.command("motion_stop")
        self.wait(1.2)
        self.svc.command("reset")
        self.wait(1)
        self.assertTrue(self.svc.command("simulate", True)["ok"])
        self.svc.command("cycle_start")
        self.wait(0.6)
        self.svc.command("reset")
        self.svc.command("simulate", False)
        self.assertTrue(self.svc.mdi_action({"action": "run", "cmd": "G0 X1.25"})["ok"])
        self.wait(1)
        self.assertEqual((self.calls, self.said()), ([], []))

    def test_reset_is_known_before_the_machine_stands_still(self):
        """a run given up at its first tool, where the one before it ended, is not finished"""
        self.start()
        self.until(lambda s: s["tool_change"])
        seen = []
        self.be.stop_now = lambda kind, axes: seen.append((kind, self.svc.runs.now["asked"]))
        self.svc.command("reset")
        self.assertEqual(seen, [("abort", "reset")])

    def test_an_e_stop(self):
        self.start()
        self.change(7)
        self.until(lambda s: s["ngc_line"] >= 8)
        self.wait(1.0 if self.svc.runs.now["cut"] < 1 else 0)
        self.svc.command("estop")
        self.until(lambda s: s["call"] and s["call"]["kind"] == "estop")
        self.assertEqual(self.said()[-1], self.calls[-1]["text"])
        self.assertIn("Somebody pressed E-stop on a page while PLATE", self.calls[-1]["text"])

    def test_the_consoles_own_restart(self):
        self.start()
        self.change(7)
        was = self.until(lambda s: s["call"])["call"]
        for _ in range(2):
            self.svc.stop()
            self.console(attach=True)
            self.wait(1)
            self.assertEqual((json.loads(self.svc._state_json)["call"], len(self.said())), (was, 1), "the same one stands, and it is not sent again")
        self.go_on()
        self.assertEqual(self.until(lambda s: s["call"] and s["call"]["n"] != was["n"])["call"]["kind"], "clamps")
        self.go_on()
        self.until(lambda s: s["call"] and s["call"]["kind"] == "done")
        self.assertEqual(len(self.said()), 3)
        self.svc.stop()
        self.console(attach=True)
        self.wait(0.5)
        self.assertEqual((json.loads(self.svc._state_json)["call"]["kind"], len(self.said())), ("done", 3))

    def test_started_again_and_the_text_of_the_program_is_gone(self):
        self.start()
        self.change(7)
        self.until(lambda s: s["tool_change_number"] == 2)
        self.svc.stop()
        self.console(attach=True)
        self.svc.alerts._ahead = alerts.Ahead(self.be.program_version())
        self.go_on()
        self.assertEqual(self.until(lambda s: s["call"] and s["paused"])["call"]["text"], "PLATE stands still and waits for you")

    def test_an_address_that_does_not_answer_holds_up_nothing(self):
        self.phone.how = "silent"
        with mock.patch.multiple(alerts, MOST_WAIT=2.0, MOST_ALL=4.0):
            self.start()
            self.change(7)
            self.until(lambda s: s["call"])
            worst, end = 0.0, time.monotonic() + 0.8
            while time.monotonic() < end:
                t = time.monotonic()
                self.svc.tick_once()
                worst = max(worst, time.monotonic() - t)
            self.assertLess(worst, 0.4)
            self.until(lambda s: self.svc.alerts.last, 10)
            self.assertEqual((self.svc.alerts.last["ok"], self.svc.alerts.last["why"]), (False, "no answer in time"))

    def test_the_minutes_before(self):
        self.assertEqual(self.svc.alerts.said(True)["soon"], 0)
        for bad in (3, "2", True, None, -1):
            self.assertFalse(self.svc.alerts.action({"action": "soon", "minutes": bad})["ok"], bad)
        self.assertTrue(self.svc.alerts.action({"action": "soon", "minutes": 2})["ok"])
        # 40 in at 10 in/min: 4 minutes, and it is run through quickly by putting the clock on
        self.assertTrue(self.be.load_program_text("G20 G90\nT7 M6\nG0 X0 Y0 Z0\nG1 X10 F10\nG1 X0\nG1 X10\nG1 X0\nT2 M6\nG1 X1\nM30\n", name="LONG.ngc")[0])
        self.start()
        self.change(7)
        self.until(lambda s: s["ngc_line"] >= 4)
        self.assertGreater(self.svc.alerts._left(self.be.poll(), self.until(lambda s: self.svc.alerts._ahead.version == self.be.program_version()) and self.svc.alerts._ahead, self.svc.runs.now, False)[0], 220)
        self.wait(0.3)
        self.be._play_seg_idx, self.be._play_seg_t = 3, 0.05          # (the way there was 2 minutes)
        self.svc._live.idx, self.svc._live.frac = 3, 0.04
        self.svc.runs.now["cut"] += 120
        self.assertEqual(self.until(lambda s: s["call"])["call"]["text"], "T2 in about 2 minutes")

    def test_the_files(self):
        settings, memory = self.files
        self.assertEqual(stat.S_IMODE(os.stat(settings).st_mode), 0o600)
        self.assertIn("my-secret-topic", settings.read_text())
        self.svc.alerts.action({"action": "soon", "minutes": 5})
        self.svc.stop()
        self.console(attach=True)
        self.assertEqual(self.svc.alerts.said(True), {"soon": 5, "set": True, "can": "", "host": "127.0.0.1", "way": "text", "last": None})
        self.assertTrue(self.svc.alerts.action({"action": "address", "url": ""})["ok"])
        self.assertNotIn("my-secret-topic", settings.read_text())
        for text in ("", "[]", '{"%s": 5}' % self.svc.alerts._table(), '{"%s": {"url": "file:///etc/passwd", "soon": "x"}}' % self.svc.alerts._table()):
            settings.write_text(text)
            memory.write_text(text)
            self.svc.alerts.keep(settings, memory)
            self.assertEqual((self.svc.alerts.said(True)["set"], self.svc.alerts.said(True)["soon"], self.svc.alerts.call), (False, 0, None), text)
        self.assertEqual(self.svc.alerts.action({"action": "address", "url": self.phone.url})["ok"], True)
        with mock.patch.object(alerts.Alerts, "_write", side_effect=OSError(28, "No space left on device")):
            r = self.svc.alerts.action({"action": "address", "url": "http://127.0.0.1/other"})
        self.assertEqual((r["ok"], r["message"]), (False, "Not kept: No space left on device"))

    def test_nothing_is_preset(self):
        svc = server.WebConsole(make_backend(demo=True))
        self.addCleanup(svc.stop)
        self.assertEqual(svc.alerts.said(True), {"soon": 0, "set": False, "can": ""})
        self.assertFalse(svc.alerts.action({"action": "try"})["ok"])
        self.assertIsNone(svc.alerts.sender._thread)

    def test_the_online_copys_python_has_no_ssl(self):
        code = f"import sys; sys.modules['ssl'] = None; sys.path[:0] = {sys.path!r}; import alerts; print(alerts.ssl, alerts.read_address('https://a.example')[1])"
        self.assertEqual(subprocess.run([sys.executable, "-B", "-c", code], capture_output=True, text=True).stdout, "None \n")

    def test_the_online_copy_says_that_it_takes_a_machine(self):
        with mock.patch.object(alerts.sys, "platform", "emscripten"):
            self.svc.alerts._kept = {}
            r = self.svc.alerts.action({"action": "address", "url": self.phone.url})
            self.assertFalse(r["ok"])
            self.assertIn("console at a machine", r["message"])


class WhoMay(unittest.TestCase):
    """Who only looks gets nothing of the address and changes nothing."""

    def setUp(self):
        self.svc = server.WebConsole(make_backend(demo=True))
        self.addCleanup(self.svc.stop)
        self.phone = Phone(self)
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)

    def serve(self, real: bool, word: str = ""):
        who = login.Login(self.svc.backend, Path(self.dir.name) / "login.json")
        who.hardware.there = lambda: real
        if word:
            with mock.patch.dict(login.COST, {"n": 1 << 14, "p": 1}):
                who.change(run=login._record(word))
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.svc, who))
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        self.port = srv.server_address[1]

    def ask(self, method, path, body=None, cookie=""):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        c.request(method, path, json.dumps(body) if body is not None else None, {"Content-Type": "application/json", "Cookie": cookie})
        r = c.getresponse()
        got = r.status, r.read().decode(), (r.getheader("Set-Cookie") or "").split(";")[0]
        c.close()
        return got

    def test_over_http(self):
        self.serve(True, "four short words")
        cookie = self.ask("POST", "/api/login", {"action": "login", "password": "four short words"})[2]
        self.assertTrue(cookie)
        said = io.StringIO()
        with contextlib.redirect_stderr(said), contextlib.redirect_stdout(said):
            code, text, _ = self.ask("POST", "/api/alerts", {"action": "address", "url": self.phone.url}, cookie)
            self.assertEqual((code, json.loads(text)["alerts"]["host"]), (200, "127.0.0.1"))
            self.assertTrue(json.loads(self.ask("POST", "/api/alerts", {"action": "try"}, cookie)[1])["ok"])
            self.assertIn('"host"', self.ask("GET", "/api/alerts", cookie=cookie)[1])
            code, text, _ = self.ask("GET", "/api/alerts")
            self.assertEqual((code, json.loads(text)), (200, {"soon": 0, "set": True, "can": ""}))
            for req in ({"action": "address", "url": ""}, {"action": "address", "url": "http://127.0.0.1/mine"}, {"action": "soon", "minutes": 5}, {"action": "try"}, {"action": "seen", "n": 1}):
                self.assertEqual(self.ask("POST", "/api/alerts", req)[0], 401, req)
            everything = "".join(self.ask("GET", p, cookie=cookie)[1] for p in ("/api/alerts", "/api/status", "/api/setup", "/api/runs", "/api/tools", "/api/shop"))
            self.svc.tick_once()
        for text in (everything, self.svc._state_json, said.getvalue()):
            self.assertNotIn("my-secret-topic", text)
        self.assertEqual(len(self.phone.got), 1)

    def test_a_real_machine_without_a_password(self):
        self.serve(True)
        self.assertEqual((self.ask("GET", "/api/alerts")[0], self.ask("POST", "/api/alerts", {"action": "address", "url": self.phone.url})[0]), (200, 401))

    def test_a_simulator_asks_nothing(self):
        self.serve(False)
        self.assertTrue(json.loads(self.ask("POST", "/api/alerts", {"action": "address", "url": self.phone.url, "way": "json"})[1])["ok"])


if __name__ == "__main__":
    unittest.main()
