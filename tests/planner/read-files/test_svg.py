#!/usr/bin/env python3
"""Drawings of a drawing program (SVG) as the design, and shapes carved with a V tool. The page's own code reads them (planner/read-files/svg.js,
dxf_design.js) and writes the part script, real build123d builds it, and the programs run through LinuxCNC's interpreter: every
move of the V tool is held against the shapes' outlines as the CAD kernel has them. Skipped without build123d, node or the interpreter.
The service: an SVG is kept with its program as a DXF is."""
from __future__ import annotations

import base64
import json
import math
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server
import test_make_examples as tm

ROOT = folders.REPO
import mill  # noqa: E402
import stick_font  # noqa: E402

# files -> scripts, with what is asked filled in
READ = """
import fs from 'node:fs';
import { readDxf, dxfBehind, lacking, scriptOf, readAs } from '%s/page/new-part/next_dxf.js';
const out = {};
for (const [name, { file, thickness, ways = {}, how = null }] of Object.entries(JSON.parse(fs.readFileSync(0).toString()))) {
  const bytes = fs.readFileSync(file), d = { file: `${name}.svg`, ...readDxf(bytes) };
  if (how) readAs(d, how);
  if (thickness) d.asked.thickness = thickness;
  for (const [g, w] of Object.entries(ways)) d.asked.ways[g] = w;
  const script = scriptOf(d, 'corner');
  out[name] = { script, lacks: lacking(d), again: !!dxfBehind(bytes, script) };
}
fs.writeFileSync(1, JSON.stringify(out));
"""
# scripts -> the part, and the outlines of what is carved in it as the CAD kernel has them, in short straight pieces
BUILD = """
import json, math, sys
sys.path[:0] = sys.argv[1:2]
import build123d, mill
from build123d import Sketch
own, seen, out = mill.carve, [], {}
def carve(shapes, depth=None, leave=None, at=(0, 0), angle=0, z=None, face="+Z"):
    own(shapes, depth, leave, at, angle, z, face)
    s = Sketch() + mill._flat_faces(shapes, "carve")
    if leave is not None:
        s -= mill._flat_faces(leave, "leave")
    c, d = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    put = lambda p: [at[0] + c * p.X - d * p.Y, at[1] + d * p.X + c * p.Y]
    for e in s.edges():
        n = 1 if str(e.geom_type) == "GeomType.LINE" else max(6, math.ceil(e.length / (0.006 * mill._inch())))
        q = [put(e.position_at(i / n)) for i in range(n + 1)]
        seen.extend([*a, *b, z or 0] for a, b in zip(q, q[1:]))
mill.carve = carve
for name, script in json.load(sys.stdin).items():
    mill.reset(); seen.clear()
    ns = {k: getattr(m, k) for m in (build123d, mill) for k in m.__all__}
    try:
        exec(script, ns)
        out[name] = {"part": mill.collect(ns), "outline": list(seen), "solids": len(ns["part"].solids()), "volume": ns["part"].volume}
    except ValueError as e:
        out[name] = {"error": str(e)}
json.dump(out, sys.stdout)
"""
TOOLS = [{"tool": 1, "diameter": 0.5, "comment": "1/2 end mill"}, {"tool": 2, "diameter": 0.25, "comment": "1/4 end mill"}, {"tool": 3, "diameter": 0.125, "comment": "1/8 end mill"}, {"tool": 4, "diameter": 0.0625, "comment": "1/16 end mill"},
         {"tool": 5, "diameter": 0.257, "comment": "[DRILL 118] F drill"}, {"tool": 6, "diameter": 0.375, "comment": "[CHAMFER 90] 3/8 chamfer mill"}]
FONT = next((str(p) for p in (Path("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"), Path("/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf")) if p.exists()), "")


