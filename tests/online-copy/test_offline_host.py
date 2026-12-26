"""The offline console (offline/): host.py drives the real service without threads or a
socket, the way the Pyodide page does, and build.py makes a folder a static host can serve."""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import unittest
import unittest.mock
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
ROOT = folders.REPO

import build  # noqa: E402
import first_answers  # noqa: E402
from test_offline_first import clean_env  # noqa: E402
import host  # noqa: E402


def req(method: str, path: str, body: dict | None = None):
    status, ctype, text = json.loads(host.request(method, path, json.dumps(body) if body is not None else ""))
    return status, (json.loads(text) if ctype == "application/json" else text)


class OfflineHostTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        threads = threading.active_count()
        cls.info = json.loads(host.boot())
        cls.threads_started = threading.active_count() - threads

    def test_boot_starts_no_thread(self):
        self.assertEqual(self.info["backend"], "mock")
        self.assertEqual(self.threads_started, 0)

    def test_tick_streams_state_only_when_it_changes(self):
        first = host.tick()
        state = json.loads(first or host._app._state_json)
        self.assertIn("banner", state)
        self.assertIn("t", state)
        self.assertEqual(host.tick(), "")      # idle machine: nothing new to send

    def test_a_tick_that_fails_says_that_the_state_is_old(self):
        import time
        host.tick()
        with unittest.mock.patch.object(host._app, "state_dict", side_effect=RuntimeError("odd")), unittest.mock.patch.object(sys, "stderr", open(os.devnull, "w")) as nowhere:
            self.addCleanup(nowhere.close)
            host._app._passed = time.monotonic() - 60
            self.assertIs(json.loads(host.tick())["fresh"], False)
            self.assertEqual(host.tick(), "")                       # said once
        host._app._next_push = 0
        self.assertIs(json.loads(host.tick())["fresh"], True)       # by itself, though nothing else has changed
        self.assertEqual(host.tick(), "")

    def test_requests_go_through_the_real_handler(self):
        status, jog = req("GET", "/api/jog")
        self.assertEqual(status, 200)
        self.assertEqual(len(jog["pos_work"]), 3)
        status, res = req("POST", "/api/catalog", {"action": "load", "name": "bearing_housing.dp"})
        self.assertTrue(res["ok"], res)
        status, prev = req("GET", "/api/catalog/preview?name=bolt_circle.dp")
        self.assertEqual(status, 200)
        self.assertEqual(req("POST", "/api/nope", {})[0], 404)
        status, ctype, body = host.answer("GET", "/api/catalog/preview?name=bolt_circle.dp")      # what the page gets: bytes
        self.assertEqual((status, ctype, json.loads(body)), (200, "application/json", prev))
        # and for a price: which cut makes which line (sideWork() in page/money/next_price.js)
        self.assertNotIn("kept", prev)
        priced = req("GET", "/api/catalog/preview?name=bearing_block.dp&cuts=1")[1]
        self.assertTrue(priced["kept"]["cuts"] and priced["events"] and priced["dp_to_ngc"] and priced["gcode"])

    def test_the_examples_have_their_small_pictures(self):
        some = {f["name"]: f["small"] for f in req("GET", "/api/catalog")[1]["items"] if f["origin"]["example"]}
        self.assertGreater(len(some), 15)
        self.assertTrue(all(some.values()), some)
        name, mark = next(iter(some.items()))
        status, ctype, body = host.answer("GET", f"/api/catalog/small?name={name}&v={mark}")
        self.assertEqual((status, ctype, body[1:4]), (200, "image/png", b"PNG"))
        self.assertIn("examples/example_pictures.json", build.DATA)

    def test_what_a_part_costs_works_here_and_nothing_is_said_of_tools(self):
        """The page keeps the prices in the browser and says them again; there is no log of runs that lasts."""
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.object(sys.modules["server"], "TOOLS_OUT_FILE", Path(tmp) / "out.json"):
            self.assertEqual(req("GET", "/api/shop"), (200, {"price": {}, "wear": None, "costs": {"tools": {}, "life": {}, "by": "", "events": [], "tried": {}}}))
            kept = {"hour": 60, "per": {"steel": [2.5, "kg"]}, "parts": {"PLATE": {"many": 5}}}
            self.assertTrue(req("POST", "/api/shop", {**kept, "action": "price"})[1]["ok"])
            self.assertEqual(req("GET", "/api/shop")[1]["price"], kept)

    def test_todays_jobs_are_kept_with_the_visitors_programs(self):
        """The list is a file beside them, so the browser keeps it as it keeps those (offline_host.js); its page gets and changes it like any other."""
        self.assertEqual(host._app.jobs.path, Path(host._app.backend.program_dir) / "_jobs.json")
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.object(host._app.jobs, "path", Path(tmp) / "_jobs.json"), unittest.mock.patch.object(sys.modules["server"], "TOOLS_OUT_FILE", Path(tmp) / "out.json"):
            self.assertEqual(req("POST", "/api/jobs", {"action": "add", "name": "flange_hub.dp", "many": 3})[1]["message"], "flange_hub is on the list")
            self.assertEqual([(j["name"], j["many"]) for j in req("GET", "/api/jobs")[1]["jobs"]], [("flange_hub", 3)])
            self.assertTrue(req("GET", "/api/jobs/program?name=flange_hub.dp")[1]["ok"])
            self.assertEqual(json.loads((Path(tmp) / "_jobs.json").read_text(encoding="utf-8"))["jobs"][0]["many"], 3)
        self.assertNotIn("_jobs.json", [p.name for p in host._app.backend.list_catalog()])
        self.assertEqual(req("GET", "/api/jobs")[1]["jobs"], [])

    def test_ones_own_building_blocks_are_kept_with_the_visitors_programs(self):
        blocks = host._app.blocks
        self.assertEqual(blocks.path(), Path(host._app.backend.program_dir) / "_blocks.json")
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.object(blocks, "path", lambda: Path(tmp) / "_blocks.json"):
            self.assertEqual(req("GET", "/api/blocks")[1]["blocks"], [])
            self.assertTrue(req("POST", "/api/blocks", {"action": "keep", "block": {"name": "One hole", "units": "mm", "shapes": [{"kind": "hole"}]}})[1]["ok"])
            self.assertEqual([b["name"] for b in req("GET", "/api/blocks")[1]["blocks"]], ["One hole"])

    def test_quotes_and_invoices_are_kept_with_the_visitors_programs(self):
        """A file beside them and one for each picture, right in that folder: the browser keeps only what lies there (offline_host.js)."""
        folder, papers = Path(host._app.backend.program_dir), host._app.papers
        self.assertEqual(papers.path(), folder / "_papers.json")
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.object(papers, "path", lambda: Path(tmp) / "_papers.json"):
            logo = "data:image/png;base64,iVBORw0KGgoAAAA="
            self.assertTrue(req("POST", "/api/papers", {"action": "head", "head": {"name": "Little Shop", "logo": logo}})[1]["ok"])
            self.assertEqual(req("POST", "/api/papers", {"action": "new", "kind": "quote"})[1]["paper"]["state"], "draft")
            self.assertEqual(req("GET", "/api/papers?id=1&today=2026-12-23")[1]["paper"]["date"], "2026-12-23")
            self.assertEqual(req("GET", "/api/papers")[1]["head"]["logo"], logo)
            self.assertEqual(sorted(p.name[:8] for p in Path(tmp).iterdir()), ["_papers.", "_papers_"])
            self.assertEqual(req("GET", "/api/papers?program=flange_hub.dp")[1]["name"], "flange_hub")
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.object(papers, "path", lambda: Path(tmp) / "_papers.json"):
            # nothing typed at all: it is finished, and says that it is a sample
            q = req("POST", "/api/papers", {"action": "new", "kind": "quote", "body": {"parts": [{"steps": [{"many": 1, "one": 9000}]}]}, "today": "2026-12-23"})[1]["paper"]
            q = req("POST", "/api/papers", {"action": "finish", "id": q["id"], "rev": q["rev"], "today": "2026-12-23"})[1]["paper"]
            self.assertEqual((q["no"], q["head"]["name"], q["who"], q["until"], q["sums"]["total"]), ("SAMPLE-1", "Test shop", "Sample customer", "2027-01-22", 9000))
            self.assertIn("planner/usual.js", build.DATA)
        self.assertIn("|papers", next(ln for ln in (folders.REPO / "online-copy/offline_host.js").read_text(encoding="utf-8").splitlines() if "WRITES =" in ln))

    def test_it_starts_with_the_program_that_was_open(self):
        self.assertEqual(host.opened().lower(), "bearing_seal_housing.dp")
        code = ("import sys, json; sys.path.insert(0, 'online-copy'); import host\n"
                "for last in ('FLANGE_HUB.DP', 'heat_sink.ngc', 'gone.dp', ''): host.boot(last); print(host.opened().lower())")
        out = subprocess.run([sys.executable, "-c", code], cwd=folders.REPO, capture_output=True, text=True, timeout=120)
        self.assertEqual(out.stdout.split()[-4:], ["flange_hub.dp", "heat_sink.ngc", "bearing_seal_housing.dp", "bearing_seal_housing.dp"], out.stderr[-500:])

    def test_an_edited_program_is_still_the_file_it_came_from(self):
        code = ("import sys, json; sys.path.insert(0, 'online-copy'); import host\n"
                "for name in ('flange_hub.dp', 'strap_clamp.dp'):\n"
                "    host.boot(name)\n"
                "    host._app.backend.load_program_text(host._app.core._current_dp_text(), name=host._app.core.prog_name + '.DP')\n"
                "    print(Path(str(host._app.backend.poll().program_file)).name, host.opened())\n").replace("import host\n", "import host; from pathlib import Path\n", 1)
        out = subprocess.run([sys.executable, "-c", code], cwd=folders.REPO, capture_output=True, text=True, timeout=120)
        self.assertEqual(out.stdout.split()[-4:], ["FLANGE_H.DP", "flange_hub.dp", "STRAP_CL.DP", "strap_clamp.dp"], out.stderr[-500:])

    def test_ai_is_off_without_touching_the_network(self):
        status, ai = req("GET", "/api/ai")
        self.assertFalse(ai["available"])
        self.assertEqual(ai["error"], host.AI_OFF)
        status, res = req("POST", "/api/ai", {"action": "send", "text": "frame mill"})
        self.assertFalse(res["ok"])


