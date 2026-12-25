"""LiveProgress: the LIVE line comes from the machine position, never ahead of the motion."""
from __future__ import annotations

import sys
import unittest
from collections import namedtuple
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from live_progress import LiveProgress  # noqa: E402

Seg = namedtuple("Seg", "x0 y0 z0 x1 y1 z1 kind line")


def program():
    """Line 5: rapid to the corner; line 7: a frame mill call (two passes, Z-.1 then Z-.2, all on
    the call line, as the preview attributes subroutine moves); line 9: retract; line 11: M6
    (no moves); line 13: rapid to a hole."""
    s = [Seg(3, 4, .5, 0, 0, .5, "rapid", 5)]
    for z in (-.1, -.2):
        s.append(Seg(0, 0, s[-1].z1, 0, 0, z, "feed", 7))
        sq = [(0, 0), (2, 0), (2, 1), (0, 1), (0, 0)]
        for (ax, ay), (bx, by) in zip(sq, sq[1:]):
            s.append(Seg(ax, ay, z, bx, by, z, "feed", 7))
    s.append(Seg(0, 0, -.2, 0, 0, 1, "rapid", 9))
    s.append(Seg(0, 0, 1, 1, .5, 1, "rapid", 13))
    return s


class LiveProgressTests(unittest.TestCase):
    def setUp(self):
        self.segs = program()
        self.lp = LiveProgress()

    def test_a_quick_move_down_and_up_between_two_looks_is_caught_up_with(self):
        segs = [Seg(0, 0, 1, 1, 0, 1, "feed", 3), Seg(1, 0, 1, 1, 0, -1, "rapid", 4), Seg(1, 0, -1, 1, 0, 1, "rapid", 5), Seg(1, 0, 1, 1, 3, 1, "feed", 6)]
        self.lp.update(segs, (.9, 0, 1), 6, key=1)
        for i in range(1, 60):
            line = self.lp.update(segs, (1, i * .02, 1), 6, key=1)
        self.assertEqual(line, 6)

    def test_the_rest_of_a_program_begins_at_its_line(self):
        self.lp.update(self.segs, (.5, .2, 1), 13, key=1, first_line=13)
        self.assertEqual(self.lp.seg()["idx"], len(self.segs) - 1)

    def test_rapid_to_start_while_linuxcnc_reports_a_later_line(self):
        # LinuxCNC already says line 9 (after the frame); the tool is still on its way
        line = self.lp.update(self.segs, (1.5, 2, .5), 9, key=1)
        self.assertEqual(line, 5)
        self.assertEqual(self.lp.seg()["idx"], 0)
        self.assertAlmostEqual(self.lp.seg()["t"], 0.5, places=2)

    def test_follows_the_frame_one_pass_at_a_time(self):
        lp, segs = self.lp, self.segs
        lp.update(segs, (3, 4, .5), 9, key=1)
        self.assertEqual(lp.update(segs, (.75, 1, .5), 9, key=1), 5)   # still on the rapid
        self.assertEqual(lp.update(segs, (0, 0, .2), 9, key=1), 7)     # plunging into the frame
        self.assertEqual(lp.update(segs, (0, 0, -.05), 9, key=1), 7)
        idx_plunge = lp.idx
        lp.update(segs, (1, 0, -.1), 9, key=1)
        self.assertEqual(lp.idx, idx_plunge + 1)          # first side of the first pass
        lp.update(segs, (2, .5, -.1), 9, key=1)
        lp.update(segs, (1, 1, -.1), 9, key=1)
        lp.update(segs, (0, .5, -.1), 9, key=1)
        first_pass_last = lp.idx
        # same XY on the second pass: the Z tells them apart, and the cursor never goes back
        lp.update(segs, (1, 0, -.2), 9, key=1)
        self.assertGreater(lp.idx, first_pass_last)
        self.assertEqual(segs[lp.idx].z0, -.2)
        lp.update(segs, (1, 0, -.1), 9, key=1)          # a noisy sample: no step back
        self.assertGreater(lp.idx, first_pass_last)

    def test_never_past_the_line_linuxcnc_reports(self):
        # the position matches the line-13 rapid, but LinuxCNC is only at line 7: stay within 7
        self.lp.update(self.segs, (0, 0, -.05), 7, key=1)
        line = self.lp.update(self.segs, (1, .5, 1), 7, key=1)
        self.assertLessEqual(line, 7)
        self.assertLessEqual(self.segs[self.lp.idx].line, 7)

    def test_stopped_after_the_last_move_reports_linuxcncs_later_line(self):
        lp, segs = self.lp, self.segs
        for p in ((0, 0, .5), (0, 0, -.1), (2, 0, -.1), (2, 1, -.1), (0, 1, -.1), (0, 0, -.1),
                  (0, 0, -.2), (2, 0, -.2), (2, 1, -.2), (0, 1, -.2), (0, 0, -.2), (0, 0, .5), (0, 0, 1)):
            lp.update(segs, p, 11, key=1)
        # retract done, M6 on line 11 waiting with the machine still
        self.assertEqual(lp.update(segs, (0, 0, 1), 11, key=1, moving=False), 11)

    def test_tool_parked_on_a_later_move_does_not_count_the_path_before_it(self):
        # a reset left the tool on the frame's second pass; the next run starts from there
        lp, segs = self.lp, self.segs
        for p in ((1, 0, -.2), (1, 0, -.2), (1, 0, .5), (.5, 0, .5)):   # parked, Z up, across
            self.assertEqual(lp.update(segs, p, 9, key=1), 5)
            self.assertEqual(lp.seg(), {"idx": 0, "t": 0.0})
        lp.update(segs, (0, 0, .5), 9, key=1)                 # at the frame corner
        self.assertEqual(lp.update(segs, (0, 0, -.05), 9, key=1), 7)
        self.assertEqual(lp.idx, 1)                           # the first plunge, not the second
        lp.update(segs, (1, 0, -.1), 9, key=1)
        self.assertEqual(lp.idx, 2)                           # first side of the FIRST pass
        self.assertEqual(segs[lp.idx].z0, -.1)

    def test_slow_updates_may_pass_short_segments(self):
        # an update gap while moving: the tool is two short segments on, it has travelled that far
        lp, segs = self.lp, self.segs
        lp.update(segs, (0, 0, .5), 9, key=1)
        lp.update(segs, (0, 0, -.1), 9, key=1)
        lp.update(segs, (1.9, 0, -.1), 9, key=1)
        self.assertEqual(lp.update(segs, (1, 1, -.1), 9, key=1), 7)
        self.assertEqual(lp.idx, 4)                           # side 3, side 2 passed over

    def test_new_program_starts_over(self):
        self.lp.update(self.segs, (0, 0, -.1), 9, key=1)
        self.assertGreater(self.lp.idx, 0)
        self.lp.update(self.segs, (3, 4, .5), 9, key=2)
        self.assertEqual(self.lp.idx, 0)

    def test_no_segments_or_position_falls_back_to_linuxcncs_line(self):
        self.assertEqual(self.lp.update([], (0, 0, 0), 12, key=1), 12)
        self.assertEqual(self.lp.update(self.segs, None, 12, key=1), 12)


if __name__ == "__main__":
    unittest.main()
