"""mill.py, the PART page's helper module: threads, setups and holding (no build123d needed)."""
import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import mill  # noqa: E402


class SideTests(unittest.TestCase):
    """look_at(): a side of the block is up, and what is said there is said of the part"""
    def tearDown(self):
        mill.reset()

    def test_the_sides_are_seen_as_the_page_draws_them(self):
        import re
        js = (Path(__file__).resolve().parents[3] / "page/build-by-hand/build_sides.js").read_text(encoding="utf-8")
        seen = re.search(r"export const SEEN = \{(.*)\};", js).group(1)
        for name, axes in mill.LOOKS.items():
            got = re.search(rf"{name}: \[\[(.*?)\]\]", seen).group(1)
            self.assertEqual([int(v) for v in re.findall(r"-?\d", got)], [v for a in axes for v in a], name)

    def test_a_place_and_a_direction_of_a_side_on_the_part(self):
        mill.units("inch")
        self.assertEqual((mill._on_part((1, 2, 0)), mill._part_face("+Z")), ([1, 2, 0], "+Z"))
        # the front of a block of 4 by 3 by 2, from its lower left corner
        mill._s.looks = (*mill.LOOKS["front"], (0, 0, -2))
        self.assertEqual((mill._on_part((1, 0.5, -0.25)), mill._part_face("+Z"), mill._part_face("+X")), ([1, 0.25, -1.5], "-Y", "+X"))
        mill._s.looks = (*mill.LOOKS["back"], (4, 3, -2))
        self.assertEqual((mill._on_part((1, 0.5, 0)), mill._part_face("+Z")), ([3, 3, -1.5], "+Y"))
        mill.engrave("A", at=(1, 0.5), height=0.2, angle=10)
        mark = mill._s.marks[-1]
        self.assertEqual((mark["face"], mark["at"]), ("+Y", [3, 3, -1.5]))
        self.assertAlmostEqual(abs(mark["angle"] - 10), 180)
        with self.assertRaisesRegex(ValueError, "leave out face"):
            mill.engrave("A", at=(1, 0.5, 0), height=0.2, face="-Y")


class ThreadTests(unittest.TestCase):
    def test_sizes(self):
        for text, name, major, drill in (
                ("1/4-20", "1/4-20", 0.25, 0.201), ("1/4-20 UNC", "1/4-20", 0.25, 0.201), ("1/4", "1/4-20", 0.25, 0.201),
                ("#10-32", "#10-32", 0.19, 0.159), ("10-24", "#10-24", 0.19, 0.1495), ("1/8-27 NPT", "1/8-27 NPT", 0.405, 0.339),
                ("1/8 NPT", "1/8-27 NPT", 0.405, 0.339), ("M6x1", "M6x1", 6 / 25.4, 5 / 25.4), ("m8", "M8x1.25", 8 / 25.4, 6.75 / 25.4),
                ("1 1/4-7", "1 1/4-7", 1.25, 1.1108)):
            t = mill.thread_spec(text)
            self.assertEqual(t["name"], name, text)
            self.assertAlmostEqual(t["major"], major, 6, text)
            self.assertAlmostEqual(t["drill"], drill, 4, text)

    def test_every_tap_drill_is_between_the_thread_and_its_core(self):
        for (size, tpi), drill in mill.DRILLS.items():
            t = mill.thread_spec(f"{size}-{tpi}")
            self.assertEqual(t["drill"], drill)
            depth = (t["major"] - drill) / (1.299038 / tpi)      # share of a full thread
            self.assertTrue(0.55 < depth < 0.9, f"{size}-{tpi}: {depth:.2f}")

    def test_not_threads(self):
        for text in ("banana", "", "M7", "1/8-20 NPT", "5/8 NPT", "#7-32", "1/4-3", "1/0-20", "-1/4-20"):
            with self.assertRaises(ValueError, msg=text):
                mill.thread_spec(text)


