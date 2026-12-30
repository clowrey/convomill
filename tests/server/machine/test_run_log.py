"""The run log: what counts as a run, how it ended, and that nothing of it gets lost."""
from __future__ import annotations

import http.client
import json
import sys
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import run_log  # noqa: E402
import server  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402
from run_log import Look, RunLog, is_simulator  # noqa: E402

SAID = {"program": "BRACKET.ngc", "mark": "abc", "from": 0, "plan": 10.0}


class Clock:
    """Runs a log through made-up time, five looks a second."""

    def __init__(self, log: RunLog, wall: float = 1_800_000_000.0):
        self.log, self.t, self.wall, self.said = log, 100.0, wall, dict(SAID)

    def go(self, seconds: float, **at) -> None:
        for _ in range(max(1, round(seconds * 5))):
            self.log.look(self.t, Look(**{"on": True, "tool": 7, "line": 40, "ngc": 40, "file": "BRACKET.ngc", **at}), lambda: self.said, self.wall)
            self.t += 0.2
            self.wall += 0.2

    def idle(self, seconds: float = 1.0, **at) -> None:
        self.go(seconds, on=False, **at)


class RunLogTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.file = Path(self.dir.name) / "programs" / ".runs.jsonl"

    def test_a_run_from_start_to_end(self):
        log = RunLog(self.file)
        c = Clock(log)
        c.idle(3)
        self.assertEqual((log.newest(), log.version), ([], 0))
        c.go(6, change=7)                      # it asks for T7
        c.go(60, feed=100)
        c.go(20, held=True)
        c.go(180, feed=130, speed=112)
        c.go(30, cutting=False, feed=130)      # rapid moves say nothing about a feed
        c.go(12, change=3)
        c.go(60, tool=3, line=90, ngc=95, over=True)
        c.idle()
        [r] = log.newest()
        self.assertEqual((r["program"], r["mark"], r["ended"], r["line"], r["ngc"], r["tool"], r["plan"]), ("BRACKET.ngc", "abc", "finished", 90, 95, 3, 10.0))
        self.assertAlmostEqual(r["cut"], 330 / 60, delta=0.02)
        self.assertAlmostEqual(r["held"], 38 / 60, delta=0.02)
        self.assertAlmostEqual(r["waited"], 18 / 60, delta=0.02)
        self.assertEqual([t["t"] for t in r["tools"]], [7, 3])
        t7 = r["tools"][0]
        self.assertAlmostEqual(t7["min"], 4.5, delta=0.02)
        self.assertAlmostEqual(t7["cut"], 4.0, delta=0.02)
        self.assertEqual(t7["feed"], [122, 130, 0.75])
        self.assertEqual(t7["speed"], [109, 112, 0.75])
        self.assertEqual([n for n, _ in r["changes"]], [7, 3])
        self.assertAlmostEqual(r["changes"][1][1], 0.2, delta=0.01)
        self.assertNotIn("sim", r)
        self.assertEqual(json.loads(self.file.read_text()), r)
        self.assertEqual([p.name for p in self.file.parent.iterdir() if "now" in p.name or "new" in p.name], [])

    def test_how_it_ended(self):
        for at, how in (({}, "stopped"), ({"estop": True}, "estop"), ({"power": False}, "off")):
            log = RunLog()
            c = Clock(log)
            c.go(30)
            c.idle(0.2)                        # LinuxCNC may say that it stands still before it says why
            c.idle(1, **at)
            self.assertEqual((log.newest()[0]["ended"], log.newest()[0]["line"]), (how, 40))
        log = RunLog()
        c = Clock(log)
        c.go(30, over=True)
        c.idle(0.2)
        c.idle(1, estop=True)                  # after its end: that was somebody going home
        self.assertEqual(log.newest()[0]["ended"], "finished")

    def test_where_it_is_on_its_path_is_not_always_known(self):
        for why, at, how in (("", {}, "finished"), ("reset", {}, "stopped"), ("", {"estop": True}, "finished")):
            log = RunLog()
            c = Clock(log)
            c.go(30, there=True)
            log.ask(why)
            c.idle(0.2)
            c.idle(1, **at)
            self.assertEqual(log.newest()[0]["ended"], how)
        log = RunLog(self.file)                # but a console that did not see the end does not guess
        c = Clock(log)
        c.go(30, there=True)
        log.close()
        c.log = RunLog(self.file)
        c.idle()
        self.assertEqual(c.log.newest()[0]["ended"], "lost")

    def test_an_error_at_its_last_move_is_no_good_end(self):
        for first, then, how in ((1, 1, "stopped"), (0, 1, "stopped"), (0, 0, "finished")):
            log = RunLog()
            c = Clock(log)
            c.go(30)
            c.go(0.4, over=True, there=True, faults=first)
            c.idle(1, faults=then, there=True)
            self.assertEqual(log.newest()[0]["ended"], how)
        log = RunLog()                         # one long before says nothing
        c = Clock(log)
        c.go(30, faults=1)
        c.go(30, faults=2)
        c.go(30, faults=2, over=True)
        c.idle(1, faults=2)
        self.assertEqual(log.newest()[0]["ended"], "finished")

    def test_an_override_that_was_only_tried_is_not_the_one_it_settled_on(self):
        log = RunLog()
        c = Clock(log)
        c.go(20)
        c.go(40, feed=120)
        c.go(2, feed=60)
        c.go(1, over=True, feed=60)
        c.idle()
        self.assertEqual(log.newest()[0]["tools"][0]["feed"][1], 120)

    def test_one_that_is_ended_to_measure_a_tool_goes_on(self):
        log = RunLog(self.file)
        c = Clock(log)
        c.go(60)
        c.go(10, change=3, ngc=50)
        log.ask("measure", 3)
        c.idle(1, tool=3)
        self.assertEqual([(r["ended"], r["tool"], r["ngc"]) for r in log.newest()], [("stopped", 3, 50)])      # should nobody go on with it
        log = RunLog(self.file)                # not even a console that is started again loses it
        c.log, c.t = log, 5.0
        c.wall += 100
        c.said = {**SAID, "from": 50, "from_tool": 3, "plan": 4}
        c.go(30, tool=3)
        self.assertEqual(log.newest(), [])
        c.go(30, tool=3, over=True)
        c.idle()
        [r] = log.newest()
        self.assertEqual((r["ended"], r["plan"], r["from"]), ("finished", 10.0, 0))
        self.assertAlmostEqual(r["cut"], 2, delta=0.02)
        self.assertAlmostEqual(r["changes"][0][1], 111 / 60, delta=0.03)

    def test_one_that_was_to_end_and_did_not(self):
        log = RunLog()
        c = Clock(log)
        c.go(60)
        log.ask("measure", 3)
        c.go(60, over=True)
        c.idle()
        self.assertEqual([r["ended"] for r in log.newest()], ["finished"])
        self.assertIsNone(log.before)

    def test_another_start_after_that_is_another_run(self):
        log = RunLog()
        c = Clock(log)
        c.go(60)
        c.go(10, change=3)
        log.ask("measure", 3)
        c.idle()
        c.go(60, over=True)
        c.idle()
        self.assertEqual([r["ended"] for r in log.newest()], ["finished", "stopped"])

    def test_a_console_started_again_in_the_middle(self):
        log = RunLog(self.file)
        c = Clock(log)
        c.go(60)
        log.close()
        c.wall += 30
        c.log, c.t = RunLog(self.file), 3.0
        self.assertTrue(c.log.waiting)
        c.go(30)
        self.assertTrue(c.log.taken_up)
        c.go(1, over=True)
        c.idle()
        [r] = c.log.newest()
        self.assertEqual((r["ended"], r["start"]), ("finished", 1_800_000_000))
        self.assertAlmostEqual(r["cut"], 2.02, delta=0.03)
        self.assertEqual(RunLog(self.file).newest(), [r])

    def test_a_console_that_finds_it_ended(self):
        c = Clock(RunLog(self.file))
        c.go(60)
        c.log.close()
        c.wall += 600
        c.log = RunLog(self.file)
        c.idle()
        [r] = c.log.newest()
        self.assertEqual((r["ended"], r["line"], r["tool"]), ("lost", 40, 7))
        self.assertEqual(r["end"] - r["start"], 59)
        self.assertFalse(RunLog(self.file).waiting)
        c.go(60, file="OTHER.ngc", over=True)          # and one that runs something else by now
        c.log.close()
        c.log = RunLog(self.file)
        c.go(5)
        c.idle()
        self.assertEqual([r["ended"] for r in c.log.newest()], ["stopped", "finished", "lost"])

    def test_the_file(self):
        self.file.parent.mkdir()
        row = {"id": 1, "program": "A.ngc", "ended": "finished", "tools": [{"t": 7, "feed": [130, 130, 1], "speed": [100, 100, 0]}]}
        lines = [json.dumps({**row, "id": n}) for n in range(1, run_log.KEEP + 20)]
        self.file.write_text("\n".join(["{half a li", "[]", *lines]) + '\n{"id": "x"}\n')
        log = RunLog(self.file)
        self.assertEqual(len(log.newest()), run_log.KEEP + 19)
        c = Clock(log)
        c.go(60, over=True)
        c.idle()
        self.assertEqual((len(log.newest()), log.newest()[1]["id"]), (run_log.KEEP, run_log.KEEP + 19))
        self.assertEqual(len(self.file.read_text().splitlines()), run_log.KEEP)
        self.assertEqual([r["program"] for r in log.newest("bracket.DP")], ["BRACKET.ngc"])
        # answers, and another console that writes to the same file
        other = RunLog(self.file)
        self.assertTrue(other.said(300, 7, "no"))
        self.assertFalse(other.said(300, 9, "no") or other.said(300, 7, "perhaps") or other.said(7, 7, "no") or other.said(None, 7, "no"))
        self.assertEqual(next(r for r in log.newest() if r["id"] == 300)["tools"][0]["said"], "no")

    def test_a_place_that_can_not_be_written_to(self):
        self.file.parent.write_text("a file where the folder should be")
        log = RunLog(self.file)
        c = Clock(log)
        c.go(60, over=True)
        c.idle()
        self.assertEqual([r["ended"] for r in log.newest()], ["finished"])

    def test_nothing_is_kept_of_a_start_that_was_taken_back_at_once(self):
        log = RunLog()
        c = Clock(log)
        c.go(0.6)
        c.idle()
        self.assertEqual(log.newest(), [])

    def test_which_configurations_are_simulators(self):
        lc = folders.REPO / "linuxcnc"
        self.assertTrue(is_simulator(folders.REPO / "linuxcnc/practice-machine/practice-machine.ini"))
        for ini in (folders.REPO / "linuxcnc/convomill-ethercat").glob("*.ini"):          # (not in every copy of this)
            self.assertFalse(is_simulator(ini), ini.name)
        self.assertFalse(is_simulator(folders.REPO / "linuxcnc/none.ini") or is_simulator(None))
        own = Path(self.dir.name) / "own.ini"
        for text, sim in (("[EMC]\nMACHINE = Simpson mill\n[HAL]\nHALFILE = mill.hal\n", False), ("[EMC]\nMACHINE = axis\n[HAL]\nHALFILE = core_sim.hal\n", True), ("[HAL]\nHALFILE = LIB:basic_sim.tcl\n", True)):
            own.write_text(text)
            self.assertEqual(is_simulator(own), sim, text)