@unittest.skipUnless(tm.canon_moves.available() and Path(tm.NODE).exists() and tm.build_python(), "no build123d, node or LinuxCNC interpreter")
class Drawn(unittest.TestCase):
    def run_it(self, *cmd: str, data: object = None) -> dict:
        r = subprocess.run(cmd, input=json.dumps(data), capture_output=True, text=True, env=tm.clean_env(), check=False)
        self.assertEqual(r.returncode, 0, r.stderr[-900:])
        return json.loads(r.stdout)

    def read(self, jobs: dict) -> dict:
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "read.mjs").write_text(READ % ROOT, encoding="utf-8")
            got = self.run_it(tm.NODE, str(Path(tmp) / "read.mjs"), data=jobs)
        for name, q in got.items():
            self.assertEqual((q["lacks"], q["again"]), ([], True), name)
        return {name: q["script"] for name, q in got.items()}

    def build(self, scripts: dict) -> dict:
        return self.run_it(tm.build_python(), "-B", "-c", BUILD, str(folders.REPO / "planner/python"), data=scripts)

    def programs(self, built: dict) -> dict:
        helper = tm.MakeExamples("check")
        tm.MakeExamples.setUpClass()
        self.addCleanup(tm.MakeExamples.doClassCleanups)
        kinds = [(n, out) for n in built for out in ("ngc", "dp")]
        jobs = [{"part": built[n]["part"], "options": {"tools": TOOLS, "maxRpm": 6000, "out": out, "name": "P", "partial": True, "few": False}} for n, out in kinds]
        return dict(zip(kinds, helper.node(folders.REPO / "for-developers/make_program.mjs", jobs)))

    def holds(self, made: dict, built: dict, name: str) -> tuple[float, float]:
        """every move of the V tool: never wider at the face than there is room, never in a hurry in the metal -> (how deep it goes, how far it goes at feed)"""
        try:
            import numpy as np
        except ImportError:
            self.skipTest("needs numpy (build123d's Python has it)")
        part, k = built["part"], 1 / 25.4 if built["part"]["units"] == "mm" else 1
        lo, top = part["bounds"]["min"], part["bounds"]["max"][2]
        seg = (np.array(built["outline"], float) - [lo[0], lo[1], lo[0], lo[1], top]) * k
        self.assertEqual(made["errors"], [], name)
        deep = way = 0.0
        for s in tm.canon(made):
            if s["tool"] != 6:
                continue
            a, b = np.array(s["start"], float), np.array(s["end"], float)
            n = max(1, math.ceil(np.linalg.norm(b - a) / 0.01))
            face = seg[np.argmin(np.minimum(np.hypot(*(seg[:, :2] - b[:2]).T), np.hypot(*(seg[:, 2:4] - b[:2]).T))), 4]        # (of the shape it is at)
            if min(a[2], b[2]) > face - 1e-6:
                continue
            if s["type"] != "feed" and (a[:2] == b[:2]).all() and b[2] > a[2]:            # (straight up out of it)
                continue
            self.assertEqual(s["type"], "feed", (name, s))
            way += float(np.linalg.norm(b - a))
            p = a + (b - a) * np.linspace(0, 1, n + 1)[:, None]
            u, d = seg[:, 2:4] - seg[:, :2], p[:, None, :2] - seg[None, :, :2]
            t = np.clip((d * u).sum(2) / np.maximum((u * u).sum(1), 1e-18), 0, 1)
            room = np.hypot(*np.moveaxis(d - t[..., None] * u, 2, 0)).min(1)
            down = face - p[:, 2]                         # (90 degrees: as wide to each side as it is deep)
            self.assertLess(float((down - room)[down > 1e-6].max(initial=0)), 0.002, name)
            deep = max(deep, float(down.max()))
        return deep, way

    def test_a_logo_and_a_plate_from_a_drawing_program(self):
        files = {"emblem": {"file": str(folders.REPO / "tests/test-data/emblem.svg"), "thickness": "10"}, "bracket": {"file": str(folders.REPO / "tests/test-data/bracket.svg")},
                 "small": {"file": str(folders.REPO / "tests/test-data/emblem.svg"), "thickness": "0.5", "how": {"unit": "svgin", "outline": -2, "scale": 1.27}},
                 "carved": {"file": str(folders.REPO / "tests/test-data/bracket.svg"), "ways": {n: {"way": "carve", "depth": "0.1"} for n in ("pocket", "slot", "hole")}}}
        files["lines"] = {"file": str(folders.REPO / "tests/test-data/bracket.svg"), "ways": {n: {"way": "line", "depth": "0.005"} for n in ("pocket", "slot", "hole")}}
        built = self.build(self.read(files))
        lines = built.pop("lines")["part"]["engravings"]                                  # along their lines instead: an engraving as any other
        long = [2 * (1.5 + 1) - (8 - 2 * math.pi) * 0.1875, 2 * 0.75 + math.pi * 0.25, 4 * math.pi * 0.257]
        for mark, want in zip(lines, long, strict=True):
            points = [stick_font.outline(s, 2) for s in mark["strokes"]]
            self.assertAlmostEqual(sum(math.dist(a, b) for p in points for a, b in zip(p, p[1:])), want, 3)
        self.assertEqual({n: q["solids"] for n, q in built.items()}, {"emblem": 1, "bracket": 1, "small": 1, "carved": 1})
        self.assertAlmostEqual(built["emblem"]["volume"], 85 * 85 * 10, 3)                # the part itself does not show what is carved
        area = 3.75 * 2.25 - (4 - math.pi) * 0.0625 - (0.75 * 0.25 + math.pi * 0.125 ** 2) - 4 * math.pi * 0.1285 ** 2
        self.assertAlmostEqual(built["bracket"]["volume"], area * 0.375 - (1.5 - (4 - math.pi) * 0.1875 ** 2) * 0.25, 5)
        made = self.programs(built)
        for name, wide in (("emblem", 3 / 25.4), ("small", 0.125), ("carved", 0.1)):
            got = {out: self.holds(made[name, out], built[name], f"{name} {out}") for out in ("ngc", "dp")}
            self.assertAlmostEqual(got["ngc"][0], wide, 3)                                # the peak is wider than that is deep
            self.assertGreater(got["ngc"][1], 10)
            self.assertAlmostEqual(got["ngc"][1], got["dp"][1], delta=0.02 * got["ngc"][1])        # the same way in both kinds of program
        for out in ("ngc", "dp"):
            self.assertEqual([c for c in made["bracket", out]["cuts"] if c["tool"] == 6], [])

    @unittest.skipUnless(FONT, "no font to write with")
    def test_letters_of_a_font_in_python(self):
        plate = 'from build123d import *\nfrom mill import *\nunits("inch")\npart = extrude(Rectangle(4, 2, align=Align.MIN), -0.5)\n'
        built = self.build({"text": plate + f'carve(Text("A8 Bg", 0.9, font_path={FONT!r}), at=(2, 1), depth=0.09, angle=5)',
                            "floor": plate + f'part -= extrude(Pos(2, 1) * RectangleRounded(3.4, 1.4, 0.25), -0.125)\ncarve(Text("Ro", 0.8, font_path={FONT!r}), at=(2, 1), depth=0.06, z=-0.125)',
                            "over": plate + "carve([Pos(1.6, 1) * Circle(0.5), Pos(2.2, 1) * Circle(0.5)], depth=0.05)",
                            "beside": plate + "carve(Circle(0.5), at=(3.8, 1))", "hole": plate + "part -= Pos(2, 1) * Cylinder(0.2, 2)\ncarve(Rectangle(1, 0.1), at=(2, 1))", "nothing": plate + "carve([])", "solid": plate + "carve(Box(1, 1, 1))", "words": plate + 'carve("A8")'})
        self.assertIn("1 shape to carve is not on the part's surface", built["beside"]["error"])
        self.assertIn("is not on the part's surface", built["hole"]["error"])
        self.assertIn("no closed shape", built["nothing"]["error"])
        self.assertIn("must be flat", built["solid"]["error"])
        self.assertIn("not str", built["words"]["error"])
        self.assertEqual(len(built["over"]["part"]["engravings"][0]["strokes"]), 1)            # two that lie over one another are one shape
        good = {n: built[n] for n in ("text", "floor", "over")}
        made = self.programs(good)
        for name, q in good.items():
            for out in ("ngc", "dp"):
                deep, way = self.holds(made[name, out], q, f"{name} {out}")
                self.assertGreater(way, 3, name)
                self.assertGreater(deep, 0.045, name)


