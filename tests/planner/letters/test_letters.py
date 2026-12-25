#!/usr/bin/env python3
"""Texts carved in the letters of a font: carve_text() of planner/python/mill.py and planner/python/sign_text.py. The page (planner/letters/sign_text.js) and a
part's Python lay a text out the same; the outlines are the font's; and the programs run through LinuxCNC's interpreter: every move of
the V tool is held against the letters as the page's own reader of fonts has them. The programs are only tried with build123d, node and
the interpreter there."""
from __future__ import annotations

import json
import math
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm
import test_svg

import mill  # noqa: E402
import sign_text  # noqa: E402

TEXTS = ["ALOHA", "Ka\u02bba\u02bbawa\nM\u0101noa & H\u0101na", "AVATAR 0123", "a\u0304 \u00c5 \u00f1 @%\u20ac \u00bd", "  Two  \n\n lines "]
# texts -> where the page has their letters, and their outlines as short straight pieces, by the page's own reading of the font
PAGE = """
import fs from 'node:fs';
const [, , web] = process.argv, { fontCalled, placeLetters, keepLetters, openFont } = await import(web + '/planner/letters/sign_text.js'), { linesOf } = await import(web + '/planner/letters/font_ttf.js');
const own = openFont(fs.readFileSync(web + '/tests/test-data/letters.ttf'));
fs.writeFileSync(1, JSON.stringify(JSON.parse(fs.readFileSync(0).toString()).map(({ text, font }) => {
  const f = font === 'own' ? keepLetters(own, [text]) : fontCalled(font), { letters } = placeLetters(text, f), pieces = [];
  for (const q of letters) for (const l of linesOf(q.path)) { let a = l.at; const put = (b) => { pieces.push([a[0] + q.x, a[1] + q.y, b[0] + q.x, b[1] + q.y].map((v) => v / f.cap)); a = b; }; for (const p of l.to) { if (p.length < 4) { put(p); continue; } const s = a; for (let i = 1; i <= 24; i++) { const t = i / 24; put([0, 1].map((k) => (1 - t) ** 2 * s[k] + 2 * t * (1 - t) * p[k] + t * t * p[2 + k])); } } }
  return { letters: letters.map((q) => [q.sign, q.x, q.y]), pieces, own: font === 'own' ? f : null };
})));
"""


def on_page(jobs: list) -> list:
    with tempfile.TemporaryDirectory() as tmp:
        f = Path(tmp) / "page.mjs"
        f.write_text(PAGE, encoding="utf-8")
        r = subprocess.run([tm.NODE, str(f), str(folders.REPO)], input=json.dumps(jobs), capture_output=True, text=True, check=False)
    if r.returncode:
        raise AssertionError(r.stderr[-900:])
    return json.loads(r.stdout)


