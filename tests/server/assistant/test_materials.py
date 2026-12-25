#!/usr/bin/env python3
"""The assistant's own programs (server/assistant/cad_cam_engine.py) go by the same speeds and the same names of materials as the page
(planner/speeds-and-feeds/part_materials.js): the two copies are held together here. And what is to be cut dry gets no coolant."""
from __future__ import annotations

import json
import subprocess
import unittest

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_examples as te
from test_examples import engine

NAMES = """|6061|6061-T6|7075|MIC-6|aluminium|steel|1018|1018 CRS|A36|12L14|1045|S355|1.0503|hot rolled steel 5 x 2000|aluminized steel|304|304 steel|316L|17-4 PH|1.4301|brass|C360|360
4140|4140 PH|4140 steel|4140 annealed|annealed 4340|4130|8620|6150 steel|52100|1095|steel 1.7035|42CrMo4|P20|pre-hardened steel|prehard 4140|4140 28-32 HRC|O1|A2 tool steel|D2|H13|1.2080 tool steel
cast iron|gray iron|ductile iron 65-45-12|GG25|bronze|C932|aluminum bronze|aluminium bronze C954|copper|C110|titanium|Ti-6Al-4V|6al4v|delrin|nylon 6|HDPE 2 x 2000 mm|ABS|acrylonitrile|polycarbonate
acrylic|PMMA|plexiglass|oak|plywood|MDF|softwood pine|tooling board|polyurethane foam|G10|FR4|fr-4 glass epoxy|carbon fiber|carbon plate|carbon steel plate|phenolic
inconel 718|hastelloy|magnesium AZ31|beryllium copper|hardened D2|hardened steel 58 HRC|D2 60 HRC|AR500 plate|AR400 steel|unobtainium|  ALUMINUM  6061 |tool\tsteel""".replace("\n", "|").split("|")


class Materials(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        code = "import(process.argv[1]).then((m) => console.log(JSON.stringify([m.MATERIALS, m.CARBIDE, JSON.parse(process.argv[2]).map(m.materialOf), Object.keys(m.MATERIALS).map(m.wordOf)])))"
        r = subprocess.run([te.NODE, "-e", code, (folders.REPO / "planner/speeds-and-feeds/part_materials.js").as_uri(), json.dumps(NAMES)], capture_output=True, text=True, check=True, timeout=60)
        cls.table, cls.carbide, cls.names, cls.words = json.loads(r.stdout)

    def test_the_same_numbers(self) -> None:
        self.assertEqual(engine.CUTTING, {k: {q: m[q] for q in ("drill", "mill", "turn", "tooth", "deep")} for k, m in self.table.items()})
        self.assertEqual(engine.CARBIDE, self.carbide)
        self.assertEqual(engine.POWER, {k: m["power"] for k, m in self.table.items()})
        self.assertEqual(set(engine.DRY), {k for k, m in self.table.items() if m.get("dry")})

    def test_the_same_names(self) -> None:
        for name, there in zip(NAMES, self.names):
            with self.subTest(name):
                self.assertEqual(engine.material_of(name), there)
        self.assertEqual(set(self.names) - {None}, set(self.table))                       # each has a name that finds it

    def test_the_list_of_programs_says_it_in_a_word(self) -> None:
        said = [te.server.block_words({"part_script": "x", "stock": {"x": 4, "y": 3, "z": 1}, "part_cam": {"material": k}}).split(", ")[-1] for k in self.table]
        self.assertEqual(said, self.words)

    def test_dry_ones_get_no_coolant(self) -> None:
        for name, wet in (("1018", True), ("4140 PH", True), ("titanium", True), ("cast iron", False), ("oak", False), ("G10", False)):
            r = engine.compile_spec_to_dp({"name": "T", "material": name, "stock": {"x": 4, "y": 3, "z": 0.5}, "features": [{"type": "hole", "at": [[1, 1]], "dia": 0.25, "depth": "through"}]}, [{"tool": 9, "diameter": 0.25, "comment": "1/4 drill"}])
            self.assertEqual("M8" in r["dp_text"], wet, name)
            self.assertEqual(any("cut dry" in w for w in r["warnings"]), not wet, name)


if __name__ == "__main__":
    unittest.main()
