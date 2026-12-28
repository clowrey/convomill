import tempfile
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import canon_moves
from tool_lengths import ToolLengths, changes, rest_of, stops

Z = (1, -3.0)
PROGRAM = """(made)
G17 G40 G49 G80 G90 G91.1 G94
G21
T7 M6 G43 H7
G54
S2300 M3
M8
o9001 if [#5422 LT 3]
G0 Z3
G0 X30 Y20
o9001 else
G0 X30 Y20
o9001 endif
o<dp_circle> call [30] [20]
T2 M6 G43 H2
S3750 M3
G0 X8 Y8
M30"""


class Lengths(unittest.TestCase):
    def test_a_tool_is_known_from_zero_or_touching_off(self):
        k = ToolLengths({"holders": True})
        self.assertFalse(k.known(7, 0.0, Z))
        k.zeroed(7, 0.0, Z)
        self.assertTrue(k.known(7, 0.0, Z))
        self.assertFalse(k.known(2, 0.0, Z))                   # a length of 0 in the table is no length
        k.measured(2, 0.8, Z)
        k = ToolLengths(k.data())                              # kept over a restart
        self.assertTrue(k.known(2, 0.8, Z) and k.known(7, 0.0, Z))
        self.assertFalse(k.known(2, 0.9, Z))                   # the table was changed since

    def test_a_new_part_with_a_known_tool_keeps_the_others(self):
        k = ToolLengths({"holders": True})
        k.zeroed(7, 0.0, Z)
        k.measured(2, 0.8, Z)
        new = (1, -2.0)
        self.assertFalse(k.known(2, 0.8, new))                 # a zero set elsewhere: with which tool?
        k.zeroed(2, 0.8, new)
        self.assertTrue(k.known(7, 0.0, new) and k.known(2, 0.8, new))

    def test_a_new_part_with_an_unknown_tool_starts_again(self):
        k = ToolLengths({"holders": True})
        k.zeroed(7, 0.0, Z)
        k.measured(2, 0.8, Z)
        k.zeroed(5, 0.0, (1, -2.0))
        self.assertTrue(k.known(5, 0.0, (1, -2.0)))
        self.assertFalse(k.known(7, 0.0, (1, -2.0)) or k.known(2, 0.8, (1, -2.0)))

    def test_without_holders_a_length_ends_with_the_next_tool(self):
        k = ToolLengths()
        k.zeroed(7, 0.0, Z)
        self.assertFalse(k.spindle(7))
        self.assertTrue(k.known(7, 0.0, Z))
        self.assertTrue(k.spindle(2))
        self.assertFalse(k.known(7, 0.0, Z))
        k.measured(2, 0.8, Z)                                  # against the zero that the first one set
        self.assertTrue(k.known(2, 0.8, Z))

    def test_another_cutter(self):
        k = ToolLengths({"holders": True})
        k.zeroed(7, 0.0, Z)
        k.measured(2, 0.8, Z)
        k.forget(2)
        self.assertEqual((k.known(7, 0.0, Z), k.known(2, 0.8, Z)), (True, False))
        k.measured(2, 0.7, Z)
        k.forget(7)                                            # the one the zero was set with: a zero with the new one is a new set
        k.zeroed(7, 0.0, (1, -2.9))
        self.assertEqual((k.known(7, 0.0, (1, -2.9)), k.known(2, 0.7, (1, -2.9))), (True, False))

    def test_home_lost(self):
        k = ToolLengths({"holders": True})
        k.zeroed(7, 0.0, Z)
        self.assertTrue(k.unhomed())
        self.assertFalse(k.known(7, 0.0, Z))

    def test_damaged_file(self):
        for bad in (None, [], {"tools": 3, "zero": "x", "set": "y"}, {"tools": {"a": 1, "2": {"set": None}}}):
            self.assertFalse(ToolLengths(bad).known(2, 0.0, Z))


