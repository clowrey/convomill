"""A program for a whole part at its turns: what is read from it, where the zeros are, and the run: on, ended to find the zero, taken up again."""
import json
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import canon_moves
import server
import test_make_examples as made_examples
from test_server import make_backend
from tool_lengths import ToolLengths, rest_of, stops
from turned_zero import Turns, holding_at, holdings, off_words, places, question

HEAD = "(P: made from the part)\n(HOLDING 1 OF 3: TOP UP)\nG17 G40 G49 G80 G90 G91.1 G94\nG20\nG54\nG64 P0.001\nT7 M6 G43 H7\nS2000 M3\nG0 Z0.3\nG0 X1 Y1\nG1 Z-0.1 F600\nG0 Z0.3\nM5\n"
SECOND = "(HOLDING 2 OF 3: BOTTOM UP)\n(IN THE VISE)\n(ZERO G55 IS G54 X0 Y-1 Z0.5)\nG0 Z0.5\nG0 X1.2 Y1.1\n(MSG, TURN THE PART OVER)\nM0\nG20\nG55\nG64 P0.001\nT7 M6 G43 H7\nS2000 M3\nG0 X1 Y1\nG0 Z0.3\nG1 Z-0.2 F600\nG0 Z0.3\nT2 M6 G43 H2\nS2000 M3\nG0 X1 Y1\nG0 Z0.3\nG1 Z-0.2 F600\nG0 Z0.3\nM5\n"
THIRD = "(HOLDING 3 OF 3: FRONT UP)\n(ZERO G56 IS G54 X0 Y0.25 Z1)\nG0 Z0.5\nG0 X1.2 Y1.1\n(MSG, STAND IT UP)\nM0\nG20\nG56\nG64 P0.001\nT2 M6 G43 H2\nS2000 M3\nG0 X1 Y1\nG0 Z0.3\nG1 Z-0.3 F600\nG0 Z0.3\nM5\nM30\n"
WHOLE = HEAD + SECOND + THIRD


