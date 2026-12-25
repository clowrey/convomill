"""What tools cost, as the shop says it (tool_costs.py): kept beside its prices, and what was taken out with the reason."""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

from run_log import read_work  # noqa: E402
from shop_facts import ShopFacts  # noqa: E402
from tool_costs import ToolCosts, read_tool  # noqa: E402

T0 = 1_700_000_000_000


def run(n: int, *cuts, material: str = "steel", work=None, **more) -> dict:
    return {"id": T0 + n * 60_000, "program": "BRACKET.ngc", "ended": "finished", "material": material, "tools": [{"t": t, "min": m + 1, "cut": m, **({"work": work} if work else {})} for t, m in cuts], **more}


class Costs(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.facts = ShopFacts(lambda: Path(self.dir.name) / "shop.json", lambda: "/mill/tool.tbl")
        self.costs = ToolCosts(self.facts)

    def test_what_is_said_stays_and_nothing_is_made_up(self):
        self.assertEqual(self.costs.said(), {"tools": {}, "life": {}, "by": "", "events": [], "tried": {}})
        self.facts.set_price({"hour": 90})
        self.assertEqual(self.costs.set({"tools": {"7": {"new": 30, "guess": True}, "9": {"insert": 12.5, "inserts": 4, "corners": 2}}, "life": {"7 steel rough": 45}, "by": "cost"}, {7, 9}), (True, ""))
        self.assertTrue(self.costs.set({"tools": {"7": {"drawer": 3}, "9": {"corners": None}}})[0])
        said = ToolCosts(self.facts).said()
        self.assertEqual((said["tools"], said["life"], said["by"]), ({"7": {"new": 30, "guess": True, "drawer": 3}, "9": {"insert": 12.5, "inserts": 4}}, {"7 steel rough": 45}, "cost"))
        self.costs.set({"tools": {"7": {"new": 28}}, "life": {"7 steel rough": None}, "by": ""})             # typed: no guess any more
        self.assertEqual((self.costs.said()["tools"]["7"], self.costs.said()["life"], self.costs.said()["by"]), ({"new": 28, "drawer": 3}, {}, ""))
        self.assertEqual(self.facts.price(), {"hour": 90})
        self.facts.set_price({"hour": 95})
        self.assertEqual(self.costs.said()["tools"]["7"]["new"], 28)

    def test_what_is_refused(self):
        for bad in ({"tools": {"7": {"new": -1}}}, {"tools": {"7": {"new": "30"}}}, {"tools": {"7": {"corners": 0}}}, {"tools": {"7": {"drawer": 1.5}}}, {"tools": {"8": {"new": 3}}}, {"tools": {"x": {"new": 3}}}, {"tools": {"7": 3}}, {"life": {"7 steel": 3}}, {"life": {"7 steel rough": 0}}, {"life": {"7 steel rough": float("nan")}}):
            ok, msg = self.costs.set({"by": "cost", **bad}, {7})
            self.assertFalse(ok, bad)
            self.assertTrue(msg)
        self.assertEqual(self.costs.said()["by"], "")
        self.assertEqual(read_tool({"new": 3, "x": 9}), ({"new": 3}, ""))

    def test_a_cutter_is_taken_out(self):
        self.costs.set({"tools": {"7": {"new": 30, "grinds": 2, "drawer": 2}, "9": {"insert": 12, "inserts": 3, "corners": 2, "drawer": 6}}})
        wear = {"cut": 20.0, "by": {"steel": 20.0}, "kinds": {"steel clear": 15.0, "steel finish": 5.0}}
        self.costs.swap(7, {"why": "broken", "cost": 12.345, "scrap": 40, "program": "BRACKET.ngc", "line": 212, "cut": "Pocket\n", "group": "clear", "material": "steel", "run": T0, "body": "yes"}, wear, "1/2 end mill")
        [e] = self.costs.said()["events"]
        self.assertEqual({k: v for k, v in e.items() if k != "id"}, {"t": 7, "why": "broken", "by": wear["kinds"], "words": "1/2 end mill", "program": "BRACKET.ngc", "line": 212, "cut": "Pocket", "group": "clear", "material": "steel", "run": T0, "cost": 12.35 if round(12.345, 2) == 12.35 else 12.35 - 0.01, "scrap": 40.0})
        self.assertEqual(self.costs.said()["tools"]["7"]["drawer"], 1)
        self.costs.swap(7, {"why": "worn", "ground": True}, None)                   # the same one comes back sharp
        self.assertEqual((self.costs.said()["tools"]["7"]["drawer"], self.costs.said()["tools"]["7"]["turn"]), (1, 1))
        self.costs.swap(7, {}, {"by": {"steel": 3.0}})
        self.assertEqual((self.costs.said()["tools"]["7"]["drawer"], self.costs.said()["tools"]["7"].get("turn"), self.costs.said()["events"][-1]["why"], self.costs.said()["events"][-1]["by"]), (0, None, "new", {"steel ": 3.0}))
        # inserts: the other corner first, then new ones; broken ones are all thrown away
        for why, drawer, turn in (("worn", 6, 1), ("worn", 3, None), ("chipped", 3, 1), ("broken", 0, None)):
            self.costs.swap(9, {"why": why}, None)
            q = self.costs.said()["tools"]["9"]
            self.assertEqual((q["drawer"], q.get("turn")), (drawer, turn), why)
        ids = [e["id"] for e in self.costs.said()["events"]]
        self.assertEqual(ids, sorted(set(ids)))
        self.assertTrue(self.costs.drop(ids[0])[0])
        self.assertFalse(self.costs.drop(ids[0])[0])
        self.assertTrue(self.costs.set({"tried": "9 steel"})[0])
        self.assertGreaterEqual(self.costs.said()["tried"]["9 steel"], ids[-1])

    def test_another_kind_of_cutter_in_the_number(self):
        self.costs.set({"tools": {"7": {"new": 30}, "9": {"new": 5}}, "life": {"7 steel rough": 45, "9 steel hole": 20}})
        self.costs.swap(7, {"why": "worn"}, None)
        self.costs.forget([7, 12])
        said = self.costs.said()
        self.assertEqual((said["tools"], said["life"], said["events"][0]["gone"]), ({"9": {"new": 5}}, {"9 steel hole": 20}, True))

    def test_minutes_by_the_kind_of_work(self):
        self.assertEqual(read_work({"7": {"clear": 3, "finish": 1}, "x": {"clear": 1}, "8": {"Clear": 1}, "9": 3}), {"7": {"clear": 0.75, "finish": 0.25}})
        self.assertEqual(read_work(None), {})
        rows = [run(1, (7, 8), work={"clear": 0.75, "finish": 0.25}), run(2, (7, 2)), run(3, (8, 5))]
        w = self.facts.wear(rows)
        self.assertEqual((w[7]["by"], w[7]["kinds"], "kinds" in w[8]), ({"steel": 10}, {"steel clear": 6, "steel finish": 2, "steel ": 2}, False))
        # runs that leave the log keep them
        self.facts.fold(rows[:2])
        self.assertEqual(self.facts.wear(rows[2:])[7]["kinds"], w[7]["kinds"])
        self.facts.begin([7], True, rows[-1]["id"])
        self.assertEqual(self.facts.wear(rows[2:])[7]["by"], {})


if __name__ == "__main__":
    unittest.main()
