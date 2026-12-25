"""Engraving: the letters (planner/python/stick_font.py), what a part's Python says of them (planner/python/mill.py), the assistant's list of
features, and the programs on LinuxCNC's own interpreter: the tool's point goes along the strokes, as deep as declared."""
import json
import math
import subprocess
import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import canon_moves  # noqa: E402
import mill  # noqa: E402
import stick_font as font  # noqa: E402
import test_make_examples as made  # noqa: E402

CAPITALS, SMALL, DIGITS, SIGNS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789", ".,-+/#:()'\"&=%⌀°×"
TOOLS = [{"tool": 1, "diameter": 0.5, "comment": "1/2 end mill"}, {"tool": 2, "diameter": 0.25, "comment": "1/4 end mill"}, {"tool": 3, "diameter": 0.25, "comment": "[DRILL 118] 1/4 drill"},
         {"tool": 4, "diameter": 0.25, "comment": "[CHAMFER 90] 1/4 chamfer mill"}, {"tool": 5, "diameter": 0.125, "comment": "[CHAMFER 60] engraving tool"}, {"tool": 6, "diameter": 0.5, "comment": "[CHAMFER 82] countersink"}]


def pieces(text: str) -> list:
    """straight pieces of a text in units, a capital 8 high"""
    return [(a, b) for s in font.strokes_of(text, font.CAP, "left") for q in [font.outline(s, 20)] for a, b in zip(q, q[1:])]


class Letters(unittest.TestCase):
    def test_all_that_a_shop_marks_parts_with_is_there(self):
        for c in CAPITALS + SMALL + DIGITS + SIGNS:
            self.assertTrue(font.strokes_of(c, 1.0), c)
        self.assertEqual(font.strokes_of("Ø1–2", 1.0), font.strokes_of("⌀1-2", 1.0))
        for text, words in (("PN@7", "no single-line letter for @"), ("  ", "no text"), ("", "no text")):
            with self.assertRaises(ValueError) as e:
                font.strokes_of(text, 1.0)
            self.assertIn(words, str(e.exception))

    def test_every_stroke_stays_in_its_letter_s_box(self):
        for c in CAPITALS + SMALL + DIGITS + SIGNS:
            x0, y0, x1, y1 = font.box_of([font._points(s) for s in font.GLYPHS[c]])
            low, high = (0, 8) if c in DIGITS or (c in CAPITALS and c != "Q") else (-0.61, 8) if c == "Q" else (-2.51, 8) if c in SMALL else (-1.51, 8.91)
            self.assertTrue(low - 1e-6 <= y0 and y1 <= high + 1e-6, f"{c}: {y0:.3f} to {y1:.3f}")
            self.assertLess(x1 - x0, 8.01, c)
            if c in CAPITALS + DIGITS:
                self.assertLess(abs(y1 - 8) + max(0, y0), 0.02, c)
        text = font.strokes_of("Hg 07", 0.125)
        x0, y0, x1, y1 = font.box_of(text)
        self.assertAlmostEqual(x0 + x1, 0, 6)                                  # its middle
        self.assertAlmostEqual(y1, 0.0625, 6)                                  # the middle of its capitals
        self.assertAlmostEqual(font.box_of(font.strokes_of("Hg 07", 0.125, "left"))[0], 0, 6)
        self.assertAlmostEqual(font.box_of(font.strokes_of("Hg 07", 0.125, "right"))[2], 0, 6)
        self.assertGreater(font.box_of(font.strokes_of("A\nA", 1.0))[3] - font.box_of(font.strokes_of("A", 1.0))[3], 0.8)

    def test_arcs_are_arcs_and_the_strokes_hang_together(self):
        for c, strokes in font.GLYPHS.items():
            for s in strokes:
                q = font._points(s)
                self.assertGreater(len(q), 1, c)
                for a, b in zip(q, q[1:]):
                    self.assertGreater(math.dist(a[:2], b[:2]), 1e-3, c)
                    if len(b) == 5:
                        self.assertAlmostEqual(math.dist(a[:2], b[2:4]), math.dist(b[:2], b[2:4]), 3, c)

    def test_no_two_letters_touch_with_the_widest_line(self):
        most = font.WIDE * font.CAP
        ends = {}
        for c in font.GLYPHS:
            q = pieces(c)
            wide = max(max(a[0], b[0]) for a, b in q)
            ends[c] = ([p for p in q if min(p[0][0], p[1][0]) < 1.5], [p for p in q if max(p[0][0], p[1][0]) > wide - 1.5], wide)
        near = lambda left, right, gap: min((font._between(a, b, (c[0] + gap, c[1]), (d[0] + gap, d[1])) for a, b in left for c, d in right), default=9)  # noqa: E731
        plain = CAPITALS + DIGITS
        for a, b in [(a, b) for a in plain for b in plain] + [(a, b) for a in SMALL for b in SMALL] + [p for c in SIGNS + SMALL for d in "H0A1L7-." for p in ((c, d), (d, c))]:
            gap = ends[a][2] + font._RIGHT.get(a, font.SIDE) + font._LEFT.get(b, font.SIDE)
            self.assertGreater(near(ends[a][1], ends[b][0], gap), most, a + b)
        # nor do the strokes of one letter run together
        for c in font.GLYPHS:
            self.assertGreater(font.apart(font.strokes_of(c, font.CAP), 3.0), most, c)

    def test_lines_that_somebody_gives(self):
        circle = font.drawn([[(1, 1, 0.5, 0, 360)]])[0]
        self.assertEqual([len(p) for p in circle], [2, 5, 5])                   # in two halves
        self.assertAlmostEqual(font.apart(font.drawn([[(0, 0), (0, 1)], [(0.02, 0), (0.02, 1)]]), 0.05), 0.02)
        self.assertAlmostEqual(font.apart(font.drawn([[(0, 0), (0, 1)], [(-0.5, 0.5), (0.5, 0.5)]]), 0.05), 0.05)               # they cross
        for bad in ([], [[]], [[(1, 1)]], [[(1, 2, 3), (1, 1)]], [[(0, 0, -1, 0, 90)]], [[(0, 0), (0, float("nan"))]]):
            with self.assertRaises(ValueError, msg=str(bad)):
                font.drawn(bad)


