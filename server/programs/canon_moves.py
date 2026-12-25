"""canon_moves.py - the moves LinuxCNC's own interpreter makes of a G-code file (linuxcnc/get-linuxcnc/rs274.sh), as the page's segments.

The page reads programs itself (gcode_preview.py), cycles and all. That is quick, but it is not the machine: a cycle
that misreads its tool's size on the mill looks right there. So whether a program is right is measured on these."""
from __future__ import annotations

import math
import os
import re
import subprocess
from pathlib import Path

import folders

CALL = re.compile(r"^\s*\d+\s+N\S*\s+(\w+)\((.*)\)\s*$")
CHORD = 1.5e-4                 # inches a straight piece of an arc may be off it


def available() -> bool:
    return (Path(os.environ.get("RS274_PREFIX") or Path.home() / "opt/linuxcnc-2.9.4") / "usr/bin/rs274").exists()


def moves(gcode: Path, tool_table: Path, ngc: Path = folders.SUBROUTINES) -> list[dict]:
    """[{type: feed|rapid, start, end, tool, line: of the interpreter's output, feed: inches a minute, rpm, said: the comments before it}] in inches; ValueError when it stops."""
    r = subprocess.run(["bash", str(folders.REPO / "linuxcnc/get-linuxcnc/rs274.sh"), str(gcode), "--subpath", str(ngc), "--tools", str(tool_table)], capture_output=True, text=True, check=False)
    if r.returncode or "PROGRAM_END" not in r.stdout:
        raise ValueError("LinuxCNC's interpreter stops: " + (r.stderr or r.stdout)[-400:])
    k, tool, chosen, pos, out, feed, rpm, said = 1.0, 0, 0, [0.0, 0.0, 0.0], [], 0.0, 0.0, []
    for n, line in enumerate(r.stdout.splitlines()):
        m = CALL.match(line)
        if not m:
            continue
        call, args = m[1], m[2]
        if call == "USE_LENGTH_UNITS":
            k = 1 / 25.4 if "MM" in args else 1.0
        elif call == "SET_FEED_RATE":
            feed = float(args) * k
        elif call == "SET_SPINDLE_SPEED":
            rpm = float(args.split(",")[-1])
        elif call == "COMMENT":
            said = [*said, args.strip('"')] if not out or out[-1]["said"] is not said else [args.strip('"')]
        elif call == "SELECT_TOOL":
            chosen = int(float(args))
        elif call == "CHANGE_TOOL":                  # (its own number is the tool's place in the table)
            tool = chosen
        elif call in ("STRAIGHT_TRAVERSE", "STRAIGHT_FEED"):
            to = [float(v) * k for v in args.split(",")[:3]]
            if to != pos:
                out.append({"type": "rapid" if call == "STRAIGHT_TRAVERSE" else "feed", "start": pos, "end": to, "tool": tool, "line": n, "feed": feed, "rpm": rpm, "said": said})
            pos = to
        elif call == "ARC_FEED":                     # in the XY plane: end, centre, turns (below 0: clockwise), end height
            v = [float(q) for q in args.split(",")]
            ex, ey, cx, cy, ez, turns = v[0] * k, v[1] * k, v[2] * k, v[3] * k, v[5] * k, int(v[4])
            r0, a0 = math.hypot(pos[0] - cx, pos[1] - cy), math.atan2(pos[1] - cy, pos[0] - cx)
            sweep = (math.atan2(ey - cy, ex - cx) - a0) % (2 * math.pi)
            if turns > 0:
                sweep = (sweep if sweep > 1e-9 else 2 * math.pi) + 2 * math.pi * (turns - 1)
            else:
                sweep = (sweep if sweep > 1e-9 else 2 * math.pi) - 2 * math.pi + (0 if sweep > 1e-9 else -2 * math.pi) + 2 * math.pi * (turns + 1)
            count = max(2, math.ceil(abs(sweep) / (2 * math.acos(max(-1.0, 1 - CHORD / max(r0, 2 * CHORD))))))
            at = pos
            for i in range(1, count + 1):
                t = i / count
                to = [ex, ey, ez] if i == count else [cx + r0 * math.cos(a0 + sweep * t), cy + r0 * math.sin(a0 + sweep * t), pos[2] + (ez - pos[2]) * t]
                out.append({"type": "feed", "start": at, "end": to, "tool": tool, "line": n, "feed": feed, "rpm": rpm, "said": said})
                at = to
            pos = [ex, ey, ez]
    return out
