#!/usr/bin/env python3
"""Flat drawings (DXF) as the design. tests/test-data/flat_drawings.py draws plates with known answers in every version and manner
of DXF; they are read and written as a part script by the page's own code (planner/read-files/dxf.js, dxf_design.js), built in real
build123d, and their volume and holes held against what was drawn. Then a program is made of each and run through LinuxCNC's
interpreter. Skipped without build123d (it brings ezdxf), node or LinuxCNC's interpreter.
DXF_DRAWINGS=160 takes that many of them (default 20)."""
from __future__ import annotations

import base64
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server
import test_make_examples as tm

ROOT = folders.REPO
COUNT = int(os.environ.get("DXF_DRAWINGS", "20"))

# drawing -> script, with what is asked filled in from the answers
SCRIPTS = """
import fs from 'node:fs';
import { readDxf, dxfBehind, lacking, scriptOf, readAs } from '%s/page/new-part/next_dxf.js';
const dir = process.argv[2], answers = JSON.parse(fs.readFileSync(`${dir}/answers.json`).toString()), out = {};
for (const [name, a] of Object.entries(answers)) {
  const bytes = fs.readFileSync(`${dir}/${name}.dxf`), d = { file: `${name}.dxf`, ...readDxf(bytes) }, wrong = [];
  const said = [d.units, d.asked.thickness];
  if (d.units !== a.units) readAs(d, { unit: a.units, turn: null, outline: null });
  d.asked.thickness = a.thickness;
  for (const s of a.sets) {
    const g = d.plate.groups.find((q) => q.kind === s.kind && q.label.includes(s.has) && !d.asked.ways[q.name].depth);
    if (g) d.asked.ways[g.name] = { way: 'depth', depth: s.depth }; else wrong.push(`no ${s.kind} ${s.has}`);
  }
  wrong.push(...lacking(d));
  const script = scriptOf(d, 'corner');
  if (!dxfBehind(bytes, script)) wrong.push('it is not read again from its script');
  out[name] = { said, wrong, script };
}
fs.writeFileSync(1, JSON.stringify(out));
"""
# the scripts in build123d: what the page's Python makes of them, and how many round holes there are
BUILD = """
import collections, json, sys
sys.path[:0] = sys.argv[1:2]
import build123d, mill
out = {}
for name, q in json.load(sys.stdin).items():
    mill.reset()
    ns = {k: getattr(m, k) for m in (build123d, mill) for k in m.__all__}
    exec(q["script"], ns)
    part, turn = ns["part"], collections.defaultdict(float)
    for f in part.faces():
        c = mill._cylinder(f)
        if c and c[3]:
            b = f.bounding_box()
            turn[round(c[1][0], 3), round(c[1][1], 3), round(c[0], 4)] += f.area / c[0] / (b.max.Z - b.min.Z)
    out[name] = {**mill.collect({"part": part}), "edges": [], "holes": len({k[:2] for k, w in turn.items() if w > 6.2}), "solids": len(part.solids()), "valid": bool(part.is_valid)}
json.dump(out, sys.stdout)
"""


