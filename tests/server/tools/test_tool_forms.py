"""A cutter's shape is read from its words the same way here as in the page (planner/tools/tool_forms.js, test_part_forms.mjs): both read tests/test-data/tool_forms.json."""
import json
import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from tool_forms import form_use, round_shape  # noqa: E402
from tool_profile import parse_tool_profile, tool_use  # noqa: E402

CASES = json.loads((folders.REPO / "tests/test-data/tool_forms.json").read_text(encoding="utf-8"))


class ToolForms(unittest.TestCase):
    def test_a_corner_rounding_cutter_s_shape(self):
        for words, d, r, small, straight in CASES["rounds"]:
            with self.subTest(words):
                got = round_shape(words, d)
                if not r:
                    self.assertIsNone(got)
                    continue
                for value, want in ((got["corner_radius"], r), (got["tip_dia"], small), (got["head_height"], straight)):
                    self.assertAlmostEqual(value, want, delta=1e-4)
                p = parse_tool_profile(words, d)
                self.assertEqual((p["shape"], p["corner_radius"], p["tip_dia"]), ("round", got["corner_radius"], got["tip_dia"]))
                self.assertEqual(tool_use(words, p["shape"]), "other")
        # what is not said is drawn as wide as it can be
        self.assertAlmostEqual(round_shape("1/8 R corner rounding mill", 0.625)["tip_dia"], 0.375)

    def test_what_other_cutters_are(self):
        for words, use in CASES["uses"]:
            with self.subTest(words):
                self.assertEqual(form_use(words.lower()), use)
        for words, d in (("1/2 roughing end mill", 0.5), ("step drill 3/16 to 1/2", 0.5), ("1 in annular cutter", 1), ("1/2 spot facer", 0.5), ("#404 woodruff cutter", 0.5)):
            self.assertEqual(tool_use(words, parse_tool_profile(words, d)["shape"]), "other", words)


if __name__ == "__main__":
    unittest.main()
