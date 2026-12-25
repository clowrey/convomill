"""What was changed on a part's drawing is kept with the part: beside its Python, over new sizes, in a .millpart, and nothing else of the part is touched."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import part_drawing  # noqa: E402
import server  # noqa: E402

NGC = "G20\nG54\nT3 M6 G43 H3\nS1000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.5 F5\nG0 Z1\nM30\n"
SAID = {"title": {"number": "1042"}, "out": ["top X 0.0000 3.4000"], "moved": {"a": [1, 2.5]}, "added": [], "notes": [{"id": "note 1", "text": "Deburr"}], "units": "mm", "hidden": False}


class Reading(unittest.TestCase):
    def test_only_what_belongs_there(self):
        self.assertEqual(part_drawing.read(SAID), (SAID, ""))
        self.assertEqual(part_drawing.read({**SAID, "script": "x", "page": 7})[0], SAID)
        for bad in (None, [], "x", {"moved": {"a": [float("nan"), 0]}}, {"notes": [{"id": "n", "text": "x" * part_drawing.MOST}]}):
            self.assertIsNone(part_drawing.read(bad)[0], str(bad)[:60])
        self.assertEqual(part_drawing.kept({}), {})
        self.assertEqual(part_drawing.kept({"part_drawing": "x"}), {})


class Keeping(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.folder = Path(d.name)
        self.app = server.WebConsole(server.make_backend(demo=True, program_dir=self.folder))
        self.addCleanup(self.app.stop)

    def make(self, script="part = Box(6, 4, 1)", **more):
        r = self.app.set_part({"title": self.app.part_dict()["title"], "script": script, "setup": "top", "cam": {"out": "ngc", "name": "plate"},
                               "make": {"name": "plate", "kind": "ngc", "text": NGC, "units": "inch", "overwrite": True, "stock": {"min": [0, 0, -1], "max": [6, 4, 0]}, **more}})
        self.assertTrue(r["ok"], r["message"])

    def test_beside_the_part_and_nothing_else_changes(self):
        self.make()
        side = self.folder / "plate.cad.json"
        before = json.loads(side.read_text(encoding="utf-8"))
        self.assertEqual(self.app.part_dict()["drawing"], {})
        r = self.app.set_part({"title": "plate.ngc", "drawing": SAID})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual(json.loads(side.read_text(encoding="utf-8")), {**before, "part_drawing": SAID})
        self.assertEqual(self.app.part_dict()["drawing"], SAID)
        # its Python saved, or made with other sizes: the drawing's changes stay
        self.assertTrue(self.app.set_part({"title": "plate.ngc", "script": "part = Box(6, 4, 2)", "setup": "top"})["ok"])
        self.assertEqual(self.app.part_dict()["drawing"], SAID)
        self.make("part = Box(7, 4, 1)", sizes=True)
        self.assertEqual((self.app.part_dict()["script"], self.app.part_dict()["drawing"]), ("part = Box(7, 4, 1)", SAID))
        # another part under the same name begins with a clean drawing
        self.make("part = Cylinder(1, 1)")
        self.assertEqual(self.app.part_dict()["drawing"], {})

    def test_refused(self):
        self.make()
        side = self.folder / "plate.cad.json"
        before = side.read_bytes()
        self.assertFalse(self.app.set_part({"title": "other.ngc", "drawing": SAID})["ok"])          # another program was loaded meanwhile
        self.assertFalse(self.app.set_part({"title": "plate.ngc", "drawing": "x"})["ok"])
        self.assertEqual(side.read_bytes(), before)
        side.unlink()
        self.assertFalse(self.app.set_part({"title": "plate.ngc", "drawing": SAID})["ok"])
        self.assertFalse(side.exists())

    def test_a_part_that_is_taken_away_takes_its_drawing_along(self):
        self.make()
        self.app.set_part({"title": "plate.ngc", "drawing": SAID})
        self.assertTrue(self.app.set_part({"title": "plate.ngc", "script": " "})["ok"])
        self.assertEqual(self.app.part_dict()["drawing"], {})

    def test_it_goes_along_in_one_file(self):
        self.make()
        self.app.set_part({"title": "plate.ngc", "drawing": SAID})
        text = json.dumps(self.app.catalog_pack("plate.ngc")["file"])
        with tempfile.TemporaryDirectory() as d:
            new = server.WebConsole(server.make_backend(demo=True, program_dir=Path(d)))
            self.addCleanup(new.stop)
            r = new.catalog_action({"action": "add_pack", "text": text})
            self.assertTrue(r["ok"], r["message"])
            self.assertTrue(new.catalog_action({"action": "load", "name": r["name"]})["ok"])
            self.assertEqual(new.part_dict()["drawing"], SAID)


if __name__ == "__main__":
    unittest.main()
