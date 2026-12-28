"""hal_pins.py - does anything in HAL drive this pin? LinuxCNC's hal module answers that only to a program that has made a HAL component of its own ("Cannot call before creating component"), and
beside somebody else's LinuxCNC this service often has none. halcmd answers anybody."""
from __future__ import annotations

import re
import subprocess


def _show(what: str, name: str) -> str:
    return subprocess.run(["halcmd", "-s", "show", what, name], capture_output=True, text=True, timeout=5, check=True).stdout


def driven(pin: str, show=_show) -> bool | None:
    """True: another pin writes it. False: it hangs on nothing, or on a signal that no pin writes (what "sets" put there stays as it is). None: that can't be found out"""
    try:
        row = next((q for q in show("pin", pin).splitlines() if re.search(rf"(?<!\S){re.escape(pin)}(?!\S)", q)), "")
        if not row:
            return None
        on = re.search(r"<==\s+(\S+)", row)
        return bool(on) and bool(re.search(r"\s<==\s+\S", show("sig", on[1])))          # (its own pins stand there with ==>, the one that writes it with <==)
    except (OSError, subprocess.SubprocessError):
        return None
