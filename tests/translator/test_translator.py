"""Unit tests for the ConvoMill -> LinuxCNC translator (translator/dp_to_gcode).

    python3 tests/python_tests.py test_translator     (from the repo root)

Stdlib only. The G-code itself is checked by LinuxCNC's interpreter in tests/run_e2e.sh.
"""

import ast
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest

from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
TRANSLATOR = str(folders.REPO / "translator")

from dp_to_gcode import Options, translate  # noqa: E402
from dp_to_gcode import events as E  # noqa: E402
from dp_to_gcode.parser import parse, seq_key  # noqa: E402

PREAMBLE = "G17 G40 G49 G80 G90 G91.1 G94"


def tr(text, **kw):
    return translate(text, Options(**kw))


def code(res):
    """The G-code lines of a result: no comments, no preamble, no units line."""
    lines = [ln for ln in res.gcode.splitlines() if not ln.startswith("(")]
    assert lines[0] == PREAMBLE, lines[0]
    return lines[2:]


def calls(res, name=None):
    """[(subroutine, [float args])] of every o<...> call."""
    out = []
    for ln in code(res):
        m = re.match(r"o<(\w+)> call (.*)", ln)
        if m and (name is None or m.group(1) == name):
            args = [a for a in re.findall(r"\[([^\]]*)\]", m.group(2))]
            out.append((m.group(1), [float(a) if re.match(r"^-?[\d.]+$", a) else a
                                     for a in args]))
    return out


def args(res, name):
    """Parameters of the calls to one subroutine, as dicts by parameter name."""
    from dp_to_gcode.emit import SUB_PARAMS
    return [dict(zip(SUB_PARAMS[name], a)) for _, a in calls(res, name)]


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def texts(msgs):
    return [m.text for m in msgs]


def has(msgs, fragment):
    return any(fragment in m.text for m in msgs)


TOOL = "N1(9)M6T3$\nN2(9)M3S2000$\n"


# ---------------------------------------------------------------------------------------------
class ParserTests(unittest.TestCase):
    def test_block_and_words(self):
        p = parse("N1390(0)X0.5Y-0.25Z-0.68F10.G3W.3K.1/$\n")
        b = p.blocks[0]
        self.assertEqual((b.event, b.seq, b.line), ("0", "1390", 1))
        self.assertEqual([str(w) for w in b.words],
                         ["X0.5", "Y-0.25", "Z-0.68", "F10.", "G3", "W.3", "K.1/"])
        self.assertTrue(b.get("K").slash)
        self.assertEqual(b.get("Y").value, -0.25)

    def test_decimal_sequence_numbers(self):
        p = parse("N10(0)X1$\nN10.5(0)X2$\nN0011(0)X3$\n")
        self.assertEqual([b.seq for b in p.blocks], ["10", "10.5", "0011"])
        self.assertEqual(p.find_seq("10.500"), 1)
        self.assertEqual(p.find_seq("11"), 2)
        self.assertEqual(seq_key("3.000"), seq_key("0003"))

    def test_spaces_and_lower_case(self):
        b = parse("n0003 (0) x-1.0425 y-7.5163 z-1.1 f10 g3 w.1 k.2$\n").blocks[0]
        self.assertEqual(b.event, "0")
        self.assertEqual(b.seq, "0003")
        self.assertEqual([w.letter for w in b.words], list("XYZFGWK"))
        b = parse("N0004 (0) X0.0/ Y0.0/ Z-1.1$\n").blocks[0]
        self.assertTrue(b.get("X").slash and b.get("Y").slash and not b.get("Z").slash)

    def test_name_line(self):
        for text in ("(STANDOFF)$\nN1(0)X1$\n", "(STANDOFF)\nN1(0)X1$\n",
                     "C\n(STANDOFF)\nN1(0)X1$\n"):
            p = parse(text)
            self.assertEqual(p.name, "STANDOFF", text)
            self.assertEqual(len(p.blocks), 1)
        p = parse("(TOOLONGNAME)\nN1(0)X1$\n")
        self.assertTrue(has(p.diag.notes, "longer than"))

    def test_one_character_name_is_not_an_event(self):
        p = parse("(A)\nN1(0)X1$\n")
        self.assertEqual(p.name, "A")
        self.assertEqual(len(p.blocks), 1)

    def test_comment_line_after_name(self):
        p = parse("(PART)\n(FIRST MACHINE SETUP - 1)\nN1(0)X1$\n")
        self.assertEqual(p.name, "PART")
        self.assertTrue(has(p.diag.warnings, "comment line ignored"))

    def test_end_line_stops_the_load(self):
        for end in ("END", "E", "End", "END$", "e"):
            p = parse("N1(0)X1$\n%s\nN2(0)X2$\n" % end)
            self.assertEqual(len(p.blocks), 1, end)
            self.assertEqual(p.end_line, 2)
            self.assertTrue(has(p.diag.warnings, "after the END line"))
        # an EIA work offset line is not an END line
        self.assertEqual(parse("N1(0)X1$\nE1\n").blocks[1].plain_eia, True)

    def test_hash_terminator_and_event_slash(self):
        p = parse("N9(0/)#\nN10(7) F13 L17#\nN13X.5/#\n")
        self.assertTrue(p.blocks[0].event_slash)
        self.assertEqual([str(w) for w in p.blocks[1].words], ["F13", "L17"])
        b = p.blocks[2]
        self.assertTrue(b.plain_eia)
        self.assertEqual((b.event, b.seq, str(b.words[0])), ("E", "13", "X.5/"))
        self.assertEqual(b.body(), "X.5/")

    def test_block_delete(self):
        b = parse("/N5(0)X1.$\n").blocks[0]
        self.assertTrue(b.deleted)

    def test_text_and_eia_events(self):
        p = parse("N0.2(T) 4-THDS PITCH.125$\nN0012(E)G01X1.234Y0$\n")
        self.assertEqual(p.blocks[0].text.strip(), "4-THDS PITCH.125")
        self.assertEqual([str(w) for w in p.blocks[1].words], ["G01", "X1.234", "Y0"])

    def test_errors_have_line_numbers(self):
        p = parse("N1(0)X1$\nN2(10)X1$\nN3(0)X$\nN4(0)X1?Y2$\n")
        errs = p.diag.errors
        self.assertEqual([m.line for m in errs], [2, 3, 4])
        self.assertIn("bad event (10)", errs[0].text)
        self.assertIn("word X has no number", errs[1].text)
        self.assertIn("unexpected character", errs[2].text)
        self.assertIn("line 3 (N3)", str(errs[1]))

    def test_tolerated_lines(self):
        p = parse("%\nO1001 (HEADER)\n\nN1(0)X1$ junk\n%\n")
        self.assertEqual(len(p.blocks), 1)
        self.assertEqual(p.blocks[0].trailing, "junk")
        self.assertTrue(has(p.diag.notes, "header line ignored"))

    def test_block_without_n(self):
        p = parse("N1(0)X1$\n(0)X2$\n")
        self.assertEqual(len(p.blocks), 2)
        self.assertTrue(has(p.diag.warnings, "without a sequence number"))


# ---------------------------------------------------------------------------------------------
class OutputContractTests(unittest.TestCase):
    def test_first_line_preamble_and_m2(self):
        res = tr("N1(0)X1.Y2.$\n", name="PART.DP")
        lines = res.gcode.splitlines()
        self.assertEqual(lines[0], "(ConvoMill program PART.DP, translated by convomill "
                                   "0.1.0)")
        self.assertIn(PREAMBLE, lines)
        self.assertEqual(lines[-1], "M2")
        self.assertTrue(res.gcode.endswith("\n"))
        mm = [ln for ln in tr("N1(0)X1$\n", units="mm").gcode.splitlines()
              if not ln.startswith("(")]
        self.assertEqual(mm[:2], [PREAMBLE, "G21"])

    def test_dp_comment_per_block(self):
        res = tr("N1390(0)X0.5Y-0.25$\n")
        self.assertIn("(DP N1390 <0>X0.5Y-0.25)", res.gcode)

    def test_program_name_line(self):
        res = tr("(STANDOFF)$\nN1(0)X1$\n")
        self.assertIn("(program name STANDOFF)", res.gcode)

    def test_no_m2_after_m30(self):
        res = tr(TOOL + "N3(9)M30$\nN4(0)X1$\n")
        self.assertEqual(code(res)[-1], "M30")
        self.assertNotIn("X1", res.gcode.split("M30")[1])

    def test_never_raises(self):
        for junk in ("", "\x00\x01", "(((((", "N1(", "N1(0)X1/$", "N1(6)F1T5$", "N1(7)F1L1$",
                     "N1(5)$", "N1(3)$", "N1(4)$", "N1(E)G2X1$", "N1(Z)$", "N1(0)G99$"):
            res = tr(junk)
            self.assertIsInstance(res.gcode, str)

    def test_messages_copied_into_output(self):
        res = tr("N1(0)X1$\nN2(Z)X1$\n")
        self.assertFalse(res.ok)
        self.assertIn("(error: line 2 <N2>: unknown event <Z>)", res.gcode)
        self.assertNotIn("(error", tr("N1(0)X1$\nN2(Z)X1$\n",
                                      messages_in_output=False).gcode)

    def test_to_dict_is_json(self):
        res = tr(TOOL + "N3(0)X1$\nN4(7)F3L3$\n")
        d = json.loads(json.dumps(res.to_dict()))
        self.assertTrue(d["ok"])
        self.assertEqual(len(d["source_map"]), len(res.gcode.splitlines()))


# ---------------------------------------------------------------------------------------------
class PositionTests(unittest.TestCase):
    def test_rapid_z_up_first_and_down_last(self):
        res = tr(TOOL + "N3(0)X0Y0Z1.$\nN4(0)X1.Y1.Z2.$\nN5(0)X2.Y2.Z.1$\n")
        c = code(res)
        i = c.index("G0 Z2")
        self.assertEqual(c[i + 1], "G0 X1 Y1")
        j = c.index("G0 X2 Y2")
        self.assertEqual(c[j + 1], "G0 Z0.1")

    def test_rapid_with_unknown_z_never_diagonal(self):
        # After a work offset change the tool's Z in the new system is unknown: a single
        # G0 X Y Z could cut through the part on the way up (rapid-gouge found by the solid sim)
        res = tr(TOOL + "N3(0)X0Y0Z.1$\nN4(1)Z-.15F10.$\nN5(9)E2$\nN6(0)X2.Y1.Z.5$\n"
                 "N7(1)Z-.15F10.$\nN8(9)E1$\nN9(0)X-1.Y-1.Z.5$\n")
        self.assertTrue(res.ok, texts(res.errors))
        c = code(res)
        self.assertFalse([ln for ln in c if ln.startswith("G0") and "Z" in ln and "X" in ln])
        i = c.index("o9002 if [#5422 LT 0.5]")
        self.assertEqual(c[i:i + 7], ["o9002 if [#5422 LT 0.5]", "G0 Z0.5", "G0 X2 Y1",
                                      "o9002 else", "G0 X2 Y1", "G0 Z0.5", "o9002 endif"])
        self.assertIn("o9003 if [#5422 LT 0.5]", c)   # every block gets its own number
        # Z known again after the move: the plain safe order, no run-time test
        res2 = tr(TOOL + "N3(0)X0Y0Z1$\nN4(0)X1.Y1.Z2.$\n")
        self.assertEqual([ln for ln in code(res2) if ln.startswith("o")][-1], "o9001 endif")

    def test_ext_cycle_without_xy_after_cycle_is_refused(self):
        res = tr(TOOL + "N3(0)X1.Y1.Z.5$\nN4(X)G5X1.Y1.Z-.1L2.W.1F10.$\nN5(X)G5Z-.1L2.W.1F10.$\n")
        self.assertIn("program X and Y", texts(res.errors)[0])
        # at a known tool position it still works there
        ok = tr(TOOL + "N3(0)X1.5Y2.Z.5$\nN4(X)G5Z-.1L2.W.1F10.$\n")
        self.assertTrue(ok.ok, texts(ok.errors))

    def test_rapid_unknown_z_metric(self):
        c = code(tr(TOOL + "N3(0)X10.Y5.Z12.5$\n", units="mm"))
        self.assertIn("o9001 if [#5422 LT 12.5]", c)

    def test_drill_cycle_is_modal_until_g0(self):
        res = tr(TOOL + "N3(0)X0.Y0.Z1.$\nN4(0)X0.Y0.Z-0.1F2.0G1W.1$\nN5(0)X0.75Y0.$\n"
                 "N6(0)G0$\nN7(0)X2.Y0.$\n")
        holes = args(res, "dp_hole")
        self.assertEqual([(h["x"], h["y"]) for h in holes], [(0, 0), (0.75, 0)])
        h = holes[0]
        self.assertEqual((h["z"], h["r1"], h["r2"], h["cyc"], h["f"]), (-0.1, 0.1, 0.1, 1, 2))
        self.assertIn("G0 X2 Y0", code(res))

    def test_peck_words(self):
        res = tr(TOOL + "N3(0)X.7344Y1.067Z-.75W.1F4G3K.25Q.03$\nN4(0)X1.K.1/O.5$\n")
        a, b = args(res, "dp_hole")
        self.assertEqual((a["cyc"], a["peck"], a["pclr"], a["brk"]), (3, 0.25, 0.03, 0))
        self.assertEqual((b["peck"], b["brk"], b["r2"]), (0.1, 1, 0.5))
        self.assertFalse(has(res.warnings, "O (2nd reference plane"))

    def test_default_peck_clearance(self):
        self.assertEqual(args(tr(TOOL + "N3(0)X0Y0Z-1W.1F5G3K.2$\n"), "dp_hole")[0]["pclr"],
                         0.02)
        self.assertEqual(args(tr(TOOL + "N3(0)X0Y0Z-10W2F50G3K2$\n", units="mm"),
                              "dp_hole")[0]["pclr"], 0.5)

    def test_g7_dead_spindle_and_g8_rigid_tap(self):
        res = tr(TOOL + "N3(0)X0Y0Z-.4F4G7W.1$\nN4(0)G0$\nN5(0)X1Y0Z-.5F54.5G8W.2$\n")
        self.assertEqual([h["cyc"] for h in args(res, "dp_hole")], [7, 8])
        self.assertFalse(has(res.warnings, "open question 7"))

    def test_g6_load_position(self):
        res = tr(TOOL + "N3(0)X0Y0Z1$\nN4(0)X0Y0Z-1W.1F5G1$\nN5(0)X5.Y5.G6$\nN6(0)X6.$\n")
        c = code(res)
        self.assertIn("G92 X5 Y5", c)
        self.assertTrue(has(res.warnings, "G6 (load position) written as G92"))
        # G6 does not drill and leaves the cycle active: the next X drills
        holes = args(res, "dp_hole")
        self.assertEqual([(h["x"], h["y"]) for h in holes], [(0, 0), (6, 5)])
        self.assertNotIn(6, [h["cyc"] for h in holes])

    def test_cycle_errors(self):
        res = tr(TOOL + "N3(0)X0Y0Z-1F5G1$\n")
        self.assertEqual(res.errors[0].line, 3)
        self.assertIn("no 1st reference plane W", res.errors[0].text)
        self.assertIn("does not exist", tr("N1(0)G9$\n").errors[0].text)
        self.assertIn("no feed", tr(TOOL + "N3(0)X0Y0Z-1W.1G1$\n").errors[0].text)

    def test_cycle_words_without_cycle(self):
        res = tr("N1(0)X1W.1K.1$\n")
        self.assertTrue(has(res.warnings, "no cycle active"))

    def test_polar_position_unsupported(self):
        self.assertIn("not supported", tr("N1(0)P0V45D2$\n").errors[0].text)

    def test_event_slash(self):
        res = tr("N1(0)X0Y0$\nN9(0/)$\n")
        self.assertTrue(res.ok)
        self.assertTrue(has(res.warnings, "slash after the event code"))