@unittest.skipUnless(tm.canon_moves.available() and Path(tm.NODE).exists() and tm.build_python(), "no build123d, node or LinuxCNC interpreter")
class FlatDrawings(unittest.TestCase):
    def run_it(self, *cmd: str, data: object = None) -> str:
        r = subprocess.run(cmd, input=json.dumps(data), capture_output=True, text=True, env=tm.clean_env(), check=False)
        self.assertEqual(r.returncode, 0, r.stderr[-900:])
        return r.stdout

    def test_what_is_drawn_is_built_and_cut(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.run_it(tm.build_python(), "-B", str(folders.REPO / "tests/test-data/flat_drawings.py"), tmp, str(COUNT))
            answers = json.loads((Path(tmp) / "answers.json").read_text(encoding="utf-8"))
            (Path(tmp) / "scripts.mjs").write_text(SCRIPTS % ROOT, encoding="utf-8")
            read = json.loads(self.run_it(tm.NODE, str(Path(tmp) / "scripts.mjs"), tmp))
            built = json.loads(self.run_it(tm.build_python(), "-B", "-c", BUILD, str(folders.REPO / "planner/python"), data=read))
        self.assertEqual(len(built), COUNT)
        for name, a in answers.items():
            got, k = built[name], 25.4 ** 3 if a["units"] == "mm" else 1
            with self.subTest(name):
                self.assertEqual(read[name]["wrong"], [])
                if a["says"]:
                    self.assertEqual(read[name]["said"][0], a["units"])
                self.assertLess(abs(got["volume"] - a["volume"]), max(2e-4 * a["volume"], 2e-4 * k), (got["volume"], a["volume"]))
                self.assertEqual((got["holes"], got["solids"], got["valid"], got["units"]), (a["holes"], 1, True, a["units"]))
        helper = tm.MakeExamples("check")
        tm.MakeExamples.setUpClass()
        self.addCleanup(tm.MakeExamples.doClassCleanups)
        names = list(built)[:20]
        # (without a cutter in the table that gets into every corner: what it leaves there is no fault here)
        jobs = [{"part": built[n], "options": {"tools": [{k: t[k] for k in ("tool", "diameter", "comment")} for t in helper.tools], "maxRpm": 6000, "out": out, "name": "P", "partial": True}} for n in names for out in ("dp", "ngc")]
        for (name, out), m in zip(((n, o) for n in names for o in ("dp", "ngc")), helper.node(folders.REPO / "for-developers/make_program.mjs", jobs)):
            with self.subTest(name, out=out):
                self.assertEqual(m["errors"], [])
                self.assertFalse([w for w in m["warnings"] if "Not made: OUTLINE" in w or "Not made: FINISH" in w])
                cuts = [s for s in tm.canon(m) if s["type"] == "feed"]
                deep = min(s["end"][2] for s in cuts)
                self.assertTrue(-float(built[name]["bounds"]["max"][2] - built[name]["bounds"]["min"][2]) / (25.4 if answers[name]["units"] == "mm" else 1) - 0.35 < deep < 0, deep)


class DxfWithAProgram(unittest.TestCase):
    """The service: the drawing is kept with its program and goes where the program goes, as a STEP file does."""
    FILE = b"0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n8\n0\n10\n0\n20\n0\n40\n1\n0\nENDSEC\n0\nEOF\n"
    STEP = b"ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n"
    NGC = "G20\nT1 M6 G43 H1\nS1000 M3\nG0 Z0.1\nG1 Z-0.1 F5\nM30\n"
    SCRIPT = f"{server.FROM_DXF} plate.dxf\npart = Box(1, 1, 1)\n"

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

    def test_made_loaded_listed_and_deleted_together(self):
        r = self.make(dxf=("../My plate.DXF", self.FILE))
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual((r["part"]["dxf"]["name"], r["part"]["step"], self.app.part_drawing("dxf"), self.app.part_drawing("step")), ("My plate.DXF", None, self.FILE, None))
        item = next(i for i in self.app.catalog_list()["items"] if i["name"] == "PART1.ngc")
        self.assertEqual((item["origin"]["from"], item["origin"]["dxf"], item["origin"]["step"]), (["dxf"], "My plate.DXF", ""))
        self.assertTrue(self.make("PART2")["ok"])                    # the same part with other sizes takes the drawing along
        self.assertEqual((self.folder / "PART2.cad.dxf").read_bytes(), self.FILE)
        self.assertTrue(self.make("PART3", script="part = Box(1, 1, 1)")["ok"])      # another part doesn't
        self.assertFalse((self.folder / "PART3.cad.dxf").exists())
        self.assertTrue(self.app.catalog_action({"action": "delete", "name": "PART1.ngc"})["ok"])
        self.assertEqual(((self.folder / "PART1.cad.dxf").exists(), (self.folder / ".deleted" / "PART1.cad.dxf").is_file()), (False, True))

    def test_a_program_has_one_drawing(self):
        self.assertTrue(self.make(dxf=("a.dxf", self.FILE))["ok"])
        self.assertTrue(self.make(script="part = step()", step=("a.step", self.STEP))["ok"])
        self.assertEqual(sorted(p.name for p in self.folder.glob("PART1.cad.*")), ["PART1.cad.json", "PART1.cad.step"])
        self.assertTrue(self.make(dxf=("a.dxf", self.FILE))["ok"])
        self.assertEqual(sorted(p.name for p in self.folder.glob("PART1.cad.*")), ["PART1.cad.dxf", "PART1.cad.json"])
        title = self.app.part_dict()["title"]
        self.assertTrue(self.app.set_part({"title": title, "script": self.SCRIPT + "# mine\n", "setup": ""})["ok"])      # saved from its page: it stays
        self.assertEqual(self.app.program_dict()["origin"]["from"], ["dxf"])
        self.assertTrue(self.app.set_part({"title": title, "script": "", "setup": ""})["ok"])
        self.assertEqual((self.app.part_drawing("dxf"), self.app.program_dict()["origin"]["from"]), (None, ["gcode"]))

    def test_written_the_other_way(self):
        """The page's own program as the control's events instead of G-code, or back: it takes its place, with all that belongs to it."""
        dp = "(PART1)\nN1(9)M3S1000T1$\nN2(0)X1.Y1.Z0.5G0$\nN3(9)M30$\nEND\n"
        self.assertTrue(self.make(dxf=("a.dxf", self.FILE))["ok"])
        ask = lambda **o: self.app.set_part({"title": self.app.part_dict()["title"], "script": self.SCRIPT, "setup": "top", "cam": {"out": "dp"},  # noqa: E731
                                             "make": {"name": "PART1", "kind": "dp", "text": dp, "units": "inch", "overwrite": True, "stock": {"min": [0, 0, -1], "max": [2, 2, 0]}, **o}})
        self.assertIn("already uses this name", ask()["message"])          # not asked for
        (self.folder / "PART1.ngc").write_text(self.NGC.replace("F5", "F6"), encoding="utf-8")
        self.assertTrue(ask(switch=True)["edited"])                        # changed by hand meanwhile
        r = ask(switch=True, replace_edited=True)
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual(sorted(p.name for p in self.folder.iterdir() if p.is_file()), ["PART1.cad.dxf", "PART1.cad.json", "PART1.dp"])
        self.assertEqual((r["part"]["title"], r["part"]["dxf"]["name"], [p.name[:9] for p in (self.folder / ".deleted").iterdir()]), ("PART1.dp", "a.dxf", ["PART1.ngc"]))

    def test_a_drawing_called_step(self):
        name = "step (1).dxf"
        self.assertTrue(self.make(script=f"{server.FROM_DXF} {name}\npart = Box(1, 1, 1)\n", dxf=(name, self.FILE))["ok"])
        r = self.make(script=f"{server.FROM_DXF} {name}\npart = Box(2, 1, 1)\n")            # other sizes: it goes along
        self.assertEqual((r["part"]["dxf"]["name"], r["part"]["step"]), (name, None))

    def test_what_is_no_dxf(self):
        for body in (b"", b"AC1027", self.STEP, b"\n" * 3_000_000, b"AutoCAD Binary DXF\r\n\x1a\x00"):
            r = self.make("BAD", dxf=("x.dxf", body))
            self.assertEqual((r["ok"], r["message"]), (False, "x.dxf is not a DXF file"))
        self.assertEqual(list(self.folder.iterdir()), [])
        for body in (self.FILE.replace(b"\n", b"\r\n"), self.FILE.replace(b"\n", b"\r"), b"999\nmade by hand\n  0\n" + self.FILE[2:],
                     b"\xef\xbb\xbf" + self.FILE, b"999\nmade by hand\n" * 2000 + self.FILE, self.FILE.replace(b"SECTION", b"Section")):
            self.assertTrue(self.make(dxf=("x.dxf", body))["ok"])


if __name__ == "__main__":
    unittest.main()
