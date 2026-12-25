"""Today's jobs (jobs.py): the list the service keeps, what counts itself up, and what is noticed about the programs on it. Their order: test_jobs_order.py."""
from __future__ import annotations

import http.client
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import unittest.mock
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("CONVOMILL_VOICE_CONFIG_DIR", tempfile.mkdtemp(prefix="dpweb-test-ai-"))

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import server  # noqa: E402  (it puts the folders on the path that jobs.py needs)
import jobs  # noqa: E402
from usual import usual  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402
from run_log import RunLog  # noqa: E402

VISE = "in the vise, 0.25 in deep in the jaws, which close front to back"

USUAL_SETUP, jobs.SETUP = jobs.SETUP, 15.0      # (the days below are worked out with 15 minutes)


def ngc(*tools: int, deep: float = 0.1) -> str:
    return "G17 G40 G80 G90 G94\nG20\n" + "".join(f"T{t} M6 G43 H{t}\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-{deep} F100\nG1 X3 F60\nG0 Z0.1\n" for t in tools) + "M30\n"


def facts(*order: int, minutes: float = 10, size=(4, 3, 1), held: str = VISE, zero: str = "the left front corner, on top of the stock", **more) -> dict:
    return {"minutes": minutes, "order": list(order), "tools": [[t, 1.2, 0.5, ""] for t in dict.fromkeys(order)], "size": list(size), "guess": False, "mm": False, "material": "aluminum", "held": held, "how": "vise Y" if held == VISE else held, "zero": zero, **more}