class OfflineBuildTest(unittest.TestCase):
    def test_build_makes_a_relative_static_site(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            res = build.build(out)
            # the new page is the start page; the older one is still there as current.html, and nothing leads to it
            start = (out / "index.html").read_text(encoding="utf-8")
            for html in (start, (out / "next.html").read_text(encoding="utf-8")):
                self.assertRegex(html, rf'<script defer src="offline.js" data-first="first/" [^>]*></script>\n<script type="module" src="{folders.address_of("first_look.js")}"></script>')          # (that one brings page.js)
                self.assertNotIn('current.html', html)
                self.assertNotRegex(html, r'(src|href)="\.?/')
            self.assertIn('href="current.html"', (out / "classic.html").read_text(encoding="utf-8"))
            self.assertIn('name="claude:search"', start)
            html = (out / "current.html").read_text(encoding="utf-8")
            self.assertIn('<script src="offline.js"></script>', html)
            self.assertIn('name="claude:search"', html)
            self.assertIn('<body data-start-view="flute">', html)
            for box, value in (("wear", "3"), ("scale", "1"), ("spin", "1")):
                sel = re.search(rf'<select id="finish-{box}".*?</select>', html, re.S)[0]
                self.assertEqual(re.findall(r'value="(\d+)" selected', sel), [value], box)
            self.assertNotRegex(html, r'(src|href)="/')
            for js in out.rglob("*.js"):
                self.assertNotRegex(js.read_text(encoding="utf-8"), r"from '/|Worker\('/", js.name)
            files = first_answers.files_of(out)
            self.assertEqual(res["files"], len(files))
            for need in ("server/server.py", "online-copy/host.py",
                         "linuxcnc/practice-machine/practice-machine.ini", "examples/programs/bracket.dp"):
                self.assertIn(need, files)
            # what everybody waits for has one program, the one that opens first; the long ones come later, each by its name
            bundle = json.loads((out / "bundle.json").read_text(encoding="utf-8"))
            self.assertEqual([f for f in bundle["files"] if f.startswith("examples/programs/") and not f.endswith((".json", ".args"))], ["examples/programs/bearing_seal_housing.dp"])
            self.assertGreater(len(bundle["later"]), 40)
            for f, (size, count, _title) in bundle["later"].items():
                self.assertEqual((out / bundle["at"] / f"{Path(f).name}.txt").stat().st_size, size, f)
                self.assertGreater(count, 0, f)
            self.assertLess((out / "bundle.json").stat().st_size, 4_000_000, "the first visit waits for this file: what is long and not needed at the start comes later (build.split)")
            self.assertFalse([f for f in files if re.search(r"(^|/)test_|\.config/", f)])
            self.assertFalse(build.NOT_LOADED & set(files))
            self.assertFalse([f for f in files if f.rsplit("/", 1)[-1] in build.PRIVATE_PROGRAMS])
            self.assertEqual(build.private_hits(out), [])
            # Python in the page has these files and no others: the service has to start from them
            repo = Path(tmp) / "repo"
            for name, body in files.items():
                (repo / name).parent.mkdir(parents=True, exist_ok=True)
                (repo / name).write_text(body, encoding="utf-8")
            code = "import sys, json; sys.path.insert(0, 'online-copy'); import host; host.boot(); print(json.loads(host.request('GET', '/api/program', ''))[0], host.opened())"
            r = subprocess.run([sys.executable, "-c", code], cwd=repo, capture_output=True, text=True, timeout=120)
            self.assertEqual(r.stdout.split()[-2:], ["200", "bearing_seal_housing.dp"], r.stderr[-900:])
            self.assertIn("#<f> = #7", files["linuxcnc/subroutines/dp_cavity_toroid.ngc"])
            self.assertIn("#<fp> = #12", files["linuxcnc/subroutines/dp_frame.ngc"])
            self.assertTrue(all((out / folders.address_of(n)).is_file() for n in ("cutter.js", "finish.js", "viewer.js", "mill.py")))
            # the check catches a user path, an address and a LAN IP planted in the output
            (out / folders.address_of("app.js")).write_text("x = '/mnt/c/Users/someone/a'; y = 'a.b@example.com'; z = '192.168.1.20';", encoding="utf-8")  # privacy: ok
            hits = build.private_hits(out)
            self.assertEqual(len(hits), 3, hits)

    def test_scripts_by_version(self):
        """by_version.py: every address in the pages and in the modules leads to a file, all of one version, and private words are still found"""
        import by_version
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            build.build(out)
            res = by_version.by_version(out)
            code = out / "v" / res["version"]
            self.assertEqual(sorted(p.name for p in out.glob("*.js")), sorted(by_version.STAYS))
            self.assertFalse(list(out.glob("*.css")) + list(out.glob("*.py")))
            for name in ("index.html", "next.html", "current.html", "classic.html", "handbook.html"):
                html = (out / name).read_text(encoding="utf-8")
                named = re.findall(r'(?:src|href)="([\w./-]+\.(?:js|css))"', html)
                self.assertTrue(named, name)
                for at in named:
                    self.assertTrue((out / at).is_file() and (at in by_version.STAYS or at.startswith(f"v/{res['version']}/")), f"{name}: {at}")
            self.assertGreater((out / "index.html").read_text(encoding="utf-8").count("modulepreload"), 100)
            for js in code.rglob("*.js"):
                text = js.read_text(encoding="utf-8")
                for at in [*re.findall(r"(?:from |import\()'(\.\.?/[\w./-]+\.js)'", text), *re.findall(r"new URL\('(\.\.?/[\w./-]+\.\w+)', (?:import|ROOT)", text)]:
                    if not (js.parent / at).resolve().is_relative_to((code / folders.ASKED).resolve()):          # (the assistant's examples are not online, nor is it)
                        self.assertTrue((js.parent / at).is_file(), f"{js.name}: {at}")
                self.assertNotRegex(text, r"""new Worker\(\s*['"]""", js.name)
            bundle = json.loads((out / "bundle.json").read_text(encoding="utf-8"))
            self.assertTrue(bundle["at"].startswith(f"v/{res['version']}/") and (out / bundle["at"] / "spur_gear.ngc.txt").is_file() and not (out / "programs").exists())
            self.assertIn("immutable", (out / "_headers").read_text(encoding="utf-8"))
            self.assertEqual(build.private_hits(out), [])
            (code / folders.address_of("app.js")).write_text("y = 'a.b" + "@example.com';", encoding="utf-8")
            self.assertEqual(len(build.private_hits(out)), 1)

    def test_the_list_does_not_read_the_programs_that_come_later(self):
        """offline_host.js: until one is read there is a file of its size and nothing in it"""
        with tempfile.TemporaryDirectory() as tmp:
            out, repo = Path(tmp) / "site", Path(tmp) / "repo"
            build.build(out)
            bundle = json.loads((out / "bundle.json").read_text(encoding="utf-8"))
            for name, body in {**bundle["files"], **{n: "\0" * q[0] for n, q in bundle["later"].items()}}.items():
                (repo / name).parent.mkdir(parents=True, exist_ok=True)
                (repo / name).write_text(body, encoding="utf-8")
            code = ("import sys, json; sys.modules['pwd'] = None; sys.path.insert(0, 'online-copy'); import host\nfrom pathlib import Path\nseen, was = [], Path.read_text\n"
                    "def read(p, *a, **k): seen.append(p.name); return was(p, *a, **k)\n"
                    "Path.read_text = read\nhost.know(sys.argv[1]); host.boot(); print(json.dumps([json.loads(host.request('GET', '/api/catalog'))[2], seen]))")
            r = subprocess.run([sys.executable, "-c", code, json.dumps(bundle["later"])], cwd=repo, env=clean_env(tmp), capture_output=True, text=True, timeout=120)
            self.assertEqual(r.returncode, 0, r.stderr[-900:])
            listed, seen = json.loads(r.stdout.splitlines()[-1])
            self.assertEqual({Path(n).name for n in bundle["later"]} & set(seen), set())
            now, whole = ({q["name"]: {k: v for k, v in q.items() if k not in ("mtime", "folder")} for q in json.loads(t)["items"]}
                          for t in (listed, json.loads((out / "first/bearing_seal_housing.dp.json").read_text(encoding="utf-8"))["answers"]["/api/catalog"][2]))
            self.assertEqual(now, whole)

    def test_page_runs_without_the_modules_left_out(self):
        blocked = sorted(Path(p).stem for p in build.NOT_LOADED)
        code = (
            "import sys, json\n"
            f"for m in {blocked!r}: sys.modules[m] = None\n"
            f"sys.path.insert(0, {str(folders.REPO / "online-copy")!r})\n"
            "import host\n"
            "host.boot()\n"
            "assert json.loads(host.tick())['sim']['on'], 'opens in SIMULATE'\n"
            "R = lambda m, p, b=None: json.loads(host.request(m, p, json.dumps(b) if b is not None else ''))\n"
            "for p in ['/api/catalog', '/api/editor', '/api/program', '/api/tools', '/api/mdi', '/api/jog', '/api/setup', '/api/status', '/api/ai']:\n"
            "    assert R('GET', p)[0] == 200, p\n"
            "assert json.loads(R('POST', '/api/catalog', {'action': 'load', 'name': 'bearing_block.dp'})[2])['ok']\n"
            "assert R('GET', '/api/catalog/preview?name=drill_row.dp')[0] == 200\n"
            "R('POST', '/api/cmd', {'cmd': 'cycle_start'})\n"
            "[host.tick() for _ in range(30)]\n"
            "assert json.loads(R('POST', '/api/mdi', {'action': 'preview', 'cmd': 'G0 X1'})[2]) is not None\n"
            "print('ok')\n"
        )
        r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120)
        self.assertEqual(r.stdout.strip().splitlines()[-1:], ["ok"], r.stdout[-2000:] + r.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
