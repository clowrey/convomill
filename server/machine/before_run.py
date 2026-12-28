"""What a start is held against on a mill that somebody has set up for himself: its tool table, its spindle, what its own LinuxCNC does at a tool change, and the zeros that the program
counts from. LinuxCNC says nothing about most of it, or only in the middle of the run.

A thing that can only go wrong is refused. Where it may be right, and only who stands there can know, it is said once, and the next press starts (Before.look)."""
from __future__ import annotations

import re
import time

from hal_pins import driven
from ini_file import ini_text, ini_value
from tool_lengths import _WCS, _telling

NEAR = 0.05                 # inch: a tool that goes down by less than this before it is changed does no harm
OVER = 1.05                 # so much faster than the spindle can may a program ask: each tooth takes a twentieth more
WIDTH = 0.04                # a reground cutter is still the same one; 12 mm is not 1/2 in
READ_S = 1.0                # nobody has read it who presses again sooner
_NAMES = ("G54", "G55", "G56", "G57", "G58", "G59", "G59.1", "G59.2", "G59.3")
_SPEED = re.compile(r"(?<![A-Z#<_])S(\d+\.?\d*)")
_SAID = re.compile(r"^\s*\(T(\d+):? (\d*\.?\d+)(?: (mm|in) wide,)? (.+?)\)\s*$")


def rpm_limit(ini_path) -> float:
    """The fastest LinuxCNC lets this spindle turn ([SPINDLE_0] MAX_FORWARD_VELOCITY); 0: it knows no limit. A program that asks for more turns slower, without a word"""
    try:
        v = float(ini_value(ini_path, "SPINDLE_0", "MAX_FORWARD_VELOCITY").split()[0])
    except (ValueError, IndexError):
        return 0.0
    return v if 20 <= v <= 200000 else 0.0


def fastest(gcode: str, line: int = 0) -> tuple[float, int]:
    """(the highest S from this line on, its line), or the one in force there when none comes after it; (0, 0): none"""
    best, last = (0.0, 0), (0.0, 0)
    for i, b, _raw in _telling(gcode):
        if b.startswith("O") and "CALL" in b:
            continue
        for m in _SPEED.finditer(b):
            if i < line:
                last = (float(m[1]), i)
            else:
                best = max(best, (float(m[1]), i), key=lambda q: q[0])
    return best if best[1] else last


def change_goes_to(ini_path) -> float | None:
    """The machine's Z where LinuxCNC takes the tool by itself before each change, when nobody has said a place for it: 0, with [EMCIO] TOOL_CHANGE_QUILL_UP. None: it stays where it is, or
    goes to a place that somebody has typed in (TOOL_CHANGE_POSITION) or kept (G30)"""
    try:
        return 0.0 if int(float(ini_value(ini_path, "EMCIO", "TOOL_CHANGE_QUILL_UP", "0").split()[0])) else None
    except (ValueError, IndexError):
        return None


def own_change(ini_path) -> str:
    """The line in the INI that puts something of this machine's own in the place of M6; "": LinuxCNC's own change"""
    here = False
    for line in ini_text(ini_path).splitlines():
        line = line.strip()
        if line.startswith("["):
            here = line[1:].split("]")[0].strip() == "RS274NGC"
        elif here and re.match(r"REMAP\s*=\s*M0*6(?!\d)", line, re.I):
            return line
    return ""


def offsets_in(gcode: str, line: int = 0) -> list[int]:
    """The work offsets (1: G54) that a program names from this line on, in its own order"""
    out: list[int] = []
    for i, b, _raw in _telling(gcode):
        for g in _WCS.finditer(b):
            n = int(g[1]) - 3 + (int(g[2]) if g[2] else 0)
            if i >= line and n not in out:
                out.append(n)
    return out


def said_widths(gcode: str, mm: bool) -> dict[int, tuple[float, str]]:
    """{T: (inches, what it is)}, as a program that was planned here says it itself: "(T8 0.5 1/2 END MILL)", or "(T8: 0.5 in wide, 1/2 END MILL)" where it was saved for another LinuxCNC"""
    out: dict[int, tuple[float, str]] = {}
    for ln in gcode.splitlines():
        if ln.lstrip()[:2] == "(T" and (m := _SAID.match(ln)) and int(m[1]) not in out:
            out[int(m[1])] = (float(m[2]) / (25.4 if (m[3] == "mm" if m[3] else mm) else 1.0), re.sub(r", STICKS OUT.*", "", m[4]))
    return out