# ---------------------------------------------------------------------------------------------
class LinearArcTests(unittest.TestCase):
    def test_linear_feed_is_modal(self):
        res = tr(TOOL + "N3(0)X0Y0Z0$\nN4(1)X1F10$\nN5(1)Y1$\nN6(1)X0F20$\n")
        self.assertEqual(code(res)[-4:-1], ["G1 X1 F10", "G1 Y1", "G1 X0 F20"])

    def test_no_feed_error(self):
        res = tr(TOOL + "N3(0)X0Y0$\nN4(1)X1$\n")
        self.assertEqual(res.errors[0].line, 4)
        self.assertIn("no feed", res.errors[0].text)

    def test_cutter_compensation(self):
        res = tr(TOOL + "N3(0)X-1Y0Z0$\nN4(1)X0C1F10$\nN5(1)Y1$\nN6(1)X1C2$\nN7(1)X2C0$\n")
        c = code(res)
        self.assertIn("G41 D3 G1 X0 F10", c)
        self.assertEqual(c[c.index("G1 Y1") + 1], "G40")
        self.assertIn("G42 D3 G1 X1", c)
        self.assertIn("G40 G1 X2", c)

    def test_zero_length_compensation_start(self):
        res = tr(TOOL + "N3(0)X0Y0Z0$\nN4(1)X0/C1F10$\nN5(1)X1$\n")
        c = code(res)
        self.assertIn("G41 D3", c)
        self.assertEqual(c[c.index("G41 D3") + 1], "G1 X1 F10")

    def test_compensation_off_before_program_end(self):
        res = tr(TOOL + "N3(0)X0Y0Z0$\nN4(1)X1C1F10$\nN5(9)M30$\n")
        self.assertEqual(code(res)[-2:], ["G40", "M30"])

    def test_arc_directions_and_incremental_centre(self):
        res = tr(TOOL + "N3(0)X-0.1975Y-0.0625Z0$\nN4(2)X0.0625Y0.1975I.0625J-.0625D0F10$\n"
                 "N5(2)X0.3225Y-0.0625I.0625J-.0625D0$\n"
                 "N6(2)X-0.1975Y-0.0625I.0625J-.0625D1$\n")
        c = code(res)
        self.assertIn("G2 X0.0625 Y0.1975 I0.26 J0 F10", c)
        self.assertIn("G2 X0.3225 Y-0.0625 I0 J-0.26", c)
        self.assertIn("G3 X-0.1975 Y-0.0625 I-0.26 J0", c)
        self.assertNotIn("G90.1", res.gcode)

    def test_arc_planes(self):
        res = tr(TOOL + "N3(0)X1Y0Z-.1$\nN4(2)P1X1Y.5Z.4J.5K-.1D0F15$\n"
                 "N5(0)X1Y0Z-.1$\nN6(2)P2X1.5Y0Z.4I1.5K-.1D1$\n")
        c = code(res)
        self.assertIn("G19 G2 X1 Y0.5 Z0.4 J0.5 K0 F15", c)
        self.assertIn("G18 G3 X1.5 Y0 Z0.4 I0.5 K0", c)

    def test_helix(self):
        res = tr(TOOL + "N3(0)X0Y0Z.25$\nN4(2)X0Y0Z-.05I.5J0D0F12$\n")
        self.assertIn("G2 X0 Y0 Z-0.05 I0.5 J0 F12", code(res))

    def test_arc_radius_mismatch(self):
        res = tr(TOOL + "N3(0)X0Y0Z0$\nN4(2)X2Y0I.5J0D0F10$\n")
        self.assertIn("not on one circle", res.errors[0].text)
        self.assertEqual(res.errors[0].line, 4)

    def test_arc_needs_direction_and_centre(self):
        self.assertIn("direction D", tr(TOOL + "N3(0)X0Y0$\nN4(2)X1Y1I1J0F5$\n").errors[0].text)
        self.assertIn("needs I and J", tr(TOOL + "N3(0)X0Y0$\nN4(2)X1Y1D0F5$\n").errors[0].text)

    def test_arc_compensation_words(self):
        res = tr(TOOL + "N3(0)X0Y0Z0$\nN4(2)X1Y1I1J0D0F5C1$\n")
        self.assertIn("only with a straight move", res.errors[0].text)
        res = tr(TOOL + "N3(0)X-1Y0Z0$\nN4(1)X0C1F5$\nN5(2)X1Y1I1J0D0C0$\nN6(1)X2$\n")
        c = code(res)
        self.assertEqual(c[c.index("G2 X1 Y1 I1 J0") + 1], "G40")
        self.assertTrue(has(res.warnings, "turned off after the arc"))

    def test_arc_by_angles(self):
        res = tr(TOOL + "N3(0)X.25Y0Z0$\nN4(2)Z-.125/I0J0A0B360D0F25C0G0$\n")
        self.assertTrue(res.ok, texts(res.errors))
        self.assertIn("G2 X0.25 Y0 Z-0.125 I-0.25 J0 F25", code(res))
        self.assertTrue(has(res.warnings, "open question 15"))
        res = tr(TOOL + "N3(0)X1Y0Z0$\nN4(2)I0J0A0B720D1F25$\nN5(2)I0J0A0B90D1$\n")
        c = code(res)
        self.assertIn("G3 X1 Y0 I-1 J0 P2 F25", c)
        self.assertIn("G3 X0 Y1 I-1 J0", c)

    def test_arc_by_angles_errors(self):
        self.assertIn("not at the start angle",
                      tr(TOOL + "N3(0)X1Y0$\nN4(2)I0J0A90B180D1F5$\n").errors[0].text)
        self.assertIn("not both", tr(TOOL + "N3(0)X1Y0$\nN4(2)X0Y1I0J0B90D1F5$\n").errors[0].text)

    def test_arc_radius_form_and_e_unsupported(self):
        res = tr(TOOL + "N3(0)X0Y0Z0$\nN4(2)X1Y1R1.D0F10$\n")
        self.assertTrue(res.ok, texts(res.errors))
        self.assertIn("G2 X1 Y1 R1 F10", code(res))
        self.assertIn("not both", tr(TOOL + "N3(0)X0Y0$\nN4(2)X1Y1I0J1R1D0F10$\n").errors[0].text)
        self.assertIn("not supported", tr(TOOL + "N3(0)X0Y0$\nN4(2)X1Y1I0J1E1.2D0F10$\n").errors[0].text)


# ---------------------------------------------------------------------------------------------
class MillingEventTests(unittest.TestCase):
    def test_frame_corner_is_the_start_position(self):
        res = tr(TOOL + "N3(0)X1.Y2.Z.5$\nN4(3)X2.Y1.Z-.1W.1C0F12.$\n")
        f = args(res, "dp_frame")[0]
        self.assertEqual((f["cx"], f["cy"], f["w"], f["h"], f["type"]), (2, 2.5, 2, 1, 0))
        self.assertEqual((f["z"], f["r1"], f["r2"], f["f"]), (-0.1, 0.1, 0.1, 12))
        self.assertFalse(has(res.warnings, "guessed letter"))

    def test_frame_side_from_c_and_d(self):
        base = TOOL + "N3(0)X0Y0Z.5$\nN4(3)X2Y1Z-.1W.1F12%s$\n"
        cases = {"C1D1": (1, 0), "C2D0": (1, 1), "C1D0": (2, 0), "C2D1": (2, 1)}
        for words, (ftype, d) in cases.items():
            f = args(tr(base % words), "dp_frame")[0]
            self.assertEqual((f["type"], f["dir"]), (ftype, d), words)

    def test_frame_pocket(self):
        res = tr(TOOL + "N3(0)X0Y0Z.5$\nN4(3)X2Y1.5R.25Z-.3W.1O.5C1D1G7J.05F12P5K.1L.01$\n")
        f = args(res, "dp_frame")[0]
        self.assertEqual((f["type"], f["step"], f["cr"], f["r2"], f["fp"], f["peck"], f["fin"]),
                         (3, 0.05, 0.25, 0.5, 5, 0.1, 0.01))
        f = args(tr(TOOL + "N3(0)X0Y0Z.5$\nN4(3)X2Y1Z-.3W.1C2D0G7F12$\n"), "dp_frame")[0]
        self.assertEqual(f["step"], 0.0)

    def test_frame_errors(self):
        self.assertIn("error 033", tr(TOOL + "N3(0)X0Y0$\nN4(3)X2Y1Z-.1W.1G7F5$\n")
                      .errors[0].text)
        self.assertIn("puts the tool outside",
                      tr(TOOL + "N3(0)X0Y0$\nN4(3)X2Y1Z-.1W.1C1D0G7F5$\n").errors[0].text)
        self.assertIn("position is unknown", tr(TOOL + "N3(3)X2Y1Z-.1W.1F5$\n").errors[0].text)

    def test_frame_negative_size_and_z_from_w(self):
        res = tr(TOOL + "N3(0)X7Y2Z.5$\nN4(3)X-1.5Y-1Z-.05/W.1C2D0G7F12$\n")
        f = args(res, "dp_frame")[0]
        self.assertEqual((f["cx"], f["cy"], f["w"], f["h"], f["z"]), (6.25, 1.5, 1.5, 1, 0.05))

    def test_frame_forgets_xy(self):
        res = tr(TOOL + "N3(0)X0Y0Z.5$\nN4(3)X2Y1Z-.1W.1F12$\nN5(0)X1/$\n")
        self.assertEqual(code(res)[-2], "G0 X1")
        self.assertFalse(has(res.warnings, "incremental move from an unknown position"))

    def test_circle(self):
        res = tr(TOOL + "N3(0)X0Y0Z.5$\nN4(4)X0Y0Z-.47/W.1R.281D1C1G7K.07P2.5F6$\n")
        c = args(res, "dp_circle")[0]
        self.assertEqual((c["dia"], c["z"], c["r1"], c["type"], c["dir"], c["peck"], c["fp"],
                          c["f"], c["step"]), (0.562, -0.37, 0.1, 3, 0, 0.07, 2.5, 6, 0.0))

    def test_blank_d_is_d0(self):
        # the real executive (001.I03.12, in the emulator 2026-12-13) cuts a frame or circle mill with
        # D left out exactly as D0 (clockwise), for C0, C1 and C2, with M3 or M4
        for spindle in ("M3", "M4"):
            pre = TOOL + "N2(9)%sS1000$\nN3(0)X0Y0Z.5$\n" % spindle
            for ev, sub, words in (("(3)X2Y1R.25Z-.1W.1F12", "dp_frame", ("C0", "C1", "C2")),
                                   ("(4)X1Y1R.5Z-.1W.1F12", "dp_circle", ("C0", "C1", "C2"))):
                for c in words:
                    blank = tr(pre + "N4%s%s$\n" % (ev, c))
                    d0 = tr(pre + "N4%s%sD0$\n" % (ev, c))
                    self.assertTrue(blank.ok, texts(blank.errors))
                    self.assertEqual(args(blank, sub), args(d0, sub), (spindle, ev, c))

    def test_frame_without_r_warns_like_the_control(self):
        res = tr(TOOL + "N3(0)X0Y0Z.5$\nN4(3)X2Y1Z-.1W.1C0F12$\n")
        self.assertTrue(res.ok)
        self.assertTrue(has(res.warnings, "fault 036"))
        self.assertEqual(args(res, "dp_frame")[0]["cr"], 0)
        self.assertFalse(has(tr(TOOL + "N3(0)X0Y0Z.5$\nN4(3)X2Y1R0Z-.1W.1F12$\n").warnings, "fault 036"))

    def test_circle_types(self):
        base = TOOL + "N3(0)X0Y0Z.5$\nN4(4)X1Y1R.5Z-.1W.1F10%s$\n"
        for words, ctype in (("C0", 0), ("", 0), ("C1D1", 1), ("C2D1", 2), ("C2D0", 1)):
            self.assertEqual(args(tr(base % words), "dp_circle")[0]["type"], ctype, words)
        self.assertIn("error 033", tr(base % "C0G7").errors[0].text)

    def test_circle_keeps_the_start_position(self):
        res = tr(TOOL + "N3(0)X5Y3Z.5$\nN4(4)X0./Y0./R.5Z-.1W.1F10$\nN5(1)X1./F5$\n")
        c = args(res, "dp_circle")[0]
        self.assertEqual((c["cx"], c["cy"]), (5, 3))
        self.assertIn("G1 X6 F5", code(res))

    def test_circle_overlap_angle_a_ignored(self):
        res = tr(TOOL + "N3(0)X0Y0Z.5$\nN4(4)X1Y1R.5Z-.1W.1A15.F10$\n")
        self.assertTrue(res.ok, texts(res.errors))
        self.assertTrue(has(res.warnings, "overlap angle"))

    def test_no_tool_warning(self):
        res = tr("N1(0)X0Y0Z1$\nN2(4)X0Y0R.5Z-.1W.1F10$\n")
        self.assertTrue(has(res.warnings, "before any tool was selected (T, M6)"))

    def test_bolt_circle(self):
        res = tr(TOOL + "N3(0)X2Y5Z1$\nN4(5)Z-.92A22.5R.953F25.G3W-.85K.05H16.16$\n")
        b = args(res, "dp_bolt_circle")[0]
        self.assertEqual((b["cx"], b["cy"], b["rad"], b["a0"], b["n"], b["span"], b["skip"]),
                         (2, 5, 0.953, 22.5, 16, -360, 0))
        self.assertEqual((b["z"], b["r1"], b["cyc"], b["peck"], b["f"]), (-0.92, -0.85, 3, 0.05, 25))
        c = code(res)
        after = c[next(i for i, ln in enumerate(c) if ln.startswith("o<dp_bolt_circle>")):]
        self.assertNotIn("G0 X2 Y5", after)   # classic control stays above the last hole

    def test_bolt_circle_partial_patterns(self):
        res = tr(TOOL + "N3(0)X5Y2Z1$\nN4(5)Z-.5A90R1H8.3G1W.1F6$\nN5(5)Z-.5A270R1H8.3G1W.1F6$\n")
        a, b = args(res, "dp_bolt_circle")
        self.assertEqual((a["n"], a["span"], a["cx"]), (3, -90, 5))
        self.assertEqual((b["a0"], b["cx"], b["cy"], b["span"]), (-90, 5, 2, -90))

    def test_bolt_circle_uses_the_position_cycle(self):
        res = tr(TOOL + "N3(0)X8Y2Z-.3F8G1W.1O.5$\nN4(5)R.75A0H4$\n")
        b = args(res, "dp_bolt_circle")[0]
        self.assertEqual((b["cx"], b["z"], b["r2"], b["cyc"]), (8, -0.3, 0.5, 1))

    def test_bolt_circle_errors(self):
        self.assertIn("O50", tr(TOOL + "N3(0)X0Y0$\nN4(5)R1H4.6G1Z-1W.1F5$\n").errors[0].text)
        self.assertIn("O50", tr(TOOL + "N3(0)X0Y0$\nN4(5)R1G1Z-1W.1F5$\n").errors[0].text)
        self.assertIn("needs a hole cycle", tr(TOOL + "N3(0)X0Y0$\nN4(5)R1H4$\n").errors[0].text)
        self.assertIn("unknown", tr(TOOL + "N3(5)R1H4G1Z-1W.1F5$\n").errors[0].text)

    def test_bolt_circle_mirrored(self):
        res = tr(TOOL + "N3(S)I1$\nN4(0)X1Y0Z1$\nN5(5)R1H4.3A0G1Z-1W.1F5$\n")
        b = args(res, "dp_bolt_circle")[0]
        self.assertEqual((b["cx"], b["a0"], b["span"]), (-1, 180, 180))

    def test_cavity(self):
        # Legacy T0/T1/T2 placeholder cavity compatibility
        res = tr(TOOL + "N3(C)G8T1X1Y1Z0R.75K.1F10W.5$\n")
        self.assertEqual(calls(res)[0][0], "dp_cavity_hemi")
        res = tr(TOOL + "N3(C)T0X6Y1Z0I1.5J1L-.2K.1F10W.5$\n")
        r = args(res, "dp_cavity_rect")[0]
        self.assertEqual((r["w"], r["h"], r["z"], r["step"]), (1.5, 1, -0.2, 0.0))
        self.assertIn("G9 (convex)", tr(TOOL + "N3(C)G9T1X1Y1Z0R.75K.1F10W.5$\n").errors[0].text)

        # Real classic control 06b_event_C swept concave, tapered, convex, and rotated cavities
        sw = tr(TOOL + "N3(0)X-3.Y-2.Z-0.1$\nN4(C)R0.5D0.5L1.0I0.25A0.B180.C45.F60.G8$\nN5(0)X1./$\n")
        self.assertTrue(sw.ok, texts(sw.errors))
        sc = args(sw, "dp_cavity_swept")[0]
        self.assertEqual((sc["sx"], sc["sy"], sc["zref"], sc["r_start"], sc["r_end"],
                          sc["length"], sc["inc"], sc["mode"]),
                         (-3.0, -2.0, -0.1, 0.5, 0.5, 1.0, 0.25, 8))
        # Ends at (x0, y0 + L) = (-3.0, -1.0) so following X1./ goes to X-2.0
        self.assertIn("G0 X-2", code(sw))

        sw_taper = tr(TOOL + "N3(R)X0Y0C90$\nN4(0)X0Y0Z0.1$\n"
                      "N5(C)R0.6D0.35L0.8I0.2S0.05T0.15J0.1K0.2A10.B170.G9F20.$\n")
        self.assertTrue(sw_taper.ok, texts(sw_taper.errors))
        st_arg = args(sw_taper, "dp_cavity_swept")[0]
        self.assertEqual((st_arg["r_start"], st_arg["r_end"], st_arg["s_start"], st_arg["s_end"],
                          st_arg["b_start"], st_arg["b_end"], st_arg["mode"], round(st_arg["rot"], 3)),
                         (0.6, 0.35, 0.05, 0.15, 0.1, 0.2, 9, 90.0))

        self.assertIn("fault 121", tr(TOOL + "N3(0)X0Y0Z0$\nN4(C)R0.5L0I0.2F20$\n").errors[0].text)

    def test_probe(self):
        res = tr(TOOL + "N3(0)X1Y1Z1$\nN4(P)G1X1Y1Z.5L1F5W1$\nN5(P)G2X3Y1Z-.1L.5F5D2W1E2$\n")
        a, b = args(res, "dp_probe")
        self.assertEqual((a["mode"], b["mode"], b["dia"], b["setwcs"]), (4, 5, 2, 2))
        self.assertIn("calibrate", tr(TOOL + "N3(P)G0X1Y1Z1L1F5$\n").errors[0].text)


