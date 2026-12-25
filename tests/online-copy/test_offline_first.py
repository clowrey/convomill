"""What the page of the online copy shows before its Python runs (online-copy/first_answers.py) is what the service says then, of this very build, and nothing private."""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import build  # noqa: E402
import by_version  # noqa: E402
import first_answers  # noqa: E402

def clean_env(home: str) -> dict[str, str]:
    """as in a browser: a home of its own, and nothing that another test has said about folders (its programs would be in the list)"""
    return {**{k: v for k, v in os.environ.items() if not k.startswith(("CONVOMILL_", "DP_"))}, "HOME": home}


# the service of this folder, started as offline_host.js does it after the page has shown its first picture, and as it does it for a page that waits
ASK = """
import json, sys
sys.modules['pwd'] = None       # (else this computer's own programs are in the list)
sys.path.insert(0, 'online-copy')
import host
sys.platform = 'emscripten'
first, seed = json.load(open(sys.argv[1])), int(sys.argv[2])
host.boot(first['program'], seed)
state = json.loads(host.tick())
said = {}
for url, was in first['answers'].items():
    status, kind, body = host.answer('GET', url)
    said[url] = [status, kind, was[2] if isinstance(was[2], dict) else body.decode()]
if not seed:
    for q in ({'cmd': 'reset'}, {'cmd': 'simulate', 'value': False}):
        host.answer('POST', '/api/cmd', json.dumps(q))
    host.tick()
    state = json.loads(host._app._state_json)
print(json.dumps([state, said]))
"""


class FirstAnswersTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls._tmp.name) / "site"
        cls.res = build.build(cls.out)
        cls.files = first_answers.files_of(cls.out)
        cls.first = {p.name[:-5]: json.loads(p.read_text(encoding="utf-8")) for p in (cls.out / "first").iterdir()}

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def service(self, name: str, seed: int):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "repo"
            for rel, body in self.files.items():
                (repo / rel).parent.mkdir(parents=True, exist_ok=True)
                (repo / rel).write_text(body, encoding="utf-8")
            r = subprocess.run([sys.executable, "-c", ASK, str(self.out / "first" / f"{name}.json"), str(seed)], cwd=repo, env=clean_env(tmp), capture_output=True, text=True, timeout=120)
            self.assertEqual(r.returncode, 0, r.stderr[-1500:])
            return json.loads(r.stdout.splitlines()[-1])

    def test_every_program_of_the_page_has_its_own(self):
        programs = {Path(f).name for f in self.files if f.startswith("examples/programs/") and f.endswith((".dp", ".ngc"))}
        self.assertEqual(set(self.first), programs)
        for name, f in self.first.items():
            self.assertEqual((f["program"], json.loads(f["answers"]["/api/program?short=1"][2])["version"]), (name, f["state"]["prog_version"]))
            self.assertFalse(f["state"]["sim"]["on"], "at rest: the page does not have to end a simulation first")

    def test_they_are_what_the_service_says(self):
        """The versions too, or the page would load its program again when the service comes."""
        for name in ("bearing_seal_housing.dp", "star_knob.ngc"):
            f, (state, said) = self.first[name], self.service(name, self.first[name]["seed"])
            self.assertEqual({**state, "t": 0}, f["state"])
            for url, was in f["answers"].items():
                now = said[url]
                self.assertEqual(now[:2], was[:2], url)
                if isinstance(was[2], str) and was[1] == "application/json":
                    now, was = json.loads(now[2]), json.loads(was[2])
                    if url == "/api/tools":              # (its folder has another name each time)
                        self.assertTrue(now.pop("path") and was.pop("path") == "/tmp/dpweb-tools/tool.tbl")
                    if url == "/api/catalog":            # (a file's date is that of its unpacking here, and the list goes by it)
                        now, was = ({q["name"]: {k: v for k, v in q.items() if k not in ("mtime", "folder")} for q in x["items"]} for x in (now, was))
                    self.assertEqual(now, was, url)

    def test_only_the_versions_are_others_than_in_a_page_that_waits(self):
        f = self.first["bearing_seal_housing.dp"]
        state, said = self.service("bearing_seal_housing.dp", 0)
        other = {k for k in state if state[k] != f["state"].get(k)}
        self.assertLessEqual(other, {"t", "prog_version", "classic_version", "sim", "notice"})
        self.assertEqual({k: v for k, v in state["sim"].items() if k != "run_id"}, {k: v for k, v in f["state"]["sim"].items() if k != "run_id"})
        self.assertGreater(state["prog_version"], 10**12)                 # never the same as one that is made beforehand
        self.assertLess(f["state"]["prog_version"], 10**6)

    def test_the_page_names_the_mark_of_its_build(self):
        mark = first_answers.mark_of(self.files)
        self.assertEqual({f["mark"] for f in self.first.values()}, {mark})
        self.assertNotEqual(first_answers.mark_of({**self.files, "examples/programs/bracket.dp": "N1"}), mark)
        for page in ("index.html", "next.html"):
            html = (self.out / page).read_text(encoding="utf-8")
            self.assertIn(f'data-first="first/" data-mark="{mark}" data-program="bearing_seal_housing.dp"', html)
            self.assertIn('as="fetch" crossorigin href="first/bearing_seal_housing.dp.json"', html)
        self.assertNotIn("data-first", (self.out / "current.html").read_text(encoding="utf-8"))          # (it opens ready to simulate, and asks for other things)

    def test_nothing_private_is_in_them(self):
        texts = [p.read_text(encoding="utf-8") for p in (self.out / "first").iterdir()]
        self.assertEqual({m for t in texts for m in re.findall(r"/(?:home|mnt|root|Users)/[^\"\\]*", t)}, set())
        self.assertEqual({m for t in texts for m in re.findall(r"/tmp/[\w./-]*", t)}, {"/tmp/dpweb-tools/tool.tbl"})
        self.assertEqual({q["name"] for q in json.loads(self.first["bracket.dp"]["answers"]["/api/catalog"][2])["items"]}, set(self.first))
        # and what is, is found
        p = self.out / "first" / "bracket.dp.json"
        was = p.read_text(encoding="utf-8")
        try:
            f = json.loads(was)
            f["answers"]["/api/runs"][2] = "of /home/" + "somebody/x, ask a.b" + "@example.com"
            p.write_text(json.dumps(f), encoding="utf-8")
            self.assertEqual(len(build.private_hits(self.out)), 2)
        finally:
            p.write_text(was, encoding="utf-8")


class ByVersionTest(unittest.TestCase):
    def test_they_go_into_the_folder_of_the_version(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            (out / "first").mkdir()
            for name, text in {"mill.py": "x", "page.js": "", "offline.js": "", "first/a.dp.json": "{}", "index.html": '<head></head><script src="offline.js" data-first="first/" data-mark="m"></script>\n<script type="module" src="page.js"></script>', "current.html": "<head></head>"}.items():
                (out / name).write_text(text, encoding="utf-8")
            v = f"v/{by_version.by_version(out)['version']}"
            html = (out / "index.html").read_text(encoding="utf-8")
            self.assertIn(f'<script src="offline.js" data-first="{v}/first/" data-mark="m"></script>', html)
            self.assertTrue((out / v / "first" / "a.dp.json").is_file())
            self.assertFalse((out / "first").exists())
            self.assertIn(f'<link rel="preload" as="fetch" crossorigin href="{v}/mill.py" fetchpriority="low">', html)
            self.assertNotIn("preload", (out / "current.html").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
