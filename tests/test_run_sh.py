"""run.sh, the command of the README: it asks before it ends anything it did not start, keeps what the shop has set, and leaves nothing
running. LinuxCNC and what looks for processes are stand-ins here, so that nothing of this computer is touched."""
import os
import signal
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
REPO = folders.REPO
SLOW = 180      # seconds: a loaded computer
STAND_INS = {
    "pgrep": 'for n; do :; done; [[ " $FAKE_RUNNING " == *" $n "* ]]',
    "pkill": 'echo "$@" >>"$LOG/ended"',
    "halrun": ":", "ipcs": ":", "ipcrm": ":",
    "rm": 'a=(); for x; do [[ $x == /tmp/linuxcnc.lock ]] || a+=("$x"); done; exec /usr/bin/rm "${a[@]}"',
    # a LinuxCNC that leaves something behind when it is stopped
    "linuxcnc": 'cp "$2" "$LOG/ini"; setsid sleep 400 & echo $! >"$LOG/left"; touch "$LOG/up"; sleep 300',
}


class RunSh(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        shims = self.tmp / "bin"
        shims.mkdir()
        for name, body in STAND_INS.items():
            (shims / name).write_text(f"#!/bin/bash\n{body}\n")
            (shims / name).chmod(0o755)
        self.home = self.tmp / "home"
        self.home.mkdir()
        self.data = self.home / ".local" / "share" / "convomill"
        self.env = {"HOME": str(self.home), "PATH": f"{shims}:/usr/bin:/bin", "LOG": str(self.tmp), "LANG": "C.UTF-8", "FAKE_RUNNING": ""}

    def run_sh(self, *args, **env):
        return subprocess.run(["bash", str(folders.REPO / "run.sh"), *args], env={**self.env, **env}, stdin=subprocess.DEVNULL, capture_output=True,
                              text=True, timeout=SLOW)

    def test_words_it_does_not_know_are_refused_wherever_they_stand(self):
        for args in (["--frob"], ["--no-window", "--frob"], ["--demo", "--frob"]):
            r = self.run_sh(*args)
            self.assertEqual(r.returncode, 2, args)
            self.assertIn("Unknown argument: --frob", r.stderr)
        self.assertIn("bash run.sh --demo", self.run_sh("--help").stdout)

    def test_it_ends_nothing_of_others_without_being_told(self):
        r = self.run_sh("--no-window", FAKE_RUNNING="rtapi_app")
        self.assertEqual(r.returncode, 2)
        self.assertIn("Parts of LinuxCNC are running here: rtapi_app", r.stderr)
        self.assertIn("--clean", r.stderr)
        r = self.run_sh("--no-window", "--clean", FAKE_RUNNING="linuxcncsvr milltask")
        self.assertEqual(r.returncode, 2)
        self.assertIn("already running", r.stderr)
        self.assertFalse((self.tmp / "ended").exists())
        self.assertFalse((self.tmp / "up").exists())

    def test_settings_stay_and_nothing_goes_on_running(self):
        table = self.data / "tool.tbl"
        for turn in range(2):
            (self.tmp / "up").unlink(missing_ok=True)
            p = subprocess.Popen(["bash", str(folders.REPO / "run.sh"), "--no-window"], env=self.env, stdin=subprocess.DEVNULL,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
                                 preexec_fn=lambda: signal.signal(signal.SIGINT, signal.SIG_DFL))     # (tests started with & would not know Ctrl+C)
            t = time.monotonic()
            while not (self.tmp / "up").exists() and time.monotonic() - t < SLOW:
                time.sleep(0.1)
            ini = (self.tmp / "ini").read_text()
            self.assertIn(f"TOOL_TABLE = {self.data}/tool.tbl\n", ini)
            self.assertIn(f"PARAMETER_FILE = {self.data}/convomill-sim.var\n", ini)
            self.assertIn("convomill-toolchange.hal", ini)
            self.assertIn(f"PROGRAM_PREFIX = {self.data}/programs\n", ini)
            self.assertTrue((self.data / "programs" / "bracket.dp").is_file())
            self.assertNotIn("INTRO_GRAPHIC", ini)       # a picture that LinuxCNC can't show without a screen
            if turn == 0:
                self.assertEqual(table.read_text(), (folders.REPO / "linuxcnc/practice-machine/tool.tbl").read_text())
                table.write_text("T1 P1 D0.5 Z0 ;my own\n")
            else:
                self.assertEqual(table.read_text(), "T1 P1 D0.5 Z0 ;my own\n", "the tools of the first run are gone")
            left = int((self.tmp / "left").read_text())
            os.kill(left, 0)                     # it runs
            os.killpg(p.pid, signal.SIGINT)      # Ctrl+C
            p.wait(SLOW)
            for _ in range(50):                  # (an ended one may still be waiting to be taken off the list)
                try:
                    os.kill(left, 0)
                    time.sleep(0.1)
                except ProcessLookupError:
                    break
            else:
                self.fail("a part of LinuxCNC goes on running")


if __name__ == "__main__":
    unittest.main()
