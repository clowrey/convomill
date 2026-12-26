"""Quotes and invoices (papers.py): what they come to, to the cent; numbers without a gap; what is finished stays as it is; the order and the invoice out of a quote."""
from __future__ import annotations

import base64
import http.client
import json
import os
import random
import stat
import sys
import tempfile
import threading
import unittest
import unittest.mock
from decimal import ROUND_HALF_UP, Decimal
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("CONVOMILL_VOICE_CONFIG_DIR", tempfile.mkdtemp(prefix="dpweb-test-ai-"))

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import server  # noqa: E402
import papers  # noqa: E402
from lcnc_backend import make_backend  # noqa: E402

DAY = "2026-12-23"
PNG = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"x" * 40).decode()
JPG = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"y" * 40).decode()
OWN = {"hour": 91.75, "setup": 20, "next": 2, "percent": 17.5, "change": 2, "per": 4.5, "pounds": 0.59, "guess": False, "sides": [{"minutes": 10.123, "changes": 3, "many": 1, "plate": False, "turns": 2, "jaws": 1, "stays": 1}]}


def part(name="BRACKET", *steps, **more) -> dict:
    return {"name": name, "steps": [{"many": m, "one": c} for m, c in steps or [(10, 4774)]], "pick": 0, "setup": 0, **more}


def body(*parts, **more) -> dict:
    return {"customer": {"name": "Hill Pumps", "address": "1 Main St\nTown"}, "sign": "$", "parts": list(parts) or [part()], **more}


class Money(unittest.TestCase):
    def of(self, **more):
        clean, wrong = papers.read_body(body(**more) if "parts" not in more else {**body(), **more})
        self.assertEqual(wrong, "")
        return papers.sums(clean)

    def test_a_share_is_rounded_once_half_a_cent_up(self):
        self.assertEqual([papers.share(c, p) for c, p in ((1000, 8.25), (100, 0.5), (100, 1.5), (-100, 0.5), (4999, 10), (1, 49.9), (0, 20))], [83, 1, 2, -1, 500, 0, 0])
        # 1.15 % of $100.00 is $1.15 and not a hair less, as it would be in floating point
        self.assertEqual(papers.share(10000, 1.15), 115)
        rng = random.Random(5)
        for _ in range(3000):
            cents, percent = rng.randrange(0, 10 ** 9), rng.randrange(0, 10 ** 6) / 10 ** 4
            self.assertEqual(papers.share(cents, percent), int((Decimal(cents) * Decimal(str(percent)) / 100).quantize(Decimal(1), ROUND_HALF_UP)))

    def test_what_a_paper_comes_to(self):
        s = self.of(parts=[part("A", (10, 4774), setup=3000), part("B", (1, 9900), (50, 1234), pick=1)],
                    extras=[{"text": "Shipping", "sum": 2500}, {"text": "Regular customer", "less": True, "percent": 5}, {"text": "Rebate", "less": True, "sum": 100}], tax_rate=8.875)
        self.assertEqual([p["sum"] for p in s["parts"]], [50740, 61700])
        self.assertEqual(s["extras"], [{"of": 112440, "sum": 2500}, {"of": 114940, "sum": -5747}, {"of": 109193, "sum": -100}])
        self.assertEqual((s["net"], s["tax"], s["total"]), (109093, 9682, 118775))
        # nobody has said a tax: there is none; 0 % is said
        self.assertEqual([self.of(tax_rate=r)["tax"] for r in (None, 0)], [None, 0])

    def test_the_lines_are_always_the_total(self):
        rng = random.Random(9)
        for _ in range(500):
            s = self.of(parts=[part(f"P{i}", (rng.randrange(1, 999), rng.randrange(0, 10 ** 6)), setup=rng.choice((0, rng.randrange(1, 10 ** 5)))) for i in range(rng.randrange(1, 6))],
                        extras=[{"text": "x", "less": rng.random() < 0.5, **rng.choice(({"sum": rng.randrange(0, 10 ** 5)}, {"percent": rng.randrange(0, 4000) / 100}))} for _ in range(rng.randrange(0, 4))], tax_rate=rng.choice((None, 7.7, 19, 8.875)))
            self.assertEqual(sum(p["goods"] + p["setup"] for p in s["parts"]) + sum(x["sum"] for x in s["extras"]) + (s["tax"] or 0), s["total"])
            self.assertTrue(all(isinstance(v, int) for v in (s["net"], s["total"])))

    def test_what_makes_no_sense_is_not_taken(self):
        for bad in ({"parts": [part("A", (0, 5))]}, {"parts": [part("A", (1, 4.5))]}, {"parts": [part("A", (1, -4))]}, {"parts": [part("A", (True, 4))]}, {"parts": [part(setup=-1)]}, {"extras": [{"text": "x", "sum": -5}]},
                    {"extras": [{"text": "x", "percent": float("nan")}]}, {"tax_rate": 101}, {"tax_rate": "8"}, {"parts": [part()] * 61}, {"parts": [part("A", *[(i, 1) for i in range(1, 14)])]}):
            self.assertTrue(papers.read_body(body(**bad) if "parts" not in bad else {**body(), **bad})[1], bad)
        got = papers.read_body({"customer": {"name": " A\n B "}, "date": "2026-02-30", "sign": "x9", "parts": ["?", {"pick": 9}]})[0]
        self.assertEqual((got["customer"]["name"], got["date"], got["sign"], len(got["parts"]), got["parts"][1]["pick"]), ("A B", "", "$", 2, 0))
        self.assertEqual([papers.bump(n) for n in ("1001", "Q-2026-099", "009", "7a99")], ["1002", "Q-2026-100", "010", "7a100"])


