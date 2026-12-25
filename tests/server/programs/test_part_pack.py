"""A program with all that belongs to it as one file (part_pack.py): python3 -m unittest test_part_pack"""
from __future__ import annotations

import base64
import json
import tempfile
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server

NGC = "G20\nT1 M6 G43 H1\nS1000 M3\nG0 Z0.1\nG1 Z-0.1 F5\nM30\n"
STEP = b"ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n"


class PartFile(unittest.TestCase):
    def app(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        app = server.WebConsole(server.make_backend(demo=True, program_dir=Path(d.name)))
        self.addCleanup(app.stop)
        return app, Path(d.name)

    def make(self, app, name, side=False, script="part = step()", **more):
        r = app.set_part({"title": app.part_dict()["title"], "script": script, "setup": "back" if side else "top", "cam": more.pop("cam", {"name": name, "material": "steel"}),
                          **({} if side else {"step": {"name": "plate.step", "data": base64.b64encode(STEP).decode()}}),
                          "make": {"name": name, "kind": "ngc", "text": NGC, "units": "mm", "overwrite": True, "sizes": side, "side": side, "with": {"1": [0.5, "1/2 end mill"], "x": [1, "no"], "2": ["a", "b"]},
                                   "stock": {"min": [0, 0, -10], "max": [50, 50, 0]}, **more}})
        self.assertTrue(r["ok"], r["message"])

    def pair(self):
        app, folder = self.app()
        self.make(app, "PLATE")
        self.make(app, "PLATE_B", side=True)
        self.assertEqual(app.program_dict()["origin"]["based"], "PLATE")
        self.assertFalse(app.program_dict()["origin"]["stale"])
        return app, folder

    def test_there_and_back(self):
        app, folder = self.pair()
        self.assertEqual(app.part_dict()["with"], {"1": [0.5, "1/2 end mill"]})
        got = app.catalog_pack("PLATE.ngc")
        self.assertEqual((got["name"], got["file"]["first"]), ("PLATE.millpart", "PLATE.ngc"))
        names = sorted(f["name"] for f in got["file"]["files"])
        self.assertEqual(names, sorted(p.name for p in folder.iterdir() if p.is_file()))
        self.assertIn("PLATE_B.cad.json", names)
        self.assertEqual(sorted(f["name"] for f in app.catalog_pack("PLATE_B.ngc")["file"]["files"]), names)          # from its other side: the same family
        text = json.dumps(got["file"])
        new, there = self.app()
        r = new.catalog_action({"action": "add_pack", "text": text})
        self.assertEqual((r["ok"], r["name"]), (True, "PLATE.ngc"))
        self.assertEqual({p.name: p.read_bytes() for p in there.iterdir()}, {p.name: p.read_bytes() for p in folder.iterdir() if p.is_file()})
        self.assertTrue(new.catalog_action({"action": "load", "name": "PLATE_B.ngc"})["ok"])
        o = new.program_dict()["origin"]
        self.assertEqual((o["based"], o["other_side"], o["stale"]), ("PLATE", True, False))
        # the very same once more: nothing is written
        r = new.catalog_action({"action": "add_pack", "text": text})
        self.assertEqual((r["ok"], r["name"], len(list(there.iterdir()))), (True, "PLATE.ngc", len(names)))
        self.assertIn("just as it is", r["message"])

    def test_where_the_name_is_taken(self):
        app, _folder = self.pair()
        text = json.dumps(app.catalog_pack("PLATE.ngc")["file"])
        new, there = self.app()
        (there / "plate.ngc").write_text("G20\nM30\n", encoding="utf-8")
        r = new.catalog_action({"action": "add_pack", "text": text})
        self.assertEqual(r["name"], "PLATE_2.ngc")
        self.assertEqual((there / "plate.ngc").read_text(encoding="utf-8"), "G20\nM30\n")
        self.assertTrue(new.catalog_action({"action": "load", "name": "PLATE_B.ngc"})["ok"])
        o = new.program_dict()["origin"]
        self.assertEqual((o["based"], o["stale"]), ("PLATE_2", False))          # it goes with the one it came with
        self.assertTrue(new.catalog_action({"action": "load", "name": "PLATE_2.ngc"})["ok"])
        self.assertEqual((new.part_dict()["cam"]["name"], new.part_drawing("step")), ("PLATE_2", STEP))

    def test_a_side_that_counts_on_others(self):
        app, _folder = self.pair()
        self.assertTrue(app.catalog_action({"action": "load", "name": "PLATE.ngc"})["ok"])
        self.make(app, "PLATE_F", side=True, face="-Y", called="front", after=["PLATE", "PLATE_B"])
        self.assertFalse(app.program_dict()["origin"]["stale"])
        text = json.dumps(app.catalog_pack("PLATE_F.ngc")["file"])
        new, there = self.app()
        for name in ("PLATE.ngc", "PLATE_B.ngc"):
            (there / name).write_text("G20\nM30\n", encoding="utf-8")
        self.assertEqual(new.catalog_action({"action": "add_pack", "text": text})["name"], "PLATE_F.ngc")
        self.assertTrue(new.catalog_action({"action": "load", "name": "PLATE_F.ngc"})["ok"])
        o = new.program_dict()["origin"]
        self.assertEqual((o["based"], o["called"], o["stale"]), ("PLATE_2", "front", False))
        raw = json.loads((there / "PLATE_F.cad.json").read_text(encoding="utf-8"))
        self.assertEqual(sorted(raw["made_from"]["after"]), ["PLATE_2", "PLATE_B_2"])
        self.assertTrue(new.catalog_action({"action": "delete", "name": "PLATE_B_2.ngc"})["ok"])
        self.assertTrue(new.catalog_action({"action": "load", "name": "PLATE_F.ngc"})["ok"])
        self.assertTrue(new.program_dict()["origin"]["stale"])                # it is the one that came along that counts

    def test_an_id_of_another_shops_library_is_no_tool_here(self):
        app, folder = self.app()
        self.make(app, "PLATE", cam={"name": "PLATE", "job": {"first": [1, "L1"], "only": True}})
        self.make(app, "LID", cam={"name": "LID", "job": {"first": ["L1"], "only": True}})
        texts = {n: json.dumps(app.catalog_pack(f"{n}.ngc")["file"]) for n in ("PLATE", "LID")}
        new, there = self.app()
        self.assertTrue(new.tools_action({"action": "library", "add": [{"diameter": 3, "comment": "3 in face mill"}]})["ok"])
        for _ in range(2):                  # (the second time it is there just as it is)
            for name, job in (("PLATE", {"first": [1], "only": True}), ("LID", None)):
                self.assertEqual(new.catalog_action({"action": "add_pack", "text": texts[name]})["name"], f"{name}.ngc")
                self.assertTrue(new.catalog_action({"action": "load", "name": f"{name}.ngc"})["ok"])
                self.assertEqual(new.part_dict()["cam"].get("job"), job)
        # in its own shop it is the same program still
        n = len(list(folder.iterdir()))
        self.assertEqual([app.catalog_action({"action": "add_pack", "text": texts["PLATE"]})["name"], len(list(folder.iterdir()))], ["PLATE.ngc", n])

    def test_what_is_refused(self):
        app, folder = self.app()
        prog = {"name": "A.ngc", "text": NGC}
        for files in ([], [{"name": "../A.ngc", "text": NGC}], [{"name": "A.py", "text": "x"}], [{"name": "A.cad.json", "text": "{}"}], [prog, {"name": "A.cad.json", "text": "[1]"}],
                      [prog, {"name": "A.args", "text": "--units mm --run x"}], [prog, {"name": "A.cad.step", "data": "***"}], [prog, {"name": "A.dp", "text": "N1"}], [{"name": "A.ngc", "text": ""}], [prog, {"name": "a.ngc", "text": NGC}], ["A.ngc"], [{"name": "a/b.ngc", "text": NGC}]):
            r = app.catalog_action({"action": "add_pack", "text": json.dumps({"millpart": 1, "first": "A.ngc", "files": files})})
            self.assertFalse(r["ok"], files)
        for text in ("", "{}", "no", json.dumps({"millpart": 2, "files": [prog]}), None):
            self.assertFalse(app.catalog_action({"action": "add_pack", "text": text})["ok"])
        self.assertEqual(list(folder.iterdir()), [])
        r = app.catalog_action({"action": "add_pack", "text": json.dumps({"millpart": 1, "first": "zz", "files": [{"name": "my part (1).ngc", "text": NGC}]})})
        self.assertEqual((r["ok"], r["name"]), (True, "my_part_1.ngc"))


if __name__ == "__main__":
    unittest.main()
