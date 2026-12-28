"""Does anything drive a pin (hal_pins.py)? By what halcmd says, as LinuxCNC 2.9 writes it."""
from __future__ import annotations

import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from hal_pins import driven  # noqa: E402


class Driven(unittest.TestCase):
    def said(self, pin: str, sig: str = ""):
        return driven("spindle.0.at-speed", lambda what, _name: pin if what == "pin" else sig)

    def test_what_halcmd_says(self):
        on = "motmod bit   IN TRUE spindle.0.at-speed <== spindle-at-speed\n\n"
        self.assertIs(self.said(on, "bit    TRUE  spindle-at-speed <== near_speed.out ==> spindle.0.at-speed\n\n"), True)
        self.assertIs(self.said(on, "bit    TRUE  spindle-at-speed ==> spindle.0.at-speed\n\n"), False)            # (sets ... true, and no pin behind it)
        self.assertIs(self.said("motmod bit   IN TRUE spindle.0.at-speed\n"), False)
        self.assertIsNone(self.said(""))
        self.assertIsNone(self.said("motmod bit   IN TRUE spindle.0.at-speed-too <== x\n"))

    def test_where_it_cannot_be_asked(self):
        for wrong in (FileNotFoundError("halcmd"), subprocess.CalledProcessError(1, "halcmd"), subprocess.TimeoutExpired("halcmd", 5)):
            def show(_what, _name, wrong=wrong):
                raise wrong
            self.assertIsNone(driven("spindle.0.at-speed", show))


if __name__ == "__main__":
    unittest.main()
