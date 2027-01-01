"""Which tools are at hand (tool_levels.py): the short list, the reserve, the changer's places, fetching, the library, and the programs that take a tool
out of it: its row and the program in one step or not at all, and no number twice."""
from __future__ import annotations

import base64
import json
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import login
import server
import tool_levels

TABLE = "T1 P1 D0.5 Z1 ;1/2 end mill\nT2 P2 D0.25 Z2 ;1/4 end mill\nT3 P7 D0.201 Z0 ;0.201 drill\nT5 P5 D0.375 Z0 ;3/8 end mill\n"
STOCK = {"min": [0, 0, -1], "max": [4, 3, 0]}


class Shop(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="tool-levels-"))
        self.out = self.dir / "cfg" / "out.json"
        p = mock.patch.object(server, "TOOLS_OUT_FILE", self.out)
        p.start()
        self.addCleanup(p.stop)
        self.app = server.WebConsole(server.make_backend(demo=True, program_dir=self.dir / "programs"))
        self.tbl = self.app.backend.tool_table_path
        self.tbl.write_text(TABLE)

    def act(self, action, **more):
        return self.app.tools_action({"action": action, **more})

    def level(self, level, *tools):
        r = self.act("level", tools=list(tools), level=level)
        self.assertTrue(r["ok"], r["message"])
        return r["tools"]["levels"]

    def stock(self, *rows):
        r = self.act("library", add=[{"diameter": d, "comment": c} for d, c in rows])
        self.assertTrue(r["ok"], r["message"])
        return r

    def books(self):
        return {q[0]: q[1:] for q in json.loads(self.app.levels.library.answer("inch"))["tools"]}

    def make(self, name="PLATE", take=None, cam=None, text=None, **more):
        n = take[0].get("tool", 1) if isinstance(take, list) and isinstance(take[0], dict) else 1
        return self.app.set_part({"title": self.app._part_path()[0], "script": "part = Box(1, 1, 1)", "setup": "top", "cam": cam or {}, "make": {
            "name": name, "kind": "ngc", "units": "inch", "stock": STOCK, "text": text or f"G20\nT{n} M6 G43 H{n}\nG0 X0 Y0 Z1\nG1 X1 F10\nM30\n", **({"take": take} if take else {}), **more}})


