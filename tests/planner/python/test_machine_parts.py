#!/usr/bin/env python3
"""The sizes that the ready-made parts share (planner/python/machine_parts.py): the same screws, cords and buttons as the page has them, parallel pipe threads, and every port with room for its thread."""
from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import mill  # noqa: E402
import machine_parts as s  # noqa: E402
from test_make_examples import NODE  # noqa: E402

WORDS = """import { SCREWS } from './planner/holes/screw_sizes.js'; import { CORDS } from './page/build-by-hand/shapes_data.js'; import * as D from './page/build-by-hand/shapes_data.js';
const rows = Object.values(D).filter(Array.isArray).flat().filter((r) => r && r.id); console.log(JSON.stringify({ screws: SCREWS, inch: CORDS, mm: rows.filter((r) => r.t === 'orm').map((r) => r.s), rows: Object.fromEntries(rows.filter((r) => /^(button|fan)-/.test(r.id)).map((r) => [r.id, r.s])) }));"""


class MachineParts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.page = json.loads(subprocess.run([NODE, "--input-type=module", "-e", WORDS], cwd=folders.REPO, capture_output=True, text=True, check=True).stdout)

    def setUp(self):
        mill.reset()
        mill.units("mm")

    def test_screws_are_those_of_the_page(self):
        theirs = {q["name"]: q for q in self.page["screws"]}
        for name, row in {**s.SCREWS_INCH, **s.SCREWS_MM}.items():
            if name in ("5/8", "3/4", "M2.5", "M16", "M20"):
                self.assertNotIn(name, theirs)          # (the page has none so small or so thick)
                continue
            q = theirs[name]
            self.assertEqual(q["units"], "mm" if name in s.SCREWS_MM else "inch")
            self.assertEqual(row[1:], (q["hole"], q["head"], q["sink"], q["flat"]), name)

    def test_a_screw_is_the_same_by_its_size_and_by_its_thread(self):
        for a, b in (("M4", "M4x0.5"), ("1/4-20", "1/4-28"), ("#10-32", "#10")):
            self.assertEqual(s.screw_room(a), s.screw_room(b))
            self.assertEqual([round(v, 5) for v in s.screw_room(a)], [getattr(s.screw(a), k) for k in ("size", "hole", "head", "sink")])
        with self.assertRaises(ValueError):
            s.screw_hole("M16", 20)          # (no flat head is known for it)

    def test_what_clamps_a_shaft_is_known_up_to_its_last_size(self):
        self.assertEqual(s.clamp_for(20, "mm")[0], "M5")
        self.assertEqual([s.clamp_for(50, "mm")[0], s.clamp_for(51, "mm"), s.clamp_for(2.01)], ["M8", None, None])

    def test_a_part_that_was_kept_before_stays_what_it_was_in_the_other_unit(self):
        self.assertEqual(s.as_made("inch", 0.75, "mm", 19.05, 4.7625, 0), ("inch", 0.75, 0.1875, 0))
        self.assertEqual(s.as_made("mm", 6, "inch", 0.236220472, 0.039370079), ("mm", 6, 1))
        self.assertEqual(s.as_made("mm", 6, "mm", 6, 1), ("mm", 6, 1))
        # (it was typed so, and got what is usual in inches)
        self.assertEqual(s.as_made("inch", 0.7874, "mm", 19.99996)[0], "inch")
        # another bore now: that one says which it is
        self.assertEqual([s.as_made("inch", 0.75, "mm", 20, 5), s.as_made("inch", 0.75, "mm", 25.4)], [("mm", 20, 5), ("inch", 1)])

    def test_cords_buttons_and_fans_are_those_of_the_page(self):
        for name, row in s.CORDS.items():
            if name.endswith(" in"):
                deep, wide = self.page["inch"][str(float(name.split()[0]))][:2]
                theirs = [float(name.split()[0]) * 25.4, *(v * 25.4 for v in (*deep, *wide))]
            else:
                q = next(r for r in self.page["mm"] if r["cord"] == float(name.split()[0]))
                theirs = [q["cord"], *q["deep"], *q["wide"]]
            for a, b in zip(row, theirs):
                self.assertAlmostEqual(a, b, delta=0.006, msg=name)
        for mine, theirs in (("push button 16 mm", "button-16"), ("push button 22 mm", "button-22")):
            self.assertEqual(s.HOLES[mine], (self.page["rows"][theirs]["d"], self.page["rows"][theirs]["next"]))
        for mm in (40, 60, 80):
            q = self.page["rows"][f"fan-{mm}"]
            self.assertEqual(s.FANS[f"fan {mm} mm"], (q["open"], q["sq"], q["hole"], q["face"]))

    def test_sizes_come_in_the_unit_of_the_script(self):
        self.assertEqual((s.screw("M4").hole, s.cord("2 mm").wide), (4.5, 2.9))
        mill.reset()
        mill.units("inch")
        self.assertAlmostEqual(s.screw("#8-32").hole, 0.177, places=4)
        self.assertAlmostEqual(s.port("1/4 NPT").room, 22 / 25.4, places=4)
        with self.assertRaises(ValueError):
            s.screw("M7")

    def test_every_port_has_room_for_its_thread_and_its_bore(self):
        for name in s.PORTS:
            p = s.port(name)
            self.assertLess(p.turns, p.deep, name)
            self.assertLess(p.bore, p.drill, name)
            self.assertGreater(p.room, p.size, name)
            if p.mouth:
                wide, deep, steep = p.mouth
                self.assertGreater(wide - 2 * deep * s.tan(s.radians(steep)), p.size - 0.05, name)          # (the thread begins inside of the mouth)

    def test_parallel_pipe_threads_are_known_and_tapped_by_hand(self):
        q = mill.thread_spec("G1/4")
        self.assertEqual((q["name"], q["kind"]), ("G1/4-19", "bsp"))
        self.assertAlmostEqual(q["major"] * 25.4, 13.157, places=3)
        self.assertEqual(mill.thread_spec("G 1/2-14")["name"], "G1/2-14")
        for wrong in ("G1/4-20", "G5/8"):
            with self.assertRaises(ValueError):
                mill.thread_spec(wrong)


if __name__ == "__main__":
    unittest.main()