class Shop(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        folder = Path(self.dir.name)
        for name in ("TOOLS_OUT_FILE", "LENGTHS_FILE", "ZEROS_FILE"):
            p = unittest.mock.patch.object(server, name, folder / "set" / f"{name}.json")
            p.start()
            self.addCleanup(p.stop)
        self.programs = folder / "programs"
        self.programs.mkdir()
        self.be = make_backend(demo=True)
        self.be._explicit_program_dir = self.programs
        self.svc = server.WebConsole(self.be)
        self.addCleanup(self.svc.stop)
        self.svc.runs = RunLog(sim=True)
        self.file = folder / "programs" / ".jobs.json"
        self.day = self.svc.jobs = jobs.Jobs(self.svc, self.file)
        self.runs = 0

    def put(self, name: str, *tools: int, side: dict | None = None, deep: float = 0.1) -> str:
        text = ngc(*tools, deep=deep)
        (self.programs / name).write_text(text, encoding="utf-8")
        if side is not None:
            (self.programs / f"{Path(name).stem}.cad.json").write_text(json.dumps({"made_text": server.program_mark(text, False), **side}), encoding="utf-8")
        return name

    def do(self, action: str, ok: bool = True, **req) -> dict:
        got = self.day.action({"action": action, **req})
        self.assertEqual(got["ok"], ok, got["message"])
        return got

    def job(self, name: str, *order: int, many: int = 1, **more) -> int:
        """a program that is there and on the list, with what a page has said about it"""
        if not (self.programs / f"{name}.ngc").exists():
            self.put(f"{name}.ngc", *(order or (1,)))
        self.do("add", name=f"{name}.ngc", many=many)
        i = self.id(name)
        self.do("facts", id=i, of=self.row(name)["of"], facts=facts(*(order or (1,)), **more))
        return i

    def row(self, name: str) -> dict:
        return next(j for j in self.day.day()["jobs"] if j["name"] == name)

    def id(self, name: str) -> int:
        return self.row(name)["id"]

    def names(self) -> list[str]:
        return [j["name"] for j in self.day.day()["jobs"]]

    def run_of(self, name: str, ended: str = "finished", start: int = 0, cut: float = 9.0, **more) -> int:
        """a run as the log has it"""
        self.runs += 1
        row = {"id": 1000 + self.runs, "program": f"{name}.ngc", "mark": "", "from": start, "start": 0, "end": 0, "ended": ended, "line": 9, "ngc": 9, "tool": 1, "cut": cut, "held": 0, "waited": 0, "plan": 10, "tools": [], "changes": [], "sim": True, **more}
        self.svc.runs._change(lambda rows: [*rows, row])
        return row["id"]


class ListTests(Shop):
    def test_programs_are_put_on_it_and_counted(self):
        self.assertEqual((self.day.day()["jobs"], self.day.day()["left"], self.day.version), ([], 0, 0))
        self.put("PLATE.ngc", 5, 7)
        self.assertEqual(self.do("add", name="PLATE.ngc", many=5)["message"], "PLATE is on the list")
        self.assertEqual(self.do("add", name="PLATE.ngc", many=1)["message"], "PLATE: 6 wanted now")
        r = self.row("PLATE")
        self.assertEqual((r["program"], r["many"], r["done"], r["goes"], r["state"], r["ask"], r["minutes"], r["facts"]), ("PLATE.ngc", 6, 0, 6, "to do", True, None, None))
        self.assertEqual(self.day.day()["unknown"], ["PLATE"])
        self.do("done", id=r["id"], by=2)
        self.do("done", id=r["id"], by=-1)
        self.assertEqual(self.row("PLATE")["done"], 1)
        self.do("many", id=r["id"], many=1)
        self.assertEqual(self.row("PLATE")["state"], "done")
        self.assertEqual(self.do("clear", what="done")["jobs"], [])
        for bad in ({"action": "add", "name": "GONE.ngc"}, {"action": "add", "name": "PLATE.ngc", "many": 0}, {"action": "many", "id": 99, "many": 3}, {"action": "x"}, {}, {"action": "clear"}):
            self.assertFalse(self.day.action(bad)["ok"], bad)

    def test_it_is_there_after_a_restart_and_a_damaged_file_is_put_aside(self):
        i = self.job("PLATE", 5, 7, many=3)
        self.do("first", id=i, on=True)
        again = jobs.Jobs(self.svc, self.file)
        self.assertEqual([(j["id"], j["many"], j["first"], j["facts"]["tools"][0]) for j in again.day()["jobs"]], [(i, 3, True, [5, 1.2, 0.5, ""])])
        self.file.write_text('{"jobs": [{"id', encoding="utf-8")
        with unittest.mock.patch.object(sys, "stderr"):
            self.assertEqual(self.day.day()["jobs"], [])
        self.assertTrue(self.file.with_name(".jobs.json.damaged").is_file())
        # whatever is in the file, the list can be shown
        self.file.write_text(json.dumps({"next": "x", "order": [3, "a"], "jobs": [7, {"id": 1}, {"id": 2, "program": "A.ngc", "many": -4, "done": True, "by": "noon", "facts": {"minutes": -1}}, {"id": 2, "program": "B.ngc"}]}), encoding="utf-8")
        self.assertEqual([(j["id"], j["many"], j["done"], j["by"], j["state"]) for j in self.day.day()["jobs"]], [(2, 1, 0, None, "gone")])

        # a list that is no list is put aside as well, and one that goes too deep ends nothing
        for text in ('{"jobs": {}}', "[" * 100000):
            self.file.with_name(".jobs.json.damaged").unlink(missing_ok=True)
            self.file.write_text(text, encoding="utf-8")
            with unittest.mock.patch.object(sys, "stderr"):
                self.assertEqual(self.day.day()["jobs"], [])
            self.assertTrue(self.file.with_name(".jobs.json.damaged").is_file())

    def test_two_pages_at_once_do_not_undo_each_other(self):
        names = [f"P{i}" for i in range(6)]
        for n in names:
            self.put(f"{n}.ngc", 1)
        errors = []

        def page(mine):
            try:
                for n in mine:
                    self.do("add", name=f"{n}.ngc", many=1)
                for _ in range(10):
                    self.do("done", id=self.id("P0"), by=1)
            except AssertionError as e:
                errors.append(e)
        self.do("add", name="P0.ngc", many=50)
        pages = [threading.Thread(target=page, args=(names[1 + k::2],)) for k in range(2)]
        for t in pages:
            t.start()
        for t in pages:
            t.join()
        self.assertEqual(errors, [])
        self.assertEqual((sorted(self.names()), self.row("P0")["done"]), (names, 20))
        self.assertEqual(len({j["id"] for j in self.day.day()["jobs"]}), 6)

    def test_a_job_that_is_moved_where_somebody_else_took_one_away(self):
        a, b, c = (self.job(n, 1) for n in "ABC")
        self.do("drop", id=b)
        self.assertEqual(self.do("move", False, id=c, before=b)["message"], "The list has changed meanwhile: try it again")
        self.assertEqual(self.do("many", False, id=b, many=2)["message"], "That job is not on the list any more")
        self.do("move", id=c, before=a)
        self.assertEqual(self.names(), ["C", "A"])

    def test_the_other_sides_come_with_it(self):
        """The programs for its other sides are found by themselves, wanted as often, and cut after the first one"""
        script = 'setup("top")\n'
        self.put("ARM.ngc", 5, side={"part_script": script, "stock_bbox": {"x": [0, 1]}})
        raw = json.loads((self.programs / "ARM.cad.json").read_text(encoding="utf-8"))
        side = {"part_script": script + 'setup("bottom")\n', "made_from": {"kind": "side", "text": "ARM", "piece": self.svc._piece_mark(raw)}}
        self.put("ARM_B.ngc", 7, side=side)
        self.put("ARM_OLD.ngc", 7, side={**side, "made_from": {**side["made_from"], "piece": "another part", "face": "-X"}})
        self.assertEqual(self.do("add", name="ARM.ngc", many=4)["message"], "ARM is on the list, with ARM_B for its other side")
        self.assertEqual([(j["name"], j["many"], j["side_of"], j["note"]) for j in self.day.day()["jobs"]], [("ARM", 4, "", ""), ("ARM_B", 4, "ARM", "")])
        self.do("many", id=self.id("ARM"), many=6)
        self.assertEqual(self.row("ARM_B")["many"], 6)
        self.do("first", id=self.id("ARM_B"), on=True)
        self.assertEqual(self.names(), ["ARM", "ARM_B"])
        # also in an order of one's own: what is wanted first brings the side before it along
        self.job("X", 3)
        self.do("move", id=self.id("X"), before=None)
        self.assertEqual([j["name"] for j in self.do("first", id=self.id("ARM_B"), on=True)["jobs"]], ["ARM", "ARM_B", "X"])
        self.do("drop", id=self.id("X"))
        # the first side is another part by now
        self.put("ARM.ngc", 5, side={"part_script": script + "hole()\n", "stock_bbox": {"x": [0, 1]}})
        self.assertEqual(self.row("ARM_B")["note"], "It was made for ARM as that was before: make it again")


    def test_a_second_side_that_is_cut_now_stands_first(self):
        """One first side is cut and then its second one, before the other first sides: what runs is what is cut now, and what is left is counted from there"""
        self.arm()
        self.svc.runs.now = {"program": "ARM_B.ngc", "cut": 300.0}
        d = self.day.day()
        self.svc.runs.now = None
        self.assertEqual([(j["name"], j["running"], j["begins"], j["ends"]) for j in d["jobs"]], [("ARM_B", True, 0, 17), ("ARM", False, 17, 46.5)])
        self.assertEqual(self.names(), ["ARM", "ARM_B"])

    def test_nobody_is_told_that_a_set_up_stays_that_does_not(self):
        """A piece that is turned over has to be clamped again and its zero set; and of what is not known nothing is said to stay"""
        self.arm()
        self.assertEqual([(j["name"], j["setup"]) for j in self.day.day()["jobs"]], [("ARM", "new"), ("ARM_B", "part")])
        self.do("clear", what="all")
        for n, more in (("A", {"zero": ""}), ("B", {"zero": ""}), ("C", {"size": []}), ("D", {"size": []}), ("E", {"guess": True}), ("F", {"guess": True})):
            self.job(n, 5, **{"held": "", **more})
        self.assertEqual([j["setup"] for j in self.day.day()["jobs"]], ["new"] + ["part"] * 5)

    def arm(self):
        script = 'setup("top")\n'
        self.put("ARM.ngc", 5, side={"part_script": script, "stock_bbox": {"x": [0, 1]}})
        raw = json.loads((self.programs / "ARM.cad.json").read_text(encoding="utf-8"))
        self.put("ARM_B.ngc", 5, side={"part_script": script + 'setup("bottom")\n', "made_from": {"kind": "side", "text": "ARM", "piece": self.svc._piece_mark(raw)}})
        self.do("add", name="ARM.ngc", many=2)
        for n in ("ARM", "ARM_B"):
            self.do("facts", id=self.id(n), of=self.row(n)["of"], facts=facts(5, held=""))


class ProgramTests(Shop):
    def test_the_program_that_is_open_is_not_the_one_in_the_list(self):
        """Somebody has put another file in its place: a start would cut what was loaded before that"""
        self.job("CAP", 5, 7)
        self.assertTrue(self.svc.catalog_action({"action": "load", "name": "CAP.ngc"})["ok"])
        self.assertEqual(self.row("CAP")["note"], "")
        self.put("CAP.ngc", 5, 7, deep=0.3)
        self.do("seen", id=self.id("CAP"))
        self.assertEqual(self.row("CAP")["note"], "What is open is not this program as it is in the list of programs: that would be cut. Load it again, or save it")
        self.assertTrue(self.svc.catalog_action({"action": "load", "name": "CAP.ngc"})["ok"])
        self.assertEqual(self.row("CAP")["note"], "")

    def test_an_open_program_that_nobody_has_changed_is_the_same(self):
        """whatever its ending and its name, also when it was started: the control writes it anew then, under a short name"""
        for p in [*sorted((folders.ALL_PROGRAMS).glob("*.dp"))[:8], *sorted((folders.ALL_PROGRAMS).glob("*.ngc"))[:4]]:
            name = f"{p.stem}_with_a_long_name{p.suffix}"
            (self.programs / name).write_bytes(p.read_bytes())
            self.do("add", name=name)
            self.assertTrue(self.svc.catalog_action({"action": "load", "name": name})["ok"], name)
            self.assertEqual(self.row(Path(name).stem)["note"], "", name)
            self.svc.tick_once()
            self.svc.command("cycle_start", {"prog_version": self.be.program_version()})
            self.svc.tick_once()
            self.assertEqual(self.row(Path(name).stem)["note"], "", name)
            self.svc.command("reset")
            self.svc.tick_once()

    def test_a_program_that_was_changed_made_again_or_deleted(self):
        part = {"part_script": "x", "stock_bbox": {}}
        self.put("CAP.ngc", 5, 7, side=part)
        i = self.job("CAP", 5, 7)
        self.assertEqual((self.row("CAP")["note"], self.row("CAP")["ask"]), ("", False))
        self.put("CAP.ngc", 5, 7, 9, side=part)
        r = self.row("CAP")
        self.assertEqual((r["note"], r["ask"]), ("It was made again since it was put here", True))
        self.assertIsNotNone(r["facts"])                                       # what was known counts until a page has looked at it again
        self.do("facts", False, id=i, of="old", facts=facts(5))
        self.do("facts", id=i, of=r["of"], facts=facts(5, 7, 9))
        self.assertEqual([t[0] for t in self.row("CAP")["facts"]["tools"]], [5, 7, 9])
        self.do("seen", id=i)
        self.assertEqual(self.row("CAP")["note"], "")
        (self.programs / "CAP.ngc").write_text(ngc(5, 7, 9, deep=0.2), encoding="utf-8")
        self.assertEqual(self.row("CAP")["note"], "Somebody has changed it since it was put here")
        # written the other way it is still the same job
        (self.programs / "CAP.ngc").rename(self.programs / "CAP.nc")
        self.assertEqual((self.row("CAP")["program"], self.row("CAP")["state"]), ("CAP.nc", "to do"))
        (self.programs / "CAP.nc").unlink()
        self.assertEqual([self.row("CAP")[k] for k in ("state", "note", "minutes")], ["gone", "It is not in the list of programs any more", None])
        self.do("seen", False, id=i)
        self.assertEqual(self.day.day()["left"], 0)

    def test_what_a_page_asks_about_a_program(self):
        self.put("CAP.ngc", 5, side={"part_script": "vise()", "part_cuts": {"tools": [{"tool": 5, "out": 1.2, "deep": 0.5}]}, "part_cam": {"material": "steel", "copies": {"count": 4, "way": "plate"}}, "made_with": {"5": [0.5, "1/2 end mill"]}, "stock_bbox": {}})
        got = self.day.program("CAP.ngc")
        self.assertEqual({k: got[k] for k in ("ok", "script", "tools", "with", "sawn", "other_side", "material")}, {"ok": True, "script": "vise()", "with": {"5": [0.5, "1/2 end mill"]}, "tools": [{"tool": 5, "out": 1.2, "deep": 0.5}], "sawn": None, "other_side": False, "material": "steel"})
        self.assertFalse(self.day.program("../server.py")["ok"])
        self.do("add", name="CAP.ngc")
        self.assertEqual([(j["many"], j["each"], j["plate"], j["goes"]) for j in self.day.day()["jobs"]], [(4, 4, True, 1)])
        self.do("many", id=self.id("CAP"), many=10)
        self.assertEqual(self.row("CAP")["goes"], 3)

    def test_facts_that_make_no_sense_are_not_kept(self):
        self.assertIsNone(jobs.read_facts(None))
        self.assertIsNone(jobs.read_facts({"minutes": float("nan"), "order": [], "tools": []}))
        got = jobs.read_facts({"minutes": 3, "order": [5, 5, "x", True, 7, 0], "tools": [[5, 1, 0.5, "<b>\n"], [7, "x", 1, ""], 9], "size": [1, 2], "material": 5, "held": "x" * 2000, "with": {"5": [0.5, "a\nb"], "x": [1, ""], "7": [None, ""], "9": 3}})
        self.assertEqual(got["with"], {"5": [0.5, "a b"]})
        self.assertEqual((got["order"], got["tools"], got["size"], got["material"], len(got["held"]), got["mm"]), ([5, 7], [[5, 1.0, 0.5, "<b>"]], [], "", 900, False))


class RunTests(Shop):
    def test_a_finished_run_counts_and_a_stopped_one_does_not(self):
        self.run_of("PLATE")                               # before it was on the list
        i = self.job("PLATE", 5, 7, many=5)
        self.assertEqual(self.row("PLATE")["done"], 0)
        self.run_of("PLATE")
        self.run_of("OTHER")
        self.run_of("PLATE", "stopped")
        self.assertEqual([self.row("PLATE")["done"] for _ in range(3)], [1, 1, 1])
        self.run_of("PLATE", start=40)                      # the stopped one, taken up in the middle: one piece
        self.assertEqual(self.row("PLATE")["done"], 2)
        self.run_of("PLATE", start=40)                      # a cut that is made once more on a finished one: none
        self.assertEqual(self.row("PLATE")["done"], 2)
        self.run_of("PLATE", "stopped", start=40)           # not that one either when it was stopped and taken up again
        self.run_of("PLATE", start=40)
        self.assertEqual(self.row("PLATE")["done"], 2)
        self.run_of("PLATE", sim=False)                     # of another machine
        self.run_of("PLATE", "estop")
        self.assertEqual(self.row("PLATE")["done"], 2)
        # what somebody corrects stays corrected
        self.do("done", id=i, by=-1)
        self.run_of("PLATE")
        self.assertEqual(self.row("PLATE")["done"], 2)
        self.assertEqual(jobs.Jobs(self.svc, self.file).day()["jobs"][0]["done"], 2)

    def test_a_piece_that_was_stopped_twice_counts_once(self):
        self.job("PLATE", 5, 7, many=5)
        for ended, start in (("stopped", 0), ("estop", 20), ("finished", 40)):
            self.run_of("PLATE", ended, start=start)
        self.assertEqual(self.row("PLATE")["done"], 1)

    def test_the_tool_that_stays_in_is_the_one_that_is_there(self):
        """A run that was stopped has left the tool it was at, and somebody may have put in another one since"""
        self.job("A", 5, 7, many=2)
        b = self.job("B", 7)
        self.do("first", id=b, on=True)
        self.be._state.tool_in_spindle = 5
        self.run_of("A", "stopped", tool=5)
        self.assertEqual([(j["name"], j["put"], j["stay"]) for j in self.day.day()["jobs"]], [("B", [7], []), ("A", [5], [])])
        self.be._state.tool_in_spindle = 7
        self.assertEqual([(j["name"], j["put"], j["stay"]) for j in self.day.day()["jobs"]], [("B", [], [7]), ("A", [5], [])])

    def test_nothing_on_the_list_touches_the_machine_that_waits_for_a_tool(self):
        i = self.job("TWO", 7, 2, many=2)
        self.job("OTHER", 3)
        self.assertTrue(self.svc.catalog_action({"action": "load", "name": "TWO.ngc"})["ok"])
        self.svc.tick_once()
        self.assertTrue(self.svc.command("cycle_start", {"prog_version": self.be.program_version(), "tools": True})["ok"])
        self.until(lambda s: s["tool_change"])
        was = self.be.program_version()
        self.assertFalse(self.svc.catalog_action({"action": "load", "name": "OTHER.ngc"})["ok"])
        for req in ({"action": "first", "id": i + 1, "on": True}, {"action": "move", "id": i, "before": None}, {"action": "drop", "id": i}, {"action": "clear", "what": "all"}):
            self.assertTrue(self.day.action(req)["ok"], req)
        self.svc.tick_once()
        self.assertEqual((self.be.program_version(), self.svc.runs.now["program"], json.loads(self.svc._state_json)["tool_change"]), (was, "TWO.ngc", True))

    def test_a_run_that_was_ended_to_measure_a_tool_counts_when_it_ends(self):
        self.job("PLATE", 5, 7, many=2)
        i = self.run_of("PLATE", "stopped")
        self.assertEqual(self.row("PLATE")["done"], 0)
        self.svc.runs._change(lambda rows: [{**r, "ended": "finished"} if r["id"] == i else r for r in rows])
        self.assertEqual(self.row("PLATE")["done"], 1)

    def test_several_in_one_go(self):
        self.put("FOUR.ngc", 5, side={"part_script": "x", "part_cam": {"copies": {"count": 4, "way": "vises"}}, "stock_bbox": {}})
        self.do("add", name="FOUR.ngc", many=10)
        self.run_of("FOUR")
        self.run_of("FOUR")
        self.assertEqual([self.row("FOUR")[k] for k in ("done", "goes", "state")], [8, 1, "to do"])
        self.run_of("FOUR")
        self.assertEqual([self.row("FOUR")[k] for k in ("done", "goes", "state")], [12, 0, "done"])

    def test_the_mock_machine_cuts_one_and_the_list_goes_on(self):
        self.job("TWO", 7, 2, many=2)
        self.assertTrue(self.svc.catalog_action({"action": "load", "name": "TWO.ngc"})["ok"])
        self.svc.tick_once()
        self.assertTrue(self.svc.command("cycle_start", {"prog_version": self.be.program_version(), "tools": True, "plan": 0.1})["ok"])
        self.until(lambda s: s["tool_change"] and s["tool_change_number"] == 7)
        self.assertEqual([self.row("TWO")[k] for k in ("running", "done", "setup")], [True, 0, "same"])
        self.svc.command("cycle_start", {"resume": True})
        self.until(lambda s: s["tool_change"] and s["tool_change_number"] == 2)
        self.svc.command("cycle_start", {"resume": True})
        self.until(lambda s: self.svc.runs.newest())
        r = self.row("TWO")
        self.assertEqual((r["done"], r["running"], r["state"]), (1, False, "to do"))
        self.assertAlmostEqual(r["minutes"], self.svc.runs.newest()[0]["cut"], places=2)       # what it took is what it takes
        self.until(lambda s: s["jobs_version"] == self.day.version > 0)

    def until(self, done, seconds=20):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            self.svc.tick_once()
            s = json.loads(self.svc._state_json)
            if done(s):
                return
            time.sleep(0.01)
        self.fail("never came")


class DayTests(Shop):
    def test_a_set_up_takes_as_long_as_under_price(self):
        self.assertEqual(USUAL_SETUP, usual("price", "setup"))

    def test_the_order_and_what_it_saves(self):
        a = self.job("A", 5, 7)
        self.job("B", 3, 5, size=(2, 2, 1))
        c = self.job("C", 7, 3)
        d = self.day.day()
        self.assertEqual([j["name"] for j in d["jobs"]], ["A", "C", "B"])
        self.assertEqual([j["setup"] for j in d["jobs"]], ["new", "same", "part"])
        # T7 and T3 stay in: two changes; C lies in the vise as A did, so B's block is the only other one: half a set-up
        self.assertEqual((d["saves"], d["hand"], d["better"], d["sure"]), ({"changes": 2, "setups": 1, "minutes": 11.5, "late": 0}, False, None, True))
        self.assertEqual([(j["put"], j["stay"], j["fresh"]) for j in d["jobs"]], [([5], [], [5, 7]), ([], [7], [3]), ([], [3], [])])
        # 3 x 10 to cut, a set-up and a half, 4 changes of 2 minutes
        self.assertEqual((d["left"], d["jobs"][-1]["ends"], d["assumed"]), (60.5, 60.5, ["setup", "next"]))
        # the same jaws, the block only lies deeper in them: no new set-up
        self.do("facts", id=c, of=self.row("C")["of"], facts=facts(7, 3, held=VISE.replace("0.25 in", "6 mm"), how="vise Y"))
        self.assertEqual([j["setup"] for j in self.day.day()["jobs"]], ["new", "part", "part"])
        self.do("facts", id=c, of=self.row("C")["of"], facts=facts(7, 3))
        # by hand: that stands, also when something is added
        d = self.do("move", id=c, before=None)
        self.assertEqual(([j["name"] for j in d["jobs"]], d["hand"], d["better"]["minutes"]), (["A", "B", "C"], True, 11.5))
        self.job("D", 5)
        self.assertEqual(self.names(), ["A", "B", "C", "D"])
        self.do("first", id=c, on=True)
        self.assertEqual(self.names(), ["C", "A", "B", "D"])
        self.do("move", id=a, before=c)
        self.assertEqual((self.names(), self.row("C")["first"]), (["A", "C", "B", "D"], False))
        self.assertFalse(self.do("quickest")["hand"])

    def test_the_shops_own_times(self):
        self.job("A", 5, 7, many=3)
        self.svc.shop_action({"action": "price", "setup": 30, "next": 4})
        self.svc._set_tools_out(set(), change=1)
        d = self.day.day()
        self.assertEqual((d["left"], d["setup"], d["next"], d["change"], d["assumed"]), (30 + 3 * 10 + 2 * 4 + 6 * 1, 30, 4, 1, []))
        # programs take longer here than planned, and so do the changes
        for _ in range(3):
            self.run_of("X", cut=12, changes=[[5, 3], [7, 3]])
        self.assertEqual((self.day.day()["left"], self.row("A")["minutes"], self.day.day()["change"]), (30 + 3 * 12 + 8 + 18, 12, 3))

    def test_the_one_that_was_begun_goes_on_first(self):
        self.job("A", 5)
        b = self.job("B", 7, many=3, held="with clamps")
        self.run_of("B")
        self.be._state.tool_in_spindle = 7
        d = self.day.day()
        self.assertEqual([(j["name"], j["done"]) for j in d["jobs"]], [("B", 1), ("A", 0)])
        self.assertEqual((d["jobs"][0]["setup"], d["jobs"][0]["put"]), ("same", []))
        self.be._state.tool_in_spindle = 3
        self.run_of("SOMETHING_ELSE")                         # it has taken the place of B in the vise
        self.assertEqual([(j["name"], j["setup"], j["put"]) for j in self.day.day()["jobs"]], [("B", "new", [7]), ("A", "new", [5])])
        self.do("first", id=self.id("A"), on=True)            # unless somebody wants another one first
        self.assertEqual(self.names(), ["A", "B"])
        self.do("first", id=b, on=True)                       # what is said last is the first one
        self.assertEqual(self.names(), ["B", "A"])
        self.do("first", id=b, on=False)
        self.do("first", id=self.id("A"), on=False)
        self.do("many", id=b, many=1)
        self.assertEqual([(j["name"], j["state"]) for j in self.day.day()["jobs"]], [("A", "to do"), ("B", "done")])

    def test_wanted_by_a_time(self):
        self.job("A", 5, minutes=60)
        b = self.job("B", 7, minutes=60, held="with clamps")
        self.assertEqual(self.names(), ["A", "B"])
        d = self.do("by", id=b, at=time.time() + 90 * 60)
        self.assertEqual(([j["name"] for j in d["jobs"]], [j["late"] for j in d["jobs"]]), (["B", "A"], [0, 0]))
        d = self.do("by", id=b, at=time.time() + 10 * 60)
        self.assertAlmostEqual(d["jobs"][0]["late"], 67, delta=1)
        self.do("by", False, id=b, at="noon")
        self.assertIsNone(self.do("by", id=b, at=None)["jobs"][1]["by"])

    def test_time_going_by_does_not_change_the_order(self):
        self.job("A", 5, minutes=60)
        b = self.job("B", 7, minutes=60, held="with clamps")
        self.do("by", id=b, at=time.time() + 200 * 60)
        self.assertEqual(self.names(), ["A", "B"])
        with unittest.mock.patch.object(jobs.time, "time", return_value=time.time() + 60 * 60):
            self.assertEqual(self.names(), ["A", "B"])
            self.job("C", 5)
            self.assertEqual(self.names()[0], "B")

    def test_with_a_tool_changer(self):
        class Levels:
            says = staticmethod(lambda: {"places": {"count": 3, "in": {"1": 5, "2": 9}}})
        self.svc.levels = Levels()
        self.job("A", 1, 2, 3)
        self.job("B", 5, 9)
        d = self.day.day()
        self.assertEqual((d["places"], [j["name"] for j in d["jobs"]]), (3, ["B", "A"]))
        self.assertEqual([(j["put"], j["stay"], j["out"]) for j in d["jobs"]], [([1], [5, 9], []), ([2, 3], [1], [9, 5])])          # (the third place is empty: T1 goes in while somebody is there)
        self.assertEqual(d["changer"], {"in": {1: 5, 2: 9}, "moves": [[3, 1, 0, self.id("B")], [2, 2, 9, self.id("A")], [1, 3, 5, self.id("A")]]})
        self.job("C", 1, 2, 3, 4)
        self.assertTrue(self.row("C")["over"])

    def test_the_hours_and_what_is_wanted_after_the_break(self):
        """Ready by a time is another thing when there is a break before it"""
        now = 1_797_984_000 + 11 * 3600                        # (11:00 at the world's clock, on a Wednesday)
        with unittest.mock.patch.object(jobs.time, "time", return_value=now):
            self.job("A", 5, minutes=30)
            b = self.job("B", 7, minutes=30, held="with clamps")
            self.do("by", id=b, at=now + 100 * 60)              # 15 + 30 + 15 + 30 and two tools: 94 minutes
            self.assertEqual((self.names(), self.row("B")["late"]), (["A", "B"], 0))
            self.do("hours", **{"from": 480, "to": 1020, "breaks": [[720, 750]], "zone": 0})
            self.assertEqual((self.names(), self.row("B")["late"]), (["B", "A"], 0))
            self.assertEqual(self.do("hours", False, **{"from": 480})["message"], "When the work begins and when it ends: two times of the day")
            self.do("clear", what="all")
            self.assertEqual(jobs.Jobs(self.svc, self.file).day()["hours"]["breaks"], [[720, 750]])          # they stay when the list is emptied

    def test_the_same_material_after_each_other(self):
        for name, of in (("A", "aluminum"), ("B", "steel"), ("C", "Aluminum"), ("D", "steel")):
            self.job(name, 5, material=of)
        d = self.day.day()
        self.assertEqual([j["name"] for j in d["jobs"]], ["A", "C", "B", "D"])
        self.assertEqual((d["saves"]["minutes"], d["left"]), (0, 57))          # it is worth no minutes
        self.do("move", id=self.id("B"), before=self.id("C"))
        self.assertIsNone(self.day.day()["better"])

    def test_a_plate_takes_the_place_of_several_jobs(self):
        a, b = self.job("A", 5, many=3), self.job("B", 5, many=4)
        self.job("C", 7)
        self.do("done", id=a, by=1)
        self.do("by", id=b, at=2_000_000_000)
        self.put("PLATE.ngc", 5)
        for bad in ([], [[a, 3]], [[99, 1]], [[a, 1], [a, 1]], [[a, 0]], "x"):
            self.do("instead", False, name="PLATE.ngc", of=bad)
        self.do("instead", False, name="GONE.ngc", of=[[a, 1]])
        self.do("instead", False, name="A.ngc", of=[[a, 1]])
        self.assertEqual(sorted(self.names()), ["A", "B", "C"])
        self.assertEqual(self.do("instead", name="PLATE.ngc", of=[[a, 2], [b, 3]])["message"], "PLATE is on the list for 2 A and 3 B")
        self.assertEqual(sorted((j["name"], j["many"], j["done"], j["state"], j["by"]) for j in self.day.day()["jobs"]),
                         [("A", 1, 1, "done", None), ("B", 1, 0, "to do", 2_000_000_000), ("C", 1, 0, "to do", None), ("PLATE", 1, 0, "to do", 2_000_000_000)])
        # in an order of one's own it stands where the first of them stood
        self.do("move", id=self.id("C"), before=None)
        self.do("move", id=self.id("PLATE"), before=None)
        self.put("PLATE_2.ngc", 5)
        self.do("instead", name="PLATE_2.ngc", of=[[b, 1]])
        self.assertEqual(self.names(), ["PLATE_2", "C", "PLATE", "A"])

    def test_what_has_really_happened(self):
        a = self.job("A", 5, many=3)
        now = int(time.time())
        self.run_of("A", start=0, end=now - 90000)
        self.run_of("OTHER", end=now)
        self.run_of("A", "stopped", end=now - 600)
        self.run_of("A", end=now - 60)
        self.assertEqual([(r["id"], r["ended"], r["end"]) for r in self.day.day()["ran"]], [(a, "stopped", now - 600), (a, "finished", now - 60)])
        self.svc.runs.now = {"program": "A.ngc", "cut": 180.0}
        self.assertEqual(self.day.day()["gone"], 3)
        self.svc.runs.now = None

    def test_over_http_and_who_may_only_look(self):
        import login
        self.job("A", 5)
        self.assertEqual([login.need("GET", "/api/jobs"), login.need("GET", "/api/jobs/program"), login.need("POST", "/api/jobs")], [login.LOOK, login.LOOK, login.RUN])
        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.svc))
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()

        def ask(method, path, body=None):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=10)
            c.request(method, path, json.dumps(body) if body is not None else None, {"Content-Type": "application/json"})
            r = c.getresponse()
            got = r.status, json.loads(r.read())
            c.close()
            return got
        try:
            self.assertEqual([j["name"] for j in ask("GET", "/api/jobs")[1]["jobs"]], ["A"])
            self.assertEqual(ask("GET", "/api/jobs/program?name=A.ngc")[1]["name"], "A.ngc")
            self.assertEqual(ask("POST", "/api/jobs", {"action": "many", "id": self.id("A"), "many": 3})[1]["jobs"][0]["many"], 3)
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
