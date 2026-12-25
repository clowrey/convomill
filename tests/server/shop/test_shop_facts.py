"""What only the shop can say: its prices, and how long each cutter has been in. Kept over a restart, and nowhere but in its own file."""
from __future__ import annotations

import http.client
import json
import sys
import tempfile
import threading
import time
import unittest
import unittest.mock
from http.server import ThreadingHTTPServer
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import run_log  # noqa: E402
import server  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402
from run_log import RunLog  # noqa: E402
from shop_facts import ShopFacts, read_price  # noqa: E402

T0 = 1_700_000_000_000          # a run's id: ms
NOTHING = {"price": {}, "wear": {}, "costs": {"tools": {}, "life": {}, "by": "", "events": [], "tried": {}}}


def run(n: int, *cuts, material: str = "", **more) -> dict:
    """The n-th run, a minute after the one before; cuts: (tool, minutes)"""
    return {"id": T0 + n * 60_000, "program": "BRACKET.ngc", "ended": "finished", "tools": [{"t": t, "min": m + 1, "cut": m} for t, m in cuts], **({"material": material} if material else {}), **more}


class Kept(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.file = Path(self.dir.name) / "x" / "shop.json"
        self.table = "/mill/tool.tbl"
        self.facts = self.again()

    def again(self) -> ShopFacts:
        """as after a restart"""
        return ShopFacts(lambda: self.file, lambda: self.table)


class PriceTests(Kept):
    def test_what_is_said_stays(self):
        self.assertEqual(self.facts.price(), {})
        self.assertEqual(self.facts.set_price({"hour": 90}), (True, ""))
        self.assertTrue(self.facts.set_price({"per": {"aluminum": [4.5, "lb"]}, "parts": {"BRACKET": {"many": 10}}})[0])
        self.assertTrue(self.facts.set_price({"per": {"steel": [3, "kg"]}, "parts": {"BRACKET": {"weight": [2.5, "lb"]}, "PLATE": {"many": 2}}, "sign": " EUR "})[0])
        want = {"hour": 90, "per": {"aluminum": [4.5, "lb"], "steel": [3, "kg"]}, "parts": {"BRACKET": {"many": 10, "weight": [2.5, "lb"]}, "PLATE": {"many": 2}}, "sign": "EUR"}
        self.assertEqual(self.again().price(), want)
        # nothing is taken back but what is named
        self.assertTrue(self.facts.set_price({"hour": None, "per": {"steel": None}, "parts": {"BRACKET": {"weight": None}, "PLATE": {"many": None}}})[0])
        self.assertEqual(self.again().price(), {"per": {"aluminum": [4.5, "lb"]}, "parts": {"BRACKET": {"many": 10}}, "sign": "EUR"})
        self.assertEqual([p.name for p in self.file.parent.iterdir()], ["shop.json"])
        # another machine has its own
        self.table = "/other/tool.tbl"
        self.assertEqual(self.facts.price(), {})

    def test_nothing_that_is_no_price(self):
        self.assertTrue(self.facts.set_price({"hour": 90})[0])
        for bad in ({"hour": -1}, {"hour": "90"}, {"hour": float("nan")}, {"hour": True}, {"setup": 1e9}, {"percent": []}, {"sign": "1.5"}, {"sign": "dollars and"}, {"sign": "<\n>"}, {"sign": 5}, {"per": {"steel": 3}}, {"per": {"steel": [3, "ton"]}}, {"per": {"": [3, "lb"]}},
                    {"parts": {"A": {"many": 0}}}, {"parts": {"A": {"many": 1.5}}}, {"parts": {"A": {"many": True}}}, {"parts": {"A": 3}}, {"parts": {"A" * 121: {"many": 3}}}, None, []):
            ok, msg = self.facts.set_price(bad)
            self.assertFalse(ok, bad)
            self.assertTrue(msg)
        self.assertEqual(self.facts.price(), {"hour": 90})
        # one wrong thing, and nothing of it is kept
        self.assertFalse(self.facts.set_price({"hour": 80, "setup": -1})[0])
        self.assertEqual(self.facts.price(), {"hour": 90})

    def test_a_file_that_somebody_typed_in(self):
        for text in ("", "{", "[]", '{"/mill/tool.tbl": 3}', '{"/mill/tool.tbl": {"price": [1], "tools": {"x": 1, "7": []}, "upto": "a"}}', '{"/mill/tool.tbl": {"price": {"hour": "a", "setup": 5}, "tools": {"7": {"since": "a", "old": {"steel": "b"}, "skip": 3, "good": "x"}}}}'):
            self.file.parent.mkdir(exist_ok=True)
            self.file.write_text(text, encoding="utf-8")
            self.assertIn(self.facts.price(), ({}, {"setup": 5}))
            self.assertEqual(self.facts.wear([run(1, (7, 5))])[7]["cut"], 5)
            self.assertTrue(self.facts.set_price({"hour": 70})[0])
            self.assertEqual(self.again().price()["hour"], 70)

    def test_when_the_disk_says_no(self):
        self.file.parent.write_text("a file, not a folder")
        self.assertRegex(self.facts.set_price({"hour": 90})[1], "^Not kept")

    def test_so_many_parts_are_remembered(self):
        with unittest.mock.patch("shop_facts.PARTS", 3):
            for n in ("A", "B", "C", "A", "D"):
                self.facts.set_price({"parts": {n: {"many": 2}}})
        self.assertEqual(list(self.facts.price()["parts"]), ["C", "A", "D"])
        self.assertEqual(read_price({"parts": {"A": {"many": 2, "note": "x"}}})[0], {"parts": {"A": {"many": 2}}})


class WearTests(Kept):
    def test_minutes_by_material(self):
        rows = [run(1, (7, 30), (3, 2), material="aluminum"), run(2, (7, 100), material="steel"), run(3, (7, 5)), run(4, (7, 60), material="steel", sim=True)]
        w = self.facts.wear(rows)
        self.assertEqual(w[7], {"cut": 135, "by": {"aluminum": 30, "steel": 100, "": 5}, "good": 0, "since": 0, "new": False})
        self.assertEqual(w[3]["cut"], 2)
        self.assertEqual(self.facts.wear(rows, sim=True)[7]["cut"], 60)
        self.assertEqual(self.facts.wear([]), {})

    def test_a_new_one_starts_at_0(self):
        rows = [run(1, (7, 30), (3, 2)), run(2, (7, 100))]
        self.assertTrue(self.facts.good_for(7, 120)[0])
        self.facts.begin([7], True, rows[-1]["id"], now=(T0 + 150_000) / 1000)
        w = self.again().wear(rows)
        self.assertEqual(w[7], {"cut": 0, "by": {}, "good": 120, "since": (T0 + 150_000) // 1000, "new": True})
        self.assertEqual(w[3]["cut"], 2)
        self.assertEqual(self.again().wear([*rows, run(3, (7, 8))])[7]["cut"], 8)
        # another kind of cutter: nothing is known of it, not even how long it is good for
        self.facts.begin([7], False, run(3)["id"], now=(T0 + 200_000) / 1000)
        self.assertEqual(self.again().wear([*rows, run(3, (7, 8))]), {3: w[3]})
        self.assertEqual(self.again().wear([*rows, run(3, (7, 8)), run(4, (7, 1))])[7], {"cut": 1, "by": {"": 1}, "good": 0, "since": (T0 + 200_000) // 1000, "new": False})

    def test_a_new_one_in_the_middle_of_a_run(self):
        """What the old one cut in that run is not the new one's, and what comes after is."""
        now = (T0 + 90_000) / 1000
        self.facts.begin([7, 3], True, run(1)["id"], {"id": run(1)["id"], "tools": {7: 12.5}}, now)
        w = self.facts.wear([run(1, (7, 20), (3, 4)), run(2, (7, 1))])
        self.assertEqual([w[7]["cut"], w[3]["cut"]], [8.5, 4])

    def test_runs_that_leave_the_log(self):
        rows = [run(n, (7, 10), material="steel" if n % 2 else "") for n in range(8)]
        self.facts.begin([7], True, rows[1]["id"], now=(T0 + 90_000) / 1000)          # after the first two
        self.assertEqual(self.facts.wear(rows)[7]["cut"], 60)
        self.facts.fold(rows[:3])
        self.assertEqual(self.facts.wear(rows)[7]["cut"], 60)          # (the log was not written: they are counted once)
        self.facts.fold(rows[:5])
        self.assertEqual(self.again().wear(rows[5:])[7]["by"], {"steel": 40 - 10, "": 30})
        self.facts.begin([7], True, rows[-1]["id"], now=(T0 + 1_000_000) / 1000)
        self.assertEqual(self.again().wear(rows[5:])[7]["cut"], 0)

    def test_a_clock_that_goes_back(self):
        """A computer without a clock of its own, or one that was put right: what came first is known all the same."""
        log, back = RunLog(Path(self.dir.name) / "runs.jsonl"), T0 / 1000 - 86400
        self.assertEqual(log.last_id(), 0)
        log._change(lambda rows: [*rows, run(1, (7, 30))])
        self.facts.begin([7], True, log.last_id(), now=back)
        self.assertEqual(self.facts.wear(log.newest())[7]["cut"], 0)
        self.facts.begin([7], True, log.last_id(), now=(T0 + 90_000) / 1000)
        for m in (8, 3):
            n = log._new_id(back)
            self.assertGreater(n, log.last_id())
            log._change(lambda rows, n=n, m=m: [*rows, {**run(0, (7, m)), "id": n}])
        self.assertEqual(self.again().wear(log.newest())[7]["cut"], 11)
        # nor are they lost when they leave the log
        self.facts.fold(list(reversed(log.newest())))
        self.assertEqual(self.again().wear([])[7]["cut"], 11)

    def test_how_long_it_is_good_for(self):
        self.assertEqual(self.facts.wear([]), {})
        self.assertTrue(self.facts.good_for(7, 60)[0])
        self.assertEqual(self.again().wear([])[7]["good"], 60)
        for bad in (-5, "60", float("inf"), True):
            self.assertFalse(self.facts.good_for(7, bad)[0], bad)
        self.assertTrue(self.facts.good_for(7, None)[0])
        self.assertEqual(self.facts.wear([]), {})

    def test_the_log_tells_what_leaves_it(self):
        log = RunLog(Path(self.dir.name) / "runs.jsonl")
        log.dropped = self.facts.fold
        with unittest.mock.patch.object(run_log, "KEEP", 5):
            for n in range(12):
                log._change(lambda rows, n=n: [*rows, run(n, (7, 10), material="steel")])
        self.assertEqual(len(log.newest()), 5)
        self.assertEqual(self.again().wear(log.newest())[7]["by"], {"steel": 120})


class ServiceTests(unittest.TestCase):
    NGC = "G17 G40 G80 G90 G94\nG20\nT7 M6 G43 H7\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F100\nG1 X3 F60\nG0 Z0.1\nT2 M6 G43 H2\nS3000 M3\nG0 X2 Y1\nG1 Z-0.2 F20\nG0 Z0.1\nM30\n"

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        folder = Path(self.dir.name)
        for name in ("TOOLS_OUT_FILE", "LENGTHS_FILE"):
            p = unittest.mock.patch.object(server, name, folder / f"{name}.json")
            p.start()
            self.addCleanup(p.stop)
        self.runs = folder / "runs.jsonl"
        self.be = make_backend(demo=True)
        self.table = folder / "tool.tbl"
        self.table.write_bytes(self.be.tool_table_path.read_bytes())
        self.be._explicit_tool_table_path = self.table
        self.svc = self.console()
        self.assertTrue(self.be.load_program_text(self.NGC, name="TWO.ngc")[0])

    def console(self):
        svc = server.WebConsole(self.be)
        svc.runs = RunLog(self.runs, sim=True)
        self.addCleanup(svc.stop)
        return svc

    def write(self, *rows):
        self.runs.write_text("".join(json.dumps({**r, "sim": True}) + "\n" for r in rows), encoding="utf-8")

    def cut(self, n):
        return (self.svc.shop_dict()["wear"].get(n) or {}).get("cut", 0)

    def until(self, done, seconds=20):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            self.svc.tick_once()
            s = json.loads(self.svc._state_json)
            if done(s):
                return s
            time.sleep(0.01)
        self.fail(f"never came: {s['interp']} {s['line']}")

    def test_a_program_that_is_run_wears_its_tools(self):
        self.svc.tick_once()
        self.assertTrue(self.svc.command("cycle_start", {"prog_version": self.be.program_version(), "tools": True, "plan": 0.1, "material": "steel"})["ok"])
        for t in (7, 2):
            self.until(lambda s, t=t: s["tool_change"] and s["tool_change_number"] == t)
            self.svc.command("cycle_start", {"resume": True})
        self.until(lambda s: self.svc.runs.newest())
        [r] = self.svc.runs.newest()
        self.assertEqual((r["ended"], r["material"]), ("finished", "steel"))
        w = self.svc.shop_dict()["wear"]
        self.assertGreater(w[7]["by"]["steel"], 0.02)
        self.assertEqual(w[7]["cut"], next(t["cut"] for t in r["tools"] if t["t"] == 7))
        # after a restart it is the same, and a new cutter starts at 0
        self.svc = self.console()
        self.assertEqual(self.svc.shop_dict()["wear"], w)
        r = self.svc.shop_action({"action": "new", "tool": 7})
        self.assertEqual((r["ok"], r["message"], r["shop"]["wear"][7]["cut"], r["shop"]["wear"][2]), (True, "T7 starts at 0", 0, w[2]))

    def test_a_new_cutter_at_its_change(self):
        """It is put in while the program waits: what is cut from there on is its own, and it has to be measured."""
        k = self.svc._tool_lengths(self.be.poll())
        k.holders = True
        for t in (7, 2):
            k.measured(t, 0.0, (1, 0.0))
        self.svc.tick_once()
        self.svc.command("cycle_start", {"prog_version": self.be.program_version(), "tools": True})
        self.until(lambda s: s["tool_change"] and s["tool_change_number"] == 7)
        self.svc.command("cycle_start", {"resume": True})
        self.until(lambda s: s["ngc_line"] >= 8)
        self.assertRegex(self.svc.shop_action({"action": "new", "tool": 7})["message"], "is cutting")
        self.until(lambda s: s["tool_change"] and s["tool_change_number"] == 2)
        r = self.svc.shop_action({"action": "new", "tool": 2})
        self.assertEqual((r["ok"], r["message"]), (True, "T2 starts at 0. Its length has to be set again"))
        self.assertNotIn(2, self.svc._tool_lengths(self.be.poll()).tools)
        self.assertTrue(self.svc.shop_action({"action": "new", "tool": 7})["ok"])          # (the one that was in just now, too)
        self.svc.command("cycle_start", {"resume": True})
        self.until(lambda s: self.svc.runs.newest())
        self.assertGreater(self.cut(2), 0)
        self.assertLess(self.cut(7), 0.011)

    def test_another_cutter_in_a_number(self):
        self.write(run(1, (1, 30), (2, 20), (3, 10)))
        self.svc.shop_action({"action": "good", "tool": 2, "minutes": 60})
        self.assertEqual([self.cut(n) for n in (1, 2, 3)], [30, 20, 10])
        by = {t["tool"]: t for t in self.svc.tools_dict()["tools"]}
        change = lambda n, **q: self.assertTrue(self.svc.tools_action({"action": "update", "orig_tool": n, "tool": n, "pocket": by[n]["pocket"], "diameter": by[n]["diameter"], "z_offset": 0, "comment": by[n]["comment"], **q})["ok"])  # noqa: E731
        change(1, comment=f"{by[1]['comment']}, sharp")
        change(1, diameter=by[1]["diameter"] - 0.004, measured=True)          # the same one: only its diameter was measured
        self.assertEqual([self.cut(n) for n in (1, 2, 3)], [30, 20, 10])
        change(1, diameter=by[1]["diameter"] + 0.1)
        change(2, comment="1/4-20 tap" if by[2]["profile"]["shape"] != "tap" else "1/2 end mill")
        self.assertEqual([self.cut(n) for n in (1, 2, 3)], [0, 0, 10])
        self.assertNotIn(2, self.svc.shop_dict()["wear"])                     # nor is it said how long the other kind is good for
        self.assertTrue(self.svc.tools_action({"action": "delete", "tool": 3})["ok"])
        self.assertTrue(self.svc.tools_action({"action": "add", "tool": 3, "diameter": by[3]["diameter"], "z_offset": 0, "comment": by[3]["comment"]})["ok"])
        self.assertEqual(self.cut(3), 0)

    def test_how_many_a_program_makes(self):
        many = server.WebConsole._how_many
        self.assertEqual([many(q) for q in ({"part_cam": {"copies": {"way": "vises", "count": 4}}}, {"part_cam": {"copies": {"count": "4"}}}, {"part_cam": {"copies": None}}, {"part_cam": 3}, {}, None, [])], [4, 1, 1, 1, 1, 1, 1])

    def test_what_tools_cost(self):
        """Said, kept, written down when one breaks; and gone with the cutter when another kind has its number"""
        act = self.svc.shop_action
        self.assertTrue(act({"action": "costs", "tools": {"2": {"new": 7391.25, "drawer": 2}}})["ok"])
        self.assertFalse(act({"action": "costs", "tools": {"998": {"new": 1}}})["ok"])
        self.write(run(1, (2, 20), material="steel"))
        r = act({"action": "new", "tool": 2, "why": "broken", "cost": 5, "program": "BRACKET.ngc"})
        [e] = r["shop"]["costs"]["events"]
        self.assertEqual((r["shop"]["costs"]["tools"]["2"]["drawer"], e["by"], e["why"], self.cut(2)), (1, {"steel ": 20}, "broken", 0))
        self.svc.tick_once()
        said = json.dumps([self.svc.tools_dict(), self.svc.program_dict(), self.svc.runs_dict(), self.svc.part_dict(), json.loads(self.svc._state_json)], default=str)
        self.assertNotIn("7391.25", said)
        self.assertEqual([p.name for p in Path(self.dir.name).iterdir() if p.is_file() and "7391.25" in p.read_text(encoding="utf-8", errors="replace")], ["shop.json"])
        self.assertTrue(act({"action": "drop", "id": e["id"]})["ok"])
        self.assertTrue(self.svc.tools_action({"action": "delete", "tool": 2})["ok"])
        self.assertEqual(self.svc.shop_dict()["costs"]["tools"], {})

    def test_what_is_refused(self):
        for bad in ({}, {"action": "x"}, {"action": "new"}, {"action": "new", "tool": 998}, {"action": "new", "tool": "7"}, {"action": "new", "tool": True}, {"action": "good", "tool": 1, "minutes": -1}, {"action": "price", "hour": "many"}):
            self.assertFalse(self.svc.shop_action(bad)["ok"], bad)
        self.assertEqual(self.svc.shop_dict(), NOTHING)

    def test_without_a_file_for_the_runs_nothing_is_said_of_tools(self):
        self.svc.runs = RunLog(sim=True)
        self.assertIsNone(self.svc.shop_dict()["wear"])
        self.assertEqual(self.svc.shop_action({"action": "price", "hour": 80})["shop"]["price"], {"hour": 80})

    def test_a_price_is_in_its_own_file_only(self):
        """Not in what the page gets of tools, programs and runs, and not in what is written elsewhere."""
        self.assertTrue(self.svc.shop_action({"action": "price", "hour": 7391.25, "parts": {"TWO": {"many": 4817}}})["ok"])
        self.svc.tick_once()
        said = json.dumps([self.svc.tools_dict(), self.svc.program_dict(), self.svc.runs_dict(), self.svc.part_dict(), self.svc.part_sides(), json.loads(self.svc._state_json)], default=str)
        self.assertNotIn("7391.25", said)
        self.assertNotIn("4817", said)
        self.assertEqual([p.name for p in Path(self.dir.name).iterdir() if p.is_file() and "7391.25" in p.read_text(encoding="utf-8", errors="replace")], ["shop.json"])

    def test_over_http_like_every_other_address(self):
        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.svc))
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()

        def ask(method, body=None, **headers):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
            c.request(method, "/api/shop", body, {"Content-Type": "application/json", **headers})
            r = c.getresponse()
            got = r.status, json.loads(r.read())
            c.close()
            return got
        try:
            self.assertEqual(ask("GET"), (200, NOTHING))
            self.assertEqual(ask("POST", json.dumps({"action": "price", "hour": 90}))[1]["shop"]["price"], {"hour": 90})
            for bad in ({"Host": "somewhere.example"}, {"Origin": "http://somewhere.example"}):
                self.assertEqual((ask("GET", **bad)[0], ask("POST", "{}", **bad)[0]), (403, 403))
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