class Reading(unittest.TestCase):
    def test_what_a_program_says(self):
        h = holdings(WHOLE)
        self.assertEqual([(q["n"], q["words"], q["wcs"], q["tool"]) for q in h], [(1, "Top up", "G54", 7), (2, "Bottom up", "G55", 7), (3, "Front up", "G56", 2)])
        lines = WHOLE.splitlines()
        self.assertEqual([lines[q["stop"] - 1] for q in h[1:]], ["M0", "M0"])
        self.assertEqual([lines[q["change"] - 1] for q in h], ["T7 M6 G43 H7", "T7 M6 G43 H7", "T2 M6 G43 H2"])
        self.assertEqual((h[1]["zeros"], h[1]["say"]), ([{"wcs": "G55", "of": "G54", "add": [0.0, -1.0, 0.5]}], "TURN THE PART OVER"))
        self.assertEqual(holdings(WHOLE.replace("G20", "G21"))[1]["zeros"][0]["add"][1], -1 / 25.4)
        self.assertEqual(holding_at(h, h[1]["change"])["n"], 2)
        self.assertEqual(holdings("G20\nT7 M6\nM0\nM30"), [])
        self.assertIn("holding 2 of 3, bottom up", question(h[1]))

    def test_where_the_zeros_are(self):
        h = holdings(WHOLE)
        self.assertEqual(places(h, {"G54": (1, 2, -3)}), {"G55": (1, 1, -2.5), "G56": (1, 2.25, -2)})
        # what was found at one turn counts for the next as well
        got = places(h, {"G54": (1, 2, -3), "G55": (1.01, 1, -2.52)})
        for a, b in zip(got["G56"], (1.01, 2.25, -2.02)):
            self.assertAlmostEqual(a, b)
        self.assertEqual(off_words((0.004, 0, -0.01), False), "0.004 in in X and 0.01 in in Z")
        self.assertEqual(off_words((0.0004, 0, 0), False), "")

    def test_soft_jaws_and_the_part_in_them_have_one_zero(self):
        jaws = SECOND.replace("BOTTOM UP", "SOFT JAWS").replace("OF 3", "OF 4").replace("STAND IT UP", "")
        text = HEAD.replace("OF 3", "OF 4") + jaws + SECOND.replace("2 OF 3", "3 OF 4").replace("G55", "G56") + THIRD.replace("3 OF 3", "4 OF 4").replace("G56", "G57")
        h = holdings(text)
        self.assertEqual([q["words"] for q in h], ["Top up", "Soft jaws", "Bottom up", "Front up"])
        self.assertEqual(places(h, {"G54": (1, 2, -3)}), {"G55": (1, 1, -2.5), "G56": (1, 1, -2.5), "G57": (1, 2.25, -2)})
        # bars that are screwed on in the place of the jaws, found by hand: the part goes where they are, and what comes after them sits in the vise as before
        got = places(h, {"G54": (1, 2, -3), "G55": (1.2, 1.75, -2.4)})
        self.assertEqual(got["G55"], (1.2, 1.75, -2.4))
        for a, b in zip(got["G56"], got["G55"]):
            self.assertAlmostEqual(a, b)
        self.assertEqual(got["G57"], (1, 2.25, -2))
        # a first holding that is not in the vise: the part's zero is the jaws' own
        loose = text.replace("(ZERO G55 IS G54 X0 Y-1 Z0.5)\n", "").replace("(ZERO G56 IS G54 X0 Y-1 Z0.5)", "(ZERO G56 IS G55 X0 Y0 Z0)")
        self.assertEqual(places(holdings(loose), {"G54": (1, 2, -3), "G55": (4, 5, -6)})["G56"], (4, 5, -6))
        self.assertIn("two bars for the soft jaws", question(h[1]))

    def test_the_probe_may_be_in_at_a_turn_only(self):
        # (from a turn the machine goes up and waits for the cutter; from another tool change it would go down with the probe)
        two = WHOLE.replace("(ZERO G55 IS G54 X0 Y-1 Z0.5)", "(ZERO G55 IS G54 X0 Y-1 Z0.5)\n(ZERO G57 IS G56 X0 Y-1 Z0.5)")
        app = SimpleNamespace(backend=SimpleNamespace(program_info=lambda: {"version": 1, "gcode": two}))
        t, h = Turns(app), holdings(two)
        self.assertEqual([t.at_turn(s["line"]) for s in stops(two)], [False, True, False, True])
        self.assertEqual([t.offsets(), t.offsets(h[1]["change"]), t.offsets(h[2]["change"]), t.offsets(3)], [[1, 3], [2, 4], [3], []])

    def test_the_rest_from_a_turn_only_goes_up(self):
        h = holdings(WHOLE)
        rest, why = rest_of(WHOLE, h[1]["change"], (3, 2, 2), 3.0)
        self.assertEqual(why, "")
        keep = [ln for ln in rest.splitlines()[:h[1]["change"] - 1] if ln]
        self.assertIn("G55", keep)
        self.assertGreater(keep.index("G43 H7"), keep.index("G55"))
        self.assertFalse([ln for ln in keep if "X" in ln], keep)          # not over where the tool stood in the offset before it
        self.assertTrue(any(ln.startswith("G0 Z[[#5422 + 3") for ln in keep))
        # without the stop it stays refused
        self.assertIn("another work offset", rest_of(WHOLE.replace("M0\n", "\n"), h[1]["change"], (3, 2, 2), 3.0)[1])

    def test_the_lengths_count_in_every_holding(self):
        k = ToolLengths({"holders": True})
        k.zeroed(7, 0.0, (1, -3.0))
        k.measured(2, 0.8, (1, -3.0))
        self.assertFalse(k.known(2, 0.8, (2, -2.5)))
        k.carried((1, -3.0), (2, -2.5))
        k = ToolLengths(k.data())
        self.assertTrue(k.known(2, 0.8, (2, -2.5)) and k.known(7, 0.0, (1, -3.0)))
        self.assertFalse(k.known(2, 0.8, (2, -2.4)))
        k.zeroed(2, 0.8, (2, -2.6))                                       # found anew at the turn, with a tool that is known: the first one stays good
        self.assertTrue(k.known(7, 0.0, (2, -2.6)) and k.known(7, 0.0, (1, -3.0)))
        self.assertFalse(k.known(7, 0.0, (2, -2.5)))
        k.zeroed(5, 0.1, (1, -1.0))                                       # a tool nobody knows: nothing from before counts
        self.assertFalse(k.known(2, 0.8, (2, -2.6)) or k.known(7, 0.0, (1, -3.0)))
        k.carried((3, 0.0), (2, -2.6))
        self.assertFalse(k.known(5, 0.1, (2, -2.6)))
        k.unhomed()
        self.assertEqual(k.zeros, {})