# ---------------------------------------------------------------------------------------------
class FlowTests(unittest.TestCase):
    def test_subroutine_by_n_value(self):
        res = tr(TOOL + "N3(0)X0Y0Z.5$\nN4(7)F50L51$\nN5(9)M30$\nN50(0)X1/$\nN51(0)Y1/$\n")
        c = code(res)
        self.assertEqual(c[-3:], ["G0 X1", "G0 Y1", "M30"])
        self.assertIn("[sub from N4]", res.gcode)

    def test_sub_in_repeat(self):
        text = ("N9(0/)#\nN10(7) F13 L17#\nN11(6) F9 T10#\nN12(9) M30#\nN13X.5/#\nN14Y.5/#\n"
                "N15X-.5/#\nN16Y-.5/#\nN17X1./#\n")
        res = tr(text)
        self.assertTrue(res.ok, texts(res.errors))
        c = code(res)
        self.assertEqual(c.count("G91 G0 X1"), 11)
        self.assertEqual(c[-1], "M30")

    def test_subroutine_errors(self):
        self.assertIn("no block N99", tr("N1(7)F99L99$\n").errors[0].text)
        self.assertIn("endless recursion", tr("N1(7)F1L2$\nN2(0)X1$\n").errors[0].text)
        res = tr("N1(7)F5L5$\nN5(7)F6L6$\nN6(7)F5L5$\n", max_depth=4)
        self.assertTrue(has(res.errors, "nesting deeper than 4"))

    def test_duplicate_sequence_number(self):
        res = tr("N1(0)X1$\nN5(0)X2$\nN5(0)X3$\nN6(7)F5L5$\n")
        self.assertTrue(has(res.warnings, "N5 occurs 2 times"))

    def test_repeat_range_ends_before_the_repeat(self):
        res = tr(TOOL + "N3(0)X0Y0Z1$\nN4(0)X0Y0Z-.2F8G1W.1$\nN5(0)X1Y0$\nN6(6)F4T2Y1$\n"
                 "N7(0)G0$\n")
        holes = [(h["x"], h["y"]) for h in args(res, "dp_hole")]
        self.assertEqual(holes, [(0, 0), (1, 0), (0, 1), (1, 1), (0, 2), (1, 2)])
        self.assertIn("[rep 2]", res.gcode)

    def test_repeat_count_flag(self):
        old = E.REPEAT_COUNT_INCLUDES_FIRST
        runs = {}
        try:
            for flag in (False, True):
                E.REPEAT_COUNT_INCLUDES_FIRST = flag
                res = tr(TOOL + "N3(0)X0Y0Z1$\nN4(0)X0/$\nN5(0)X1/$\nN6(6)F5T3$\n")
                runs[flag] = res.gcode.count("(DP N5 ")
        finally:
            E.REPEAT_COUNT_INCLUDES_FIRST = old
        self.assertEqual(runs, {False: 4, True: 3})

    def test_polar_and_rotary_repeat(self):
        res = tr(TOOL + "N3(0)X3Y0Z.1$\nN4(1)X3.5F15$\nN5(6)F3T1P0V90D1$\n")
        self.assertIn("G0 X3 Y1", code(res))
        res = tr(TOOL + "N3(R)X5Y1C0$\nN4(0)X6Y1Z.1$\nN5(6)F4T1C90$\n")
        self.assertIn("G0 X5 Y2", code(res))
        res = tr(TOOL + "N3(0)X6Y1Z.1$\nN4(6)F3T1C90$\n")
        self.assertTrue(has(res.warnings, "no Rotate centre"))

    def test_repeat_step_moves_events_that_start_at_the_tool(self):
        # Frame Mill starts at the tool position: each pass is the frame moved one step
        # (it used to cut the same frame T more times)
        res = tr(TOOL + "N4(0)X0.Y0.Z0.5$\nN5(3)X2.Y1.5Z-0.1W0.1R0.25D0C0K0.1P6.F12.$\n"
                 "N5.5(6)F5T2Y-2.0$\n")
        self.assertTrue(res.ok, texts(res.errors))
        self.assertEqual([(a["cx"], a["cy"]) for a in args(res, "dp_frame")],
                         [(1, 0.75), (1, -1.25), (1, -3.25)])
        frame = "N4(0)X1Y0Z.5$\nN5(3)X2.Y1.5Z-.1W.1F12.$\n"
        res = tr(TOOL + frame + "N6(6)F5T2P0V90D2.$\n")
        self.assertEqual([(a["cx"], a["cy"]) for a in args(res, "dp_frame")],
                         [(2, 0.75), (2, 2.75), (2, 4.75)])
        res = tr(TOOL + "N3(R)X0Y0C0$\n" + frame + "N6(6)F5T2C90$\n")
        self.assertEqual([(round(a["cx"], 9), round(a["cy"], 9), a["rot"])
                          for a in args(res, "dp_frame")],
                         [(2, 0.75, 0), (-0.75, 2, 90), (-2, -0.75, 180)])
        res = tr(TOOL + frame + "N6(6)F5T1Z-.1$\n")
        self.assertEqual([a["z"] for a in args(res, "dp_frame")], [-0.1, -0.2])
        # a hole at the tool position (cycle active, only Z given)
        res = tr(TOOL + "N4(0)X1Y1Z.5$\nN5(0)G1Z-.2W.1F8$\nN6(0)Z-.3$\nN7(6)F6T2X1$\n")
        self.assertEqual([(h["x"], h["y"]) for h in args(res, "dp_hole")],
                         [(1, 1), (1, 1), (2, 1), (3, 1)])
        # the swept Cavity Mill starts at the tool and ends L further on in Y
        res = tr(TOOL + "N3(0)X-3.Y-2.Z-0.1$\nN4(C)R0.5D0.5L1.0I0.25A0.B180.C45.F60.G8$\n"
                 "N5(6)F4T2X2$\n")
        self.assertEqual([(a["sx"], a["sy"]) for a in args(res, "dp_cavity_swept")],
                         [(-3, -2), (-1, -1), (1, 0)])
        # after the Repeat the programmed position is the tool's again: no extra move
        res = tr(TOOL + "N4(0)X0Y0Z.5$\nN5(3)X2.Y1.5Z-.1W.1F12.$\nN6(6)F5T2Y-2.$\n"
                 "N7(0)Z1$\nN8(0)X1/$\n")
        self.assertEqual(code(res)[-3:], ["G0 Z1", "G0 X1", "M2"])

    def test_repeat_step_moves_omitted_axes(self):
        # an axis the repeated block omits also moves by the step
        res = tr(TOOL + "N4(0)X0Y0Z.5$\nN5(0)X1$\nN6(6)F5T2Y1$\n")
        self.assertEqual(code(res)[-4:], ["G0 X1", "G0 X1 Y1", "G0 X1 Y2", "M2"])
        self.assertTrue(has(res.warnings, "this rapid also takes Y there"))
        res = tr(TOOL + "N4(0)X0Y0Z.5$\nN5(0)X1/$\nN6(6)F5T2Y1$\n")
        self.assertEqual(code(res)[-4:], ["G0 X1", "G0 X2 Y1", "G0 X3 Y2", "M2"])
        # a cutting move: a straight feed to the stepped start first, then the move itself
        res = tr(TOOL + "N4(0)X0Y0Z-.1$\nN5(1)X1F10$\nN6(6)F5T1Y1$\n")
        self.assertEqual(code(res)[-4:], ["G1 X1 F10", "G1 Y1", "G1 X1", "M2"])
        self.assertTrue(has(res.warnings, "straight feed move to the stepped start"))
        res = tr(TOOL + "N4(0)X0Y-8Z-.05$\nN5(2)X0Y-8I.5J-8D1F10$\nN6(6)F5T1X2$\n")
        self.assertEqual(code(res)[-4:],
                         ["G3 X0 Y-8 I0.5 J0 F10", "G1 X2", "G3 X2 Y-8 I0.5 J0", "M2"])
        # an axis the block programs needs no extra move (Z-stepped contour)
        res = tr(TOOL + "N4(0)X0Y0Z.5$\nN5(1)Z-.05F16$\nN6(1)X1$\nN7(6)F5T1Z-.1$\n")
        self.assertEqual(code(res)[-5:], ["G1 Z-0.05 F16", "G1 X1", "G1 Z-0.15", "G1 X1", "M2"])
        self.assertFalse(has(res.warnings, "Repeat step"))

    def test_repeat_errors(self):
        self.assertIn("not before", tr("N1(0)X1$\nN2(6)F2T1$\n").errors[0].text)
        self.assertIn("needs the number", tr("N1(0)X1$\nN2(6)F1$\n").errors[0].text)
        self.assertIn("one kind of step", tr("N1(0)X1$\nN2(6)F1T1X1C9$\n").errors[0].text)
        self.assertIn("XY only", tr("N1(0)X1$\nN2(6)F1T1P1D1$\n").errors[0].text)

    def test_runaway_guard(self):
        res = tr("N1(0)X1/$\nN2(6)F1T9999$\nN3(6)F1T9999$\n", max_blocks=1000)
        self.assertTrue(has(res.errors, "runaway"))

    def test_block_delete(self):
        text = TOOL + "N3(0)X0Y0$\n/N4(0)X5$\nN5(0)X6$\n"
        self.assertIn("G0 X5", code(tr(text)))
        res = tr(text, block_delete=True)
        self.assertNotIn("G0 X5", code(res))
        self.assertIn("[block delete: skipped]", res.gcode)


# ---------------------------------------------------------------------------------------------
class MachineFunctionTests(unittest.TestCase):
    def test_tool_words(self):
        res = tr("N1(9)M03T02$\nN2(0)X0Y0$\nN3(1)X1C1F5$\n")
        c = code(res)
        self.assertEqual(c[0], "T2 M6 G43 H2")
        self.assertIn("G41 D2 G1 X1 F5", c)
        self.assertFalse(has(res.warnings, "without M6"))

        res = tr("N1(9)M03T06E01S1069$\n")
        self.assertEqual(code(res)[:3], ["T6 M6 G43 H6", "G54", "S1069 M3"])
        self.assertFalse(has(res.warnings, "without M6"))

        res_strict = tr("N1(9)M03T06E01S1069$\n", single_t_code=False)
        self.assertTrue(has(res_strict.warnings, "without M6"))

        # Explicit 4-digit T0205 still overrides offset while T0202 matches single-T
        res_pair = tr("N1(9)M6T0202$\nN2(0)X0Y0$\nN3(1)X1C1F5$\n")
        self.assertEqual(code(res_pair)[0], "T2 M6 G43 H2")
        self.assertIn("G41 D2 G1 X1 F5", code(res_pair))

    def test_h_d_l_words(self):
        c = code(tr("N1(9)M6T1$\nN2(9)H5D7$\nN3(9)L8$\nN4(0)X0Y0$\nN5(1)X1C2F5$\n"))
        self.assertIn("G43 H5", c)
        self.assertIn("G43 H8", c)
        self.assertIn("G42 D7 G1 X1 F5", c)

    def test_work_offsets(self):
        self.assertIn("G59.3", code(tr("N1(9)E9$\n")))
        res = tr("N1(9)E14$\n")
        self.assertIn("--offset", res.errors[0].text)
        res = tr("N1(9)E14$\n", extra_offsets={14: (1.0, 2.0, 0.0)})
        self.assertEqual(code(res)[:2], ["G10 L2 P9 X1 Y2 Z0", "G59.3"])
        self.assertTrue(has(tr("N1(9)M0E0T0$\n").warnings, "E0"))

    def test_m_codes(self):
        c = code(tr("N1(9)M8$\nN2(9)M9$\nN3(9)M1$\nN4(9)M19$\n"))
        self.assertEqual(c[:4], ["M8", "M9", "M1", "M19"])
        res = tr("N1(9)M50$\n")
        self.assertIn("(M50 not translated)", res.gcode)
        self.assertTrue(has(res.warnings, "M50"))

    def test_dwell(self):
        self.assertIn("G4 P0.5", code(tr("N1(8)L0.5$\n")))
        self.assertIn("dwell time L", tr("N1(8)$\n").errors[0].text)

    def test_text(self):
        res = tr("N1(T)T1 TOOL DIA .234$\nN2(T)MSG, (HI)$\n")
        self.assertIn("(T1 TOOL DIA .234)", res.gcode)
        self.assertIn("(- MSG, <HI>)", res.gcode)
        self.assertIn("(MSG, T1 TOOL DIA .234)", tr("N1(T)T1 TOOL DIA .234$\n",
                                                    text_msg=True).gcode)

    def test_header_words_on_events(self):
        res = tr("N2(0)X0.Y0.T0303S2000E1$\nN3(9)M3$\nN4(0)Z.1$\nN5(1)Z-.05F10.$\n"
                 "N6(1)X1.$\nN6.5(1)Y.5/$\nN7(1)X-1./H3$\nN8(1)C1X-.5Y1.F15.D4$\n")
        c = code(res)
        self.assertEqual(c[:3], ["T3 M6 G43 H3", "G54", "S2000"])
        self.assertIn("G1 Y0.5", c)
        self.assertIn("G41 D4 G1 X-0.5 Y1 F15", c)

    def test_macro_and_graphics(self):
        self.assertIn("Macro Call", tr("N1(M)P1Q1$\n").errors[0].text)
        res = tr("N1(G)$\n")
        self.assertTrue(res.ok)


