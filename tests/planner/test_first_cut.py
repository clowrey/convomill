"""The plate that somebody cuts first on a mill nobody knows (examples/parts/first_cut.py): its program is as gentle as docs/first-cut.md says, whatever the shop says of its own mill, and the page says the same sizes.

    python3 tests/python_tests.py =test_first_cut"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from test_make_examples import NODE, SIM_TOOLS, build_python, clean_env  # noqa: E402

PLATES = {"first_cut": (1, (3, 2)), "first_cut_mm": (25.4, (80, 50))}          # units in an inch, the bar

# somebody's own table, where T3 is no 1/4 end mill
OWN = [{"tool": t, "diameter": d, "comment": c} for t, d, c in ((3, 0.5, "1/2 90-deg spot drill"), (1, 0.5, "1/2 end mill, 4 flute, carbide"), (2, 0.375, "3/8 end mill, 3 flute"), (7, 0.25, "1/4 end mill, 2 flute, HSS"), (9, 0.201, "#7 drill"),
       (12, 2, "2 in face mill"), (14, 6 / 25.4, "6 mm end mill, carbide"), (15, 5 / 25.4, "5 mm drill"), (22, 0.75, "3/4 end mill"), (24, 0.375, "3/8-16 tap"))]


def moves(text: str) -> list[tuple[int, dict, float]]:
    """(the line's number, its words, the feed that holds there), the cuts only"""
    out, feed = [], 0.0
    for n, line in enumerate(text.splitlines(), 1):
        w = dict(re.findall(r"([A-Z])(-?\d*\.?\d+)", re.sub(r"\(.*?\)", "", line)))
        feed = float(w.get("F", feed))
        if w.keys() & {"X", "Y", "Z"} and not line.startswith("o"):
            out.append((n, w, feed))
    return out


class FirstCut(unittest.TestCase):
    def test_gentle(self):
        for name, (k, bar) in PLATES.items():
            text = (folders.PROGRAMS / f"{name}.ngc").read_text(encoding="utf-8")
            with self.subTest(name):
                self.assertLessEqual(max(int(s) for s in re.findall(r"^S(\d+)", text, re.M)), 2500)
                self.assertEqual(len(re.findall(r"^T\d+ M6", text, re.M)), 3)
                self.assertGreater(min(float(w["Z"]) for _, w, _ in moves(text) if "Z" in w), -0.4 * k)          # nothing goes through the plate
                z = 5.0
                for n, w, _ in moves(text):         # beside the bar never lower than the step
                    z = float(w.get("Z", z))
                    if float(w.get("X", 1)) < 0 or float(w.get("Y", 1)) < 0 or float(w.get("X", 1)) > bar[0] or float(w.get("Y", 1)) > bar[1]:
                        self.assertGreaterEqual(z, -4 if k > 1 else -0.15, f"line {n}")
                walls = text.split("(WALLS OF OPEN POCKET")[1].split("\nS")[0]
                self.assertEqual(len(re.findall(r"^G1 Z-", walls, re.M)), len(re.findall(r"^G1 Z-", walls.split("\nG3")[0], re.M)), "it comes down once: nothing is finished in the air beside the step")

    @unittest.skipUnless(build_python(), "no build123d here")
    def test_as_gentle_in_any_shop(self):
        """made again in a shop with a stout and quick mill it is the same program; in one whose tools have other numbers the same with those; and where one of them is missing it says so"""
        import make_parts
        scripts = {n: (folders.REPO / f"examples/parts/{n}.py").read_text(encoding="utf-8") for n in PLATES}
        r = subprocess.run([build_python(), "-B", "-c", make_parts.BUILD, str(folders.REPO / "planner/python")], input=json.dumps(scripts), env=clean_env(), capture_output=True, text=True, check=True)
        tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", SIM_TOOLS.read_text(encoding="utf-8"), re.M)]
        jobs = []
        for name, part in json.loads(r.stdout).items():
            raw = json.loads((folders.PROGRAMS / f"{name}.cad.json").read_text(encoding="utf-8"))
            k, s = PLATES[name][0], raw["stock_bbox"]
            block = {"min": [s[a][0] / k for a in "xyz"], "max": [s[a][1] / k for a in "xyz"]}
            for table in (tools, OWN, OWN[1:]):
                jobs.append({"part": part, "options": {**raw["part_cam"], "tools": table, "maxRpm": 10000, "spindle": {"hp": 15, "full": 6000}, "machine": {"rapid": 60, "accel": 10, "change": 2, "force": 1.35}, "block": block}})
        made = json.loads(subprocess.run([NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True).stdout)
        plain = lambda t: [x for x in t.splitlines() if x and not x.startswith("(")]          # noqa: E731
        for name, (m, own, less) in zip(PLATES, zip(made[::3], made[1::3], made[2::3])):
            self.assertEqual(m["errors"], [])
            self.assertEqual(plain(m["program"]), plain((folders.PROGRAMS / f"{name}.ngc").read_text(encoding="utf-8")), name)
            self.assertEqual((own["errors"], own["tools"]), ([], [7, 3, 9] if name == "first_cut" else [14, 3, 15]), name)
            self.assertEqual(own["warnings"], [])
            self.assertLessEqual(max(int(s) for s in re.findall(r"^S(\d+)", own["program"], re.M)), 2500)
            self.assertEqual(less["errors"], [])
            self.assertRegex("; ".join(less["warnings"]), "It is meant for a 90° spot drill, which is not in the tool table")

    def test_the_page_to_print_says_the_sizes(self):
        """what docs/first-cut.md has to be measured is what the parts are"""
        doc = (folders.REPO / "docs/first-cut.md").read_text(encoding="utf-8")
        rows = {c[0]: c[1:] for c in ([q.strip() for q in line.strip("|").split("|")] for line in doc.splitlines() if line.startswith("| "))}
        for col, name in enumerate(PLATES):
            ns: dict = {}
            for m in re.finditer(r"^(\w+) = ([\d.]+)", (folders.REPO / f"examples/parts/{name}.py").read_text(encoding="utf-8"), re.M):
                ns[m[1]] = float(m[2])
            want = {"Outside step, length (X)": [ns["length"] - 2 * ns["step"]], "Outside step, width (Y)": [ns["width"] - 2 * ns["step"]], "Outside step, how deep": [ns["step_deep"]], "Pocket, X and Y": [ns["pocket_wide"], ns["pocket_long"]],
                    "Pocket, depth": [ns["pocket_deep"]], "Slot, width and depth": [ns["slot"], ns["slot_deep"]], "Bore, along X and along Y": [ns["bore"]] * 2, "Boss in it, along X and along Y": [ns["boss"]] * 2, "Bore, depth": [ns["bore_deep"]],
                    "Holes, middle to middle, X and Y": [ns["length"] - 2 * ns["hole_in"], ns["width"] - 2 * ns["hole_in"]], "Holes, diameter": [ns["hole"]], "Thickness of the whole plate": [ns["high"]]}
            for what, sizes in want.items():
                self.assertEqual([float(v) for v in rows[what][col].split(",")], [round(v, 4) for v in sizes], f"{name}: {what}")


if __name__ == "__main__":
    unittest.main()
