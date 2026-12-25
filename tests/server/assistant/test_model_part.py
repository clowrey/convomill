"""model_part: a part the assistant writes as Python is held for one page, made there and kept with its request."""
import json
import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import part_python  # noqa: E402
import server  # noqa: E402
from voice_assistant import build_system_instruction, execute_tool_call  # noqa: E402

CALL = {"name": "Dome plate", "units": "inch", "material": "6061", "stock": {"x": 4, "y": 3, "z": 1}, "python": "from build123d import *\npart = Box(4, 3, 1, align=(Align.MIN, Align.MIN, Align.MAX))"}
NGC = "G20\nT1 M6 G43 H1\nS1000 M3\nG0 Z0.1\nG1 Z-0.1 F5\nM30\n"


class ModelPart(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.folder = Path(d.name)
        self.app = server.WebConsole(server.make_backend(demo=True, program_dir=self.folder))
        self.addCleanup(self.app.stop)
        self.proxy = types.SimpleNamespace(request={"kind": "words", "text": "a domed plate", "chat": "c1"}, model=None)
        self.svc = types.SimpleNamespace(proxy=self.proxy, state="IDLE")
        self.app._ensure_ai = lambda: self.svc
        self.app.ai_dict = lambda: {}

    def ask(self, **more):
        r = execute_tool_call("model_part", {**CALL, **more}, self.proxy)
        self.assertTrue(r["ok"], r["message"])
        return self.app._held_model(self.svc)

    def make(self, m, name="DOMEPLAT"):
        self.assertTrue(self.app.ai_action({"action": "model_take", "id": m["id"]})["ok"])
        return self.app.set_part({"title": self.app.part_dict()["title"], "script": "part = 1", "setup": "top", "cam": {},
                                  "make": {"model": m["id"], "name": name, "kind": "dp", "text": "(DOMEPLAT)\nN1(T)A$\nN2(9)M3S1000T1$\nN3(0)X1.Y1.Z0.5G0$\nN4(9)M30$\nEND\n", "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}}})

    def test_what_the_assistant_gives_is_held_for_one_page(self):
        m = self.ask()
        self.assertEqual((m["name"], m["stock"], m["prompt"]), ("DOMEPLAT", [4, 3, 1], "a domed plate"))
        self.assertNotIn("import", m["python"])
        self.assertTrue(self.app.ai_action({"action": "model_take", "id": m["id"]})["ok"])
        self.assertFalse(self.app.ai_action({"action": "model_take", "id": m["id"]})["ok"])

    def test_calls_that_cannot_work_go_back_at_once(self):
        for bad in ({"units": ""}, {"name": "-!"[1:]}, {"stock": {"x": 1}}, {"stock": {"x": 1, "y": 0, "z": 1}}, {"python": "Box(1,1,1)"}, {"python": "units('mm')\npart = Box(1,1,1)"}):
            self.assertIsNone(part_python.hold({**CALL, **bad})[0], bad)

    def test_the_program_keeps_the_request_and_replaces_only_its_own(self):
        r = self.make(self.ask())
        self.assertTrue(r["ok"], r["message"])
        o = self.app.program_dict()["origin"]
        self.assertEqual((r["part"]["title"], o["from"], o["prompt"]), ("DOMEPLAT.dp", ["prompt"], "a domed plate"))
        self.proxy.request = {**self.proxy.request, "text": "make it thicker"}
        self.assertEqual(self.make(self.ask())["part"]["title"], "DOMEPLAT.dp")            # the same chat changes it
        self.assertEqual(self.app.program_dict()["origin"]["prompt"], "a domed plate")
        self.proxy.request = {**self.proxy.request, "chat": "c2"}
        self.assertEqual(self.make(self.ask())["part"]["title"], "DOMEPL_2.dp")            # another chat does not
        (self.folder / "MINE.dp").write_text("(MINE)\nEND\n", encoding="utf-8")
        self.assertEqual(self.make(self.ask(), "MINE")["part"]["title"], "MINE_2.dp")

    def test_the_assistant_leaves_what_was_changed_by_hand(self):
        self.make(self.ask())
        file = self.folder / "DOMEPLAT.dp"
        mine = file.read_text(encoding="utf-8").replace("X1.Y1.", "X1.5Y1.")
        file.write_text(mine, encoding="utf-8")
        self.assertEqual(self.make(self.ask())["part"]["title"], "DOMEPL_2.dp")            # the same chat, another name
        self.assertEqual(self.make(self.ask())["part"]["title"], "DOMEPL_2.dp")            # and that one goes on
        self.assertEqual(file.read_text(encoding="utf-8"), mine)

    def test_a_page_without_a_model_cannot_overwrite(self):
        self.make(self.ask())
        r = self.app.set_part({"title": self.app.part_dict()["title"], "script": "part = 1", "setup": "top", "cam": {},
                               "make": {"model": "made up", "name": "DOMEPLAT", "kind": "dp", "text": "(DOMEPLAT)\nEND\n", "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}}})
        self.assertTrue(r.get("exists") or not r["ok"])

    def test_an_inch_part_after_a_program_in_mm_is_cut_in_inches(self):
        from voice_assistant import _BridgeProxy
        (self.folder / "METRIC.dp").write_text("(METRIC)\nN1(9)M3S1000T1$\nN2(0)X10.Y10.Z5.G0$\nN3(9)M30$\nEND\n", encoding="utf-8")
        (self.folder / "METRIC.args").write_text("--units mm\n", encoding="utf-8")
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "METRIC.dp"})["ok"])
        self.assertEqual(self.app.program_dict()["units"], "mm")
        r = _BridgeProxy(core=self.app.core).open_dp_in_crt("INCH", "(INCH)\nN1(9)M3S1000T1$\nN2(0)X1.Y1.Z0.5G0$\nN3(9)M30$\nEND\n")
        self.assertTrue(r["ok"], r["message"])
        p = self.app.program_dict()
        self.assertEqual((p["units"], p["result"]["segments"][-1]["end"][:2]), ("inch", [1, 1]))

    def test_the_assistant_sees_the_python_of_the_part(self):
        self.assertIn("part = Box(9", build_system_instruction({"cad": {"name": "A", "python": "part = Box(9, 9, 9)"}}))

    def resized(self, name, overwrite, title, **more):
        return self.app.set_part({"title": title, "script": "bore = 2\npart = 1", "setup": "top", "cam": {},
                                  "make": {"sizes": True, **more, "overwrite": overwrite, "name": name, "kind": "dp", "text": "(X)\nN1(9)M3S1000T1$\nN2(0)X1.Y1.Z0.5G0$\nN3(9)M30$\nEND\n", "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}}})

    def test_other_sizes_keep_where_the_part_came_from(self):
        self.make(self.ask())
        r = self.resized("DOMEPLAT", True, "DOMEPLAT.dp")
        self.assertTrue(r["ok"], r["message"])
        o = self.app.program_dict()["origin"]
        self.assertEqual((o["from"], o["prompt"], o["based"]), (["prompt"], "a domed plate", ""))
        self.assertIn("bore = 2", r["part"]["script"])

    def test_the_list_of_its_cuts_is_kept_with_the_program(self):
        self.make(self.ask())
        rows = {"cuts": [{"key": "pocket 1", "title": "POCKET", "tool": 7, "choices": [5, 7]}], "holes": [{"d": 0.201, "n": 4}]}
        make = {"sizes": True, "overwrite": True, "name": "DOMEPLAT", "kind": "dp", "text": "(X)\nN1(9)M3S1000T1$\nN2(0)X1.Y1.Z0.5G0$\nN3(9)M30$\nEND\n", "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}}
        r = self.app.set_part({"title": "DOMEPLAT.dp", "script": "part = 1", "setup": "top", "cam": {"over": {"pocket 1": {"tool": 7}}}, "make": make, "cuts": rows})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual((r["part"]["cuts"], r["part"]["cam"]["over"]), (rows, {"pocket 1": {"tool": 7}}))
        r = self.app.set_part({"title": "DOMEPLAT.dp", "script": "part = 1", "setup": "top", "cam": {}, "make": make, "cuts": {"cuts": ["x" * 500_000]}})
        self.assertEqual((r["ok"], r["part"]["cuts"]), (True, None))

    def test_the_other_side_says_whose_it_is(self):
        self.make(self.ask())
        r = self.app.set_part({"title": "DOMEPLAT.dp", "script": "part = 1", "setup": "back", "cam": {},
                               "make": {"sizes": True, "side": True, "overwrite": False, "name": "DOMEPL_B", "kind": "dp", "text": "(X)\nN1(9)M3S1000T1$\nN2(0)X1.Y1.Z0.5G0$\nN3(9)M30$\nEND\n", "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0.3]}}})
        self.assertTrue(r["ok"], r["message"])
        o = self.app.program_dict()["origin"]
        self.assertEqual((o["based"], o["other_side"], o["prompt"], r["part"]["setup"]), ("DOMEPLAT", True, "", "back"))
        self.assertFalse(o["stale"])
        r = self.app.set_part({"title": "DOMEPL_B.dp", "script": "part = 1", "setup": "back", "cam": {},           # as G-code: still the same side of the same part
                               "make": {"sizes": True, "side": True, "overwrite": False, "name": "DOMEPL_G", "kind": "ngc", "text": NGC, "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0.3]}}})
        self.assertTrue(r["ok"], r["message"])
        o = self.app.program_dict()["origin"]
        self.assertEqual((o["based"], o["other_side"], o["stale"]), ("DOMEPLAT", True, False))
        self.app.catalog_action({"action": "load", "name": "DOMEPLAT.dp"})
        self.assertTrue(self.resized("DOMEPLAT", True, "DOMEPLAT.dp")["ok"])
        self.app.catalog_action({"action": "load", "name": "DOMEPL_B.dp"})
        self.assertTrue(self.app.program_dict()["origin"]["stale"])

    def side(self, script="part = 1\nsetup('back', '-Z')", overwrite=False, turn=None, left=False):
        self.app.catalog_action({"action": "load", "name": "DOMEPLAT.dp"})
        r = self.app.set_part({"title": "DOMEPLAT.dp", "script": script, "setup": "back", "cam": {},
                               "make": {"sizes": True, "side": True, "turn": turn, "left": left, "overwrite": overwrite, "name": "DOMEPL_B", "kind": "ngc", "text": NGC, "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0.3]}}})
        self.assertTrue(r["ok"], r["message"])
        return self.stale()

    def test_how_a_part_was_turned_over_is_kept(self):
        turn = {"rows": [[1, 0, 0], [0, -1, 0], [0, 0, -1]], "shift": [0, 3, -1]}
        self.make(self.ask())
        self.side(turn=turn)
        self.assertEqual(self.app.program_dict()["origin"]["turn"], turn)
        self.side(overwrite=True, turn={"rows": [[1, 0, 0]], "shift": [0, "x", 0]})
        self.assertNotIn("turn", self.app.program_dict()["origin"])

    def test_the_programs_of_all_sides(self):
        self.make(self.ask())
        first, script = self.folder / "DOMEPLAT.dp", "part = 1\nsetup('back', '-Z')"
        self.assertEqual(self.app.part_sides(), {"title": "DOMEPLAT.dp", "name": "DOMEPLAT", "file": "DOMEPLAT.dp", "plate": False, "many": 1, "script": "part = 1", "there": []})
        self.side()                                  # as before there were others: no face, so it is the opposite one
        front = {"sizes": True, "side": True, "face": "-Y", "called": "front", "after": ["DOMEPLAT", "DOMEPL_B"], "overwrite": False, "name": "DOMEPL_F", "kind": "ngc", "text": NGC, "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0.3]}}
        r = self.app.set_part({"title": "DOMEPL_B.ngc", "script": script + "\nsetup('front', '-Y')", "setup": "front", "cam": {}, "make": front})
        self.assertTrue(r["ok"], r["message"])
        o = self.app.program_dict()["origin"]
        self.assertEqual((o["based"], o["face"], o["called"], o["stale"]), ("DOMEPLAT", "-Y", "front", False))
        there = {q["name"]: q for q in self.app.part_sides()["there"]}
        self.assertEqual([(n, q["file"], q["face"], q["setup"], q["stale"]) for n, q in sorted(there.items())], [("DOMEPL_B", "DOMEPL_B.ngc", "", "back", False), ("DOMEPL_F", "DOMEPL_F.ngc", "-Y", "front", False)])
        self.assertIn("setup('front'", there["DOMEPL_F"]["script"])
        self.assertEqual(self.app.part_sides()["name"], "DOMEPLAT")             # asked from any of them
        # it was planned for the piece as the two before it left it: another cut there, or none, and it is old
        old = lambda: {q["name"]: q["stale"] for q in self.app.part_sides()["there"]}  # noqa: E731
        was = first.read_text(encoding="utf-8")
        first.write_text(was.replace("Z0.5G0", "Z0.6G0"), encoding="utf-8")
        self.assertEqual(old(), {"DOMEPL_B": False, "DOMEPL_F": True})
        first.write_text(was, encoding="utf-8")
        self.assertEqual(old(), {"DOMEPL_B": False, "DOMEPL_F": False})
        (self.folder / "DOMEPL_B.ngc").unlink()
        self.assertEqual(old(), {"DOMEPL_F": True})
        r = self.app.set_part({"title": "DOMEPL_F.ngc", "script": "part = 1", "setup": "x", "cam": {}, "make": {**front, "face": "up", "called": "<b>", "after": "all", "name": "DOMEPL_X"}})
        self.assertTrue(r["ok"], r["message"])
        o = self.app.program_dict()["origin"]        # what it can't be is not taken: it stays the side it was made from
        self.assertEqual((o["face"], o["called"]), ("-Y", "front"))

    def test_a_second_side_of_a_piece_with_metal_left_on(self):
        self.make(self.ask())
        first = self.folder / "DOMEPLAT.dp"
        by_hand = lambda: first.write_text(first.read_text(encoding="utf-8").replace("Z0.5G0", "Z0.6G0"), encoding="utf-8")  # noqa: E731
        self.assertFalse(self.side())
        self.assertFalse(self.app.program_dict()["origin"]["left"] or self.app.part_dict()["left"])
        by_hand()                                    # the part and the block are the same: it is still its other side
        self.assertFalse(self.stale())
        self.assertFalse(self.side(overwrite=True, left=True))
        self.assertTrue(self.app.program_dict()["origin"]["left"] and self.app.part_dict()["left"])
        r = self.app.set_part({"title": "DOMEPL_B.ngc", "script": "part = 1", "setup": "back", "cam": {},           # made again from there: it still counts on that piece
                               "make": {"sizes": True, "side": True, "overwrite": False, "name": "DOMEPL_G", "kind": "ngc", "text": NGC, "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0.3]}}})
        self.assertTrue(r["ok"], r["message"])
        self.assertTrue(self.app.program_dict()["origin"]["left"])
        # it counts on every cut of the first side: where that leaves metal, this one goes round it
        first.write_text(first.read_text(encoding="utf-8").replace("X1.Y1.", "X1.5Y1."), encoding="utf-8")
        self.assertTrue(self.stale())

    def test_a_second_side_of_a_first_one_with_a_cut_left_out_since(self):
        self.make(self.ask())
        over = lambda q: self.app.set_part({"title": "DOMEPLAT.dp", "script": "part = 1", "setup": "top", "cam": {"over": q},  # noqa: E731
                                            "make": {"sizes": True, "overwrite": True, "name": "DOMEPLAT", "kind": "dp", "text": "(X)\nN1(9)M3S1000T1$\nN2(0)X1.Y1.Z0.5G0$\nN3(9)M30$\nEND\n", "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}}})
        self.assertTrue(over({"pocket 1": {"tool": 7}})["ok"])
        self.assertFalse(self.side())
        for q, stale in (({"pocket 1": {"tool": 5}}, False), ({"outline 1": {"skip": True}}, True), ({"pocket 1": {"tool": 5}}, False)):      # another tool cuts the same
            self.app.catalog_action({"action": "load", "name": "DOMEPLAT.dp"})
            self.assertTrue(over(q)["ok"])
            self.assertEqual(self.stale(), stale, q)

    def test_a_program_looked_at_says_what_was_said_when_it_was_made(self):
        self.make(self.ask())
        self.app.catalog_action({"action": "load", "name": "DOMEPLAT.dp"})
        r = self.app.set_part({"title": "DOMEPLAT.dp", "script": "part = 1", "setup": "top", "cam": {}, "notes": ["T3 leaves its radius in the inside corners"],
                               "make": {"sizes": True, "overwrite": False, "name": "NOTED", "kind": "ngc", "text": NGC, "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}}})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual(self.app.catalog_preview("NOTED.ngc")["notes"], ["T3 leaves its radius in the inside corners"])

    def stale(self):
        self.app.catalog_action({"action": "load", "name": "DOMEPL_B.ngc"})
        return self.app.program_dict()["origin"]["stale"]

    def test_a_second_side_is_for_one_block_and_one_material(self):
        def first(z=-1, material="aluminum"):
            m = self.ask()
            self.assertTrue(self.app.ai_action({"action": "model_take", "id": m["id"]})["ok"])
            r = self.app.set_part({"title": self.app.part_dict()["title"], "script": "part = 1", "setup": "top", "cam": {"material": material},
                                   "make": {"model": m["id"], "name": "DOMEPLAT", "kind": "dp", "text": "(DOMEPLAT)\nN1(T)A$\nN2(9)M3S1000T1$\nN3(0)X1.Y1.Z0.5G0$\nN4(9)M30$\nEND\n", "units": "inch", "stock": {"min": [0, 0, z], "max": [4, 3, 0]}}})
            self.assertTrue(r["ok"], r["message"])
            self.assertEqual(r["part"]["title"], "DOMEPLAT.dp")
        first()
        self.assertFalse(self.side())
        first()                                      # the very same again
        self.assertFalse(self.stale())
        first(z=-1.5)                                # the same Python, a thicker block
        self.assertTrue(self.stale())
        self.assertFalse(self.side(overwrite=True))  # made again for it
        first(z=-1.5, material="steel")
        self.assertTrue(self.stale())
        self.assertFalse(self.side(overwrite=True))

    def test_a_program_changed_by_hand_is_not_written_over(self):
        self.make(self.ask())
        self.assertTrue(self.resized("DOMEPLAT", True, "DOMEPLAT.dp")["ok"])
        file = self.folder / "DOMEPLAT.dp"
        mine = file.read_text(encoding="utf-8").replace("X1.Y1.", "X1.5Y1.")
        file.write_text(mine, encoding="utf-8")
        self.app.catalog_action({"action": "load", "name": "DOMEPLAT.dp"})
        r = self.resized("DOMEPLAT", True, "DOMEPLAT.dp")
        self.assertEqual((r["ok"], r.get("edited")), (False, True))
        self.assertEqual(file.read_text(encoding="utf-8"), mine)
        self.assertTrue(self.resized("DOMEPL_2", False, "DOMEPLAT.dp")["ok"])
        # a drawing cut another way asks as well; once somebody has said yes it is replaced
        self.app.catalog_action({"action": "load", "name": "DOMEPLAT.dp"})
        self.assertTrue(self.resized("DOMEPLAT", True, "DOMEPLAT.dp", sizes=False, ask_edited=True).get("edited"))
        self.assertTrue(self.resized("DOMEPLAT", True, "DOMEPLAT.dp", replace_edited=True)["ok"])
        self.assertNotEqual(file.read_text(encoding="utf-8"), mine)

    def test_back_brings_all_of_it_back(self):
        self.make(self.ask())
        was = {p.name: p.read_bytes() for p in self.folder.iterdir()}
        self.assertTrue(self.resized("DOMEPLAT", True, "DOMEPLAT.dp")["ok"])
        self.assertNotEqual({p.name: p.read_bytes() for p in self.folder.iterdir()}, was)
        r = self.app.set_part({"title": self.app.part_dict()["title"], "back": True})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual({p.name: p.read_bytes() for p in self.folder.iterdir()}, was)

    def test_somebody_s_own_part_gets_a_program_beside_it(self):
        r = self.make(self.ask())
        side = self.folder / "DOMEPLAT.cad.json"
        raw = json.loads(side.read_text(encoding="utf-8"))
        raw.pop("made_from")
        side.write_text(json.dumps(raw), encoding="utf-8")
        r = self.resized("DOMEPL_2", False, "DOMEPLAT.dp")
        self.assertEqual(r["part"]["title"], "DOMEPL_2.dp")
        o = self.app.program_dict()["origin"]
        self.assertEqual((o["from"], o["prompt"], o["based"]), (["python"], "", "DOMEPLAT"))
        self.assertTrue(self.resized("DOMEPL_2", True, "DOMEPL_2.dp")["ok"])           # once more: still from the same one
        self.assertEqual(self.app.program_dict()["origin"]["based"], "DOMEPLAT")


class AddFile(unittest.TestCase):
    """a program file from the person's own computer"""
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.folder = Path(d.name)
        self.app = server.WebConsole(server.make_backend(demo=True, program_dir=self.folder))
        self.addCleanup(self.app.stop)

    def add(self, name, text=NGC):
        return self.app.catalog_action({"action": "add", "name": name, "text": text})

    def test_it_is_added_under_a_name_of_its_own(self):
        r = self.add("My part (1).nc", NGC.replace("\n", "\r\n"))
        self.assertEqual((r["ok"], r["name"]), (True, "My_part_1.nc"))
        self.assertEqual((self.folder / "My_part_1.nc").read_text(encoding="utf-8"), NGC)
        self.assertEqual(self.add("my_part_1.ngc")["name"], "my_part_1_2.ngc")         # one stem is one program
        (self.folder / "LEFT.cad.json").write_text("{}", encoding="utf-8")
        self.assertEqual(self.add("left.nc")["name"], "left_2.nc")                      # not the part somebody else's file left
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "My_part_1.nc"})["ok"])

    DP = "(PART)\nN1(9)M3S1000T1$\nN2(0)X10.Y10.Z5.G0$\nN3(1)X50.Y10.F100.$\nN4(9)M30$\nEND\n"

    def test_a_conversational_file_is_read_in_its_own_units(self):
        r = self.add("MM.dp", self.DP)
        self.assertEqual((r["ok"], r["ask"]), (False, "units"))
        r = self.app.catalog_action({"action": "add", "name": "MM.dp", "text": self.DP, "units": "mm"})
        self.app.catalog_action({"action": "load", "name": r["name"]})
        p = self.app.program_dict()
        self.assertEqual((p["units"], p["args"]), ("mm", "--units mm"))
        saved = "\n".join(p["lines"]).rstrip() + f"\n(READ WITH {p['args']})\n"              # as the page saves it
        again = self.add("MM.dp", saved)
        self.assertTrue(again["ok"], again["message"])
        self.assertEqual((self.folder / again["name"]).read_text(encoding="utf-8"), self.DP)
        self.app.catalog_action({"action": "load", "name": again["name"]})
        q = self.app.program_dict()
        self.assertEqual((q["units"], q["result"]["segments"][-1]["end"]), ("mm", p["result"]["segments"][-1]["end"]))

    def test_work_offsets_and_inches_come_along(self):
        r = self.add("A.dp", self.DP + "(READ WITH --units mm --offset E10=120,40,0)\n")
        self.assertEqual((self.folder / "A.args").read_text(encoding="utf-8"), "--units mm --offset E10=120,40,0\n")
        self.app.catalog_action({"action": "load", "name": r["name"]})
        self.assertEqual(self.app.program_dict()["args"], "--units mm --offset E10=120,40,0")
        r = self.add("B.dp", self.DP + "(READ WITH --units inch)\n")
        self.assertTrue(r["ok"])
        self.assertFalse((self.folder / "B.args").exists())
        r = self.add("metric fixture.dp", self.DP + "(READ WITH --units inch)\n")
        self.app.catalog_action({"action": "load", "name": r["name"]})
        self.assertEqual(self.app.program_dict()["units"], "inch")
        self.assertFalse(self.add("C.dp", self.DP + "(READ WITH --units mm; rm -rf)\n")["ok"])            # not a line of ours: asked

    def test_nothing_else_and_nowhere_else(self):
        for name, text in (("a.pdf", NGC), ("a.txt", "Dear Sir,\nplease mill it 4 x 3 (G1 X1)\n"), ("a.txt", ""), ("a.nc", ""), ("a.nc", None), ("a.nc", "G1\0"), ("a.sh", NGC)):
            self.assertFalse(self.add(name, text)["ok"], name)
        r = self.add("../../up.nc")
        self.assertEqual((r["name"], (self.folder / "up.nc").is_file()), ("up.nc", True))


class Resize(unittest.TestCase):
    """a part made from the assistant's list of features, with other sizes and no assistant"""
    SPEC = {"name": "PLATE", "units": "inch", "stock": {"x": 4, "y": 3, "z": 0.5}, "features": [{"type": "hole", "at": [[1, 1], [3, 1]], "dia": 0.25, "depth": "through"}]}

    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.app = server.WebConsole(server.make_backend(demo=True, program_dir=Path(d.name)))
        self.addCleanup(self.app.stop)
        from voice_assistant import _BridgeProxy
        proxy = _BridgeProxy(core=self.app.core, bridge=types.SimpleNamespace(backend=self.app.backend, core=self.app.core, set_cad_preview=lambda p: None, get_cad_preview=lambda: None,
                             inbox=types.SimpleNamespace(_lock=threading.RLock(), _log=lambda t: None, _notify=lambda: None, submit_program=lambda **k: (True, None, ""))))
        proxy.request = {"kind": "words", "text": "a plate with two holes", "chat": "c1"}
        self.svc = types.SimpleNamespace(proxy=proxy, state="IDLE")
        self.app._ensure_ai = lambda: self.svc
        r = execute_tool_call("generate_cad_and_cam_part", {"part_spec": self.SPEC}, proxy)
        self.assertTrue(r["ok"], r["message"])
        proxy.request = {"kind": "words", "text": "a bracket for the pump", "chat": "c2"}       # what was asked for last, of another part
        self.folder = Path(d.name)

    def resize(self, change):
        part = self.app.part_dict()
        change(part["spec"])
        return self.app.set_part({"title": part["title"], "spec": part["spec"]})

    def dp(self, name="PLATE.dp"):
        return next(p for p in self.app.backend.list_catalog() if p.name.lower() == name.lower())

    def test_it_can_be_changed_again_and_again_and_back(self):
        first = self.dp().read_text(encoding="utf-8")
        for dia in (0.3125, 0.375):
            r = self.resize(lambda s, d=dia: s["features"][0].update(dia=d))
            self.assertTrue(r["ok"], r["message"])
        self.assertTrue(self.app.set_part({"title": self.app.part_dict()["title"], "back": True})["ok"])
        self.assertEqual(self.app.part_dict()["spec"]["features"][0]["dia"], 0.3125)
        self.assertTrue(self.app.set_part({"title": self.app.part_dict()["title"], "back": True})["ok"])      # and forward again
        self.assertEqual(self.app.part_dict()["spec"]["features"][0]["dia"], 0.375)
        self.assertNotEqual(self.dp().read_text(encoding="utf-8"), first)
        self.assertEqual(self.svc.proxy.request["text"], "a bracket for the pump")

    def test_a_program_changed_by_hand_stays(self):
        file = self.dp()
        mine = file.read_text(encoding="utf-8").replace("M8$", "M7$", 1)
        self.assertNotEqual(mine, file.read_text(encoding="utf-8"))
        file.write_text(mine, encoding="utf-8")
        self.assertTrue(self.app.catalog_action({"action": "load", "name": file.name})["ok"])
        r = self.resize(lambda s: s["features"][0].update(dia=0.375))
        self.assertTrue(r["ok"], r["message"])
        self.assertNotEqual(r["part"]["title"].lower(), "plate.dp")
        self.assertEqual(file.read_text(encoding="utf-8"), mine)
        self.assertEqual(self.app.program_dict()["origin"]["prompt"], "a plate with two holes")

    def test_coolant_and_a_slash_are_changes_too(self):
        text = self.dp().read_text(encoding="utf-8")
        for old, new in (("M8$", "M8M7$"), ("N8(", "/N8(")):
            self.assertIn(old, text)
            file = self.dp()
            file.write_text(text.replace(old, new, 1), encoding="utf-8")
            self.assertTrue(self.app._hand_edited(file), new)
            self.assertFalse(self.app._same_dp_program(text, text.replace(old, new, 1)), new)
            file.write_text(text, encoding="utf-8")
            self.assertFalse(self.app._hand_edited(file))

    def test_the_program_beside_it_is_nobody_else_s(self):
        spec = {**self.SPEC, "name": "BEARINGHOUSE"}
        self.assertTrue(execute_tool_call("generate_cad_and_cam_part", {"part_spec": spec}, self.svc.proxy)["ok"])
        file = self.dp("BEARINGH.dp")
        for own in ("BEARING2.dp", "BEARING3.dp"):
            file.with_name(own).write_text("(MINE)\nN1(9)M30$\nEND\n", encoding="utf-8")
        file.write_text(file.read_text(encoding="utf-8").replace("M8$", "M7$", 1), encoding="utf-8")
        self.assertTrue(self.app.catalog_action({"action": "load", "name": file.name})["ok"])
        r = self.resize(lambda s: s["features"][0].update(dia=0.375))
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual(Path(r["part"]["title"]).stem.upper(), "BEARING4")
        for own in ("BEARING2.dp", "BEARING3.dp"):
            self.assertIn("(MINE)", file.with_name(own).read_text(encoding="utf-8"))

    def test_back_keeps_what_was_changed_by_hand_since(self):
        self.assertTrue(self.resize(lambda s: s["features"][0].update(dia=0.375))["ok"])
        file = self.dp()
        mine = file.read_text(encoding="utf-8").replace("M8$", "M7$", 1)
        file.write_text(mine, encoding="utf-8")
        self.assertTrue(self.app.catalog_action({"action": "load", "name": file.name})["ok"])
        r = self.app.set_part({"title": self.app.part_dict()["title"], "back": True})
        self.assertTrue(r["ok"], r["message"])
        self.assertIn("PLATE_2", r["message"])
        self.assertEqual(self.dp("PLATE_2.dp").read_text(encoding="utf-8"), mine)
        self.assertEqual(self.app.part_dict()["spec"]["features"][0]["dia"], 0.25)
        for _ in range(4):
            self.assertTrue(self.app.set_part({"title": self.app.part_dict()["title"], "back": True})["ok"])
        self.assertEqual([p.name for p in self.app.backend.list_catalog() if p.name.startswith("PLATE_")], ["PLATE_2.dp"])      # kept once

    def test_a_change_that_is_not_saved_is_not_thrown_away(self):
        ed = self.app.editor_dict()
        self.assertTrue(ed)
        self.app.core.apply_program_edit("insert", event_id="0", fields={"X": "1.", "Y": "1."}, after_seq=2)
        r = self.resize(lambda s: s["features"][0].update(dia=0.375))
        self.assertIn("not saved", r["message"])
        self.assertFalse(r["ok"])

    def test_the_machine_gets_every_word_of_the_program(self):
        text = self.dp().read_text(encoding="utf-8")
        self.assertRegex(text, r"M5M9")                          # the coolant goes off with the spindle
        self.assertTrue(self.app._same_dp_program(text, self.app.backend.program_info()["source_text"]))
        self.assertRegex(self.app.program_dict()["gcode"], r"(?m)^M9")

    def test_the_words_a_list_was_given_in_do_not_matter(self):
        spec = {"name": "OTHER", "units": "inch", "stock": {"x": 4, "y": 3, "z": 0.5}, "features": [{"type": "hole", "at": [2, 1.5], "diameter": 0.25, "depth": 0.5}, {"type": "bolt_circle", "centre": [2, 1.5], "bcd": 2, "holes": 4, "a": 45, "dia": 0.2, "depth": 0.2, "plunge_feed": 3}]}
        self.assertTrue(execute_tool_call("generate_cad_and_cam_part", {"part_spec": spec}, self.svc.proxy)["ok"])
        hole, ring = self.app.part_dict()["spec"]["features"]
        self.assertEqual((hole["at"], hole["dia"], hole["depth"]), ([[2, 1.5]], 0.25, "through"))
        self.assertEqual((ring["type"], ring["center"], ring["circle_dia"], ring["count"], ring["start_angle"], ring["plunge_feed"]), ("bolt_circle", [2, 1.5], 2, 4, 45, 3))
        r = self.resize(lambda s: None)
        self.assertTrue(r["ok"], r["message"])

    def test_an_old_list_that_cannot_be_made_is_not_offered(self):
        side = self.dp().with_name("PLATE.cad.json")
        raw = json.loads(side.read_text(encoding="utf-8"))
        raw["part_spec"]["features"] = [{"type": "face_mill", "width": 4, "height": 3, "depth": 0.1}]
        side.write_text(json.dumps(raw), encoding="utf-8")
        self.assertIsNone(self.app.part_dict()["spec"])

    def test_a_new_size_makes_the_program_again(self):
        part = self.app.part_dict()
        spec = part["spec"]
        self.assertEqual(spec["features"][0]["dia"], 0.25)
        spec["features"][0]["at"] = [[1, 1], [2.5, 2]]
        spec["stock"]["x"] = 5
        r = self.app.set_part({"title": part["title"], "spec": spec})
        self.assertTrue(r["ok"], r["message"])
        p = self.app.program_dict()
        self.assertEqual((p["origin"]["prompt"], p["workpiece"]["max"][0]), ("a plate with two holes", 5))      # not what was asked for last
        self.assertTrue(any(abs(s["end"][0] - 2.5) < 1e-6 and abs(s["end"][1] - 2) < 1e-6 for s in p["result"]["segments"]))

    def test_what_cannot_be_made_leaves_the_program(self):
        part = self.app.part_dict()
        spec = part["spec"]
        spec["features"][0]["depth"] = 9
        before = self.app.program_dict()["gcode"]
        r = self.app.set_part({"title": part["title"], "spec": spec})
        self.assertFalse(r["ok"])
        self.assertTrue(r["message"].startswith("feature 1"), r["message"])
        self.assertIsNone(self.app._before)
        self.assertEqual(self.app.program_dict()["gcode"], before)

    def test_only_the_loaded_part_and_not_while_the_assistant_works(self):
        spec = self.app.part_dict()["spec"]
        self.assertFalse(self.app.set_part({"title": "OTHER.dp", "spec": spec})["ok"])
        self.svc.state = "BUSY"
        self.assertFalse(self.app.set_part({"title": self.app.part_dict()["title"], "spec": spec})["ok"])


if __name__ == "__main__":
    unittest.main()