class Declared(unittest.TestCase):
    def setUp(self):
        mill.reset()

    def test_what_is_kept(self):
        mill.units("inch")
        mill.engrave(1042, at=(2, 1))
        mill.engrave_lines([[(i / 100, 0), (i / 100, 0.1)] for i in range(3)], at=(1, 1), z=-0.5)
        a, b = mill._s.marks
        self.assertEqual((a["text"], a["height"], a["depth"], a["at"], a["face"]), ("1042", 0.125, 0.005, [2, 1, None], "+Z"))
        self.assertAlmostEqual(a["wide"], 0.18 * 0.125)
        self.assertEqual((b["text"], b["at"][2], b["wide"]), ("3 lines", -0.5, 0.012))        # so near one another: no wide ones
        mill.reset()
        mill.engrave("A")                                                       # in mm
        self.assertEqual((mill._s.marks[0]["height"], mill._s.marks[0]["depth"]), (3.0, 0.13))

    def test_what_can_be_wrong_with_the_call(self):
        mill.units("inch")
        for words, call in (("no single-line letter", lambda: mill.engrave("50 €")), ("too small to read", lambda: mill.engrave("A", height=0.01)), ("align is", lambda: mill.engrave("A", align="top")),
                            ("on a side", lambda: mill.engrave("A", at=(1, 1), face="+X")), ("z= is for", lambda: mill.engrave("A", at=(1, 1, 0), z=1)), ("Give at=", lambda: mill.engrave("A", angle=30)), ("depth must be", lambda: mill.engrave("A", depth=0))):
            with self.assertRaises(ValueError) as e:
                call()
            self.assertIn(words, str(e.exception))

    @unittest.skipUnless(made.build_python(), "no Python with build123d here")
    def test_without_a_place_it_finds_one(self):
        code = """
import json, sys
sys.path.insert(0, sys.argv[1])
import build123d, mill
out = []
for text in json.load(sys.stdin):
    mill.reset()
    ns = {k: getattr(m, k) for m in (build123d, mill) for k in m.__all__}
    try:
        exec('units("inch")\\n' + text, ns)
        out.append(mill.collect({"part": ns["part"]})["engravings"][0])
    except ValueError as e:
        out.append(str(e))
print(json.dumps(out))
"""
        texts = ['part = Box(3, 2, 0.5, align=(Align.MIN, Align.MIN, Align.MAX)) - Pos(1.5, 1, 0) * Box(1.2, 0.8, 0.5)\nengrave("PN 1042")', 'part = Box(0.25, 3, 0.5)\nengrave("PN 1042")',
                 'part = Box(0.4, 0.2, 0.5)\nengrave("PN 1042")', 'part = Box(0.4, 0.2, 0.5)\nengrave("PN 1042", height=0.125)', 'part = Sphere(1)\nengrave("PN 1042")']
        r = subprocess.run([made.build_python(), "-c", code, str(folders.REPO / "planner/python")], input=json.dumps(texts), capture_output=True, text=True, env=made.clean_env(), check=True)
        plate, narrow, small, no, ball = json.loads(r.stdout.splitlines()[-1])
        self.assertEqual((plate["height"], plate["angle"], round(plate["z"], 6)), (0.125, 0, 0))
        self.assertLess(plate["at"][1], 0.5)                         # low down, in front of the pocket
        self.assertAlmostEqual(plate["at"][0], 1.5, delta=0.05)
        self.assertEqual(narrow["angle"], 90)                        # upright on a narrow one
        self.assertLess(small["height"], 0.09)                       # smaller letters where there is no room, but not when their size is given
        self.assertIn("does not fit", no)
        self.assertIn("no flat face", ball)

    @unittest.skipUnless(made.build_python(), "no Python with build123d here")
    def test_they_lie_on_the_part_s_surface_or_the_script_fails(self):
        code = """
import json, sys
sys.path.insert(0, sys.argv[1])
import build123d, mill
from pathlib import Path
def run(text):
    mill.reset()
    ns = {}
    for m in (build123d, mill):
        ns.update({k: getattr(m, k) for k in m.__all__})
    before = dict(ns)
    try:
        exec(text, ns)
        return mill.collect({k: v for k, v in ns.items() if before.get(k) is not v})
    except ValueError as e:
        return str(e)
plate = 'units("inch")\\npart = Box(4, 3, 0.5)\\npart -= Pos(1, 0, 0.25) * Box(1.2, 1.2, 0.2)\\npart -= Pos(-1, 0, 0) * Cylinder(0.2, 1)\\n'
out = [run(plate + t) for t in json.load(sys.stdin)]
for name in sys.argv[2:]:
    out.append(run(Path(name).read_text(encoding="utf-8")))
print(json.dumps([r if isinstance(r, str) else {"volume": r["volume"], "engravings": r["engravings"]} for r in out]))
"""
        texts = ['engrave("PN 7", at=(0, 1))', 'part -= engrave("PN 7", at=(1, 0), z=0.15)', 'engrave("PN 7", at=(1, 0))', 'engrave("PN 7", at=(-1, 0))', 'engrave("PN 7", at=(1.95, 1))',
                 'engrave("PN 7", at=(1, 1), face="-Z")', 'engrave("PN 7", at=(0, -1.5, 0), face="-Y")', 'engrave("PN 7", at=(0, -1, 0), face="-Y")', 'engrave_lines([[(-1.5, 0), (1.5, 0)]], at=(0, 0.3))']
        r = subprocess.run([made.build_python(), "-c", code, str(folders.REPO / "planner/python"), str(folders.REPO / "tests/test-data/parts-in-python/part_engrave.py"), str(folders.REPO / "tests/test-data/parts-in-python/part_engrave_mm.py")], input=json.dumps(texts), capture_output=True, text=True, env=made.clean_env(), check=True)
        got = json.loads(r.stdout.splitlines()[-1])
        self.assertEqual([isinstance(g, dict) for g in got], [True, True, False, False, False, True, True, False, False, True, True], [g if isinstance(g, str) else "" for g in got])
        self.assertAlmostEqual(got[0]["engravings"][0]["z"], 0.25)              # the part's top, without being told
        self.assertAlmostEqual(got[1]["engravings"][0]["z"], 0.15)
        self.assertEqual(got[0]["volume"], got[1]["volume"])                    # the shape stays as it is
        self.assertIn('"PN 7" is not on the part\'s surface', got[2])
        self.assertIn("The face there is at Z0.15: give it z=0.15", got[2])
        self.assertIn("Move it", got[3])
        self.assertIn("The face there is at Y-1.5", got[7])
        self.assertIn("The 1 line to engrave", got[8])
        # from below it reads from left to right too, and is turned with the part
        box = font.box_of(got[5]["engravings"][0]["strokes"])
        self.assertAlmostEqual((box[0] + box[2]) / 2, 1)
        self.assertAlmostEqual((box[1] + box[3]) / 2, -1)
        # the fixtures are what their scripts give
        for name, g in zip(("part_engrave", "part_engrave_mm"), got[-2:]):
            kept = json.loads((folders.FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
            self.assertEqual(kept["engravings"], g["engravings"], name)


class ListOfFeatures(unittest.TestCase):
    """the assistant's part_spec: "engrave PN 1042 on top\""""
    MARK = {"type": "engrave", "text": "PN 1042", "at": [2, 1.5]}

    def make(self, *features: dict, tools=TOOLS, **more) -> dict:
        import cad_cam_engine as engine
        spec = {"name": "TAG", "units": "inch", "material": "6061", "stock": {"x": 4, "y": 3, "z": 0.75}, "features": list(features), **more}
        return engine.compile_spec_to_dp(spec, tools)

    def wrong(self, *features: dict, **more) -> str:
        with self.assertRaises(ValueError) as e:
            self.make(*features, **more)
        return str(e.exception)

    def test_it_is_cut_on_the_finished_surface_and_said_to_the_page(self):
        import part_features
        import server
        res = self.make({"type": "pocket", "center": [1, 1], "size": [1, 1], "r": 0.25, "depth": 0.3}, {"type": "face", "depth": 0.05}, self.MARK)
        self.assertTrue(res["ok"], res["errors"])
        self.assertEqual(res["tools_used"][-1], 4)                              # last, with the 90 degree one: 0.010 wide
        text = res["dp_text"][res["dp_text"].index("T4$"):]
        self.assertIn("Z-0.055F", text)
        self.assertIn("(2)", text)                                              # its bows are arcs
        self.assertIn("lines 0.01 in wide", " ".join(res["warnings"]))
        page = server.assistant_script({"script": res["script"], "units": "inch"})
        self.assertIn("engrave('PN 1042', at=(2.0000, 1.5000), height=0.1250, depth=0.0050, angle=0, align='center', z=-0.0500)", page)
        self.assertIn("part = build_part()\nengravings()\nsetup(\"top\")", page)
        self.assertNotIn("engravings()\n", server.assistant_script({"script": self.make({"type": "face", "depth": 0.05})["script"], "units": "inch"}))
        # and its list can be changed and read again
        norm = {**res["part_spec"], "features": part_features.plain(part_features.read(res["part_spec"], TOOLS))}
        mark = norm["features"][-1]
        self.assertEqual({k: mark[k] for k in ("type", "text", "height", "depth", "at")}, {"type": "engrave", "text": "PN 1042", "height": 0.125, "depth": 0.005, "at": [[2, 1.5]]})
        again = self.make(*norm["features"][:-1], {**mark, "text": "PN 1043", "height": 0.1, "depth": 0.004})
        self.assertIn("engrave('PN 1043'", again["script"])
        self.assertIn("Z-0.054F", again["dp_text"])

    def test_what_is_refused_and_why(self):
        for words, features, more in (
                ("there is a hole", ({"type": "hole", "at": [[2, 1.5]], "dia": 0.25, "depth": "through"}, self.MARK), {}),
                ("there is an edge", ({"type": "step", "sides": ["left"], "width": 2, "depth": 0.1}, self.MARK), {}),
                ("over the edge of the block", ({**self.MARK, "at": [0.1, 1]},), {}),
                ("no single-line letter for @", ({**self.MARK, "text": "PN@"},), {}),
                ("at missing", ({"type": "engrave", "text": "A"},), {}),
                ("how deep the letters go", ({**self.MARK, "depth": "through"},), {}),
                ("does not know 'font'", ({**self.MARK, "font": "Arial"},), {}),
                ("need an engraving tool", (self.MARK,), {"tools": [t for t in TOOLS if t["tool"] not in (4, 5)]}),
                ("leave no tool in the table room", ({"type": "slot", "from": [1, 1.5], "to": [3, 1.5], "width": 0.2, "depth": 0.4}, self.MARK), {"tools": [*TOOLS, {"tool": 7, "diameter": 0.1875, "comment": "3/16 end mill"}]})):
            with self.subTest(words):
                self.assertIn(words, self.wrong(*features, **more))

    def test_the_same_tool_as_the_page_s_planner_takes(self):
        jobs, want = [], []
        for h in (0.06, 0.1, 0.125, 0.25):
            spec = self.make({**self.MARK, "height": h})
            want.append(spec["tools_used"][-1])
            strokes = font.placed(font.strokes_of("PN 1042", h), (2, 1.5))
            low, high = [[(0, 0, z), (4, 0, z), (4, 3, z), (0, 3, z)] for z in (-0.75, 0)]
            sides = [high, low[::-1], *([low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]] for i in range(4))]
            part = {"units": "inch", "bounds": {"min": [0, 0, -0.75], "max": [4, 3, 0]}, "faces": [{"type": "PLANE", "v": 4, "t": 2}] * 6, "verts": [v for q in sides for p in q for v in p], "tris": [0, 1, 2, 0, 2, 3] * 6, "edges": [],
                    "threads": [], "reams": [], "setups": [{"name": "top", "face": "+Z", "origin": "model"}], "holding": [], "notes": [],
                    "engravings": [{"text": "PN 1042", "kind": "text", "face": "+Z", "z": 0, "height": h, "depth": 0.005, "wide": font.WIDE * h, "strokes": strokes}]}
            jobs.append({"part": part, "options": {"tools": TOOLS, "out": "ngc"}})
        if not Path(made.NODE).exists():
            self.skipTest("no node here")
        r = subprocess.run([made.NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True)
        got = json.loads(r.stdout)
        self.assertEqual([m["errors"] for m in got], [[]] * 4)
        self.assertEqual([m["tools"][-1] for m in got], want)
        self.assertEqual(want[0], 5)


def away(p: list, a: list, b: list) -> float:
    """how far a point is from a straight piece, in all three axes"""
    d = [v - u for u, v in zip(a, b)]
    t = max(0.0, min(1.0, sum((q - u) * v for q, u, v in zip(p, a, d)) / (sum(v * v for v in d) or 1)))
    return math.dist(p, [u + t * v for u, v in zip(a, d)])


class Near:
    """straight pieces (from, to, ...), to be asked for by place"""
    CELL = 0.05

    def __init__(self, all_of_them):
        self.cells: dict = {}
        for q in all_of_them:
            spans = [range(math.floor((min(q[0][i], q[1][i]) - 0.001) / self.CELL), math.floor((max(q[0][i], q[1][i]) + 0.001) / self.CELL) + 1) for i in (0, 1)]
            for i in spans[0]:
                for j in spans[1]:
                    self.cells.setdefault((i, j), []).append(q)

    def at(self, x: float, y: float) -> list:
        return self.cells.get((math.floor(x / self.CELL), math.floor(y / self.CELL)), [])


@unittest.skipUnless(Path(made.NODE).exists() and canon_moves.available(), "no node or no LinuxCNC interpreter here")
class OnTheMachine(unittest.TestCase):
    def test_the_programs_cut_the_strokes_and_nothing_else(self):
        """G-code and conversational, inch and mm, from both sides: every place of a stroke is cut, as deep as declared; the
        tool is in the metal nowhere else, and never at rapid."""
        jobs, wants = [], []
        for name in ("part_engrave", "part_engrave_mm"):
            part = json.loads((folders.FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
            k, box = 1 / 25.4 if part["units"] == "mm" else 1, part["bounds"]
            for s in part["setups"]:
                zero = (0, 0, 0) if s["origin"] == "model" else (box["min"][0], box["min"][1], box["max"][2]) if s["face"] == "+Z" else (box["min"][0], -box["max"][1], -box["min"][2])
                want = [([((x - zero[0]) * k, (y - zero[1]) * k) for x, y in font.outline(q, 6, 0.02 / k)], (e["z"] - zero[2]) * k, e["depth"] * k) for e in part["engravings"] if e["face"] == s["face"] for q in e["strokes"]]
                for out in ("ngc", "dp"):
                    # (nothing else in these parts is cut with the engraving tool: the chamfer gets one of its own)
                    jobs.append({"part": part, "options": {"tools": [{**t, "comment": "[CHAMFER 90] countersink"} if t["tool"] == 4 else t for t in TOOLS], "out": out, "setup": s["name"]}})
                    wants.append((f"{name} {s['name']} {out}", want))
        r = subprocess.run([made.NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True)
        for m, (name, want) in zip(json.loads(r.stdout), wants):
            self.assertEqual(m["errors"], [], name)
            moves = [q for q in made.canon(m) if q["tool"] == 5]
            self.assertGreater(len(moves), 30, name)
            feeds = Near((q["start"], q["end"]) for q in moves if q["type"] == "feed")
            for pts, z, deep in want:
                for x, y in pts:
                    self.assertLess(min((away([x, y, z - deep], a, b) for a, b in feeds.at(x, y)), default=9), 4e-4, f"{name}: X{x:.4f} Y{y:.4f} Z{z - deep:.4f} is not cut")
            faces = {round(z, 5) for _pts, z, _deep in want}
            strokes = Near(([*a, 0], [*b, 0], z, deep) for pts, z, deep in want for a, b in zip(pts, pts[1:]))
            for q in moves:
                a, b = q["start"], q["end"]
                if min(a[2], b[2]) >= max(faces) - 1e-9:
                    continue
                for i in range(5):
                    p = [u + (v - u) * i / 4 for u, v in zip(a, b)]
                    here = strokes.at(p[0], p[1])
                    face = next((z for u, v, z, _d in here if away([p[0], p[1], 0], u, v) < 6e-4), None)
                    if q["type"] == "rapid" and not (a[:2] == b[:2] and b[2] > a[2]):         # (up from the end of a stroke)
                        self.assertGreater(p[2], min(faces) + 0.019, f"{name}: a rapid at {p}")
                    elif face is None:
                        self.assertGreater(p[2], min(faces) + 0.019, f"{name}: off the strokes at {p}")
                    else:
                        self.assertTrue(any(away([p[0], p[1], 0], u, v) < 6e-4 and p[2] > z - d - 1e-5 for u, v, z, d in here), f"{name}: too deep at {p}")


if __name__ == "__main__":
    unittest.main()
