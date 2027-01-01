"""The way the page shows for a cycle (gcode_preview.py) against the one LinuxCNC's own interpreter makes of its subroutine: the same places in the same order, to a thousandth, in the same time. The minutes alone
(test_page_minutes.py) don't show it: a bore of 1/8 in with a 2.5 mm cutter once had its rough rounds drawn on the finished wall, 0.008 in beside where LinuxCNC makes them. Nor do the places alone:
a slot's way down along it, at the plunge feed, was once counted at the cutting feed, and half its minutes were missing."""
from __future__ import annotations

import bisect
import itertools
import math
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import canon_moves  # noqa: E402
from gcode_preview import parse_gcode_segments  # noqa: E402
from sim_timing import line_feeds, segment_feed_ipm  # noqa: E402

TOOLS = folders.REPO / "linuxcnc/practice-machine/tool.tbl"
WIDE = {int(m[1]): float(m[2]) for m in re.finditer(r"^T(\d+) .*?\bD([\d.]+)", TOOLS.read_text(), re.M)}
THOUSANDTH = 0.0013         # (arcs are straight pieces here, up to 0.0008 in off a big one)


def ways(call: str, tool: int, mm: bool = False, high: float = 1) -> tuple[list, list, float, float]:
    """[(kind, start, end)] in inches: the interpreter's, then the page's, of a call from `high` inches; and the minutes of the feed moves of both"""
    gcode = f"{'G21' if mm else 'G20'} G17 G40 G49 G80 G90 G91.1 G94\nT{tool} M6 G43 H{tool}\nS1000 M3\nG0 X0 Y0 Z{25 * high if mm else high}\n{call}\nM2\n"
    with tempfile.TemporaryDirectory() as d:
        file = Path(d) / "one.ngc"
        file.write_text(gcode)
        real = [((m["type"], tuple(m["start"]), tuple(m["end"])), m["feed"]) for m in canon_moves.moves(file, TOOLS)]
    feeds = line_feeds(gcode)
    page = [(("rapid" if s.kind == "rapid" else "feed", (s.x0, s.y0, s.z0), (s.x1, s.y1, s.z1)), segment_feed_ipm(s, feeds)) for s in parse_gcode_segments(gcode, tool_diameters=WIDE)]
    both = real, [m for m in page if math.dist(m[0][1], m[0][2]) > 1e-9]
    return *([m for m, _feed in w] for w in both), *(sum(math.dist(m[1], m[2]) / feed for m, feed in w if m[0] == "feed") for w in both)


def away(place, move) -> float:
    _kind, a, b = move
    d = [q - p for p, q in zip(a, b)]
    long = sum(v * v for v in d)
    t = max(0.0, min(1.0, sum((v - p) * q for v, p, q in zip(place, a, d)) / long)) if long else 0.0
    return math.dist(place, [p + t * q for p, q in zip(a, d)])


def stray(one: list, other: list) -> tuple[float, tuple]:
    """how far the places of one way are at most from the same stretch of the other, and where"""
    far = [list(itertools.accumulate((math.dist(m[1], m[2]) for m in w), initial=0.0)) for w in (one, other)]
    room, worst = 0.06 + 1.5 * abs(far[0][-1] - far[1][-1]), (0.0, ())
    for k, (kind, a, b) in enumerate(one):
        n = max(1, math.ceil(math.dist(a, b) / 0.04))
        for i in range(1, n + 1):
            place, at = tuple(p + (q - p) * i / n for p, q in zip(a, b)), far[0][k] + (far[0][k + 1] - far[0][k]) * i / n
            near = other[max(0, bisect.bisect_left(far[1], at - room) - 1):bisect.bisect_right(far[1], at + room)]
            off = min((away(place, m) for m in near if m[0] == kind), default=9.0)
            if off > worst[0]:
                worst = (off, (kind, *(round(v, 4) for v in place)))
    return worst


