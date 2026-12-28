"""Home all on a mill whose INI says no HOME_SEQUENCE (lcnc_backend.py): LinuxCNC passes over those joints without a word, so they are homed one after the other, Z first."""
from __future__ import annotations

import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace as Box
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import lcnc_backend  # noqa: E402
from lcnc_backend import LinuxCNCBackend  # noqa: E402

SEQUENCE = "[JOINT_{}]\nHOME_SEARCH_VEL = 0\nHOME_SEQUENCE = {}\n"


class Mill:
    """Homes a joint in `takes` seconds; -1: those that have a sequence. fails: a joint that finds no switch"""

    def __init__(self, sequences=(), takes=0.15, fails=None):
        self.said, self.sequences, self.takes, self.fails = [], sequences, takes, fails
        self.homed, self.joint, self.task_state, self.task_mode, self.estop = [False] * 3, [{"homing": False} for _ in range(3)], 4, 1, False

    def poll(self):
        pass

    def home(self, j):
        self.said.append(j)
        for i in (self.sequences if j < 0 else [j]):
            assert not any(q["homing"] for q in self.joint), "two at once"
            self.joint[i]["homing"] = True
            threading.Timer(self.takes, self._done, (i,)).start()

    def _done(self, i):
        self.homed[i], self.joint[i]["homing"] = i != self.fails, False

    def teleop_enable(self, *_a):
        pass

    def wait_complete(self, *_a):
        return 1


class HomeAll(unittest.TestCase):
    def home(self, mill, ini):
        path = Path(tempfile.mkdtemp()) / "m.ini"
        path.write_text(ini)
        b = LinuxCNCBackend.__new__(LinuxCNCBackend)
        b._lock, b._stat_lock, b._homes, b.cmd, b.stat, b.ini_path, errors = threading.RLock(), threading.RLock(), None, mill, mill, path, []
        b._record_error = errors.append
        with mock.patch.object(lcnc_backend, "_lcnc", Box(MODE_MANUAL=1, STATE_ON=4)), mock.patch.object(LinuxCNCBackend, "_ensure_mode", lambda *_a: True):
            self.assertTrue(b.home_all())
            self.assertTrue(b.home_all())                # (pressed twice: once is enough)
            if b._homes:
                b._homes.join(10)
        return errors

    def test_without_a_sequence_each_is_homed_z_first(self):
        mill = Mill()
        self.assertEqual(self.home(mill, "[JOINT_0]\nHOME_SEARCH_VEL = 0\n[JOINT_1]\n[JOINT_2]\nHOME = 0\n"), [])
        self.assertEqual((mill.said, mill.homed), ([2, 0, 1], [True] * 3))

    def test_what_has_a_sequence_goes_first_and_together(self):
        mill = Mill(sequences=[2])
        self.assertEqual(self.home(mill, "[JOINT_0]\n[JOINT_1]\n" + SEQUENCE.format(2, 0)), [])
        self.assertEqual((mill.said, mill.homed), ([-1, 0, 1], [True] * 3))

    def test_all_with_a_sequence_is_as_ever(self):
        mill = Mill(sequences=[])
        self.home(mill, "".join(SEQUENCE.format(j, j) for j in range(3)))
        self.assertEqual(mill.said, [-1, -1])

    def test_one_that_does_not_come_home_is_said_and_the_others_stay(self):
        mill = Mill(fails=2)
        errors = self.home(mill, "[JOINT_0]\n")
        self.assertEqual(mill.said, [2])
        self.assertIn("Z was not homed. Home each axis in LinuxCNC's own window", errors[0])


if __name__ == "__main__":
    unittest.main()
