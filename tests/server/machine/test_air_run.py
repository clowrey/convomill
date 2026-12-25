"""Run it in the air (air_run.py): what a program does with heights, how much higher it has to be, and the console's side of it on the mock
machine. On LinuxCNC's own motion it is tried by tests/linuxcnc/run-air-check.sh."""
import dataclasses
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server
import air_run
import login
from air_run import survey
from lcnc_backend import make_backend, parse_gcode_segments

HEAD = "G20 G17 G40 G80 G90 G94\nG54\n"
NGC = HEAD + "T1 M6\nG43 H1\nS2000 M3\nM8\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.25 F60\nG0 Z0.1\nT2 M6\nG43 H2\nG0 X1.2 Y1\nG0 Z0.1\nG1 Z-0.3 F60\nG0 Z0.1\nM30\n"


def look(text, line=0):
    return survey(text, parse_gcode_segments(text), line)


class SurveyTests(unittest.TestCase):
    def test_heights_by_work_offset_and_tool(self):
        s = look(HEAD + "T1 M6\nG43 H1\nG0 X1 Y1\nG0 Z0.5\nG1 Z-0.2 F10\nG55\nG0 Z0.8\nG1 Z-0.4\nG0 Z0.3\nT2 M6\nG43 H2\nG54\nG0 Z1\nG1 Z-0.1\nM30\n")
        self.assertEqual(s["why"], "")
        self.assertAlmostEqual(s["low"], -0.4)
        self.assertEqual({q[:2]: round(q[2], 6) for q in s["spans"]}, {(1, 1): 0.5, (2, 1): 0.8, (1, 2): 1.0})

    def test_only_what_comes_from_a_tool_on(self):
        text = HEAD + "T1 M6\nG43 H1\nG0 Z3\nG1 Z-2 F10\nT2 M6\nG43 H2\nG0 Z1\nG1 Z-0.1\nM30\n"
        s = look(text, 7)
        self.assertAlmostEqual(s["low"], -0.1)
        self.assertEqual([(q[1], round(q[2], 6)) for q in s["spans"]], [(2, 1.0)])

    def test_what_would_not_be_higher_is_found_with_its_line(self):
        for line, says in (("G92 X0 Z1", "G92"), ("g 92 z1", "G92"), ("G52 Z0", "G92"), ("G92.1", "G92"), ("G28 G91 Z0", "G28"), ("G30", "G28"), ("G28.1", "G28"), ("G38.3 Z-1 F5", "probe"), ("G10 L20 P1 Z0", "zero"),
                           ("G10 L10 P1 Z0", "zero"), ("G10 L1 P1 Z0", "zero"), ("#5223 = 1", "places"), ("G[90 + 2] Z0", "works out"), ("G#1 Z0", "works out"), ("#1 = #<_abs_z>", "places"), ("o<mine> call [1]", "not known"), ("O100 call", "not known"), ("M98 P1000", "not known"),
                           ("o<dp_probe> call [1]", "probe")):
            s = look(HEAD + "G0 Z1\n" + line + "\nG1 Z-1 F5\nM30\n")
            self.assertIn(says, s["why"], line)
            self.assertIn("Line 4", s["why"], line)

    def test_what_is_higher_by_itself_is_taken(self):
        for line in ("G10 L2 P9 X1 Y1 Z-1", "G43.1 Z0.5", "G92000", "(G92 Z0)", "; G28", "o<dp_hole> call [1] [2]", "G91", "#1 = #5422", "G53 G0 X0 Y0", "G5.2 X1", "M100"):
            self.assertEqual(look(HEAD + "G0 Z1\n" + line + "\nG90 G1 Z-1 F5\nM30\n")["why"], "", line)

    def test_its_own_subroutines_are_known(self):
        self.assertEqual(look("o<mine> sub\nG1 Z-1 F5\no<mine> endsub\n" + HEAD + "o<mine> call\nM30\n")["why"], "")
        self.assertEqual(look(HEAD + "M98 P1000\nM30\nO1000\nG1 Z-1 F5\nM99\n")["why"], "")
        self.assertIn("G92", look("o<mine> sub\nG92 Z0\no<mine> endsub\n" + HEAD + "o<mine> call\nM30\n")["why"])

    def test_the_height_after_a_place_on_the_machine_is_none_of_the_programs(self):
        s = look(HEAD + "T1 M6 G43 H1\nG0 Z0.3\nG1 Z-0.2 F10\nG53 G0 Z-3\nG0 X1 Y1\nG0 X2\nG0 Z0.4\nG53 G0 Z8\nG0 X3\nG1 Z-0.1\nM30\n")
        self.assertAlmostEqual(s["low"], -0.2)
        self.assertAlmostEqual(s["spans"][0][2], 0.4)

    def test_offsets_it_gives_itself_and_places_on_the_machine(self):
        s = look("G21 G90\nG10 L2 P9 X1 Y1 Z-25.4\nG59.3\nT1 M6 G43 H1\nG0 Z10\nG53 G0 Z-50.8\nG1 Z-1 F100\nM30\n")
        self.assertAlmostEqual(s["fixed"][9], -1.0)
        self.assertEqual([(i, round(z, 6), w, h) for i, z, w, h in s["places"]], [(6, -2.0, 9, 1)])
        self.assertIsNone(look(HEAD + "G53 G0 Z[#1]\nG1 Z-1 F5\n")["places"][0][1])