class Kept(unittest.TestCase):
    def setUp(self):
        on = unittest.mock.patch.object(papers.switches, "DAY_LIST", True)               # (today's jobs are hidden for now)
        on.start()
        self.addCleanup(on.stop)
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.file = Path(self.dir.name) / "x" / "papers.json"
        self.asked = []
        self.there = ["BRACKET.ngc", "PLATE.dp"]
        self.p = self.again()

    def action(self, req):               # of today's jobs
        self.asked.append((req["name"], req["many"]))
        return {"ok": req["name"] != "FULL.ngc", "message": "There are 60 jobs at the most"}

    def again(self):
        return papers.Papers(lambda: self.file, lambda: self, lambda: [Path("/p") / n for n in self.there])

    def do(self, action, paper=None, ok=True, **more):
        r = self.p.action({"action": action, "today": DAY, **({"id": paper["id"], "rev": paper["rev"]} if paper else {}), **more})
        self.assertEqual(r["ok"], ok, r["message"])
        return r if not ok or action == "head" else r["paper"]

    def shop(self, **more):
        self.do("head", head={"name": "Little Shop", "address": "2 Side St", **more})

    def quote(self, *parts, **more):
        return self.do("finish", self.do("new", kind="quote", body=body(*parts, **more)))


class Papers(Kept):
    def test_one_begins_without_a_number_and_gets_it_when_it_is_finished(self):
        self.assertEqual(self.p.says()["papers"], [])
        self.assertFalse(self.file.exists())                              # looking writes nothing
        q = self.do("new", kind="quote", body=body())
        self.assertEqual((q["state"], q["no"], q["sums"]["total"], q["date"], q["until"]), ("draft", "", 47740, DAY, "2027-01-22"))
        self.shop(days_quote=20, terms="Net 30")
        q = self.do("finish", q)
        self.assertEqual((q["state"], q["no"], q["date"], q["until"], q["head"]["name"], q["head"]["terms"]), ("sent", "Q1001", DAY, "2027-01-12", "Little Shop", "Net 30"))
        self.assertEqual(self.quote(date="2026-12-01", until="2026-12-31")["no"], "Q1002")
        self.assertEqual(stat.S_IMODE(self.file.stat().st_mode), 0o600)

    def test_what_lacks_is_said(self):
        self.shop()
        for why, b in (("nothing on it", {**body(), "parts": []}), ("costs is not said", body(part("A", (1, None)))), ("less than nothing", body(extras=[{"text": "x", "less": True, "sum": 10 ** 8}])),
                       ("a day before", body(date="2026-12-10", until="2026-12-09"))):
            r = self.do("finish", self.do("new", kind="quote", body=b), ok=False)
            self.assertIn(why, r["message"])
            self.assertEqual(r["paper"]["no"], "")
        self.assertFalse(self.p.says()["numbers"]["quote"]["begun"])

    def test_with_nothing_typed_it_is_finished_as_a_sample(self):
        for kind, until in (("quote", "2027-01-22"), ("invoice", "2027-01-22")):
            q = self.do("new", kind=kind, body={"parts": [part("")], "extras": [{"text": ""}, {"text": "", "less": True, "sum": 100}]})
            q = self.do("finish", q)
            self.assertEqual((q["state"], q["no"][:7], q["date"], q["until"], q["head"]["name"], q["who"], q["sample"]), ("sent", "SAMPLE-", DAY, until, "Test shop", "Sample customer", "Sample: put in your shop's name and the customer's name"))
            self.assertEqual((q["body"]["parts"][0]["name"], [x["text"] for x in q["body"]["extras"]], q["sums"]["total"], q["sums"]["tax"]), ("Part 1", ["Discount"], 47640, None))
            self.assertEqual(q["head"]["terms"], "Payment within 30 days of the invoice.")
        r = self.p.says()
        self.assertEqual([(p["no"], p["customer"], p["sample"]) for p in r["papers"]], [("SAMPLE-2", "Sample customer", True), ("SAMPLE-1", "Sample customer", True)])
        # the shop's own row has not begun, no made-up customer is offered, and nothing made up is kept as if somebody had said it
        self.assertEqual((r["numbers"]["quote"], r["numbers"]["invoice"], r["customers"], r["head"]), ({"next": "Q1001", "begun": False}, {"next": "1001", "begun": False}, [], {"logo": ""}))
        self.assertEqual((r["usual"]["name"], r["usual"]["days_quote"]), ("Test shop", 30))
        # it can be thrown away, and a copy of it is the shop's own once its names are there
        c = self.do("copy", q)
        self.assertIsNone(self.do("drop", q))
        self.shop()
        self.assertEqual((c["body"]["customer"]["name"], self.p.says(c["id"])["paper"]["sample"]), ("", "Sample: put in the customer's name"))
        c = self.do("save", c, body=body())
        self.assertEqual([(q["no"], q["sample"], q["who"]) for q in [self.do("finish", c)]], [("1001", "", "Hill Pumps")])

    def test_what_is_typed_wins_and_none_leaves_it_out(self):
        self.shop(terms="none", pay="None", days_quote="none", days_invoice=14)
        q = self.do("new", kind="quote", body=body())
        self.assertEqual((q["until"], q["head"], q["sample"]), ("", {"name": "Little Shop", "address": "2 Side St"}, ""))
        self.shop(terms="", days_quote=None)                             # emptied: the usual ones again, that go by the shop's days
        q = self.p.says(q["id"], DAY)["paper"]
        self.assertEqual((q["until"], q["head"]["terms"]), ("2027-01-22", "Payment within 14 days of the invoice."))
        self.shop(days_invoice=0)
        self.assertEqual(self.p.says(q["id"], DAY)["paper"]["head"]["terms"], "Payment when the invoice arrives.")
        self.assertIn("whole number", self.p.action({"action": "head", "head": {"days_quote": "x"}})["message"])

    def test_finished_it_stays_as_it_is(self):
        self.shop(logo=PNG, tax_rate=5, tax_name="VAT")
        q = self.quote(part(picture=JPG))
        self.assertEqual((q["body"]["tax_name"], q["sums"]["tax"]), ("VAT", 2387))
        before = json.dumps(self.p.says(q["id"])["paper"])
        self.shop(name="Other Shop", logo="", tax_rate=9, terms="Pay at once", days_quote=3)
        for a in ("save", "drop", "finish"):
            self.assertIn("stays as it is", self.do(a, q, ok=False, body=body(part("X")))["message"])
        self.assertEqual(json.dumps(self.again().says(q["id"], "2027-05-05")["paper"]), before)
        self.assertEqual((q["pictures"][q["head"]["logo"]], q["pictures"][q["body"]["parts"][0]["picture"]]), (PNG, JPG))
        # only whether the shop's costs are shown can still be said: nothing else of it changes
        was = json.loads(before)
        for on in (True, False):
            now = self.do("breakdown", q, on=on)
            self.assertEqual({**now, "rev": 0, "body": {**now["body"], "breakdown": None}}, {**was, "rev": 0, "body": {**was["body"], "breakdown": None}})
            self.assertIs(now["body"]["breakdown"], on)
            q = now
        # a new one like it can be changed, and has the head of now
        c = self.do("copy", q)
        self.assertEqual((c["state"], c["no"], c["head"]["name"], c["body"]["parts"], c["body"]["date"]), ("draft", "", "Other Shop", q["body"]["parts"], ""))

    def test_the_row_of_numbers_has_no_gap(self):
        self.shop()
        self.do("head", first={"invoice": "2027-009"})
        self.assertIn("digit", self.p.action({"action": "head", "first": {"invoice": "abc"}})["message"])
        given = []
        for i in range(6):
            q = self.do("new", kind="invoice", body=body())
            if i % 2:
                self.do("drop", q)
                continue
            q = self.do("finish", q)
            given.append(q["no"])
            self.p = self.again()
        self.assertEqual(given, ["2027-009", "2027-010", "2027-011"])
        self.assertIn("goes on from 2027-011", self.p.action({"action": "head", "first": {"invoice": "5000"}})["message"])
        # a wrong one is cancelled and keeps its number
        last = self.p.says(5)["paper"]
        self.assertEqual(self.do("state", last, to="cancelled")["state"], "cancelled")
        self.assertEqual(self.do("finish", self.do("new", kind="invoice", body=body()))["no"], "2027-012")
        self.assertEqual(self.p.says()["numbers"]["quote"], {"next": "Q1001", "begun": False})

    def test_two_pages_at_once_do_not_undo_each_other(self):
        self.shop()
        q = self.do("new", kind="quote", body=body())
        self.do("save", q, body=body(part("NEW")))
        r = self.do("save", q, ok=False, body=body(part("OLD")))
        self.assertIn("another page", r["message"])
        self.assertEqual(r["paper"]["body"]["parts"][0]["name"], "NEW")
        self.do("finish", q, ok=False)
        many = [threading.Thread(target=lambda: self.p.action({"action": "new", "kind": "quote", "body": body()})) for _ in range(12)]
        for t in many:
            t.start()
        for t in many:
            t.join()
        self.assertEqual([p["id"] for p in self.p.says()["papers"]], list(range(13, 0, -1)))

    def test_from_a_quote_come_the_order_and_the_invoice(self):
        self.shop(days_invoice=14)
        q = self.quote(part("BRACKET", (1, 9000), (10, 4774), (50, 3000), program="BRACKET.ngc", setup=3000, own=OWN), part("Plate", (4, 1000), program="PLATE.ngc"), part("By hand", (1, 500)), extras=[{"text": "Discount", "less": True, "percent": 10}])
        self.assertIn("How many", self.do("choose", q, ok=False, chosen=[3, 0, 0])["message"])
        q = self.do("choose", q, chosen=[2, 0, 0])
        r = self.p.action({"action": "order", "id": q["id"], "rev": q["rev"]})
        self.assertEqual((r["ok"], r["message"]), (True, "On today's jobs: BRACKET, Plate. Not on them: By hand: it has no program in the list"))
        self.assertEqual(self.asked, [("BRACKET.ngc", 50), ("PLATE.dp", 4)])
        q = r["paper"]
        self.assertEqual((q["state"], q["ordered"], q["sums"]["total"]), ("accepted", [0, 1], self.p.says(q["id"])["paper"]["sums"]["total"]))
        self.do("order", q, ok=False)                                    # not a second time
        self.assertEqual(len(self.asked), 2)
        self.assertIn("jobs already", self.do("choose", q, ok=False, chosen=[1, 0, 0])["message"])
        i = self.do("invoice", q)
        self.assertEqual((i["kind"], i["state"], i["no"], i["from"], i["until"]), ("invoice", "draft", "", q["id"], "2027-01-06"))
        self.assertEqual(i["body"]["parts"][0]["steps"], [{"many": 50, "one": 3000, "hand": False}])
        self.assertEqual(i["sums"]["total"], round((153000 + 4000 + 500) * 0.9))
        i = self.do("finish", i)
        self.assertEqual(i["no"], "1001")
        q = self.p.says(q["id"])["paper"]
        self.assertEqual(q["invoices"], [{"id": i["id"], "no": "1001", "state": "sent"}])
        self.assertIn("invoice", self.do("state", q, ok=False, to="declined")["message"])

    def test_what_was_paid(self):
        self.shop()
        i = self.do("finish", self.do("new", kind="invoice", body=body()))
        self.assertEqual(i["open"], 47740)
        for bad in (0, -5, 1.5, 47741, None):
            self.do("paid", i, ok=False, sum=bad)
        i = self.do("paid", i, sum=40000, at="2026-12-24")
        self.assertEqual((i["open"], i["paid_sum"], i["paid"]), (7740, 40000, [{"at": "2026-12-24", "sum": 40000}]))
        self.assertIn("paid on it", self.do("state", i, ok=False, to="cancelled")["message"])
        i = self.do("paid", i, sum=7740)
        self.assertEqual((i["open"], self.p.says()["papers"][0]["open"]), (0, 0))
        i = self.do("unpaid", i, index=0)
        self.assertEqual((i["open"], i["sums"]["total"]), (40000, 47740))
        self.do("paid", self.quote(), ok=False, sum=5)

    def test_customers_come_back_and_pictures_go_with_the_last_paper(self):
        self.shop()
        a = self.do("new", kind="quote", body=body(part(picture=JPG)))
        b = self.do("new", kind="quote", body={**body(part(picture=a["body"]["parts"][0]["picture"])), "customer": {"name": "HILL PUMPS", "address": "New address"}})
        self.assertEqual(self.p.says()["customers"], [{"name": "HILL PUMPS", "address": "New address", "tax_no": ""}])
        pics = lambda: [f.name for f in self.file.parent.iterdir() if f != self.file]  # noqa: E731
        self.assertEqual(len(pics()), 1)
        self.do("drop", a)
        self.assertEqual(len(pics()), 1)
        self.do("drop", b)
        self.assertEqual(pics(), [])
        for bad in ("data:image/svg+xml;base64,AAAA", "data:image/png;base64,AAAA", "../../x", "data:image/png;base64,?"):
            self.assertEqual(self.do("new", kind="quote", body=body(part(picture=bad)))["body"]["parts"][0]["picture"], "")
        self.assertIn("picture", self.p.action({"action": "head", "head": {"logo": "data:image/gif;base64,AAAA"}})["message"])

    def test_a_file_that_cannot_be_read_is_left_alone(self):
        self.shop()
        self.quote()
        for text in ("{broken", "[]", '{"head": {}}'):
            self.file.write_text(text, encoding="utf-8")
            p = self.again()
            for r in (p.says(), p.action({"action": "new", "kind": "invoice"})):
                self.assertFalse(r["ok"])
                self.assertIn("can't be read", r["message"])
            self.assertEqual(self.file.read_text(encoding="utf-8"), text)

    def test_what_could_not_be_written_was_not_done(self):
        self.shop()
        q = self.do("new", kind="invoice", body=body())
        with unittest.mock.patch.object(papers.Papers, "_put", side_effect=OSError("disk full")):
            r = self.do("finish", q, ok=False)
        self.assertIn("disk full", r["message"])
        self.assertEqual((r["paper"]["no"], r["paper"]["state"], self.p.says()["numbers"]["invoice"]["begun"]), ("", "draft", False))
        self.assertEqual(self.do("finish", q)["no"], "1001")


