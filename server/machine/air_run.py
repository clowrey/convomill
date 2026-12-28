"""Run it in the air: the whole program, all its moves, so much higher that nothing can be touched, and then the heights as they were.

How it is made higher, and why so (all of it tried on LinuxCNC 2.9.4, tests/linuxcnc/run-air-check.sh):

  G52 Z<height>, which LinuxCNC keeps in the place of G92: one shift on top of every work offset and every tool's length. It is
  set before the program starts and taken away (G92.1) when the run has ended. The program itself is not touched, so there is nothing that
  could be translated or changed wrongly: G-code and conversational programs, their subroutines and variables all count from
  program coordinates and come out higher together. A second vise with a work offset of its own is higher by the same.
  And it can be seen: nothing else here uses that shift, so whatever stands there when nothing runs is what was left behind.

What was not taken:
  the work offset itself (G10 L2)     a raised zero looks like any other zero: after a crash only a note could tell. Every vise has its
                                      own, and conversational programs write offsets themselves (E8): in the middle of the run
                                      they would drop back to the real height
  the tools' lengths                  every G43 takes the next one from the table: the whole table would have to be wrong for a while
  another program text                a subroutine gets its heights as parameters, relative and absolute ones, also worked out
                                      from variables: there is no safe way to raise them all
  LinuxCNC's external offsets         need lines in the INI and in HAL that a machine has not got

What the shift does not raise is refused, with the line (survey()): the program's own G52 or G92, places kept in the machine (G28, G30), G53 to
a Z that is not above everything, probing, setting a zero or a length where the tool stands (G10 L20, L10), subroutines nobody here knows.

That the shift never stays:
  LinuxCNC does not take it away at M30, at a stop, at the E-stop or when it is started again: it keeps it in its variable file. So
  - it is written down (AIR_FILE) before it is set. The note goes away only after LinuxCNC's own numbers have shown it is gone.
  - tick() puts it back whenever nothing runs and the machine can take a command: after the end, a stop, an error, an E-stop once
    the power is on again, and when the service or LinuxCNC was started again. Until then every page shows it.
  - no program starts for real before that: start() reads the shift in LinuxCNC (st.g92_offset), whoever has set it. While it is there no
    zero and no length can be set either (hinders()).
  - a tool that is measured in the middle of such a run is measured without it (broken_off()), and the run goes on in the air: nothing
    was cut before that tool, so for real it can only begin at the top.

The way there: the tool goes up by the same height first (G53 G0 Z), because a program may begin with a move across. The spindle runs as the
program says, the coolant is switched off as soon as it comes on. An air run has a log of its own that nobody sees: it is no cut, wears no
tool and says nothing about feeds.
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
import threading
import time
from bisect import bisect_right
from pathlib import Path

import settings
from ai_bridge import read_axis_limits
from run_log import RunLog
from tool_lengths import _LENGTH, _TOOL, _WCS, _telling

AIR_FILE = settings.folder("web") / "air_run.json"     # {the machine's INI: {h, at}}: the shift that is in force there

ABOVE = 0.5             # the deepest cut stays so far above everything that is known, inches
LEAST = 0.1             # and never nearer than this
SPARE = 0.02            # to the end of the travel
NOT_SEEN_S = 4.0        # a start that LinuxCNC has not shown by then did not happen

_SUB = re.compile(r"^(?:N\d+)?O(<[^>]+>|\d+)(SUB|CALL)?")
_NUMBER = r"([-+]?(?:\d+\.?\d*|\.\d+))"
_Z = re.compile("Z" + _NUMBER)


def _g(*codes: str):
    return re.compile(r"(?<![A-Z#<_])G0*(?:" + "|".join(codes) + r")(?!\d)")


_G10, _G53, _SHIFTS, _KEPT, _PROBES = _g("10"), _g("53"), _g("52", "92"), _g("28", "30"), _g("38")
_SETS = re.compile(r"#5[123]\d\d=|#<_ABS_")
_WORKED_OUT = re.compile(r"(?<![A-Z#<_])G[\[#]")          # G[90 + 2]


def marks_of(gcode: str) -> tuple[list[tuple], set[int]]:
    """([(line, work offset, length offset)]: from this line on these are in force, {lines with a G53 move}). 0 and None: those in use before the program"""
    marks, places = [(0, 0, None)], set()
    wcs, h, pending = 0, None, 0
    for i, b, _raw in _telling(gcode):
        s = _SUB.match(b)
        if s and s[2] == "CALL":
            continue                                    # (its words are parameters)
        t = _TOOL.search(b)
        pending = int(t[1]) if t else pending
        was = (wcs, h)
        for q in _LENGTH.finditer(b):
            n = re.search(r"H(\d+)", b)
            h = 0 if q[1] == "49" else int(n[1]) if n else pending
        for q in _WCS.finditer(b):
            wcs = int(q[1]) - 3 + (int(q[2]) if q[2] else 0)
        if (wcs, h) != was:
            marks.append((i, wcs, h))
        if _G53.search(b):
            places.add(i)
    return marks, places


def survey(gcode: str, segs, line: int = 0) -> dict:
    """What a program does with heights, from this line on, in inches and in its own coordinates:
    why     why it can't be made higher as a whole; "": it can
    low     its lowest place; cut: the highest one it feeds to
    spans   [(work offset, 0: the one in use; length offset, None: the one in use; the highest place it goes to with these two)]
    fixed   work offsets it gives itself in numbers: {number: its Z}
    places  [(line, Z on the machine, work offset, length offset)] of its G53 moves"""
    marks, fixed, places, why = [(0, 0, None)], {}, [], ""
    wcs, h, pending, mm, calls, subs = 0, None, 0, False, [], set()

    def no(i: int, what: str) -> None:
        nonlocal why
        why = why or f"Line {i} {what}, and that would not be higher"

    for i, b, _raw in _telling(gcode):
        s = _SUB.match(b)
        if s and s[2]:
            (calls.append((i, s[1])) if s[2] == "CALL" else subs.add(s[1]))
        if s and s[2] == "CALL":
            continue                                    # (its words are parameters)
        for u in re.finditer(r"G0*2([01])(?!\.?\d)", b):
            mm = u[1] == "1"
        t = _TOOL.search(b)
        pending = int(t[1]) if t else pending
        was = (wcs, h)
        for q in _LENGTH.finditer(b):
            n = re.search(r"H(\d+)", b)
            h = 0 if q[1] == "49" else int(n[1]) if n else pending
        for q in _WCS.finditer(b):
            wcs = int(q[1]) - 3 + (int(q[2]) if q[2] else 0)
        if (wcs, h) != was:
            marks.append((i, wcs, h))
        k = 1 / 25.4 if mm else 1.0
        z = _Z.search(b)
        if _SHIFTS.search(b):
            no(i, "moves the zero itself (G92)")
        if _KEPT.search(b):
            no(i, "goes to a place that is kept in the machine (G28)")
        if _PROBES.search(b):
            no(i, "feels for the part with a probe")
        if _SETS.search(b):
            no(i, "works with places on the machine")
        if _WORKED_OUT.search(b):
            no(i, "works out which G code it is")
        if re.search(r"M0*98(?!\d)", b):
            n = re.search(r"P0*(\d+)", b)
            calls.append((i, n[1] if n else "?"))
        if _G10.search(b):
            n, p = re.search(r"L0*(\d+)", b), re.search(r"P(\d+)", b)
            if not n or n[1] != "2":
                no(i, "sets a zero or a length where the tool stands")
            elif p and z:
                fixed[int(p[1]) or wcs] = float(z[1]) * k
        elif _G53.search(b) and "Z" in b:
            places.append((i, float(z[1]) * k if z else None, wcs, h))
    named = {re.sub(r"^0+(?=\d)", "", n) for n in subs} | ({re.sub(r"^0+(?=\d)", "", m) for m in re.findall(r"(?m)^\s*[oO]\s*(\d+)\s*(?:[(;].*)?$", gcode)} if calls else set())
    for i, name in calls:
        if name not in named and not (name.startswith("<DP_") and name != "<DP_PROBE>"):
            no(i, "calls a subroutine that is not known here" if name != "<DP_PROBE>" else "feels for the part with a probe")
    skip, at = {p[0] for p in places}, [m[0] for m in marks]
    highs: dict[tuple, float] = {}
    low, cut, held = math.inf, -math.inf, None          # held: the height after a G53 move, which is none of the program's coordinates, until it moves in Z again
    for q in segs:
        n = int(q.line or 0)
        z = float(q.z1)
        if n in skip:
            held = z
            continue
        if held is not None and z == held and float(q.z0) == held:
            continue
        held = None
        if n < line:
            continue
        low = min(low, z)
        if q.kind != "rapid":
            cut = max(cut, z)
        of = marks[bisect_right(at, n) - 1][1:]
        if z > highs.get(of, -math.inf):
            highs[of] = z
    return {"why": why, "low": low, "cut": cut, "spans": [(*of, z) for of, z in highs.items()], "fixed": fixed, "places": [p for p in places if p[0] >= line]}


class AirRun:
    """app: server.WebConsole, which asks start() before every start of a program and calls tick() all the time. block(sidecar, segs) gives the
    block of a program (workpiece_for). Heights are inches here; those of LinuxCNC and of st are in the machine's units."""

    def __init__(self, app, block):
        self.app, self.block = app, block
        self.h = 0.0                        # how much higher everything runs now, by us; 0: nothing is raised
        self.log = RunLog(sim=True)         # of the runs in the air: how they end. Never written, never shown
        self.done: dict | None = None       # how the last one ended: {n, ok, text, version}
        self.err = ""                       # why it can't be put back just now
        self.broke: dict | None = None      # a run in the air was ended to measure a tool: {begun: where it had begun}. The rest of it is no start for real, as long as there is one (app._from)
        self._going: dict | None = None     # it goes up first; then this is started
        self._to = 0.0
        self._sent = self._next = self._wet = -math.inf
        self._stopped = threading.Event()
        self._faults = 0
        self._begun: dict | None = None     # app._from at the start: where it begins the next time, too
        self._seen = True                   # LinuxCNC has shown the run
        self._id = 0                        # of the run in the log
        self._n = 0
        self._mine = False                  # this service has started it
        self._stale = 0                     # the program that is loaded is only the rest of one, left behind by a service before this one
        self._looked: tuple = (None, None)
        self._read = False

    # ---------------------------------------------------------------- the note
    def _key(self) -> str:
        return str(self.app.backend.ini_path or "")

    def _note(self) -> dict:
        try:
            raw = json.loads(AIR_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raw = {}
        return raw if isinstance(raw, dict) else {}

    def _write(self, h: float) -> str:
        """"" when it is written"""
        if not self.app._is_real(self.app.backend.poll()):
            return ""
        all_ = {k: v for k, v in self._note().items() if k != self._key()}
        if h:
            all_ = {**dict(list(all_.items())[-20:]), self._key(): {"h": h, "at": round(time.time())}}
        try:
            AIR_FILE.parent.mkdir(parents=True, exist_ok=True)
            tmp = AIR_FILE.with_name(AIR_FILE.name + ".tmp")
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(all_, fh)
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp, AIR_FILE)
            return ""
        except OSError as e:
            return f"It can't be noted that everything runs higher: {e}"

    def _begin(self, st) -> None:
        """Once, with the first look at the machine: did a service before this one leave it raised?"""
        self._read = True
        mine = self._note().get(self._key()) if self.app._is_real(st) else None
        h = mine.get("h") if isinstance(mine, dict) else None
        if isinstance(h, (int, float)) and not isinstance(h, bool) and 0 < h < 100:
            self.h = float(h)

    # ---------------------------------------------------------------- what the pages see
    def _k(self) -> float:
        return 25.4 if getattr(self.app.backend, "ini_is_metric", False) else 1.0

    def shift(self, st) -> float:
        """What stands in LinuxCNC's own numbers, inches"""
        return float(st.g92_offset[2]) / self._k()

    def running(self) -> bool:
        """What runs, or has just ended, is a run in the air"""
        return self.h > 0 or self.log.now is not None

    def state(self, st) -> dict:
        s = round(self.shift(st), 4) + 0.0
        return {"h": round(self.h, 4), "shift": s, "up": self._going is not None, "from": self.broke is not None and self.app._from is not None, "err": self.err, "done": self.done}

    def hinders(self) -> str:
        """Why no zero and no length is set and nothing is typed in now"""
        return "Everything still runs higher from the run in the air: it is being put back" + (f". {self.err}" if self.err else "") if self.h else ""

    # ---------------------------------------------------------------- how high
    @staticmethod
    def _show(v: float, mm: bool) -> str:
        return f"{v * 25.4:.1f} mm" if mm else f"{v:.2f} in"

    def _known(self, info: dict, line: int) -> dict:
        key = (info.get("version"), line)
        if self._looked[0] != key:
            self._looked = (key, survey(str(info.get("gcode") or ""), info.get("segments") or [], line))
        return self._looked[1]

    def _offsets(self, st, s: dict, wcs: int, h) -> float:
        """Program coordinates to places on the machine, inches"""
        k = self._k()
        row = wcs or int(st.g5x_index or 1)
        zero = s["fixed"][row] if row in s["fixed"] else float(self.app._read_wcs_table(st)[row - 1]["z"]) / k
        return zero + (float(st.tool_offset[2]) if h is None else {0: 0.0, **self.app._table_z()}.get(h, 0.0)) / k

    def plan(self, st, top=None, line: int = 0, mm: bool = False) -> dict:
        """{why} or {h: how much higher, least, most}: inches. top: the highest of what the page knows of (clamps), in the program's coordinates"""
        info = self.app.backend.program_info()
        s = self._known(info, line)
        if s["why"]:
            return {"why": f"This program can't run in the air: {s['why'][0].lower()}{s['why'][1:]}"}
        if not s["spans"]:
            return {"why": "This program has no moves that are known here: it can't be said how high it would have to run"}
        wp = self.block(self.app.backend.find_cad_sidecar_for_title(self.app._file_title(info)), [])
        high = float(wp["max"][2]) if wp else 0.0 if s["low"] < 0 or not math.isfinite(s["cut"]) else s["cut"]
        if isinstance(top, (int, float)) and not isinstance(top, bool) and math.isfinite(top) and abs(top) < 1000:
            high = max(high, float(top))
        up = lambda v, inch, m: math.ceil(v * (25.4 / m if mm else 1 / inch) - 1e-6) * (m / 25.4 if mm else inch)  # noqa: E731
        k, deep = self._k(), max(0.0, high - s["low"])
        limit = float(read_axis_limits(getattr(self.app.backend, "ini_path", None)).get("Z", (-15.0, 15.0))[1]) / k
        later = self.app.turns.unknown()            # (a holding whose zero is found only at its turn: the run ends there)
        room = min((limit - SPARE - self._offsets(st, s, wcs, h) - z for wcs, h, z in s["spans"] if wcs not in later), default=0.0)
        for i, z, wcs, h in s["places"]:
            if z is None or z - self._offsets(st, s, wcs, h) < high + LEAST:
                return {"why": f"This program can't run in the air: line {i} goes to a place on the machine (G53), which would not be higher and is not above the block"}
        want, least, most = up(deep + ABOVE, 0.05, 1.0), up(deep + LEAST, 0.01, 0.1), -up(-room, 0.01, 0.1)
        if most < least:
            return {"why": f"There is no room to run it in the air: it has to be {self._show(least, mm)} higher, and Z can go {self._show(max(0.0, most), mm)} higher at most"}
        return {"why": "", "h": round(min(want, most), 5), "least": round(least, 5), "most": round(most, 5)}

    # ---------------------------------------------------------------- the start
    def start(self, st, want: dict) -> dict | None:
        """Before every start of a program. None: go on. Else the answer: why it is not started, or that the tool goes up first."""
        app, no = self.app, lambda text: {"ok": False, "message": text}
        if want is self._going:             # it is up
            self._going = None
            return None
        if not self._read:
            self._begin(st)
        if self.h and not self._seen and time.monotonic() - self._sent < NOT_SEEN_S:
            return no("The run in the air is just starting")
        if self.h and not self.down():
            return no(self.hinders())
        st = app.backend.poll()
        if self._stale and self._stale == app.backend.program_version():
            return no("The console was started again in the middle of a run in the air, and only the rest of the program is loaded: open the program again")
        s = self.shift(st)
        if abs(s) > 1e-6:
            return no(f"Everything runs {self._show(abs(s), str(st.program_units).startswith('mm'))} {'higher' if s > 0 else 'lower'} than the zeros say (G92). Take that away first")
        rest = bool(want.get("from"))
        if "air" not in want:
            if rest and self.broke is not None:
                return no("Only a run in the air has come this far: nothing is cut yet. Start from the beginning")
            self.done = None
            return None
        h, mm = want.get("air"), want.get("mm") is True
        p = self.plan(st, want.get("top"), int(want.get("from") or 0), mm)
        if p["why"]:
            return no(p["why"])
        if isinstance(h, bool) or not isinstance(h, (int, float)) or not math.isfinite(h) or not p["least"] - 1e-4 <= h <= p["most"] + 1e-4:
            return no(f"How much higher? {self._show(p['least'], mm)} to {self._show(p['most'], mm)}")
        if max(abs(float(v)) for v in st.g92_offset[:3]) > 1e-6:
            return no("The zero is shifted (G92). Take that away first")
        if app.runs.now is not None:
            return no("The last run is just ending: one moment")
        why = self._write(float(h))
        if why:
            return no(why)
        self._begun = self.broke["begun"] if rest and self.broke is not None else dict(app._from) if rest and app._from else None
        self.h, self.err, self.done, self._mine, self._seen, self._sent = float(h), "", None, True, False, time.monotonic()
        self._faults = app._fault_total
        k = self._k()
        ok, msg = app.backend.shift_z(self.h * k)
        if not ok:
            self.down()
            return no(f"The run in the air was not started: {msg}")
        return None if rest or not app._is_real(st) else self._up(st, want, k)          # (the rest of a program goes up by itself: tool_lengths.rest_of)

    def _up(self, st, want: dict, k: float) -> dict | None:
        """Up by the same height, so that the way to the program's first place is higher too; not when it is above all of the raised program."""
        s, z = self._known(self.app.backend.program_info(), 0), float(st.pos_mach[2])
        limit = float(read_axis_limits(getattr(self.app.backend, "ini_path", None)).get("Z", (-15.0, 15.0))[1])
        later = self.app.turns.unknown()
        highest = max((self._offsets(st, s, wcs, h) + top + self.h for wcs, h, top in s["spans"] if wcs not in later), default=0.0) * k
        self._to = z if z >= highest else min(z + self.h * k, limit - SPARE / 2 * k)
        if self._to - z < 0.001 * k:
            return None
        self._stopped.clear()
        if not self.app.backend.go_up(self._to):
            self.down()
            return {"ok": False, "message": "The run in the air was not started: the tool does not go up"}
        self._going = want
        self.app.backend.probing = True         # nothing else can start until it is up
        return {"ok": True, "message": "Going up first"}

    # ---------------------------------------------------------------- all the time
    def stop(self) -> None:
        """Any stop of the console. At once, from any thread."""
        self._stopped.set()

    def tick(self, st) -> None:
        if not self._read:
            if not st.connected:
                return
            self._begin(st)
        if self.app._from is None:
            self.broke = None               # it has gone on, or begins at the top again. (Not before: a start can still fail)
        self._ended(st)
        if not self.h:
            return
        now, be = time.monotonic(), self.app.backend
        if self._going is not None and self._rising(st, now):
            return
        if not self.app._machine_idle(st):
            self._seen = self._seen or st.task_mode == "AUTO"
            if (st.coolant_flood or st.coolant_mist) and now - self._wet > 0.2:
                self._wet = now
                be.coolant_off()
            if st.feed_rate > 0 and st.task_mode == "AUTO" and self.shift(st) < self.h - 1e-3:
                self.app._stop_now("abort")         # something took the shift away while it runs
                self.err = "It was stopped: something in the program took the height away"
            return
        # nothing runs: back to the real heights, once its end is in the log
        if self.log.now is not None or (not self._seen and now - self._sent < NOT_SEEN_S) or now < self._next:
            return
        if not st.connected or st.estop or not st.machine_on or not st.all_homed:
            return
        self._next = now + 1.0
        self.down()

    def _rising(self, st, now: float) -> bool:
        """The tool goes up before the start. False: it is over with, and nothing was started."""
        be, k = self.app.backend, self._k()
        if self._stopped.is_set() or st.paused or st.estop or not st.machine_on or not st.all_homed or self.app._fault_total != self._faults or now - self._sent > 120:
            be.probing, self._going, self._seen = False, None, True
            self.app._stop_now("abort")
            self._over(False, "It was stopped on the way up. Nothing was started")
            return False
        if abs(float(st.pos_mach[2]) - self._to) > 1e-3 * k or st.feed_rate > 1e-6:
            return True
        be.probing = False
        if not self.app._machine_idle(be.poll()):
            be.probing = True                   # it is there, and LinuxCNC has not finished the line yet
            return True
        want, self._sent = self._going, time.monotonic()
        r = self.app.command("cycle_start", want)
        if not r.get("ok"):
            self._going, self._seen = None, True
            self._over(False, str(r.get("message") or "It was not started"))
        return True

    def _ended(self, st) -> None:
        """Has the run that the log has seen come to its end?"""
        if self.log.now is not None:
            self._id = self.log.now["id"]
            return
        if not self._id:
            return
        n, self._id = self._id, 0
        if self.broke is not None:
            return                              # it goes on when the tool is measured
        ok = bool(self.log.rows and self.log.rows[-1]["id"] == n and self.log.rows[-1]["ended"] == "finished")
        self._over(ok, "" if ok else self.err or "It was stopped before its end")
        if self._begun and self._begun.get("version") == self.app.backend.program_version() and self.app._from is None:
            self.app._from = self._begun        # it was to begin at this tool: so it does for real
        self._begun = None

    def _over(self, ok: bool, text: str) -> None:
        self._n += 1
        self.done = {"n": self._n, "ok": ok, "text": text, "version": self.app.backend.program_version()}

    def down(self) -> bool:
        """The real heights again; True when LinuxCNC's own numbers say so. The run has ended."""
        be = self.app.backend
        ok, msg = be.shift_z(0)
        if not ok or max(abs(float(v)) for v in be.poll().g92_offset[:3]) > 1e-6:
            self.err = str(msg or "LinuxCNC does not take it")
            return False
        if not self._mine and str(be.program_info().get("ngc_path") or "").endswith(".rest"):
            self._stale = be.program_version()
        why = self._write(0)
        if why:
            print(f"[convomill-web] air run: {why}", file=sys.stderr, flush=True)
        self.h, self.err = 0.0, ""
        with self.app.core._lock:
            self.app.core._log("The heights are as the zeros say again")
            self.app.core._bump()
        self.app.core.notify_change()
        return True

    # ---------------------------------------------------------------- a tool is measured in the middle
    def broken_off(self) -> str:
        """The run has just been ended to measure a tool: "" when the machine is at the real heights for that, else why not."""
        if not self.h:
            return ""
        self.log.ask("measure", 1)
        self.broke = {"begun": self._begun}
        return "" if self.down() else self.hinders()

    # ---------------------------------------------------------------- what a page asks for
    def action(self, st, req: dict) -> dict:
        do = req.get("do")
        if do == "plan":
            p = self.plan(st, req.get("top"), int(req.get("line") or 0), req.get("mm") is True)
            return {"ok": not p["why"], "message": p["why"], "plan": p}
        if do == "back":
            if not self.app._machine_idle(st):
                return {"ok": False, "message": "The machine is running"}
            if st.estop or not st.machine_on or not st.all_homed:
                return {"ok": False, "message": "Turn the power on and home the machine first"}
            return {"ok": True, "message": "The heights are as the zeros say again"} if self.down() else {"ok": False, "message": self.err}
        return {"ok": False, "message": "What is to be done?"}