class Letters(unittest.TestCase):
    def setUp(self):
        mill.reset()
        mill.units("inch")

    @unittest.skipUnless(Path(tm.NODE).exists(), "no node")
    def test_the_page_and_the_python_lay_a_text_out_the_same(self):
        jobs = [{"text": t, "font": f} for t in TEXTS for f in ("Sans", "Serif")] + [{"text": "AV Ho\u0101 To", "font": "own"}]
        for job, page in zip(jobs, on_page(jobs), strict=True):
            font = page["own"] or sign_text.font_of(job["font"])
            here = sign_text.placed(job["text"], font)
            self.assertEqual([q[0] for q in here], [q[0] for q in page["letters"]])
            for a, b in zip(here, page["letters"]):
                self.assertAlmostEqual(a[1], b[1], 6)
                self.assertAlmostEqual(a[2], b[2], 6)
            # and what is cut lies on the font's own outline
            import numpy as np
            seg = np.array(page["pieces"], float)
            pts = np.array([p for s in sign_text.strokes_of(job["text"], 1.0, "center", font, 0.0002, mill._fit) for p in sign_text._ring(s)])
            u, d = seg[:, 2:] - seg[:, :2], pts[:, None] - seg[None, :, :2]
            t = np.clip((d * u).sum(2) / np.maximum((u * u).sum(1), 1e-18), 0, 1)
            self.assertLess(float(np.hypot(*np.moveaxis(d - t[..., None] * u, 2, 0)).min(1).max()), 0.0006, job)

    def test_what_is_said_of_a_text_that_cant_be(self):
        for words, call in (("no letter for \u4e2d \u6587", lambda: mill.carve_text("\u4e2dA\u6587", at=(0, 0))), ('no font "Comic"', lambda: mill.carve_text("A", at=(0, 0), font="Comic")), ("no text", lambda: mill.carve_text(" \n ", at=(0, 0))),
                            ("too small", lambda: mill.carve_text("A", at=(0, 0), height=0.02)), ("too long", lambda: mill.carve_text("A" * 300, at=(0, 0))), ("Give at=", lambda: mill.carve_text("A", angle=5)), ("align is", lambda: mill.carve_text("A", at=(0, 0), align="top")),
                            ("no letter for x\u0304", lambda: mill.carve_text("Ax\u0304", at=(0, 0))), ("can't be laid out", lambda: mill.carve_text("\u05e9\u05dc\u05d5\u05dd", at=(0, 0))),
                            ("own_font() takes", lambda: mill.own_font({"letters": 5}))):
            with self.assertRaises(ValueError) as e:
                call()
            self.assertIn(words, str(e.exception))
        self.assertEqual(mill._s.marks, [])
        mill.carve_text(1042, at=(0, 0))
        mark = mill._s.marks[0]
        self.assertEqual((mark["text"], mark["kind"], mark["height"], mark["depth"], len(mark["strokes"])), ('"1042"', "carve", 0.5, 0.125, 6))

    def test_lines_that_lie_in_one_another(self):
        ring = lambda r, way: [[r * math.cos(way * i * math.pi / 8), r * math.sin(way * i * math.pi / 8)] for i in range(17)]                   # noqa: E731
        self.assertEqual(len(sign_text._shape("x", [ring(3, 1), ring(2, -1), ring(1, 1)])[0]), 3)          # a hole, and something in it
        self.assertEqual(len(sign_text._shape("x", [ring(3, 1), ring(2, 1)])[0]), 1)                      # the same way round: all of it is filled
        self.assertTrue(sign_text._shape("x", [ring(3, 1), [[x + 2, y] for x, y in ring(3, 1)]])[1])      # two that cross
        square = lambda x: [[x, 0], [x + 2, 0], [x + 2, 1], [x, 1], [x, 0]]                                                                    # noqa: E731
        self.assertTrue(sign_text._shape("x", [square(0), square(1)])[1] and not sign_text._shape("x", [square(0), square(3)])[1])      # the feet of two letters, one over the other's end

    def test_outlines_that_cross_themselves(self):
        area = lambda strokes: sum(sign_text._area(sign_text._ring(s)) for s in strokes)                                                     # noqa: E731
        # two triangles that touch in a point, wherever they go round; a loop on a side of a square, which fills nothing new; a round one with a bar across, drawn in one go
        bow = sign_text._shape("x", [[[0, 0], [2, 2], [2, 0], [0, 2], [0, 0]]])
        self.assertEqual((len(bow[0]), bow[1]), (2, False))
        self.assertAlmostEqual(area(bow[0]), 2, 9)
        loop = sign_text._untangled([[[0, 0], [4, 0], [4, 4], [2, 4], [2, 1], [3, 1], [3, 4], [0, 4], [0, 0]]])
        self.assertEqual(len(loop), 1)
        self.assertAlmostEqual(area(loop), 16, 9)
        ring = [[2, 0], [0, 2, 0, 0, 1], [-2, 0, 0, 0, 1], [0, -2, 0, 0, 1], [2, 0, 0, 0, 1]]
        inner = [[1, 0.5], [-3, 0.5], [-3, -0.5], [1, -0.5], [1, 0.5]]                                  # (a bar that stands out to the left)
        both = sign_text._untangled([ring, inner])
        self.assertEqual(len(both), 1)
        self.assertTrue(any(len(p) == 5 for p in both[0]))
        self.assertAlmostEqual(min(p[0] for p in both[0]), -3, 9)
        hole = sign_text._untangled([ring, [p[:] for p in inner[::-1]]])                                  # (the other way round: it takes away)
        self.assertAlmostEqual(area(both) - area(hole), 2.95, delta=0.05)
        self.assertTrue(all(not sign_text._crossed(r, r) for q in (bow[0], loop, both, hole) for r in map(sign_text._ring, q)))
        # what can't be made out is refused by the letter's name
        was = sign_text._untangled
        self.addCleanup(setattr, sign_text, "_untangled", was)
        sign_text._untangled = lambda _s: []
        with self.assertRaisesRegex(ValueError, "letter x crosses itself"):
            sign_text._shape("x", [[[0, 0], [2, 2], [2, 0], [0, 2], [0, 0]]])