class FlatFaceTests(unittest.TestCase):
    def test_a_flat_face_that_is_saved_as_a_free_form_one(self):
        # (such a file's three-cornered step stayed uncut: nothing in it was flat to the planner)
        step = [(0, 59.7, -8.1), (21.1, 80, -8.1), (0, 80, -8.1)]
        slope = [(x, y, 0.3 * x - 0.2 * y + 1) for x, y in ((0, 0), (5, 0), (5, 3), (0, 3), (2, 1))]
        self.assertTrue(mill._is_flat(step, 1e-4) and mill._is_flat(slope, 1e-4))
        self.assertFalse(mill._is_flat([*slope, (3, 2, 2.0)], 1e-4))          # one place between its edges is higher
        for few in ([], step[:2], [(0, 0, 0), (1, 1, 1), (2, 2, 2)]):
            self.assertFalse(mill._is_flat(few, 1e-4))

    def test_in_a_part(self):
        try:
            from build123d import Box, Solid
            from OCP.BRepBuilderAPI import BRepBuilderAPI_NurbsConvert
        except ImportError:
            self.skipTest("no build123d")
        part = Solid(BRepBuilderAPI_NurbsConvert(Box(2, 1, 0.5).solid().wrapped, True).Shape())
        self.assertNotIn("PLANE", [f.geom_type.name for f in part.faces()])
        self.assertTrue(all(mill._is_flat([tuple(q) for q in f.tessellate(0.001, 0.2)[0]], 1e-5) for f in part.faces()))


class ReamedHoleTests(unittest.TestCase):
    """what can be wrong with the call is said before any geometry is made"""
    def test_places(self):
        self.assertEqual(mill._places((1, 2), "+Z"), [(1.0, 2.0, 0.0)])
        self.assertEqual(mill._places([(1, 2), (3, 4, -0.5)], "+Z"), [(1.0, 2.0, 0.0), (3.0, 4.0, -0.5)])
        for at, face in (((), "+Z"), ((1, 2), "+X"), ([(1, 2, 3, 4)], "+Z")):
            with self.assertRaises(ValueError, msg=str(at)):
                mill._places(at, face)


class TightSizeTests(unittest.TestCase):
    """tolerance(), hold_size(), fit() and tol()"""
    def setUp(self):
        mill.reset()

    def test_fits(self):
        # ISO 286, in thousandths of a millimetre
        for name, size, lo, hi in (("H7", 12, 0, 18), ("H7", 6, 0, 12), ("H8", 50, 0, 39), ("h6", 20, -13, 0), ("g6", 10, -14, -5), ("G7", 25, 7, 28), ("f7", 30, -41, -20), ("JS7", 18, -9, 9), ("H11", 3, 0, 60)):
            a, b, said = mill.fit(name).of(size, 25.4)
            self.assertEqual((round(a * 1000, 3), round(b * 1000, 3), said), (lo, hi, name))
        a, b, _ = mill.fit("H7").of(0.5, 1.0)
        self.assertAlmostEqual(b, 0.018 / 25.4)
        for name, size in (("P7", 12), ("H4", 12), ("H", 12), ("7", 12), ("H7", 300)):
            with self.assertRaises(ValueError, msg=name):
                mill.fit(name).of(size, 25.4)

    def test_what_is_kept(self):
        mill.units("inch")
        mill.tolerance(0.01)
        mill.tolerance(0.005)
        mill.hold_size("hole", 0.5, "H7")
        mill.hold_size("pocket", 2, mill.tol(0, 0.001))
        mill.hold_size("outside", 4, 0.002)
        t = mill._s.tight
        self.assertEqual([(q["what"], q["size"], q["said"]) for q in t], [("all", 0, "\u00b10.005"), ("hole", 0.5, "H7"), ("pocket", 2.0, "0 +0.001"), ("outside", 4.0, "\u00b10.002")])
        self.assertEqual((t[2]["lo"], t[2]["hi"]), (0, 0.001))
        # one that was worked out in the other unit is said without its long tail, and counts as it is
        self.assertEqual((mill.tol(0.025 / 25.4).of(1, 1.0)[2], mill.tol(0.0002).of(1, 1.0)[2], mill.tol(-0.001 * 25.4, 0).of(25, 25.4)[2], mill.tol(1e-6).of(1, 1.0)[2]), ("\u00b10.00098", "\u00b10.0002", "-0.0254 0", "\u00b11e-06"))
        self.assertEqual(mill.tol(0.025 / 25.4).of(1, 1.0)[1], 0.025 / 25.4)
        for f in (lambda: mill.hold_size("thing", 1, 0.001), lambda: mill.hold_size("hole", 0, 0.001), lambda: mill.tolerance("H7"), lambda: mill.tol(0), lambda: mill.tol(0.001, 0.001), lambda: mill.hold_size("hole", 1, 1e-6)):
            with self.assertRaises(ValueError):
                f()


