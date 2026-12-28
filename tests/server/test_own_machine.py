"""The console beside a LinuxCNC configuration that somebody else wrote: what its INI says is read the way LinuxCNC reads it, and what
would be dangerous on that machine is asked or refused."""
import io
import dataclasses
import os
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import server  # noqa: E402
from ai_bridge import read_axis_limits  # noqa: E402
import tool_table_io  # noqa: E402
from ini_file import homes_by_switch, ini_is_mm, ini_value, loops_back, missing_subs, unfit  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402
from sim_timing import max_linear_ips  # noqa: E402

MILL = """[EMC]
MACHINE = Workshop mill
[DISPLAY]
PROGRAM_PREFIX = programs
[RS274NGC]
SUBROUTINE_PATH = subs
[TRAJ]
COORDINATES = X Y Z
LINEAR_UNITS = mm
MAX_LINEAR_VELOCITY = 50.8
[KINS]
KINEMATICS = trivkins
[JOINT_0]
HOME_SEARCH_VEL = 20.0
[JOINT_1]
HOME_SEARCH_VEL = 20.0
[JOINT_2]
HOME_SEARCH_VEL = 25
"""


class OwnMachine(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.ini = self.dir / "mill.ini"
        self.ini.write_text(MILL)

    def app(self, text=MILL, **state):
        self.ini.write_text(text)
        be = make_backend(demo=True, ini_path=self.ini)
        poll = be.poll
        be.poll = lambda: dataclasses.replace(poll(), backend_name="linuxcnc", **state)
        app = server.WebConsole(be)
        self.addCleanup(app.stop)
        app.command("simulate", False)
        return app

    def test_a_comment_in_an_old_encoding_and_an_indented_line_change_nothing(self):
        self.ini.write_bytes(MILL.replace("[TRAJ]", "# Fräse\n[TRAJ]").replace("LINEAR_UNITS", "    LINEAR_UNITS").encode("latin-1"))
        be = make_backend(demo=True, ini_path=self.ini)
        self.assertTrue(be.ini_is_metric)
        self.assertEqual(be.program_dir, (self.dir / "programs").resolve())
        self.assertAlmostEqual(max_linear_ips(self.ini), 2.0)
        self.assertEqual(ini_value(self.ini, "JOINT_2", "HOME_SEARCH_VEL"), "25")

    def test_a_table_in_mm_is_drawn_in_inches_as_the_moves_are(self):
        # (a 6 mm end mill was 6 in wide in the view, which then had the block stuck on a board, and in no vise)
        be = make_backend(demo=True, ini_path=self.ini)
        table = self.dir / "mm.tbl"
        table.write_text("T1 P1 D6.0 ;6 mm end mill\nT2 P2 D10.0 ;10 mm spot drill\n")
        be._explicit_tool_table_path, be._tool_tbl_cache = table, None
        app = server.WebConsole(be)
        self.addCleanup(app.stop)
        self.assertEqual({n: round(d * 25.4, 6) for n, d in app._tool_table().items()}, {1: 6.0, 2: 10.0})
        self.assertEqual([round(app._tool_dia_in_units(1, u), 4) for u in ("mm", "inch")], [6.0, 0.2362])
        profiles = app._infer_profiles_for_gcode("")
        self.assertEqual({n: round(p["diameter"], 6) for n, p in profiles.items()}, {str(n): round(d, 6) for n, d in app._tool_table().items()})

    def test_inch_stays_inch(self):
        self.ini.write_text(MILL.replace("= mm", "= inch"))
        self.assertFalse(ini_is_mm(self.ini))
        self.assertFalse(ini_is_mm(self.dir / "none.ini"))

    def test_the_home_folder_is_understood_and_a_missing_one_shows_no_other_programs(self):
        self.ini.write_text(MILL.replace("= programs", "= ~/linuxcnc/nc_files"))
        with mock.patch.dict(os.environ, HOME=str(self.dir), CONVOMILL_VOICE_CONFIG_DIR=str(self.dir / "none")):
            be = make_backend(demo=True, ini_path=self.ini)
            self.assertEqual(be.program_dir, self.dir / "linuxcnc" / "nc_files")
            self.assertEqual(be.list_catalog(), [])
            be.program_dir.mkdir(parents=True)
            (be.program_dir / "mine.ngc").write_text("M2\n")
            self.assertEqual([p.name for p in be.list_catalog()], ["mine.ngc"])

    def test_machines_it_is_not_made_for_are_refused(self):
        self.assertEqual(unfit(self.ini), "")
        for kin, traj, fits in (("trivkins coordinates=XYZ", "X Y Z", True), ("trivkins coordinates=xyza", "XYZA", True), ("trivkins", "XYZ", True),
                                ("trivkins coordinates=XYYZ kinstype=BOTH", "X Y Y Z", False), ("trivkins", "X Z", False), ("corexykins", "X Y Z", False)):
            self.ini.write_text(MILL.replace("KINEMATICS = trivkins", f"KINEMATICS = {kin}").replace("= X Y Z", f"= {traj}"))
            self.assertEqual(unfit(self.ini) == "", fits, (kin, traj, unfit(self.ini)))

    def test_the_service_does_not_start_for_them(self):
        self.ini.write_text(MILL.replace("KINEMATICS = trivkins", "KINEMATICS = trivkins coordinates=XYYZ"))
        err = io.StringIO()
        with mock.patch.object(server, "make_backend", lambda **_kw: make_backend(demo=True, ini_path=self.ini)), redirect_stderr(err):
            self.assertEqual(server.main(["--attach", "-ini", str(self.ini), "--port", "0"]), 2)
        self.assertIn("X Y Y Z", err.getvalue())

    def test_home_says_that_the_axes_travel_to_their_switches(self):
        self.assertEqual(homes_by_switch(self.ini), ["X", "Y", "Z"])
        app = self.app()
        r = app.command("home")
        self.assertTrue(r["need_confirm"])
        self.assertIn("moves X, Y and Z to their home switches. Is the way clear?", r["message"])
        self.assertEqual(r["yes"], "YES: MOVE TO THE SWITCHES")
        one = app.jog_action({"action": "home", "axis": "Z"})
        self.assertIn("HOME moves Z to its home switch.", one["message"])
        self.assertTrue(app.state_dict(app.backend.poll())["home_moves"])
        self.assertTrue(app.command("home", {"confirm": True})["ok"])

    def test_home_in_place_and_by_switch_together(self):
        app = self.app(MILL.replace("[JOINT_1]\nHOME_SEARCH_VEL = 20.0", "[JOINT_1]\nHOME_SEARCH_VEL = 0.0"))
        self.assertIn("HOME moves X and Z to their home switches. It sets zero for Y at the current position.", app.command("home")["message"])
        self.assertIn("Is Y on its reference mark?", app.jog_action({"action": "home", "axis": "Y"})["message"])

    def test_go_home_never_drives_the_tool_down(self):
        app = self.app(pos_mach=(10.0, 10.0, 100.0))
        sent = []
        app.backend.run_mdi = lambda line: (sent.append(line), (True, ""))[1]
        r = app.jog_action({"action": "go_home"})
        self.assertFalse(r["ok"])
        self.assertIn("Z 0 is below the tool", r["message"])
        app.core.press("H") if hasattr(app.core, "press") else None
        self.assertEqual(sent, [])
        # a mill whose INI still has a word of the simulator that it was copied from is a mill all the same
        app = self.app(MILL.replace("[RS274NGC]", "[HAL]\nHALFILE = sim_spindle_encoder.hal\nHALFILE = my-card.hal\n[RS274NGC]"), pos_mach=(10.0, 10.0, 100.0))
        self.assertIn("Z 0 is below the tool", app.jog_action({"action": "go_home"})["message"])
        # the top of the travel is 0, as on most mills: as before
        app = self.app(pos_mach=(10.0, 10.0, -40.0))
        app.backend.run_mdi = lambda line: (sent.append(line), (True, ""))[1]
        self.assertTrue(app.jog_action({"action": "go_home"})["ok"])
        self.assertEqual(sent, list(server.GO_HOME_MDI))
        # Z can't go to 0 at all: LinuxCNC would refuse the way up, and then go across as low as the tool stands
        sent.clear()
        app = self.app(MILL + "\n[AXIS_Z]\nMIN_LIMIT = -400\nMAX_LIMIT = -5\n", pos_mach=(10.0, 10.0, -100.0))
        app.backend.run_mdi = lambda line: (sent.append(line), (True, ""))[1]
        self.assertIn("Z 0 is outside of this machine's travel", app.jog_action({"action": "go_home"})["message"])
        self.assertEqual(sent, [])

    def test_no_axis_is_homed_while_it_moves(self):
        app = self.app()
        app.backend.poll()
        self.assertTrue(app.command("home")["need_confirm"])
        app._stood = ((0.0, 0.0, 0.0), time.monotonic())            # (somebody jogs it on LinuxCNC's own screen)
        self.assertIn("The machine is moving", app.command("home", {"confirm": True})["message"])
        app._stood = ((0.0, 0.0, 0.0), time.monotonic() - 1)
        self.assertTrue(app.command("home", {"confirm": True})["ok"])

    def test_limits_are_read_as_linuxcnc_reads_them(self):
        self.ini.write_bytes((MILL + "\n# Fr\u00e4se\n[AXIS_Z]\nMIN_LIMIT = -400\n MAX_LIMIT = 5.0   # mm\n[JOINT_0]\nMIN_LIMIT = 0\nMAX_LIMIT = 300\n[AXIS_X]\nMIN_LIMIT = -10\nMAX_LIMIT = 310\n").encode("latin-1"))
        got = read_axis_limits(self.ini)
        self.assertEqual((got["Z"], got["X"]), ((-400.0, 5.0), (0.0, 300.0)))           # (axis and motor: the narrower counts)

    def test_a_program_whose_subroutines_would_not_be_found(self):
        call = "G20\no<dp_frame> call [1] [2]\no<other> call\nM2\n"
        self.assertEqual(missing_subs(self.ini, call), ["dp_frame"])
        (self.dir / "subs").mkdir()
        (self.dir / "subs" / "dp_frame.ngc").write_text("o<dp_frame> sub\no<dp_frame> endsub\nM2\n")
        self.assertEqual(missing_subs(self.ini, call), [])
        self.assertEqual(missing_subs(self.ini, "o<dp_bolt> sub\no<dp_bolt> endsub\no<dp_bolt> call\n"), [])
        self.assertEqual(missing_subs(None, call), [])

    def test_a_machine_that_does_not_wait_at_a_tool_change_gets_no_program_with_two_tools(self):
        line = "    16  bit   IN          FALSE  iocontrol.0.tool-changed <== tool-change-loop\n"
        self.assertTrue(loops_back(line, {"tool-change-loop": "iocontrol.0.tool-change"}))
        self.assertFalse(loops_back(line, {"tool-change-loop": "hal_manualtoolchange.changed"}))
        self.assertFalse(loops_back("    16  bit   IN          FALSE  iocontrol.0.tool-changed\n", {}))
        app = self.app()
        app.command("home", {"confirm": True})
        app.backend.tool_change_waits = False
        two = "G20 G90\nT1 M6 G43 H1\nG0 Z1\nT2 M6 G43 H2\nG0 Z1\nM2\n"
        self.assertTrue(app.backend.load_program_text(two, "two.ngc")[0])
        go = lambda: app.command("cycle_start", {"prog_version": app.backend.program_version()})  # noqa: E731
        r = go()
        self.assertFalse(r["ok"])
        self.assertIn("does not wait at a tool change", r["message"])
        self.assertTrue(app.backend.load_program_text(two.replace("T2", "T1").replace("H2", "H1"), "one.ngc")[0])
        self.assertNotIn("does not wait", go()["message"])

    def test_where_linuxcnc_itself_asks_for_the_tool_the_page_says_so(self):
        app = self.app(tool_change=True, tool_change_number=2, interp_state="READING", machine_on=True, estop=False)
        app.backend.tool_change_here = False
        r = app.command("cycle_start", {"resume": True})
        self.assertFalse(r["ok"])
        self.assertIn("press Continue or OK there", r["message"])

    def test_no_run_begins_while_axis_is_still_opening_a_program(self):
        app = self.app()
        app.command("home", {"confirm": True})
        self.assertTrue(app.backend.load_program_text("G20 G90\nG0 X1\nM2\n", "one.ngc")[0])
        app.backend.axis_opens = True
        r = app.command("cycle_start", {"prog_version": app.backend.program_version()})
        self.assertFalse(r["ok"])
        self.assertIn("still opening", r["message"])
        app.backend.axis_opens = False
        self.assertNotIn("still opening", app.command("cycle_start", {"prog_version": app.backend.program_version()})["message"])

    def test_the_first_change_keeps_the_shops_tool_table_and_who_may_read_it(self):
        table = self.dir / "tool.tbl"
        table.write_text("T1 P1 D0.5 Z0 ;mine\n")
        table.chmod(0o644)
        for d in (0.4, 0.3):
            r = tool_table_io.update_tool(table, orig_tool=1, tool=1, pocket=1, diameter=d, z_offset=0.0, comment="mine")
            self.assertTrue(r[0] if isinstance(r, tuple) else r, r)
        self.assertIn("D0.3", table.read_text())
        self.assertEqual((self.dir / "tool.tbl.original").read_text(), "T1 P1 D0.5 Z0 ;mine\n")
        self.assertEqual(table.stat().st_mode & 0o777, 0o644)

    def test_without_the_assistants_packages_the_page_gets_words_not_an_error(self):
        app = self.app()
        with mock.patch.dict(sys.modules, {"voice_assistant": None, "ai_bridge": None}), redirect_stdout(io.StringIO()):
            app._ai_svc = None
            d = app.ai_dict()
        self.assertFalse(d["available"])
        self.assertEqual(d["error"], "The assistant is not set up on this computer")


if __name__ == "__main__":
    unittest.main()
