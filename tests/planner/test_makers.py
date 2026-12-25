#!/usr/bin/env python3
"""The examples whose sizes come out of tables (examples/makers.py): one or two of each kind built and measured against makers' lists, all that is refused said at its size, and every size that can be
chosen makes a part with its other sizes as they come. examples/makers.py does all of its table. Skipped without a Python with build123d."""
from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from test_make_examples import NODE, build_python, clean_env  # noqa: E402

RUN = """
import json, sys
sys.path.insert(0, sys.argv[1])
import makers as m
out = {"right": {}, "refused": [], "choices": {}}
for kind, rows in m.TABLE.items():
    for row in (rows[0], rows[-2]):
        out["right"][kind + " " + row[0]] = m.checked(kind, *row)["bad"]
for kind, rows in m.REFUSED.items():
    for sizes, field, word in rows:
        try:
            m.built(kind, sizes); says = "nothing"
        except ValueError as e:
            says = str(e)
        out["refused"].append([kind, field, word, says])
for kind, (name, pick) in json.load(sys.stdin).items():
    for v in pick:
        try:
            ns, _ = m.built(kind, {name: v})
            out["choices"][kind + " " + v] = "" if len(ns["part"].solids()) == 1 and ns["part"].is_valid else "no single solid"
        except ValueError as e:
            out["choices"][kind + " " + v] = str(e)
json.dump(out, sys.stdout)
"""
JOBS = """
import sys
sys.path.insert(0, sys.argv[1])
import makers as m
m.TABLE = {"pipe_flange": [q for q in m.TABLE["pipe_flange"] if q[0] in ("dn80_own", "half")], "shaft_collar": [q for q in m.TABLE["shaft_collar"] if q[0] == "12mm"]}
m.REFUSED = {}
sys.exit(m.main(["--to", sys.argv[2]]))
"""
# the choice that takes a row of the table, for each kind
ROWS = {"pipe_flange": "size", "bearing_housing": "make", "motor_plate": "motor", "t_nut": "slot", "vise_jaw": "make", "step_block": "size", "shaft_collar": "make", "shaft_coupling": "make",
        "enclosure": "inside", "heat_sink": "holds", "bus_bar": "make", "cell_holder": "cell", "port_manifold": "outlet", "front_panel": "size", "hinge": "pin"}


def pick_of(kind: str, name: str) -> list[str]:
    line = re.search(rf"(?m)^{name} = .*?# [^:]+: (.*)$", (folders.REPO / f"examples/parts/{kind}.py").read_text(encoding="utf-8"))[1]
    return [v.strip() for v in line.split("|")]


@unittest.skipUnless(build_python(), "needs a Python with build123d")
class Makers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        r = subprocess.run([build_python(), "-B", "-c", RUN, str(folders.REPO / "examples")], input=json.dumps({k: [n, pick_of(k, n)] for k, n in ROWS.items()}), env=clean_env(), capture_output=True, text=True, check=False)
        if r.returncode:
            raise AssertionError(r.stderr[-1500:])
        cls.made = json.loads(r.stdout)

    def test_the_sizes_are_those_of_the_lists(self):
        self.assertEqual(len(self.made["right"]), 2 * len(ROWS))
        for name, bad in self.made["right"].items():
            with self.subTest(name):
                self.assertEqual(bad, [])

    def test_what_does_not_go_together_is_said_at_its_size(self):
        self.assertGreater(len(self.made["refused"]), 20)
        for kind, field, word, says in self.made["refused"]:
            with self.subTest(kind=kind, field=field):
                self.assertTrue(says.startswith(f"At {field}: "), says)
                self.assertIn(word, says)

    def test_every_choice_makes_a_part_at_the_first_press(self):
        self.assertGreater(len(self.made["choices"]), 45)
        for name, says in self.made["choices"].items():
            with self.subTest(name):
                self.assertEqual(says, "")

    def test_their_programs_cut_nothing_too_hard_and_little_in_the_air(self):
        # a deep bore in steel took twice what the cutter stands, the corners round a flange were cut a second time in the air, and the spot drill stopped short of a collar's round side
        with tempfile.TemporaryDirectory() as folder:
            r = subprocess.run([build_python(), "-B", "-c", JOBS, str(folders.REPO / "examples"), folder], env=clean_env(), capture_output=True, text=True, check=False)
            self.assertEqual(r.returncode, 0, r.stderr[-1500:])
            r = subprocess.run([NODE, str(folders.REPO / "for-developers/check_load.mjs"), str(folders.REPO), folder], env={**clean_env(), "TOOLS": f"{folder}/tools.json"}, capture_output=True, text=True, check=False)
        self.assertEqual([line[:4] for line in r.stdout.splitlines() if line.strip()], ["ok  "] * 3, r.stdout + r.stderr[-800:])


if __name__ == "__main__":
    unittest.main()
