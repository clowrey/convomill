#!/usr/bin/env python3
"""STEP files as the design: parts with known answers are drawn lying on another side, saved as STEP, read back with
mill.py's step(), given the side the page picks (planner/read-files/step_design.js), made with makeProgram() and measured as
LinuxCNC's interpreter moves. Skipped without build123d, node or LinuxCNC's interpreter.
STEP_EXAMPLES=99 takes that many of the examples (default 6)."""
from __future__ import annotations

import base64
import json
import math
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
COUNT = int(os.environ.get("STEP_EXAMPLES", "6"))
SKIP = int(os.environ.get("STEP_SKIP", "0"))
UPS = ["-Y", "+Z", "+X", "-Z", "+Y", "-X"]

# in build123d's Python: draws each part with the side `up` of the drawing being its top, writes the STEP files
DRAW = """
import json, sys
sys.path[:0] = sys.argv[1:3]
import mill, part_features
from build123d import Rotation, export_step
for i, (part, up) in enumerate(json.load(sys.stdin)):
    feats = [dict(f) for f in part["features"] if f["type"] not in ("chamfer", "note")]
    for f in feats:
        if f["type"] in ("hole", "pocket", "slot", "outside"):
            f["depth"] = f.get("depth") or "through"
    norm = {"name": "P", "units": part["units"], "origin": "corner", "material": "aluminum", "stock": dict(zip("xyz", part["stock"])), "features": feats}
    ns = {"__name__": "part"}
    exec(part_features.script(norm, part_features.read(norm)), ns)
    shape = ns["build_part"]()
    if part["units"] == "inch":
        from build123d import scale
        shape = scale(shape, 25.4)
    x, y, z = mill.UP[up]
    export_step(Rotation(-x, -y, -z) * shape, f"{sys.argv[3]}/{i}.step")
"""
# what the page's Python does with a script and its STEP file
RUN = """
import json, sys
sys.path[:0] = sys.argv[1:2]
import build123d, mill
out = []
for i, code in json.load(sys.stdin):
    mill.STEP_FILE = f"{sys.argv[2]}/{i}.step"
    mill.reset()
    ns = {k: getattr(m, k) for m in (build123d, mill) for k in m.__all__}
    exec(code, ns)
    out.append({**mill.collect({"part": ns["part"]}), "edges": []})
json.dump(out, sys.stdout)
"""
PICK = """
import fs from 'node:fs';
import { sideChoice, stepScript, stepUnits } from '%s/planner/read-files/step_design.js';
const [dir, ...rest] = process.argv.slice(2);
void rest;
const res = JSON.parse(fs.readFileSync(0).toString());
fs.writeFileSync(1, JSON.stringify(res.map((r, i) => {
  const best = sideChoice(r), text = fs.readFileSync(`${dir}/${i}.step`).toString('latin1');
  return { up: best[0].up, hidden: best.map((b) => [b.up, b.hidden]), drawn: stepUnits(text) };
})));
"""


