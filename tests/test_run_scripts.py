"""The first commands somebody types: run-web.sh --demo has to work on a computer with nothing but Python, say in words what is
wrong, and leave nothing running. Each runs with an empty home folder and only the system's programs."""
import os
import re
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
LCNC_ENV = folders.REPO / "linuxcnc/get-linuxcnc/lcnc-env.sh"
SLOW = 180      # seconds: a loaded computer


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class RunWeb(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.home = self.tmp / "home"
        self.bin = self.tmp / "bin"
        self.home.mkdir()
        self.bin.mkdir()
        # this Python under the name the scripts call; without its packages (-S) there is no GTK, as on a fresh computer
        (self.bin / "python3").write_text(f'#!/bin/sh\nexec "{sys.executable}" -S "$@"\n')
        (self.bin / "python3").chmod(0o755)
        self.env = {"HOME": str(self.home), "PATH": f"{self.bin}:/usr/bin:/bin", "LANG": "C.UTF-8", "PYTHONDONTWRITEBYTECODE": "1"}

    def start(self, *args, **env):
        p = subprocess.Popen(["bash", str(folders.REPO / "server/run-web.sh"), *args], env={**self.env, **env}, stdin=subprocess.DEVNULL,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)

        def end():
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            p.stdout.close()
            p.wait()
        self.addCleanup(end)
        return p

    def page(self, port):
        t = time.monotonic()
        while time.monotonic() - t < SLOW:
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=5) as r:
                    return r.read().decode()
            except OSError:
                time.sleep(0.2)
        self.fail("the page did not come")

    def test_the_demo_needs_only_python_and_ends_whole(self):
        port = free_port()
        p = self.start("--demo", "--no-window", DP_WEB_PORT=str(port))
        self.assertIn("<title>ConvoMill</title>", self.page(port))
        # a second one on the same port is told so, and the first goes on
        r = subprocess.run(["bash", str(folders.REPO / "server/run-web.sh"), "--demo", "--no-window", "--port", str(port)], env=self.env,
                           capture_output=True, text=True, timeout=SLOW)
        self.assertEqual(r.returncode, 1)
        self.assertIn("already in use", r.stderr)
        self.page(port)
        p.terminate()
        p.wait(SLOW)
        t = time.monotonic()
        while time.monotonic() - t < 20:
            with socket.socket() as s:
                s.settimeout(2)
                if s.connect_ex(("127.0.0.1", port)):
                    break
            time.sleep(0.2)
        else:
            self.fail("the service still answers")
        self.assertIn(f"http://127.0.0.1:{port}/", p.stdout.read())

    def test_without_a_window_it_says_so_and_serves_on(self):
        port = free_port()
        p = self.start("--demo", "--port", str(port))
        said = ""
        for line in p.stdout:
            said += line
            if "Ctrl+C" in line:
                break
        self.assertIn("sudo apt install python3-gi", said)
        self.assertNotIn("Traceback", said)
        self.assertIn("<title>ConvoMill</title>", self.page(port))

    def test_wrong_words_are_refused(self):
        for args, why in ((["--demo", "--frob"], "Unknown argument"), ([], "--demo or --attach"), (["--demo", "--port", "http"], "a number")):
            r = subprocess.run(["bash", str(folders.REPO / "server/run-web.sh"), *args], env=self.env, capture_output=True, text=True, timeout=SLOW)
            self.assertEqual(r.returncode, 2, args)
            self.assertIn(why, r.stderr)

    def test_an_old_python_is_named(self):
        (self.bin / "python3").write_text('#!/bin/sh\n[ "$1" = -V ] && echo Python 3.8.1\nexit 1\n')
        r = subprocess.run(["bash", str(folders.REPO / "server/run-web.sh"), "--demo"], env=self.env, capture_output=True, text=True, timeout=SLOW)
        self.assertEqual(r.returncode, 2)
        self.assertIn("needs Python 3.10 or newer, this is Python 3.8.1", r.stderr)

    def test_no_linuxcnc_is_said_with_the_way_to_get_it(self):
        # only bwrap can be found: these tests may themselves run where LinuxCNC is at its packaged place
        r = subprocess.run(["/bin/bash", str(folders.REPO / "linuxcnc/get-linuxcnc/lcnc-env.sh"), "true"], env={**self.env, "PATH": str(self.shims("bwrap"))}, capture_output=True,
                           text=True, timeout=SLOW)
        self.assertEqual(r.returncode, 2)
        self.assertIn("linuxcnc/get-linuxcnc/setup-rs274.sh", r.stderr)

    def test_an_installed_linuxcnc_is_used(self):
        r = subprocess.run(["bash", str(folders.REPO / "linuxcnc/get-linuxcnc/lcnc-env.sh"), "echo", "here"], env={**self.env, "PATH": f"{self.shims('linuxcnc')}:/usr/bin:/bin"},
                           capture_output=True, text=True, timeout=SLOW)
        self.assertEqual((r.returncode, r.stdout), (0, "here\n"))

    def test_the_unpacked_linuxcnc_is_enough_without_the_package_for_building_components(self):
        # bwrap is a stand-in that shows what it was asked to do
        prefix = self.home / "opt" / "linuxcnc-2.9.4"
        for d in ("usr/bin", "usr/lib/linuxcnc/modules", "usr/share/linuxcnc", "etc/linuxcnc"):
            (prefix / d).mkdir(parents=True)
        (prefix / "usr/bin/rtapi_app").write_text("#!/bin/sh\n")
        (prefix / "usr/bin/rtapi_app").chmod(0o755)
        shims = self.shims("bwrap", '[[ $1 == --help ]] && echo --ro-overlay; for a; do echo "$a"; done')
        r = subprocess.run(["bash", str(folders.REPO / "linuxcnc/get-linuxcnc/lcnc-env.sh"), "true"], env={**self.env, "PATH": f"{shims}:/usr/bin:/bin"}, capture_output=True,
                           text=True, timeout=SLOW)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn("2.9.4-dev/usr/include", re.sub(r"\n", " ", r.stdout))
        self.assertIn("/etc/linuxcnc", r.stdout)

    def shims(self, name, body=":"):
        d = self.tmp / f"shim-{name}"
        d.mkdir(exist_ok=True)
        (d / name).write_text(f"#!/bin/bash\n{body}\n")
        (d / name).chmod(0o755)
        return d


if __name__ == "__main__":
    unittest.main()
