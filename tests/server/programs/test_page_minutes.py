"""The moves the page counts its time from (gcode_preview.py, sim_timing.py) against those LinuxCNC's own interpreter makes of the same program: each conversational example is as long, at its
feeds and at rapid. A subroutine that pecks, or goes down a helix at a feed of its own, once took twice the time the page had said."""
from __future__ import annotations

import math
import re
import shlex
import subprocess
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
HEAD = "G20 G17 G40 G49 G80 G90 G91.1 G94\nT3 M6 G43 H3\nS1000 M3\nG0 X0 Y0 Z1\n"


def both(gcode: str) -> tuple[float, float, float, float]:
    """(minutes at its feeds, inches at rapid) by the interpreter, then by the page"""
    with tempfile.TemporaryDirectory() as d:
        file = Path(d) / "one.ngc"
        file.write_text(gcode)
        real = canon_moves.moves(file, TOOLS)
    feeds = line_feeds(gcode)
    page = [(s.kind, math.dist((s.x0, s.y0, s.z0), (s.x1, s.y1, s.z1)), segment_feed_ipm(s, feeds)) for s in parse_gcode_segments(gcode, tool_diameters=WIDE)]
    return (sum(math.dist(m["start"], m["end"]) / m["feed"] for m in real if m["type"] == "feed"), sum(math.dist(m["start"], m["end"]) for m in real if m["type"] == "rapid"),
            sum(long / feed for kind, long, feed in page if kind != "rapid"), sum(long for kind, long, _f in page if kind == "rapid"))


@unittest.skipUnless(canon_moves.available(), "LinuxCNC's interpreter is not here")
class PageMinutes(unittest.TestCase):
    def test_the_examples_take_as_long_as_linuxcnc_reads_them(self):
        for f in sorted((folders.REPO / "examples/programs").glob("*.dp")):
            args = f.with_suffix(".args")
            r = subprocess.run([sys.executable, str(folders.REPO / "translator/dp2ngc.py"), *(shlex.split(args.read_text()) if args.exists() else []), str(f)], capture_output=True, text=True, check=True)
            with self.subTest(program=f.stem):
                feed, rapid, page_feed, page_rapid = both(r.stdout)
                self.assertLess(abs(page_feed / feed - 1), 0.05, (feed, page_feed))
                self.assertLess(abs(page_rapid / rapid - 1), 0.03, (rapid, page_rapid))

    def test_pecks_and_helices(self):
        for call in ("o<dp_hole> call [1] [0] [-1] [.1] [.2] [3] [5] [0] [.3] [0] [0] [0]", "o<dp_hole> call [1] [0] [-1] [.1] [.2] [3] [5] [0] [.3] [0] [1] [0]",
                     "o<dp_hole_line> call [0] [0] [1] [30] [4] [2] [-1] [.1] [.2] [3] [5] [0] [.6] [.05] [0] [0]", "o<dp_bolt_circle> call [0] [0] [1] [0] [5] [360] [0] [-1] [.1] [.2] [3] [5] [0] [.6] [0] [0] [0]",
                     "o<dp_helix_bore> call [0] [0] [1] [-.5] [.1] [.5] [.08] [.01] [12] [6] [8] [0]", "o<dp_thread_mill> call [0] [0] [.75] [.0625] [-.45] [.1] [.5] [0] [0] [2] [10] [10]"):
            with self.subTest(call=call):
                feed, rapid, page_feed, page_rapid = both(HEAD + call + "\nM2\n")
                self.assertLess(abs(page_feed / feed - 1), 0.01, (feed, page_feed))
                self.assertLess(abs(page_rapid - rapid), 0.02, (rapid, page_rapid))

    def test_the_interpreters_own_pecks(self):
        feed, rapid, page_feed, page_rapid = both(HEAD + "G98 G83 X1 Y0 Z-1 R.1 Q.4 F5\nX2\nG73 X3 Z-1 R.1 Q.4\nG80\nM2\n")
        self.assertAlmostEqual(page_feed, feed, 2)
        self.assertAlmostEqual(page_rapid, rapid, 2)


if __name__ == "__main__":
    unittest.main()
