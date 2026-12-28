"""The version (the file VERSION) in what the service says and hands out: its first lines, the page, and the mark that a program is known by."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import app_version  # noqa: E402
import page_files  # noqa: E402
from console_core import program_mark  # noqa: E402

V = (folders.REPO / "VERSION").read_text(encoding="utf-8").strip()


class Version(unittest.TestCase):
    def test_the_page_has_it_in_its_head(self):
        self.assertEqual(app_version.VERSION, V)
        at = folders.PAGES["/"]
        html = page_files.PageFiles().page(at, folders.served(at)).bytes(False)[0].decode("utf-8")
        self.assertIn(f'<meta name="convomill-version" content="{V}">', html)

    def test_the_version_makes_no_other_program_of_it(self):
        text = "(PART)\nG20\nG1 X1 F5\nM30\n"
        self.assertEqual(program_mark(app_version.stamped(text), False), program_mark(text, False))
        self.assertNotEqual(program_mark(text.replace("X1", "X2"), False), program_mark(text, False))
        self.assertNotEqual(program_mark("(CONVOMILL IS WHAT I WROTE)\n" + text, False), program_mark(text, False))

    def test_it_says_so_when_it_starts(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {**os.environ, "HOME": tmp, "CONVOMILL_DATA": tmp, "DP_WEB_LOGIN": f"{tmp}/login.json"}
            p = subprocess.Popen([sys.executable, "-u", str(folders.REPO / "server/server.py"), "--demo", "--port", "0"], env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
            try:
                said = next(line for line in p.stdout if "http://" in line)
            finally:
                p.terminate()
                p.wait(10)
                p.stdout.close()
        self.assertIn(f"ConvoMill {V}: http://127.0.0.1:", said)


if __name__ == "__main__":
    unittest.main()
