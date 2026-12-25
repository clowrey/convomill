"""What came with the page is marked in the list of programs, and nothing else is"""
import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import program_list  # noqa: E402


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


if __name__ == "__main__":
    unittest.main()
