"""The shelf and the first set-up as the service keeps them (shop_shelf.py): in the shop's own file and nowhere else, and nothing leaves the shelf but by an answer, once for each run."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import server  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402
from shop_facts import ShopFacts  # noqa: E402
from shop_shelf import ShopShelf, read_piece  # noqa: E402

PLATE = {"kind": "plate", "size": [12, 6, 0.5], "material": "aluminum", "many": 2, "price": 30}
BAR = {"kind": "bar", "size": [36, 2, 1], "material": "steel", "many": 1}


class ShelfTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.file = Path(self.dir.name) / "x" / "shop.json"
        self.facts = ShopFacts(lambda: self.file, lambda: "/mill/tool.tbl")
        self.shelf = ShopShelf(self.facts)

    def pieces(self) -> list[dict]:
        return ShopShelf(ShopFacts(lambda: self.file, lambda: "/mill/tool.tbl")).says().get("shelf", {}).get("pieces", [])

    def do(self, now: float = 1000, **req) -> str:
        ok, msg = self.shelf.action(req, now)
        return "" if ok else msg

    def test_pieces_go_on_change_and_come_off(self):
        self.assertEqual(self.shelf.says(), {})
        self.assertEqual(self.do(piece=PLATE) + self.do(piece=BAR), "")
        self.assertEqual(self.pieces(), [{"id": "S1", **PLATE}, {"id": "S2", **BAR}])
        # one more like it is the same row, at the newer price; an offcut of that size is another one
        self.assertEqual(self.do(piece={**PLATE, "many": 1, "price": 32}) + self.do(piece={**PLATE, "many": 1, "off": True}), "")
        self.assertEqual([(q["id"], q["many"], q.get("price"), q.get("off")) for q in self.pieces()], [("S1", 3, 32, None), ("S2", 1, None, None), ("S3", 1, 30, True)])
        self.assertEqual(self.do(piece={"id": "S2", **BAR, "size": [24, 2, 1]}) + self.do(drop="S1"), "")
        self.assertEqual([(q["id"], q["size"][0]) for q in self.pieces()], [("S2", 24), ("S3", 12)])
        self.assertIn("not on the shelf", self.do(piece={"id": "S1", **PLATE}))
        # the prices beside it stay, and the other way round
        self.assertTrue(self.facts.set_price({"hour": 90})[0])
        self.assertEqual(len(self.pieces()), 2)
        self.assertEqual(self.do(drop="S3"), "")
        self.assertEqual(self.facts.price(), {"hour": 90})

    def test_what_is_no_piece(self):
        for more, said in (({"kind": "round"}, "bar or a plate"), ({"size": [12, 6]}, "three numbers"), ({"size": [12, 0, 1]}, "three numbers"), ({"size": [1, 6, 2]}, "length and width first"),
                           ({"many": 0}, "How many"), ({"many": 1.5}, "How many"), ({"many": True}, "How many"), ({"material": "x y"}, "material"), ({"price": -1}, "cost"), ({"size": [float("nan"), 1, 1]}, "three numbers")):
            piece, why = read_piece({**PLATE, **more})
            self.assertIsNone(piece, more)
            self.assertIn(said, why)
        self.assertIsNone(read_piece(None)[0])
        self.assertTrue(self.do())
        self.assertFalse(self.file.exists())

    def test_a_piece_is_taken_once_for_each_run_and_only_when_somebody_says_so(self):
        self.do(piece=PLATE)
        use = {"id": "S1", "block": [4, 3, 0.5], "saw": [[4, 3, 0.5]], "left": [{"kind": "plate", "size": [7.9, 6, 0.5]}, {"kind": "plate", "size": [4, 2.9, 0.5]}]}
        self.assertIn("not on the shelf", self.do(use={**use, "id": "S9"}, program="BRACKET"))
        self.assertEqual(self.do(now=1000, use=use, program="BRACKET"), "")
        self.assertEqual(self.shelf.says()["shelf"]["uses"]["BRACKET"]["run"], 1_000_000)
        # a run before it was chosen was cut from something else
        self.assertIn("answered", self.do(take=True, program="BRACKET", run=999_000))
        self.assertEqual(self.do(take=False, program="BRACKET", run=1_100_000), "")
        self.assertEqual(self.pieces()[0]["many"], 2)
        self.assertIn("answered", self.do(take=True, program="BRACKET", run=1_100_000))
        self.assertEqual(self.do(take=True, keep=[0], program="BRACKET", run=1_200_000), "")
        self.assertIn("answered", self.do(take=True, keep=[0], program="BRACKET", run=1_200_000))             # (the second page)
        self.assertEqual([(q["many"], q["size"], q.get("off")) for q in self.pieces()], [(1, [12, 6, 0.5], None), (1, [7.9, 6, 0.5], True)])
        # the last one: the program takes nothing from the shelf any more
        self.assertEqual(self.do(now=1300, take=True, keep=[0, 1], program="BRACKET"), "")
        self.assertEqual([(q["many"], q["size"]) for q in self.pieces()], [(2, [7.9, 6, 0.5]), (1, [4, 2.9, 0.5])])
        self.assertIn("takes no piece", self.do(take=True, program="BRACKET"))
        self.assertEqual(self.do(use=None, program="BRACKET"), "")

    def test_as_a_browser_kept_it_and_a_damaged_file(self):
        self.do(piece=PLATE)
        kept = self.shelf.says()["shelf"]
        self.assertIn("already", self.do(all=kept))
        self.file.unlink()
        self.assertEqual(self.do(all={**kept, "pieces": [*kept["pieces"], {"id": "S7", "kind": "round"}, 5]}), "")
        self.assertEqual(self.shelf.says()["shelf"], kept)
        for bad in ({"shelf": 3, "first": []}, {"shelf": {"pieces": 4, "uses": [1], "next": "x"}}):
            self.file.write_text(json.dumps({"/mill/tool.tbl": bad}))
            self.assertEqual(self.shelf.says(), {})
        self.assertEqual(self.do(piece=BAR), "")
        self.assertEqual(self.pieces()[0]["id"], "S1")

    def test_the_first_set_up(self):
        self.assertTrue(self.shelf.set_first({"done": True, "have": ["tools", "rubbish"]})[0])
        self.assertEqual(self.shelf.says(), {"first": {"done": True, "have": ["tools"]}})
        self.assertTrue(self.shelf.set_first({"have": ["tools", "touch"]})[0])
        self.assertEqual(self.shelf.says()["first"], {"done": True, "have": ["tools", "touch"]})
        self.assertFalse(self.shelf.set_first(None)[0])


class ServiceTests(unittest.TestCase):
    def test_over_the_service(self):
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.object(server, "TOOLS_OUT_FILE", Path(tmp) / "tools_out.json"):
            svc = server.WebConsole(make_backend(demo=True))
            self.assertEqual({k: v for k, v in svc.shop_dict().items() if k != "costs"}, {"price": {}, "wear": None})
            self.assertEqual(svc.tools_dict()["said"], [])
            r = svc.shop_action({"action": "shelf", "piece": BAR})
            self.assertEqual((r["ok"], r["shop"]["shelf"]["pieces"][0]["size"]), (True, [36, 2, 1]))
            self.assertFalse(svc.shop_action({"action": "shelf", "piece": {}})["ok"])
            self.assertTrue(svc.shop_action({"action": "first", "done": True})["ok"])
            self.assertEqual(svc.shop_dict()["first"], {"done": True, "have": []})
            self.assertTrue(svc.tools_action({"action": "change", "minutes": 0.15})["ok"] and svc.tools_action({"action": "against", "on": False})["ok"])
            self.assertEqual(svc.tools_dict()["said"], ["change", "against"])
            self.assertTrue(svc.tools_action({"action": "spindle", "hp": 5, "full": 1500})["ok"] and svc.tools_action({"action": "spindle"})["ok"])
            self.assertNotIn("spindle", svc.tools_dict()["said"])                     # (said, and taken back)


if __name__ == "__main__":
    unittest.main()