class Levels(Shop):
    def test_nothing_said_is_as_before(self):
        d = self.app.tools_dict()
        self.assertEqual([d["levels"], d["places"], d["library"], "fetch" in d["machine"], "places" in d["machine"]], [None, {"count": 0, "in": {}}, {"count": 0, "rev": 0}, False, False])
        # a settings file from before there were lists
        self.out.parent.mkdir(parents=True, exist_ok=True)
        self.out.write_text(json.dumps({str(self.tbl.resolve()): [2], f"{self.tbl.resolve()}#change": 1.0}))
        d = self.app.tools_dict()
        self.assertEqual([d["out"], d["levels"], d["machine"]["change"]], [[2], None, 1.0])
        self.level("here", 1)
        d = self.app.tools_dict()
        self.assertEqual([d["out"], d["levels"], d["machine"]["change"]], [[2], {"here": [1], "reserve": []}, 1.0])

    def test_on_the_list_in_reserve_and_off_again(self):
        before = self.app.tools_version()
        self.assertEqual(self.level("here", 5, 1), {"here": [1, 5], "reserve": []})
        self.assertNotEqual(self.app.tools_version(), before)                # every page hears of it
        self.assertEqual(self.level("reserve", 1, 2), {"here": [5], "reserve": [1, 2]})
        self.assertEqual(self.level("rest", 2), {"here": [5], "reserve": [1]})
        self.assertIsNone(self.level("rest", 5, 1))
        for bad in ({"tools": [], "level": "here"}, {"tools": [1], "level": "top"}, {"tools": [77], "level": "here"}, {"tools": ["L1"], "level": "here"}, {"tools": [True], "level": "here"}, {"tools": "1", "level": "here"}, {}):
            r = self.act("level", **bad)
            self.assertEqual([r["ok"], r["tools"]["levels"]], [False, None], bad)

    def test_a_tool_on_a_list_is_in_the_shop_and_one_that_is_not_ticked_counts_nowhere(self):
        self.act("have", tools=[1, 5], have=False)
        self.level("here", 1, 2)
        self.assertEqual(self.app.tools_dict()["out"], [5])
        self.act("have", tools=[1], have=False)
        self.assertEqual(self.app.tools_dict()["levels"], {"here": [2], "reserve": []})
        # "Have none" and "Have all" again don't cost the list
        self.act("have", tools=[1, 2, 3, 5], have=False)
        self.assertIsNone(self.app.tools_dict()["levels"])
        self.act("have", tools=[1, 2, 3, 5], have=True)
        self.assertEqual(self.app.tools_dict()["levels"], {"here": [1, 2], "reserve": []})

    def test_the_list_goes_with_the_tool(self):
        self.act("places", count=4)
        self.level("reserve", 2)
        self.act("places", **{"in": {"3": 1, "4": 3}})
        self.assertTrue(self.act("update", orig_tool=1, tool=9, pocket=1, diameter=0.5, z_offset=1, comment="1/2 end mill")["ok"])
        d = self.app.tools_dict()
        self.assertEqual([d["levels"], d["places"]["in"]], [{"here": [3, 9], "reserve": [2]}, {"3": 9, "4": 3}])
        self.act("delete", tool=9)
        self.act("add", tool=9, diameter=0.1, comment="0.1 drill")           # another tool under its number
        d = self.app.tools_dict()
        self.assertEqual([d["levels"], d["places"]["in"]], [{"here": [3], "reserve": [2]}, {"4": 3}])
        # a list that is brought in: the same tool stays, another one under a number does not
        self.act("bring", only=False, tools=[{"tool": 2, "diameter": 0.25, "comment": "1/4 end mill, carbide"}, {"tool": 3, "diameter": 0.5, "comment": "1/2 reamer"}])
        d = self.app.tools_dict()
        self.assertEqual([d["levels"], d["places"]["in"]], [{"here": [], "reserve": [2]}, {}])

    def test_the_changer(self):
        self.level("here", 1)
        r = self.act("places", count=21)
        self.assertEqual([r["tools"]["places"], r["tools"]["machine"]["places"], self.app.part_dict()["machine"]["places"]], [{"count": 21, "in": {}}, 21, 21])
        r = self.act("places", **{"in": {"1": 1, "7": 2, "8": None}})
        self.assertEqual([r["ok"], r["tools"]["places"]["in"], r["tools"]["levels"]], [True, {"1": 1, "7": 2}, {"here": [1, 2], "reserve": []}])       # what is in it is at hand
        # T3 went in for one program: the short list is what it was
        r = self.act("places", loaded=True, **{"in": {"1": 1, "7": 3}})
        self.assertEqual([r["tools"]["places"]["in"], r["tools"]["levels"]], [{"1": 1, "7": 3}, {"here": [1, 2], "reserve": []}])
        for bad, why in (({"in": {"1": 1, "2": 1}}, "T1 is in place 1 and in place 2"), ({"in": {"22": 1}}, "There is no place 22: the changer has 21"), ({"in": {"1": 77}}, "T77 is not in the tool table"), ({"in": {"x": 1}}, "There is no place x: the changer has 21"),
                         ({"count": -1}, "A changer has 0 to 400 places"), ({"count": 2.5}, "A changer has 0 to 400 places"), ({"in": [1]}, "Which tool is in which place did not arrive")):
            r = self.act("places", **bad)
            self.assertEqual([r["ok"], r["message"], r["tools"]["places"]["in"]], [False, why, {"1": 1, "7": 3}])
        # it is taken off the list: it has left the changer
        self.level("rest", 1)
        self.assertEqual(self.app.tools_dict()["places"]["in"], {"7": 3})
        # by hand for a while, and with the changer again
        d = self.act("places", count=0)["tools"]
        self.assertEqual([d["places"], "places" in d["machine"]], [{"count": 0, "in": {}}, False])
        self.assertEqual(self.act("places", count=21)["tools"]["places"], {"count": 21, "in": {"7": 3}})
        self.assertEqual([(t["tool"], t["pocket"]) for t in self.app.tools_dict()["tools"]], [(1, 1), (2, 2), (3, 7), (5, 5)])         # P in LinuxCNC's table is another thing
        self.assertEqual(self.tbl.read_text(), TABLE)

    def test_fetching(self):
        self.assertEqual(self.act("fetch", reserve=3, rest=45)["tools"]["machine"]["fetch"], {"reserve": 3.0, "rest": 45.0})
        self.assertEqual(self.act("fetch", rest=30)["tools"]["machine"]["fetch"], {"reserve": 3.0, "rest": 30.0})
        self.assertEqual(self.app.part_dict()["machine"]["fetch"], {"reserve": 3.0, "rest": 30.0})
        for bad in (-1, 601, "x", None, True, float("nan")):
            self.assertFalse(self.act("fetch", reserve=bad)["ok"], bad)
        self.assertEqual(self.app.tools_dict()["machine"]["fetch"], {"reserve": 3.0, "rest": 30.0})

    def test_what_a_clamping_counts_for(self):
        self.assertNotIn("clamp", self.app.tools_dict()["machine"])            # nobody has said anything: the planner's own 10 and 10
        self.assertEqual(self.act("clamp", again=25)["tools"]["machine"]["clamp"], {"again": 25.0, "loose": 10.0})
        self.assertEqual(self.act("clamp", loose=0)["tools"]["machine"]["clamp"], {"again": 25.0, "loose": 0.0})
        self.assertEqual(self.app.part_dict()["machine"]["clamp"], {"again": 25.0, "loose": 0.0})
        for bad in (-1, 601, "x", None, True, float("nan")):
            self.assertFalse(self.act("clamp", again=bad)["ok"], bad)
        self.assertEqual(self.act("fetch", rest=30)["tools"]["machine"]["clamp"], {"again": 25.0, "loose": 0.0})

    def test_settings_that_make_no_sense_are_nothing(self):
        self.out.parent.mkdir(parents=True, exist_ok=True)
        at = str(self.tbl.resolve())
        for levels, places, fetch in (("x", 3, "y"), ({"here": 5, "reserve": {}}, {"count": "many", "in": [1]}, {"reserve": 1}), ({"here": ["1", None, 1.5, True, 4000]}, {"count": 9, "in": {"a": 1, "0": 2, "3": "x", "44": 1}}, {"reserve": -1, "rest": 5})):
            self.out.write_text(json.dumps({at: [], f"{at}#levels": levels, f"{at}#places": places, f"{at}#fetch": fetch}))
            d = self.app.tools_dict()
            self.assertEqual([d["levels"], d["places"]["in"], "fetch" in d["machine"]], [None, {}, False])
        self.out.write_text(json.dumps({at: [], f"{at}#levels": {"here": [1, 77, 1], "reserve": [1, 2]}, f"{at}#places": {"count": 3, "in": {"1": 5, "2": 5, "9": 2}}}))
        d = self.app.tools_dict()
        self.assertEqual([d["levels"], d["places"]["in"]], [{"here": [1], "reserve": [2]}, {"1": 5}])
        # a damaged file is put aside when something is written
        self.out.write_text('{"half of')
        self.assertIsNone(self.app.tools_dict()["levels"])
        self.level("here", 1)
        self.assertEqual([p.read_text() for p in self.out.parent.glob("out.json.damaged-*")], ['{"half of'])

    def test_an_old_number_brings_nothing_along(self):
        """T5 is taken out of the table in another program, and later its number is another tool's"""
        self.act("places", count=5)
        self.act("places", **{"in": {"3": 5}})
        self.tbl.write_text(TABLE.replace("T5 P5 D0.375 Z0 ;3/8 end mill\n", ""))
        self.app.backend._tool_tbl_cache = None
        self.assertTrue(self.act("add", tool=5, diameter=1.5, comment="1 1/2 face mill")["ok"])
        d = self.app.tools_dict()
        self.assertEqual([d["levels"], d["places"]["in"]], [None, {}])            # nobody has put this one into the changer

    def test_settings_that_cant_be_read_just_now_are_not_written_over(self):
        self.level("here", 1, 2)
        was, read = self.out.read_text(), Path.read_text

        def locked(path, *a, **k):
            if path == self.out:
                raise PermissionError(13, "Permission denied")
            return read(path, *a, **k)
        with mock.patch.object(Path, "read_text", locked):
            r = self.act("level", tools=[5], level="reserve")
        self.assertEqual([r["ok"], "Permission denied" in r["message"], self.out.read_text()], [False, True, was])

    def test_not_kept_is_said(self):
        with mock.patch.object(self.app, "_set_tools_out", side_effect=OSError(28, "No space left on device")):
            for act, more in (("level", {"tools": [1], "level": "here"}), ("places", {"count": 5}), ("fetch", {"rest": 5})):
                r = self.act(act, **more)
                self.assertFalse(r["ok"])
                self.assertIn("No space left", r["message"])