class Service(unittest.TestCase):
    NGC = "G17 G40 G80 G90 G94\nG20\nT7 M6 G43 H7\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F100\nG1 X3 F60\nG0 Z0.1\nM30\n"

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        folder = Path(self.dir.name)
        for name in ("TOOLS_OUT_FILE", "LENGTHS_FILE", "ZEROS_FILE"):
            p = unittest.mock.patch.object(server, name, folder / "set" / f"{name}.json")
            p.start()
            self.addCleanup(p.stop)
        programs = folder / "programs"
        programs.mkdir()
        (programs / "ARM.ngc").write_text(self.NGC, encoding="utf-8")
        (programs / "ARM.cad.json").write_text(json.dumps({"material": "6061", "part_cam": {"copies": {"count": 4, "way": "plate"}}}), encoding="utf-8")
        be = make_backend(demo=True)
        be._explicit_program_dir = programs
        self.svc = server.WebConsole(be)
        self.addCleanup(self.svc.stop)

    def test_over_http_and_onto_todays_jobs(self):
        srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(self.svc))
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)

        def ask(method, path, req=None):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=10)
            c.request(method, path, json.dumps(req) if req is not None else None, {"Content-Type": "application/json"})
            got = json.loads(c.getresponse().read())
            c.close()
            return got
        self.assertEqual(ask("GET", "/api/papers")["papers"], [])
        self.assertEqual(ask("GET", "/api/papers?program=ARM.ngc"), {"ok": True, "name": "ARM", "sides": [{"name": "ARM", "file": "ARM.ngc", "many": 4, "plate": True}], "material": "6061"})
        self.assertFalse(ask("GET", "/api/papers?program=NONE.ngc")["ok"])
        ask("POST", "/api/papers", {"action": "head", "head": {"name": "Little Shop"}})
        q = ask("POST", "/api/papers", {"action": "new", "kind": "quote", "body": body(part("ARM", (12, 700), program="ARM.ngc", own=OWN))})["paper"]
        q = ask("POST", "/api/papers", {"action": "finish", "id": q["id"], "rev": q["rev"], "today": DAY})["paper"]
        r = ask("POST", "/api/papers", {"action": "order", "id": q["id"], "rev": q["rev"]})
        self.assertTrue(r["ok"], r["message"])
        self.assertEqual([(j["name"], j["many"]) for j in ask("GET", "/api/jobs")["jobs"]], [("ARM", 12)])
        self.assertEqual(ask("GET", f"/api/papers?id={q['id']}")["paper"]["no"], "Q1001")
        # it is in its own folder beside the other settings, and what it says is in nothing else that the page gets
        self.assertTrue((Path(self.dir.name) / "set" / "papers" / "papers.json").is_file())
        self.svc.tick_once()
        said = json.dumps([self.svc.program_dict(), self.svc.catalog_list(), self.svc.jobs.day(), json.loads(self.svc._state_json)], default=str)
        self.assertNotIn("Hill Pumps", said)


if __name__ == "__main__":
    unittest.main()