# ---------------------------------------------------------------------------------------------
class TransformTests(unittest.TestCase):
    def test_setup_offset_is_modal_and_not_cumulative(self):
        res = tr("N1(0)X0Y0$\nN2(S)B1.$\nN3(0)X0Y0$\nN4(S)B2.$\nN5(0)X0Y0$\nN6(S)A1.$\n"
                 "N7(0)X0Y0$\nN8(S)B0.$\nN9(0)X0Y0$\nN10(S)$\nN11(0)X0Y0$\n")
        c = [ln for ln in code(res) if ln.startswith("G0")]
        self.assertEqual(c, [
            "G0 X0 Y0", "G0 X0 Y1", "G0 X0 Y2", "G0 X1 Y2", "G0 X1 Y0", "G0 X0 Y0",
        ])
        self.assertTrue(has(res.warnings, "empty (S) block resets"))

    def test_setup_modal_scale_mirror_and_travel_limits(self):
        # Exact Probe H1 sequence from real classic control ROM
        res = tr("N1(9)T1S1500M3$\n"
                 "N2(S)A-1.B-1.$\nN3(0)X-1.Y-1.Z-0.2$\n"
                 "N4(S)A-0.5$\nN5(0)X-1.Y-1.Z-0.2$\n"
                 "N6(S)X0.5Z0.5$\nN7(0)X-4.Y-4.Z-0.4$\n"
                 "N8(S)X1.Z1.I1$\nN9(0)X2.Y-2.Z-0.2$\n")
        self.assertTrue(res.ok, texts(res.errors))
        c = code(res)
        g0s = [ln for ln in c if ln.startswith("G0")]
        self.assertEqual(g0s, [
            # Z unknown at the start: Z order chosen at run time (both branches listed)
            "G0 Z-0.2", "G0 X-2 Y-2", "G0 X-2 Y-2", "G0 Z-0.2",
            "G0 X-1.5 Y-2",
            "G0 Z-0.2",
            "G0 X-2.5 Y-3",
            "G0 Z-0.2",
            "G0 X-2.5 Y-3",
            "G0 Z-0.2",
        ])

        # Travel limit words F/G/T/W/M/L are accepted/ignored with warnings, invalid scale errors
        lim = tr("N1(S)F2.G-20.T2.W-10.M1.L-12.$\n")
        self.assertTrue(lim.ok, texts(lim.errors))
        self.assertTrue(has(lim.warnings, "ignored"))
        self.assertIn("X scale must be > 0", tr("N1(S)X0$\n").errors[0].text)
        self.assertIn("Z scale must be > 0", tr("N1(S)Z-0.5$\n").errors[0].text)

    def test_setup_units(self):
        res = tr("N1(0)X1Y1$\nN2(S)P1$\nN3(1)X50.F100$\nN4(S)P0$\nN5(0)X1$\n")
        c = code(res)
        self.assertEqual(c[1], "G21")
        self.assertIn("G1 X50 F100", c)
        self.assertEqual(c[-3:-1], ["G20", "G0 X1"])

    def test_setup_mirror_swaps_arc_direction(self):
        res = tr(TOOL + "N3(S)A4.I1$\nN4(0)X0Y0Z0$\nN5(1)X1F15$\nN6(2)X1.5Y.5I1J.5D1$\n")
        c = code(res)
        self.assertIn("G1 X3 F15", c)
        self.assertIn("G2 X2.5 Y0.5 I0 J0.5", c)

    def test_rotate(self):
        res = tr("N1(R)X2.Y2.C45.$\nN2(0)X3.Y2.$\nN3(R)C45./$\nN4(0)X3.Y2.$\nN5(R)C0$\n"
                 "N6(0)X3.Y2.$\n")
        c = [ln for ln in code(res) if ln.startswith("G0")]
        self.assertEqual(c, ["G0 X2.70711 Y2.70711", "G0 X2 Y3", "G0 X3 Y2"])

    def test_rotate_remembers_centre(self):
        res = tr("N1(R)X1.Y0.C90.$\nN2(R)C180.$\nN3(0)X2.Y0.$\n")
        self.assertIn("G0 X0 Y0", code(res))

    def test_rotated_frame_and_bolt_circle(self):
        res = tr(TOOL + "N3(R)X3Y4C30$\nN4(0)X3Y4Z.5$\nN5(3)X2Y1Z-.1W.1C2D0F12$\n"
                 "N6(0)X3Y4$\nN7(5)R1H4G1Z-.2W.1F5$\n")   # the frame forgets XY
        f = args(res, "dp_frame")[0]
        self.assertEqual((round(f["cx"], 5), round(f["cy"], 5), f["rot"]),
                         (3.61603, 4.93301, 30))
        self.assertEqual(args(res, "dp_bolt_circle")[0]["a0"], 30)

    def test_arc_rotated_90_out_of_plane_error(self):
        res = tr(TOOL + "N3(R)X0Y0C30$\nN4(0)X1Y0Z0$\nN5(2)P1X1Y.5Z.5J.5K0D0F5$\n")
        self.assertIn("multiple of 90", res.errors[0].text)

    def test_incremental_from_unknown_position(self):
        res = tr("N1(0)X.5/$\nN2(1)Y.5/Z-.1/F5$\nN3(0)X1.Y1.$\nN4(0)X.5/$\n")
        c = code(res)
        self.assertEqual(c[:4], ["G91 G0 X0.5", "G90", "G91 G1 Y0.5 Z-0.1 F5", "G90"])
        self.assertIn("G0 X1.5", c)   # known again after an absolute move
        res = tr("N1(0)X1.Y.5/$\n")
        self.assertIn("one move cannot mix", res.errors[0].text)
        res = tr("N1(4)X0/Y0/R.5Z-.1W.1F5$\n")
        self.assertIn("position is unknown", res.errors[0].text)


# ---------------------------------------------------------------------------------------------
class EiaTests(unittest.TestCase):
    def test_eia_lines(self):
        res = tr("N0001(E)G71$\nN01(E)M06T10$\nN02(E)M03S2000E01$\nN03(E)G00X0Y0Z.25$\n"
                 "N04 G01 Z-.1 F50\nN05 G03 X10. Y10. I0 J10.\nN06 G04 L.5\n")
        self.assertTrue(res.ok, texts(res.errors))
        c = code(res)
        self.assertEqual(c[:4], ["G21", "T10 M6 G43 H10", "G54", "S2000 M3"])
        self.assertIn("G0 X0 Y0 Z0.25", c)
        self.assertIn("G3 X10 Y10 I0 J10", c)
        self.assertIn("G4 P0.5", c)

    def test_eia_canned_cycles(self):
        res = tr("N1(9)M6T1$\nN40 G83 X1.0682 Y1.8169 Z-0.9375 K0.25 R0.1 F4.\nN41 X2.\n"
                 "N42 G80\nN43 G0 X3.\nN44 G82 X3. Y1. Z-.2 R.1 O.5 L.5 F5.\n")
        a, b, c = args(res, "dp_hole")
        self.assertEqual((a["cyc"], a["peck"], a["r1"], a["z"]), (3, 0.25, 0.1, -0.9375))
        self.assertEqual((b["x"], b["y"]), (2, 1.8169))
        self.assertEqual((c["cyc"], c["dwell"], c["r2"]), (2, 0.5, 0.5))
        self.assertIn("G0 X3", code(res))

    def test_eia_motion_ends_position_cycle(self):
        res = tr(TOOL + "N3(0)X0Y0Z-1W.1F5G1$\nN4G0Z.05\nN5(0)X1.Y1.$\n")
        self.assertEqual(len(args(res, "dp_hole")), 1)
        self.assertTrue(has(res.warnings, "also ends the Position cycle"))

    def test_eia_default_motion_and_g92(self):
        res = tr("N2M3S2500Z.05\nN3 G92 X0 Y0\n")
        self.assertIn("G0 Z0.05", code(res))
        self.assertIn("G92 X0 Y0", code(res))
        self.assertTrue(has(res.warnings, "moved as G0 [guess]"))

    def test_eia_errors(self):
        self.assertIn("not supported", tr("N1(E)G73X1$\n").errors[0].text)
        self.assertIn("G91", tr("N1 G0 X0 Y0\nN2 G91 G2 X1 Y1 I1 J0 F5\n").errors[0].text)


# ---------------------------------------------------------------------------------------------
class SourceMapTests(unittest.TestCase):
    def test_every_output_line_has_an_entry(self):
        text = TOOL + "N3(0)X0Y0Z.5$\nN4(7)F50L50$\nN5(6)F4T1X1$\nN6(9)M30$\nN50(0)X1/$\n"
        res = tr(text)
        lines = res.gcode.splitlines()
        self.assertEqual(len(res.source_map), len(lines))
        for ln, ref in zip(lines, res.source_map):
            if ln.startswith("(DP "):
                self.assertIsNotNone(ref)
                seq = ln.split()[1]
                self.assertEqual("N" + ref.seq, seq)
        contexts = {r.context for r in res.source_map if r}
        self.assertIn("sub from N4", contexts)
        self.assertIn("rep 1", contexts)
        self.assertIn("rep 1 > sub from N4", contexts)

    def test_generated_lines_map_to_their_block(self):
        res = tr(TOOL + "N3(0)X1Y1Z.5$\n")
        lines = res.gcode.splitlines()
        i = lines.index("o9001 if [#5422 LT 0.5]")
        j = lines.index("o9001 endif")
        for k in range(i, j + 1):
            self.assertEqual((res.source_map[k].line, res.source_map[k].seq), (3, "3"))

    def test_message_lines_map_to_the_source(self):
        res = tr("N1(0)X1$\nN2(Z)$\n")
        i = [k for k, ln in enumerate(res.gcode.splitlines()) if ln.startswith("(error")][0]
        self.assertEqual(res.source_map[i].line, 2)


# ---------------------------------------------------------------------------------------------
class TableTests(unittest.TestCase):
    def test_every_guessed_entry_is_commented(self):
        """Every guessed table entry carries a [guess] comment next to it (events.py)."""
        path = str(folders.REPO / "translator/dp_to_gcode/events.py")
        src = read(path)
        lines = src.splitlines()
        missing = []
        for node in ast.walk(ast.parse(src)):
            if (isinstance(node, ast.Call) and getattr(node.func, "id", "") in ("_w", "EventDef")
                    and any(isinstance(a, ast.Constant) and a.value == "guess"
                            for a in node.args)):
                seg = "\n".join(lines[node.lineno - 1:node.lineno])
                if node.func.id == "_w":
                    seg = "\n".join(lines[node.lineno - 1:node.end_lineno])
                if "[guess]" not in seg:
                    missing.append(node.lineno)
        self.assertEqual(missing, [])

    def test_table_is_consistent(self):
        ids = [e.id for e in E.EVENTS]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(set(ids), set("0123456789TESRCPMGX"))
        for ev in E.EVENTS:
            letters = [w.letter for w in ev.words]
            self.assertEqual(len(letters), len(set(letters)), ev.id)
            for w in ev.words:
                self.assertIn(w.src, E.SOURCES, (ev.id, w.letter))
        self.assertIsNone(E.CYCLES[6][1])      # never sent to dp_hole
        self.assertEqual(E.CYCLES[7][1], 7)


# ---------------------------------------------------------------------------------------------
class ProgramFileTests(unittest.TestCase):
    def test_all_test_programs_translate(self):
        progs = str(folders.DEFAULT_PROGRAMS)
        names = sorted(n for n in os.listdir(progs) if n.endswith(".dp"))
        self.assertGreaterEqual(len(names), 20)
        for name in names:
            text = read(os.path.join(str(folders.DEFAULT_PROGRAMS), name))
            extra = {}
            argf = os.path.join(str(folders.DEFAULT_PROGRAMS), name[:-3] + ".args")
            if os.path.exists(argf):
                for m in re.finditer(r"--offset E(\d+)=([\d.,-]+)", read(argf)):
                    extra[int(m.group(1))] = tuple(float(v) for v in m.group(2).split(","))
            res = tr(text, units="mm" if "metric" in name else "inch", extra_offsets=extra)
            self.assertEqual(texts(res.errors), [], name)


# ---------------------------------------------------------------------------------------------
class ControlQuirkTests(unittest.TestCase):
    """Original programs written in the styles real controls were seen to accept or fault on."""

    def prog(self, *parts):
        return tr(read(os.path.join({"programs": str(folders.DEFAULT_PROGRAMS), "faults": str(folders.REPO / "tests/translator/faults")}[parts[0]], *parts[1:])))

    def test_spaced_incremental_repeat(self):
        # spaces between words, zero-padded N, an absolute start outside the repeat, then an
        # incremental (X0.0/ Y0.0/) drill cycle stepped by X.4/ with Repeat T5
        res = self.prog("programs", "spaced_repeat.dp")
        self.assertTrue(res.ok, texts(res.errors))
        xs = [round(h["x"], 4) for h in args(res, "dp_hole")]
        self.assertEqual(xs, [round(2.5 + 0.4 * k, 4) for k in range(6)])

    def test_drill_cycle_stays_on_for_bare_positions(self):
        # (0) X Y Z ... G1 W starts the cycle; the following (0) X Y lines drill until (0) G0
        res = self.prog("programs", "drill_row.dp")
        self.assertEqual(texts(res.errors), [])
        self.assertEqual(len(calls(res, "dp_hole")), 6)

    def test_mixed_text_events_and_eia_lines(self):
        # (T) events, then EIA lines with absolute arc centres and G41/G40
        res = self.prog("programs", "mixed_eia.dp")
        self.assertEqual(texts(res.errors), [])
        self.assertIn("G2 X-2 Y-1 I0 J0.5", res.gcode)        # centre (-1.5,-1)
        self.assertIn("G41 D2 G1 Y-1.5 F3.5", res.gcode)
        self.assertIn("G40 G1 Y-1.6", res.gcode)

    def test_eia_program_with_two_g_codes_in_a_block(self):
        # G70G90, E01T5M06(comment), G83 R K Z, modal hole lines, helical full circles with
        # absolute centres
        res = self.prog("programs", "eia_multi_g.dp")
        self.assertEqual(texts(res.errors), [])
        self.assertIn("G54", res.gcode)
        self.assertIn("(2 INCH FACE MILL)", res.gcode)
        self.assertIn("G3 X4 Y1.25 Z-0.05 I0.1 J0", res.gcode)
        self.assertEqual(len(calls(res, "dp_hole")), 5)            # N200 + N210..N240
        multi = [m for m in texts(res.warnings) if "more than one G code" in m]
        self.assertTrue(multi and "ran" in multi[0])

    def test_cam_post_style_arcs_with_d_last_and_compensation(self):
        # no name line, N by 5, C1/C0 compensation, arcs with D0 (CW) at the end of the block
        res = self.prog("programs", "cam_post.dp")
        self.assertEqual(texts(res.errors), [])
        self.assertIn("G41 D1 G1 Y-1 F36", res.gcode)
        self.assertIn("G2 X0 Y0 I0.25 J0", res.gcode)
        self.assertIn("G40 G1 X-0.5", res.gcode)

    def test_incremental_arc_centres_fault_like_the_control(self):
        # a CAM post writing incremental I/J: the control stops at the first arc with
        # FAULT 021 START RADIUS <> END RADIUS; so does the translator
        res = self.prog("faults", "incremental_centres.dp")
        self.assertTrue(res.errors)
        first = res.errors[0]
        self.assertIn("(N13)", str(first))
        self.assertIn("021", first.text)
        self.assertIn("absolute", first.text)
        self.assertTrue(any("G64 ignored" in m for m in texts(res.warnings)))

    def test_g64_is_ignored_with_a_warning(self):
        res = tr("(P)\nN1G20G90G64G40\nN2T1M6\nN3G0X1.Y1.\nE\n")
        self.assertEqual(texts(res.errors), [])
        self.assertNotIn("G64", "\n".join(code(res)))

    def test_d_first_arc_translates(self):
        # D0 before X Y: a real control gave FORMAT ERROR 133 near such a line (cause never
        # settled); the translator accepts any word order
        res = self.prog("faults", "d_first_arc.dp")
        self.assertEqual(texts(res.errors), [])
        self.assertIn("G2 X-0.25 Y0 Z-0.105 I0 J0.25", res.gcode)