class Running(unittest.TestCase):
    def setUp(self):
        self.be = make_backend(demo=True)
        self.svc = server.WebConsole(self.be)
        self.load(WHOLE)
        self.be._g5x_offsets[1] = (0.5, 0.25, -3.0)
        self.be.select_wcs(1)

    def load(self, text):
        self.assertTrue(self.be.load_program_text(text, name="WHOLE.ngc")[0])

    def state(self):
        return self.svc.state_dict(self.be.poll())

    def act(self, **r):
        return self.svc.setup_action(r)

    def until(self, done, act=None):
        end = time.monotonic() + 20
        while time.monotonic() < end:
            s = self.state()
            if done(s):
                return s
            if s["tool_change"]:
                self.svc.command("cycle_start", {"resume": True})
            time.sleep(0.01)
        self.fail(f"never came: {s['interp']} {s['line']} {s['turns']}")

    def start(self, **kw):
        return self.svc.command("cycle_start", {"prog_version": self.state()["prog_version"], "tools": True, **kw})

    def near(self, name, at):
        for a, b in zip(self.be._g5x_offsets[name], at):
            self.assertAlmostEqual(a, b, places=4)

    def test_against_the_stop_all_the_way(self):
        s = self.state()["turns"]
        self.assertEqual(([h["wcs"] for h in s["holdings"]], s["waiting"]), (["G54", "G55", "G56"], None))
        self.assertTrue(self.start()["ok"])
        self.near(2, (0.5, -0.75, -2.5))
        self.near(3, (0.5, 0.5, -2.0))
        s = self.until(lambda s: s["turns"]["waiting"] is not None)
        self.assertEqual((s["turns"]["waiting"], s["turns"]["goes_on"], s["turns"]["holdings"][1]["say"]), (1, True, "TURN THE PART OVER"))
        self.assertTrue(self.svc.command("cycle_start", {"resume": True})["ok"])
        self.until(lambda s: s["turns"]["waiting"] == 2)
        self.assertTrue(self.svc.command("cycle_start", {"resume": True})["ok"])
        self.until(lambda s: s["interp"] == "IDLE")
        # and the next part: nothing is to be set
        self.be.select_wcs(1)
        self.assertTrue(self.start()["ok"])
        self.near(2, (0.5, -0.75, -2.5))

    def test_given_up_while_it_waits_for_the_turn(self):
        self.start()
        s = self.until(lambda s: s["turns"]["waiting"] == 1)
        self.assertIsNone(s["cut_to"])
        self.svc.command("reset")
        self.assertEqual(self.until(lambda s: s["interp"] == "IDLE")["cut_to"]["turn"], 1)          # (the piece still lies as the first holding has it)

    def test_the_run_is_ended_to_find_the_zero(self):
        self.assertFalse(self.act(action="turn_stop")["ok"])
        self.start()
        self.until(lambda s: s["turns"]["waiting"] == 1)
        r = self.act(action="turn_stop")
        self.assertTrue(r["ok"], r["message"])
        s = self.state()
        self.assertEqual((s["interp"], s["wcs"], s["turns"]["next"], s["lengths"]["from"]["tool"]), ("IDLE", "G55", 1, 7))
        line = s["lengths"]["from"]["line"]
        r = self.start(**{"from": line})
        self.assertEqual((r["ok"], r.get("turn")), (False, 1))                # nobody has said where it is
        self.be._g5x_offsets[2] = (0.504, -0.75, -2.51)                       # found
        self.be.select_wcs(2)
        r = self.act(action="turn_zero", holding=1, how="found")
        self.assertTrue(r["ok"])
        self.assertIn("0.004 in in X and 0.01 in in Z", r["message"])
        self.assertTrue(self.start(**{"from": line})["ok"])
        self.near(2, (0.504, -0.75, -2.51))
        self.near(3, (0.504, 0.5, -2.01))                                     # the next one is off by as much
        seen = []
        s = self.until(lambda s: seen.append(s["ngc_line"]) or s["turns"]["waiting"] == 2)
        self.assertGreaterEqual(min(n for n in seen if n), line)

    def test_a_run_is_taken_up_at_a_holding(self):
        r = self.act(action="turn_from", holding=2)
        self.assertTrue(r["ok"], r["message"])
        self.assertIn("front up", r["message"])
        s = self.state()
        self.assertEqual((s["turns"]["next"], "front up" in s["turns"]["question"]), (2, True))
        self.be._g5x_offsets[3] = (9.0, 9.0, -1.0)                            # an old one: it is not written over unasked, and not used
        r = self.start(**{"from": s["lengths"]["from"]["line"]})
        self.assertFalse(r["ok"])
        self.assertIn("G56 is not where the stop would put it", r["message"])
        self.assertTrue(self.act(action="turn_zero", holding=2, how="stop")["ok"])
        self.near(3, (0.5, 0.5, -2.0))
        self.assertTrue(self.start(**{"from": s["lengths"]["from"]["line"]})["ok"])
        self.until(lambda s: s["interp"] == "IDLE")

    def test_a_turn_whose_zero_can_not_be_computed(self):
        self.load(WHOLE.replace("(ZERO G55 IS G54 X0 Y-1 Z0.5)\n", ""))
        self.assertTrue(self.start()["ok"])
        s = self.until(lambda s: s["turns"]["waiting"] == 1)
        self.assertFalse(s["turns"]["goes_on"])
        r = self.svc.command("cycle_start", {"resume": True})
        self.assertFalse(r["ok"])
        self.assertIn("end the run here and find it", r["message"])
        self.assertTrue(self.act(action="turn_stop")["ok"])
        self.assertTrue(self.act(action="turn_zero", holding=1, how="found")["ok"])
        self.assertTrue(self.start(**{"from": self.state()["lengths"]["from"]["line"]})["ok"])