class Rest(unittest.TestCase):
    def test_the_rest_keeps_line_numbers_and_settings(self):
        self.assertEqual(changes(PROGRAM), [(4, 7), (15, 2)])
        text, why = rest_of(PROGRAM, 15)
        self.assertEqual(why, "")
        a, b = PROGRAM.splitlines(), text.splitlines()
        self.assertEqual(len(a), len(b))
        self.assertEqual(b[14:], a[14:])
        self.assertEqual([x for x in b[:14] if x], [a[1], "G21", "G54", "M8 S2300"])

    def test_it_goes_up_then_over_the_place_then_down(self):
        text, why = rest_of(PROGRAM, 15, at=(1, 2, .1), lift=1.5)
        self.assertEqual((why, text.splitlines()[8:14]), ("", ["G43 H2", "G90 G94", "G0 Z[[#5422 + 38.1 + ABS[#5422 - 38.1]] / 2]", "G0 X25.4 Y50.8", "G0 Z2.54", "M8 S2300"]))
        self.assertIsNone(rest_of("T1 M6\nG0 X1\nT2 M6\nG0 X1", 3, at=(0, 0, 0))[0])          # no room
        way = [ln for ln in rest_of(PROGRAM, 15, at=(1, 2, .1), lift=1.5, longest=7)[0].splitlines() if ln]
        self.assertIn("G43 H7", way[:way.index(next(ln for ln in way if ln.startswith("G0 X1 Y2") or ln.startswith("G0 X25.4")))])          # the tool that is still in is longer: the way there counts with it

    def test_from_the_first_tool_is_the_whole(self):
        self.assertEqual(rest_of(PROGRAM, 4, at=(0, 0, 1))[0].splitlines(), PROGRAM.splitlines())

    def test_feed_speed_and_way_of_moving(self):
        t = PROGRAM.replace("G0 X30 Y20\no9001 else", "G1 X30 Y20 F467.5\nM9\no9001 else").replace("G0 X8", "G1 X8")
        self.assertIn("F467.5 S2300", rest_of(t, 16)[0].splitlines())
        self.assertIsNone(rest_of(PROGRAM.replace("G0 X8", "X8"), 15)[0])
        self.assertIn("G64 P0.01", rest_of(PROGRAM.replace("G21", "G64 P0.01"), 15)[0].splitlines())

    @unittest.skipUnless(canon_moves.available(), "needs LinuxCNC's interpreter: linuxcnc/get-linuxcnc/setup-rs274.sh")
    def test_linuxcnc_cuts_the_rest_with_the_feed_set_before_it(self):
        whole = "G17 G40 G49 G80 G90 G91.1 G94\nG20\nG54\n(a)\n(b)\n(c)\nT1 M6 G43 H1\nS900 M3\nG0 Z1\nG0 X1 Y1\nG1 X3 Y1 F4\nT2 M6 G43 H2\nS800 M3\nG0 X3 Y2\nG1 X1 Y2\nM30\n"
        text, why = rest_of(whole, 12, at=(3, 1, 1), lift=2)
        self.assertEqual(why, "")
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "tool.tbl").write_text("T1 P1 D0.5\nT2 P2 D0.25\n", encoding="utf-8")
            ends = []
            for name, g in (("whole", whole), ("rest", text)):
                (Path(d) / f"{name}.ngc").write_text(g, encoding="utf-8")
                ends.append([(m["type"], m["end"]) for m in canon_moves.moves(Path(d) / f"{name}.ngc", Path(d) / "tool.tbl") if m["tool"] == 2][-2:])
        self.assertEqual(ends[0], ends[1])
        self.assertEqual(ends[1][-1][0], "feed")

    def test_what_the_rest_may_need_is_not_left_out(self):
        for extra in ("#1 = 5", "G52 X1", "G92 X0", "G10 L20 P1 X1", "G68 R45", "G91", "o100 while [#1 LT 2]", "o<my> sub", "M98 P100", "G41 D2",
                      "G0 X1 G55", "M66 P0", "G38.2 Z-1 F2", "G28", "M30"):
            t = PROGRAM.replace("G0 X30 Y20\no9001 else", extra + "\no9001 else")
            self.assertIsNone(rest_of(t, 15)[0], extra)
        self.assertIsNone(rest_of(PROGRAM.replace("T2 M6", "o7 if [1]\nT2 M6"), 16)[0])
        self.assertIsNone(rest_of(PROGRAM, 14)[0])

    def test_another_work_offset(self):
        t = PROGRAM.replace("T2 M6", "G55\nT2 M6")            # the place it stands at is known in G54 only
        self.assertIsNone(rest_of(t, 16, at=(0, 0, 0))[0])
        t = PROGRAM.replace("o9001 if", "G55\no9001 if")
        self.assertIsNotNone(rest_of(t, 16, at=(0, 0, 0))[0])

    def test_what_the_tool_before_did_for_itself_is_left_out(self):
        for own in ("G41 D7\nG1 X5 F9\nG40", "G43 Z1 H7", "G42.1 D7\nG40"):
            t = PROGRAM.replace("G0 X30 Y20\no9001 else", own + "\no9001 else")
            line = changes(t)[1][0]
            self.assertIsNotNone(rest_of(t, line)[0], own)
        t = PROGRAM.replace("G54", "G10 L2 P9 X1 Y2 Z0\nG54")
        self.assertIn("G10 L2 P9 X1 Y2 Z0", rest_of(t, 16)[0].splitlines())

    def test_which_length_and_work_offset_a_tool_uses(self):
        self.assertEqual(stops(PROGRAM), [{"line": 4, "tool": 7, "h": 7, "wcs": 1}, {"line": 15, "tool": 2, "h": 2, "wcs": 1}])
        got = lambda g: [(s["tool"], s["h"], s["wcs"]) for s in stops(g)]  # noqa: E731
        self.assertEqual(got("G49\nG55\nT2 M6 G43 H4\nG0 Z1\nT3 M6\nG0 X1\nG43 H3 Z1\nG59.2 T5 M6\nG49\nG0 Z1"), [(2, 4, 2), (3, 3, 2), (5, 0, 8)])
        self.assertEqual(got("G49\nT1 M6\nG0 Z1\nT2\nM6\nG0 Z1\nT0 M6"), [(1, 0, 0), (2, 0, 0)])
        self.assertIsNone(rest_of("G49\nT1 M6 G43 H1\nG0 Z1\nG1 Z0 F1\nG0 Z1\nT2\nM6 G43 H2\nG0 Z1", 7)[0])
        self.assertIsNone(rest_of("G49\nT1 M6 G43 H1\nG0 Z1\nG1 Z0 F1\nG0 Z1\nT2 M6\nG0 Z1", 6)[0])     # goes on with H1


if __name__ == "__main__":
    unittest.main()
