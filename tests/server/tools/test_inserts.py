"""Mills that can't go straight down, as the service reads them (tool_profile.py): never taken for an end mill."""
import json
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import server  # noqa: F401  (it knows where tool_profile.py is)
from tool_profile import cuts_center, cutting_edge, parse_tool_profile, tool_use


def use(comment: str, d: float = 1.0) -> str:
    return tool_use(comment, parse_tool_profile(comment, d)["shape"])


class Inserts(unittest.TestCase):
    def test_no_end_mill_of_a_cutter_without_a_center(self):
        for text in ("1 in indexable end mill", "16 mm end mill APKT1003, 2 inserts", "[FLAT] 1 in shoulder mill", "1/2 end mill, 4 flute, no center", "1/2 end mill, non-center cutting", "1 in high feed end mill, 2 inserts, no center"):
            self.assertFalse(cuts_center(text), text)
            self.assertEqual(use(text), "other", text)

    def test_the_same_words_mean_the_same_to_the_planner(self):
        for text, center in json.loads((folders.REPO / "tests/test-data/tool_forms.json").read_text(encoding="utf-8"))["center"]:
            self.assertEqual(cuts_center(text), center, text)

    def test_the_others_are_what_they_were(self):
        for text, was in (("1/2 end mill, 4 flute, carbide", "mill"), ("1/2 end mill, center cutting", "mill"), ("1 in indexable end mill, center cutting", "mill"), ("1 in indexable drill, 2 inserts", "drill"),
                          ("[CHAMFER 90 T0.3] 3/4 indexable chamfer mill", "chamfer"), ("2 in face mill, 4 inserts", "other"), ("1/4-20 tap", "tap"), ("1/2 spot drill", "spot"), ("", "")):
            self.assertEqual(use(text), was, text)
        self.assertEqual(cutting_edge("1 in indexable end mill", "other"), "carbide")


if __name__ == "__main__":
    unittest.main()
