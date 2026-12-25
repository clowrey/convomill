"""ini_file.py: read a LinuxCNC INI the way LinuxCNC does.

Python's configparser gives up on files that LinuxCNC runs with (an indented line, a comment with a letter in an old encoding), and
whoever gives up here takes a millimetre machine for an inch one. This reads line by line and never fails on what it doesn't know."""
from __future__ import annotations

import re
from pathlib import Path


def ini_text(ini_path) -> str:
    try:
        return Path(ini_path).read_text(encoding="utf-8", errors="surrogateescape")
    except (OSError, TypeError):
        return ""


def ini_value(ini_path, section: str, key: str, fallback: str = "") -> str:
    """The first value of KEY under [SECTION], without the spaces round it; fallback when there is none."""
    here = False
    for line in ini_text(ini_path).splitlines():
        line = line.strip()
        if not line or line[0] in "#;":
            continue
        if line[0] == "[":
            here = line[1:].split("]")[0].strip() == section
        elif here:
            name, eq, value = line.partition("=")
            if eq and name.strip() == key:
                return value.strip()
    return fallback


def ini_path_value(ini_path, section: str, key: str) -> Path | None:
    """The same as a path: ~ is the home folder, and a relative one counts from the INI's folder."""
    raw = ini_value(ini_path, section, key)
    if not raw:
        return None
    p = Path(raw)
    if raw == "~" or raw.startswith("~/"):
        p = p.expanduser()
    return p if p.is_absolute() else (Path(ini_path).parent / p).resolve()


def ini_is_mm(ini_path) -> bool:
    return (ini_value(ini_path, "TRAJ", "LINEAR_UNITS").lower().split() or [""])[0] in ("mm", "metric", "millimeter", "millimeters")


def unfit(ini_path) -> str:
    """Why the console can't run this machine, or "". It takes joint 0 for X, 1 for Y and 2 for Z, before homing above all: with two
    motors on one axis a jog would pull at one side only, and the wrong axis would be homed."""
    kin = ini_value(ini_path, "KINS", "KINEMATICS")
    said = re.search(r"coordinates\s*=\s*([A-Za-z]+)", kin, re.I)
    axes = re.sub(r"[^A-Z]", "", (said[1] if said else ini_value(ini_path, "TRAJ", "COORDINATES")).upper())
    if kin and not kin.lower().startswith("trivkins"):
        return f"its kinematics are {kin.split()[0]}: this console is for mills whose motors each drive one axis (trivkins)"
    if axes and (not axes.startswith("XYZ") or len(set(axes)) < len(axes)):
        return f"its axes are {' '.join(axes)}: this console is for mills with one motor each for X, Y and Z, in this order"
    return ""


def homes_by_switch(ini_path) -> list[str]:
    """Which of X, Y and Z go to a switch when they are homed; the others take the place they stand at."""
    out = []
    for i, axis in enumerate("XYZ"):
        try:
            speed = float((ini_value(ini_path, f"JOINT_{i}", "HOME_SEARCH_VEL") or "0").split()[0])
        except ValueError:
            speed = 0.0
        if speed:
            out.append(axis)
    return out


def loops_back(shown: str, drivers: dict[str, str]) -> bool:
    """Whether HAL answers a tool change by itself, so that nothing waits for it: iocontrol's tool-changed hangs on the very signal its
    tool-change drives. shown: what `halcmd -s show pin iocontrol.0.tool-changed` says; drivers: signal -> the pin that drives it."""
    m = re.search(r"iocontrol\.0\.tool-changed\s+<==\s+(\S+)", shown)
    return bool(m) and drivers.get(m[1]) == "iocontrol.0.tool-change"


def missing_subs(ini_path, gcode: str) -> list[str]:
    """The console's own subroutines (dp_...) that a program calls and this LinuxCNC would not find, by its INI."""
    own = {n.lower() for n in re.findall(r"^\s*o<(\w+)>\s*sub\b", gcode, re.I | re.M)}
    want = sorted({n.lower() for n in re.findall(r"\bo<(dp_\w+)>\s*call\b", gcode, re.I)} - own)
    if not want or not ini_text(ini_path):
        return []
    folders = [ini_path_value(ini_path, "DISPLAY", "PROGRAM_PREFIX")]
    for raw in ini_value(ini_path, "RS274NGC", "SUBROUTINE_PATH").split(":"):
        if raw.strip():
            p = Path(raw.strip())
            p = p.expanduser() if raw.strip().startswith("~") else p
            folders.append(p if p.is_absolute() else Path(ini_path).parent / p)
    return [n for n in want if not any(f and (f / f"{n}.ngc").is_file() for f in folders)]