@unittest.skipUnless(canon_moves.available(), "LinuxCNC's interpreter is not here")
class PageWay(unittest.TestCase):
    def same(self, call: str, tool: int, mm: bool = False, high: float = 1):
        with self.subTest(call=call, tool=tool):
            real, page, minutes, page_minutes = ways(call, tool, mm, high)
            self.assertLess(abs(page_minutes / minutes - 1), 0.01, (minutes, page_minutes))
            for one, other, whose in ((real, page, "LinuxCNC's"), (page, real, "the page's")):
                off, where = stray(one, other)
                self.assertLess(off, THOUSANDTH, f"{whose} way is off the other at {where}")

    def test_a_stray_is_found(self):
        real, page, *_minutes = ways("o<dp_circle> call [1] [1] [.125] [-.2] [.1] [.4] [3] [0] [2.36] [3] [.0246] [.008] [0] [.0492] [0]", 138)
        self.assertLess(stray(real, page)[0], THOUSANDTH)
        beside = [(kind, *((x + 0.005 * (z < 0.05), y, z) for x, y, z in ends)) for kind, *ends in page]
        self.assertGreater(stray(real, beside)[0], 0.0025)

    def test_bores_hardly_wider_than_the_cutter(self):
        # dia, stock for the last round, stepover, 1: inside / 3: pocket, helix. T138: 0.0984
        for dia, fin, step, kind, helix in ((.125, .008, .0492, 3, 0), (.125, .008, .0492, 3, 1), (.2, .03, 0, 3, 0), (.2, .03, 0, 1, 1), (.2, .008, 0, 1, 0), (.11, .004, 0, 1, 0), (.2, 0, 0, 0, 1), (.2, .03, 0, 2, 0)):
            self.same(f"o<dp_circle> call [1] [1] [{dia}] [-.2] [.1] [.4] [{kind}] [0] [10] [3] [.05] [{fin}] [0] [{step}] [{helix}]", 138)
        for dia, fin in ((.13, 0), (.12, .004), (.105, 0), (.1006, .004), (.2, .01)):
            self.same(f"o<dp_helix_bore> call [1] [1] [{dia}] [-.3] [.1] [.5] [.03] [{fin}] [12] [6] [8] [0]", 138)
        for dia, z, pitch, fin, way in ((1, -.5, .08, .01, 1), (.688, -.55, .03, .01, 0), (.9, -.3, .3, 0, 0)):          # wider than the helix: opened out layer by layer
            self.same(f"o<dp_helix_bore> call [1] [1] [{dia}] [{z}] [.1] [.5] [{pitch}] [{fin}] [12] [6] [8] [{way}]", 3)
        self.same("o<dp_circle> call [25] [25] [3.2] [-5] [2.5] [10] [3] [0] [60] [30] [1] [.2] [0] [0] [1]", 138, mm=True)

    def test_frames_hardly_wider_than_the_cutter(self):
        for w, h, r, kind, way, turned in ((.3, .125, .0625, 3, 0, 0), (.3, .125, .0625, 3, 1, 0), (.125, .3, 0, 3, 1, 0), (.125, .3, .06, 3, 0, 30), (.3, .125, .0625, 1, 0, 0), (.3, .125, .0625, 4, 0, 0), (.3, .2, .05, 2, 1, 0)):
            self.same(f"o<dp_frame> call [1] [1] [{w}] [{h}] [{r}] [-.2] [.1] [.4] [{kind}] [{way}] [10] [3] [.05] [.008] [0] [0] [{turned}]", 138)

    def test_every_round_and_every_pass(self):
        self.same("o<dp_circle> call [1] [1] [4] [-.3] [.1] [.4] [3] [0] [10] [3] [.2] [.01] [0] [.1] [0]", 3)
        self.same("o<dp_circle> call [1] [1] [1] [-1] [.1] [.4] [1] [0] [10] [3] [.02] [.01] [0] [.1] [1]", 3)
        self.same("o<dp_frame> call [1] [1] [6] [5] [.3] [-.2] [.1] [.4] [3] [0] [10] [3] [.2] [.01] [0] [.08] [0]", 3)
        self.same("o<dp_frame> call [1] [1] [2] [1] [.3] [-1.2] [.1] [.4] [1] [0] [10] [3] [.02] [.01] [0] [0] [0]", 3)

    def test_threads(self):
        for major, pitch, outside, left, passes, tool in ((.112, .025, 0, 0, 2, 601), (.112, .025, 1, 0, 2, 601), (.164, .03125, 0, 1, 3, 603), (.25, .05, 0, 0, 2, 27), (.5, 1 / 13, 1, 1, 2, 606), (.5, 1 / 13, 0, 0, 1, 606)):
            self.same(f"o<dp_thread_mill> call [1] [1] [{major}] [{pitch:.6f}] [-.3] [.05] [.3] [{outside}] [{left}] [{passes}] [6] [6]", tool)
        self.same("o<dp_npt_thread_mill> call [1] [1] [.54] [.0555556] [0] [-.4] [.1] [.3] [1.7899] [0] [0] [2] [1] [6] [6]", 3)

    def test_the_other_cycles(self):
        for call, tool in (("o<dp_slot> call [1] [-1] [1.5] [.25] [-.2] [.1] [.5] [90] [.1] [0] [0] [12] [5] [0] [1]", 3), ("o<dp_slot> call [0] [0] [1.2] [.5] [-.1] [.1] [.5] [0] [.1] [0] [.01] [12] [5] [0] [0]", 3),
                           ("o<dp_face_mill> call [1] [1] [2] [1.2] [-.06] [.1] [.5] [0] [.03] [.15] [.1] [.01] [16] [6] [12]", 3), ("o<dp_face_mill> call [0] [0] [1.5] [1] [-.05] [.1] [.5] [30] [.05] [0] [0] [0] [16] [6] [0]", 3),
                           ("o<dp_rect_boss> call [0] [0] [1.2] [.8] [.15] [2.2] [1.8] [-.2] [.1] [.5] [15] [.1] [0] [.015] [14] [6] [10] [0]", 3),
                           ("o<dp_circ_boss> call [0] [0] [.8] [1.6] [-.2] [.1] [.5] [.1] [0] [.01] [14] [6] [10] [0]", 3), ("o<dp_chamfer> call [-1] [1] [1.2] [.05] [90] [0] [0] [.1] [.5] [1] [12] [6] [1]", 7),
                           ("o<dp_ellipse> call [1] [1] [2.4] [1.4] [-.2] [.1] [.5] [20] [0] [.1] [0] [.02] [14] [6] [10] [0]", 3), ("o<dp_polygon> call [0] [0] [1.6] [6] [0] [-.2] [.1] [.5] [0] [0] [.1] [0] [.015] [14] [6] [10] [0]", 3),
                           ("o<dp_oval_bowl> call [-1] [1.5] [0] [-.35] [2] [1.1] [.08] [.05] [30] [12] [5] [.5] [1]", 3)):
            self.same(call, tool)

    def test_down_a_slope_and_the_last_round_at_their_own_feeds(self):
        # (plunge feed a third of the feed; a last round slower than the others, then faster)
        for ff in (5, 40):
            for call, tool in ((f"o<dp_circle> call [0] [0] [.5] [-.25] [.1] [.5] [1] [0] [12] [4] [.05] [.01] [{ff}] [0] [1]", 3), (f"o<dp_circle> call [0] [0] [1.5] [-.25] [.1] [.5] [3] [1] [12] [4] [.1] [.01] [{ff}] [0] [1]", 3),
                               (f"o<dp_slot> call [0] [0] [2] [.3] [-.25] [.1] [.5] [20] [.1] [0] [.01] [16] [5] [{ff}] [0]", 3), (f"o<dp_slot> call [0] [0] [.5] [.5] [-.25] [.1] [.5] [0] [.1] [0] [.01] [16] [5] [{ff}] [1]", 3),
                               (f"o<dp_polygon> call [0] [0] [1.5] [6] [.2] [-.25] [.1] [.5] [0] [1] [.1] [0] [.01] [16] [5] [{ff}] [0]", 3), (f"o<dp_polygon> call [0] [0] [1.5] [5] [0] [-.25] [.1] [.5] [10] [0] [.1] [0] [.01] [16] [5] [{ff}] [1]", 3),
                               (f"o<dp_ellipse> call [0] [0] [1.5] [1] [-.25] [.1] [.5] [0] [1] [.1] [0] [.01] [16] [5] [{ff}] [0]", 3), (f"o<dp_ellipse> call [0] [0] [1.5] [1] [-.25] [.1] [.5] [30] [0] [.1] [0] [.01] [16] [5] [{ff}] [1]", 3),
                               (f"o<dp_rect_boss> call [0] [0] [1] [.6] [.1] [1.3] [.9] [-.2] [.1] [.5] [0] [.1] [0] [.01] [16] [5] [{ff}] [0]", 3), (f"o<dp_circ_boss> call [0] [0] [.8] [1.2] [-.2] [.1] [.5] [.1] [0] [.01] [16] [5] [{ff}] [0]", 3),
                               (f"o<dp_keyway> call [0] [0] [1.2] [.4] [-.2] [.1] [.5] [15] [.1] [.01] [16] [5] [{ff}] [0]", 3), (f"o<dp_face_mill> call [0] [0] [2] [1.2] [-.06] [.1] [.5] [0] [.1] [0] [.1] [.01] [16] [5] [{ff}]", 3),
                               (f"o<dp_tslot> call [0] [0] [1.5] [.5] [.4] [-.4] [0] [.2] [.1] [.5] [.4] [0] [16] [5] [{ff}]", 3), (f"o<dp_helix_bore> call [0] [0] [.9] [-.3] [.1] [.5] [.08] [.01] [16] [5] [{ff}] [0]", 3),
                               (f"o<dp_frame> call [0] [0] [1.5] [1] [.2] [-.2] [.1] [.5] [3] [0] [16] [5] [.1] [.01] [{ff}] [.1] [0]", 3), (f"o<dp_cavity_rect> call [0] [0] [1.5] [1] [.2] [-.2] [.1] [.5] [0] [16] [5] [.1] [.01] [{ff}] [.1] [0]", 3)):
                self.same(call, tool)
        self.same("o<dp_cavity_rect> call [0] [0] [1.5] [1] [.2] [-.2] [.1] [.5] [0] [16] [5] [.1] [.01] [0] [.1] [0]", 3)

    def test_a_step_wider_than_linuxcnc_goes(self):
        for sides in (3, 4, 5, 8):          # (a triangle's is under half the cutter: narrower than what comes with no step typed)
            for step in (0, .2, .3):
                self.same(f"o<dp_polygon> call [0] [0] [2] [{sides}] [0] [-.1] [.1] [.5] [0] [0] [.1] [{step}] [0] [14] [6] [10] [0]", 3)
        for call in ("o<dp_face_mill> call [0] [0] [2] [2] [-.05] [.1] [.5] [0] [.05] [.24] [0] [0] [16] [6] [0]", "o<dp_cone_bore> call [0] [0] [0] [-.3] [2] [1.4] [.05] [.24] [0] [12] [5] [.5] [0]",
                     "o<dp_rect_boss> call [0] [0] [.6] [.6] [.1] [2.2] [2.2] [-.1] [.1] [.5] [0] [.1] [.225] [0] [14] [6] [10] [0]", "o<dp_circ_boss> call [0] [0] [.6] [2.2] [-.1] [.1] [.5] [.1] [.24] [0] [14] [6] [10] [0]",
                     "o<dp_slot> call [0] [0] [3] [1.8] [-.1] [.1] [.5] [0] [.1] [.24] [0] [12] [5] [0] [0]", "o<dp_ellipse> call [0] [0] [2.6] [1.8] [-.1] [.1] [.5] [0] [0] [.1] [.24] [0] [14] [6] [10] [0]",
                     "o<dp_oval_bowl> call [0] [0] [0] [-.3] [2.2] [1.6] [.08] [.24] [0] [12] [5] [.5] [0]", "o<dp_stadium_bowl> call [0] [0] [0] [-.3] [2.2] [1.6] [.08] [.24] [0] [12] [5] [.5] [0]",
                     "o<dp_tslot> call [0] [0] [1.5] [0] [1.3] [-.2] [0] [.2] [.1] [.5] [.4] [.24] [12] [5] [0]", "o<dp_circle> call [0] [0] [2.6] [-.1] [.1] [.5] [3] [0] [12] [5] [.1] [0] [0] [.24] [0]",
                     "o<dp_frame> call [0] [0] [2.6] [1.8] [.2] [-.1] [.1] [.5] [3] [0] [12] [5] [.1] [0] [0] [.24] [0]"):
            self.same(call, 3)

    def test_no_second_plane_above_the_first(self):
        # (a face is then fed down to from where the tool is; the others go down quickly either way)
        for high in (1, .3, .05):
            for r2 in (.1, .05):
                self.same(f"o<dp_face_mill> call [.8] [.8] [1] [.6] [-.03] [.1] [{r2}] [0] [0] [0] [0] [.01] [20] [5] [0]", 138, high=high)
                self.same(f"o<dp_slot> call [.8] [.8] [1] [.3] [-.1] [.1] [{r2}] [0] [0] [0] [0] [20] [5] [0] [0]", 3, high=high)
                self.same(f"o<dp_circle> call [.8] [.8] [1] [-.1] [.1] [{r2}] [3] [0] [20] [5] [0] [0] [0] [0] [0]", 3, high=high)

    def test_bowls_domes_and_loops(self):
        for call in ("o<dp_trochoid_slot> call [1] [0] [1.5] [.5] [-.25] [.1] [.5] [30] [.15] [.05] [20] [5] [0]", "o<dp_trochoid_slot> call [0] [0] [.5] [.5] [-.25] [.1] [.5] [0] [.15] [.05] [20] [5] [1]",
                     "o<dp_stadium_bowl> call [1] [1] [0] [-.3] [2] [1] [.1] [0] [25] [14] [5] [.5] [0]", "o<dp_stadium_bowl> call [0] [0] [0] [-.3] [1] [1] [.1] [0] [0] [14] [5] [.5] [1]",
                     "o<dp_dish_sphere> call [1] [1] [0] [-.2] [1.2] [.1] [0] [0] [14] [5] [.5] [0]", "o<dp_dish_sphere> call [1] [1] [0] [-.2] [1.2] [.1] [0] [1] [14] [5] [.5] [1]",
                     "o<dp_cavity_hemi> call [1] [1] [0] [.5] [.1] [14] [.5] [1]", "o<dp_cavity_toroid> call [1] [1] [0] [.6] [.3] [.1] [14] [.5]"):
            self.same(call, 3)

    def test_clear_of_the_wall_in_millimetres(self):
        # (LinuxCNC's cycles stand off by round figures: 2.5 mm where it is 0.1 in)
        for call, tool in (("o<dp_thread_mill> call [20] [0] [12] [1.75] [-6] [2] [10] [1] [0] [2] [250] [80]", 27), ("o<dp_npt_thread_mill> call [0] [0] [17.1] [1.411] [0] [-6] [2] [10] [1.7899] [1] [0] [2] [1] [250] [80]", 27),
                           ("o<dp_keyway> call [0] [0] [30] [10] [-5] [2] [10] [15] [2] [.2] [400] [120] [150] [0]", 3), ("o<dp_rect_boss> call [0] [0] [25] [15] [2] [40] [30] [-5] [2] [10] [0] [2] [0] [.2] [400] [120] [150] [0]", 3),
                           ("o<dp_circ_boss> call [0] [0] [20] [35] [-5] [2] [10] [2] [0] [.2] [400] [120] [150] [0]", 3), ("o<dp_chamfer> call [0] [0] [30] [1] [90] [0] [0] [2] [10] [1] [300] [120] [0]", 7)):
            self.same(call, tool, mm=True)

    def test_a_long_pocket_is_not_cut_short(self):
        # 2100 rounds (6 in wide with a 1/8 in cutter, a hundredth a pass, makes 2465: a day's work, and one somebody does)
        _real, _page, minutes, page_minutes = ways("o<dp_circle> call [0] [0] [.2] [-.95] [.1] [.5] [3] [0] [30] [10] [.0005] [0] [0] [.05] [0]", 1)
        self.assertLess(abs(page_minutes / minutes - 1), 0.01, (minutes, page_minutes))


if __name__ == "__main__":
    unittest.main()