@unittest.skipUnless(Path(made_examples.NODE).exists() and canon_moves.available(), "no node or no LinuxCNC interpreter here")
class BothKinds(unittest.TestCase):
    def test_a_part_cut_from_three_sides_on_linuxcnc(self):
        """G-code and conversational through LinuxCNC's own interpreter: the same cuts between the same stops, each holding in its own offset."""
        part = json.loads((folders.REPO / "tests/test-data/parts/part_sides.json").read_text(encoding="utf-8"))["under_and_front"]
        tools = [{"tool": t, "diameter": d, "comment": c} for t, d, c in ((3, 0.25, "1/4 end mill"), (7, 0.5, "1/2 end mill"), (22, 0.5, "[CHAMFER 90] spot drill"), (24, 0.201, "[DRILL 118] #7"), (27, 0.18, "[TSLOT H0.04 N0.12] single-point thread mill"))]
        jobs = [{"part": part["part"], "whole": True, "options": {**part["options"], "tools": tools, "out": out, "partial": True, "fast": False, "few": False}} for out in ("ngc", "dp")]
        r = subprocess.run([made_examples.NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True)
        cuts = []
        for made in json.loads(r.stdout):
            self.assertEqual((made["ok"], made["errors"]), (True, []))
            with tempfile.TemporaryDirectory() as tmp:
                f = Path(tmp) / f"P.{made['kind']}"
                f.write_text(made["program"], encoding="utf-8")
                if made["kind"] == "dp":
                    subprocess.run([made_examples.sys.executable, str(folders.REPO / "translator/dp2ngc.py"), str(f), "-o", str(f.with_suffix(".ngc"))], capture_output=True, check=True)
                text = f.with_suffix(".ngc").read_text(encoding="utf-8")
                found = holdings(text)
                self.assertEqual([(h["n"], h["wcs"], bool(h["stop"])) for h in found], [(1, "G54", False), (2, "G55", True), (3, "G56", True)], made["kind"])
                self.assertEqual([[round(v, 3) for v in h["zeros"][0]["add"]] for h in found[1:]], [[round(v, 3) for v in h["zero"]["add"]] for h in made["holdings"][1:]])
                for h in found[1:]:
                    self.assertEqual(rest_of(text, h["change"], (0, 0, 1), 3.0, only_why=True), ("", ""))
                self.assertEqual(len(stops(text)), sum(h["change"] > 0 for h in found) + len(stops(text)) - 3)
                # each holding by itself: what comes after its stop, up to the next one's
                lines, boxes = text.splitlines(), []
                for h, nxt in zip(found, [*found[1:], None]):
                    g = Path(tmp) / "one.ngc"
                    g.write_text("G17 G40 G49 G80 G90 G91.1 G94\nG20\n" + "\n".join(lines[h["stop"]:(nxt["line"] - 1 if nxt else None)]) + "\nM30\n", encoding="utf-8")
                    low = {}
                    for s in canon_moves.moves(g, made_examples.SIM_TOOLS):
                        if s["type"] == "feed":
                            low[s["tool"]] = min(low.get(s["tool"], 9), round(s["end"][2], 2))
                    boxes.append(low)
                cuts.append(boxes)
                self.assertTrue(canon_moves.moves(f.with_suffix(".ngc"), made_examples.SIM_TOOLS))          # and all of it, in one go
        self.assertEqual([[min(q.values()) for q in kind] for kind in cuts][0], [[min(q.values()) for q in kind] for kind in cuts][1])


if __name__ == "__main__":
    unittest.main()
