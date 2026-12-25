"""The rest of a program from a tool change on, which the console writes for LinuxCNC, is never taken for somebody else's program (lcnc_backend.py): a page that looked while it was being written
had lost its own then, and said nothing at the next turn. Nor is the file of a subroutine that is running, which LinuxCNC names now and then."""
from __future__ import annotations

import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from lcnc_backend import LinuxCNCBackend, is_subroutine  # noqa: E402


class OwnRest(unittest.TestCase):
    def setUp(self):
        d = Path(tempfile.mkdtemp())
        self.rest, self.other = d / "part.rest", d / "other.ngc"
        self.other.write_text("G20\nG0 X1\nG1 X2 F5\nM2\n")
        b = self.b = LinuxCNCBackend.__new__(LinuxCNCBackend)
        b._lock, b._load_gen, b._program_version = threading.RLock(), 1, 7
        b._ngc_path, b._gcode_text, b._program_title = str(d / "part.ngc"), "G20\nM0\nM2\n", "PART.DP"
        b._rest_file = (str(self.rest), "G20\nT2 M6\nM0\nM2\n")

    def test_whatever_is_read_of_it(self):
        for text in ("G20\nT2 M6\nM0\nM2\n", "G20\nT1 M6\nM0\nM2\n", "G20\nT2", ""):         # whole, the one before, half of it, nothing yet
            self.rest.write_text(text)
            self.assertTrue(self.b._sync_external_file(str(self.rest)))
            self.assertEqual((self.b._program_title, self.b._program_version), ("PART.DP", 7), repr(text))

    def test_a_subroutine_is_no_program(self):
        self.assertTrue(is_subroutine("/tmp/x/linuxcnc/practice-machine/../subroutines/dp_frame.ngc"))
        self.assertFalse(any(map(is_subroutine, ("", "/my/programs/frame.ngc", "/my/programs/dp_of_mine.ngc", str(self.rest)))))

    def test_another_program_is_taken_over(self):
        self.assertTrue(self.b._sync_external_file(str(self.other)))
        self.assertEqual((self.b._program_title, self.b._program_version), ("other.ngc", 8))


if __name__ == "__main__":
    unittest.main()