class Kept(unittest.TestCase):
    """The service: the drawing is kept with its program, and goes where the program goes."""
    FILE = b'<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="1in" height="1in"><rect width="9" height="9"/></svg>\n'
    NGC = "G20\nT1 M6 G43 H1\nS1000 M3\nG0 Z0.1\nG1 Z-0.1 F5\nM30\n"
    SCRIPT = f"{server.FROM_SVG} logo.svg\npart = Box(1, 1, 1)\n"

    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.folder = Path(d.name)
        self.app = server.WebConsole(server.make_backend(demo=True, program_dir=self.folder))
        self.addCleanup(self.app.stop)

    def make(self, name="PART1", script=SCRIPT, **files):
        sent = {kind: {"name": n, "data": base64.b64encode(body).decode()} for kind, (n, body) in files.items()}
        return self.app.set_part({"title": self.app.part_dict()["title"], "script": script, "setup": "top", "cam": {}, **sent,
                                  "make": {"name": name, "kind": "ngc", "text": self.NGC, "units": "inch", "overwrite": True, "stock": {"min": [0, 0, -1], "max": [2, 2, 0]}}})

    def test_kept_listed_and_taken_along(self):
        r = self.make(svg=("../My logo.SVG", self.FILE))
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual((r["part"]["svg"]["name"], r["part"]["dxf"], self.app.part_drawing("svg")), ("My logo.SVG", None, self.FILE))
        item = next(i for i in self.app.catalog_list()["items"] if i["name"] == "PART1.ngc")
        self.assertEqual((item["origin"]["from"], item["origin"]["svg"]), (["svg"], "My logo.SVG"))
        self.assertTrue(self.make("PART2")["ok"])                    # the same part with other sizes takes it along, another part doesn't
        self.assertEqual((self.folder / "PART2.cad.svg").read_bytes(), self.FILE)
        self.assertTrue(self.make("PART3", script="part = Box(1, 1, 1)")["ok"])
        self.assertFalse((self.folder / "PART3.cad.svg").exists())
        self.assertTrue(self.make(dxf=("a.dxf", b"0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n"))["ok"])        # one drawing a program
        self.assertEqual(sorted(p.name for p in self.folder.glob("PART1.cad.*")), ["PART1.cad.dxf", "PART1.cad.json"])

    def test_a_long_one_is_kept_too(self):
        long = "# (1, 2, 3, 4),\n" * 60_000
        self.assertTrue(self.make(script=self.SCRIPT + long, svg=("x.svg", self.FILE))["ok"])
        self.assertFalse(self.make(script=self.SCRIPT + long * 2, svg=("x.svg", self.FILE))["ok"])
        self.assertFalse(self.make(script="part = Box(1, 1, 1)\n" + long)["ok"])                 # somebody's own Python is not that long

    def test_no_browser_opens_it_as_a_page_of_the_console(self):
        self.assertTrue(self.make(svg=("x.svg", self.FILE))["ok"])
        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.app))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        with urllib.request.urlopen(f"http://127.0.0.1:{srv.server_port}/api/part/svg", timeout=5) as r:
            self.assertEqual((r.headers["Content-Type"], r.read()), ("application/octet-stream", self.FILE))

    def test_what_is_no_svg(self):
        for body in (b"", b"<html></html>", b"0\nSECTION\n", b"\x1f\x8b\x08" + self.FILE):
            r = self.make("BAD", svg=("x.svg", body.replace(b"<svg ", b"<sgv ")))
            self.assertEqual((r["ok"], r["message"]), (False, "x.svg is not a SVG file"))
        self.assertTrue(self.make(svg=("x.svg", self.FILE.decode().encode("utf-16")))["ok"])


class CarveCalls(unittest.TestCase):
    def test_what_can_be_wrong_with_the_call(self):
        mill.reset()
        for words, call in (("not str", lambda: mill.carve("A")), ("no closed shape", lambda: mill.carve([])), ("not int", lambda: mill.carve(3))):
            with self.assertRaises(ValueError) as e:
                call()
            self.assertIn(words, str(e.exception))
        self.assertEqual(mill._s.marks, [])


if __name__ == "__main__":
    unittest.main()