# ---------------------------------------------------------------------------------------------
class CliTests(unittest.TestCase):
    def run_cli(self, *argv, text=None):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "PART.DP")
            if text is not None:
                with open(path, "w", encoding="ascii", newline="\n") as f:
                    f.write(text)
            argv = [a.replace("{prog}", path).replace("{dir}", d) for a in argv]
            p = subprocess.run([sys.executable, str(folders.REPO / "translator/dp2ngc.py")] + argv,
                               capture_output=True, text=True)
            out_file = os.path.join(d, "out.ngc")
            written = read(out_file) if os.path.exists(out_file) else None
            return p.returncode, p.stdout, p.stderr, written

    def test_ok(self):
        rc, out, err, _ = self.run_cli("{prog}", text=TOOL + "N3(0)X1Y1$\n")
        self.assertEqual(rc, 0, err)
        self.assertTrue(out.startswith("(ConvoMill program PART.DP, translated"))
        self.assertIn("FILTER_PROGRESS=100", err)

    def test_translation_error_exit_1(self):
        rc, out, err, _ = self.run_cli("--no-progress", "{prog}", text="N1(0)X1$\nN2(Z)$\n")
        self.assertEqual(rc, 1)
        self.assertEqual(out, "")
        self.assertEqual(len(err.strip().splitlines()), 1)
        self.assertIn("PART.DP: line 2 (N2): unknown event (Z)", err)

    def test_force_writes_output(self):
        rc, out, err, _ = self.run_cli("--force", "--no-progress", "{prog}",
                                       text="N1(0)X1$\nN2(Z)$\n")
        self.assertEqual(rc, 1)
        self.assertIn("(error: line 2", out)

    def test_missing_file_and_bad_option(self):
        rc, _, err, _ = self.run_cli("{dir}/nope.dp")
        self.assertEqual(rc, 2)
        self.assertIn("cannot read", err)
        rc, _, err, _ = self.run_cli("--units", "feet", "{prog}", text="N1(0)X1$\n")
        self.assertEqual(rc, 2)

    def test_options(self):
        rc, _, err, written = self.run_cli("--no-progress", "--units", "mm", "--block-delete",
                                           "-o", "{dir}/out.ngc", "{prog}",
                                           text="N1(0)X1$\n/N2(0)X2$\n")
        self.assertEqual(rc, 0, err)
        self.assertIn("G21", written)
        self.assertNotIn("G0 X2", written)
        rc, out, _, _ = self.run_cli("--no-progress", "--offset", "E14=1,2,3", "{prog}",
                                     text="N1(9)E14$\n")
        self.assertEqual(rc, 0)
        self.assertIn("G10 L2 P9 X1 Y2 Z3", out)

    def test_version(self):
        rc, out, _, _ = self.run_cli("--version")
        self.assertEqual(rc, 0)
        self.assertIn("0.1.0", out)

    def test_plane_reset_without_axes_and_eia_helical_turns(self):
        res_pl = tr(TOOL + "N3(0)X1.Y0.Z0.1$\nN4(1)P2X1.Z0.1F10.$\nN5(2)P2X2.Y0.Z0.1I1.5K0.1D1$\nN6(1)P0$\n")
        self.assertEqual(texts(res_pl.errors), [])
        self.assertIn("G18", res_pl.gcode)
        self.assertEqual(res_pl.gcode.splitlines()[-2].strip(), "G17")

        res_p = tr(TOOL + "N3(0)X1.5Y0.Z0.1$\nN4(E)G3X1.5Y0.Z-0.5I0.J0.P2F15.$\n")
        self.assertEqual(texts(res_p.errors), [])
        self.assertEqual(texts(res_p.warnings), [])
        self.assertIn("P2", res_p.gcode)

        res_bad = tr(TOOL + "N3(0)X1.5Y0.Z0.1$\nN4(E)G3X1.5Y0.Z-0.5I0.J0.P0F15.$\n")
        self.assertTrue(res_bad.errors)

        # Plane change while CRC active raises TranslationError
        res_crc_plane = tr(TOOL + "N3(0)X0.Y0.Z0.1$\nN4(1)C1X1.F10.$\nN5(1)P2X2.$\n")
        self.assertTrue(res_crc_plane.errors)

        # Turning off CRC (C0) on same block as P2 emits G40 move BEFORE G18
        res_crc_off_plane = tr(TOOL + "N3(0)X0.Y0.Z0.1$\nN4(1)C1X1.F10.$\nN5(1)P2C0X2.$\n")
        self.assertEqual(texts(res_crc_off_plane.errors), [])
        lines_out = [ln.strip() for ln in res_crc_off_plane.gcode.splitlines()]
        idx_g40 = next(i for i, ln in enumerate(lines_out) if ln.startswith("G40 "))
        idx_g18 = lines_out.index("G18")
        self.assertLess(idx_g40, idx_g18)

        # EIA G81 followed by G3 P0 (without G80) still catches invalid P0
        res_cyc_p0 = tr(TOOL + "N3(E)G0X0.5Y0.Z0.1$\nN4(E)G81Z-0.3R0.1F5.$\nN5(E)G3X0.5Y0.Z-0.5I0.J0.P0F10.$\n")
        self.assertTrue(res_cyc_p0.errors)

        # Wave 7 regressions: G80 G0 Z1.0 combined cancel + rapid
        res_g80 = tr(TOOL + "N3(E)G0X0.5Y0.Z0.5$\nN4(E)G81Z-0.3R0.1F5.$\nN5(E)G80G0Z1.0$\n")
        self.assertEqual(texts(res_g80.errors), [])
        self.assertIn("G0 Z1", res_g80.gcode)

        # Pre-staged T0305 followed by M6 retains offset H5; T100 M6 emits G49
        res_t0305 = tr("N1(E)T0305$\nN2(E)M6$\nN3(E)T100M6$\n")
        self.assertEqual(texts(res_t0305.errors), [])
        self.assertIn("T3 M6 G43 H5", res_t0305.gcode)
        self.assertIn("T1 M6 G49", res_t0305.gcode)

        # Rotate C90 + linear P1 maps YZ normal (1,0,0) -> (0,1,0) -> G18
        res_rot_pl = tr(TOOL + "N3(R)C90.$\nN4(1)P1X1.Y0.Z0.F10.$\n")
        self.assertEqual(texts(res_rot_pl.errors), [])
        self.assertIn("G18", res_rot_pl.gcode)

        # unknown-Z 3-axis rapid after M6: LinuxCNC picks Z first or last at run time
        res_safe = tr(TOOL + "N3(0)X1.Y2.Z0.5$\n")
        self.assertEqual(code(res_safe)[2:9], [
            "o9001 if [#5422 LT 0.5]", "G0 Z0.5", "G0 X1 Y2",
            "o9001 else", "G0 X1 Y2", "G0 Z0.5", "o9001 endif"])

        # (E)T0305 followed by conversational (9)M6 retains offset H5
        res_m6_off = tr("N1(E)T0305$\nN2(9)M6$\n")
        self.assertEqual(texts(res_m6_off.errors), [])
        self.assertIn("T3 M6 G43 H5", code(res_m6_off))

        # (E)G18 + (E)G41 (modal or same-block) raises TranslationError
        self.assertTrue(tr(TOOL + "N3(E)G18$\nN4(E)G41D1X1.F10.$\n").errors)
        self.assertTrue(tr(TOOL + "N3(E)G18G41D1X1.F10.$\n").errors)

        # (R)C90 + (E)G18 maps XZ normal (0,1,0) -> (-1,0,0) -> G19
        res_eia_rot = tr(TOOL + "N3(R)C90.$\nN4(E)G18$\n")
        self.assertEqual(texts(res_eia_rot.errors), [])
        self.assertIn("G19", code(res_eia_rot))

        # Repeated H0/G49 does not re-emit G49; negative H raises TranslationError
        res_h0 = tr("N1(E)T100M6$\nN2(9)H0$\n")
        self.assertEqual(code(res_h0).count("G49"), 0)
        self.assertTrue(tr("N1(E)H-1$\n").errors)

        # Wave 9 regressions:
        # 1. Single-axis mirror flips G41 <-> G42; 2-axis mirror does not
        res_mir_crc = tr(TOOL + "N3(S)I1$\nN4(0)X0Y0Z0$\nN5(1)X1C1F10$\nN6(1)X2C0$\n")
        self.assertIn("G42 D3 G1 X-1 F10", code(res_mir_crc))
        res_mir2_crc = tr(TOOL + "N3(S)I1J1$\nN4(0)X0Y0Z0$\nN5(1)X1C1F10$\nN6(1)X2C0$\n")
        self.assertIn("G41 D3 G1 X-1 F10", code(res_mir2_crc))

        # 2. T0100 M6 sets d_offset=0 -> emits G41 D0 (not D1)
        res_d0 = tr("N1(9)M6T0100$\nN2(0)X0Y0Z0$\nN3(1)X1C1F10$\nN4(1)X2C0$\n")
        self.assertIn("G41 D0 G1 X1 F10", code(res_d0))

        # 3. rel_move zero-length CRC keeps F15 for subsequent G91 G1 move
        res_rel_crc = tr(TOOL + "N2(1)X0/C1F15.$\nN3(1)X1./$\nN4(1)X1./C0$\n")
        c_rel = code(res_rel_crc)
        self.assertIn("G41 D3", c_rel)
        self.assertTrue(any("G1 X1" in ln and "F15" in ln for ln in c_rel), c_rel)

        # 4. Z-only linear CRC emits Z plunge before G41 D3
        res_zcrc = tr(TOOL + "N3(0)X0Y0Z0.5$\nN4(1)C1Z-0.2F10$\nN5(1)X1.5$\nN6(1)X2.5C0$\n")
        c_z = code(res_zcrc)
        self.assertLess(c_z.index("G1 Z-0.2 F10"), c_z.index("G41 D3"))

        # 5. Modal cycle cleanup across (0), (5), and (E)
        res_eia_clr = tr(TOOL + "N3(0)X1Y1Z0.5$\nN4(E)G81Z-0.3R0.1F8.$\nN5(0)G0$\nN6(E)X2Y2$\n")
        self.assertEqual(len([ln for ln in code(res_eia_clr) if "o<dp_hole> call" in ln]), 1)
        self.assertIn("G0 X2 Y2", code(res_eia_clr))
        res_pos_sw = tr(TOOL + "N3(0)X1Y1Z-0.3W0.1G2L0.5F8$\nN4(0)X2Y1G5$\nN5(0)G0$\n")
        pos_calls = [ln for ln in code(res_pos_sw) if "o<dp_hole> call" in ln]
        self.assertEqual(len(pos_calls), 2)
        self.assertIn("[2] [8] [0.5]", pos_calls[0])
        self.assertIn("[5] [8] [0]", pos_calls[1])
        res_bc_sw = tr(TOOL + "N3(0)X0Y0Z-0.3W0.1O0.5G2L0.5F8$\nN4(5)X2Y2R1H4G1$\n")
        bc_calls = [ln for ln in code(res_bc_sw) if "o<dp_bolt_circle> call" in ln]
        self.assertEqual(len(bc_calls), 1)
        self.assertIn("[1] [8] [0]", bc_calls[0])

        # 6. (E)G91 G92 sets coordinate directly without adding stale pos; validation checks
        res_g92 = tr(TOOL + "N3(0)X5Y5Z0.5$\nN4(E)G91G92X0.Y0.$\nN5(E)G90$\n")
        self.assertIn("G92 X0 Y0", code(res_g92))
        self.assertTrue(tr("N1(E)D1.5$\n").errors)
        self.assertTrue(tr("N1(E)D-1$\n").errors)
        self.assertTrue(tr("N1(E)E1.5$\n").errors)
        self.assertTrue(tr("N1(E)G4P-1$\n").errors)

        # Wave 10 regressions:
        # 1. Active CRC auto-cancels before E/H/G92/(S)/(R)
        for cmd in ("N5(9)E2$\n", "N5(9)H5$\n", "N5(0)G6X0Y0$\n", "N5(E)G92X0Y0$\n", "N5(S)I1$\n", "N5(R)C45.$\n"):
            res_c = tr(TOOL + "N3(0)X0Y0Z0$\nN4(1)X1C1F10$\n" + cmd)
            self.assertEqual(texts(res_c.errors), [], cmd)
            c_lns = code(res_c)
            self.assertIn("G40", c_lns, cmd)

        # 2. State.set_units scales Repeat inner transform vectors
        from dp_to_gcode.geometry import Xform
        from dp_to_gcode.state import State
        st_u = State(units="inch")
        st_u.inner.append(Xform.shift(1.0, 2.0, -0.5))
        st_u.set_units("mm")
        self.assertAlmostEqual(st_u.inner[0].tx, 25.4, places=4)
        self.assertAlmostEqual(st_u.inner[0].ty, 50.8, places=4)
        self.assertAlmostEqual(st_u.inner[0].tz, -12.7, places=4)

        # Wave 11 regressions:
        # 1. (9)T0502 changing H-offset on the same tool cancels active CRC before G43 H2
        res_th = tr("N1(9)M6T0505$\nN2(9)M3S2000$\nN3(0)X0Y0Z0.5$\nN4(1)X1.0C1F10$\nN5(9)T0502$\n")
        self.assertEqual(texts(res_th.errors), [])
        th_lns = code(res_th)
        self.assertIn("G40", th_lns)
        self.assertLess(th_lns.index("G40"), th_lns.index("G43 H2"))

        # 2. EIA G1 G41/G42 on zero-XY Z plunge splits Z move before standalone G41/G42
        res_ez = tr(TOOL + "N3(0)X0Y0Z0.5$\nN4(E)G1 G41 D3 Z-0.25 F10.$\nN5(E)X1.5$\nN6(E)G40 X2.5$\n")
        self.assertEqual(texts(res_ez.errors), [])
        ez_lns = code(res_ez)
        self.assertLess(ez_lns.index("G1 Z-0.25 F10"), ez_lns.index("G41 D3"))

        # Wave 13 regressions:
        # 1. EIA G98 (initial Z retract) & G99 (R-plane retract) + G80 modal G0/G1 + deferred M5/M9
        res_w13 = tr(
            TOOL
            + "N3(E)G0X0Y0Z1.0$\n"
            + "N4(E)G81X1.0Y1.0Z-0.4R0.1F8.$\n"
            + "N5(E)G99X2.0$\n"
            + "N6(E)G98X3.0$\n"
            + "N7(E)G80Z0.8M5M9$\n"
        )
        self.assertEqual(texts(res_w13.errors), [])
        self.assertFalse(has(res_w13.warnings, "moved as G0 [guess]"))
        holes_w13 = args(res_w13, "dp_hole")
        self.assertEqual(len(holes_w13), 3)
        self.assertAlmostEqual(holes_w13[0]["r2"], 1.0, places=4)
        self.assertAlmostEqual(holes_w13[1]["r2"], 0.1, places=4)
        self.assertAlmostEqual(holes_w13[2]["r2"], 1.0, places=4)
        c_w13 = code(res_w13)
        self.assertLess(c_w13.index("G0 Z0.8"), c_w13.index("M5"))
        self.assertLess(c_w13.index("G0 Z0.8"), c_w13.index("M9"))

        # 2. Modal G1 before G81 is preserved across G80 X2
        res_g1_mod = tr(TOOL + "N3(E)G1Z0.5F12.$\nN4(E)G81X1Y0Z-0.3R0.1$\nN5(E)G80X2.0$\n")
        self.assertEqual(texts(res_g1_mod.errors), [])
        self.assertFalse(has(res_g1_mod.warnings, "moved as"))
        self.assertIn("G1 X2 F12", code(res_g1_mod))

        # Wave 14 regressions:
        # 1. Direct EIA cycle switch (G81 -> G83 without G80) preserves Z/R; G99 clears stale O; G4 defers M5/M9
        res_sw = tr(
            TOOL
            + "N3(E)G0X0Y0Z0.8$\n"
            + "N4(E)G81X1.0Y1.0Z-0.5R0.1O0.4F8.$\n"
            + "N5(E)G99G83X2.0Y1.0K0.15$\n"
            + "N6(E)G85X3.0Y1.0$\n"
            + "N7(E)G80$\n"
            + "N8(E)G4P0.2M5M9$\n"
        )
        self.assertEqual(texts(res_sw.errors), [])
        h_sw = args(res_sw, "dp_hole")
        self.assertEqual(len(h_sw), 3)
        self.assertAlmostEqual(h_sw[0]["r2"], 0.4, places=4)
        self.assertEqual((h_sw[1]["cyc"], h_sw[1]["z"], h_sw[1]["r1"], h_sw[1]["r2"]), (3, -0.5, 0.1, 0.1))
        self.assertEqual((h_sw[2]["cyc"], h_sw[2]["z"], h_sw[2]["r1"], h_sw[2]["peck"]), (5, -0.5, 0.1, 0.0))
        c_sw = code(res_sw)
        self.assertLess(c_sw.index("G4 P0.2"), c_sw.index("M5"))
        self.assertLess(c_sw.index("G4 P0.2"), c_sw.index("M9"))

        # 2. Cycle-start setup without XYZ does not drill until coordinates arrive; G92/Z-forget clears eia_init_z
        res_noxyz = tr(TOOL + "N3(E)G0X1Y1Z0.8$\nN4(E)G81R0.1F8.$\nN5(E)Z-0.3$\nN6(E)G92Z0.0$\nN7(E)G81X2Y2Z-0.2R0.1$\n")
        self.assertEqual(texts(res_noxyz.errors), [])
        h_nz = args(res_noxyz, "dp_hole")
        self.assertEqual(len(h_nz), 2)
        self.assertAlmostEqual(h_nz[1]["r2"], 0.1, places=4)

        # 3. Plain EIA move clears active Position cycle st.cycle
        res_clr_pos = tr(TOOL + "N3(0)X1Y1Z-0.3W0.1F8G1$\nN4(E)X2Y2$\nN5(0)X3Y3$\n")
        self.assertEqual(texts(res_clr_pos.errors), [])
        self.assertEqual(len(args(res_clr_pos, "dp_hole")), 1)

    def test_wave15_clear_eia_cycle_ij_arc_and_cavity_rules(self):
        # 1. Conversational (1)/(3)/(5)/(C) clears modal EIA G81 so later (E)X3Y3 emits G1/G0 not dp_hole
        res_lin = translate(
            "(W15A)\nN10(E)G0X0Y0Z0.5$\nN20(E)G81X0Y0Z-0.3R0.1F8.$\n"
            "N30(1)X1Y0F12.$\nN40(E)X3Y3$\nN50(E)G80Z0.5$\nN60(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_lin.ok, res_lin.errors)
        self.assertEqual(len(args(res_lin, "dp_hole")), 1)
        self.assertIn("G0 X3 Y3", res_lin.gcode)

        # 2. Plain EIA full-circle I J arc without XYZ clears active Position cycle
        res_ij = translate(
            "(W15B)\nN10(9)M6T3$\nN20(0)G1X1Y0Z-0.3W0.1F10.$\n"
            "N30(E)G2I0J0F10.$\nN40(0)X2Y2$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_ij.ok, res_ij.errors)
        self.assertEqual(len(args(res_ij, "dp_hole")), 1)

        # 3. P/L ignored-word warning emitted when G1 cancels EIA G81
        res_pl = translate(
            "(W15C)\nN10(E)G0X0Y0Z0.5$\nN20(E)G81X0Y0Z-0.3R0.1F8.$\n"
            "N30(E)G1X1Y0F10.P2.$\nN40(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_pl.ok, res_pl.errors)
        self.assertTrue(any("without G4 or a drill cycle" in str(w) for w in res_pl.warnings))

        # 4. cavity() dp_cavity_rect tracks max(ztop, r2) when W < Z, and invalid hemi/toroid fail cleanly
        res_cav = translate(
            "(W15D)\nN10(9)M6T7$\nN20(C)G8T0X0Y0Z0.5W0.2K0.1I1.0J1.0L0.1F12.$\n"
            "N30(1)Z0.2/$ \nN40(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_cav.ok, res_cav.errors)
        # Retract was Z=0.5 (max(0.5, 0.2)), so Z0.2/ incremental ends at Z=0.7
        self.assertIn("Z0.7", res_cav.gcode)

        res_bad_hemi = translate(
            "(W15E)\nN10(9)M6T7$\nN20(C)G8T1X0Y0Z0.5W0.2R0.5K0.1F10.$\nN30(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertFalse(res_bad_hemi.ok)

        res_bad_tor = translate(
            "(W15F)\nN10(9)M6T7$\nN20(C)G8T2X0Y0Z0.0W0.5R0.2D0.3K0.1F10.$\nN30(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertFalse(res_bad_tor.ok)

    def test_wave16_regressions(self):
        import math

        # 1. Finish feed V supported on (3) frame and (4) circle without ignored-word warning
        res_v = translate(
            "(W16A)\nN10(9)M6T7$\nN20(0)X0Y0Z0.5$\n"
            "N30(3)X2Y2R0.25G7C2D0Z-0.2W0.1O0.5K0.2L0.02V7.5F15.$\n"
            "N40(0)X4Y0Z0.5$\n"
            "N50(4)X4Y0R0.8G7C2D0Z-0.2W0.1O0.5K0.2L0.02V6.5F15.$\n"
            "N60(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_v.ok, res_v.errors)
        self.assertFalse(any("ignored word(s): V" in str(w) for w in res_v.warnings))
        self.assertIn("[7.5]", res_v.gcode)
        self.assertIn("[6.5]", res_v.gcode)

        # 2. (0) position clears modal EIA drill cycle unconditionally
        res_clr = translate(
            "(W16B)\nN10(E)G0X0Y0Z0.5$\nN20(E)G81X0Y0Z-0.3R0.1F8.$\n"
            "N30(0)X1Y1$\nN40(E)X2Y2$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_clr.ok, res_clr.errors)
        after_n40 = res_clr.gcode.split("(DP N40 ", 1)[1]
        self.assertNotIn("dp_hole", after_n40)
        self.assertIn("G0 X2 Y2", after_n40)

        # 3. (E)G4 P2.0$ dwell does not overwrite modal G82 dwell
        res_g4 = translate(
            "(W16C)\nN10(E)G0X0Y0Z0.5$\nN20(E)G82X0Y0Z-0.3R0.1P0.5F8.$\n"
            "N30(E)G4P2.0$\nN40(E)X1Y1$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_g4.ok, res_g4.errors)
        after_dwell = res_g4.gcode.split("(DP N40 ", 1)[1]
        self.assertIn("o<dp_hole> call [1] [1] [-0.3] [0.1] [0.5] [2] [8] [0.5]", after_dwell)

        # 4. Omitted a_start in _angle_arc normalizes negative atan2 angles with positive B
        res_ang = translate(
            "(W16D)\nN10(0)X1Y-1Z0.1$\nN20(1)Z-0.1F10.$\n"
            "N30(2)I0J0B90.D0$\nN40(0)Z0.5$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_ang.ok, res_ang.errors)
        end_m = [ln for ln in res_ang.gcode.splitlines() if ln.startswith("G2 ")]
        self.assertEqual(len(end_m), 1)
        self.assertIn("X0 Y1.41421", end_m[0])

        # 5. Linear cavity() degenerate w/h/depth and frame/circle negative feed fail cleanly
        for bad_src in (
            "(W16E)\nN10(9)M6T7$\nN20(C)G8T0X0Y0Z0.0W0.5I0.0J1.0L-0.2K0.1F10.$\nN30(9)M30$\nEND\n",
            "(W16F)\nN10(9)M6T7$\nN20(C)G8T0X0Y0Z0.0W0.5I1.0J0.0L-0.2K0.1F10.$\nN30(9)M30$\nEND\n",
            "(W16G)\nN10(9)M6T7$\nN20(C)G8T0X0Y0Z0.0W0.5I1.0J1.0L0.2K0.1F10.$\nN30(9)M30$\nEND\n",
            "(W16H)\nN10(9)M6T7$\nN20(3)X1Y1Z-0.2W0.1O0.5F10.P-2.$\nN30(9)M30$\nEND\n",
            "(W16I)\nN10(9)M6T7$\nN20(4)X1Y1R0.5Z-0.2W0.1O0.5F10.V-1.$\nN30(9)M30$\nEND\n",
        ):
            r_bad = translate(bad_src, Options(units="inch"))
            self.assertFalse(r_bad.ok, f"Expected failure for {bad_src}")

    def test_wave17_regressions(self):
        # 1. G91 incremental EIA canned cycle: R relative to Z, Z relative to R
        res_g91 = translate(
            "(W17A)\nN10(9)M6T3$\nN20(E)G90G0X0Y0Z1.0$\n"
            "N30(E)G91G81X1.Y0.Z-0.6R-0.9F10.$\nN40(E)G80$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_g91.ok, res_g91.errors)
        self.assertIn("o<dp_hole> call [1] [0] [-0.5] [0.1] [1] [1] [10]", res_g91.gcode)

        # 2. G99 O... -> G98 restores initial-Z retract plane
        res_g98 = translate(
            "(W17B)\nN10(9)M6T3$\nN20(E)G90G0X0Y0Z1.0$\n"
            "N30(E)G99G81X1Y0Z-0.3R0.1O0.4F8.$\nN40(E)G98X2Y0$\nN50(E)G80$\nN60(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_g98.ok, res_g98.errors)
        n40_tail = res_g98.gcode.split("(DP N40 ", 1)[1]
        self.assertIn("o<dp_hole> call [2] [0] [-0.3] [0.1] [1] [1] [8]", n40_tail)

        # 3. E10 extra_offsets scale when st.units switches before use
        res_e10 = translate(
            "(W17C)\nN10(S)P1$\nN20(9)E10$\nN30(9)M30$\nEND\n",
            Options(units="inch", extra_offsets={10: (1.0, 2.0, 0.0)}),
        )
        self.assertTrue(res_e10.ok, res_e10.errors)
        self.assertIn("G10 L2 P9 X25.4 Y50.8 Z0", res_e10.gcode)

        # 4. rel_error reports Z for incremental W0.2/ when Z unknown
        res_wrel = translate(
            "(W17D)\nN10(0)G1X1Y1Z-0.3W0.2/F10.$\nN20(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertFalse(res_wrel.ok)
        self.assertIn("current Z position", str(res_wrel.errors[0]))

        # 5. _angle_arc omitted A with B450 from 270 deg runs single 180 deg turn (no spurious P2)
        res_b450 = translate(
            "(W17E)\nN10(0)X0Y-1Z0.1$\nN20(1)Z-0.1F10.$\nN30(2)I0J0B450.D1$\nN40(0)Z0.5$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_b450.ok, res_b450.errors)
        self.assertNotIn(" P2", res_b450.gcode)

        # 6. Repeat leaving cutter compensation active emits warning
        res_rcrc = translate(
            "(W17F)\nN10(9)M6T5$\nN20(0)X0Y0Z0.5$\nN30(1)Z-0.1F10.$\n"
            "N40(1)C1X1Y0F10.$\nN50(1)X1Y1$\nN60(6)F40T1X0.5$\nN70(1)C0X0Y0$\nN80(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_rcrc.ok, res_rcrc.errors)
        self.assertTrue(any("cutter compensation active" in str(w) for w in res_rcrc.warnings))

    def test_wave18_regressions(self):
        from pathlib import Path
        from dp_to_gcode.parser import Diagnostics, parse as parse_dp, tokenize_words

        # 1. Parameterless event block (G)$ or (T)$ is NOT mistaken for program name header
        ev_blk = parse_dp("(G)$\nN10(9)M30$\nEND\n")
        self.assertIsNone(ev_blk.name)
        self.assertEqual(ev_blk.blocks[0].event, "G")

        # 2. Unclosed '(' comment does not drop its last character
        _w, _end, cmts, _tr = tokenize_words("X1 (UNCLOSED", 1, Diagnostics(), eia=True)
        self.assertEqual(cmts, ["UNCLOSED"])

        # 3. EIA G90 canned cycle Z trailing slash is incremental from R plane
        res_zslash = translate(
            "(W18A)\nN10(9)M6T3$\nN20(E)G90G0X0Y0Z1.0$\n"
            "N30(E)G90G81X1.0Y0.0R0.1Z-0.5/F10.$\nN40(E)G80$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_zslash.ok, res_zslash.errors)
        self.assertIn("o<dp_hole> call [1] [0] [-0.4] [0.1] [1] [1] [10]", res_zslash.gcode)

        # 4. New Wave 18 programs translate without errors
        prog_dir = folders.ALL_PROGRAMS
        for stem, u, offs in (
            ("g91_cycle_retract_plate", "inch", None),
            ("mirrored_rot90_e12_manifold", "inch", {12: (2.0, -1.0, 0.0)}),
            ("metric_probe_m4_cav_sub", "mm", {13: (-40.0, 20.0, 0.0)}),
        ):
            src = (prog_dir / f"{stem}.dp").read_text(encoding="utf-8")
            res = translate(src, Options(units=u, extra_offsets=offs))
            self.assertTrue(res.ok, f"{stem}: {res.errors}")

    def test_wave19_regressions(self):
        from pathlib import Path

        # 1. Multiple M codes on (9) M Function emit both M codes with zero warnings
        res_m2 = translate(
            "(W19M)\nN10(9)M6T3$\nN20(9)M3S2000M8$\nN30(9)H0M5M9$\nN40(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_m2.ok, res_m2.errors)
        self.assertFalse(any("given more than once" in str(w) for w in res_m2.warnings))
        self.assertIn("S2000 M3", res_m2.gcode)
        self.assertIn("\nM8\n", res_m2.gcode)
        self.assertIn("\nM5\n", res_m2.gcode)
        self.assertIn("\nM9\n", res_m2.gcode)

        # 2. T0205 after T0202 M6 updates both H offset and D cutter offset
        res_td = translate(
            "(W19TD)\nN10(9)T0202 M6$\nN20(9)T0205$\nN30(0)X0Y0Z0.5$\nN40(1)Z-0.1F10.$\n"
            "N50(1)C1X1Y0$\nN60(1)C0X2Y0$\nN70(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_td.ok, res_td.errors)
        self.assertIn("G43 H5", res_td.gcode)
        self.assertIn("G41 D5", res_td.gcode)

        # 3. G90 EIA canned cycle R/ and O/ incremental slashes & unknown-axis IJK/ error
        res_ro = translate(
            "(W19RO)\nN10(9)M6T3$\nN20(E)G90G0X0Y0Z1.0$\n"
            "N30(E)G99G81X1.Y0.R-0.8/O-0.4/Z-0.5/F10.$\nN40(E)G80$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_ro.ok, res_ro.errors)
        self.assertIn("o<dp_hole> call [1] [0] [-0.3] [0.2] [0.6] [1] [10]", res_ro.gcode)

        res_bad_ijk = translate(
            "(W19IJK)\nN10(E)G2X1.Y0.I0.5/J0.F10.$\nN20(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertFalse(res_bad_ijk.ok)
        self.assertIn("current X position is unknown", str(res_bad_ijk.errors[0]))

        # 4. probe() validates r2 >= z at translation time & scales Z travel with Z scale
        res_bad_probe = translate(
            "(W19PRB)\nN10(P)G1X0.Y0.Z0.5W0.1L0.4F5.$\nN20(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertFalse(res_bad_probe.ok)
        self.assertIn("clearance W", str(res_bad_probe.errors[0]))

        # 5. Three new Wave 19 programs translate cleanly
        prog_dir = folders.ALL_PROGRAMS
        for stem, u, offs in (
            ("nested_sub_repeat_die_plate", "inch", None),
            ("eia_helical_crc_multiplane", "inch", None),
            ("metric_e14_probe_crc_cavity", "mm", {14: (60.0, -25.0, 0.0)}),
        ):
            src = (prog_dir / f"{stem}.dp").read_text(encoding="utf-8")
            res = translate(src, Options(units=u, extra_offsets=offs))
            self.assertTrue(res.ok, f"{stem}: {res.errors}")

    def test_wave20_regressions(self):
        from pathlib import Path

        # 1. cutting_dir() preserves explicit D0/D1 under M4 while flipping default guess for (C) Cavity Mill
        res_m4 = translate(
            "(W20M4)\nN10(9)M6T5$\nN20(9)M4S2200$\n"
            "N30(4)X0.Y0.R1.0G7C2D0Z-0.2W0.1F10.$\n"
            "N40(C)G8T0X2.Y2.Z0.I1.0J1.0L-0.2K0.1W0.5F10.$\n"
            "N50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(res_m4.ok, res_m4.errors)
        n30_part = res_m4.gcode.split("(DP N30 ", 1)[1].split("(DP N40 ", 1)[0]
        n40_part = res_m4.gcode.split("(DP N40 ", 1)[1]
        # Explicit D0 on G7C2D0 keeps dir=1 (CW); omitted D on Cavity (C) flips guess to dir=1 under M4
        self.assertIn("[1]", n30_part)
        self.assertIn("o<dp_cavity_rect> call", n40_part)
        self.assertIn("[1]", n40_part.split("o<dp_cavity_rect> call", 1)[1].splitlines()[0])

        # 2. Non-integer earlier M word reports exact offending word
        res_bad_m = translate("(W20BM)\nN10(9)M8.5M3$\nN20(9)M30$\nEND\n", Options(units="inch"))
        self.assertFalse(res_bad_m.ok)
        self.assertIn("M8.5", str(res_bad_m.errors[0]))

        # 3. Three new Wave 20 programs translate cleanly
        prog_dir = folders.ALL_PROGRAMS
        for stem, u, offs in (
            ("eia_ijk_slash_g90_cycle_plate", "inch", None),
            ("e11_e13_g92_rot_polar_sub", "inch", {11: (3.0, 1.5, 0.0), 13: (-2.5, -1.0, 0.0)}),
            ("metric_e10_cavity_crc_probe_del", "mm", {10: (40.0, -30.0, 0.0)}),
        ):
            src = (prog_dir / f"{stem}.dp").read_text(encoding="utf-8")
            res = translate(src, Options(units=u, extra_offsets=offs))
            self.assertTrue(res.ok, f"{stem}: {res.errors}")

    def test_wave21_regressions(self):
        from pathlib import Path

        # 1. Negative F rejected in conversational position/linear/bolt_circle & header
        for bad_f in (
            "(W21F0)\nN10(0)X1.Y1.F-10.$\nN20(9)M30$\nEND\n",
            "(W21F1)\nN10(1)F-5.$\nN20(9)M30$\nEND\n",
            "(W21F5)\nN10(9)M6T3$\nN20(0)X0Y0Z0.5$\nN30(0)G1X0Y0Z-0.2W0.1F10.$\nN40(5)X1Y1R0.5H4.4F-8.$\nN50(9)M30$\nEND\n",
        ):
            r = translate(bad_f, Options(units="inch"))
            self.assertFalse(r.ok, bad_f)
            self.assertIn("feed", str(r.errors[0]).lower())

        # 2. Hole cycle z >= r1, negative dwell/peck/pclr; frame cr/peck/fin; circle peck/fin; probe D0 & need_tool
        for bad_pre in (
            "(W21C1)\nN10(9)M6T3$\nN20(0)G3X1Y1Z0.2W0.1K0.1F10.$\nN30(9)M30$\nEND\n",
            "(W21C2)\nN10(9)M6T3$\nN20(0)G3X1Y1Z-0.2W0.1K-0.1F10.$\nN30(9)M30$\nEND\n",
            "(W21C3)\nN10(9)M6T3$\nN20(0)G3X1Y1Z-0.2W0.1Q-0.05F10.$\nN30(9)M30$\nEND\n",
            "(W21C4)\nN10(9)M6T3$\nN20(0)G2X1Y1Z-0.2W0.1L-0.5F10.$\nN30(9)M30$\nEND\n",
            "(W21FR1)\nN10(9)M6T3$\nN20(3)X2Y2R5.0Z-0.1W0.1F10.$\nN30(9)M30$\nEND\n",
            "(W21FR2)\nN10(9)M6T3$\nN20(3)X2Y2R0.2Z-0.1W0.1K-0.1L-0.01F10.$\nN30(9)M30$\nEND\n",
            "(W21CR1)\nN10(9)M6T3$\nN20(4)X1Y1R1.0Z-0.1W0.1K-0.1F10.$\nN30(9)M30$\nEND\n",
            "(W21PR1)\nN10(9)M6T16$\nN20(P)G2X0Y0Z-0.2L0.5D0F5.$\nN30(9)M30$\nEND\n",
        ):
            r = translate(bad_pre, Options(units="inch"))
            self.assertFalse(r.ok, bad_pre)

        r_pr_nt = translate(
            "(W21PR2)\nN10(P)G2X0Y0Z-0.2L0.5D1.0F5.$\nN20(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_pr_nt.ok, r_pr_nt.errors)
        self.assertTrue(any("Probe before any tool" in str(w) for w in r_pr_nt.warnings))

        # 3. Three new Wave 21 programs translate cleanly
        prog_dir = folders.ALL_PROGRAMS
        for stem, u, offs in (
            ("hash_evslash_angarc_e14_sub", "inch", {14: (3.5, -1.5, 0.0)}),
            ("eia_g91_cycle_r_crc_prestage", "inch", None),
            ("metric_g70_g71_mirror_m4_probe_e12", "mm", {12: (50.8, 25.4, 0.0)}),
        ):
            src = (prog_dir / f"{stem}.dp").read_text(encoding="utf-8")
            res = translate(src, Options(units=u, extra_offsets=offs))
            self.assertTrue(res.ok, f"{stem}: {res.errors}")

    def test_wave22_translator_fixes(self):
        from dp_to_gcode.parser import parse as parse_dp

        # 1. Ignored W.../O... slashes on (0) Position (no active cycle) and (0)G6 warn without bogus G91/errors
        r_w = translate(
            "(W22W)\nN10(9)M6T3$\nN20(0)W0.1/$\nN30(0)X1.W0.1/$\nN40(0)G6X2.W0.1/$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_w.ok, r_w.errors)
        self.assertNotIn("G91 ", r_w.gcode)
        self.assertNotIn("G91\n", r_w.gcode)
        self.assertTrue(any("no cycle active" in str(w) for w in r_w.warnings))
        self.assertTrue(any("G6 (load position)" in str(w) for w in r_w.warnings))

        # 2. G99 EIA canned cycle uses retracted Z (st.prog[2]) for G91 R / G90 R/, not stale eia_init_z
        r_g99 = translate(
            "(W22R)\nN10(9)M6T3$\nN20(E)G90G0X0Y0Z1.0$\n"
            "N30(E)G81G99X1.Y0.Z-0.2R0.2F10.$\n"
            "N40(E)G91G81X1.Y0.R-0.05Z-0.2$\n"
            "N50(E)G90G81X3.Y0.R-0.05/Z-0.1$\n"
            "N60(E)G80$\nN70(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_g99.ok, r_g99.errors)
        self.assertIn("o<dp_hole> call [2] [0] [-0.05] [0.15] [0.15] [1] [10]", r_g99.gcode)
        self.assertIn("o<dp_hole> call [3] [0] [-0.1] [0.1] [0.1] [1] [10]", r_g99.gcode)

        # 3. _angle_arc respects D0 (CW) vs D1 (CCW) sweep sign for multi-turn P counts
        r_arc = translate(
            "(W22A)\nN10(9)M6T3$\nN20(0)X1Y0Z0.2$\nN30(1)Z-0.1F10.$\n"
            "N40(2)I0J0A0B450.D0F10.$\n"
            "N50(0)X1Y0$\nN60(2)I0J0A0B-450.D0F10.$\n"
            "N70(0)X1Y0$\nN80(2)I0J0A0B450.D1F10.$\nN90(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_arc.ok, r_arc.errors)
        self.assertIn("G2 X0 Y1 I-1 J0\n", r_arc.gcode)
        self.assertIn("G2 X0 Y-1 I-1 J0 P2\n", r_arc.gcode)
        self.assertIn("G3 X0 Y1 I-1 J0 P2\n", r_arc.gcode)
        self.assertTrue(any("opposes D0 direction" in str(w) for w in r_arc.warnings))

        # 4. Plain EIA strips trailing '.' from sequence number
        p_eia = parse_dp("N20. G1 X1. F10.\nM30\n")
        self.assertEqual(p_eia.blocks[0].seq, "20")

    def test_wave23_translator_fixes(self):
        # 1. G99 -> G98 transition with G91 R uses actual retracted Z (0.2), not stale eia_init_z (1.0)
        r_g98 = translate(
            "(W23A)\nN10(9)M6T3$\nN20(E)G90G0X0Y0Z1.0$\n"
            "N30(E)G81G99X1.Y0.Z-0.2R0.2F10.$\n"
            "N40(E)G98G91G81X1.Y0.R-0.05Z-0.2$\n"
            "N50(E)G80$\nN60(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_g98.ok, r_g98.errors)
        self.assertIn("o<dp_hole> call [2] [0] [-0.05] [0.15] [1] [1] [10]", r_g98.gcode)

        # 2. Re-stating G99 on next hole block preserves modal O retract plane
        r_g99_o = translate(
            "(W23O)\nN10(9)M6T3$\nN20(E)G90G0X0Y0Z1.0$\n"
            "N30(E)G81G99X1.Y0.Z-0.2R0.1O0.4F10.$\n"
            "N40(E)G99X2.Y0.$\nN50(E)G80$\nN60(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_g99_o.ok, r_g99_o.errors)
        self.assertIn("o<dp_hole> call [2] [0] [-0.2] [0.1] [0.4] [1] [10]", r_g99_o.gcode)

        # 3. G92 combined with motion/cycle on same block raises TranslationError
        r_g92 = translate("(W23G92)\nN10(E)G92G0X1.0$\nN20(9)M30$\nEND\n", Options(units="inch"))
        self.assertFalse(r_g92.ok)

        # 4. Rigid tap G8 without M3 warns spindle is off
        r_g8 = translate(
            "(W23G8)\nN10(9)M6T3$\nN20(9)S1000$\nN30(0)G8X1.Y1.Z-0.3W0.1F20.$\nN40(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_g8.ok, r_g8.errors)
        self.assertTrue(any("spindle is off" in str(w) for w in r_g8.warnings))

        # 5. A0 B720 D0 emits P2 + opposing direction warning
        r_720 = translate(
            "(W23ARC)\nN10(0)X1Y0Z0.2$\nN20(1)Z-0.1F10.$\nN30(2)I0J0A0B720.D0F10.$\nN40(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_720.ok, r_720.errors)
        self.assertIn(" P2\n", r_720.gcode)
        self.assertTrue(any("opposes D0 direction" in str(w) for w in r_720.warnings))

    def test_wave24_translator_fixes(self):
        # 1. Slashed axis words re-resolve after T/H/E header words forget position
        r_hdr = translate(
            "(W24H)\nN10(9)M6T1$\nN20(0)X2.Y2.Z1.$\nN30(1)E2X1./F10.$\n"
            "N40(0)T2Z-0.5/$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_hdr.ok, r_hdr.errors)
        self.assertIn("G55\n", r_hdr.gcode)
        self.assertIn("G91 G1 X1 F10", r_hdr.gcode)
        self.assertIn("T2 M6 G43 H2\n", r_hdr.gcode)
        self.assertIn("G91 G0 Z-0.5", r_hdr.gcode)

        # 2. Implicit EOF M2 cancels active cutter compensation with G40 + warning
        r_eof_crc = translate(
            "(W24CRC)\nN10(9)M6T3$\nN20(0)X0Y0Z0.2$\nN30(1)Z-0.1F10.$\n"
            "N40(1)C1X1.Y0.F10.$\nN50(1)X2.Y0.$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_eof_crc.ok, r_eof_crc.errors)
        self.assertIn("G40", r_eof_crc.gcode)
        self.assertTrue(any("cutter compensation" in str(w).lower() for w in r_eof_crc.warnings))

        # 3. EIA G83 with K.../ sets chip-break brk=1 (11th arg [1] in dp_hole call)
        r_kslash = translate(
            "(W24K)\nN10(9)M6T3$\nN20(E)G90G0X0Y0Z1.0$\n"
            "N30(E)G83X1.Y1.Z-0.4R0.1K0.1/F8.$\nN40(E)G80$\nN50(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_kslash.ok, r_kslash.errors)
        self.assertIn("o<dp_hole> call [1] [1] [-0.4] [0.1] [1] [3] [8] [0] [0.1] [0.02] [1]", r_kslash.gcode)

    def test_wave25_circle_mill_overlap_word(self):
        r_pocket = translate(
            "(W25J1)\nN10(9)M6T5$\nN20(4)X0Y0R1.0G7C1D1Z-0.25W0.1J0.05F12.$\nN30(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_pocket.ok, r_pocket.errors)
        self.assertIn("[0.05] [0]", r_pocket.gcode)

        r_nopock = translate(
            "(W25J2)\nN10(9)M6T5$\nN20(4)X0Y0R1.0G0C1D1Z-0.25W0.1J0.05F12.$\nN30(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_nopock.ok, r_nopock.errors)
        self.assertTrue(any("J (pocket overlap) without G7" in str(w) for w in r_nopock.warnings))


    def test_extended_cycles_g1_to_g19_and_transforms(self):
        # All 19 Event (X) cycles translate without errors
        lines = ["(EXTTEST)", "N1(9)E1T3S3000M3$", "N2(0)X0Y0Z0.5$"]
        for g in range(1, 20):
            if g == 18:
                lines.append(f"N{g+2}(X)G18X0Y0I2.J0L0.65Z-0.4T-0.2K0.15R0.1W0.5U0.3P0.08F12.Q5.$")
            elif g == 19:
                lines.append(f"N{g+2}(X)G19X1.Y1.L0.5361K0.05556T0.Z-0.5R0.1W0.5A1.7899M0D0S2N1F10.Q12.$")
            elif g in (1, 2, 3, 4):
                lines.append(f"N{g+2}(X)G{g}X1.Y1.T0.Z-0.3L2.2H1.1K0.06P0.05A15.M0F14.Q6.W0.5D0$")
            elif g == 14:
                lines.append(f"N{g+2}(X)G14X1.Y1.L0.75K0.0625Z-0.4R0.1W0.5M0D0S2F10.Q10.$")
            elif g in (15, 16):
                lines.append(f"N{g+2}(X)G{g}X0Y0I0.8J0.7N3H2A0S0Z-0.4R0.1W0.5M1F10.P0.1U0.02$")
            elif g == 17:
                lines.append(f"N{g+2}(X)G17X0Y0L1.0U0.05A90.T0.Z0.R0.1W0.5M0F12.Q6.D0$")
            else:
                lines.append(f"N{g+2}(X)G{g}X0Y0L2.0H0.8I3.0J2.2S6C0.1K0.1P0.06U0.01V0.1Z-0.25R0.1W0.5A0M0F14.Q6.D0$")
        lines.extend(["N30(9)M30$", "END"])
        res = translate("\n".join(lines) + "\n", Options(units="inch"))
        self.assertTrue(res.ok, res.errors)
        for sub in (
            "dp_oval_bowl", "dp_stadium_bowl", "dp_dish_sphere", "dp_cone_bore",
            "dp_slot", "dp_trochoid_slot", "dp_ellipse", "dp_polygon", "dp_keyway",
            "dp_face_mill", "dp_rect_boss", "dp_circ_boss", "dp_helix_bore",
            "dp_thread_mill", "dp_npt_thread_mill", "dp_hole_line", "dp_hole_grid",
            "dp_chamfer", "dp_tslot",
        ):
            self.assertIn(f"o<{sub}> call", res.gcode)

        # Transforms: (R) rotate adds to A and transforms XY, (S) mirror flips dir, G21 keeps native mm values
        r_xf = translate(
            "(XFORM)\nN1(9)T3S3000M3$\nN2(S)I2.0J0.$\nN3(R)C30.0$\n"
            "N4(X)G1X1.0Y0.0T0.0Z-0.3L2.0H1.0A10.0F14.0Q6.0D0$\nN5(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_xf.ok, r_xf.errors)
        self.assertIn("o<dp_oval_bowl> call [-0.86603] [0.5]", r_xf.gcode)
        self.assertIn("[140] [14] [6] [0.5] [0]", r_xf.gcode)

        r_mm = translate(
            "(MMUNIT)\nN1(9)T3S3000M3$\nN2(E)G21$\n"
            "N3(X)G1X10.Y20.T0.Z-5.L60.H30.K1.P1.F200.Q80.W10.$\nN4(9)M30$\nEND\n",
            Options(units="inch"),
        )
        self.assertTrue(r_mm.ok, r_mm.errors)
        self.assertIn("o<dp_oval_bowl> call [10] [20] [0] [-5] [60] [30]", r_mm.gcode)

        # Reject invalid G20
        r_bad = translate("(BADX)\nN1(9)T3M3$\nN2(X)G20X0Y0Z-0.2F10.$\nEND\n", Options(units="inch"))
        self.assertFalse(r_bad.ok)

    def test_extended_cycle_direction_d0_cw_d1_ccw(self):
        # Event X cutting cycles use ConvoMill D0 = CW (and blank = D0), D1 = CCW.
        # The dp_* subroutines take #<dir> 0 = CCW, 1 = CW, flipped again under mirror.
        def slot_dir(x_block, setup=""):
            prog = (
                "(XDIR)\n"
                "N1(9)T3S3000M3$\n"
                f"{setup}"
                f"N3{x_block}\n"
                "N4(9)M30$\n"
                "END\n"
            )
            res = translate(prog, Options(units="inch"))
            self.assertTrue(res.ok, res.errors)
            call_lines = [l for l in res.gcode.splitlines() if l.startswith("o<dp_slot> call ")]
            self.assertEqual(len(call_lines), 1, res.gcode)
            # dp_slot's last parameter (#15) is #<dir>
            args = call_lines[0].split("call ", 1)[1].split()
            self.assertEqual(len(args), 15, call_lines[0])
            return args[-1]

        # D0 and blank both pass 1 (subroutine CW)
        self.assertEqual(slot_dir("(X)G5X0Y0Z-0.25F12.D0$"), "[1]")
        self.assertEqual(slot_dir("(X)G5X0Y0Z-0.25F12.$"), "[1]")
        # D1 passes 0 (subroutine CCW)
        self.assertEqual(slot_dir("(X)G5X0Y0Z-0.25F12.D1$"), "[0]")
        # D0 under mirror (S event I1) flips to 0 (subroutine CCW)
        self.assertEqual(slot_dir("(X)G5X0Y0Z-0.25F12.D0$", setup="N2(S)I1$\n"), "[0]")
        # Thread mills G14 and G19 use D as thread hand (0=RH, 1=LH), unaffected by direction flip
        for g, sub, extra in (
            (14, "dp_thread_mill", "L0.75K0.0625Z-0.4R0.1W0.5M0"),
            (19, "dp_npt_thread_mill", "L0.5361K0.05556T0.Z-0.5R0.1W0.5A1.7899M0"),
        ):
            for d_val in (0, 1):
                prog = f"(XHAND)\nN1(9)T3S2800M3$\nN2(X)G{g}X0Y0{extra}D{d_val}S2F10.Q10.$\nN3(9)M30$\nEND\n"
                res = translate(prog, Options(units="inch"))
                self.assertTrue(res.ok, res.errors)
                call = next(l for l in res.gcode.splitlines() if l.startswith(f"o<{sub}> call "))
                args = call.split("call ", 1)[1].split()
                hand_idx = 8 if g == 14 else 10
                self.assertEqual(args[hand_idx], f"[{d_val}]", f"G{g} D{d_val}: {call}")


# ---------------------------------------------------------------------------------------------
class ExtCycleValidationTests(unittest.TestCase):
    TOOL_DIA = {2: 0.1875, 3: 0.25, 5: 0.375, 7: 0.5, 11: 0.75, 15: 1.0}

    def test_all_presets_and_minimal_optional_omissions_pass(self):
        from dp_to_gcode import ext_cycles

        # Every preset in G1..G19 passes with its default tool diameter, no-tool (0 / None), and letter keys
        for spec in ext_cycles.EXT_CYCLES:
            self.assertGreaterEqual(len(spec.presets), 1, f"G{spec.g}")
            for ps in spec.presets:
                td = self.TOOL_DIA[ps.tool_num]
                self.assertEqual(
                    ext_cycles.validate_cycle_geometry(spec.g, ps.values, td, units="inch"),
                    [],
                    f"G{spec.g} preset {ps.name!r} failed",
                )
                self.assertEqual(
                    ext_cycles.validate_cycle_geometry(spec.g, ps.values, 0.0, units="inch"),
                    [],
                    f"G{spec.g} preset {ps.name!r} failed with tool_dia=0",
                )
                self.assertEqual(
                    ext_cycles.validate_cycle_geometry(spec.g, ps.values, None, units="inch"),
                    [],
                    f"G{spec.g} preset {ps.name!r} failed with tool_dia=None",
                )
                letter_fields = {
                    f.letter: ps.values[f.studio_key]
                    for f in spec.fields
                    if f.studio_key in ps.values
                }
                self.assertEqual(
                    ext_cycles.validate_cycle_geometry(spec.g, letter_fields, td, units="inch"),
                    [],
                    f"G{spec.g} letter-keyed preset {ps.name!r} failed",
                )

        # Minimal / omitted optional fields and omitted required Z do not trigger spurious errors
        for g in range(1, 20):
            self.assertEqual(ext_cycles.validate_cycle_geometry(g, {}, 0.25), [], f"empty G{g}")
            self.assertEqual(
                ext_cycles.validate_cycle_geometry(g, {"Z": None, "F": "", "Q": None}, float("nan")),
                [],
                f"None/NaN G{g}",
            )
            z_default = ext_cycles.EXT_CYCLE_BY_G[g].field("Z").default
            td = 0.5 if g in (17, 18, 19) else 0.25
            self.assertEqual(ext_cycles.validate_cycle_geometry(g, {"Z": str(z_default)}, td), [], f"minimal Z G{g}")
            self.assertEqual(
                ext_cycles.validate_cycle_geometry(g, {"Z": str(z_default * 25.4)}, td * 25.4, units="mm"),
                [],
                f"minimal Z mm G{g}",
            )

        # Unknown G number returns diagnostic string
        errs_bad_g = ext_cycles.validate_cycle_geometry(20, {"Z": "-0.25"}, 0.25)
        self.assertTrue(any("G20" in e for e in errs_bad_g), errs_bad_g)

    def test_bowls_and_cones_g1_to_g4(self):
        from dp_to_gcode import ext_cycles

        # G1: oval bowl
        self.assertEqual(
            ext_cycles.validate_cycle_geometry(1, {"T": "1.0", "Z": "0.5"}, 0.25),
            [],  # omitted W auto-raised above ztop by emit.py
        )
        self.assertTrue(ext_cycles.validate_cycle_geometry(1, {"T": "1.0", "Z": "0.5", "W": "0.5"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(1, {"L": "2.0", "H": "0.2", "Z": "-0.3"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(1, {"L": "2.0", "H": "2.0", "Z": "-2.0"}, 1.2))
        self.assertTrue(ext_cycles.validate_cycle_geometry(1, {"T": "0", "Z": "0"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(1, {"Z": "-0.3", "K": "0"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(1, {"Z": "-0.3", "D": "2"}, 0.25))

        # G2: stadium bowl
        self.assertTrue(ext_cycles.validate_cycle_geometry(2, {"L": "0.8", "H": "1.0", "Z": "-0.3"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(2, {"L": "2.0", "H": "0.5", "Z": "-0.3"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(2, {"L": "2.0", "H": "0.8", "Z": "-0.6"}, 0.25))

        # G3: dish / dome
        self.assertTrue(ext_cycles.validate_cycle_geometry(3, {"L": "2.0", "Z": "-1.2", "M": "0"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(3, {"L": "1.0", "Z": "-0.4", "M": "0"}, 1.05))
        self.assertEqual(ext_cycles.validate_cycle_geometry(3, {"L": "1.0", "Z": "-0.4", "M": "1"}, 1.05), [])
        self.assertTrue(ext_cycles.validate_cycle_geometry(3, {"L": "2.0", "Z": "-0.2", "M": "2"}, 0.25))

        # G4: cone bore (flat vs ball overcut)
        self.assertTrue(ext_cycles.validate_cycle_geometry(4, {"L": "1.0", "H": "1.5", "Z": "-0.3", "M": "0"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(4, {"L": "0.2", "H": "0.1", "Z": "-0.3", "M": "0"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(4, {"L": "1.5", "H": "0.2", "Z": "-0.3", "M": "0"}, 0.25))
        self.assertEqual(ext_cycles.validate_cycle_geometry(4, {"L": "1.5", "H": "0.2", "Z": "-0.3", "M": "1"}, 0.25), [])
        self.assertTrue(ext_cycles.validate_cycle_geometry(4, {"L": "1.5", "H": "0.04", "Z": "-0.3", "M": "1"}, 0.25))

    def test_slots_and_profiles_g5_to_g9(self):
        from dp_to_gcode import ext_cycles

        # G5: rounded slot (wid == tool_dia allowed, wid < tool_dia rejected)
        self.assertEqual(ext_cycles.validate_cycle_geometry(5, {"L": "2.0", "H": "0.25", "Z": "-0.2"}, 0.25), [])
        self.assertTrue(ext_cycles.validate_cycle_geometry(5, {"L": "2.0", "H": "0.2", "Z": "-0.2"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(5, {"L": "0.5", "H": "0.75", "Z": "-0.2"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(5, {"L": "2.0", "H": "0.5", "Z": "0.1", "R": "0.1"}, 0.25))

        # G6: trochoid slot (requires wid > tool_dia + 2*0.005 and step > 0)
        self.assertTrue(ext_cycles.validate_cycle_geometry(6, {"L": "2.0", "H": "0.25", "Z": "-0.2", "P": "0.05"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(6, {"L": "2.0", "H": "0.6", "Z": "-0.2", "P": "0"}, 0.25))

        # G7: ellipse (pocket/inside checks tool fit; outside M=2 allows small boss)
        self.assertTrue(ext_cycles.validate_cycle_geometry(7, {"L": "1.0", "H": "0.2", "Z": "-0.2", "M": "0"}, 0.25))
        self.assertEqual(ext_cycles.validate_cycle_geometry(7, {"L": "1.0", "H": "0.2", "Z": "-0.2", "M": "2"}, 0.25), [])
        self.assertTrue(ext_cycles.validate_cycle_geometry(7, {"L": "1.0", "H": "0.8", "Z": "-0.2", "M": "3"}, 0.25))

        # G8: polygon
        self.assertTrue(ext_cycles.validate_cycle_geometry(8, {"L": "1.5", "S": "2", "Z": "-0.2"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(8, {"L": "1.5", "S": "6.5", "Z": "-0.2"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(8, {"L": "1.5", "S": "6", "C": "0.75", "Z": "-0.2"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(8, {"L": "0.25", "S": "6", "M": "1", "Z": "-0.2"}, 0.25))
        self.assertEqual(ext_cycles.validate_cycle_geometry(8, {"L": "0.25", "S": "6", "M": "2", "Z": "-0.2"}, 0.25), [])

        # G9: keyway
        self.assertTrue(ext_cycles.validate_cycle_geometry(9, {"L": "1.5", "H": "0.2", "Z": "-0.2"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(9, {"L": "0.1", "H": "0.5", "Z": "-0.2"}, 0.25))

    def test_facing_bosses_bores_and_threads_g10_to_g14(self):
        from dp_to_gcode import ext_cycles

        # G10: face mill (including studio_key 'w' vs letter 'W' disambiguation)
        self.assertEqual(ext_cycles.validate_cycle_geometry(10, {"L": "4.0", "H": "3.0", "Z": "-0.05", "W": "0.5"}, 0.5), [])
        self.assertTrue(ext_cycles.validate_cycle_geometry(10, {"w": "0", "h": "3.0", "z": "-0.05"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(10, {"l": "0", "h": "3.0", "z": "-0.05", "w": "0.5"}, 0.5))
        self.assertEqual(ext_cycles.validate_cycle_geometry(10, {"l": "4.0", "h": "3.0", "z": "-0.05", "w": "0.5"}, 0.5), [])
        self.assertTrue(ext_cycles.validate_cycle_geometry(10, {"L": "4.0", "H": "3.0", "V": "-0.1", "Z": "-0.05"}, 0.5))

        # G11: rect boss
        self.assertTrue(ext_cycles.validate_cycle_geometry(11, {"L": "1.5", "H": "1.0", "I": "1.4", "J": "1.2", "Z": "-0.2"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(11, {"L": "1.5", "H": "1.0", "I": "3.0", "J": "2.2", "C": "0.6", "Z": "-0.2"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(11, {"L": "1.5", "H": "1.0", "I": "1.6", "J": "2.0", "U": "0.1", "Z": "-0.2"}, 0.25))

        # G12: circ boss
        self.assertTrue(ext_cycles.validate_cycle_geometry(12, {"L": "1.5", "I": "1.4", "Z": "-0.2"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(12, {"L": "1.5", "I": "1.6", "U": "0.1", "Z": "-0.2"}, 0.25))

        # G13: helix bore
        self.assertTrue(ext_cycles.validate_cycle_geometry(13, {"L": "0.25", "Z": "-0.3", "K": "0.05"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(13, {"L": "1.0", "Z": "-0.3", "K": "0"}, 0.25))

        # G14: straight thread mill (D0=RH, D1=LH)
        self.assertEqual(ext_cycles.validate_cycle_geometry(14, {"L": "0.75", "K": "0.0625", "Z": "-0.4", "M": "0", "D": "1"}, 0.25), [])
        self.assertTrue(ext_cycles.validate_cycle_geometry(14, {"L": "0.25", "K": "0.05", "Z": "-0.3", "M": "0"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(14, {"L": "0.10", "K": "0.10", "Z": "-0.3", "M": "1"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(14, {"L": "0.75", "K": "0.0625", "Z": "-0.4", "S": "0"}, 0.25))
        self.assertTrue(ext_cycles.validate_cycle_geometry(14, {"L": "0.75", "K": "0.0625", "Z": "-0.4", "D": "2"}, 0.25))

    def test_hole_patterns_chamfer_tslot_npt_g15_to_g19(self):
        from dp_to_gcode import ext_cycles

        # G15: hole line + dp_hole rules
        self.assertEqual(ext_cycles.validate_cycle_geometry(15, {"N": "1", "I": "0", "Z": "-0.4"}, 0.0), [])
        self.assertEqual(ext_cycles.validate_cycle_geometry(15, {"M": "0", "Z": "0.5", "E": "-1"}, 0.0), [])
        self.assertTrue(ext_cycles.validate_cycle_geometry(15, {"N": "0", "Z": "-0.4"}, 0.0))
        self.assertTrue(ext_cycles.validate_cycle_geometry(15, {"N": "4", "I": "0", "Z": "-0.4"}, 0.0))
        self.assertTrue(ext_cycles.validate_cycle_geometry(15, {"N": "1", "S": "1", "Z": "-0.4"}, 0.0))
        self.assertTrue(ext_cycles.validate_cycle_geometry(15, {"N": "3", "S": "4", "Z": "-0.4"}, 0.0))
        self.assertTrue(ext_cycles.validate_cycle_geometry(15, {"M": "6", "Z": "-0.4"}, 0.0))
        self.assertTrue(ext_cycles.validate_cycle_geometry(15, {"M": "3", "P": "-0.1", "Z": "-0.4"}, 0.0))
        self.assertTrue(ext_cycles.validate_cycle_geometry(15, {"M": "8", "K": "-0.05", "Z": "-0.4"}, 0.0))

        # G16: hole grid
        self.assertTrue(ext_cycles.validate_cycle_geometry(16, {"N": "3", "H": "2", "I": "0", "J": "1", "Z": "-0.4"}, 0.0))
        self.assertTrue(ext_cycles.validate_cycle_geometry(16, {"N": "3", "H": "2", "I": "1", "J": "0", "Z": "-0.4"}, 0.0))
        self.assertTrue(ext_cycles.validate_cycle_geometry(16, {"S": "2", "Z": "-0.4"}, 0.0))
        self.assertTrue(ext_cycles.validate_cycle_geometry(16, {"M": "2", "Z": "0.2", "R": "0.1"}, 0.0))

        # G17: chamfer (inch and mm metric margin)
        self.assertTrue(ext_cycles.validate_cycle_geometry(17, {"L": "1.0", "U": "0.3", "A": "90", "T": "0", "Z": "0"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(17, {"L": "1.0", "U": "0.05", "A": "5", "Z": "0"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(17, {"L": "0.1", "U": "0.04", "T": "0.2", "M": "0", "Z": "0"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(17, {"L": "0.2", "U": "0.1", "M": "1", "Z": "0"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(17, {"L": "20", "U": "5.92", "T": "0", "Z": "0", "R": "2"}, 12.0, units="mm"))
        self.assertEqual(ext_cycles.validate_cycle_geometry(17, {"L": "20", "U": "5.80", "T": "0", "Z": "0", "R": "2"}, 12.0, units="mm"), [])

        # G18: tslot
        self.assertEqual(ext_cycles.validate_cycle_geometry(18, {"I": "2", "J": "0", "Z": "-0.5"}, 0.5), [])
        self.assertTrue(ext_cycles.validate_cycle_geometry(18, {"X": "0", "Y": "0", "I": "0", "J": "0", "Z": "-0.5"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(18, {"X": "0", "Y": "0", "I": "2", "J": "0", "L": "0.3", "Z": "-0.5"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(18, {"X": "0", "Y": "0", "I": "2", "J": "0", "L": "0.6", "Z": "-0.3", "T": "-0.2", "K": "0.2"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(18, {"X": "0", "Y": "0", "I": "2", "J": "0", "U": "0.2", "Z": "-0.5"}, 0.5))

        # G19: NPT thread mill (inch and mm metric min_clr)
        self.assertTrue(ext_cycles.validate_cycle_geometry(19, {"L": "0.30", "K": "0.03704", "T": "0", "Z": "-0.375", "M": "0"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(19, {"L": "0.8356", "K": "0.07143", "T": "0", "Z": "-0.5", "A": "45"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(19, {"L": "0.8356", "K": "0.07143", "T": "0.2", "R": "0.1", "Z": "-0.5"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(19, {"L": "0.10", "K": "0.07143", "T": "0", "Z": "-0.5", "M": "1"}, 0.5))
        self.assertTrue(ext_cycles.validate_cycle_geometry(19, {"L": "12.0", "K": "1.0", "T": "0", "R": "2.0", "Z": "-8.0", "A": "0", "M": "0"}, 10.36, units="mm"))
        self.assertEqual(ext_cycles.validate_cycle_geometry(19, {"L": "12.0", "K": "1.0", "T": "0", "R": "2.0", "Z": "-8.0", "A": "0", "M": "0"}, 10.30, units="mm"), [])


if __name__ == "__main__":
    unittest.main()
