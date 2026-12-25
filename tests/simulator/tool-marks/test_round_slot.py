#!/usr/bin/env python3
"""Surface finish in the round ends of a slot: a ray that comes from one piece of the cutter's way into the next and stops at a ridge between them has met the wall. It was lit as a floor there,
and the ends of slots had white flecks. Drawn with the page's own ray tracer and no page, by Mesa, in memory (tests/helpers/round_slot.mjs). Skipped without node or Mesa's EGL and GLES."""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from array import array
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from test_height_map import Screen
from test_make_examples import NODE
from test_under_metal import draw


@unittest.skipUnless(Path(NODE).exists(), "no node here")
class RoundSlot(unittest.TestCase):
    def test_no_wall_is_lit_as_a_floor(self) -> None:
        try:
            screen = Screen()
        except (OSError, AttributeError) as e:
            raise unittest.SkipTest(f"no Mesa here: {e}") from e
        with tempfile.TemporaryDirectory() as d:
            subprocess.run([NODE, str(folders.REPO / "tests/helpers/round_slot.mjs"), d], check=True)
            draw(screen, Path(d))
            q, got = json.loads((Path(d) / "scenes.json").read_text()), array("f", (Path(d) / "drawn.bin").read_bytes())
        n, eye, wall, top = q["n"], q["eye"], [], []
        for j in range(n):
            for i in range(n):
                depth, *rgb = got[4 * (j * n + i):4 * (j * n + i) + 4]
                if depth >= 1:
                    continue
                x, y, far = ((i + 0.5) / n * 2 - 1) * q["half"], ((j + 0.5) / n * 2 - 1) * q["half"], (depth * 2 - 1) * q["deep"]
                p = [q["mid"][k] + x * eye["r"][k] + y * eye["u"][k] + far * eye["f"][k] for k in range(3)]
                if abs(p[0]) > 0.52 and -0.18 < p[2] < -0.02 and abs(p[0]) < 0.9:
                    wall.append(sum(rgb))
                elif p[2] > -1e-3:
                    top.append(sum(rgb))
        self.assertGreater(len(wall), 500)
        bright = sorted(top)[len(top) // 2]
        # (one ray in some thousands may still end at a tooth that is not told right; there were a hundred)
        self.assertLess(sum(v > 0.93 * bright for v in wall), 3, "places on the wall as bright as the top")


if __name__ == "__main__":
    unittest.main()