class ServiceTests(unittest.TestCase):
    """The mock machine cuts, and the console's own tick keeps the log."""
    NGC = "G17 G40 G80 G90 G94\nG20\nT7 M6 G43 H7\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F600\nG1 X2.2\nG0 Z0.1\nT2 M6 G43 H2\nS3000 M3\nG0 X2 Y1\nG1 Z-0.2 F600\nG1 X3.2\nG0 Z0.1\nM30\n"

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.file = Path(self.dir.name) / "runs.jsonl"
        self.be = make_backend(demo=True)
        self.svc = server.WebConsole(self.be)
        self.svc.runs = RunLog(self.file, sim=True)
        self.assertTrue(self.be.load_program_text(self.NGC, name="TWO.ngc")[0])
        self.addCleanup(lambda: self.svc.stop())

    def until(self, done, seconds=15):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            self.svc.tick_once()
            s = json.loads(self.svc._state_json)
            if done(s):
                return s
            time.sleep(0.01)
        self.fail(f"never came: {s['interp']} {s['line']}")

    def start(self, **kw):
        self.svc.tick_once()
        r = self.svc.command("cycle_start", {"prog_version": self.be.program_version(), "tools": True, **kw})
        self.assertTrue(r["ok"], r)

    def ended(self):
        n = self.svc.runs.version
        return self.until(lambda s: s["runs_version"] != n) and self.svc.runs_dict()["runs"]

    def change(self, tool):
        self.until(lambda s: s["tool_change"] and s["tool_change_number"] == tool)
        self.svc.command("cycle_start", {"resume": True})

    def test_the_whole_way(self):
        self.svc.command("feed", 130)
        self.start(plan=0.5)
        self.change(7)
        self.until(lambda s: s["tool_change_number"] == 2)
        time.sleep(0.3)
        self.change(2)
        [r] = self.ended()
        self.assertEqual((r["program"], r["ended"], r["plan"], r["sim"], r["ngc"]), ("TWO.ngc", "finished", 0.5, True, 15))
        self.assertEqual([(t["t"], t["feed"][0]) for t in r["tools"]], [(7, 130), (2, 130)])
        self.assertEqual([n for n, _ in r["changes"]], [7, 2])
        self.assertGreater(r["cut"], 0.015)
        d = self.svc.runs_dict("two.DP")
        self.assertEqual((d["sim"], d["now"]["program"], d["now"]["mark"], len(d["runs"])), (True, "TWO.ngc", r["mark"], 1))
        self.assertEqual(self.svc.runs_dict("three")["runs"], [])
        self.assertTrue(self.svc.runs_action({"action": "said", "id": r["id"], "tool": 7, "as": "no"})["ok"])
        self.assertFalse(self.svc.runs_action({"action": "said", "id": 5, "tool": 7, "as": "no"})["ok"])
        self.assertFalse(self.svc.runs_action({"action": "forget"})["ok"])

    def test_stopped_in_the_middle_and_at_a_change(self):
        self.start()
        self.change(7)
        self.until(lambda s: s["ngc_line"] >= 8)
        time.sleep(0.2)
        self.svc.command("motion_stop")
        self.until(lambda s: s["paused"])
        self.svc.command("reset")
        self.assertEqual([(r["ended"], r["ngc"], r["tool"]) for r in self.ended()], [("stopped", 8, 7)] if self.svc.runs.newest() else [])
        self.start()
        self.until(lambda s: s["tool_change"] and s["tool_change_number"] == 2)
        time.sleep(0.2)
        self.svc.command("reset")
        r = self.ended()[0]
        self.assertEqual((r["ended"], r["tool"], r["ngc"]), ("stopped", 2, 10))       # the line it can be begun at again

    def test_how_far_a_run_came_that_was_given_up(self):
        """The page shows the piece as that left it (cut_to), also one that is loaded later; of a run that came to its end nothing is said."""
        def runs(done):
            """... and puts in each tool that it asks for (one that is in from the run before is not asked for)"""
            return self.until(lambda s: (s["tool_change"] and self.svc.command("cycle_start", {"resume": True}) and False) or done(s))
        self.svc.tick_once()
        self.assertIsNone(json.loads(self.svc._state_json)["cut_to"])
        for how in ("reset", "estop"):
            self.start()
            s = runs(lambda s: s["ngc_line"] >= 8 and s["live_seg"]["t"] > 0.2)
            self.assertIsNone(s["cut_to"])
            self.svc.command(how)
            seen = []
            self.until(lambda s: s["interp"] == "IDLE" and (seen.append(s["cut_to"]) or len(seen) > 60))          # (from the first word on, and it stays)
            self.assertEqual([c for c in seen if c != seen[0]], [])
            self.assertGreaterEqual((seen[0]["idx"], seen[0]["t"]), (s["live_seg"]["idx"], s["live_seg"]["t"]))
            self.assertEqual((seen[0]["version"], seen[0]["turn"], self.be.program_info()["segments"][seen[0]["idx"]].line), (s["prog_version"], None, 8))
            if how == "estop":
                self.svc.command("estop")
                self.svc.command("power")
        # a move that is typed in changes nothing of that
        self.svc.mdi_action({"action": "run", "cmd": "G0 X3.2 Y1"})
        for _ in range(60):
            self.svc.tick_once()
            time.sleep(0.01)
        self.assertEqual(json.loads(self.svc._state_json)["cut_to"], seen[0])
        # the next one runs to its end
        self.start()
        runs(lambda s: s["ngc_line"] >= 13)
        self.assertIsNone(self.until(lambda s: s["interp"] == "IDLE")["cut_to"])
        for _ in range(60):
            self.svc.tick_once()
            self.assertIsNone(json.loads(self.svc._state_json)["cut_to"])
            time.sleep(0.01)
        # and another program was never cut
        self.start()
        runs(lambda s: s["ngc_line"] >= 6)
        self.svc.command("reset")
        self.until(lambda s: s["cut_to"])
        self.assertTrue(self.be.load_program_text(self.NGC, name="THREE.ngc")[0])
        self.assertIsNone(self.until(lambda s: s["prog_version"] == self.be.program_version())["cut_to"])

    def test_an_e_stop(self):
        self.start()
        self.change(7)
        self.until(lambda s: s["ngc_line"] >= 8)
        time.sleep(0.6)
        for _ in range(10):
            self.svc.tick_once()
        self.svc.command("estop")
        r = self.ended()[0]
        self.assertEqual((r["ended"], r["tool"]), ("estop", 7))

    def test_it_has_finished_also_when_its_place_on_the_path_was_lost(self):
        self.svc._live.update = lambda *_a, **_k: 5          # it never gets on
        self.start()
        self.change(7)
        self.until(lambda s: s["tool_change_number"] == 2)
        self.change(2)
        self.assertEqual([r["ended"] for r in self.ended()], ["finished"])

    def test_measuring_a_tool_does_not_end_the_run(self):
        self.start(plan=0.4)
        self.change(7)
        self.until(lambda s: s["tool_change_number"] == 2)
        self.assertTrue(self.svc.setup_action({"action": "tool_stop"})["ok"])
        self.ended()
        self.assertTrue(self.svc.setup_action({"action": "tool_trust", "tool": 2})["ok"])
        self.start(**{"from": 10, "plan": 0.2})
        [r] = [r for r in self.until(lambda s: self.svc.runs.newest() and self.svc.runs.newest()[0]["ended"] == "finished") and self.svc.runs.newest()]
        self.assertEqual((r["from"], r["plan"], [t["t"] for t in r["tools"]], [n for n, _ in r["changes"]]), (0, 0.4, [7, 2], [7, 2]))

    def test_the_consoles_own_restart(self):
        self.start()
        self.change(7)
        self.until(lambda s: s["ngc_line"] >= 8)
        self.svc.stop()
        self.svc = server.WebConsole(self.be, attach=True)
        self.svc.runs = RunLog(self.file, sim=True)
        self.until(lambda s: self.svc.runs.taken_up)
        self.until(lambda s: s["tool_change_number"] == 2)
        self.change(2)
        [r] = self.ended()
        self.assertEqual((r["ended"], r["program"], [t["t"] for t in r["tools"]]), ("finished", "TWO.ngc", [7, 2]))

    def test_what_is_no_run(self):
        self.assertTrue(self.svc.command("simulate", True)["ok"])
        self.svc.command("sim_seek", 0.5)
        self.svc.command("cycle_start")
        for _ in range(20):
            self.svc.tick_once()
            time.sleep(0.01)
        self.svc.command("reset")
        self.svc.command("simulate", False)
        self.assertTrue(self.svc.mdi_action({"action": "run", "cmd": "G0 X1.25"})["ok"])
        for _ in range(60):
            self.svc.tick_once()
            time.sleep(0.01)
        self.assertIsNone(self.svc.runs.now)
        self.assertEqual(self.svc.runs.newest(), [])

    def test_over_http_like_every_other_address(self):
        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.svc))
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()

        def ask(method, path, body=None, **headers):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
            c.request(method, path, body, {"Content-Type": "application/json", **headers})
            r = c.getresponse()
            got = r.status, json.loads(r.read())
            c.close()
            return got
        try:
            code, got = ask("GET", "/api/runs?program=TWO")
            self.assertEqual((code, got["runs"], got["now"]["program"]), (200, [], "TWO.ngc"))
            self.assertEqual(ask("POST", "/api/runs", json.dumps({"action": "said", "id": 1, "tool": 2, "as": "no"}))[1]["ok"], False)
            for bad in ({"Host": "somewhere.example"}, {"Origin": "http://somewhere.example"}):
                self.assertEqual((ask("GET", "/api/runs", **bad)[0], ask("POST", "/api/runs", "{}", **bad)[0]), (403, 403))
            self.assertEqual(ask("POST", "/api/runs", "{}", **{"Content-Type": "text/plain"})[0], 415)
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
