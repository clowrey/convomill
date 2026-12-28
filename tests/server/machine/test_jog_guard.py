"""The small program that stops a held jog when the service is gone (jog_guard.py), with a pretended LinuxCNC that writes down what it is told."""
from __future__ import annotations

import os
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

GUARD = Path(__file__).resolve().parents[3] / "server/machine/jog_guard.py"
PRETEND = """
import os
JOG_STOP = 0
class stat:
    homed = (1, 1, 1)
    def poll(self): pass
class command:
    def jog(self, *a):
        with open(os.environ["TOLD"], "a") as f: print(*a, file=f)
"""


class JogGuard(unittest.TestCase):
    def setUp(self):
        d = Path(tempfile.mkdtemp())
        (d / "linuxcnc.py").write_text(PRETEND)
        self.told = d / "told"
        self.p = subprocess.Popen([sys.executable, "-B", str(GUARD)], stdin=subprocess.PIPE, start_new_session=True, env={**os.environ, "PYTHONPATH": str(d), "TOLD": str(self.told)})
        self.addCleanup(self.p.kill)
        time.sleep(0.6)                             # (it has to be there first, as in the service)

    def say(self, what: bytes):
        os.write(self.p.stdin.fileno(), what)

    def stops(self) -> int:
        return len(self.told.read_text().splitlines()) if self.told.exists() else 0

    def until(self, n: int, seconds: float = 8.0) -> bool:
        end = time.monotonic() + seconds
        while time.monotonic() < end and self.stops() != n:
            time.sleep(0.02)
        return self.stops() == n

    def test_the_service_is_gone_while_a_button_is_held(self):
        self.say(b"h")
        self.p.send_signal(signal.SIGTERM)          # (what ends the service may reach it, too)
        self.p.stdin.close()
        self.assertTrue(self.until(3))
        self.assertEqual(self.told.read_text().split("\n")[:3], ["0 0 0", "0 0 1", "0 0 2"])
        self.assertEqual(self.p.wait(8), 0)

    def test_the_service_hangs_while_a_button_is_held(self):
        for _ in range(12):
            self.say(b"h")
            time.sleep(0.1)
        self.assertEqual(self.stops(), 0)
        self.assertTrue(self.until(3))
        self.say(b"h-")                             # it is there again
        self.p.stdin.close()
        self.assertEqual(self.p.wait(8), 0)
        self.assertEqual(self.stops(), 3)

    def test_nothing_is_held(self):
        self.say(b"h-")
        self.p.stdin.close()
        self.assertEqual(self.p.wait(8), 0)
        self.assertEqual(self.stops(), 0)


if __name__ == "__main__":
    unittest.main()
