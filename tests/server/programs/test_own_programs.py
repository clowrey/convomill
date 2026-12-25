"""Somebody's own programs outside of ConvoMill's folder (own_programs.py), and where the settings are (settings.py): copied, never moved, never written over (python3 -m unittest)."""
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


class Own(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.came, self.to = self.tmp / "came", self.tmp / "mine" / "programs"
        self.came.mkdir()
        self.put("heat_sink.ngc", "G1 X1")
        self.put("heat_sink.cad.json", '{"example": true}')
        self.put("bolt_circle.dp", "to test with")
        self.put("bolt_circle.expected.json", "{}")
        self.put("STRAP_2.dp", "my own")
        self.put("STRAP_2.cad.json", "{}")
        self.put(".runs.jsonl", '{"id": 1}\n')
        self.put(".runs.jsonl.lock", "")
        (self.came / ".history" / "x").mkdir(parents=True)
        (self.came / ".history" / "x" / "1.json").write_text("{}")

    def put(self, name, text, folder=None):
        ((folder or self.came) / name).write_text(text)

    def bring(self, **more):
        return own_programs.bring(self.to, self.came, **more)

    def names(self):
        return sorted(p.relative_to(self.to).as_posix() for p in self.to.rglob("*") if p.is_file())

    def test_examples_and_what_is_one_s_own_are_copied_and_the_rest_is_not(self):
        before = sorted(p.name for p in self.came.rglob("*"))
        self.assertEqual(self.bring(), {"examples": 2, "new": 0, "own": 4})
        self.assertEqual(self.names(), [".came.json", ".history/x/1.json", ".runs.jsonl", "STRAP_2.cad.json", "STRAP_2.dp", "heat_sink.cad.json", "heat_sink.ngc"])
        self.assertEqual(sorted(p.name for p in self.came.rglob("*")), before)          # nothing is gone there
        self.assertEqual(self.bring(), {"examples": 0, "new": 0, "own": 0})

    def test_an_update_brings_new_examples_and_leaves_changed_and_deleted_ones(self):
        self.put("bracket.dp", "one")
        self.put("drill_row.dp", "one")
        self.bring()
        (self.to / "bracket.dp").write_text("changed by me")
        (self.to / "drill_row.dp").unlink()
        for n in ("bracket.dp", "drill_row.dp", "heat_sink.ngc"):
            self.put(n, "two")
        self.assertEqual(self.bring()["new"], 1)
        self.assertEqual([(self.to / n).read_text() if (self.to / n).exists() else None for n in ("bracket.dp", "drill_row.dp", "heat_sink.ngc")], ["changed by me", None, "two"])

    def test_what_is_there_stays_and_another_folder_is_taken_over_once(self):
        old = self.tmp / "old"
        old.mkdir()
        self.put("STRAP_2.dp", "older", old)
        self.put("BOX.ngc", "from there", old)
        self.assertEqual(self.bring(before=(old,))["own"], 5)
        self.assertEqual((self.to / "STRAP_2.dp").read_text(), "my own")
        (self.to / "BOX.ngc").unlink()                 # deleted later: it does not come back
        self.assertEqual(self.bring(before=(old,))["own"], 0)
        self.assertFalse((self.to / "BOX.ngc").exists())
        self.assertTrue((old / "BOX.ngc").exists())

    def test_what_was_made_in_the_old_place_since_then_comes_with_again_only(self):
        old = self.tmp / "old"
        (old / ".history" / "y").mkdir(parents=True)
        for n in ("BOX.ngc", "LID.ngc", "CAP.ngc", "PIN.ngc", ".runs.jsonl"):
            self.put(n, "one", old)
        self.came.joinpath(".runs.jsonl").unlink()
        self.bring(before=(old,))
        (self.to / "LID.ngc").write_text("changed here")
        (self.to / "CAP.ngc").unlink()
        for n in ("BOX.ngc", "LID.ngc", "CAP.ngc", "NEW.ngc", ".runs.jsonl", ".history/y/2.json"):
            self.put(n, "two", old)
        self.assertEqual(self.bring(before=(old,))["own"], 0)
        self.assertEqual(self.bring(before=(old,), again=True)["own"], 4)
        said = [(self.to / n).read_text() if (self.to / n).exists() else None for n in ("BOX.ngc", "LID.ngc", "CAP.ngc", "PIN.ngc", "NEW.ngc", ".runs.jsonl", ".history/y/2.json")]
        self.assertEqual(said, ["two", "changed here", None, "one", "two", "two", "two"])
        self.assertEqual(self.bring(before=(old,), again=True)["own"], 0)

    def test_an_example_that_somebody_changed_in_its_old_place_is_theirs(self):
        git = lambda *a: subprocess.run(["git", "-c", "user.name=x", "-c", "user.email=nobody", *a], cwd=self.came, check=True, capture_output=True)
        git("init", "-q")
        git("add", "heat_sink.ngc", "heat_sink.cad.json", "bolt_circle.dp")
        git("commit", "-qm", "x")
        self.put("bolt_circle.dp", "with my change")
        self.put("heat_sink.ngc", "with my change")
        self.bring()
        self.assertEqual([(self.to / n).read_text() for n in ("bolt_circle.dp", "heat_sink.ngc")], ["with my change"] * 2)

    def test_the_command_says_the_folder(self):
        r = subprocess.run([sys.executable, "-B", str(Path(own_programs.__file__))], env={**os.environ, "CONVOMILL_DATA": str(self.tmp / "data")}, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.stdout.strip(), str(self.tmp / "data" / "programs"), r.stderr)
        names = {p.name for p in (self.tmp / "data" / "programs").iterdir()}
        self.assertLessEqual({"bearing_seal_housing.dp", "bearing_seal_housing.cad.json", "bracket.dp"}, names)
        self.assertNotIn("bolt_circle.dp", names)


class Settings(unittest.TestCase):
    def test_the_old_folder_goes_on_until_the_new_one_has_taken_over(self):
        with tempfile.TemporaryDirectory() as tmp:
            home, (new, old) = Path(tmp), settings.NAMES["web"]
            conf = home / ".config"
            self.assertEqual(settings.folder("web", home), conf / new)
            (conf / old).mkdir(parents=True)
            self.assertEqual(settings.folder("web", home), conf / old)
            (conf / new).mkdir(exist_ok=True)
            (conf / new / "shop.json").write_text("{}")
            self.assertEqual(settings.folder("web", home), conf / old)
            (conf / new / settings.TAKEN).write_text("")
            self.assertEqual(settings.folder("web", home), conf / new)

    def test_the_environment_has_both_names(self):
        with mock.patch.dict(os.environ, {"CONVOMILL_VOICE_CONFIG_DIR": "/x/new"}):
            self.assertEqual(settings.voice(), Path("/x/new"))


if __name__ == "__main__":
    unittest.main()
