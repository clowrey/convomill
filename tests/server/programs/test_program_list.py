"""What came with the page is marked in the list of programs, and nothing else is"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import program_list  # noqa: E402
import server  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402


class ProgramList(unittest.TestCase):
    def test_every_program_that_came_is_known(self):
        names, known = program_list.shipped(), program_list.read()
        self.assertGreater(len(known), 20)
        self.assertEqual([n for n in names if program_list.mark(n) not in known], [], "run python3 program_list.py")

    def test_a_program_of_somebody_s_own_is_not(self):
        known = program_list.read()
        for n in ("MY_PART.ngc", "P0000001.DP", "BRACKET_2.nc"):
            self.assertNotIn(program_list.mark(n), known)
        self.assertEqual(program_list.mark("Bracket.DP"), program_list.mark("bracket.dp"))


class Dates(unittest.TestCase):
    """When somebody's own program was changed last, for the list"""

    def test_the_program_or_its_part_whichever_is_later_and_nothing_for_what_came(self):
        with tempfile.TemporaryDirectory() as d:
            folder, be = Path(d), make_backend(demo=True)
            be._explicit_program_dir = folder
            svc = server.WebConsole(be)
            self.addCleanup(svc.stop)
            for name, at in (("MINE.ngc", 1_760_000_000), ("PART.ngc", 1_760_000_000), ("NEVER.ngc", 0), ("bearing_housing.dp", 1_760_000_000)):
                (folder / name).write_text("G20 G90\nG0 X0\nM30\n", encoding="utf-8")
                os.utime(folder / name, (at, at))
            (folder / "PART.cad.json").write_text(json.dumps({"material": "steel"}), encoding="utf-8")
            os.utime(folder / "PART.cad.json", (1_761_000_000, 1_761_000_000))

            def said():
                return {f["name"]: f.get("changed") for f in svc.catalog_list()["items"] if Path(f["folder"]) == folder}
            want = {"MINE.ngc": 1_760_000_000, "PART.ngc": 1_761_000_000, "NEVER.ngc": None, "bearing_housing.dp": None}
            self.assertEqual(said(), want)
            # opening it is no change
            self.assertTrue(svc.catalog_action({"action": "load", "name": "PART.ngc"})["ok"])
            self.assertEqual(said(), want)


if __name__ == "__main__":
    unittest.main()
