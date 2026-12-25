"""Where a service that is started from ConvoMill's own folder keeps what is saved: with CONVOMILL_DATA set all of it in that folder, the demo without it beside the shop's own programs. The
examples are read and stay as they are. The service runs as somebody starts it (server.main()), in a process of its own; only the network and the machine are left out."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)

import own_programs  # noqa: E402
import settings  # noqa: E402

# makes a part, takes a photo and draws a picture of it, writes a run down
ACT = r'''
import base64, json, os, sys
from pathlib import Path
REPO, HOW = Path(sys.argv[1]), sys.argv[2:]
for d in ("server", "tests/server/programs"):
    sys.path.insert(0, str(REPO / d))
import folders
folders.import_all()
import server
from lcnc_backend import make_backend
from test_photos import SMALL
from test_small_pictures import drawn
server.make_backend = lambda demo=False, ini_path=None: make_backend(demo=True, ini_path=ini_path)          # (no LinuxCNC here: what is asked is where things go)
folders.DEFAULT_PROGRAMS = sys.modules["lcnc_backend"].DEFAULT_PROGRAM_DIR = folders.PROGRAMS
app, b64 = None, lambda b: base64.b64encode(b).decode()
class App(server.WebConsole):
    def __init__(self, *a, **k):
        global app
        app = self
        super().__init__(*a, **k)
class Net:
    def __init__(self, *_): pass
    def server_close(self): pass
    def serve_forever(self, **_):
        said, ngc = [], "G20\nT1 M6 G43 H1\nS2000 M3\nG0 X1 Y1\nG0 Z0.1\nG1 Z-0.1 F100\nG1 X3 F60\nG0 Z0.1\nM30\n"
        make = lambda over=False: app.set_part({"title": app.part_dict()["title"], "script": "part = Box(1, 1, 1)", "setup": "top", "cam": {"material": "aluminum", "name": "TRIED"},
            "make": {"name": "TRIED", "kind": "ngc", "text": ngc, "units": "inch", "stock": {"min": [0, 0, -1], "max": [4, 3, 0]}, "overwrite": over}})
        said.append(make())
        small = app.small.asked("TRIED.ngc")
        said.append(app.catalog_action({"action": "small", "name": "TRIED.ngc", "v": small["v"], "data": b64(drawn())}))
        said.append(app.photos.action({"action": "add", "program": "TRIED.ngc", "holding": 1, "when": "turn", "data": b64(SMALL)}))
        if app.runs.path:
            app.runs._change(lambda rows: [*rows, {"id": 1, "program": "TRIED.ngc", "start": 1.0, "end": 2.0, "ended": "finished"}])
        if app.states.kept:
            app.states.kept.wait()
        print("SAID " + json.dumps({"folder": str(app.backend.program_dir), "title": app.backend._program_title, "said": said, "listed": len(app.catalog_list()["items"])}))
server.WebConsole, server.connections.Server = App, Net
server.main(HOW)
'''


def as_it_is(folder: Path) -> dict:
    return {str(p.relative_to(folder)): p.stat().st_mtime_ns for p in folder.rglob("*")}


class Start(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.home, self.data = self.tmp / "home", self.tmp / "data"
        self.home.mkdir()

    def start(self, *how: str, **env: str) -> dict:
        clean = {k: v for k, v in os.environ.items() if not k.startswith(("DP_WEB_", "CONVOMILL_", "XDG_"))}
        before = as_it_is(folders.PROGRAMS)
        r = subprocess.run([sys.executable, "-B", "-c", ACT, str(folders.REPO), *how], capture_output=True, text=True, timeout=120,
                           env={**clean, "HOME": str(self.home), "DP_WEB_LOGIN": str(self.tmp / "login.json"), "CONVOMILL_VOICE_CONFIG_DIR": str(self.tmp / "voice"), **env})
        said = next((q for q in r.stdout.splitlines() if q.startswith("SAID ")), None)
        self.assertIsNotNone(said, r.stdout + r.stderr)
        self.assertEqual(as_it_is(folders.PROGRAMS), before, "ConvoMill's own examples are only read")
        got = json.loads(said[5:])
        for q in got["said"]:
            self.assertTrue(q["ok"], q)
        return got

    def test_each_kind_of_file_goes_into_the_folder_that_is_named(self):
        got = self.start("--attach", CONVOMILL_DATA=str(self.data))
        there = self.data / "programs"
        self.assertEqual(got["folder"], str(there))
        for kind, name in {"program": "TRIED.ngc", "part": "TRIED.cad.json", "small picture": "TRIED.ngc.small.png", "photo": "TRIED.photos.json", "run log": ".runs.jsonl"}.items():
            with self.subTest(kind):
                self.assertTrue((there / name).is_file(), sorted(p.name for p in there.iterdir() if "TRIED" in p.name or p.name[0] == "."))
        self.assertTrue([p for p in (there / ".history").rglob("*") if p.is_file()], "history")

    def test_the_demo_too_and_it_has_the_examples(self):
        got = self.start("--demo", CONVOMILL_DATA=str(self.data))
        self.assertEqual(got["folder"], str(self.data / "programs"))
        self.assertTrue((self.data / "programs" / "TRIED.ngc").is_file())
        self.assertGreater(got["listed"], 40)

    def test_the_demo_without_it_keeps_away_from_the_examples_and_from_the_shop_s_programs(self):
        got = self.start("--demo")
        self.assertEqual(got["folder"], str(self.home / ".local/share/convomill/demo/programs"))
        self.assertFalse((self.home / ".local/share/convomill/programs").exists())


class Which(unittest.TestCase):
    def test_a_folder_that_the_machine_s_ini_names_stays(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(os.environ, {"CONVOMILL_DATA": d}):
            self.assertEqual(own_programs.outside(Path(d) / "mine"), Path(d) / "mine")
            self.assertEqual(own_programs.outside(Path(d) / "mine", demo=True), Path(d) / "mine")
            self.assertEqual(list(Path(d).iterdir()), [])
        with mock.patch.dict(os.environ), mock.patch.object(own_programs, "bring", side_effect=AssertionError):
            os.environ.pop("CONVOMILL_DATA", None)
            self.assertEqual(own_programs.outside(folders.PROGRAMS), folders.PROGRAMS)          # (a machine whose INI says so, and nobody named another)

    def test_the_settings_go_there_unless_somebody_gave_another_home(self):
        account = settings.account_home()
        with mock.patch.dict(os.environ, {"CONVOMILL_DATA": "/x/data", "HOME": str(account)}):
            self.assertEqual(settings.folder("web"), Path("/x/data/home/.config/convomill-web"))
            self.assertEqual(settings.folder("web", account).parent, account / ".config")                # the login's
            os.environ["HOME"] = "/x/other"
            self.assertEqual(settings.folder("web"), Path("/x/other/.config/convomill-web"))
        with mock.patch.dict(os.environ, {"HOME": str(account)}):
            os.environ.pop("CONVOMILL_DATA", None)
            self.assertEqual(settings.folder("web").parent, account / ".config")


if __name__ == "__main__":
    unittest.main()
