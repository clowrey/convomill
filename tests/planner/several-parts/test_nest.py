#!/usr/bin/env python3
"""Different parts out of one plate: plate() in mill.py, their program on LinuxCNC's own interpreter, as G-code and as events of the control, and what the
service keeps of it. The first ones need build123d, node and the interpreter, and are skipped without them."""
from __future__ import annotations

import base64
import json
import re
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

BRACKET = '''from build123d import *
from mill import *
units("inch")
part = Box(3, 2, 0.375, align=(Align.MIN, Align.MIN, Align.MAX))
part -= Pos(0.5, 0.5, 0) * Cylinder(0.125, 2)
part -= Pos(2, 1.2, 0) * Box(1, 0.6, 0.3)
part -= tapped_hole("1/4-20", at=[(0.5, 1.5)])
setup("top")
'''
PUCK = '''from build123d import *
from mill import *
units("mm")
part = Cylinder(20, 9.525, align=(Align.CENTER, Align.CENTER, Align.MIN)) - Cylinder(4, 40)
setup("top", origin="center")
'''
# drawn on its side: a STEP file, of which the script takes the back
FROM_STEP = 'from build123d import *\nfrom mill import *\nunits("mm")\npart = step(up="-Y")\nsetup("side", face="+Y", origin="corner")\nsetup("top", origin="corner")\n'
RUN = """
import json, sys
sys.path[:0] = sys.argv[1:2]
import build123d, mill
from build123d import Box, Pos, Cylinder, export_step
from pathlib import Path
made = Path(sys.argv[2])
one = Box(60, 9.525, 25) - Pos(10, 0, 0) * build123d.Rotation(90, 0, 0) * Cylinder(3, 40)
export_step(one, str(made / "one.step"))
body = (made / "one.step").read_bytes()
(made / "part.step").write_bytes(b"ISO-10303-21; something before it\\n" + body)
mill.STEP_FILE = str(made / "part.step")
rows = json.load(sys.stdin)
for r in rows:
    if r.get("step"):
        r["step"] = [34, 34 + len(body)]
code = 'from build123d import *\\nfrom mill import *\\nunits("inch")\\nplate(' + json.dumps(rows) + ')\\n'
out = []
for text in (code, code.replace("Box(3, 2,", "Boxx(3, 2,"), 'from mill import *\\nplate([{"name": "a", "script": ' + json.dumps(code) + '}])', 'from mill import *\\nplate([])'):
    mill.reset()
    ns = {k: getattr(m, k) for m in (build123d, mill) for k in m.__all__}
    before = dict(ns)
    try:
        exec(text, ns)
        out.append(mill.collect({k: v for k, v in ns.items() if before.get(k) is not v}))
    except ValueError as e:
        out.append(str(e))
json.dump([out, [p.name for p in made.iterdir()], mill.STEP_FILE == str(made / "part.step")], sys.stdout)
"""