class TheLibrary(Shop):
    def test_in_and_out(self):
        r = self.stock((0.5, "1/2 end mill, 4 flute"), (0.25, "1/4 END  MILL"), (0.3125, "5/16 end mill; long\nreach"), (0.5, "1/2 end mill, 4 flute"))
        self.assertEqual(r["message"], "2 tools brought into the library. 2 were there already")         # (T2 is a 1/4 end mill)
        self.assertEqual(self.books(), {"L1": [0.5, "1/2 end mill, 4 flute"], "L2": [0.3125, "5/16 end mill, long reach"]})
        rev = r["tools"]["library"]["rev"]
        self.assertEqual([r["tools"]["library"]["count"], json.loads(self.app.levels.library.answer("inch"))["rev"]], [2, rev])
        r = self.stock((0.5, "1/2 end mill, 4 flute"))
        self.assertEqual([r["message"], r["tools"]["library"]["rev"]], ["0 tools brought into the library. 1 were there already", rev])       # nothing new: no page has to load it again
        r = self.act("library", drop=["L1", "L77"])
        self.assertEqual([r["message"], r["tools"]["library"]["count"], r["tools"]["library"]["rev"] > rev], ["1 tool taken out of the library", 1, True])
        self.stock((0.4, "0.4 end mill"))
        self.assertEqual(sorted(self.books()), ["L2", "L3"])                 # an id is not given twice
        self.assertEqual(self.act("library", drop="all")["tools"]["library"]["count"], 0)
        self.stock((0.4, "0.4 end mill"))
        self.assertEqual(sorted(self.books()), ["L4"])
        # one file, and a restart later it is there; a demo's goes with its table
        self.assertEqual([p.name for p in self.tbl.parent.glob("tool_library-*")], [self.app.levels.library.path().name])
        self.assertEqual(tool_levels.Library(lambda: self.tbl.parent, lambda: str(self.tbl.resolve())).says()["count"], 1)

    def test_all_of_a_list_or_none(self):
        for some in ([{"diameter": 0.5, "comment": "1/2 end mill, 4 flute"}, {"diameter": 0, "comment": "x"}], [{"diameter": 0.5, "comment": " "}], [{"diameter": "0.5", "comment": "x"}], [5], [], "x", None):
            self.assertFalse(self.act("library", add=some)["ok"], some)
        self.assertEqual([self.books(), self.app.levels.library.path().exists()], [{}, False])

    def test_twenty_thousand(self):
        some = [{"diameter": round(0.01 + i / 20000, 5), "comment": f"{i} end mill, 3 flute, carbide, 1.25 loc, 0.5 shank"} for i in range(20_000)]
        began = time.perf_counter()
        r = self.act("library", add=some)
        put = time.perf_counter() - began
        self.assertEqual([r["ok"], r["tools"]["library"]["count"]], [True, 20_000])
        self.assertFalse(self.act("library", add=[{"diameter": 3, "comment": "one more"}])["ok"])
        self.app.levels.library.answer("inch")
        began = time.perf_counter()
        for _ in range(20):
            self.app.tools_dict()
            self.app.levels.library.answer("inch")
        each = (time.perf_counter() - began) / 20
        print(f"\n20,000 tools: {put:.2f} s to bring in, {1000 * each:.1f} ms for the tools page's two answers, {len(self.app.levels.library.answer('inch')) / 1e6:.1f} MB")
        self.assertLess(each, 0.25)              # (nothing of the list is read or written anew for each of them)

    def test_a_damaged_file_is_not_written_over(self):
        self.stock((0.4, "0.4 end mill"), (0.41, "0.41 end mill"))
        path = self.app.levels.library.path()
        half = path.read_text()[:-40]
        path.write_text(half)
        says = self.app.tools_dict()["library"]
        self.assertEqual([says["count"], says["broken"]], [0, f"{path.name} can't be read"])
        self.assertEqual(path.read_text(), half)
        self.stock((0.42, "0.42 end mill"))
        self.assertEqual([p.read_text() for p in path.parent.glob(f"{path.name}.damaged-*")], [half])
        self.assertNotIn("broken", self.app.tools_dict()["library"])
        self.assertEqual(list(self.books().values()), [[0.42, "0.42 end mill"]])
        self.assertGreater(min(tool_levels.number_of(k) for k in self.books()), 1)                      # its ids aren't those of others
        # rows that can't be right are left out, the others stay
        path.write_text(json.dumps({"rev": 5, "next": 1, "tools": [["L8", 0.5, "a"], ["8", 1, "b"], ["L9", -1, "c"], ["L10", 1], None, ["L11", 0.3, "d"]], "taken": {"L20": 7, "x": 1, "L3": "y"}}))
        self.assertEqual([sorted(self.books()), self.app.levels.library.taken], [["L11", "L8"], {"L20": 7}])
        self.stock((0.42, "0.42 end mill"))
        self.assertIn("L21", self.books())

    def test_one_of_it_on_the_short_list_gets_a_number(self):
        self.stock((0.4, "0.4 end mill"), (0.41, "0.41 end mill"))
        r = self.act("level", tools=["L2"], level="here")
        self.assertEqual([r["ok"], r["message"], r["tools"]["levels"], r["tools"]["library"]["count"]], [True, "T4 is its number now", {"here": [4], "reserve": []}, 1])
        self.assertIn("T4 P4 D0.41 Z0 ;0.41 end mill", self.tbl.read_text())
        self.assertFalse(self.act("level", tools=["L2"], level="here")["ok"])                         # somebody else had it on another page
        with mock.patch.object(self.app, "_set_tools_out", side_effect=OSError(28, "No space left on device")):
            was = self.tbl.read_text()
            self.assertFalse(self.act("level", tools=["L1"], level="reserve")["ok"])
        self.assertEqual([self.tbl.read_text(), sorted(self.books()), list(self.tbl.parent.glob("*.undo"))], [was, ["L1"], []])