def speed_is_told() -> bool:
    """Does anything tell this LinuxCNC when the spindle has come up to its speed? True also where nobody can say"""
    return driven("spindle.0.at-speed") is not False


class Before:
    """app: server.WebConsole, which asks look() before every start of a program on a LinuxCNC"""

    def __init__(self, app):
        self.app = app
        self._told: dict[tuple, float] = {}        # (the program's version, what was said) -> when
        self._spun = False                         # what is to be said about the spindle's own way up has been
        self._came: tuple = (None, [])             # (the program's version, the zeros in the machine when it came): one that is another now was set for it

    def _k(self) -> float:
        return 25.4 if getattr(self.app.backend, "ini_is_metric", False) else 1.0

    def see(self, st, version) -> None:
        """Asked with every state of the machine"""
        if self._came[0] != version and self.app._is_real(st):
            self._came = (version, [dict(q) for q in self.app._read_wcs_table(st)])

    def _as_it_came(self, n: int, now: dict, version) -> bool:
        return self._came[0] != version or all(abs(float(self._came[1][n - 1][a]) - float(now[a])) < 1e-6 for a in "xyz")

    # ---- what can only go wrong
    def refuses(self, st, info: dict, line: int = 0) -> str:
        gcode, stops = str(info.get("gcode") or ""), [s for s in self.app._program_stops(info) if s["line"] >= line]
        have = {int(e.tool) for e in self.app.backend.read_tool_table()}
        lost = list(dict.fromkeys(s["tool"] for s in stops if s["tool"] not in have))
        if lost:
            some = ", ".join(f"T{t}" for t in lost[:6]) + (" and more" if len(lost) > 6 else "")
            return (f"{some}: not in the tool table of this machine. LinuxCNC would stop there, in the middle of the run. Its T numbers are those of another machine: "
                    "make the program again with the tools here")
        top, (asks, at) = self.app._max_rpm(), fastest(gcode, line)
        if top and asks > top * OVER:
            return (f"Line {at} asks for {asks:g} rpm, and this spindle turns {top:g} at most. It would turn slower and feed on as fast, which breaks the cutter. "
                    "Make the program again: it is planned for this spindle then")
        return self.dives(st, stops)

    def dives(self, st, stops: list[dict]) -> str:
        """Does LinuxCNC take the tool down before a change, in the belief that machine Z 0 is the top?"""
        to = change_goes_to(getattr(self.app.backend, "ini_path", None))
        if to is None or not stops:
            return ""
        k, zeros, z = self._k(), self.app._read_wcs_table(st), {0: 0.0, **self.app._table_z()}
        every = self.app._program_stops(self.app.backend.program_info())
        high = float(st.pos_mach[2]) / k
        for s in stops:
            before = next((q for q in reversed(every) if q["line"] < s["line"]), None)
            if before is not None and s.get("at"):
                row = before["wcs"] or int(st.g5x_index or 1)
                high = max(high, s["at"][2] + (float(zeros[row - 1]["z"]) + z.get(before["h"], 0.0)) / k)
        if high - to / k <= NEAR:
            return ""
        return ("Before each tool change this LinuxCNC takes Z to machine 0 (TOOL_CHANGE_QUILL_UP in its INI), and on this machine that is further down: it would drive the tool into the table. "
                "What to write there instead: docs/beside-your-linuxcnc.md, Room for the tool change")

    # ---- what only who stands there can know
    def asks(self, st, info: dict, line: int = 0, asked_there: bool = False) -> list[str]:
        """asked_there: the page has shown already which tools are other ones here"""
        app, k, out = self.app, self._k(), []
        gcode, every = str(info.get("gcode") or ""), app._program_stops(info)
        stops = [s for s in every if s["line"] >= line]
        mm = str(st.program_units or "").lower().startswith("mm")
        rows = {int(e.tool): e for e in app.backend.read_tool_table()}
        if stops and own_change(getattr(app.backend, "ini_path", None)):
            out.append("This LinuxCNC has a tool change of its own (REMAP=M6 in its INI). If it measures the tool and sets G43.1, don't start: the program takes the length of the tool table right after it, "
                       "and the tool can go far too deep")
        if not asked_there:
            prog_mm = "mm" in str(info.get("units") or "") or bool(re.search(r"^\s*(?:N\d+\s*)?(?:G\d+(?:\.\d)?\s+)*G21\b", gcode, re.M))
            said, used = said_widths(gcode, prog_mm), {s["tool"] for s in stops}
            other = [t for t in sorted(used) if t in said and t in rows and float(rows[t].diameter) > 0 and abs(float(rows[t].diameter) / k - said[t][0]) > WIDTH * said[t][0]]
            if other:
                t = other[0]
                out.append(f"T{t} is another tool here: the program was made for {said[t][1]}, and in this tool table it is {str(rows[t].comment or '').strip() or 'a tool of another width'}"
                           + (f". So are T{', T'.join(str(q) for q in other[1:])}" if other[1:] else "") + ". Make the program again with the tools here, unless you know better")
        known = set(app._lengths_state(st, info)["known"])
        bare = list(dict.fromkeys(s["tool"] for s in stops if s["h"] and s["tool"] not in known and s["h"] in rows and abs(float(rows[s["h"]].z_offset)) < 1e-9))
        if len(bare) > 1 and not app.backend.tool_change_here:
            out.append(f"T{' and T'.join(str(t) for t in bare[:4])} have length 0 in the tool table: nobody has measured them. At T{bare[1]} press Measure here, and not Continue in LinuxCNC's own window: "
                       "it would cut at a wrong height")
        elif bare and len({s["tool"] for s in stops}) > 1 and not app.backend.tool_change_here:
            out.append(f"T{bare[0]} has length 0 in the tool table. If nobody has measured it, it goes too deep by all of its length: measure it first. Go on only if it is the tool that the others are measured from")
        askew = float(getattr(getattr(app.backend, "stat", None), "rotation_xy", 0.0) or 0.0)
        if abs(askew) > 1e-4:
            out.append(f"The zero is turned by {askew:g} degrees (G10 L2 R): the whole part would lie askew. If you did not mean that, type G10 L2 P0 R0 under Machine first")
        turns, zeros = app.turns, app._read_wcs_table(st)
        found = turns.found(info)
        at = lambda n: " ".join(f"{a}{float(zeros[n - 1][a.lower()]) / k * (25.4 if mm else 1):.{2 if mm else 3}f}" for a in "XYZ")  # noqa: E731
        if len(found) < 2:
            more = [n for n in offsets_in(gcode, line) if n != int(st.g5x_index or 1)]
            first = next((s["wcs"] for s in every if s["wcs"]), 0)
            more = [n for n in more if n != first and self._as_it_came(n, zeros[n - 1], info.get("version"))]
            if more:
                out.append(f"It also counts from {' and '.join(f'{_NAMES[n - 1]} ({at(n)} on the machine)' for n in more[:3])}. Is that set for this part, and not left from another one?")
        else:
            lose = [n for n in turns.writes(line) if any(abs(float(zeros[n - 1][a])) > 1e-6 for a in "xyz") and not turns.ours(n, zeros[n - 1], k)]
            if lose:
                out.append(f"This program needs {' and '.join(_NAMES[n - 1] for n in lose[:4])} for the turned part, and writes over what stands there: {', '.join(f'{_NAMES[n - 1]} {at(n)}' for n in lose[:4])}. "
                           "If another job needs that, write it down first")
        return out

    def slow_spindle(self, gcode: str) -> list[str]:
        """Once, at the first start since the console runs: it is about the mill, and not about this program"""
        if self._spun or not fastest(gcode)[0] or speed_is_told():
            return []
        return ["Nothing tells LinuxCNC when the spindle has come up to its speed, so it does not wait for that. Does yours take longer than a second? Then connect spindle.0.at-speed first "
                "(docs/beside-your-linuxcnc.md), or the first cut meets a cutter that is still too slow"]

    # ---- both, before a start
    def look(self, st, want: dict) -> dict | None:
        """None: go on. Else the answer: why it is not started, or what has to be read first"""
        app = self.app
        if not app._is_real(st):
            return None
        info, line = app.backend.program_info(), int(want.get("from") or 0)
        why = self.refuses(st, info, line)
        if why:
            return {"ok": False, "message": why}
        if not app.hardware.there():
            return None
        now, version = time.monotonic(), info.get("version")
        self._told = {q: t for q, t in self._told.items() if q[0] == version}
        new = [t for t in self.asks(st, info, line, want.get("tools") is True) + self.slow_spindle(str(info.get("gcode") or "")) if now - self._told.get((version, t), now) < READ_S]
        if not new:
            self._spun = True
            return None
        for t in new:
            self._told.setdefault((version, t), now)
        return {"ok": False, "ask": True, "message": f"{'. '.join(new).replace('?. ', '? ')}{'' if new[-1].endswith('?') else '.'} Press again to start"}
