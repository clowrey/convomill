"""change_plan: how the loaded part is cut, changed in words (plan_change.py), by an assistant (against pretend_claude.py: no key, no network) and without one."""
import json
import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import claude_client  # noqa: E402
import plan_change  # noqa: E402
import server  # noqa: E402
import voice_assistant as va  # noqa: E402
from pretend_claude import call  # noqa: E402
from test_claude_key import KEY, Own, text  # noqa: E402

TOOLS = [{"tool": n, "diameter": d, "comment": c} for n, d, c in ((1, 0.125, "1/8 end mill"), (3, 0.25, "1/4 end mill"), (5, 0.375, "3/8 end mill"), (7, 0.5, "1/2 end mill"), (22, 0.5, "[CHAMFER 90] spot drill"), (25, 0.201, "[DRILL 118] #7"), (26, 0.25, "1/4-20 tap"), (31, 0.266, "[DRILL 118] 17/64"))]
CUTS = [
    {"key": "pocket 1 1 0.4", "title": "POCKET 2.000 × 1.000", "kind": "pocket", "n": 1, "tool": 7, "choices": [1, 3, 5, 7]},
    {"key": "walls 1 1 0.4", "title": "WALLS OF POCKET 2.000 × 1.000", "kind": "walls", "n": 1, "tool": 3, "choices": [1, 3]},
    {"key": "pocket 3 1 0.2", "title": "SLOT 1.000 × 0.200", "kind": "pocket", "n": 1, "tool": 1, "choices": [1]},
    {"key": "spot", "title": "SPOT", "kind": "spot", "n": 5, "tool": 22, "choices": [22], "must": True},
    {"key": "drill 0.266", "title": "DRILL 0.266", "kind": "drill", "n": 4, "tool": 31, "choices": [31, 1, 3], "plain": True},
    {"key": "drill 0.201", "title": "DRILL 0.201", "kind": "drill", "n": 1, "tool": 25, "choices": [25, 1]},
    {"key": "tap 1/4-20", "title": "TAP 1/4-20", "kind": "tap", "n": 1, "tool": 26, "choices": [26], "must": True},
    {"key": "outline", "title": "OUTLINE 4.000 × 3.000", "kind": "outline", "n": 1, "tool": 7, "choices": [3, 5, 7]},
]
HOLES = [{"d": 0.201, "n": 1, "thread": "1/4-20", "ream": False}, {"d": 0.266, "n": 4, "thread": "", "ream": False}]
SCRIPT = 'units("inch")\npart = step()\nthread_holes("1/4-20", 0.201)\nsetup("top")\n'


def part(script=SCRIPT, cam=None, cuts=CUTS, faces=()):
    whole = {"holdings": [{"n": i + 1, "face": f, "side": plan_change.SIDES[f].capitalize(), "words": f"{plan_change.SIDES[f].capitalize()} up", "how": {"kind": "vise"}} for i, f in enumerate(faces)]}
    return {"name": "PLATE", "units": "inch", "part_script": script, "part_cam": cam or {}, "part_cuts": {"cuts": cuts, "holes": HOLES, **({"whole": whole} if faces else {})}}