class ConsoleTests(unittest.TestCase):
    real = False

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        for obj, name in ((air_run, "AIR_FILE"), (server, "LENGTHS_FILE"), (server, "ZEROS_FILE")):
            p = mock.patch.object(obj, name, Path(self.tmp.name) / f"{name}.json")
            p.start()
            self.addCleanup(p.stop)
        self.be = make_backend(demo=True)
        self.shifts = []
        self.refuse = False
        if self.real:               # the console takes the mock for a real machine
            poll, shift = self.be.poll, self.be.shift_z
            self.be.poll = lambda: dataclasses.replace(poll(), backend_name="linuxcnc")

            def shifted(z):
                self.shifts.append((z, self.note()))
                return (False, "Can't issue MDI command") if self.refuse else shift(z)
            self.be.shift_z = shifted
            self.be.go_up = lambda z: False if z <= poll().pos_mach[2] else self.up(z)
        self.app = self.console()
        self.be.machine_on(True)
        self.be.home_all()
        self.end(lambda: self.be.poll().all_homed)
        self.load(NGC)

    def up(self, z):
        self.be._state.pos_mach = (*self.be._state.pos_mach[:2], z)
        self.be._update_work()
        return True

    def console(self):
        app = server.WebConsole(self.be)
        self.addCleanup(app.stop)
        app.core.set_test_mode("TM0")
        return app

    def load(self, text, name="TWO.ngc"):
        self.assertTrue(self.be.load_program_text(text, name=name)[0])
        self.app.tick_once()

    def note(self):
        try:
            return json.loads(air_run.AIR_FILE.read_text())
        except OSError:
            return {}

    def end(self, cond, seconds=30):
        t = time.monotonic() + seconds
        while time.monotonic() < t:
            if hasattr(self, "app"):
                self.app.tick_once()
            if cond():
                return True
            time.sleep(0.01)
        self.fail("it did not come")

    def start(self, air=None, **q):
        want = {"prog_version": self.be.program_version(), "tools": True, "from": 0, **q}
        return self.app.command("cycle_start", want if air is None else {**want, "air": air})

    def air(self):
        return self.app.state_dict(self.be.poll())["air"]

    def through(self):
        """The way through the program: between which two numbers the machine's Z was above the program's, and the lowest of the program's"""
        way = [1e9, -1e9, 1e9]

        def over():
            st = self.be.poll()
            if st.tool_change:
                self.app.command("cycle_start", {"resume": True})
            if st.task_mode == "AUTO" and self.app.air.running() == (st.g92_offset[2] != 0) and st.interp_state != "IDLE":
                d = st.pos_mach[2] - st.pos_work[2]
                way[:] = [min(way[0], d), max(way[1], d), min(way[2], st.pos_work[2])]
            return st.interp_state == "IDLE" and not self.app.air.running() and self.app.runs.now is None
        self.end(over)
        return way

    def plan(self, **q):
        return self.app.setup_action({"action": "air", "do": "plan", **q})