@unittest.skipUnless(tm.canon_moves.available() and Path(tm.NODE).exists() and tm.build_python(), "no build123d, node or LinuxCNC interpreter")
class Cut(unittest.TestCase):
    def test_every_move_keeps_to_the_letters(self):
        plate = 'from build123d import *\nfrom mill import *\nunits("inch")\npart = extrude(Rectangle(5, 2, align=Align.MIN), -0.5)\n'
        jobs = [{"text": "M\u0101noa\n\u02bb\u0100ina 8", "font": "Serif"}, {"text": "R&D", "font": "Sans"}, {"text": "AV Ho\u0101", "font": "own"}, {"text": "R\u014d%8", "font": "Serif"}]
        pages = on_page(jobs)
        own = json.dumps(pages[2]["own"])
        scripts = {"two lines": (plate + 'carve_text("M\u0101noa\\n\u02bb\u0100ina 8", at=(2.5, 1), height=0.35, depth=0.06, font="Serif")\n', 0.35, 0.0),
                   "wide": (plate + 'part -= extrude(Pos(2.5, 1) * RectangleRounded(4.4, 1.6, 0.25), -0.125)\ncarve_text("R&D", at=(2.5, 1), height=1, depth=0.05, z=-0.125)\n', 1.0, -0.125),
                   "own": (plate + f'mine = own_font({own})\ncarve_text("AV Ho\u0101", at=(2.5, 1), height=0.4, depth=0.1, font=mine)\n', 0.4, 0.0)}
        h = test_svg.Drawn("test_letters_of_a_font_in_python")
        self.addCleanup(h.doCleanups)
        built = h.build({n: q[0] for n, q in scripts.items()} | {
            "room": plate + 'part -= Pos(1, 1) * Cylinder(0.3, 2)\ncarve_text("ALOHA")\n', "off": plate + 'carve_text("ALOHA", at=(0.5, 1), height=1)\n',
            "pocket": plate + 'part -= text_pocket("R\u014d%8", at=(2.5, 1), height=0.7, depth=0.2, font="Serif", angle=5)\n',
            # never through the part: less deep by itself, else it is said; a pocket from below counts, one beside the letters does not
            "thin": plate.replace("-0.5", "-0.05") + 'carve_text("BIG", at=(2.5, 1), height=1)\ncarve(Circle(0.3), at=(0.5, 1))\nengrave("PN 1", at=(4.5, 1))\n',
            "under": plate + 'part -= Pos(2.5, 1, -0.5) * Box(1, 1, 0.8)\ncarve_text("ALOHA", at=(2.5, 1), height=0.5, depth=0.12)\n',
            "beside": plate + 'part -= Pos(0.5, 1, -0.5) * Box(0.6, 1, 0.8)\ncarve_text("ALOHA", at=(3, 1), height=0.5, depth=0.12)\n',
            "bottom": plate.replace("-0.5", "-0.1") + 'carve_text("ALOHA", at=(2.5, 1), height=0.5, depth=0.11, face="-Z")\nsetup("bottom", "-Z")\n',
            "front": plate.replace("2, align", "0.1, align") + 'engrave("PN 1", at=(2.5, 0, -0.25), height=0.2, depth=0.11, face="-Y")\nsetup("front", "-Y")\n',
            "loose": plate + 'part -= text_pocket("OPEN", at=(2.5, 1), height=1, depth=0.5)\n', "through": plate + 'part -= text_pocket("LIT", at=(2.5, 1), height=1, depth=0.5)\n',
            "both": plate + 'carve_text("OO", at=(2.5, 1), height=0.5, font=own_font({"cap": 10, "letters": {"O": [6, "m0 0l10 0l0 10l-10 0zm2 2l0 6l6 0l0-6z"]}}))\n'})
        for (name, (_s, height, z)), page in zip(scripts.items(), pages):
            self.assertNotIn("error", built[name], name)
            built[name]["outline"] = [[2.5 + a * height, 1 + b * height, 2.5 + c * height, 1 + d * height, z] for a, b, c, d in page["pieces"]]
        # cut out with an end mill: what is gone is as much as the letters are big
        area = sum(a * d - b * c for a, b, c, d in pages[3]["pieces"]) / 2 * 0.7 ** 2
        self.assertAlmostEqual(built["pocket"]["volume"], 5 - abs(area) * 0.2, delta=0.0002)
        self.assertIn("is not on the part's surface", built["off"]["error"])
        self.assertIn("make it smaller", built["off"]["error"])
        room = built["room"]["part"]["engravings"][0]
        self.assertTrue(room["at"][0] > 2 and room["height"] == 0.5, room["at"])                    # it finds its place beside the hole
        self.assertEqual(len(built["both"]["part"]["engravings"][0]["strokes"]), 3)                 # two that run into one another: one outline, a hole in each
        self.assertEqual([q["depth"] for q in built["thin"]["part"]["engravings"]], [0.02, 0.02, 0.005])
        for name, metal in (("under", "0.1"), ("bottom", "0.1"), ("front", "0.1")):
            self.assertRegex(built[name].get("error", ""), f"the metal there is only {metal} thick: make the depth less", name)
        self.assertEqual(built["beside"]["part"]["engravings"][0]["depth"], 0.12)
        self.assertIn("the middle of an O, would come loose", built["loose"]["error"])
        self.assertEqual(built["through"]["solids"], 1)
        made = h.programs({n: built[n] for n in [*scripts, "pocket"]})
        for out in ("ngc", "dp"):                                                                   # cut out: LinuxCNC takes it, and nothing goes deeper than the letters
            self.assertEqual(made["pocket", out]["errors"], [])
            self.assertAlmostEqual(min(q["end"][2] for q in tm.canon(made["pocket", out]) if q["type"] == "feed"), -0.2, 4)
        for name in scripts:
            for out in ("ngc", "dp"):
                deep, way = h.holds(made[name, out], built[name], f"{name} {out}")
                self.assertGreater(way, 5, name)
                self.assertGreater(deep, 0.025, name)


if __name__ == "__main__":
    unittest.main()
