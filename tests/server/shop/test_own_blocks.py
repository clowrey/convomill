"""Somebody's own building blocks as the service keeps them (server/shop/own_blocks.py): one file, only data in it, and nothing written over a file that can't be read."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import server  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402
from own_blocks import BLOCKS, OwnBlocks, read_block  # noqa: E402

HOLE = {"name": "One hole", "units": "mm", "t": "10", "shapes": [{"kind": "hole", "lay": "one", "dia": "6", "x": "0", "y": "0"}]}


class BlockTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.file = Path(self.dir.name) / "x" / "blocks.json"
        self.own = OwnBlocks(lambda: self.file)

    def names(self) -> list[str]:
        return [f"{b['id']} {b['name']}" for b in OwnBlocks(lambda: self.file).says()["blocks"]]

    def do(self, action: str, **req) -> dict:
        return self.own.action({"action": action, **req})

    def test_kept_changed_thrown_away_and_back(self):
        self.assertEqual(self.own.says(), {"ok": True, "blocks": [], "gone": []})
        self.assertFalse(self.file.exists())
        self.assertEqual(self.do("keep", block=HOLE)["id"], "B1")
        self.assertEqual(self.do("keep", block={**HOLE, "name": "  Two\n holes "})["id"], "B2")
        self.assertEqual(self.names(), ["B2 Two holes", "B1 One hole"])
        got = self.do("keep", block={**HOLE, "id": "B1", "name": "Another", "t": "12"})
        self.assertEqual((got["ok"], got["blocks"][1]["t"]), (True, "12"))
        self.do("drop", id="B2")
        self.assertEqual(self.names(), ["B1 Another"])
        self.do("back", block={**HOLE, "id": "B2", "name": "Two holes"}, at=1)
        self.assertEqual(self.names(), ["B1 Another", "B2 Two holes"])
        # a number is never given twice, and what another page threw away meanwhile is kept as a new one
        self.do("drop", id="B2")
        self.assertEqual(self.do("keep", block={**HOLE, "id": "B2"})["id"], "B3")

    def test_those_that_come_with_the_page(self):
        self.assertEqual(self.do("drop", id="start-1")["gone"], ["start-1"])
        self.assertEqual(self.do("start", id="start-1")["gone"], [])
        self.do("drop", id="start-2")
        got = self.do("keep", block={**HOLE, "id": "start-2", "name": "Mine"})             # (changed, it is kept under its own number)
        self.assertEqual((got["gone"], got["blocks"][0]["id"]), ([], "start-2"))

    def test_what_is_no_block(self):
        for more, said in (({"name": " "}, "name"), ({"name": 7}, "name"), ({"units": "ft"}, "no shapes"), ({"shapes": []}, "no shapes"), ({"shapes": ["x"]}, "no shapes"), ({"shapes": [{}] * 61}, "no shapes"),
                           ({"t": "9" * 500_000}, "too big"), ({"t": float("inf")}, "too big")):
            self.assertIn(said, read_block({**HOLE, **more})[1], more)
            self.assertFalse(self.do("keep", block={**HOLE, **more})["ok"])
        self.assertEqual(read_block(None)[0], None)
        # (a whole part can have all of it on its sides)
        whole = {**HOLE, "shapes": [], "plate": {"form": "rect"}, "edge": [{"kind": "hole", "on": "front"}]}
        self.assertEqual(read_block(whole)[0], whole)
        self.assertEqual(read_block({**whole, "edge": []})[0], None)
        self.assertNotIn("run", read_block({**HOLE, "run": "x"})[0])
        deep = []
        for _ in range(30):
            deep = [deep]
        self.assertEqual(read_block({**HOLE, "edge": deep})[0], None)
        self.assertFalse(self.do("x")["ok"])
        self.assertFalse(self.file.exists())

    def test_a_file_nobody_can_read_is_left_alone(self):
        self.file.parent.mkdir()
        self.file.write_text("{oops", encoding="utf-8")
        self.assertFalse(self.own.says()["ok"])
        self.assertFalse(self.do("keep", block=HOLE)["ok"])
        self.assertEqual(self.file.read_text(encoding="utf-8"), "{oops")
        self.file.write_text(json.dumps({"next": "x", "gone": [3, "start-1"], "blocks": [7, {"id": "../x", **HOLE}, {"id": "B7", **HOLE}, {"id": "B7", **HOLE}]}), encoding="utf-8")
        self.assertEqual((self.names(), self.do("keep", block=HOLE)["id"]), (["B7 One hole"], "B8"))

    def test_not_more_than_there_is_room_for(self):
        self.file.parent.mkdir()
        self.file.write_text(json.dumps({"blocks": [{"id": f"B{i + 1}", **HOLE} for i in range(BLOCKS)]}), encoding="utf-8")
        self.assertIn("throw some away", self.do("keep", block=HOLE)["message"])
        self.assertTrue(self.do("keep", block={**HOLE, "id": "B5", "name": "Other"})["ok"])

    def test_the_console_has_them(self):
        app = server.WebConsole(make_backend(demo=True))
        app.blocks.path = lambda: self.file
        self.assertTrue(app.blocks.action({"action": "keep", "block": HOLE})["ok"])
        self.assertEqual(self.names(), ["B1 One hole"])


if __name__ == "__main__":
    unittest.main()