class MockTests(ConsoleTests):
    """The demo and the online copy: like the ordinary run there"""

    def test_how_much_higher(self):
        p = self.plan()["plan"]
        self.assertAlmostEqual(p["h"], 0.8)                 # the deepest cut, and 0.5
        self.assertAlmostEqual(p["least"], 0.4)
        self.assertAlmostEqual(self.plan(top=1.25)["plan"]["h"], 2.05)
        m = self.plan(mm=True)["plan"]
        self.assertAlmostEqual(m["h"] * 25.4, 21, places=3)           # whole millimetres, never less than 0.8 in
        for bad in ("x", float("nan"), True, 1e9):
            self.assertAlmostEqual(self.plan(top=bad)["plan"]["h"], 0.8)
        far = self.plan(top=50)
        self.assertFalse(far["ok"])
        self.assertIn("no room", far["message"])

    def test_the_whole_program_is_higher_and_it_is_no_cut(self):
        self.be._g5x_offsets[1] = self.be._state.g5x_offset = (0.0, 0.0, -2.0)
        self.be._update_work()
        self.assertTrue(self.start()["ok"])
        real = self.through()
        rows = len(self.app.runs.newest())
        r = self.start(0.8)
        self.assertTrue(r["ok"], r["message"])
        self.end(lambda: self.be.poll().tool_change)
        self.assertEqual(self.air()["h"], 0.8)
        self.assertAlmostEqual(self.air()["shift"], 0.8)
        high = self.through()
        self.assertAlmostEqual(real[0], -2)
        self.assertAlmostEqual(real[1], -2)
        self.assertAlmostEqual(high[0], -1.2)               # everywhere, and in the program's coordinates it is the same
        self.assertAlmostEqual(high[1], -1.2)
        self.assertLess(high[2], -0.2)
        self.assertEqual(self.be.poll().g92_offset, (0.0, 0.0, 0.0))
        self.assertTrue(self.air()["done"]["ok"])
        self.assertEqual(len(self.app.runs.newest()), rows)
        self.assertFalse(self.app._run_said and self.app._run_said.get("air"))

    def test_heights_that_will_not_do(self):
        for h in (0.2, 30, None, "1", True, float("nan"), float("inf")):
            r = self.app.command("cycle_start", {"prog_version": self.be.program_version(), "from": 0, "air": h})
            self.assertFalse(r["ok"], h)
            self.assertIn("higher", r["message"])
        self.assertEqual(self.be.poll().interp_state, "IDLE")

    def test_the_coolant_is_switched_off(self):
        self.assertTrue(self.start(0.8)["ok"])
        self.be._state.coolant_flood = True
        self.end(lambda: not self.be.poll().coolant_flood, 3)

    def test_it_takes_the_password(self):
        self.assertEqual(login.need("POST", "/api/setup"), login.RUN)
        self.assertEqual(login.need("POST", "/api/cmd"), login.RUN)
        self.assertIsNone(login._stop_of("/api/cmd", {"cmd": "cycle_start", "value": {"air": 1}}))
        self.assertIsNone(login._stop_of("/api/setup", {"action": "air", "do": "back"}))