@unittest.skipUnless(tm.canon_moves.available() and Path(tm.NODE).exists() and tm.build_python(), "no build123d, node or LinuxCNC interpreter")
class Plates(unittest.TestCase):
    def test_from_python_to_the_moves_of_linuxcnc(self):
        rows = [{"name": "bracket", "setup": "top", "script": BRACKET}, {"name": "puck", "script": PUCK}, {"name": "bar", "setup": "top", "step": True, "script": FROM_STEP}]
        with tempfile.TemporaryDirectory() as tmp:
            r = subprocess.run([tm.build_python(), "-B", "-c", RUN, str(folders.REPO / "planner/python"), tmp], input=json.dumps(rows), capture_output=True, text=True, env=tm.clean_env(), check=False)
        self.assertEqual(r.returncode, 0, r.stderr[-1500:])
        (res, *wrong), files, same = json.loads(r.stdout)
        self.assertRegex(wrong[0], "^bracket: name 'Boxx' is not defined")
        self.assertRegex(wrong[1], "^a: it is a plate with several parts itself")
        self.assertEqual(wrong[2], "There is no part in the plate")
        self.assertTrue(same and sorted(files) == ["one.step", "part.step"], "it leaves nothing behind")
        self.assertEqual([(q["name"], q["units"], q["setups"][0]["name"], len(q["threads"])) for q in res["nest"]], [("bracket", "inch", "top", 1), ("puck", "mm", "top", 0), ("bar", "mm", "top", 0)])
        self.assertEqual(res["nest"][2]["at"]["verts"][1], len(res["verts"]))
        tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", tm.SIM_TOOLS.read_text(encoding="utf-8"), re.M)]
        jobs = [{"part": res, "options": {"tools": tools, "out": out, "fast": False, "few": False, "nest": {"parts": [{"count": 2}, {"count": 2}, {"count": 1}], "thick": 0.45}}} for out in ("ngc", "dp")]
        r = subprocess.run([tm.NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True)
        reach = []
        for made in json.loads(r.stdout):
            self.assertEqual(made["errors"], [])
            box: dict = {}
            for s in tm.canon(made):
                if s["type"] == "feed" and s["end"][2] < -0.02:
                    b = box.setdefault(s["tool"], [99.0, 99.0, 99.0, -9.0, -9.0])
                    x, y, z = s["end"]
                    b[:] = [min(b[0], x), min(b[1], y), min(b[2], z), max(b[3], x), max(b[4], y)]
            reach.append(box)
            size = made["nest"]["size"]
            for t, b in box.items():
                self.assertTrue(b[0] > 0 and b[1] > 0 and b[3] < size[0] and b[4] < size[1], f"T{t} stays in the plate: {b}")
                self.assertGreater(b[2], -0.375 - 0.2001)
        self.assertEqual(sorted(reach[0]), sorted(reach[1]))
        for t, b in reach[0].items():
            for u, v in zip(b, reach[1][t]):
                self.assertAlmostEqual(u, v, delta=0.03, msg=f"T{t} {b} {reach[1][t]}")


class Kept(unittest.TestCase):
    def test_where_it_comes_from(self):
        raw = {"part_script": f"{server.FROM_PLATE}\nplate([])\n", "part_notes": ["2 A and 1 B out of one plate", "The plate: ..."], "units": "inch", "stock": {"x": 12, "y": 8, "z": 0.5}, "part_cam": {"material": "steel"}}
        o = server.design_origin(raw, None)
        self.assertEqual((o["from"], o["title"], o["block"], o["step"], o["other_side"]), (["plate"], "2 A and 1 B out of one plate", "12 \u00d7 8 \u00d7 0.5 in, steel", "", False))
        self.assertEqual(server.design_origin({**raw, "part_notes": None}, None)["title"], "Several parts out of one plate")
        self.assertEqual(set(o), set(server.design_origin({"part_script": "part = 1"}, None)))

    def test_a_long_title_is_not_cut_in_a_word(self):
        said = "Sensor mount, cut from four sides: a pocket on top, three M5 threads in the front, a cable slot in the right side, a seat below"
        self.assertEqual(server.design_origin({"title": said}, None)["title"], said)
        cut = server.design_origin({"title": f"{said}, and more than anybody wants to read on a card"}, None)["title"]
        self.assertLessEqual(len(cut), 160)
        self.assertTrue(cut.endswith("\u2026") and f"{said}, and more than anybody wants to read on a card".startswith(cut[:-1]) and cut[-2].isalpha(), cut)
        self.assertIn(cut[:-1].rsplit(" ", 1)[-1], said + ", and more than anybody wants to read on a card")

    def test_with_the_program_and_in_its_file(self):
        """The parts' STEP files stay with it when it is made again, and go along to another computer."""
        with tempfile.TemporaryDirectory() as tmp:
            app = server.WebConsole(server.make_backend(demo=True, program_dir=Path(tmp)))
            self.addCleanup(app.stop)
            step = b"ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n" * 2
            script = f'{server.FROM_PLATE}\nfrom build123d import *\nfrom mill import *\n\nunits("mm")\nplate([\n    {{"name":"A","step":[0,50],"script":"part = step()"}},\n])\n'
            nest = {"parts": [{"count": 2}], "size": [100, 60], "places": [{"i": 0, "turn": 90, "x": 1, "y": 2}]}

            def make(name, text="G21\nT1 M6 G43 H1\nS1000 M3\nG0 Z5\nG1 Z-1 F5\nM30\n", **more):
                return app.set_part({"title": app.part_dict()["title"], "script": script, "setup": "top", "cam": {"name": name, "nest": nest}, "notes": ["2 A out of one plate"],
                                     "make": {"name": name, "kind": "ngc", "text": text, "units": "mm", "stock": {"min": [0, 0, -10], "max": [100, 60, 0]}, **({"overwrite": True, "sizes": True} if "step" not in more else {})}, **more})
            r = make("PLATE", step={"name": "plate.step", "data": base64.b64encode(step).decode()})
            self.assertTrue(r["ok"], r["message"])
            self.assertEqual((app.program_dict()["origin"]["from"], app.program_dict()["origin"]["title"], app.part_dict()["cam"]["nest"]), (["plate"], "2 A out of one plate", nest))
            self.assertEqual(app.part_drawing("step"), step)
            self.assertTrue(make("PLATE")["ok"])
            # a hundred parts in a plate in mm, and cuts of theirs that were changed
            nest["places"] = [{"i": 0, "turn": 90, "x": n / 25.4, "y": n * 7 / 25.4} for n in range(1, 101)]
            many = {"name": "PLATE", "nest": nest, "over": {f"{i}|bore 0.{i}": {"tool": 5, "rpm": 1234, "feed": 12.345, "by": "T5 aluminum"} for i in range(150)}}
            r = make("PLATE", cam=many)
            self.assertTrue(r["ok"], r["message"])
            nest["places"] = [{"i": 0, "turn": 90, "x": 1, "y": 2}]
            self.assertTrue(make("PLATE")["ok"])
            self.assertEqual(app.part_drawing("step"), step)
            self.assertEqual(sorted(f["name"] for f in app.catalog_pack("PLATE.ngc")["file"]["files"]), ["PLATE.cad.json", "PLATE.cad.step", "PLATE.ngc"])


if __name__ == "__main__":
    unittest.main()