@unittest.skipUnless(tm.EXAMPLES.exists() and tm.canon_moves.available() and Path(tm.NODE).exists() and tm.build_python(), "no build123d, node or LinuxCNC interpreter")
class StepDesigns(unittest.TestCase):
    def python(self, code: str, data: object, *args: str) -> str:
        r = subprocess.run([tm.build_python(), "-B", "-c", code, str(folders.REPO / "planner/python"), *args], input=json.dumps(data), capture_output=True, text=True, env=tm.clean_env(), check=False)
        self.assertEqual(r.returncode, 0, r.stderr[-900:])
        return r.stdout

    def test_a_drawing_is_cut_as_drawn_whatever_side_it_lies_on(self):
        with tempfile.TemporaryDirectory() as tmp:
            examples = [e for e in json.loads(tm.EXAMPLES.read_text(encoding="utf-8"))["examples"] if e["expect"] == "part"][SKIP:SKIP + COUNT]
            parts = [e["part"] for e in examples]
            ups = [UPS[i % 6] for i in range(len(parts))]
            self.python(DRAW, list(zip(parts, ups)), str(folders.REPO / "server/assistant"), tmp)
            head = "from build123d import *\nfrom mill import *\nunits('mm')\npart = step(%s)\n"
            raw = json.loads(self.python(RUN, [[i, head % ""] for i in range(len(parts))], tmp))
            pick = Path(tmp) / "pick.mjs"
            pick.write_text(PICK % ROOT, encoding="utf-8")
            r = subprocess.run([tm.NODE, str(pick), tmp], input=json.dumps(raw), capture_output=True, text=True, env=tm.clean_env(), check=False)
            self.assertEqual(r.returncode, 0, r.stderr[-900:])
            for e, up, got in zip(examples, ups, json.loads(r.stdout)):
                with self.subTest(e["id"], up=up):
                    hidden = dict(got["hidden"])
                    # the drawn top, or a side that shows as much of the part: a plate with plain holes has two
                    self.assertTrue(got["up"] == up or abs(hidden[got["up"]] - hidden[up]) < 0.011, (got["up"], hidden))
            scripts = [[i, head.replace("'mm'", f"'{p['units']}'") % f'up="{u}"'] for i, (p, u) in enumerate(zip(parts, ups))]
            made = json.loads(self.python(RUN, scripts, tmp))
        helper = tm.MakeExamples("check")
        tm.MakeExamples.setUpClass()
        self.addCleanup(tm.MakeExamples.doClassCleanups)
        jobs = []
        for part, m in zip(parts, made):            # the block is the one the example names: thicker than the part when its top is faced
            b, top = m["bounds"], m["bounds"]["min"][2] + part["stock"][2]
            jobs.append({"part": {**m, "setups": [{"name": "top", "face": "+Z", "origin": [b["min"][0], b["min"][1], top]}]},
                         "options": {"tools": [{k: t[k] for k in ("tool", "diameter", "comment")} for t in helper.tools], "maxRpm": 6000, "out": "dp", "name": "P", "block": helper.block(part, "corner")}})
        for (e, part), m in zip(((e, e["part"]) for e in examples), helper.node(folders.REPO / "for-developers/make_program.mjs", jobs)):
            with self.subTest(e["id"]):
                self.assertEqual(m["errors"], [])
                self.assertEqual(helper.faults((e["id"], part, {**m, "origin": "corner"})), [])

    def test_holes_of_a_drawing_get_their_threads_by_size(self):
        draw = """
import sys
from build123d import Align, Axis, Box, Cylinder, Pos, export_step
p = Box(100, 80, 20, align=(Align.MIN, Align.MIN, Align.MAX))
for x, y in ((10, 10), (90, 10)):
    p -= Pos(x, y, 0) * Cylinder(2.5, 60)                     # right through
p -= Pos(50, 40, 0) * Cylinder(2.5, 24)                       # 12 deep from the top
p -= Pos(20, 60, -20) * Cylinder(2.5, 16)                     # 8 deep from below
p -= Pos(80, 60, 0) * Cylinder(3, 60)
export_step(p, sys.argv[2] + "/0.step")
"""
        head = "from build123d import *\nfrom mill import *\nunits('mm')\npart = step()\n"
        with tempfile.TemporaryDirectory() as tmp:
            self.python(draw, None, tmp)
            made = json.loads(self.python(RUN, [[0, head + 'thread_holes("M6", 5, method="machine_tap")\nream_holes(6)\nsetup("top")\n']], tmp))[0]
            got = sorted((t["thread"], [round(v, 3) for v in t["at"]], t["face"], t["depth"] and round(t["depth"], 3), t["drill_depth"] and round(t["drill_depth"], 3), t["method"]) for t in made["threads"])
            self.assertEqual(got, [("M6x1", [10, 10, 0], "+Z", None, None, "machine_tap"), ("M6x1", [20, 60, -20], "-Z", 5, 8, "machine_tap"),
                                   ("M6x1", [50, 40, 0], "+Z", 9, 12, "machine_tap"), ("M6x1", [90, 10, 0], "+Z", None, None, "machine_tap")])
            self.assertEqual([(r["dia"], [round(v, 3) for v in r["at"]], r["depth"]) for r in made["reams"]], [(6, [80, 60, 0], None)])
            r = subprocess.run([tm.build_python(), "-B", "-c", RUN, str(folders.REPO / "planner/python"), tmp], input=json.dumps([[0, head + 'thread_holes("M6", 5.5)']]), capture_output=True, text=True, env=tm.clean_env(), check=False)
            self.assertIn("The part has no 5.5 hole: its holes are 5, 6", r.stderr)

    def test_a_part_that_leans_in_its_drawing_is_laid_flat(self):
        """As it was drawn for the machine it goes into: its largest flat face gets square to the axes, turned no further than needed, and the next one beside it, too; one that is meant to slope stays"""
        draw = """
import sys
from build123d import Box, Cylinder, Pos, Rotation, export_step, extrude, make_face, Polyline
bar = Box(120, 50, 6)
for x in (-50, 50):
    bar -= Pos(x, 15, 0) * Cylinder(2.1, 30)
shapes = [Rotation(20, 0, 0) * bar, Pos(300, 80, -40) * (Rotation(15, 25, 35) * bar), Rotation(0, 12, 0) * Cylinder(40, 8), extrude(make_face(Polyline((0, 0), (60, 0), (60, 12), (0, 40), (0, 0))), 20), bar]
for i, s in enumerate(shapes):
    export_step(s, f"{sys.argv[1]}/{i}.step")
"""
        head = "from build123d import *\nfrom mill import *\nunits('mm')\n"
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run([tm.build_python(), "-c", draw, tmp], check=True, env=tm.clean_env())
            got = json.loads(self.python(RUN, [[i, head + "part = step()\n"] for i in range(5)] + [[0, head + "part = step(flat=False)\n"]], tmp))
        size = [[round(m["bounds"]["max"][a] - m["bounds"]["min"][a], 2) for a in range(3)] for m in got]
        self.assertEqual(size[0], [120, 50, 6])
        self.assertEqual(sorted(size[1]), [6, 50, 120])
        self.assertEqual((size[2][2], size[3], size[4]), (8, [60, 40, 20], [120, 50, 6]))
        self.assertEqual(size[5][1:], [round(50 * math.cos(math.radians(20)) + 6 * math.sin(math.radians(20)), 2), round(50 * math.sin(math.radians(20)) + 6 * math.cos(math.radians(20)), 2)])
        said = [[n for n in m["notes"] if "leans by" in n] for m in got]
        self.assertEqual(said[0], ["It leans by 20 degrees in its drawing: it is laid flat here. step(flat=False) leaves it as drawn"])
        self.assertEqual([len(q) for q in said], [1, 1, 1, 0, 0, 0])
        # its holes go straight down now
        self.assertEqual([[round(abs(v), 6) for v in f["axis"][3:]] for f in got[0]["faces"] if f.get("hole")], [[0, 0, 1]] * 2)

    def test_soft_jaws_for_hard_shapes(self):
        c = "align=(Align.CENTER, Align.CENTER, Align.MIN)"
        shapes = {"a rim between the first heights": f"part = chamfer(Cylinder(30, 1.5, {c}).edges(), 0.4) + Cylinder(14, 24, {c})",
                  "drafted sides": "part = loft([Rectangle(60, 40), Pos(0, 0, 20) * Rectangle(56, 36)])",
                  "a spline": "part = extrude(make_face([Spline((0, 0), (30, -8), (60, 0)), Polyline((60, 0), (60, 40), (0, 40), (0, 0))]), 20)",
                  "a post lying in it": f"part = Box(40, 40, 20) + Pos(20, 0, -6) * Rotation(0, 90, 0) * Cylinder(3.7, 15, {c})"}
        fits = "lying = Rotation(*mill.UP['{up}']) * part\nb = lying.bounding_box()\ndeep = min(max(b.size.Z / 4, 3), 8)\nlying = Pos(-b.min.X, -b.min.Y, -b.min.Z - deep) * lying\njaws = soft_jaws(part, '{up}')\nboth = jaws & lying\nassert sum(q.volume for q in (both.solids() if both else [])) < 1e-3, 'it does not fit'\npart = jaws\nsetup('jaws')\n"
        got = json.loads(self.python(RUN, [[0, "import mill\nfrom build123d import *\nfrom mill import *\n" + shape + "\n" + fits.replace("{up}", up)] for shape in shapes.values() for up in ("-Z", "+Z")], "/nowhere"))
        self.assertEqual(len(got), 8)

    def test_an_assembly_says_what_is_in_it(self):
        """Each body with its name, its size and how many there are of it, the largest first; body= takes one of them."""
        draw = """
import sys
from build123d import Box, Compound, Cylinder, Pos, export_step
def post(x, name):
    p = Pos(x, 0, 25) * (Cylinder(6, 40) - Cylinder(2.5, 40)); p.label = name; return p
base, cover = Box(80, 50, 10), Pos(0, 0, 50) * (Box(80, 50, 8) - Pos(0, 0, 2) * Box(60, 30, 4))
base.label, cover.label = "Base plate", "Solid1"
export_step(Compound(label="Stand", children=[base, post(30, "Post"), post(-30, "Post"), cover]), sys.argv[1] + "/0.step")
"""
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run([tm.build_python(), "-c", draw, tmp], check=True, env=tm.clean_env())
            jobs = [(0, f'units("{u}")\npart = step({how})\nsetup("top", origin="corner")') for u, how in (("mm", ""), ("inch", "body=3"))]
            r = subprocess.run([tm.build_python(), "-B", "-c", RUN, str(folders.REPO / "planner/python"), tmp], input=json.dumps(jobs), capture_output=True, text=True, check=True, env=tm.clean_env())
        first, post = json.loads(r.stdout)
        self.assertEqual([(q["n"], q["count"], q["name"], q["size"]) for q in first["bodies"]], [(1, 1, "Base plate", [80, 50, 10]), (2, 1, "", [80, 50, 8]), (3, 2, "Post", [12, 12, 40])])
        self.assertEqual([round(post["bounds"]["max"][i] - post["bounds"]["min"][i], 3) for i in range(3)], [0.472, 0.472, 1.575])
        self.assertEqual(post["bodies"][2]["size"], [0.4724, 0.4724, 1.5748])

    def test_holes_by_size_are_whole_holes_that_have_no_thread_yet(self):
        plate = 'units("mm")\npart = Box(80, 50, 15, align=(Align.MIN, Align.MIN, Align.MAX))\n'
        slot = plate + 'part -= Pos(15, 25, 0) * Cylinder(3, 60)\npart -= Pos(60, 25, -30) * extrude(SlotOverall(14, 6), 60)\nream_holes(6)\n'
        twice = plate + 'part -= tapped_hole("M6", at=[(10, 10)], depth=8)\npart -= Pos(30, 10, 0) * Cylinder(2.5, 60)\nthread_holes("M6", 5)\n'
        thin = plate + 'part -= Pos(30, 25, 0) * Cylinder(8, 28)\nream_holes(16)\n'         # a floor of 1 mm
        a, b, c = json.loads(self.python(RUN, [[0, slot], [0, twice], [0, thin]], "/nowhere"))
        self.assertEqual([[round(v, 3) for v in r["at"]] for r in a["reams"]], [[15, 25, 0]])
        self.assertEqual([([round(v, 3) for v in t["at"]], t["depth"]) for t in b["threads"]], [([10, 10, 0], 8), ([30, 10, 0], None)])
        self.assertEqual([(r["drill_depth"], r["face"]) for r in c["reams"]], [(14, "+Z")])

    def test_soft_jaws_take_the_part_s_shape(self):
        jaws = 'part = soft_jaws(part, "-Z", deep=5)\nsetup("jaws")\n'
        ell = 'units("mm")\npart = extrude(make_face(Polyline((0, 0), (60, 0), (60, 20), (20, 20), (20, 50), (0, 50), close=True)), 20)\npart -= tapped_hole("M6", at=[(10, 10, 20)])\nbreak_edges(0.4)\nsetup("top")\nvise()\n'
        got = json.loads(self.python(RUN, [[0, ell + jaws], [1, 'units("inch")\npart = Cylinder(1, 0.75)\npart = soft_jaws(part, deep=0.25, bigger=0)\nsetup("jaws")\n']], "/nowhere"))
        a, b = got
        self.assertEqual((a["threads"], a["broken"], [s["name"] for s in a["setups"]], a["holding"], a["units"]), ([], 0, ["jaws"], [], "mm"))
        self.assertEqual([round(v, 3) for v in a["bounds"]["min"] + a["bounds"]["max"]], [-20, -20, -20, 80, 70, 0])
        # the pocket: the L of 1800 mm2, a hair bigger, the holes in its five outside corners, and what a cutter of 10 mm radius leaves in the inside one
        gone = 100 * 90 * 20 - a["volume"]
        self.assertGreater(gone, 1800 * 5)
        self.assertGreater(gone, 1800 * 5 + 100 * (1 - 0.7854) * 5)
        self.assertLess(gone, 1800 * 5 + 5 * (3.1416 * 9 * 5) + 60 + 100 * (1 - 0.7854) * 5)
        self.assertAlmostEqual(3.5748 * 3.5748 * 0.84055 - b["volume"], 3.14159 * 0.25, delta=0.01)
        r = subprocess.run([tm.build_python(), "-B", "-c", RUN, str(folders.REPO / "planner/python"), "/nowhere"], input=json.dumps([[0, "part = Box(40, 30, 3)\npart = soft_jaws(part)"]]), capture_output=True, text=True, env=tm.clean_env(), check=False)
        self.assertIn("nothing would stand out of the jaws", r.stderr)


