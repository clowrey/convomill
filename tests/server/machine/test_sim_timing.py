"""Real-time speeds for SIMULATE (sim_timing.py)."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

from dp_model import Segment  # noqa: E402
from sim_timing import DEFAULT_MAX_IPS, line_feeds, max_linear_ips, segment_speeds  # noqa: E402


class SimTimingTests(unittest.TestCase):
    def test_modal_feed_units_and_comments(self):
        g = "G20\nG1 X1 F10\nX2\n(F99 in a comment)\nG21\nG1 X3 F254\n"
        f = line_feeds(g)
        self.assertEqual(f[2], (10.0, 10.0))
        self.assertEqual(f[3], (10.0, 10.0))
        self.assertEqual(f[4], (10.0, 10.0))
        self.assertAlmostEqual(f[6][0], 10.0)          # 254 mm/min = 10 in/min

    def test_canned_cycle_feed_from_its_argument(self):
        # linuxcnc/subroutines/dp_hole.ngc reads its feed as #7; dp_frame.ngc reads #11 feed and #12 plunge
        g = ("G20\nG1 F30\n"
             "o<dp_hole> call [0.5] [0.5] [-0.8] [0.1] [-0.1] [3] [12] [0] [0.125]\n"
             "o<dp_frame> call [2] [1.5] [3] [2] [0.25] [-0.2] [0.1] [0.5] [3] [0] [8] [4] [0.2]\n"
             "G1 X0\n")
        f = line_feeds(g)
        self.assertEqual(f[3], (12.0, 12.0))
        self.assertEqual(f[4], (8.0, 4.0))
        self.assertEqual(f[5], (8.0, 8.0))               # the cycle's F stays modal

    def test_segment_speeds(self):
        g = "G20\nG0 X1\nG1 Z-0.1 F6\nG1 X3 F120\n"
        segs = [Segment(0, 0, 0, 1, 0, 0, "rapid", 2), Segment(1, 0, 0, 1, 0, -0.1, "feed", 3),
                Segment(1, 0, -0.1, 3, 0, -0.1, "feed", 4)]
        sp = segment_speeds(segs, g, max_ips=1.0)
        self.assertEqual(sp[0], 1.0)                     # rapid at the machine maximum
        self.assertAlmostEqual(sp[1], 0.1)               # F6 = 0.1 in/s
        self.assertEqual(sp[2], 1.0)                     # F120 capped at the maximum

    def test_max_velocity_from_ini(self):
        ini = folders.REPO / "linuxcnc/practice-machine/practice-machine.ini"
        self.assertGreater(max_linear_ips(ini), 0)
        self.assertEqual(max_linear_ips(None), DEFAULT_MAX_IPS)


if __name__ == "__main__":
    unittest.main()