class Asked(unittest.TestCase):
    def plan(self, side=None, **a):
        p, why = plan_change.hold(a, plan_change.now(side or part(), TOOLS))
        self.assertEqual(why, "")
        return p

    def no(self, says, side=None, **a):
        p, why = plan_change.hold(a, plan_change.now(side or part(), TOOLS))
        self.assertIsNone(p)
        self.assertRegex(why, says)

    def said(self, sentence, side=None):
        calls = plan_change.simple(sentence)
        self.assertEqual([n for n, _ in calls or []], ["change_plan"], sentence)
        return self.plan(side, **calls[0][1])

    def test_the_commonest_sentences_without_an_ai(self):
        p = self.said("Drill all of them with one end mill.")
        self.assertEqual((p["cam"], p["free"]), ({"way": "mill"}, ["drill 0.266"]))
        self.assertIs(self.said("hold it in clamps")["clamps"], True)
        self.assertEqual(self.said("no spotting")["cam"], {"spot": False})
        self.assertEqual(self.said("Only from the top", part(faces=("+Z", "-Z")))["hold"], {"way": "one"})
        self.assertEqual(self.said("three of them")["count"], [3, "plate"])
        self.assertEqual(self.said("make 4 of these in vises")["count"], [4, "zeros"])
        p = self.said("use the 1/4 for the pockets")
        self.assertEqual(p["over"], {"pocket 1 1 0.4": {"tool": 3}})              # its walls have it already
        self.assertIn("It does not fit slot 1.000 × 0.200, which stays as it is", p["words"])
        self.assertEqual(self.said("leave out the slots")["over"], {"pocket 3 1 0.2": {"skip": True}})
        self.assertEqual(self.said("tap the 0.266 holes 5/16-24")["holes"], [["0.266", "5/16-24|machine_tap"]])

    def test_what_makes_a_part_is_no_change_of_a_plan(self):
        for s in ("A 4 by 3 aluminum plate 0.5 thick with three holes", "drill a 1/4 hole at x1 y1", "3 by 2 plate, three of them", "pocket 2 by 1", "add a chamfer", "clamp", "use g54", "tool 5", "make it 3 inches long",
                  "a plate from the top of the stack", "frame mill x2 y1.5 z-.1", "undo", "delete line 3", "one inch end mill pocket"):
            self.assertIsNone(plan_change.simple(s), s)

    def test_what_cannot_be_done_is_refused_in_plain_words(self):
        self.no("There is no 7/16 in this shop", cuts=[{"cut": "pockets", "tool": "7/16"}])
        self.no(r"T7 1/2 end mill can't make it: slot 1.000 × 0.200. What can: T1 1/8 end mill", cuts=[{"cut": "pocket 3 1 0.2", "tool": "T7"}])
        self.no("There is no T99 in this shop", cuts=[{"cut": "holes", "tool": "T99"}])
        self.no("There is no cut called dovetail", cuts=[{"cut": "dovetail", "leave_out": True}])
        self.no("nothing of that kind here: curves", cuts=[{"cut": "curves", "tool": "T3"}])
        self.no("can't be left out by itself", cuts=[{"cut": "tap 1/4-20", "leave_out": True}])
        self.no("nothing would be cut at all", cuts=[{"cut": "everything", "leave_out": True}], side=part(cuts=CUTS[:3]))
        self.no("There is no hole of 0.5 here. There are: 0.201, 0.266", holes=[{"size": 0.5, "make": "1/4-20"}])
        self.no("no size for 1/2-13", holes=[{"size": 0.266, "make": "1/2-13"}])
        self.no("no thread that is known here", holes=[{"size": 0.266, "make": "a big one"}])
        self.no("has its thread from the part's Python", holes=[{"size": 0.201, "make": "plain"}], side=part(script="part = 1\n"))
        self.no("cut from one side only", sides=["top"])
        self.no("Nothing is cut with its left up", sides=["left"], side=part(faces=("+Z", "-Z")))
        self.no("begins with its top up", sides=["bottom"], side=part(faces=("+Z", "-Z")))
        self.no("in clamps already", hold="clamps", side=part(script=SCRIPT + "clamp(at=(0, 0, 0), size=(1, 1, 1))\n"))
        self.no("Nothing is spotted", spot=False, side=part(cuts=CUTS[:3]))
        self.no("one at a time as it is", count=1)
        self.no("no plain holes", way="mill", side=part(cuts=CUTS[:3]))
        self.no("Nothing of it is a change")
        self.no("not understood", cuts="pockets")
        self.assertRegex(plan_change.hold({"spot": False}, None)[1], "no list of cuts")

    def test_several_things_at_once_and_what_is_left_of_sides(self):
        three = part(faces=("+Z", "-Z", "-Y"))
        self.assertEqual(self.plan(three, sides=["top", "bottom"])["hold"], {"without": ["-Y"]})
        self.assertEqual(self.plan(part(cam={"hold": {"way": "one"}}, faces=("+Z",)), sides=["all"])["hold"], {"way": "own"})
        p = self.plan(count=2, spot=False, break_edges=0.015, tools=[3], only_these_tools=True, cuts=[{"cut": "drill 0.266", "tool": "1/8"}], holes=[{"size": 0.201, "make": "plain"}])
        self.assertEqual((p["count"], p["cam"], p["broken"], p["job"], p["over"], p["holes"]), ([2, "plate"], {"spot": False}, "0.015", {"first": [3], "only": True}, {"drill 0.266": {"tool": 1}}, [["0.201", ""]]))
        json.dumps(p)

    def test_what_the_assistant_is_told(self):
        said = va.build_system_instruction({"cad": {"name": "PLATE", "python": "part = 1"}, "plan": plan_change.now(part(faces=("+Z", "-Z")), TOOLS)})
        self.assertIn("- drill 0.266: 4 x DRILL 0.266, T31 17/64; could be T1, T3", said)
        self.assertIn("1. Top up, vise; 2. Bottom up, vise", said)
        self.assertIn("1 x 0.201 with thread 1/4-20, 4 x 0.266", said)
        self.assertNotIn("\nHow it is cut now", va.build_system_instruction({"cad": {"name": "PLATE", "python": "part = 1"}, "plan": None}))
        # (what never changes comes first and is kept by the service: the cuts are not in it)
        from claude_key import three_parts
        self.assertEqual(["\nHow it is cut now" in p for p in three_parts(said)], [False, False, True])
        self.assertTrue(all("change_plan" in va._allowed_tool_names(m) for m in ("auto", "cad_cam")))


