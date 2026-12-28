"""What a start is held against on somebody's own mill (before_run.py): its tool table, its spindle, what its LinuxCNC does at a tool change, zeros from another job."""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace as Box
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import before_run  # noqa: E402
from before_run import Before, change_goes_to, fastest, offsets_in, own_change, rpm_limit, said_widths  # noqa: E402
from tool_lengths import stops  # noqa: E402

CODE = ("(T1 0.25 1/4 END MILL, STICKS OUT 1 OR MORE)\n(T2 0.5 1/2 END MILL)\nG20 G90\nG54\nT1 M6 G43 H1\nS2500 M3\nG0 X1 Y1\nG0 Z1\nG1 Z-1 F10\nG0 Z1\nT2 M6 G43 H2\nS1200 M3\nG0 X0 Y5\nG1 Z-0.5\nG0 Z1\nM30\n")


class OnSomebodysMill(unittest.TestCase):
    """Inch, machine Z 0 at the table; the tool stands at 12"""

    def setUp(self):
        self.ini = Path(tempfile.mkdtemp()) / "m.ini"
        self.set("[AXIS_Z]\nMIN_LIMIT = 0\nMAX_LIMIT = 16\n")
        self.rows = {1: Box(tool=1, diameter=0.25, z_offset=3.0, comment="1/4 end mill"), 2: Box(tool=2, diameter=0.5, z_offset=3.5, comment="1/2 end mill")}
        self.zeros = [{"x": 4.0, "y": 2.0, "z": 5.0}] + [{"x": 0.0, "y": 0.0, "z": 0.0} for _ in range(8)]
        self.st = Box(pos_mach=(0, 0, 12.0), g5x_index=1, program_units="inch")
        self.real, self.top, self.known, self.here, self.code, self.version = True, 0, [], False, CODE, 7
        self.found, self.writes = [], []
        turns = Box(found=lambda _i: self.found, writes=lambda _l: self.writes, ours=lambda *_a: False)
        be = Box(ini_path=self.ini, ini_is_metric=False, read_tool_table=lambda: list(self.rows.values()), program_info=lambda: {"gcode": self.code, "version": self.version})
        app = Box(backend=be, hardware=Box(there=lambda: self.real), turns=turns, _is_real=lambda _s: True, _max_rpm=lambda: self.top, _read_wcs_table=lambda _s: self.zeros,
                  _table_z=lambda: {n: r.z_offset for n, r in self.rows.items()}, _lengths_state=lambda _s, _i: {"known": self.known},
                  _program_stops=lambda info: [{**s, "at": (0, 0, 1.0)} for s in stops(info["gcode"])])
        self.app, self.before = app, Before(app)
        self.clock = 100.0
        p = mock.patch.object(before_run.time, "monotonic", lambda: self.clock)
        p.start()
        self.addCleanup(p.stop)
        p = mock.patch.object(before_run, "speed_is_told", lambda: self.told)            # (not asked of a LinuxCNC that may run on this computer)
        p.start()
        self.addCleanup(p.stop)
        self.told = True

    def set(self, text):
        self.ini.write_text(text)

    def look(self, **want):
        self.app.backend.tool_change_here = self.here
        return self.before.look(self.st, want)

    def test_nothing_to_say(self):
        self.assertIsNone(self.look())

    def test_a_tool_that_is_not_there(self):
        del self.rows[2]
        r = self.look(tools=True)
        self.assertFalse(r["ok"])
        self.assertIn("T2: not in the tool table of this machine", r["message"])
        self.clock += 5
        self.assertIn("T2: not in", self.look(tools=True)["message"])           # (not a question: pressing again changes nothing)

    def test_faster_than_the_spindle_turns(self):
        self.top = 2400
        self.assertIsNone(self.look())                          # (a twentieth)
        self.top = 2000
        self.assertIn("Line 6 asks for 2500 rpm, and this spindle turns 2000 at most", self.look()["message"])
        self.assertIsNone(self.look(**{"from": 11}))            # the rest of it is slower
        self.real = False
        self.assertIn("2500 rpm", self.look()["message"])       # LinuxCNC does the same with a pretended spindle

    def test_the_top_speed_in_the_ini(self):
        for text, rpm in (("[SPINDLE_0]\nMAX_FORWARD_VELOCITY = 2800\n", 2800), ("[SPINDLE_0]\n  MAX_FORWARD_VELOCITY=3e3   # rpm\n", 3000), ("[SPINDLE_0]\nMAX_FORWARD_VELOCITY = 1e99\n", 0),
                          ("[SPINDLE_1]\nMAX_FORWARD_VELOCITY = 2800\n", 0), ("[SPINDLE_0]\n#MAX_FORWARD_VELOCITY = 2800\n", 0), ("[SPINDLE_0]\nMAX_FORWARD_VELOCITY =\n", 0)):
            self.set(text)
            self.assertEqual(rpm_limit(self.ini), rpm, text)

    def test_the_fastest_speed_of_a_program(self):
        self.assertEqual(fastest(CODE), (2500.0, 6))
        self.assertEqual(fastest("(S9000)\nS100 M3\nG1 X1 F5\no<dp_hole> call [1] [2]\nM3 S200\n"), (200.0, 5))
        self.assertEqual(fastest("G0 X1\n"), (0.0, 0))

    def test_quill_up_where_machine_zero_is_the_table(self):
        self.set("[EMCIO]\nTOOL_CHANGE_QUILL_UP = 1\n[AXIS_Z]\nMIN_LIMIT = 0\nMAX_LIMIT = 16\n")
        self.assertEqual(change_goes_to(self.ini), 0.0)
        self.assertIn("would drive the tool into the table", self.look()["message"])
        self.st.pos_mach = (0, 0, 0.0)                          # it stands down there already: the second change comes from the part
        self.assertIn("would drive the tool into the table", self.look()["message"])
        self.code = CODE.split("T2 M6")[0]
        self.assertIsNone(self.look())
        # 0 is the top of the travel
        self.code, self.st.pos_mach, self.zeros[0]["z"] = CODE, (0, 0, -3.0), -12.0
        self.assertIsNone(self.look())
        self.set("[EMCIO]\nTOOL_CHANGE_QUILL_UP = 0\n")
        self.st.pos_mach = (0, 0, 12.0)
        self.assertIsNone(self.look())

    def said_once(self, words, **want):
        r = self.look(**want)
        self.assertIsNotNone(r)
        self.assertFalse(r["ok"])
        self.assertIn(words, r["message"])
        self.assertTrue(r["message"].endswith("Press again to start"), r["message"])
        self.clock += 0.4
        self.assertIsNotNone(self.look(**want))                 # nobody has read it by then
        self.clock += 1.0
        self.assertIsNone(self.look(**want))
        self.version += 1                                       # another program: said again
        self.assertIsNotNone(self.look(**want))
        self.real = False                                       # nothing can break there
        self.assertIsNone(self.look(**want))

    def test_a_tool_change_of_its_own(self):
        self.set("[RS274NGC]\nREMAP=M6  modalgroup=6 prolog=change_prolog ngc=change epilog=change_epilog\n")
        self.said_once("sets G43.1")

    def test_what_is_a_tool_change_of_its_own(self):
        for text, own in (("[RS274NGC]\nREMAP = M6 modalgroup=6 ngc=x\n", True), ("[RS274NGC]\nREMAP=m06 ngc=x\n", True), ("[RS274NGC]\nREMAP=M61 ngc=x\nREMAP=M600 ngc=x\nREMAP=T prolog=x\n", False),
                          ("[RS274NGC]\n#REMAP=M6 ngc=x\n", False), ("[HAL]\nREMAP=M6 ngc=x\n", False)):
            self.set(text)
            self.assertEqual(bool(own_change(self.ini)), own, text)

    def test_another_tool_under_its_number(self):
        self.rows[2] = Box(tool=2, diameter=0.75, z_offset=1.0, comment="3/4 end mill")
        self.assertIsNone(self.look(tools=True))                # (the page has shown it)
        self.said_once("T2 is another tool here: the program was made for 1/2 END MILL, and in this tool table it is 3/4 end mill")

    def test_two_tools_that_nobody_has_measured(self):
        self.rows[1].z_offset = self.rows[2].z_offset = 0.0
        self.here = True                                        # the page asks for the tool, and has each measured when it comes
        self.assertIsNone(self.look())
        self.here, self.known = False, [1, 2]
        self.assertIsNone(self.look())
        self.known = []
        self.said_once("T1 and T2 have length 0 in the tool table")

    def test_one_tool_that_nobody_has_measured_may_be_the_one_the_others_count_from(self):
        self.rows[2].z_offset = 0.0
        self.known = [2]
        self.assertIsNone(self.look())
        self.known = []
        self.said_once("T2 has length 0 in the tool table. If nobody has measured it, it goes too deep by all of its length")

    def test_nothing_tells_when_the_spindle_is_up_to_its_speed(self):
        self.assertIsNone(self.look())
        self.before, self.told = Before(self.app), False
        self.assertIn("Nothing tells LinuxCNC when the spindle has come up to its speed", self.look()["message"])
        self.clock += 0.4
        self.assertIsNotNone(self.look())                       # nobody has read it by then
        self.clock += 1.0
        self.assertIsNone(self.look())
        self.version = 8
        self.assertIsNone(self.look())                          # (about the mill, not about the program: once is enough)

    def test_a_zero_that_is_turned(self):
        self.app.backend.stat = Box(rotation_xy=0.0)
        self.assertIsNone(self.look())
        self.app.backend.stat.rotation_xy = 2.0
        self.said_once("The zero is turned by 2 degrees")

    def test_a_zero_that_may_be_from_another_job(self):
        self.code = CODE.replace("T2 M6", "G55\nT2 M6")
        self.zeros[1] = {"x": 1.5, "y": 0.0, "z": 5.0}
        self.before.see(self.st, self.version)
        self.zeros[1]["x"] = 2.5                                # set since the program came: for that
        self.assertIsNone(self.look())
        self.zeros[1]["x"] = 1.5
        self.said_once("It also counts from G55 (X1.500 Y0.000 Z5.000 on the machine). Is that set for this part")

    def test_a_zero_of_another_job_that_would_be_lost(self):
        self.found, self.writes = [Box(), Box()], [2]
        self.assertIsNone(self.look())                          # nothing stands there
        self.zeros[1] = {"x": 1.5, "y": 0.0, "z": 5.0}
        self.said_once("writes over what stands there: G55 X1.500 Y0.000 Z5.000")

    def test_what_a_program_says_of_its_tools(self):
        self.assertEqual(said_widths("(T8 12.7 1/2 END MILL, STICKS OUT 20 OR MORE)\n(T3: 0.201 in wide, #7 drill)\n(T8 1 X)\n(TURNED)\n", True), {8: (0.5, "1/2 END MILL"), 3: (0.201, "#7 drill")})
        self.assertEqual(offsets_in("G54\nG55 G0 X1\nG59.1\nG54\n"), [1, 2, 7])


if __name__ == "__main__":
    unittest.main()