class StepWithAProgram(unittest.TestCase):
    """The service: the file is kept with its program and goes where the program goes."""
    FILE = b"ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n"
    NGC = "G20\nT1 M6 G43 H1\nS1000 M3\nG0 Z0.1\nG1 Z-0.1 F5\nM30\n"

    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.folder = Path(d.name)
        self.app = server.WebConsole(server.make_backend(demo=True, program_dir=self.folder))
        self.addCleanup(self.app.stop)

    def make(self, name="PART1", step=True, script="part = step()"):
        file = {"step": {"name": "../My bracket.STEP", "data": base64.b64encode(self.FILE).decode()} if step is True else step} if step else {}
        return self.app.set_part({"title": self.app.part_dict()["title"], "script": script, "setup": "top", "cam": {}, **file,
                                  "make": {"name": name, "kind": "ngc", "text": self.NGC, "units": "inch", "stock": {"min": [0, 0, -1], "max": [2, 2, 0]}}})

    def test_made_loaded_listed_and_deleted_together(self):
        r = self.make()
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual((r["part"]["step"]["name"], self.app.part_drawing("step")), ("My bracket.STEP", self.FILE))
        item = next(i for i in self.app.catalog_list()["items"] if i["name"] == "PART1.ngc")
        self.assertEqual((item["origin"]["from"], item["origin"]["step"], self.app.program_dict()["origin"]["from"]), (["step"], "My bracket.STEP", ["step"]))
        r = self.make("PART2", step=False)                  # another program from the same part takes the file along
        self.assertTrue(r["ok"] and (self.folder / "PART2.cad.step").is_file())
        self.assertTrue(self.app.catalog_action({"action": "delete", "name": "PART1.ngc"})["ok"])
        self.assertFalse((self.folder / "PART1.cad.step").exists())
        self.assertTrue((self.folder / ".deleted" / "PART1.cad.step").is_file())

    def test_given_to_and_taken_from_a_program_that_is_there(self):
        self.assertTrue(self.make("PLAIN", step=False, script="part = Box(1,1,1)")["ok"])
        self.assertEqual(self.app.program_dict()["origin"]["from"], ["python"])
        title = self.app.part_dict()["title"]
        file = {"name": "a.stp", "data": base64.b64encode(self.FILE).decode()}
        self.assertTrue(self.app.set_part({"title": title, "script": "part = step()", "setup": "", "step": file})["ok"])
        self.assertTrue(self.app.set_part({"title": title, "script": "part = step(up='-Z')", "setup": ""})["ok"])      # the file stays
        self.assertEqual((self.app.part_dict()["step"]["name"], self.app.program_dict()["origin"]["from"]), ("a.stp", ["step"]))
        self.assertTrue(self.app.set_part({"title": title, "script": "", "setup": ""})["ok"])
        self.assertEqual((self.app.part_dict()["step"], self.app.part_drawing("step"), self.app.program_dict()["origin"]["from"]), (None, None, ["gcode"]))

    def test_a_drawing_of_ones_own_beside_the_program_is_left_alone(self):
        (self.folder / "PART1.step").write_bytes(b"mine")
        self.assertTrue(self.make()["ok"])
        self.assertTrue(self.app.set_part({"title": self.app.part_dict()["title"], "script": "", "setup": ""})["ok"])
        self.assertTrue(self.app.catalog_action({"action": "delete", "name": "PART1.ngc"})["ok"])
        self.assertEqual((self.folder / "PART1.step").read_bytes(), b"mine")

    def test_one_name_is_one_program_whatever_its_case(self):
        (self.folder / "PART1.NGC").write_text(self.NGC, encoding="utf-8")
        self.assertTrue(self.make()["exists"])
        r = self.app.set_part({"title": self.app.part_dict()["title"], "script": "part = Box(1,1,1)", "setup": "top", "cam": {},
                               "make": {"name": "part1", "kind": "ngc", "text": self.NGC, "units": "inch", "overwrite": True, "stock": {"min": [0, 0, -1], "max": [2, 2, 0]}}})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual([p.name for p in self.folder.iterdir() if p.suffix.lower() == ".ngc"], ["PART1.NGC"])

    def test_what_is_no_step_file(self):
        for data in ("", "%%%", base64.b64encode(b"solid ascii").decode()):
            self.assertFalse(self.make("BAD", step={"name": "x.step", "data": data})["ok"], data)
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_the_request_stays_with_the_program(self):
        from lcnc_backend import note_request, save_cad_sidecar
        prog, side = self.folder / "ASKED.dp", self.folder / "ASKED.cad.json"
        prog.write_text("(ASKED)\nEND\n", encoding="utf-8")
        words = lambda text, chat: {"kind": "words", "text": text, "chat": chat}  # noqa: E731
        note_request(prog, words("a plate with a hole", "c1"))
        save_cad_sidecar(prog, {"name": "ASKED", "script": "def build_part(): pass", "part_spec": {}}, another_part=True)      # made anew: kept
        note_request(prog, words("make the hole bigger", "c1"))                                 # the same chat goes on with the same part
        o = self.app._file_origin(prog)
        self.assertEqual((o["from"], o["prompt"], o["picture"]), (["prompt"], "a plate with a hole", False))
        note_request(prog, {"kind": "picture", "text": "Make this part", "chat": "c2"})
        self.assertEqual((json.loads(side.read_text(encoding="utf-8"))["made_from"]["text"], server.design_origin(json.loads(side.read_text(encoding="utf-8")), side)["picture"]), ("Make this part", True))
        before = side.read_bytes()
        for nothing in (None, {}, {"kind": "?"}):
            note_request(prog, nothing)
        self.assertEqual(side.read_bytes(), before)

    def test_where_programs_come_from(self):
        side = self.folder / "X.cad.json"
        of = lambda raw: server.design_origin(raw, side)["from"]  # noqa: E731
        self.assertEqual(of({}), ["gcode"])
        self.assertEqual(of({"part_script": "part = Box(1,1,1)"}), ["python"])
        self.assertEqual(of({"made_from": {"kind": "words", "text": "a plate"}}), ["prompt", "gcode"])
        self.assertEqual(of({"made_from": {"kind": "picture"}, "part_script": "x"}), ["prompt"])
        self.assertEqual(of({"part_spec": {}, "script": ""}), ["gcode"])
        self.assertEqual(of({"part_step": {"name": "a.step"}, "part_script": "x"}), ["python"])         # the file is gone
        (self.folder / "X.cad.step").write_bytes(self.FILE)
        self.assertEqual(of({"part_step": {"name": "a.step"}, "part_script": "x"}), ["step"])


if __name__ == "__main__":
    unittest.main()