class StepSizeTests(unittest.TestCase):
    """the diameters with limits that an AP242 file carries as data"""
    TEXT = """#1=(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.));
#2=LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(2.54E+01),#1);
#3=(CONVERSION_BASED_UNIT('INCH',#2)LENGTH_UNIT()NAMED_UNIT(*));
#10=DIMENSIONAL_SIZE(#99,'diameter');
#11=(LENGTH_MEASURE_WITH_UNIT()MEASURE_REPRESENTATION_ITEM()MEASURE_WITH_UNIT(POSITIVE_LENGTH_MEASURE(0.5),#3)
QUALIFIED_REPRESENTATION_ITEM((#98))REPRESENTATION_ITEM('nominal; value'));
#12=SHAPE_DIMENSION_REPRESENTATION('',(#11),#97);
#13=DIMENSIONAL_CHARACTERISTIC_REPRESENTATION(#10,#12);
#14=MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-03),#3);
#15=MEASURE_WITH_UNIT(LENGTH_MEASURE(0.),#3);
#16=TOLERANCE_VALUE(#14,#15);
#17=PLUS_MINUS_TOLERANCE(#16,#10);
#20=DIMENSIONAL_LOCATION('linear distance','',#90,#91);
#21=DIMENSIONAL_CHARACTERISTIC_REPRESENTATION(#20,#12);
#22=PLUS_MINUS_TOLERANCE(#16,#20);
"""

    def test_read(self):
        got = mill._step_sizes(self.TEXT)
        self.assertEqual(len(got), 1)
        for a, b in zip(got[0], (12.7, 0, 0.0254)):
            self.assertAlmostEqual(a, b, 9)
        self.assertEqual(mill._step_sizes(self.TEXT.replace("#16,#10", "#16,#77")), [])
        self.assertEqual(mill._step_sizes("ISO-10303-21; nothing of it"), [])

    def test_only_what_the_part_has_and_the_script_goes_first(self):
        mill.reset()
        mill.units("inch")
        mill._s.drawn_tight = mill._step_sizes(self.TEXT)
        self.assertEqual([(q["what"], q["size"], q["said"]) for q in mill._tight_in([(0.25, True), (0.25, False)], 1.0)], [("hole", 0.5, "0 +0.001")])
        self.assertEqual(mill._tight_in([(0.3, True)], 1.0), [])
        mill.hold_size("hole", 0.5, "H7")
        self.assertEqual(mill._tight_in([(0.25, True)], 1.0), [])


class DeclarationTests(unittest.TestCase):
    def setUp(self):
        mill.reset()

    def test_units_come_first(self):
        mill.units("inch")
        self.assertEqual(mill._inch(), 1.0)
        mill.vise(jaws="y", grip=0.25)
        with self.assertRaises(ValueError):
            mill.units("mm")
        mill.reset()
        self.assertEqual(mill._inch(), 25.4)
        with self.assertRaises(ValueError):
            mill.units("feet")

    def test_setups_and_what_holds_them(self):
        mill.setup("top")
        mill.vise(grip=0.3)
        mill.setup("bottom", face="-z", origin="centre")
        mill.clamp(at=(1, 1, 0))
        self.assertNotIn("moved", mill._s.holding[-1])
        self.assertEqual([(s["name"], s["face"], s["origin"]) for s in mill._s.setups], [("top", "+Z", "model"), ("bottom", "-Z", "center")])
        self.assertEqual([(h["kind"], h["setup"]) for h in mill._s.holding], [("vise", "top"), ("clamp", "bottom")])
        mill.clamp(at=(2, 1, 0), moved=True)          # put there halfway
        self.assertIs(mill._s.holding[-1]["moved"], True)
        for bad in (dict(name="top"), dict(name="x", face="up"), dict(name="x", origin="left"), dict(name="x", origin=(1, 2))):
            with self.assertRaises(ValueError, msg=str(bad)):
                mill.setup(**bad)
        for bad in (dict(jaws="Z"), dict(grip=0), dict(grip=float("nan"))):
            with self.assertRaises(ValueError, msg=str(bad)):
                mill.vise(**bad)


if __name__ == "__main__":
    unittest.main()