class RealTests(ConsoleTests):
    """The console takes the mock for LinuxCNC"""
    real = True

    def key(self):
        return str(self.be.ini_path)

    def test_the_note_is_there_before_the_height_and_gone_after_it(self):
        self.assertTrue(self.start(0.8)["ok"])
        z, note = self.shifts[0]
        self.assertAlmostEqual(z, 0.8)
        self.assertEqual(note[self.key()]["h"], 0.8)
        self.end(lambda: self.be.poll().tool_change and self.app.air.log.now)
        self.app.command("reset")
        self.end(lambda: not self.app.air.running())
        self.assertEqual(self.note(), {})
        self.assertFalse(self.air()["done"]["ok"])
        self.assertIsNone(self.air()["from"] or None)
        self.assertIsNone(self.app._again)                  # nothing was cut up to there

    def test_it_goes_up_first(self):
        self.be._state.pos_mach = (0.0, 0.0, 0.02)
        self.be._update_work()
        r = self.start(0.8)
        self.assertEqual(r["message"], "Going up first")
        self.assertTrue(self.be.probing)
        self.assertTrue(self.air()["up"])
        self.app.tick_once()
        self.assertFalse(self.be.probing)
        self.assertFalse(self.air()["up"])
        self.assertNotEqual(self.be.poll().interp_state + str(self.be.poll().tool_change), "IDLEFalse")

    def test_a_stop_on_the_way_up_starts_nothing(self):
        self.start(0.8)
        self.app.command("motion_stop")
        self.end(lambda: not self.app.air.running())
        self.assertFalse(self.be.probing)
        self.assertEqual(self.be.poll().g92_offset[2], 0)
        self.assertIn("way up", self.air()["done"]["text"])

    def test_without_the_real_height_nothing_starts_and_nothing_is_set(self):
        self.start(0.8)
        self.end(lambda: self.be.poll().tool_change)
        self.refuse = True
        self.app.command("reset")
        self.end(lambda: self.air()["err"])
        self.assertEqual(self.note()[self.key()]["h"], 0.8)
        for r in (self.start(), self.start(0.8), self.app.setup_action({"action": "zero_axis", "axis": "Z"}), self.app.setup_action({"action": "tool_zero", "tool": 1}), self.app.mdi_action({"action": "run", "cmd": "G0 Z1"})):
            self.assertFalse(r["ok"])
            self.assertIn("higher", r["message"])
        self.refuse = False
        self.end(lambda: not self.app.air.running())
        self.assertTrue(self.start()["ok"])

    def test_with_the_power_off_it_waits_and_stays_shown(self):
        self.start(0.8)
        self.end(lambda: self.be.poll().tool_change)
        self.app.command("estop")
        n = len(self.shifts)
        for _ in range(80):
            self.app.tick_once()
            time.sleep(0.01)
        self.assertEqual(len(self.shifts), n)
        self.assertEqual(self.air()["h"], 0.8)
        self.app.command("power")
        self.end(lambda: not self.app.air.running())
        self.assertEqual(self.be.poll().g92_offset[2], 0)

    def test_the_next_service_puts_it_back(self):
        for shift in (0.8, 0.0):                            # (LinuxCNC's status can be behind its interpreter: the note alone is enough)
            air_run.AIR_FILE.write_text(json.dumps({self.key(): {"h": 0.8, "at": 1}, "another mill": {"h": 2, "at": 1}}))
            self.be._state.g92_offset = (0.0, 0.0, shift)
            self.shifts.clear()
            self.app = self.console()
            self.app.tick_once()
            self.end(lambda: not self.app.air.running())
            self.assertEqual([z for z, _ in self.shifts], [0])
            self.assertEqual(list(self.note()), ["another mill"])

    def test_a_height_nobody_knows_of(self):
        self.be._state.g92_offset = (0.0, 0.0, 0.75)
        for r in (self.start(), self.start(0.8)):
            self.assertFalse(r["ok"])
            self.assertIn("0.75 in higher", r["message"])
        self.assertAlmostEqual(self.air()["shift"], 0.75)
        self.assertEqual(self.air()["h"], 0)
        self.assertTrue(self.app.setup_action({"action": "air", "do": "back"})["ok"])
        self.assertTrue(self.start()["ok"])

    def test_nothing_starts_when_it_cannot_be_noted(self):
        with mock.patch.object(air_run, "AIR_FILE", Path(self.tmp.name) / "LENGTHS_FILE.json" / "x" / "air.json"):
            (Path(self.tmp.name) / "LENGTHS_FILE.json").write_text("{}")
            r = self.start(0.8)
        self.assertFalse(r["ok"])
        self.assertIn("noted", r["message"])
        self.assertEqual(self.shifts, [])

    def test_a_tool_measured_in_the_middle(self):
        self.start(0.8)
        self.end(lambda: self.be.poll().tool_change)
        self.app.command("cycle_start", {"resume": True})
        self.end(lambda: self.be.poll().tool_change and self.be.poll().tool_change_number == 2)
        r = self.app.setup_action({"action": "tool_stop"})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual(self.be.poll().g92_offset[2], 0)
        self.app.tick_once()
        line = self.app.state_dict(self.be.poll())["lengths"]["from"]["line"]
        self.assertTrue(self.air()["from"])
        r = self.start(**{"from": line})
        self.assertFalse(r["ok"])
        self.assertIn("nothing is cut", r["message"])
        self.end(lambda: self.app.air.log.now is None)
        # a start that fails later on does not make a start for real of it
        for air in (0.8, None):
            with mock.patch.object(self.app.core, "cycle_start", return_value=False):
                self.assertFalse(self.start(air, **({"from": line} if air else {}))["ok"])
            self.end(lambda: not self.app.air.running())
            self.assertTrue(self.air()["from"])
            self.assertFalse(self.start(**{"from": line})["ok"])
        r = self.start(0.8, **{"from": line})
        self.assertTrue(r["ok"], r["message"])
        self.through()
        self.assertTrue(self.air()["done"]["ok"])
        self.assertIsNone(self.app._from)
        # begun at that tool on purpose: then it begins there for real, too
        self.assertTrue(self.app.setup_action({"action": "tool_from", "line": line})["ok"])
        self.assertTrue(self.start(0.8, **{"from": line})["ok"])
        self.through()
        self.assertEqual(self.app._from["line"], line)
        self.assertFalse(self.air()["from"])
        self.assertTrue(self.start(**{"from": line})["ok"])

    def test_the_height_taken_away_by_something_stops_it(self):
        self.start(0.8)
        self.end(lambda: self.be.poll().tool_change)
        self.app.command("cycle_start", {"resume": True})
        stops = []
        self.be.stop_now = lambda kind, axes=(): stops.append(kind)
        self.be._state.g92_offset = (0.0, 0.0, 0.0)
        self.end(lambda: "abort" in stops, 5)


del ConsoleTests
if __name__ == "__main__":
    sys.exit(unittest.main())
