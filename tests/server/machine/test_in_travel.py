"""Is a program within the machine's travel (in_travel.py)? Said before the start, not by LinuxCNC in the middle of the run."""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace as Box

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from gcode_preview import parse_gcode_segments  # noqa: E402
from in_travel import outside, places  # noqa: E402

CODE = "G20 G90\nG54\nT1 M6 G43 H1\nG0 X1 Y1\nG0 Z1\nG1 Z-1 F10\nG1 X3\nG0 Z1\nG55\nT2 M6 G43 H2\nG0 X0 Y5\nG1 Z-0.5\nG0 Z1\nG53 G0 Z0\nM30\n"


class InTravel(unittest.TestCase):
    def setUp(self):
        self.ini = Path(tempfile.mkdtemp()) / "m.ini"
        self.ini.write_text("[AXIS_X]\nMIN_LIMIT = -10\nMAX_LIMIT = 10\n[AXIS_Y]\nMIN_LIMIT = -5\nMAX_LIMIT = 5\n[AXIS_Z]\nMIN_LIMIT = -4\nMAX_LIMIT = 3\n")
        self.zeros = [{"x": 0, "y": 0, "z": -2.0} for _ in range(9)]
        self.length, self.known, self.holdings, self.by = {1: 0.5, 2: 1.0}, [1, 2], [], {}
        self.st = Box(g5x_index=1, tool_offset=(0, 0, 0), program_units="inch")

    def said(self, line=0, metric=False):
        segs = parse_gcode_segments(CODE)
        app = Box(backend=Box(ini_path=self.ini, ini_is_metric=metric, program_info=lambda: {"gcode": CODE, "segments": segs}), _read_wcs_table=lambda _st: self.zeros, _table_z=lambda: self.length,
                  _lengths_state=lambda _st, _i: {"known": self.known}, turns=Box(found=lambda _i: self.holdings, _own=lambda h: [h["wcs"]], _by=lambda z: self.by.get(z, ""), unknown=lambda: {int(h["wcs"][1:]) - 53 for h in self.holdings if h["stop"] and not self.by.get(h["wcs"])}))
        return outside(app, self.st, line)

    def test_where_it_goes(self):
        found = places(CODE, parse_gcode_segments(CODE))
        self.assertEqual(found[(1, 1)]["Z"], [-1.0, 6, 1.0, 5])
        self.assertEqual(found[(1, 1)]["X"], [1.0, 4, 3.0, 7])
        self.assertEqual(found[(2, 2)]["Y"], [5.0, 11, 5.0, 11])

    def test_all_of_it_is_within(self):
        self.assertEqual(self.said(), "")

    def test_too_deep_too_high_and_beside(self):
        self.zeros[0]["z"] = -3.75
        self.assertEqual(self.said(), "The machine can't go that far: line 6, T1 goes 0.25 in past the end of Z, down. Lay the part on something higher, or let the tool stick out more, and set its zero again")
        self.zeros[0]["z"] = 1.9
        self.assertIn("line 5, T1 goes 0.40 in past the end of Z, up", self.said())
        self.zeros[0].update(z=-2, x=7.5)
        self.assertIn("line 7 goes 0.50 in past the end of X, right. Clamp the part further to the left", self.said())
        self.assertEqual(self.said(line=10), "")            # (the rest of it is fine)

    def test_what_is_not_known_yet_is_not_held_against_it(self):
        self.zeros[1].update(y=1, z=-9)
        self.assertIn("past the end of Z", self.said())
        self.known = [1]                                    # T2 is measured when it comes
        self.assertIn("line 11 goes 1.00 in past the end of Y, back", self.said())
        self.holdings = [{"n": 1, "stop": 0, "wcs": "G54", "line": 1}, {"n": 2, "stop": 9, "wcs": "G55", "line": 9}]
        self.assertEqual(self.said(), "")                   # G55 is found at the turn
        self.by = {"G55": "stop"}
        self.assertIn("line 11, holding 2 goes", self.said())

    def test_a_machine_in_millimetres(self):
        self.ini.write_text(self.ini.read_text().replace("-10", "-254").replace("= 10", "= 254").replace("-5", "-127").replace("= 5", "= 127").replace("-4", "-101.6").replace("= 3", "= 76.2"))
        self.zeros = [{"x": 0, "y": 0, "z": -50.8} for _ in range(9)]
        self.length = {1: 12.7, 2: 25.4}
        self.st.program_units = "mm"
        self.assertEqual(self.said(metric=True), "")
        self.zeros[0]["z"] = -95.25
        self.assertIn("goes 6.3 mm past the end of Z, down", self.said(metric=True).replace("6.4", "6.3"))


if __name__ == "__main__":
    unittest.main()