class Kept(Shop):
    def test_the_library_comes_back_with_its_ids(self):
        """The online copy starts with nothing each time and gets the library back from the browser: L3 has to be the same tool as before, since programs name it so."""
        self.stock((0.4, "0.4 end mill"), (0.41, "0.41 end mill"), (0.42, "0.42 end mill"))
        self.level("reserve", "L2")
        self.act("library", drop=["L1"])
        said = json.loads(self.app.levels.library.answer("inch"))
        self.assertFalse(self.act("library", back=said)["ok"])                   # there is one
        path = self.app.levels.library.path()
        path.unlink()
        for bad in (None, [], {}, {"tools": [["L1", 0.4]]}, {"tools": [["1", 0.4, "x"]]}, {"tools": [["L1", -1, "x"]]}):
            self.assertEqual([self.act("library", back=bad)["ok"], path.exists()], [False, False], bad)
        self.assertTrue(self.act("library", back=said)["ok"])
        self.assertEqual([self.books(), self.app.levels.library.taken], [{"L3": [0.42, "0.42 end mill"]}, {"L2": 4}])
        self.stock((0.43, "0.43 end mill"))
        self.assertEqual(sorted(self.books()), ["L3", "L4"])


class Take(Shop):
    def setUp(self):
        super().setUp()
        self.stock((0.4, "0.4 end mill"), (0.41, "0.41 end mill"), (0.42, "0.42 end mill"))
        self.level("here", 1)

    def test_a_program_and_its_tools_in_one_step(self):
        r = self.make(take=[{"lib": "L1", "tool": 4}, {"lib": "L3", "tool": 6}], cam={"out": "ngc", "job": {"first": [1, "L3", "L2"], "only": True}}, **{"with": {"4": [0.4, "0.4 end mill"]}})
        self.assertTrue(r["ok"], r["message"])
        t = r["tools"]
        self.assertEqual([t["levels"], t["library"]["count"], t["missing_tools"]], [{"here": [1], "reserve": [4, 6]}, 1, []])
        self.assertEqual(self.tbl.read_text(), TABLE + "T4 P4 D0.4 Z0 ;0.4 end mill\nT6 P6 D0.42 Z0 ;0.42 end mill\n")
        # what was asked for by the id is a number from here on
        self.assertEqual(self.app.part_dict()["cam"]["job"], {"first": [1, 6, "L2"], "only": True})
        self.assertEqual(json.loads((self.dir / "programs" / "PLATE.cad.json").read_text())["part_cam"]["job"]["first"], [1, 6, "L2"])
        # and in a program that has it still by its id, once another one has taken it
        self.assertTrue(self.make("OTHER", take=[{"lib": "L2", "tool": 7}])["ok"])
        self.assertTrue(self.app.catalog_action({"action": "load", "name": "PLATE.ngc"})["ok"])
        self.assertEqual(self.app.part_dict()["cam"]["job"]["first"], [1, 6, 7])
        self.assertEqual(list(self.tbl.parent.glob("*.undo")) + list(self.out.parent.glob("*.undo")), [])

    def test_no_number_twice(self):
        """Two pages have planned with the same free numbers: the second one plans again."""
        self.assertTrue(self.make("ONE", take=[{"lib": "L1", "tool": 4}])["ok"])
        r = self.make("TWO", take=[{"lib": "L2", "tool": 4}])
        self.assertEqual([r["ok"], r["retake"], r["message"]], [False, True, "T4 was given to another tool meanwhile: make the program again"])
        self.assertEqual([r["tools"]["library"]["count"], (self.dir / "programs" / "TWO.ngc").exists()], [2, False])
        r = self.make("TWO", take=[{"lib": "L1", "tool": 6}])                 # the same tool, that has another number by now
        self.assertEqual([r["ok"], r["retake"]], [False, True])
        self.assertTrue(self.make("TWO", take=[{"lib": "L1", "tool": 4}])["ok"])           # the same tool with the same number: that is it
        self.assertEqual(self.tbl.read_text().count("0.4 end mill"), 1)
        for bad in ("x", [5], [{"lib": "L2"}], [{"lib": "2", "tool": 6}], [{"lib": "L2", "tool": 1000}], [{"lib": "L2", "tool": 6}, {"lib": "L3", "tool": 6}], [{"lib": "L2", "tool": 6}, {"lib": "L2", "tool": 7}]):
            r = self.make("THREE", take=bad, text="G20\nT1 M6\nG1 X1 F10\nM30\n")
            self.assertEqual([r["ok"], "retake" in r, (self.dir / "programs" / "THREE.ngc").exists()], [False, False, False], bad)

    def test_no_length_of_another_tool(self):
        """T4 and T6 were touched off, and their rows were taken out in another program: a new tool under such a number has no length that is known"""
        for number, how in ((4, lambda: self.make("ONE", take=[{"lib": "L1", "tool": 4}])), (4, lambda: self.act("level", tools=["L2"], level="here")), (6, lambda: self.act("add", tool=6, diameter=1.5, comment="1 1/2 face mill"))):
            self.tbl.write_text(TABLE)
            self.app.backend._tool_tbl_cache = None
            st, zero = self.app.backend.poll(), (1, -5.0)
            k = self.app._tool_lengths(st)
            k.holders = True
            k.zeroed(number, 0.0, zero)
            self.app._save_lengths(st)
            self.assertTrue(k.known(number, 0.0, zero))
            self.assertTrue(how()["ok"])
            self.assertFalse(self.app._tool_lengths(self.app.backend.poll()).known(number, 0.0, zero))

    def test_a_number_that_is_another_tool_by_now(self):
        """L1 got T4. T4 is taken out, and its number goes to a face mill: a program that was planned with L1 as T4 must not be kept, and nobody who names L1 gets the face mill."""
        def named():
            self.assertTrue(self.make("NAMED", cam={"job": {"first": [1, "L1"], "only": False}}, overwrite=True)["ok"])
            return self.app.part_dict()["cam"]["job"]["first"]
        face = {"tool": 4, "diameter": 1.5, "comment": "1 1/2 face mill"}
        for how in ("again", "brought", "typed over"):
            with self.subTest(how):
                self.setUp()
                self.assertTrue(self.make("ONE", take=[{"lib": "L1", "tool": 4}])["ok"])
                self.assertEqual(named(), [1, 4])
                if how == "again":
                    self.act("delete", tool=4)
                    self.act("add", **face)
                elif how == "brought":
                    self.act("bring", only=True, tools=[face])
                else:
                    self.act("update", orig_tool=4, **face)
                r = self.make("TWO", take=[{"lib": "L1", "tool": 4}])
                self.assertEqual([r["ok"], r.get("retake"), (self.dir / "programs" / "TWO.ngc").exists()], [False, True, False])
                self.assertEqual(named(), [1, "L1"])
        # another number for the same tool: it goes along, and so it does when only its diameter was measured
        self.setUp()
        self.make("ONE", take=[{"lib": "L1", "tool": 4}])
        self.act("update", orig_tool=4, tool=9, pocket=4, diameter=0.4, comment="0.4 end mill")
        self.act("update", orig_tool=9, tool=9, pocket=4, diameter=0.398, comment="0.4 end mill", measured=True)
        self.act("add", **face)
        self.assertEqual(named(), [1, 9])
        # its row was taken out in another program, and L2 gets that number: L1 is not L2
        self.tbl.write_text(TABLE)
        self.app.backend._tool_tbl_cache = None
        self.make("THREE", take=[{"lib": "L2", "tool": 9}])
        self.assertEqual(self.app.levels.library.taken, {"L2": 9})

    def test_the_drawing_too(self):
        """PLATE is made again from another STEP file with a new tool, and the disk is full: its drawing is the old one's as well"""
        def made(body, **more):
            return self.app.set_part({"title": self.app._part_path()[0], "script": "part = step('a.step')", "setup": "top", "cam": {}, "step": {"name": "a.step", "data": base64.b64encode(body).decode()},
                                      "make": {"name": "PLATE", "kind": "ngc", "units": "inch", "stock": STOCK, "text": "G20\nT4 M6 G43 H4\nG1 X1 F10\nM30\n", "overwrite": True, **more}})

        def files():
            return {p.name: p.read_bytes() for p in (self.dir / "programs").iterdir() if p.is_file()}
        self.assertTrue(made(b"ISO-10303-21;ONE")["ok"])
        was, put = files(), server.WebConsole._put
        self.assertIn(b"ISO-10303-21;ONE", was.values())
        with mock.patch.object(server.WebConsole, "_put", side_effect=lambda path, body: (_ for _ in ()).throw(OSError(28, "No space left on device")) if path.name.endswith(".ngc") else put(path, body)):
            self.assertFalse(made(b"ISO-10303-21;TWO", take=[{"lib": "L1", "tool": 4}])["ok"])
        self.assertEqual(files(), was)

    def test_two_at_once(self):
        """Eight pages save at the same moment, each with another tool under the same first free number."""
        self.stock(*((1 + i / 100, f"{1 + i / 100} end mill") for i in range(8)))
        books, got, start = sorted(self.books(), key=tool_levels.number_of)[-8:], [], threading.Barrier(8)

        def page(i):
            start.wait()
            for _ in range(200):
                free = next(n for n in range(1, 1000) if n not in {t["tool"] for t in self.app.tools_dict()["tools"]})
                r = self.make(f"P{i}", take=[{"lib": books[i], "tool": free}])
                if r["ok"] or not (r.get("retake") or "is loaded now" in r["message"]):          # (another page's program came between)
                    return got.append((r["ok"], free))
            got.append((False, 0))
        some = [threading.Thread(target=page, args=(i,)) for i in range(8)]
        for t in some:
            t.start()
        for t in some:
            t.join()
        self.assertTrue(all(ok for ok, _ in got), got)
        self.assertEqual(sorted(n for _, n in got), [4, 6, 7, 8, 9, 10, 11, 12])
        rows = {t["tool"]: t["comment"] for t in self.app.tools_dict()["tools"]}
        self.assertEqual(len(rows), 12)
        for i in range(8):               # each program calls the tool it was planned with
            n = int((self.dir / "programs" / f"P{i}.ngc").read_text().split("T")[1].split()[0])
            self.assertEqual(rows[n], f"{1 + i / 100} end mill")

    def test_all_or_nothing(self):
        def now():
            return [self.tbl.read_text(), self.app.levels.library.path().read_text(), self.out.read_text(), sorted(p.name for p in (self.dir / "programs").iterdir()) if (self.dir / "programs").exists() else []]
        self.assertTrue(self.make("PLATE")["ok"])
        was, full = now(), OSError(28, "No space left on device")
        bring, put = server.tool_table_io.bring_tools, server.WebConsole._put
        for what in (mock.patch.object(server.tool_table_io, "bring_tools", side_effect=full), mock.patch.object(self.app, "_set_tools_out", side_effect=full),
                     mock.patch.object(server.WebConsole, "_put", side_effect=lambda path, body: (_ for _ in ()).throw(full) if path.name.endswith(".json") else put(path, body)),
                     mock.patch.object(server.WebConsole, "_put", side_effect=full), mock.patch.object(tool_levels.Library, "_write", side_effect=full)):
            for name in ("PLATE", "NEW"):
                with what:
                    r = self.make(name, take=[{"lib": "L1", "tool": 4}], overwrite=True)
                self.assertEqual([r["ok"], r["message"], [t["tool"] for t in r["tools"]["tools"]]], [False, "Not kept: [Errno 28] No space left on device", [1, 2, 3, 5]])
                self.assertEqual(now(), was)
        self.assertIs(server.tool_table_io.bring_tools, bring)
        # no room for the copies: nothing was begun
        with mock.patch.object(tool_levels.shutil, "copy2", side_effect=full), self.assertRaises(OSError):
            self.make("NEW", take=[{"lib": "L1", "tool": 4}])
        self.assertEqual(now(), was)
        self.assertTrue(self.make("NEW", take=[{"lib": "L1", "tool": 4}])["ok"])

    def test_a_refused_name_costs_no_number(self):
        self.assertTrue(self.make("PLATE")["ok"])
        r = self.make("PLATE", take=[{"lib": "L1", "tool": 4}])
        self.assertEqual([r["ok"], r["exists"], self.tbl.read_text()], [False, True, TABLE])
        # a program is running: nothing is saved, and no number is given
        with mock.patch.object(server.WebConsole, "_machine_idle", staticmethod(lambda st: False)):
            self.assertFalse(self.make("OTHER", take=[{"lib": "L1", "tool": 4}])["ok"])
        self.assertEqual(self.tbl.read_text(), TABLE)


class WhoMay(Shop):
    def test_looking_and_writing(self):
        self.assertEqual([login.need("GET", "/api/tools/library"), login.need("POST", "/api/tools"), login.need("POST", "/api/part"), login.need("POST", "/api/tools/library")], [login.LOOK, login.RUN, login.RUN, login.RUN])
        import http.client
        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.app))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)

        def ask(method, path, body=None):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_port, timeout=10)
            c.request(method, path, json.dumps(body) if body is not None else None, {"Content-Type": "application/json"} if body is not None else {})
            r = c.getresponse()
            out = (r.status, json.loads(r.read()))
            c.close()
            return out
        self.assertTrue(ask("POST", "/api/tools", {"action": "library", "add": [{"diameter": 0.4, "comment": "0.4 end mill"}]})[1]["ok"])
        says = ask("GET", "/api/tools")[1]["library"]
        self.assertEqual(ask("GET", f"/api/tools/library?rev={says['rev']}"), (200, {"rev": says["rev"], "units": "inch", "next": 2, "taken": {}, "tools": [["L1", 0.4, "0.4 end mill"]]}))


if __name__ == "__main__":
    unittest.main()
