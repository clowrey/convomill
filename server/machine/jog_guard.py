#!/usr/bin/env python3
"""jog_guard.py - a small program beside the service, for one thing only: an axis that is jogged with a held button stops when the service is no longer there to stop it.

LinuxCNC jogs on until somebody says stop. The page says ten times a second that the button is still held, and the service stops the axis when that doesn't come (server.py, _wd_check).
But a service that was ended or has crashed, with its terminal closed perhaps, stops nothing. This one is started by lcnc_backend.py and hears from it on its input: "h" while a jog is
held, "-" when it was let go. When the input ends, or nothing comes for LATE_S while a jog is held, it sends the stop itself. Tried: tests/linuxcnc/foreign_check.py, ends()."""
from __future__ import annotations

import os
import select
import signal
import sys

LATE_S = 0.6


def stop(linuxcnc, cmd, stat) -> None:
    stat.poll()
    joint = 0 if all(bool(stat.homed[i]) for i in range(3)) else 1
    for a in range(3):
        cmd.jog(linuxcnc.JOG_STOP, joint, a)


def main() -> int:
    for s in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(s, signal.SIG_IGN)            # (what ends the service is not to end this before it has done its work: it ends with its input)
    import linuxcnc
    cmd, stat, held = linuxcnc.command(), linuxcnc.stat(), False
    while True:
        if select.select([0], [], [], LATE_S if held else None)[0]:
            got = os.read(0, 4096)
            if got:
                held = got[-1:] == b"h"
                continue
        if held:
            stop(linuxcnc, cmd, stat)
            held = False
            if not select.select([0], [], [], 0)[0]:
                continue
        else:
            return 0


if __name__ == "__main__":
    sys.exit(main())