class ByAnAssistant(Own):
    """the whole way: the request, the tool call, what the page gets"""

    def setUp(self):
        super().setUp()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.proxy = va._BridgeProxy()
        self.proxy.get_context = lambda: {"tools": TOOLS, "cad": {"name": "PLATE", "python": SCRIPT}, "plan": plan_change.now(part(), TOOLS)}
        self.client = claude_client.AssistantClient(self.proxy, {"ai_provider": "claude_key"})

    def turn(self, words, *answers):
        self.todo = list(answers)
        with mock.patch("ai_keys.claude_key", lambda: KEY):
            return self.client.run_turn(text_prompt=words)

    def test_a_change_is_held_for_the_page(self):
        res = self.turn("hold it in clamps and use the quarter inch for the pocket", [call("change_plan", {"hold": "clamps", "cuts": [{"cut": "pocket 1 1 0.4", "tool": "T3"}]})], [text("It is being made with clamps now.")])
        self.assertTrue(res["ok"], res)
        self.assertEqual((self.proxy.plan["clamps"], self.proxy.plan["over"]), (True, {"pocket 1 1 0.4": {"tool": 3}}))
        self.assertIn("The page makes the program again now", res["actions"][0]["message"])

    def test_a_refusal_goes_back_to_the_assistant(self):
        res = self.turn("use the big one for the slot", [call("change_plan", {"cuts": [{"cut": "slots", "tool": "T7"}]})], [text("The 1/2 end mill is too big for that slot. The 1/8 fits.")])
        self.assertIsNone(self.proxy.plan)
        self.assertFalse(res["actions"][0]["ok"])
        self.assertIn("can't make", res["actions"][0]["message"])
        self.assertIn("too big", res["reply"])

    def test_without_an_ai(self):
        client = claude_client.AssistantClient(self.proxy, {"ai_provider": "gemini"})
        with mock.patch.object(va, "resolve_gemini_api_key", lambda: ""):
            res = client.run_turn(text_prompt="no spotting")
            self.assertTrue(res["ok"], res)
            self.assertEqual(self.proxy.plan["cam"], {"spot": False})
            self.assertFalse(client.run_turn(text_prompt="only from the top")["ok"])


class Held(unittest.TestCase):
    def test_one_page_takes_it(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        app = server.WebConsole(server.make_backend(demo=True, program_dir=Path(d.name)))
        self.addCleanup(app.stop)
        proxy = types.SimpleNamespace(plan=None, model=None, get_context=lambda: {"plan": plan_change.now(part(), TOOLS)})
        svc = types.SimpleNamespace(proxy=proxy, state="IDLE")
        app._ensure_ai = lambda: svc
        app.ai_dict = lambda: {}
        self.assertIsNone(app._held_plan(svc))
        self.assertTrue(va.execute_tool_call("change_plan", {"spot": False}, proxy)["ok"])
        p = app._held_plan(svc)
        self.assertNotIn("at", p)
        self.assertEqual((p["name"], p["words"]), ("PLATE", "No spotting"))
        self.assertTrue(app.ai_action({"action": "plan_take", "id": p["id"]})["ok"])
        self.assertFalse(app.ai_action({"action": "plan_take", "id": p["id"]})["ok"])
        # (nobody took it in time)
        va.execute_tool_call("change_plan", {"spot": False}, proxy)
        proxy.plan["at"] = time.monotonic() - plan_change.HELD_S - 1
        self.assertIsNone(app._held_plan(svc))

    def test_the_list_that_is_kept_with_a_program_is_what_it_goes_by(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        app = server.WebConsole(server.make_backend(demo=True, program_dir=Path(d.name)))
        self.addCleanup(app.stop)
        make = {"sizes": True, "name": "PLATE", "kind": "ngc", "text": "G20\nT1 M6 G43 H1\nS1000 M3\nG0 Z0.1\nG1 Z-0.1 F5\nM30\n", "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}}
        r = app.set_part({"title": app.part_dict()["title"], "script": SCRIPT, "setup": "top", "cam": {}, "cuts": {"cuts": CUTS, "holes": HOLES}, "make": make})
        self.assertTrue(r["ok"], r["message"])
        # a G-code program: the control's own blocks are another one's
        svc = app._ensure_ai()
        self.assertIsNotNone(svc, app._ai_error)
        got = svc.proxy.get_context()
        self.assertEqual((got["plan"]["name"], len(got["plan"]["cuts"]), got["cad"]["python"]), ("PLATE", len(CUTS), SCRIPT))


if __name__ == "__main__":
    unittest.main()
